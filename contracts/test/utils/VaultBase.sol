// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";

import {ForkBase} from "./ForkBase.sol";
import {MoverCore} from "../../src/MoverCore.sol";
import {PriceGuard} from "../../src/PriceGuard.sol";
import {DowserPriceRecorder} from "../../src/DowserPriceRecorder.sol";
import {DowserVault} from "../../src/DowserVault.sol";
import {ICompositeZap} from "../../src/interfaces/IMontra.sol";

abstract contract VaultBase is ForkBase {
    ICompositeZap internal constant ZAP = ICompositeZap(0x8D92c4691A737840C7555Fc00FbbB84df5190490);
    uint256 internal constant WINDOW = 1800;
    uint256 internal constant STEP = 30;
    uint256 internal constant MAX_DEV = 500;
    /// The keeper's planner leaves kept coin excess under this much as dust instead of selling it.
    uint256 internal constant KEEP_BPS = 0;

    DowserPriceRecorder internal recorder;
    PoolKey[] internal watched;

    function _deployRecorder() internal {
        recorder = new DowserPriceRecorder(PM, 10, 120);
    }

    function _newVault(address firstRound) internal returns (DowserVault) {
        return new DowserVault(lineage, PM, REGISTRY, WHYPE, recorder, WINDOW, MAX_DEV, ZAP, firstRound);
    }

    function _watch(address token) internal {
        PoolKey[] storage r = routeOf[token];
        for (uint256 i; i < r.length; ++i) {
            watched.push(r[i]);
        }
    }

    function _step(uint256 secs) internal {
        vm.warp(block.timestamp + secs);
        vm.roll(block.number + secs * 6);
    }

    /// An honest keeper poking every STEP seconds for a little over the window.
    function _warm() internal {
        for (uint256 t; t < WINDOW + STEP; t += STEP) {
            _step(STEP);
            recorder.poke(watched);
        }
    }

    function _rollLands(DowserVault v, uint256 target) internal returns (bool ok) {
        MoverCore.Swap[] memory swaps = _vPlanKeep(v.current(), lineageNext(v), v.held(), target, KEEP_BPS);
        uint256 snap = vm.snapshotState();
        vm.prank(keeper);
        try v.roll(target, swaps, block.timestamp) returns (address, uint256) {
            ok = true;
        } catch {}
        vm.revertToState(snap);
    }

    /// The vault plans a sale into HYPE with the keeper's least out set. These tests set 1: the sale's own
    /// price is not what they test. The keeper sets a real one from live trades.
    function _vPlanKeep(address from, address to, uint256 shares, uint256 target, uint256 keepBps)
        internal
        view
        returns (MoverCore.Swap[] memory swaps)
    {
        swaps = _planKeep(from, to, shares, target, keepBps);
        _limitSells(swaps, 1);
    }

    function _vPlan(address from, address to, uint256 shares, uint256 target)
        internal
        view
        returns (MoverCore.Swap[] memory)
    {
        return _vPlanKeep(from, to, shares, target, 0);
    }

    function _limitSells(MoverCore.Swap[] memory swaps, uint256 limit) internal view {
        for (uint256 i; i < swaps.length; ++i) {
            MoverCore.Swap memory w = swaps[i];
            if (w.tokenOut == address(0) && w.tokenIn != WHYPE && !w.exactOut && w.path.length != 0) w.limit = limit;
        }
    }

    function lineageNext(DowserVault v) internal view returns (address) {
        return lineage.next(v.current());
    }

    /// The keeper's search, by simulating the roll itself: start above what is reachable and step
    /// down 0.3% at a time until a roll lands. Not a bisection: a low target leaves too much behind
    /// and a mid one may have to sell a high fee coin, so failure is not monotone in the target.
    function _bestRollTarget(DowserVault v) internal returns (uint256 t) {
        t = v.held() * 11 / 10;
        for (uint256 i; i < 300; ++i) {
            if (_rollLands(v, t)) break;
            t = t * 997 / 1000;
            if (i == 299) return 0;
        }
        // then bisect inside the last 0.3% step
        uint256 hi = t * 1000 / 997;
        for (uint256 i; i < 14; ++i) {
            uint256 mid = (t + hi) / 2;
            if (_rollLands(v, mid)) t = mid;
            else hi = mid;
        }
    }

    function _zapKeys(PoolKey[] storage p) internal view returns (ICompositeZap.ZapKey[] memory z) {
        z = new ICompositeZap.ZapKey[](p.length);
        for (uint256 i; i < p.length; ++i) {
            z[i] = ICompositeZap.ZapKey(
                Currency.unwrap(p[i].currency0),
                Currency.unwrap(p[i].currency1),
                p[i].fee,
                p[i].tickSpacing,
                address(p[i].hooks)
            );
        }
    }
}
