// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";

import {VaultBase} from "./utils/VaultBase.sol";
import {MoverCore} from "../src/MoverCore.sol";
import {PriceGuard} from "../src/PriceGuard.sol";
import {DowserVault} from "../src/DowserVault.sol";
import {IComposite, ICompositeZap} from "../src/interfaces/IMontra.sol";

/// Round A = WHYPE, KNTQ, MONTRA, UNSEEN. Round B = WHYPE, KNTQ, UNSEEN, EACCAT. Real factory, pools, zap.
contract DowserVaultTest is VaultBase {
    address internal A;
    address internal B;
    DowserVault internal vault;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal attacker = makeAddr("attacker");
    uint256 internal aliceA;
    uint256 internal bobA;

    function setUp() public {
        _setUpFork();
        _deployRecorder();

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

        vault = _newVault(A);
        _watch(KNTQ);
        _watch(UNSEEN);
        _watch(EACCAT);
        watched.push(routeOf[MONTRA][1]);

        aliceA = _mintInKind(alice, A, 0.5 ether);
        bobA = _mintInKind(bob, A, 0.25 ether);
        vm.prank(alice);
        IERC20(A).approve(address(vault), type(uint256).max);
        vm.prank(bob);
        IERC20(A).approve(address(vault), type(uint256).max);
    }

    function _deposit(address who, uint256 amt) internal returns (uint256 v) {
        vm.prank(who);
        v = vault.deposit(amt, who);
    }

    function _withdrawAll(address who) internal returns (address round, uint256 out) {
        uint256 bal = vault.balanceOf(who);
        vm.prank(who);
        (round, out) = vault.withdraw(bal, who);
    }

    function _rollHonest() internal returns (uint256 target, uint256 out) {
        _warm();
        target = _bestRollTarget(vault);
        MoverCore.Swap[] memory swaps = _vPlanKeep(A, B, vault.held(), target, KEEP_BPS);
        vm.prank(keeper);
        uint256 g = gasleft();
        (, out) = vault.roll(target, swaps, block.timestamp);
        console2.log("roll gas, 4 assets -> 4 assets:", g - gasleft());
    }

    // ------------------------------------------------------------ deposit and withdraw

    function test_meta() public view {
        assertEq(vault.name(), "Dowser");
        assertEq(vault.symbol(), "DOWSER");
        assertEq(vault.decimals(), 18);
        assertEq(vault.current(), A);
        assertEq(vault.maxDeviationBps(), 500);
    }

    function test_depositWithdraw_roundTrip() public {
        vm.prank(alice);
        uint256 g = gasleft();
        uint256 v = vault.deposit(aliceA, alice);
        console2.log("deposit gas:", g - gasleft());
        assertEq(vault.held(), aliceA);
        assertEq(vault.balanceOf(alice), v);
        vm.prank(alice);
        g = gasleft();
        (address round, uint256 out) = vault.withdraw(v, alice);
        console2.log("withdraw gas:", g - gasleft());
        assertEq(round, A);
        // the virtual holder keeps under one share-wei per VIRTUAL_SHARES
        assertApproxEqAbs(out, aliceA, 1);
        assertEq(IERC20(A).balanceOf(alice), out);
        assertEq(vault.totalSupply(), 0);
    }

    function test_twoDepositors_proRata() public {
        uint256 va = _deposit(alice, aliceA);
        uint256 vb = _deposit(bob, bobA);
        // same price for both: vault shares in proportion to composite shares
        assertApproxEqRel(va * bobA, vb * aliceA, 1e12);
        (, uint256 outA) = _withdrawAll(alice);
        (, uint256 outB) = _withdrawAll(bob);
        assertApproxEqAbs(outA, aliceA, 2);
        assertApproxEqAbs(outB, bobA, 2);
    }

    function test_withdrawInKind() public {
        uint256 v = _deposit(alice, aliceA);
        uint256[] memory expect = IComposite(A).previewRedeem(vault.previewWithdraw(v));
        address[] memory assets = IComposite(A).assets();
        vm.prank(alice);
        uint256[] memory got = vault.withdrawInKind(v, alice, 0, new uint256[](assets.length));
        for (uint256 i; i < assets.length; ++i) {
            assertEq(got[i], expect[i]);
            assertGe(IERC20(assets[i]).balanceOf(alice), expect[i]);
        }
        assertEq(vault.balanceOf(alice), 0);
    }

    function test_depositHype_throughZap() public {
        // the zap buys exactly 1 share of A along the same routes the planner uses
        address[] memory assets = IComposite(A).assets();
        ICompositeZap.ZapKey[][] memory routes = new ICompositeZap.ZapKey[][](assets.length);
        uint256[] memory maxSpend = new uint256[](assets.length);
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] != WHYPE) routes[i] = _zapKeys(routeOf[assets[i]]);
            maxSpend[i] = type(uint256).max;
        }
        ICompositeZap.Buy memory b = ICompositeZap.Buy(A, 1e18, routes, maxSpend, address(vault), block.timestamp);
        address carol = makeAddr("carol");
        vm.deal(carol, 10 ether);
        vm.prank(carol);
        uint256 g = gasleft();
        uint256 v = vault.depositHype{value: 10 ether}(b, 1, carol);
        console2.log("depositHype gas (zap, 4 assets):", g - gasleft());
        assertEq(vault.held(), 1e18);
        assertEq(vault.balanceOf(carol), v);
        assertEq(address(vault).balance, 0, "vault kept HYPE");
        assertGt(carol.balance, 0, "unspent HYPE not refunded");
        console2.log("HYPE spent for 1 share of A (milli):", (10 ether - carol.balance) / 1e15);
    }

    // ------------------------------------------------------------ roll

    function test_roll_AtoB_thenProRataWithdraw() public {
        uint256 va = _deposit(alice, aliceA);
        uint256 vb = _deposit(bob, bobA);
        (uint256 target, uint256 out) = _rollHonest();
        assertGe(out, target);
        assertEq(vault.current(), B);
        assertEq(vault.held(), out);
        assertEq(IERC20(A).balanceOf(address(vault)), 0);
        console2.log("A shares rolled:", aliceA + bobA);
        console2.log("B shares received:", out);

        (address ra, uint256 outA) = _withdrawAll(alice);
        (address rb, uint256 outB) = _withdrawAll(bob);
        assertEq(ra, B);
        assertEq(rb, B);
        // pro rata on vault shares, to within rounding
        assertApproxEqAbs(outA, out * va / (va + vb), 2);
        assertApproxEqAbs(outB, out * vb / (va + vb), 2);
        assertEq(IERC20(B).balanceOf(alice), outA);
        // dust stays within the leftover rule, idle and counted nowhere
        console2.log("idle HYPE left in the vault (wei):", address(vault).balance);
        assertLt(address(vault).balance, 1e15);
        address[] memory nb = IComposite(B).assets();
        uint256[] memory need = IComposite(B).previewMint(out);
        for (uint256 i; i < nb.length; ++i) {
            assertLe(IERC20(nb[i]).balanceOf(address(vault)), need[i] * MAX_DEV / 10_000 + 1);
        }
        assertEq(IERC20(MONTRA).balanceOf(address(vault)), 0);
    }

    function test_depositAfterRoll_usesNewRound() public {
        _deposit(alice, aliceA);
        _rollHonest();
        // bob still holds A: a deposit now pulls B, which he never approved
        vm.prank(bob);
        vm.expectRevert();
        vault.deposit(bobA, bob);
    }

    // ------------------------------------------------------------ attacks that must fail

    function test_revert_nonKeeperRoll() public {
        _deposit(alice, aliceA);
        vm.prank(attacker);
        vm.expectRevert(DowserVault.NotKeeper.selector);
        vault.roll(0, new MoverCore.Swap[](0), block.timestamp);
    }

    function test_revert_rollPastLatest() public {
        _deposit(alice, aliceA);
        _rollHonest();
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(MoverCore.NotInLineage.selector, B));
        vault.roll(0, new MoverCore.Swap[](0), block.timestamp);
    }

    function test_revert_rollWithOneTxPricePush() public {
        _deposit(alice, aliceA);
        _deposit(bob, bobA);
        _warm();
        uint256 target = _bestRollTarget(vault);
        MoverCore.Swap[] memory swaps = _vPlanKeep(A, B, vault.held(), target, KEEP_BPS);
        _step(1);
        // make EACCAT dear right before the roll, in the same block
        uint256 spent;
        int24 start = _spot(routeOf[EACCAT][0]);
        vm.deal(attacker, 100 ether);
        while (start - _spot(routeOf[EACCAT][0]) < 600) {
            vm.prank(attacker);
            buyer.buy{value: 1 ether}(routeOf[EACCAT], EACCAT, attacker);
            spent += 1 ether;
        }
        recorder.poke(watched);
        vm.prank(keeper);
        try vault.roll(target, swaps, block.timestamp) {
            revert("should not pass");
        } catch (bytes memory err) {
            assertEq(bytes4(err), PriceGuard.PriceOff.selector);
        }
        assertEq(vault.current(), A);
    }

    function test_revert_rollUnderConverts() public {
        _deposit(alice, aliceA);
        _warm();
        uint256 target = _bestRollTarget(vault);
        MoverCore.Swap[] memory lazy = _vPlan(A, B, vault.held(), target / 2);
        vm.prank(keeper);
        try vault.roll(0, lazy, block.timestamp) {
            revert("should not pass");
        } catch (bytes memory err) {
            assertEq(bytes4(err), PriceGuard.TooMuchLeft.selector);
        }
    }

    function test_revert_rollSellsKeptCoinForNoReason() public {
        _deposit(alice, aliceA);
        _warm();
        uint256 target = _bestRollTarget(vault);
        MoverCore.Swap[] memory swaps = _vPlan(A, B, vault.held(), target);
        // sell half of what B needs of KNTQ on top of its excess
        uint256 needK = IComposite(B).previewMint(target)[_idx(IComposite(B).assets(), KNTQ)];
        bool found;
        for (uint256 i; i < swaps.length; ++i) {
            if (swaps[i].tokenIn == KNTQ) {
                swaps[i].amount += needK / 2;
                found = true;
            }
        }
        assertTrue(found, "plan had no KNTQ sale");
        vm.prank(keeper);
        try vault.roll(0, swaps, block.timestamp) {
            revert("should not pass");
        } catch (bytes memory err) {
            assertEq(bytes4(err), PriceGuard.TooMuchLeft.selector);
        }
    }

    // ------------------------------------------------------------ sales into HYPE: the keeper's least out

    function test_revert_saleWithoutLeastOut() public {
        _deposit(alice, aliceA);
        _warm();
        uint256 target = _bestRollTarget(vault);
        MoverCore.Swap[] memory swaps = _planKeep(A, B, vault.held(), target, KEEP_BPS); // least out left at zero
        vm.prank(keeper);
        try vault.roll(target, swaps, block.timestamp) {
            revert("should not pass");
        } catch (bytes memory err) {
            assertEq(bytes4(err), DowserVault.NoSellLimit.selector);
        }
    }

    function test_revert_saleUnderLeastOut() public {
        _deposit(alice, aliceA);
        _warm();
        uint256 target = _bestRollTarget(vault);
        MoverCore.Swap[] memory swaps = _vPlanKeep(A, B, vault.held(), target, KEEP_BPS);
        _limitSells(swaps, 1e30); // more than any sale can raise
        vm.prank(keeper);
        try vault.roll(target, swaps, block.timestamp) {
            revert("should not pass");
        } catch (bytes memory err) {
            assertEq(bytes4(err), MoverCore.Slipped.selector);
        }
    }

    /// MONTRA, sold whole in A to B, crashes 10% in the block of the roll. A TWAP check would refuse to sell;
    /// the vault sells anyway, at or above the keeper's least out.
    function test_saleIntoCrashLands() public {
        _deposit(alice, aliceA);
        _warm();
        _step(1);
        PoolKey[] memory back = _reverse(routeOf[MONTRA]);
        int24 start = _spot(routeOf[MONTRA][1]);
        deal(MONTRA, attacker, 1e30);
        while (_absTicks(_spot(routeOf[MONTRA][1]), start) < 1000) {
            vm.prank(attacker);
            IERC20(MONTRA).transfer(address(buyer), 1e24);
            buyer.sell(back, MONTRA, 1e24, attacker);
        }
        uint256 target = _bestRollTarget(vault);
        assertGt(target, 0, "no roll lands after the crash");
        MoverCore.Swap[] memory swaps = _vPlanKeep(A, B, vault.held(), target, KEEP_BPS);
        vm.prank(keeper);
        vault.roll(target, swaps, block.timestamp);
        assertEq(vault.current(), B);
    }

    function _absTicks(int24 a, int24 b) internal pure returns (int256 d) {
        d = int256(a) - int256(b);
        if (d < 0) d = -d;
    }

    function test_inflationAttack() public {
        // the attacker is first: 1 share-wei, then a donation as large as the victim's deposit
        vm.prank(alice);
        IERC20(A).transfer(attacker, aliceA);
        vm.startPrank(attacker);
        IERC20(A).approve(address(vault), type(uint256).max);
        uint256 vAtt = vault.deposit(1, attacker);
        IERC20(A).transfer(address(vault), aliceA - 1);
        vm.stopPrank();

        uint256 victimIn = bobA;
        uint256 vVic = _deposit(bob, victimIn);
        assertGt(vVic, 0);
        uint256 victimOut = vault.previewWithdraw(vVic);
        uint256 attackerOut = vault.previewWithdraw(vAtt);
        console2.log("victim in / out:", victimIn, victimOut);
        console2.log("attacker in / out:", aliceA, attackerOut);
        uint256 victimLoss = victimIn - victimOut;
        uint256 attackerLoss = aliceA - attackerOut;
        assertLt(victimLoss * 1000, victimIn, "victim lost 0.1% or more");
        assertGt(attackerLoss, victimLoss * 100, "attack paid");
    }

    function test_keeperGone_withdrawForever() public {
        _deposit(alice, aliceA);
        _deposit(bob, bobA);
        // years pass; no pokes, no rolls
        vm.warp(block.timestamp + 3650 days);
        vm.roll(block.number + 1e9);
        (, uint256 outA) = _withdrawAll(alice);
        (, uint256 outB) = _withdrawAll(bob);
        assertApproxEqAbs(outA, aliceA, 2);
        assertApproxEqAbs(outB, bobA, 2);
    }

    function test_strayNativeRefused() public {
        vm.deal(address(this), 1 ether);
        (bool ok,) = address(vault).call{value: 1}("");
        assertFalse(ok);
    }

    function _spot(PoolKeyLike memory k) internal view returns (int24) {
        return _spotOf(k);
    }
}

import {PoolKey as PoolKeyLike} from "v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";

function _spotOf(PoolKeyLike memory k) view returns (int24 tick) {
    (, tick,,) = StateLibrary.getSlot0(IPoolManager(0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1), PoolIdLibrary.toId(k));
}
