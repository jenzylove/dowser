// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {FullMath} from "v4-core/src/libraries/FullMath.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IComposite, IMontraRegistry, ICompositeZap} from "./interfaces/IMontra.sol";
import {DowserLineage} from "./DowserLineage.sol";
import {DowserPriceRecorder} from "./DowserPriceRecorder.sol";
import {PriceGuard} from "./PriceGuard.sol";

/// @title DowserVault
/// @notice One token that holds shares of the current Dowser round. The keeper rolls the whole position
/// into the next round of the lineage. Every buy hop is checked against the recorded TWAP; a sale into HYPE
/// is checked against the keeper's own least out, which must be set. Holders deposit and
/// withdraw pro rata at any time outside a roll. No owner, no pause, no fee, no upgrade.
contract DowserVault is PriceGuard, ERC20Permit {
    using SafeERC20 for IERC20;
    using PoolIdLibrary for PoolKey;

    /// A basket made inside a roll: Montra's zap buys the parts and mints `buy.shares` of a composite the next
    /// round holds, straight into the vault, for at most `value` HYPE. `pool` is that composite's own HYPE pool,
    /// whose recorded average price caps what the mint may cost.
    struct Nest {
        ICompositeZap.Buy buy;
        uint256 value;
        PoolKey pool;
    }

    /// Virtual shares and assets: the vault prices as if VIRTUAL_SHARES vault shares and 1 share-wei
    /// of the composite always sat in it. A donation then mostly lands on the virtual holder.
    uint256 public constant VIRTUAL_SHARES = 1e3;

    uint256 public immutable maxDeviationBps;
    ICompositeZap public immutable zap;

    /// The round the vault holds. Only roll changes it, and only to lineage.next(current).
    address public current;

    event Deposited(address indexed payer, address indexed to, address indexed composite, uint256 sharesIn, uint256 vaultOut);
    event Withdrawn(address indexed owner, address indexed to, address indexed composite, uint256 vaultIn, uint256 sharesOut);
    event Rolled(address indexed from, address indexed to, uint256 sharesIn, uint256 sharesOut);

    error NotKeeper();
    error ZeroOut();
    error TooFewOut(uint256 got, uint256 min);
    error NativeRefund();
    error RolledMeanwhile();
    error NoSellLimit(uint256 swapIndex);
    error BadNest();
    error NestShort(uint256 got, uint256 wanted);
    error NestTooDear(uint256 spent, uint256 ceiling);

    event Nested(address indexed composite, uint256 shares, uint256 hypeSpent);

    constructor(
        DowserLineage lineage_,
        IPoolManager poolManager_,
        IMontraRegistry registry_,
        address wrapped_,
        DowserPriceRecorder recorder_,
        uint256 window_,
        uint256 maxDeviationBps_,
        ICompositeZap zap_,
        address firstRound
    )
        PriceGuard(lineage_, poolManager_, registry_, wrapped_, recorder_, window_)
        ERC20("Dowser", "DOWSER")
        ERC20Permit("Dowser")
    {
        if (lineage_.roundOf(firstRound) == 0) revert NotInLineage(firstRound);
        require(maxDeviationBps_ > 0 && maxDeviationBps_ <= 2000, "bound");
        maxDeviationBps = maxDeviationBps_;
        zap = zap_;
        current = firstRound;
    }

    // ---------------------------------------------------------------- views

    /// Composite shares of the current round the vault holds.
    function held() public view returns (uint256) {
        return IERC20(current).balanceOf(address(this));
    }

    function previewDeposit(uint256 compositeShares) public view returns (uint256) {
        return FullMath.mulDiv(compositeShares, totalSupply() + VIRTUAL_SHARES, held() + 1);
    }

    function previewWithdraw(uint256 vaultShares) public view returns (uint256) {
        return FullMath.mulDiv(vaultShares, held() + 1, totalSupply() + VIRTUAL_SHARES);
    }

    // ---------------------------------------------------------------- deposit

    /// Pulls `compositeShares` of the current round and mints vault shares pro rata on what arrived.
    /// A deposit that lands just after a roll pulls the new round's shares, which the caller has not
    /// approved, so it reverts.
    function deposit(uint256 compositeShares, address to) external returns (uint256 vaultOut) {
        _lock();
        address round = current;
        uint256 before = held();
        uint256 supply = totalSupply();
        IERC20(round).safeTransferFrom(msg.sender, address(this), compositeShares);
        vaultOut = _mintFor(to, held() - before, before, supply, 0);
        emit Deposited(msg.sender, to, round, held() - before, vaultOut);
        _unlock();
    }

    /// Native HYPE in: buys exactly `b.shares` of the current round through Montra's zap, with the caller's
    /// routes and per asset bounds, and mints on the shares that actually arrived. Unspent HYPE goes back.
    function depositHype(ICompositeZap.Buy calldata b, uint256 minVaultOut, address to)
        external
        payable
        returns (uint256 vaultOut)
    {
        _lock();
        address round = current;
        if (b.composite != round) revert RolledMeanwhile();
        require(b.to == address(this), "zap to vault");
        uint256 before = held();
        uint256 supply = totalSupply();
        uint256 nativeBefore = address(this).balance - msg.value;
        zap.zapIn{value: msg.value}(b);
        uint256 got = held() - before;
        vaultOut = _mintFor(to, got, before, supply, minVaultOut);
        // the zap sends unspent HYPE back to the vault: hand it on
        uint256 refund = address(this).balance - nativeBefore;
        if (refund != 0) {
            (bool ok,) = msg.sender.call{value: refund}("");
            if (!ok) revert NativeRefund();
        }
        emit Deposited(msg.sender, to, round, got, vaultOut);
        _unlock();
    }

    function _mintFor(address to, uint256 got, uint256 heldBefore, uint256 supply, uint256 minOut)
        internal
        returns (uint256 vaultOut)
    {
        vaultOut = FullMath.mulDiv(got, supply + VIRTUAL_SHARES, heldBefore + 1);
        if (vaultOut == 0) revert ZeroOut();
        if (vaultOut < minOut) revert TooFewOut(vaultOut, minOut);
        _mint(to, vaultOut);
    }

    // ---------------------------------------------------------------- withdraw

    /// Burns `vaultShares` and sends the pro rata composite shares of the current round.
    function withdraw(uint256 vaultShares, address to) external returns (address round, uint256 sharesOut) {
        _lock();
        round = current;
        sharesOut = _burnFor(vaultShares);
        IERC20(round).safeTransfer(to, sharesOut);
        emit Withdrawn(msg.sender, to, round, vaultShares, sharesOut);
        _unlock();
    }

    /// Burns `vaultShares` and redeems the pro rata composite shares straight into the coins, sent to `to`.
    function withdrawInKind(uint256 vaultShares, address to, uint256 skipMask, uint256[] calldata minOut)
        external
        returns (uint256[] memory amountsOut)
    {
        _lock();
        address round = current;
        uint256 sharesOut = _burnFor(vaultShares);
        amountsOut = IComposite(round).redeem(sharesOut, to, skipMask, minOut);
        emit Withdrawn(msg.sender, to, round, vaultShares, sharesOut);
        _unlock();
    }

    function _burnFor(uint256 vaultShares) internal returns (uint256 sharesOut) {
        sharesOut = previewWithdraw(vaultShares);
        if (sharesOut == 0) revert ZeroOut();
        _burn(msg.sender, vaultShares);
    }

    // ---------------------------------------------------------------- roll

    /// Keeper only. Moves the whole position from `current` to `lineage.next(current)`.
    function roll(uint256 minNewShares, Swap[] calldata swaps, uint256 deadline)
        external
        returns (address to, uint256 newShares)
    {
        return _roll(minNewShares, swaps, "", deadline);
    }

    /// Keeper only. As roll, and between the trades and the mint the vault makes a basket the next round holds
    /// through Montra's zap, in kind, with HYPE the trades unwrapped. Used when making the basket costs less
    /// than buying it in its pool.
    function rollNest(uint256 minNewShares, Swap[] calldata swaps, Nest calldata nest, uint256 deadline)
        external
        returns (address to, uint256 newShares)
    {
        return _roll(minNewShares, swaps, abi.encode(nest), deadline);
    }

    function _roll(uint256 minNewShares, Swap[] calldata swaps, bytes memory mid, uint256 deadline)
        internal
        returns (address to, uint256 newShares)
    {
        if (msg.sender != lineage.keeper()) revert NotKeeper();
        address from = current;
        uint256 shares = held();
        (to, newShares) = _move(address(this), from, shares, minNewShares, swaps, 0, deadline, maxDeviationBps, mid);
        current = to;
        emit Rolled(from, to, shares, newShares);
    }

    /// Makes the nested basket. The basket must be one Montra's factory made and the next round holds, it must
    /// land in the vault, and the HYPE it costs may not pass what its own pool's recorded average says the same
    /// shares cost, plus the bound. So a mint can never be dearer than the pool by more than a pool buy may be.
    function _midMove(Ctx memory c, bytes memory mid) internal override {
        Nest memory n = abi.decode(mid, (Nest));
        address basket = n.buy.composite;
        _indexOf(c.newAssets, basket);
        if (!lineage.factory().isComposite(basket)) revert BadNest();
        if (n.buy.to != address(this)) revert BadNest();
        if (Currency.unwrap(n.pool.currency0) != address(0) || Currency.unwrap(n.pool.currency1) != basket) {
            revert BadNest();
        }
        address hook = address(n.pool.hooks);
        if (hook != address(0) && !_contains(c.hooks, hook)) revert HookNotListed(hook);

        uint256 hadShares = IERC20(basket).balanceOf(address(this));
        uint256 hadNative = address(this).balance;
        zap.zapIn{value: n.value}(n.buy);
        uint256 got = IERC20(basket).balanceOf(address(this)) - hadShares;
        uint256 spent = hadNative - address(this).balance;
        if (got < n.buy.shares) revert NestShort(got, n.buy.shares);

        // HYPE is currency0 of the basket's pool, so the shares are currency1
        uint256 fair = quoteAtTick(recorder.twapTick(n.pool.toId(), window), got, false);
        uint256 ceiling = FullMath.mulDiv(fair, 10_000 + c.maxDevBps, 10_000);
        if (spent > ceiling) revert NestTooDear(spent, ceiling);
        emit Nested(basket, got, spent);
    }

    /// A sale of a coin straight into HYPE or WHYPE is checked against the keeper's own least out, not the TWAP:
    /// a coin dumping hard must be sold within seconds, before a TWAP could follow it. The least out must be set.
    /// Buys, and any swap that is not a plain exact in sale into cash, keep the TWAP check on every hop.
    function _isCashOut(Swap memory w, uint256 s) internal view override returns (bool) {
        bool cashIn = w.tokenIn == address(0) || w.tokenIn == wrapped;
        bool cashOut = w.tokenOut == address(0) || w.tokenOut == wrapped;
        if (cashIn || !cashOut || w.exactOut || w.path.length == 0) return false;
        if (w.limit == 0) revert NoSellLimit(s);
        return true;
    }

    /// The vault already holds the old shares.
    function _pull(address, address, uint256) internal pure override {}

    /// Leftovers within the leftover rule stay in the vault as idle coins. They are counted nowhere: vault
    /// shares price only the current composite. A coin the next recipe holds is used by the next roll's mint
    /// (the mint reads the vault's whole balance); any other coin the next roll's plan sells with the rest.
    function _sweep(Ctx memory) internal pure override {}

    /// HYPE in only inside a lock: from the pool manager, WHYPE, or the zap's refund.
    function _nativeFrom(address sender) internal view override returns (bool) {
        return sender == address(poolManager) || sender == wrapped || sender == address(zap);
    }
}
