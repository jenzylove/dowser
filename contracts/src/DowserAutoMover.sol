// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {FullMath} from "v4-core/src/libraries/FullMath.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {IMontraRegistry} from "./interfaces/IMontra.sol";
import {DowserLineage} from "./DowserLineage.sol";
import {DowserPriceRecorder} from "./DowserPriceRecorder.sol";
import {MoverCore} from "./MoverCore.sol";

/// @title DowserAutoMover
/// @notice The keeper moves holders who opted in. Every pool hop must land within the holder's
/// deviation of that pool's recorded TWAP, and the move must use what it trades: what is handed back
/// after the mint may not exceed the same deviation.
contract DowserAutoMover is MoverCore {
    using PoolIdLibrary for PoolKey;

    struct OptIn {
        uint16 maxDevBps;
        uint128 maxPerMove; // 0: no cap
    }

    uint256 public constant MAX_DEV_BPS = 2000;

    DowserPriceRecorder public immutable recorder;
    uint256 public immutable window;

    mapping(address => OptIn) public optIns;

    event OptedIn(address indexed holder, uint256 maxDevBps, uint256 maxPerMove);
    event OptedOut(address indexed holder);

    error NotKeeper();
    error NotOptedIn(address holder);
    error BadBound();
    error OverCap(uint256 shares, uint256 cap);
    error PriceOff(uint256 swapIndex, uint256 amount, uint256 bound);
    error TooMuchLeft(address token, uint256 left, uint256 allowed);

    constructor(
        DowserLineage lineage_,
        IPoolManager poolManager_,
        IMontraRegistry registry_,
        address wrapped_,
        DowserPriceRecorder recorder_,
        uint256 window_
    ) MoverCore(lineage_, poolManager_, registry_, wrapped_) {
        recorder = recorder_;
        window = window_;
    }

    function optIn(uint16 maxDeviationBps, uint128 maxPerMoveShares) external {
        if (maxDeviationBps == 0 || maxDeviationBps > MAX_DEV_BPS) revert BadBound();
        optIns[msg.sender] = OptIn(maxDeviationBps, maxPerMoveShares);
        emit OptedIn(msg.sender, maxDeviationBps, maxPerMoveShares);
    }

    function optOut() external {
        delete optIns[msg.sender];
        emit OptedOut(msg.sender);
    }

    /// Keeper only: it is the one party that already chooses the rounds, and it keeps the timing of
    /// moves out of the hands of whoever moves a pool. Nothing is skipped: a frozen coin means the
    /// holder moves themselves.
    function moveFor(
        address holder,
        address from,
        uint256 shares,
        uint256 minNewShares,
        Swap[] calldata swaps,
        uint256 deadline
    ) external returns (address to, uint256 newShares) {
        if (msg.sender != lineage.keeper()) revert NotKeeper();
        OptIn memory o = optIns[holder];
        if (o.maxDevBps == 0) revert NotOptedIn(holder);
        if (o.maxPerMove != 0 && shares > o.maxPerMove) revert OverCap(shares, o.maxPerMove);
        return _move(holder, from, shares, minNewShares, swaps, 0, deadline, o.maxDevBps);
    }

    // ---------------------------------------------------------------- checks

    /// Selling may not get less than TWAP * (1 - d); buying may not pay more than TWAP * (1 + d).
    function _checkHop(
        Ctx memory c,
        PoolKey memory k,
        bool zeroForOne,
        uint256 amtIn,
        uint256 amtOut,
        bool exactOut,
        uint256 s
    ) internal view override {
        int24 t = recorder.twapTick(k.toId(), window);
        if (!exactOut) {
            uint256 fairOut = quoteAtTick(t, amtIn, zeroForOne);
            uint256 floor = FullMath.mulDiv(fairOut, 10_000 - c.maxDevBps, 10_000);
            if (amtOut < floor) revert PriceOff(s, amtOut, floor);
        } else {
            uint256 fairIn = quoteAtTick(t, amtOut, !zeroForOne);
            uint256 ceiling = FullMath.mulDiv(fairIn, 10_000 + c.maxDevBps, 10_000);
            if (amtIn > ceiling) revert PriceOff(s, amtIn, ceiling);
        }
    }

    /// What is left after the mint must be small: each new coin at most d of what the mint used,
    /// a coin only in the old recipe nothing, HYPE at most d of what the sells raised.
    function _afterMint(Ctx memory c, uint256[] memory need, uint256 nativeGained) internal view override {
        for (uint256 i; i < c.tokens.length; ++i) {
            address t = c.tokens[i];
            uint256 left = IERC20(t).balanceOf(address(this));
            uint256 allowed;
            for (uint256 j; j < c.newAssets.length; ++j) {
                if (c.newAssets[j] == t) allowed = FullMath.mulDiv(need[j], c.maxDevBps, 10_000) + 1;
            }
            if (left > allowed) revert TooMuchLeft(t, left, allowed);
        }
        uint256 leftNative = address(this).balance;
        uint256 allowedNative = FullMath.mulDiv(nativeGained, c.maxDevBps, 10_000) + 1;
        if (leftNative > allowedNative) revert TooMuchLeft(address(0), leftNative, allowedNative);
    }

    /// Amount of the other currency `amount` is worth at `tick`. zeroForOne: amount is currency0.
    function quoteAtTick(int24 tick, uint256 amount, bool zeroForOne) public pure returns (uint256) {
        uint160 sp = TickMath.getSqrtPriceAtTick(tick);
        if (sp <= type(uint128).max) {
            uint256 r = uint256(sp) * sp;
            return zeroForOne ? FullMath.mulDiv(r, amount, 1 << 192) : FullMath.mulDiv(1 << 192, amount, r);
        }
        uint256 r128 = FullMath.mulDiv(sp, sp, 1 << 64);
        return zeroForOne ? FullMath.mulDiv(r128, amount, 1 << 128) : FullMath.mulDiv(1 << 128, amount, r128);
    }
}
