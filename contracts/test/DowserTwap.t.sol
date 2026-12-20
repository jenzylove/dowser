// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";

import {ForkBase} from "./utils/ForkBase.sol";
import {MoverCore} from "../src/MoverCore.sol";
import {DowserPriceRecorder} from "../src/DowserPriceRecorder.sol";
import {DowserAutoMover} from "../src/DowserAutoMover.sol";
import {PriceGuard} from "../src/PriceGuard.sol";
import {IComposite} from "../src/interfaces/IMontra.sol";

/// Round A = WHYPE, KNTQ, MONTRA, UNSEEN. Round B = WHYPE, KNTQ, UNSEEN, EACCAT.
/// The recorder watches the four pools those coins trade in. Elysium blocks are about 0.15 s.
contract DowserTwapTest is ForkBase {
    using PoolIdLibrary for PoolKey;

    uint256 internal constant WINDOW = 1800; // 30 min
    uint256 internal constant MIN_OBS = 10;
    uint256 internal constant MAX_GAP = 120;
    uint256 internal constant STEP = 30; // keeper pokes every 30 s
    uint256 internal constant BLOCKS_PER_SEC = 6; // 0.15 s blocks, rounded

    DowserPriceRecorder internal recorder;
    DowserAutoMover internal auto_;
    address internal A;
    address internal B;
    uint256 internal held;
    PoolKey[] internal keys;
    address internal attacker = makeAddr("attacker");

    function setUp() public {
        _setUpFork();
        recorder = new DowserPriceRecorder(PM, MIN_OBS, MAX_GAP);
        auto_ = new DowserAutoMover(lineage, PM, REGISTRY, WHYPE, recorder, WINDOW);

        address[] memory a = new address[](4);
        a[0] = WHYPE;
        a[1] = KNTQ;
        a[2] = MONTRA;
        a[3] = UNSEEN;
        A = _makeComposite("DWSR1", a, 0.05 ether);
        address[] memory b = new address[](4);
        b[0] = WHYPE;
        b[1] = KNTQ;
        b[2] = UNSEEN;
        b[3] = EACCAT;
        B = _makeComposite("DWSR2", b, 0.05 ether);
        vm.startPrank(keeper);
        lineage.append(A);
        lineage.append(B);
        vm.stopPrank();

        held = _mintInKind(holder, A, 0.5 ether);
        vm.startPrank(holder);
        IERC20(A).approve(address(mover), type(uint256).max); // for the planner's simulation
        IERC20(A).approve(address(auto_), type(uint256).max);
        vm.stopPrank();

        keys.push(routeOf[KNTQ][0]); // plain v4 pool, 0.3%
        keys.push(routeOf[MONTRA][1]); // launch pool, MONTRA / KNTQ
        keys.push(routeOf[UNSEEN][0]); // launch pool, HYPE / UNSEEN
        keys.push(routeOf[EACCAT][0]); // launch pool, HYPE / EACCAT
    }

    // ------------------------------------------------------------ helpers

    function _step(uint256 secs) internal {
        vm.warp(block.timestamp + secs);
        vm.roll(block.number + secs * BLOCKS_PER_SEC);
    }

    /// Honest keeper: a poke every STEP seconds for `secs`.
    function _warm(uint256 secs) internal {
        for (uint256 t; t < secs; t += STEP) {
            _step(STEP);
            recorder.poke(keys);
        }
    }

    function _spot(PoolKey memory k) internal view returns (int24 tick) {
        (, tick,,) = StateLibrary.getSlot0(PM, k.toId());
    }

    function _twap(PoolKey memory k) internal view returns (int24) {
        return recorder.twapTick(k.toId(), WINDOW);
    }

    function _plan() internal returns (MoverCore.Swap[] memory swaps, uint256 target) {
        target = _bestTarget(holder, A, B, held);
        swaps = _plan(A, B, held, target);
    }

    function _pushBuy(address token, uint256 hype) internal returns (uint256 got) {
        vm.deal(attacker, attacker.balance + hype);
        vm.prank(attacker);
        got = buyer.buy{value: hype}(routeOf[token], token, attacker);
    }

    function _pushSell(address token, uint256 amount) internal returns (uint256 hypeOut) {
        vm.prank(attacker);
        IERC20(token).transfer(address(buyer), amount);
        hypeOut = buyer.sell(_reverse(routeOf[token]), token, amount, attacker);
    }

    function _optIn(address who, uint16 d) internal {
        vm.prank(who);
        auto_.optIn(d, 0);
    }

    // ------------------------------------------------------------ (a) the recorder reads real pools

    function test_a_recorderReadsLaunchAndPlainPools() public {
        recorder.poke(keys);
        for (uint256 i; i < keys.length; ++i) {
            PoolId id = keys[i].toId();
            (uint160 sp, int24 tick, uint24 protoFee, uint24 lpFee) = StateLibrary.getSlot0(PM, id);
            DowserPriceRecorder.Obs memory o = recorder.observation(id, 0);
            assertEq(o.tick, tick);
            assertGt(sp, 0);
            console2.log("pool", i);
            console2.log("  hooks", address(keys[i].hooks));
            console2.log("  tick", int256(tick));
            console2.log("  lpFee (pips)", uint256(lpFee));
            console2.log("  protocolFee", uint256(protoFee));
        }
        _warm(WINDOW + STEP);
        // no trades in between: the average is the spot
        for (uint256 i; i < keys.length; ++i) {
            assertEq(_twap(keys[i]), _spot(keys[i]));
        }
    }

    // ------------------------------------------------------------ (b) honest move passes

    function test_b_honestMoveFor() public {
        _warm(WINDOW + STEP);
        (MoverCore.Swap[] memory swaps, uint256 target) = _plan();

        // the smallest holder bound this honest plan fits in
        uint16[9] memory ds = [uint16(10), 25, 50, 75, 100, 150, 200, 300, 500];
        uint16 minD;
        for (uint256 i; i < ds.length; ++i) {
            uint256 snap = vm.snapshotState();
            _optIn(holder, ds[i]);
            vm.prank(keeper);
            try auto_.moveFor(holder, A, held, target, swaps, block.timestamp) {
                minD = ds[i];
            } catch {}
            vm.revertToState(snap);
            if (minD != 0) break;
        }
        console2.log("smallest deviation bound (bps) an honest plan passes:", uint256(minD));
        assertGt(minD, 0, "honest plan never passed");

        _optIn(holder, 300);
        vm.prank(keeper);
        uint256 g = gasleft();
        (address to, uint256 out) = auto_.moveFor(holder, A, held, target, swaps, block.timestamp);
        g -= gasleft();
        console2.log("moveFor gas, 4 assets, 5 swaps:", g);
        assertEq(to, B);
        assertGe(out, target);
        assertEq(IERC20(B).balanceOf(holder), out);
        assertEq(IERC20(A).balanceOf(holder), 0);
        assertEq(address(auto_).balance, 0);
        address[] memory na = IComposite(B).assets();
        for (uint256 i; i < na.length; ++i) {
            assertEq(IERC20(na[i]).balanceOf(address(auto_)), 0);
        }
        assertEq(IERC20(MONTRA).balanceOf(address(auto_)), 0);
    }

    // ------------------------------------------------------------ (c) one transaction manipulation

    /// Buys `token` with HYPE in 1 HYPE steps until its pool's tick has moved `ticks`. Returns coins and HYPE spent.
    function _pushUp(address token, PoolKey memory k, int256 ticks) internal returns (uint256 got, uint256 spent) {
        int256 start = _spot(k);
        while (_absDiff(_spot(k), start) < ticks) {
            got += _pushBuy(token, 1 ether);
            spent += 1 ether;
            require(spent <= 500 ether, "pool too deep for the test");
        }
    }

    /// Sells `token` (dealt to the attacker) in steps until its pool's tick has moved `ticks`.
    function _pushDown(address token, PoolKey memory k, int256 ticks, uint256 chunk) internal returns (uint256 sold) {
        int256 start = _spot(k);
        deal(token, attacker, chunk * 400);
        while (_absDiff(_spot(k), start) < ticks) {
            _pushSell(token, chunk);
            sold += chunk;
        }
    }

    function _absDiff(int24 a, int256 b) internal pure returns (int256) {
        int256 d = int256(a) - b;
        return d < 0 ? -d : d;
    }

    /// One transaction: push EACCAT dear (the holder buys it), poke, moveFor, push back. Must revert.
    function test_c_pushMovePushBack_buyLegReverts() public {
        _warm(WINDOW + STEP);
        (MoverCore.Swap[] memory swaps, uint256 target) = _plan();
        _optIn(holder, 300);

        _step(1); // a new block; everything below happens in it, as one transaction would
        int24 before = _spot(keys[3]);
        (uint256 got, uint256 spent) = _pushUp(EACCAT, keys[3], 600);
        recorder.poke(keys); // records the pushed tick, which weighs nothing yet
        console2.log("EACCAT push: HYPE spent (milli)", spent / 1e15);
        console2.log("EACCAT spot tick before push:", int256(before));
        console2.log("EACCAT spot tick after push:", int256(_spot(keys[3])));
        assertEq(_twap(keys[3]), before, "same block poke must not move the TWAP");

        vm.prank(keeper);
        try auto_.moveFor(holder, A, held, target, swaps, block.timestamp) {
            revert("should not pass");
        } catch (bytes memory err) {
            assertEq(bytes4(err), PriceGuard.PriceOff.selector);
        }
        uint256 back = _pushSell(EACCAT, got);
        console2.log("attacker round trip loss (milliHYPE):", (spent - back) / 1e15);
    }

    /// One transaction: dump UNSEEN (the holder sells its excess), poke, moveFor. Must revert.
    function test_c_pushMovePushBack_sellLegReverts() public {
        _warm(WINDOW + STEP);
        (MoverCore.Swap[] memory swaps, uint256 target) = _plan();
        _optIn(holder, 300);
        _step(1);
        uint256 sold = _pushDown(UNSEEN, keys[2], 600, 1_000_000e18);
        recorder.poke(keys);
        console2.log("UNSEEN dumped (whole tokens):", sold / 1e18);
        vm.prank(keeper);
        try auto_.moveFor(holder, A, held, target, swaps, block.timestamp) {
            revert("should not pass");
        } catch (bytes memory err) {
            assertEq(bytes4(err), PriceGuard.PriceOff.selector);
        }
    }

    // ------------------------------------------------------------ (d) manipulation held across blocks

    /// Push EACCAT up and hold it while an honest keeper keeps poking. Measures the TWAP move and the cost.
    function test_d_holdManipulation() public {
        _warm(WINDOW + STEP);
        uint256[4] memory spends = [uint256(0.1 ether), 0.25 ether, 0.5 ether, 1 ether];
        uint256[3] memory holds = [uint256(60), 300, 900];
        for (uint256 s; s < spends.length; ++s) {
            for (uint256 h; h < holds.length; ++h) {
                uint256 snap = vm.snapshotState();
                _holdCase(spends[s], holds[h]);
                vm.revertToState(snap);
            }
        }
    }

    function _holdCase(uint256 spend, uint256 hold) internal {
        PoolKey memory k = keys[3];
        int24 fair = _spot(k);
        int24 twap0 = _twap(k);
        _step(1);
        uint256 got = _pushBuy(EACCAT, spend);
        int24 pushed = _spot(k);
        // what the bought coins are worth at the fair price, in HYPE
        uint256 fairValue = auto_.quoteAtTick(fair, got, false);
        _warm(hold);
        int24 twap1 = _twap(k);
        uint256 back = _pushSell(EACCAT, got);
        console2.log("--- spend (milliHYPE), hold (s):", spend / 1e15, hold);
        console2.log("    spot move (ticks):", int256(pushed) - int256(fair));
        console2.log("    30 min TWAP move (ticks):", int256(twap1) - int256(twap0));
        console2.log("    round trip loss with no arbitrage (microHYPE):", (spend - back) / 1e12);
        console2.log("    loss if arbitraged back to fair (microHYPE):", spend > fairValue ? (spend - fairValue) / 1e12 : 0);
    }

    /// The cheap attack on a sampled oracle: push, poke, push back inside one block, so the pushed tick
    /// is recorded and weighs until the next honest poke. No exposure to arbitrage, only fees.
    function test_d_sampleAttack() public {
        _warm(WINDOW + STEP);
        PoolKey memory k = keys[3];
        int24 twap0 = _twap(k);
        uint256[3] memory samples = [uint256(1), 6, 30];
        for (uint256 i; i < samples.length; ++i) {
            uint256 snap = vm.snapshotState();
            uint256 cost;
            for (uint256 n; n < samples[i]; ++n) {
                _step(STEP); // the attacker lands first in the block where the keeper would poke
                uint256 got = _pushBuy(EACCAT, 1 ether);
                recorder.poke(keys);
                uint256 back = _pushSell(EACCAT, got);
                cost += 1 ether - back;
            }
            _step(1);
            recorder.poke(keys); // honest poke right after
            int24 twap1 = _twap(k);
            console2.log("--- manipulated samples (each 30 s apart, 1 HYPE push):", samples[i]);
            console2.log("    30 min TWAP move (ticks):", int256(twap1) - int256(twap0));
            console2.log("    total cost (microHYPE):", cost / 1e12);
            vm.revertToState(snap);
        }
    }

    /// Same sample attack on thinner launch pools, to see how cost per TWAP tick scales with depth.
    function test_d_sampleAttack_otherPools() public {
        address[3] memory toks = [
            0x892723Bf41F2E1af70ADb1fF19036810888473a3, // PANTHEON
            0x1de6DC5e51967671Bbc85244A5cE29aeF141B7D9, // HERMES
            0x6d1523348ad84210eE51d08676618fF5DD2B2819 // UNSEEN
        ];
        for (uint256 i; i < toks.length; ++i) {
            if (routeOf[toks[i]].length == 0) _route1(toks[i], DYNAMIC_FEE, 200, LAUNCH_HOOK);
            PoolKey[] memory one = new PoolKey[](1);
            one[0] = routeOf[toks[i]][0];
            uint256 snap = vm.snapshotState();
            for (uint256 t; t < WINDOW + STEP; t += STEP) {
                _step(STEP);
                recorder.poke(one);
            }
            int24 twap0 = _twap(one[0]);
            int24 s0 = _spot(one[0]);
            uint256 cost;
            int256 pushTicks;
            for (uint256 n; n < 30; ++n) {
                _step(STEP);
                uint256 got = _pushBuy(toks[i], 0.1 ether);
                if (n == 0) pushTicks = int256(_spot(one[0])) - int256(s0);
                recorder.poke(one);
                cost += 0.1 ether - _pushSell(toks[i], got);
            }
            _step(1);
            recorder.poke(one);
            console2.log("--- pool of", toks[i]);
            console2.log("    spot move of one 0.1 HYPE push (ticks):", pushTicks);
            console2.log("    30 samples over 15 min, 30 min TWAP move (ticks):", int256(_twap(one[0])) - int256(twap0));
            console2.log("    total cost (microHYPE):", cost / 1e12);
            vm.revertToState(snap);
        }
    }

    // ------------------------------------------------------------ gas

    function test_gas_poke16() public {
        address[12] memory launches = [
            0xBf9bbdcCA34FF3EdF640ced2d78Cc1B02b2382a9,
            0x32193Afd14c53f12c45A4c04ECA9F7Ba98e3ec71,
            0x0d442948A8748F0296aF853c85EC054D875c010f,
            0xE9C952CD198Ff412113a465D34Ff2C233F6F4ca1,
            0xd662D66eC991A3eae4EcBdA34327264c53d4cF38,
            0x892723Bf41F2E1af70ADb1fF19036810888473a3,
            0x6d1523348ad84210eE51d08676618fF5DD2B2819,
            0x1de6DC5e51967671Bbc85244A5cE29aeF141B7D9,
            0x594267928A0e4Aa76e34aC441B116E01ff231dF5,
            0xd12609Ddb1CD18280C7C14fB2CB5091CFEa37f2D,
            0x5eBd8EfB0ff0387702365Ec0BACcDA20621F54eb,
            0xA0D3C65d7DE62931C1A0cf62FB9BbDAC7af29215
        ];
        PoolKey[] memory k16 = new PoolKey[](16);
        for (uint256 i; i < 12; ++i) {
            k16[i] = _key(address(0), launches[i], DYNAMIC_FEE, 200, LAUNCH_HOOK);
        }
        k16[12] = _key(address(0), KNTQ, 3000, 60, address(0));
        k16[13] = _key(address(0), USDC, 3000, 60, address(0));
        k16[14] = _key(address(0), 0x11265018bF2d5a99fb71EFaE73aD670203C1dF44, 3000, 60, address(0));
        k16[15] = _key(address(0), 0x248888D396A546A69A188f3Deb476964e581E9d0, 100, 1, address(0));

        uint256 g = gasleft();
        recorder.poke(k16);
        console2.log("poke 16 pools, first ever (new slots):", g - gasleft());
        _step(STEP);
        g = gasleft();
        recorder.poke(k16);
        console2.log("poke 16 pools, steady state:", g - gasleft());
        g = gasleft();
        recorder.poke(k16);
        console2.log("poke 16 pools, same block again (no-op):", g - gasleft());
        for (uint256 t; t < WINDOW + STEP; t += STEP) {
            _step(STEP);
            recorder.poke(k16);
        }
        g = gasleft();
        recorder.twapTick(PoolIdLibrary.toId(k16[0]), WINDOW);
        console2.log("twapTick, 30 min window, 61 observations:", g - gasleft());
    }

    // ------------------------------------------------------------ (e) thin records revert

    function test_e_sparseObservationsRevert() public {
        PoolId id = keys[3].toId();
        // nothing recorded
        vm.expectRevert(abi.encodeWithSelector(DowserPriceRecorder.NoObservations.selector, id));
        recorder.twapTick(id, WINDOW);

        // three pokes: too few, and the window reaches back before the first
        for (uint256 i; i < 3; ++i) {
            _step(STEP);
            recorder.poke(keys);
        }
        vm.expectRevert(abi.encodeWithSelector(DowserPriceRecorder.NoCoverage.selector, id));
        recorder.twapTick(id, WINDOW);

        // a long silence
        _step(MAX_GAP + 1);
        vm.expectRevert(abi.encodeWithSelector(DowserPriceRecorder.GapTooLarge.selector, id, MAX_GAP + 1));
        recorder.twapTick(id, 60);

        // pokes every 100 s cover the window but give fewer than MIN_OBS inside it
        DowserPriceRecorder r2 = new DowserPriceRecorder(PM, MIN_OBS, MAX_GAP);
        for (uint256 i; i < 25; ++i) {
            _step(100);
            r2.poke(keys);
        }
        vm.expectRevert(abi.encodeWithSelector(DowserPriceRecorder.TooSparse.selector, id, 9, MIN_OBS));
        r2.twapTick(id, 900);

        // and the mover refuses to trade on it
        (MoverCore.Swap[] memory swaps, uint256 target) = _plan();
        _optIn(holder, 300);
        vm.prank(keeper);
        vm.expectRevert();
        auto_.moveFor(holder, A, held, target, swaps, block.timestamp);
    }

    // ------------------------------------------------------------ (f) opt in, keeper, bounds

    function test_f_notOptedInReverts() public {
        _warm(WINDOW + STEP);
        (MoverCore.Swap[] memory swaps, uint256 target) = _plan();
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(DowserAutoMover.NotOptedIn.selector, holder));
        auto_.moveFor(holder, A, held, target, swaps, block.timestamp);
    }

    function test_f_optOutStops() public {
        _warm(WINDOW + STEP);
        (MoverCore.Swap[] memory swaps, uint256 target) = _plan();
        _optIn(holder, 300);
        vm.prank(holder);
        auto_.optOut();
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(DowserAutoMover.NotOptedIn.selector, holder));
        auto_.moveFor(holder, A, held, target, swaps, block.timestamp);
    }

    function test_f_onlyKeeper() public {
        _optIn(holder, 300);
        vm.prank(attacker);
        vm.expectRevert(DowserAutoMover.NotKeeper.selector);
        auto_.moveFor(holder, A, held, 0, new MoverCore.Swap[](0), block.timestamp);
    }

    function test_f_capRespected() public {
        vm.prank(holder);
        auto_.optIn(300, uint128(held / 2));
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(DowserAutoMover.OverCap.selector, held, held / 2));
        auto_.moveFor(holder, A, held, 0, new MoverCore.Swap[](0), block.timestamp);
    }

    function test_f_badBounds() public {
        vm.startPrank(holder);
        vm.expectRevert(DowserAutoMover.BadBound.selector);
        auto_.optIn(0, 0);
        vm.expectRevert(DowserAutoMover.BadBound.selector);
        auto_.optIn(2001, 0);
        vm.stopPrank();
    }

    function test_f_tightBoundBlocksHonestPlan() public {
        _warm(WINDOW + STEP);
        (MoverCore.Swap[] memory swaps, uint256 target) = _plan();
        _optIn(holder, 10);
        vm.prank(keeper);
        try auto_.moveFor(holder, A, held, target, swaps, block.timestamp) {
            revert("should not pass");
        } catch (bytes memory err) {
            assertEq(bytes4(err), PriceGuard.PriceOff.selector);
        }
    }

    /// A keeper that trades but does not convert (aims at half the shares) leaves too much behind.
    function test_f_underConvertingPlanReverts() public {
        _warm(WINDOW + STEP);
        uint256 target = _bestTarget(holder, A, B, held);
        MoverCore.Swap[] memory lazy = _plan(A, B, held, target / 2);
        _optIn(holder, 300);
        vm.prank(keeper);
        try auto_.moveFor(holder, A, held, 0, lazy, block.timestamp) {
            revert("should not pass");
        } catch (bytes memory err) {
            assertEq(bytes4(err), PriceGuard.TooMuchLeft.selector);
        }
    }

    /// A keeper that skips the dropped coin (hands MONTRA back instead of selling it) is refused too.
    function test_f_unsoldDroppedCoinReverts() public {
        _warm(WINDOW + STEP);
        (MoverCore.Swap[] memory swaps,) = _plan();
        uint256 n;
        for (uint256 i; i < swaps.length; ++i) {
            if (swaps[i].tokenIn != MONTRA) n++;
        }
        MoverCore.Swap[] memory s2 = new MoverCore.Swap[](n);
        n = 0;
        for (uint256 i; i < swaps.length; ++i) {
            if (swaps[i].tokenIn != MONTRA) s2[n++] = swaps[i];
        }
        _optIn(holder, 300);
        vm.prank(keeper);
        // without MONTRA's HYPE the exact buys cannot be paid, and MONTRA would be left over anyway
        vm.expectRevert();
        auto_.moveFor(holder, A, held, 0, s2, block.timestamp);
    }
}
