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

/// @title DowserMover
/// @notice Moves a holder from one Dowser composite to the next one in the lineage, in kind.
/// Redeems the old shares, trades only the difference through Uniswap v4, mints the most
/// new shares the assets allow, and hands every leftover back. Holds nothing between calls.
contract DowserMover is IUnlockCallback {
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

    // ---------------------------------------------------------------- entry points

    function move(address from, uint256 shares, uint256 minNewShares, Swap[] calldata swaps, uint256 skipMask, uint256 deadline)
        external
        returns (address to, uint256 newShares)
    {
        return _move(from, shares, minNewShares, swaps, skipMask, deadline);
    }

    /// Same as move, after an ERC-2612 permit on the old composite. A permit that fails
    /// (already used by a front runner) is ignored; the pull then needs the allowance.
    function moveWithPermit(
        address from,
        uint256 shares,
        uint256 minNewShares,
        Swap[] calldata swaps,
        uint256 skipMask,
        uint256 deadline,
        Permit calldata p
    ) external returns (address to, uint256 newShares) {
        try IComposite(from).permit(msg.sender, address(this), p.value, p.deadline, p.v, p.r, p.s) {} catch {}
        return _move(from, shares, minNewShares, swaps, skipMask, deadline);
    }

    // ---------------------------------------------------------------- the move

    struct Ctx {
        address from;
        address to;
        address[] tokens; // every ERC-20 the move may touch: old assets, new assets, WHYPE
        address[] newAssets;
        uint256[] needMin; // what minNewShares needs of each new asset
        address[] hooks; // hooks Montra's registry lists
    }

    function _move(
        address from,
        uint256 shares,
        uint256 minNewShares,
        Swap[] calldata swaps,
        uint256 skipMask,
        uint256 deadline
    ) internal returns (address to, uint256 newShares) {
        _lock();
        if (block.timestamp > deadline) revert Expired(deadline);
        if (shares == 0) revert ZeroShares();
        to = lineage.next(from);
        if (to == address(0)) revert NotInLineage(from);

        Ctx memory c;
        c.from = from;
        c.to = to;
        address[] memory oldAssets = IComposite(from).assets();
        c.newAssets = IComposite(to).assets();
        c.tokens = _union(oldAssets, c.newAssets);
        c.hooks = registry.hooks();

        // claims land before the amounts are read, as mint does
        uint256 mask = IComposite(to).claimMask();
        if (mask != 0) IComposite(to).harvest(mask);
        c.needMin = minNewShares == 0 ? new uint256[](c.newAssets.length) : IComposite(to).previewMint(minNewShares);

        // 1. pull and redeem in kind
        IERC20(from).safeTransferFrom(msg.sender, address(this), shares);
        IComposite(from).redeem(shares, address(this), skipMask, new uint256[](oldAssets.length));

        // 2. trade the difference
        if (swaps.length != 0) {
            _checkSwaps(c, swaps);
            poolManager.unlock(abi.encode(c, swaps));
        }

        // 3. mint the most whole shares the balances allow
        newShares = _maxShares(c);
        if (newShares < minNewShares || newShares == 0) revert TooFewShares(newShares, minNewShares);
        uint256[] memory need = IComposite(to).previewMint(newShares);
        for (uint256 i; i < c.newAssets.length; ++i) {
            IERC20(c.newAssets[i]).forceApprove(to, need[i]);
        }
        IComposite(to).mint(newShares, msg.sender, need);
        for (uint256 i; i < c.newAssets.length; ++i) {
            IERC20(c.newAssets[i]).forceApprove(to, 0);
        }

        // 4. hand back everything left and prove nothing stays
        _sweep(c);

        emit Moved(msg.sender, from, to, shares, newShares);
        _unlock();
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
        for (uint256 s; s < swaps.length; ++s) {
            _runSwap(c, swaps[s], s);
        }
        return "";
    }

    function _runSwap(Ctx memory c, Swap memory w, uint256 s) internal {
        uint256 amountIn;
        uint256 amountOut;
        if (w.path.length == 0) {
            amountIn = w.amount == type(uint256).max ? _balance(w.tokenIn) : w.amount;
            if (w.tokenIn == address(0)) IWHYPE(wrapped).deposit{value: amountIn}();
            else IWHYPE(wrapped).withdraw(amountIn);
            amountOut = amountIn;
        } else if (!w.exactOut) {
            amountIn = w.amount == type(uint256).max ? _balance(w.tokenIn) : w.amount;
            amountOut = _exactIn(w, amountIn, s);
            if (amountOut < w.limit) revert Slipped(s, amountOut, w.limit);
            _pay(w.tokenIn, amountIn);
            poolManager.take(Currency.wrap(w.tokenOut), address(this), amountOut);
        } else {
            amountOut = w.amount;
            amountIn = _exactOut(w, amountOut, s);
            if (amountIn > w.limit) revert Slipped(s, amountIn, w.limit);
            _pay(w.tokenIn, amountIn);
            poolManager.take(Currency.wrap(w.tokenOut), address(this), amountOut);
        }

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
    function _exactIn(Swap memory w, uint256 amountIn, uint256 s) internal returns (uint256 amt) {
        amt = amountIn;
        address cur = w.tokenIn;
        for (uint256 h; h < w.path.length; ++h) {
            PoolKey memory k = w.path[h];
            bool zeroForOne = _direction(k, cur, s);
            BalanceDelta d = poolManager.swap(
                k,
                SwapParams({
                    zeroForOne: zeroForOne,
                    amountSpecified: -_toInt(amt),
                    sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                ""
            );
            (int128 inD, int128 outD) = zeroForOne ? (d.amount0(), d.amount1()) : (d.amount1(), d.amount0());
            if (int256(inD) != -_toInt(amt) || outD <= 0) revert PartialFill(s);
            amt = uint256(uint128(outD));
            cur = zeroForOne ? Currency.unwrap(k.currency1) : Currency.unwrap(k.currency0);
        }
        if (cur != w.tokenOut) revert BadPath(s);
    }

    /// Runs the path backward, exact output at every hop. Returns what the first hop costs.
    function _exactOut(Swap memory w, uint256 amountOut, uint256 s) internal returns (uint256 amt) {
        amt = amountOut;
        address cur = w.tokenOut;
        for (uint256 h = w.path.length; h > 0; --h) {
            PoolKey memory k = w.path[h - 1];
            // cur is what this hop must pay out
            bool outIs1 = Currency.unwrap(k.currency1) == cur;
            if (!outIs1 && Currency.unwrap(k.currency0) != cur) revert BadPath(s);
            bool zeroForOne = outIs1;
            BalanceDelta d = poolManager.swap(
                k,
                SwapParams({
                    zeroForOne: zeroForOne,
                    amountSpecified: _toInt(amt),
                    sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                ""
            );
            (int128 inD, int128 outD) = zeroForOne ? (d.amount0(), d.amount1()) : (d.amount1(), d.amount0());
            if (int256(outD) != _toInt(amt) || inD >= 0) revert PartialFill(s);
            amt = uint256(uint128(-inD));
            cur = zeroForOne ? Currency.unwrap(k.currency0) : Currency.unwrap(k.currency1);
        }
        if (cur != w.tokenIn) revert BadPath(s);
    }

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

    function _sweep(Ctx memory c) internal {
        for (uint256 i; i < c.tokens.length; ++i) {
            IERC20 t = IERC20(c.tokens[i]);
            uint256 bal = t.balanceOf(address(this));
            if (bal != 0) t.safeTransfer(msg.sender, bal);
            bal = t.balanceOf(address(this));
            if (bal != 0) revert Leftover(address(t), bal);
        }
        // old shares: all were redeemed, so a balance here is a stray; hand it on too
        uint256 sh = IERC20(c.from).balanceOf(address(this));
        if (sh != 0) IERC20(c.from).safeTransfer(msg.sender, sh);
        uint256 nat = address(this).balance;
        if (nat != 0) {
            (bool ok,) = msg.sender.call{value: nat}("");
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
        if (msg.sender != address(poolManager) && msg.sender != wrapped) revert UnexpectedNative();
    }
}
