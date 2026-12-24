// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {ICompositeFactory, IWHYPE} from "./interfaces/IMontra.sol";
import {DowserLineage} from "./DowserLineage.sol";
import {DowserVault} from "./DowserVault.sol";
import {MoverCore} from "./MoverCore.sol";

/// @title DowserDesk
/// @notice The keeper's desk: one transaction opens the next round and rolls the vault into it.
/// Opening a round means buying a seed of every coin in the new recipe with the keeper's own HYPE, creating the
/// composite through Montra's factory with that seed as its first share, and appending it to the lineage. The seed
/// shares go to the owner. Holder money never passes through here: the desk only calls vault.roll, whose checks
/// are the vault's own. Only the owner may call.
contract DowserDesk is IUnlockCallback {
    using SafeERC20 for IERC20;

    struct Seed {
        string name;
        string symbol;
        address[] assets; // sorted ascending, as the factory wants
        uint256[] units; // exact amount of each asset in the first share
        PoolKey[][] paths; // native HYPE to the asset; empty for WHYPE (a wrap)
    }

    address public immutable owner;
    IPoolManager public immutable poolManager;
    ICompositeFactory public immutable factory;
    address public immutable wrapped;
    DowserLineage public immutable lineage;
    DowserVault public vault;

    event Opened(uint256 indexed round, address indexed composite, uint256 hypeSpent);

    error NotOwner();
    error VaultSet();
    error WrongVault();
    error BadSeed();
    error NotPoolManager();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(IPoolManager poolManager_, ICompositeFactory factory_, address owner_) {
        owner = owner_;
        poolManager = poolManager_;
        factory = factory_;
        wrapped = factory_.wrapped();
        lineage = new DowserLineage(factory_, address(this));
    }

    /// Once: the vault this desk rolls. It must read this desk's lineage.
    function setVault(DowserVault v) external onlyOwner {
        if (address(vault) != address(0)) revert VaultSet();
        if (address(v.lineage()) != address(lineage)) revert WrongVault();
        vault = v;
    }

    /// Opens a round without rolling: used for round one, before the vault exists.
    function open(Seed calldata s) external payable onlyOwner returns (address composite) {
        composite = _open(s);
        _refund();
    }

    /// Opens the next round and rolls the vault into it, in one transaction.
    function step(Seed calldata s, uint256 minNewShares, MoverCore.Swap[] calldata swaps, uint256 deadline)
        external
        payable
        onlyOwner
        returns (address composite, uint256 newShares)
    {
        composite = _open(s);
        (, newShares) = vault.roll(minNewShares, swaps, deadline);
        _refund();
    }

    /// As step, and the vault makes a basket the new round holds through Montra's zap inside the roll.
    function stepNest(
        Seed calldata s,
        uint256 minNewShares,
        MoverCore.Swap[] calldata swaps,
        DowserVault.Nest calldata nest,
        uint256 deadline
    ) external payable onlyOwner returns (address composite, uint256 newShares) {
        composite = _open(s);
        (, newShares) = vault.rollNest(minNewShares, swaps, nest, deadline);
        _refund();
    }

    /// Before the vault is set: carries the rounds an earlier desk opened into this lineage, in their order,
    /// so the fund's history stays one list. Each must be a composite Montra's factory made.
    function adopt(address[] calldata rounds) external onlyOwner {
        if (address(vault) != address(0)) revert VaultSet();
        for (uint256 i; i < rounds.length; ++i) {
            lineage.append(rounds[i]);
        }
    }

    /// Rolls into a round already opened.
    function roll(uint256 minNewShares, MoverCore.Swap[] calldata swaps, uint256 deadline)
        external
        onlyOwner
        returns (address to, uint256 newShares)
    {
        return vault.roll(minNewShares, swaps, deadline);
    }

    function _open(Seed calldata s) internal returns (address composite) {
        uint256 n = s.assets.length;
        if (n == 0 || s.units.length != n || s.paths.length != n) revert BadSeed();
        uint256 start = address(this).balance;
        poolManager.unlock(abi.encode(s.assets, s.units, s.paths));
        for (uint256 i; i < n; ++i) {
            if (s.assets[i] == wrapped) IWHYPE(wrapped).deposit{value: s.units[i]}();
            IERC20(s.assets[i]).forceApprove(address(factory), s.units[i]);
        }
        composite = factory.create(s.name, s.symbol, s.assets, s.units, 0);
        for (uint256 i; i < n; ++i) {
            IERC20(s.assets[i]).forceApprove(address(factory), 0);
        }
        IERC20(composite).safeTransfer(owner, IERC20(composite).balanceOf(address(this)));
        uint256 round = lineage.append(composite);
        emit Opened(round, composite, start - address(this).balance);
    }

    /// Buys exactly units[i] of every asset but WHYPE, paying native HYPE, each path walked backward.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (address[] memory assets, uint256[] memory units, PoolKey[][] memory paths) =
            abi.decode(data, (address[], uint256[], PoolKey[][]));
        uint256 pay;
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == wrapped) {
                if (paths[i].length != 0) revert BadSeed();
                continue;
            }
            uint256 amt = units[i];
            address cur = assets[i];
            for (uint256 h = paths[i].length; h > 0; --h) {
                PoolKey memory k = paths[i][h - 1];
                bool zeroForOne = Currency.unwrap(k.currency1) == cur;
                if (!zeroForOne && Currency.unwrap(k.currency0) != cur) revert BadSeed();
                BalanceDelta d = poolManager.swap(
                    k,
                    SwapParams({
                        zeroForOne: zeroForOne,
                        amountSpecified: int256(amt),
                        sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                    }),
                    ""
                );
                (int128 inD, int128 outD) = zeroForOne ? (d.amount0(), d.amount1()) : (d.amount1(), d.amount0());
                if (uint256(uint128(outD)) != amt || inD >= 0) revert BadSeed();
                amt = uint256(uint128(-inD));
                cur = zeroForOne ? Currency.unwrap(k.currency0) : Currency.unwrap(k.currency1);
            }
            if (cur != address(0)) revert BadSeed();
            pay += amt;
            // intermediate hops net to zero; take only the asset
            poolManager.take(Currency.wrap(assets[i]), address(this), units[i]);
        }
        if (pay != 0) poolManager.settle{value: pay}();
        return "";
    }

    function _refund() internal {
        uint256 bal = address(this).balance;
        if (bal != 0) {
            (bool ok,) = owner.call{value: bal}("");
            require(ok, "refund");
        }
    }

    receive() external payable {}
}
