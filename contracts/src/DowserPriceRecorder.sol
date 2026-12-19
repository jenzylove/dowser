// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";

/// @title DowserPriceRecorder
/// @notice Anyone can poke a Uniswap v4 pool to record its spot tick. Each pool keeps a ring of
/// observations, at most one per block, with a running sum of tick times seconds. A tick counts from the
/// moment it was recorded until the next observation, so a tick recorded in this block weighs nothing yet.
/// twapTick averages over a window and refuses when the record is too thin.
contract DowserPriceRecorder {
    using PoolIdLibrary for PoolKey;

    struct Obs {
        uint32 time;
        uint32 blockNumber;
        int24 tick;
        int56 tickCum; // sum of tick * seconds up to `time`
    }

    uint256 public constant RING = 4096;

    IPoolManager public immutable poolManager;
    uint256 public immutable minObservations; // least observations inside the window
    uint256 public immutable maxGap; // most seconds between two observations, and from the last one to now

    mapping(PoolId => mapping(uint256 => Obs)) internal _obs;
    mapping(PoolId => uint256) public count; // observations ever written; newest at (count - 1) % RING

    event Poked(PoolId indexed id, int24 tick, uint256 time);

    error NotInitialized(PoolId id);
    error NoObservations(PoolId id);
    error TooSparse(PoolId id, uint256 have, uint256 need);
    error GapTooLarge(PoolId id, uint256 gap);
    error NoCoverage(PoolId id);
    error BadWindow();

    constructor(IPoolManager poolManager_, uint256 minObservations_, uint256 maxGap_) {
        poolManager = poolManager_;
        minObservations = minObservations_;
        maxGap = maxGap_;
    }

    function poke(PoolKey[] calldata keys) external {
        for (uint256 i; i < keys.length; ++i) {
            _poke(keys[i].toId());
        }
    }

    function pokeIds(PoolId[] calldata ids) external {
        for (uint256 i; i < ids.length; ++i) {
            _poke(ids[i]);
        }
    }

    function _poke(PoolId id) internal {
        (uint160 sqrtPriceX96, int24 tick,,) = StateLibrary.getSlot0(poolManager, id);
        if (sqrtPriceX96 == 0) revert NotInitialized(id);
        uint256 n = count[id];
        Obs memory o;
        if (n != 0) {
            Obs memory last = _obs[id][(n - 1) % RING];
            if (last.blockNumber == block.number) return; // one per block; a second poke is a no-op
            o.tickCum = last.tickCum + int56(last.tick) * int56(uint56(block.timestamp - last.time));
        }
        o.time = uint32(block.timestamp);
        o.blockNumber = uint32(block.number);
        o.tick = tick;
        _obs[id][n % RING] = o;
        count[id] = n + 1;
        emit Poked(id, tick, block.timestamp);
    }

    /// Time weighted average tick over the last `window` seconds, rounded down.
    function twapTick(PoolId id, uint256 window) public view returns (int24) {
        if (window == 0 || window > block.timestamp) revert BadWindow();
        uint256 n = count[id];
        if (n == 0) revert NoObservations(id);

        Obs memory newest = _obs[id][(n - 1) % RING];
        if (block.timestamp - newest.time > maxGap) revert GapTooLarge(id, block.timestamp - newest.time);
        int256 cumNow = int256(newest.tickCum) + int256(newest.tick) * int256(block.timestamp - newest.time);

        int256 diff = cumNow - _cumAt(id, n, block.timestamp - window);
        int256 avg = diff / int256(window);
        if (diff < 0 && diff % int256(window) != 0) avg--;
        return int24(avg);
    }

    /// Running sum at `target`, walking back from the newest observation, checking gaps and density.
    function _cumAt(PoolId id, uint256 n, uint256 target) internal view returns (int256) {
        uint256 inWindow;
        uint256 later = block.timestamp;
        uint256 limit = n < RING ? n : RING;
        for (uint256 j; j < limit; ++j) {
            Obs memory o = _obs[id][(n - 1 - j) % RING];
            if (later - o.time > maxGap) revert GapTooLarge(id, later - o.time);
            if (o.time <= target) {
                if (inWindow < minObservations) revert TooSparse(id, inWindow, minObservations);
                return int256(o.tickCum) + int256(o.tick) * int256(target - o.time);
            }
            ++inWindow;
            later = o.time;
        }
        revert NoCoverage(id);
    }

    function twapTickOf(PoolKey calldata key, uint256 window) external view returns (int24) {
        return twapTick(key.toId(), window);
    }

    function observation(PoolId id, uint256 back) external view returns (Obs memory) {
        return _obs[id][(count[id] - 1 - back) % RING];
    }
}
