// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {FullMath} from "v4-core/src/libraries/FullMath.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IComposite, IMontraRegistry, IWHYPE} from "./interfaces/IMontra.sol";
import {DowserLineage} from "./DowserLineage.sol";

/// @title MoverCore
/// @notice Moves a holder from one Dowser composite to the next one in the lineage, in kind.
/// Redeems the old shares, trades only the difference through Uniswap v4, mints the most
/// new shares the assets allow, and hands every leftover back. Holds nothing between calls.
/// Entry points live in DowserMover (holder signs) and DowserAutoMover (keeper, price bound).
abstract contract MoverCore is IUnlockCallback {
    using SafeERC20 for IERC20;

    /// One trade. A path of v4 pools from tokenIn to tokenOut.
    /// tokenIn or tokenOut zero means native HYPE.
    /// An empty path is a wrap (HYPE to WHYPE) or an unwrap (WHYPE to HYPE), one for one.
    struct Swap {
        address tokenIn;
        address tokenOut;
        PoolKey[] path;
        bool exactOut; // false: spend exactly `amount`; true: receive exactly `amount`
        uint256 amount; // exact in: type(uint256).max spends the whole balance of tokenIn
        uint256 limit; // exact in: least out; exact out: most in
    }

    struct Permit {
        uint256 value;
        uint256 deadline;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    DowserLineage public immutable lineage;
    IPoolManager public immutable poolManager;
    IMontraRegistry public immutable registry;
    address public immutable wrapped;

    uint256 internal constant MAX_TOKENS = 33; // 16 + 16 + WHYPE

    // transient slots
    bytes32 internal constant LOCK_SLOT = keccak256("dowser.mover.lock");

    event Moved(
        address indexed holder, address indexed from, address indexed to, uint256 sharesIn, uint256 sharesOut
    );

    error Reentrant();
    error Expired(uint256 deadline);
    error NotInLineage(address from);
    error NotPoolManager();
    error UnexpectedNative();
    error TokenNotInRecipes(address token);
    error HookNotListed(address hook);
    error BadPath(uint256 swapIndex);
    error PartialFill(uint256 swapIndex);
    error Slipped(uint256 swapIndex, uint256 amount, uint256 limit);
    error RoundTrip(address token);
    error OversoldKeptCoin(address token, uint256 left, uint256 needed);
    error TooFewShares(uint256 got, uint256 min);
    error Leftover(address token, uint256 amount);
    error ZeroShares();

    constructor(DowserLineage lineage_, IPoolManager poolManager_, IMontraRegistry registry_, address wrapped_) {
        lineage = lineage_;
        poolManager = poolManager_;
        registry = registry_;
        wrapped = wrapped_;
    }

    // ---------------------------------------------------------------- the move

    struct Ctx {
        address holder; // pays the old shares, gets the new shares and every leftover
        uint256 maxDevBps; // 0: no price check on hops
        uint256 nativeStart; // HYPE this contract held before the move
        address from;
        address to;
        address[] tokens; // every ERC-20 the move may touch: old assets, new assets, WHYPE
        address[] newAssets;
        uint256[] needMin; // what minNewShares needs of each new asset
        address[] hooks; // hooks Montra's registry lists
        bool cashOut; // the swap running now sells a coin for HYPE under the caller's own limit
    }

    function _move(
        address holder,
        address from,
        uint256 shares,
        uint256 minNewShares,
        Swap[] calldata swaps,
        uint256 skipMask,
        uint256 deadline,
        uint256 maxDevBps,
        bytes memory mid
    ) internal returns (address to, uint256 newShares) {
        _lock();
        if (block.timestamp > deadline) revert Expired(deadline);
        if (shares == 0) revert ZeroShares();
        Ctx memory c = _begin(holder, from, minNewShares, maxDevBps);
        to = c.to;

        // 1. pull and redeem in kind, 2. trade the difference
        uint256 nativeGained = _redeemAndTrade(c, shares, swaps, skipMask);

        // 2b. whatever the entry point does between the trades and the mint
        if (mid.length != 0) _midMove(c, mid);

        // 3. mint, 4. hand back everything left and prove nothing stays
        newShares = _mintNew(c, minNewShares, nativeGained);
        _sweep(c);

        emit Moved(holder, from, to, shares, newShares);
        _unlock();
    }

    function _redeemAndTrade(Ctx memory c, uint256 shares, Swap[] calldata swaps, uint256 skipMask)
        internal
        returns (uint256 nativeGained)
    {
        _pull(c.holder, c.from, shares);
        IComposite(c.from).redeem(
            shares, address(this), skipMask, new uint256[](IComposite(c.from).assets().length)
        );
        if (swaps.length != 0) {
            _checkSwaps(c, swaps);
            nativeGained = abi.decode(poolManager.unlock(abi.encode(c, swaps)), (uint256));
        }
    }

    function _begin(address holder, address from, uint256 minNewShares, uint256 maxDevBps)
        internal
        returns (Ctx memory c)
    {
        address to = lineage.next(from);
        if (to == address(0)) revert NotInLineage(from);
        c.holder = holder;
        c.maxDevBps = maxDevBps;
        c.nativeStart = address(this).balance;
        c.from = from;
        c.to = to;
        c.newAssets = IComposite(to).assets();
        c.tokens = _union(IComposite(from).assets(), c.newAssets);
        c.hooks = registry.hooks();

        // claims land before the amounts are read, as mint does
        uint256 mask = IComposite(to).claimMask();
        if (mask != 0) IComposite(to).harvest(mask);
        c.needMin = minNewShares == 0 ? new uint256[](c.newAssets.length) : IComposite(to).previewMint(minNewShares);
    }

    /// Mints the most whole shares the balances allow.
    function _mintNew(Ctx memory c, uint256 minNewShares, uint256 nativeGained) internal returns (uint256 newShares) {
        newShares = _maxShares(c);
        if (newShares < minNewShares || newShares == 0) revert TooFewShares(newShares, minNewShares);
        uint256[] memory need = IComposite(c.to).previewMint(newShares);
        for (uint256 i; i < c.newAssets.length; ++i) {
            IERC20(c.newAssets[i]).forceApprove(c.to, need[i]);
        }
        IComposite(c.to).mint(newShares, c.holder, need);
        for (uint256 i; i < c.newAssets.length; ++i) {
            IERC20(c.newAssets[i]).forceApprove(c.to, 0);
        }
        _afterMint(c, need, nativeGained);
    }

    // ---------------------------------------------------------------- swap checks

    function _checkSwaps(Ctx memory c, Swap[] calldata swaps) internal view {
        // bit i of sold / bought is c.tokens[i]; native HYPE is the hub and may go both ways
        uint256 sold;
        uint256 bought;
        for (uint256 s; s < swaps.length; ++s) {
            Swap calldata w = swaps[s];
            if (w.tokenIn == w.tokenOut) revert BadPath(s);
            if (w.tokenIn != address(0)) sold |= 1 << _indexOf(c.tokens, w.tokenIn);
            if (w.tokenOut != address(0)) bought |= 1 << _indexOf(c.tokens, w.tokenOut);

            if (w.path.length == 0) {
                // wrap or unwrap only
                bool wrap = w.tokenIn == address(0) && w.tokenOut == wrapped;
                bool unwrap = w.tokenIn == wrapped && w.tokenOut == address(0);
                if (!wrap && !unwrap) revert BadPath(s);
                continue;
            }
            for (uint256 h; h < w.path.length; ++h) {
                PoolKey calldata k = w.path[h];
                address c0 = Currency.unwrap(k.currency0);
                address c1 = Currency.unwrap(k.currency1);
                // every currency a hop touches must be native HYPE or in a recipe
                if (c0 != address(0)) _indexOf(c.tokens, c0);
                if (c1 != address(0)) _indexOf(c.tokens, c1);
                address hook = address(k.hooks);
                if (hook != address(0) && !_contains(c.hooks, hook)) revert HookNotListed(hook);
                if (k.tickSpacing == 0) revert BadPath(s);
            }
        }
        // a coin is either sold or bought in one move, never both
        uint256 both = sold & bought;
        if (both != 0) {
            for (uint256 i; i < c.tokens.length; ++i) {
                if (both & (1 << i) != 0) revert RoundTrip(c.tokens[i]);
            }
        }
    }

    // ---------------------------------------------------------------- v4

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        if (_locked() == 0) revert NotPoolManager(); // only inside a move
        (Ctx memory c, Swap[] memory swaps) = abi.decode(data, (Ctx, Swap[]));
        uint256 nativeGained;
        for (uint256 s; s < swaps.length; ++s) {
            nativeGained += _runSwap(c, swaps[s], s);
        }
        return abi.encode(nativeGained);
    }

    /// Returns the native HYPE this swap produced.
    function _runSwap(Ctx memory c, Swap memory w, uint256 s) internal returns (uint256 nativeOut) {
        uint256 amountIn;
        uint256 amountOut;
        c.cashOut = _isCashOut(w, s);
        if (w.path.length == 0) {
            amountIn = w.amount == type(uint256).max ? _balance(w.tokenIn) : w.amount;
            if (w.tokenIn == address(0)) IWHYPE(wrapped).deposit{value: amountIn}();
            else IWHYPE(wrapped).withdraw(amountIn);
            amountOut = amountIn;
        } else if (!w.exactOut) {
            amountIn = w.amount == type(uint256).max ? _balance(w.tokenIn) : w.amount;
            amountOut = _exactIn(c, w, amountIn, s);
            if (amountOut < w.limit) revert Slipped(s, amountOut, w.limit);
            _pay(w.tokenIn, amountIn);
            poolManager.take(Currency.wrap(w.tokenOut), address(this), amountOut);
        } else {
            amountOut = w.amount;
            amountIn = _exactOut(c, w, amountOut, s);
            if (amountIn > w.limit) revert Slipped(s, amountIn, w.limit);
            _pay(w.tokenIn, amountIn);
            poolManager.take(Currency.wrap(w.tokenOut), address(this), amountOut);
        }

        if (w.tokenOut == address(0)) nativeOut = amountOut;

        // a coin the new recipe keeps may only be sold down to what minNewShares needs of it
        if (w.tokenIn != address(0)) {
            for (uint256 i; i < c.newAssets.length; ++i) {
                if (c.newAssets[i] == w.tokenIn) {
                    uint256 left = IERC20(w.tokenIn).balanceOf(address(this));
                    if (left < c.needMin[i]) revert OversoldKeptCoin(w.tokenIn, left, c.needMin[i]);
                }
            }
        }
    }

    /// Runs the path forward, exact input at every hop. Returns what the last hop pays.
    function _exactIn(Ctx memory c, Swap memory w, uint256 amountIn, uint256 s) internal returns (uint256 amt) {
        amt = amountIn;
        address cur = w.tokenIn;
        for (uint256 h; h < w.path.length; ++h) {
            PoolKey memory k = w.path[h];
            bool zeroForOne = _direction(k, cur, s);
            (uint256 paidIn, uint256 gotOut) = _swapHop(k, zeroForOne, -_toInt(amt));
            if (paidIn != amt || gotOut == 0) revert PartialFill(s);
            _checkHop(c, k, zeroForOne, paidIn, gotOut, false, s);
            amt = gotOut;
            cur = zeroForOne ? Currency.unwrap(k.currency1) : Currency.unwrap(k.currency0);
        }
        if (cur != w.tokenOut) revert BadPath(s);
    }

    /// Runs the path backward, exact output at every hop. Returns what the first hop costs.
    function _exactOut(Ctx memory c, Swap memory w, uint256 amountOut, uint256 s) internal returns (uint256 amt) {
        amt = amountOut;
        address cur = w.tokenOut;
        for (uint256 h = w.path.length; h > 0; --h) {
            PoolKey memory k = w.path[h - 1];
            // cur is what this hop must pay out; paying out currency1 means selling currency0
            bool zeroForOne = Currency.unwrap(k.currency1) == cur;
            if (!zeroForOne && Currency.unwrap(k.currency0) != cur) revert BadPath(s);
            (uint256 paidIn, uint256 gotOut) = _swapHop(k, zeroForOne, _toInt(amt));
            if (gotOut != amt || paidIn == 0) revert PartialFill(s);
            _checkHop(c, k, zeroForOne, paidIn, gotOut, true, s);
            amt = paidIn;
            cur = zeroForOne ? Currency.unwrap(k.currency0) : Currency.unwrap(k.currency1);
        }
        if (cur != w.tokenIn) revert BadPath(s);
    }

    /// One v4 swap to the extreme price limit. Returns what the hop took in and paid out.
    /// A hop that pays the caller on its input side, or charges it on its output side, reverts.
    function _swapHop(PoolKey memory k, bool zeroForOne, int256 amountSpecified)
        internal
        returns (uint256 paidIn, uint256 gotOut)
    {
        BalanceDelta d = poolManager.swap(
            k,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: amountSpecified,
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        (int128 inD, int128 outD) = zeroForOne ? (d.amount0(), d.amount1()) : (d.amount1(), d.amount0());
        require(inD <= 0 && outD >= 0, "hop sign");
        paidIn = uint256(uint128(-inD));
        gotOut = uint256(uint128(outD));
    }

    /// Called after every pool hop with what it took and paid. No check here.
    function _checkHop(Ctx memory c, PoolKey memory k, bool zeroForOne, uint256 amtIn, uint256 amtOut, bool exactOut, uint256 s)
        internal
        view
        virtual
    {}

    /// Whether the price checks on hops are left to the swap's own limit. Never here.
    function _isCashOut(Swap memory, uint256) internal view virtual returns (bool) {
        return false;
    }

    /// Called between the trades and the mint when the entry point passes data. Nothing here.
    function _midMove(Ctx memory c, bytes memory mid) internal virtual {}

    /// Called after the mint, before the sweep. No check here.
    function _afterMint(Ctx memory c, uint256[] memory need, uint256 nativeGained) internal view virtual {}

    function _direction(PoolKey memory k, address cur, uint256 s) internal pure returns (bool zeroForOne) {
        if (Currency.unwrap(k.currency0) == cur) return true;
        if (Currency.unwrap(k.currency1) == cur) return false;
        revert BadPath(s);
    }

    function _pay(address token, uint256 amount) internal {
        if (amount == 0) return;
        if (token == address(0)) {
            poolManager.settle{value: amount}();
        } else {
            poolManager.sync(Currency.wrap(token));
            IERC20(token).safeTransfer(address(poolManager), amount);
            poolManager.settle();
        }
    }

    // ---------------------------------------------------------------- mint and sweep

    /// The most shares s with ceil(B_i * s / S) <= have_i for every asset: min of floor(have_i * S / B_i).
    function _maxShares(Ctx memory c) internal view returns (uint256 best) {
        uint256 supply = IComposite(c.to).totalSupply();
        best = type(uint256).max;
        for (uint256 i; i < c.newAssets.length; ++i) {
            uint256 b = IERC20(c.newAssets[i]).balanceOf(c.to);
            uint256 have = IERC20(c.newAssets[i]).balanceOf(address(this));
            uint256 s = FullMath.mulDiv(have, supply, b);
            if (s < best) best = s;
        }
    }

    /// Takes the old shares from the holder.
    function _pull(address holder, address from, uint256 shares) internal virtual {
        IERC20(from).safeTransferFrom(holder, address(this), shares);
    }

    /// Hands every leftover to the holder and proves nothing stays.
    function _sweep(Ctx memory c) internal virtual {
        for (uint256 i; i < c.tokens.length; ++i) {
            IERC20 t = IERC20(c.tokens[i]);
            uint256 bal = t.balanceOf(address(this));
            if (bal != 0) t.safeTransfer(c.holder, bal);
            bal = t.balanceOf(address(this));
            if (bal != 0) revert Leftover(address(t), bal);
        }
        // old shares: all were redeemed, so a balance here is a stray; hand it on too
        uint256 sh = IERC20(c.from).balanceOf(address(this));
        if (sh != 0) IERC20(c.from).safeTransfer(c.holder, sh);
        uint256 nat = address(this).balance;
        if (nat != 0) {
            (bool ok,) = c.holder.call{value: nat}("");
            if (!ok) revert Leftover(address(0), nat);
        }
    }

    // ---------------------------------------------------------------- helpers

    function _union(address[] memory a, address[] memory b) internal view returns (address[] memory out) {
        address[] memory tmp = new address[](a.length + b.length + 1);
        uint256 n;
        for (uint256 i; i < a.length; ++i) {
            tmp[n++] = a[i];
        }
        for (uint256 i; i < b.length; ++i) {
            if (!_contains(a, b[i])) tmp[n++] = b[i];
        }
        if (!_contains(a, wrapped) && !_contains(b, wrapped)) tmp[n++] = wrapped;
        out = new address[](n);
        for (uint256 i; i < n; ++i) {
            out[i] = tmp[i];
        }
    }

    function _contains(address[] memory list, address x) internal pure returns (bool) {
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == x) return true;
        }
        return false;
    }

    function _indexOf(address[] memory list, address x) internal pure returns (uint256) {
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == x) return i;
        }
        revert TokenNotInRecipes(x);
    }

    function _balance(address token) internal view returns (uint256) {
        return token == address(0) ? address(this).balance : IERC20(token).balanceOf(address(this));
    }

    function _toInt(uint256 x) internal pure returns (int256) {
        require(x <= uint256(int256(type(int128).max)), "amount too large");
        return int256(x);
    }

    function _lock() internal {
        bytes32 slot = LOCK_SLOT;
        uint256 v;
        assembly {
            v := tload(slot)
        }
        if (v != 0) revert Reentrant();
        assembly {
            tstore(slot, 1)
        }
    }

    function _unlock() internal {
        bytes32 slot = LOCK_SLOT;
        assembly {
            tstore(slot, 0)
        }
    }

    function _locked() internal view returns (uint256 v) {
        bytes32 slot = LOCK_SLOT;
        assembly {
            v := tload(slot)
        }
    }

    /// Native HYPE only from the pool manager or WHYPE, and only inside a move.
    receive() external payable {
        if (_locked() == 0) revert UnexpectedNative();
        if (!_nativeFrom(msg.sender)) revert UnexpectedNative();
    }

    function _nativeFrom(address sender) internal view virtual returns (bool) {
        return sender == address(poolManager) || sender == wrapped;
    }
}
