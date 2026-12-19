// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";

import {ForkBase} from "./utils/ForkBase.sol";
import {DowserLineage} from "../src/DowserLineage.sol";
import {DowserMover} from "../src/DowserMover.sol";
import {IComposite} from "../src/interfaces/IMontra.sol";

/// Round A holds WHYPE, KNTQ, MONTRA, UNSEEN. Round B keeps WHYPE, KNTQ, UNSEEN, drops MONTRA, adds EACCAT.
contract DowserMoveTest is ForkBase {
    address internal A;
    address internal B;
    uint256 internal held;

    bytes32 internal constant TRANSFER = keccak256("Transfer(address,address,uint256)");

    function setUp() public {
        _setUpFork();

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
        vm.prank(holder);
        IERC20(A).approve(address(mover), type(uint256).max);
    }

    // ------------------------------------------------------------ lineage

    function test_lineage_order() public view {
        assertEq(lineage.next(A), B);
        assertEq(lineage.next(B), address(0));
        assertEq(lineage.latest(), B);
        assertEq(lineage.rounds(), 2);
        assertEq(lineage.roundOf(A), 1);
        assertEq(lineage.next(MEGACAP), address(0));
    }

    function test_append_onlyKeeper() public {
        vm.expectRevert(DowserLineage.NotKeeper.selector);
        lineage.append(MEGACAP);
    }

    function test_append_onlyRealComposites() public {
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(DowserLineage.NotComposite.selector, USDC));
        lineage.append(USDC);
    }

    function test_append_noRepeat() public {
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(DowserLineage.AlreadyAppended.selector, A));
        lineage.append(A);
    }

    // ------------------------------------------------------------ the happy path

    function test_move_AtoB() public {
        uint256 shares = held;
        uint256 target = _bestTarget(holder, A, B, shares);
        assertGt(target, 0, "no target reachable");
        DowserMover.Swap[] memory swaps = _plan(A, B, shares, target);

        address[] memory oldA = IComposite(A).assets();
        address[] memory newA = IComposite(B).assets();
        uint256[] memory got = IComposite(A).previewRedeem(shares);
        uint256[] memory need = IComposite(B).previewMint(target);

        uint256[] memory before = new uint256[](oldA.length);
        for (uint256 i; i < oldA.length; ++i) {
            before[i] = IERC20(oldA[i]).balanceOf(holder);
        }
        uint256 eaccatBefore = IERC20(EACCAT).balanceOf(holder);
        uint256 nativeBefore = holder.balance;

        vm.recordLogs();
        vm.prank(holder);
        uint256 g = gasleft();
        (address to, uint256 newShares) = mover.move(A, shares, target, swaps, 0, block.timestamp);
        g -= gasleft();
        Vm.Log[] memory logs = vm.getRecordedLogs();
        console2.log("move gas, 4 assets -> 4 assets:", g);
        console2.log("old shares in:", shares);
        console2.log("new shares out:", newShares);
        console2.log("swaps:", swaps.length);

        assertEq(to, B);
        assertGe(newShares, target);
        assertEq(IERC20(A).balanceOf(holder), 0);
        assertEq(IERC20(B).balanceOf(holder), newShares);

        // coins in both recipes moved only by their delta, in one direction
        _checkKeptDeltas(logs, oldA, newA, got, need);

        // the mover keeps nothing
        _assertMoverEmpty(oldA, newA);

        // every leftover came back to the holder (sum checks: holder got at least nothing negative)
        for (uint256 i; i < oldA.length; ++i) {
            assertGe(IERC20(oldA[i]).balanceOf(holder), before[i]);
        }
        assertGe(IERC20(EACCAT).balanceOf(holder), eaccatBefore);
        assertGe(holder.balance, nativeBefore);
    }

    function test_move_withPermit() public {
        uint256 pk = 0xA11CE;
        address alice = vm.addr(pk);
        uint256 shares = _mintInKind(alice, A, 0.2 ether);
        vm.prank(alice);
        IERC20(A).approve(address(mover), type(uint256).max);
        uint256 target = _bestTarget(alice, A, B, shares);
        // _bestTarget needs an allowance; give one, find the target, then take it back and use a permit
        DowserMover.Swap[] memory swaps = _plan(A, B, shares, target);
        DowserMover.Permit memory p = _permit(pk, alice, A, shares);
        vm.prank(alice);
        (, uint256 out) = mover.moveWithPermit(A, shares, target, swaps, 0, block.timestamp, p);
        assertGe(out, target);
        assertEq(IERC20(B).balanceOf(alice), out);
        _assertMoverEmpty(IComposite(A).assets(), IComposite(B).assets());
    }

    // ------------------------------------------------------------ attacks that must fail

    function test_revert_notNextInLineage() public {
        // B is the latest: nothing after it
        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(DowserMover.NotInLineage.selector, B));
        mover.move(B, 1, 0, new DowserMover.Swap[](0), 0, block.timestamp);
        // a real composite that is not a Dowser round
        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(DowserMover.NotInLineage.selector, MEGACAP));
        mover.move(MEGACAP, 1, 0, new DowserMover.Swap[](0), 0, block.timestamp);
    }

    function test_revert_tokenOutsideRecipes() public {
        DowserMover.Swap[] memory swaps = _plan(A, B, held, 1);
        // append a buy of USDC, which neither recipe holds
        DowserMover.Swap[] memory bad = new DowserMover.Swap[](swaps.length + 1);
        for (uint256 i; i < swaps.length; ++i) {
            bad[i] = swaps[i];
        }
        bad[swaps.length].tokenIn = address(0);
        bad[swaps.length].tokenOut = USDC;
        bad[swaps.length].path = new PoolKey[](1);
        bad[swaps.length].path[0] = _key(address(0), USDC, 3000, 60, address(0));
        bad[swaps.length].amount = 1e15;
        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(DowserMover.TokenNotInRecipes.selector, USDC));
        mover.move(A, held, 1, bad, 0, block.timestamp);
    }

    function test_revert_hopThroughOutsideToken() public {
        // sell UNSEEN through a USDC pool: the hop's currency is outside both recipes
        DowserMover.Swap[] memory bad = new DowserMover.Swap[](1);
        bad[0].tokenIn = UNSEEN;
        bad[0].tokenOut = address(0);
        bad[0].path = new PoolKey[](2);
        bad[0].path[0] = _key(UNSEEN, USDC, 3000, 60, address(0));
        bad[0].path[1] = _key(address(0), USDC, 3000, 60, address(0));
        bad[0].amount = 1;
        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(DowserMover.TokenNotInRecipes.selector, USDC));
        mover.move(A, held, 0, bad, 0, block.timestamp);
    }

    function test_revert_unlistedHook() public {
        address evilHook = makeAddr("evilHook");
        DowserMover.Swap[] memory bad = new DowserMover.Swap[](1);
        bad[0].tokenIn = MONTRA;
        bad[0].tokenOut = address(0);
        bad[0].path = new PoolKey[](1);
        bad[0].path[0] = _key(address(0), MONTRA, 3000, 60, evilHook);
        bad[0].amount = type(uint256).max;
        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(DowserMover.HookNotListed.selector, evilHook));
        mover.move(A, held, 0, bad, 0, block.timestamp);
    }

    function test_revert_roundTrip() public {
        DowserMover.Swap[] memory bad = new DowserMover.Swap[](2);
        bad[0] = _sell(KNTQ, 1e18);
        bad[1] = _buy(KNTQ, 1e18);
        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(DowserMover.RoundTrip.selector, KNTQ));
        mover.move(A, held, 0, bad, 0, block.timestamp);
    }

    function test_revert_oversellKeptCoin() public {
        uint256 target = _bestTarget(holder, A, B, held);
        // sell every UNSEEN even though B keeps it and the target needs it
        DowserMover.Swap[] memory bad = new DowserMover.Swap[](1);
        bad[0] = _sell(UNSEEN, type(uint256).max);
        uint256 needU = IComposite(B).previewMint(target)[_idx(IComposite(B).assets(), UNSEEN)];
        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(DowserMover.OversoldKeptCoin.selector, UNSEEN, 0, needU));
        mover.move(A, held, target, bad, 0, block.timestamp);
    }

    function test_revert_minNewSharesNotMet() public {
        uint256 target = _bestTarget(holder, A, B, held);
        DowserMover.Swap[] memory swaps = _plan(A, B, held, target);
        // learn what this exact plan mints
        uint256 snap = vm.snapshotState();
        vm.prank(holder);
        (, uint256 out) = mover.move(A, held, target, swaps, 0, block.timestamp);
        vm.revertToState(snap);
        // one share-wei more than it can mint must fail, by the share floor or the kept coin floor
        vm.prank(holder);
        try mover.move(A, held, out + 1, swaps, 0, block.timestamp) {
            revert("should not pass");
        } catch (bytes memory err) {
            bytes4 sel = bytes4(err);
            assertTrue(sel == DowserMover.TooFewShares.selector || sel == DowserMover.OversoldKeptCoin.selector);
        }
    }

    function test_revert_tooFewShares_exact() public {
        // no swaps at all: MONTRA is not wanted and EACCAT is missing, so zero new shares
        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(DowserMover.TooFewShares.selector, 0, 1));
        mover.move(A, held, 1, new DowserMover.Swap[](0), 0, block.timestamp);
    }

    function test_revert_expired() public {
        vm.warp(block.timestamp + 100);
        uint256 dl = block.timestamp - 1;
        vm.prank(holder);
        vm.expectRevert(abi.encodeWithSelector(DowserMover.Expired.selector, dl));
        mover.move(A, held, 0, new DowserMover.Swap[](0), 0, dl);
    }

    function test_revert_callbackFromOutside() public {
        vm.expectRevert(DowserMover.NotPoolManager.selector);
        mover.unlockCallback("");
        // even the pool manager address cannot call it outside a move
        vm.prank(address(PM));
        vm.expectRevert(DowserMover.NotPoolManager.selector);
        mover.unlockCallback("");
    }

    function test_revert_strayNative() public {
        vm.deal(address(this), 1 ether);
        (bool ok,) = address(mover).call{value: 1}("");
        assertFalse(ok);
    }

    // ------------------------------------------------------------ fuzz: any slice of a holding moves clean

    function testFuzz_moveSlice(uint256 bps) public {
        bps = bound(bps, 500, 10_000);
        uint256 shares = held * bps / 10_000;
        uint256 full = _bestTarget(holder, A, B, held);
        // a smaller trade costs less per unit, so the pro rata target of the full move is reachable
        uint256 target = full * bps / 10_000;
        if (target == 0) target = 1;
        DowserMover.Swap[] memory swaps = _plan(A, B, shares, target);
        vm.prank(holder);
        (, uint256 out) = mover.move(A, shares, target, swaps, 0, block.timestamp);
        assertGe(out, target);
        assertEq(IERC20(A).balanceOf(holder), held - shares);
        _assertMoverEmpty(IComposite(A).assets(), IComposite(B).assets());
    }

    // ------------------------------------------------------------ helpers

    function _checkKeptDeltas(
        Vm.Log[] memory logs,
        address[] memory oldA,
        address[] memory newA,
        uint256[] memory got,
        uint256[] memory need
    ) internal view {
        for (uint256 j; j < newA.length; ++j) {
            uint256 i = _idx(oldA, newA[j]);
            if (i == type(uint256).max) continue;
            (uint256 toPm, uint256 fromPm) = _pmFlows(logs, newA[j]);
            if (newA[j] == WHYPE) {
                // WHYPE moves by wrap and unwrap, never through a pool
                assertEq(toPm + fromPm, 0);
            } else if (got[i] >= need[j]) {
                assertEq(fromPm, 0, "kept coin bought while in excess");
                assertEq(toPm, got[i] - need[j], "kept coin sold beyond its excess");
            } else {
                assertEq(toPm, 0, "kept coin sold while short");
                assertEq(fromPm, need[j] - got[i], "kept coin bought beyond its shortfall");
            }
            console2.log("kept coin", newA[j]);
            console2.log("  sold to pool", toPm);
            console2.log("  bought from pool", fromPm);
        }
    }

    function _assertMoverEmpty(address[] memory oldA, address[] memory newA) internal view {
        for (uint256 i; i < oldA.length; ++i) {
            assertEq(IERC20(oldA[i]).balanceOf(address(mover)), 0, "mover kept an old asset");
        }
        for (uint256 i; i < newA.length; ++i) {
            assertEq(IERC20(newA[i]).balanceOf(address(mover)), 0, "mover kept a new asset");
        }
        assertEq(IERC20(A).balanceOf(address(mover)), 0);
        assertEq(IERC20(B).balanceOf(address(mover)), 0);
        assertEq(address(mover).balance, 0, "mover kept HYPE");
        for (uint256 i; i < newA.length; ++i) {
            assertEq(IERC20(newA[i]).allowance(address(mover), B), 0, "approval left open");
        }
    }

    /// Sum of `token` sent by the mover to the pool manager, and by the pool manager to the mover.
    function _pmFlows(Vm.Log[] memory logs, address token) internal view returns (uint256 toPm, uint256 fromPm) {
        for (uint256 i; i < logs.length; ++i) {
            Vm.Log memory l = logs[i];
            if (l.emitter != token || l.topics.length != 3 || l.topics[0] != TRANSFER) continue;
            address f = address(uint160(uint256(l.topics[1])));
            address t = address(uint160(uint256(l.topics[2])));
            uint256 v = abi.decode(l.data, (uint256));
            if (f == address(mover) && t == address(PM)) toPm += v;
            if (f == address(PM) && t == address(mover)) fromPm += v;
        }
    }

    function _permit(uint256 pk, address owner, address token, uint256 value)
        internal
        returns (DowserMover.Permit memory p)
    {
        // drop the allowance _bestTarget used, so the permit is what pays
        vm.prank(owner);
        IERC20(token).approve(address(mover), 0);
        bytes32 domain = IPermitLike(token).DOMAIN_SEPARATOR();
        uint256 nonce = IPermitLike(token).nonces(owner);
        uint256 dl = block.timestamp + 1 hours;
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"),
                owner,
                address(mover),
                value,
                nonce,
                dl
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, keccak256(abi.encodePacked("\x19\x01", domain, structHash)));
        p = DowserMover.Permit(value, dl, v, r, s);
    }
}

interface IPermitLike {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    function nonces(address) external view returns (uint256);
}
