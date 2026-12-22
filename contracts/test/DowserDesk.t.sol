// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";

import {VaultBase} from "./utils/VaultBase.sol";
import {MoverCore} from "../src/MoverCore.sol";
import {DowserDesk} from "../src/DowserDesk.sol";
import {DowserLineage} from "../src/DowserLineage.sol";
import {DowserPriceRecorder} from "../src/DowserPriceRecorder.sol";
import {DowserVault} from "../src/DowserVault.sol";
import {IComposite} from "../src/interfaces/IMontra.sol";

/// The live shape: a desk opens each round with the keeper's seed and rolls the vault in the same transaction.
/// Round one is cash only (WHYPE). A buy opens WHYPE + UNSEEN; a sell opens cash only again.
/// Recorder and window as deployed: 4 observations, 30 s gaps, 60 s window, 10% bound on buys.
contract DowserDeskTest is VaultBase {
    uint256 internal constant W60 = 60;
    uint256 internal constant DEV = 1000;

    address internal boss = makeAddr("boss");
    address internal alice = makeAddr("alice");
    DowserDesk internal desk;
    DowserVault internal vault;
    address internal R1;
    uint256 internal round;

    function setUp() public {
        _setUpFork();
        recorder = new DowserPriceRecorder(PM, 4, 30);
        desk = new DowserDesk(PM, FACTORY, boss);
        lineage = desk.lineage();
        keeper = address(desk); // the vault takes rolls from the lineage keeper: the desk

        vm.deal(boss, 100 ether);
        R1 = _openCash(1e15);
        vault = new DowserVault(lineage, PM, REGISTRY, WHYPE, recorder, W60, DEV, ZAP, R1);
        vm.prank(boss);
        desk.setVault(vault);

        uint256 a = _mintInKind(alice, R1, 1 ether);
        vm.startPrank(alice);
        IERC20(R1).approve(address(vault), type(uint256).max);
        vault.deposit(a, alice);
        vm.stopPrank();
        _watch(UNSEEN);
    }

    function _seed(address[] memory assets, uint256[] memory units) internal returns (DowserDesk.Seed memory s) {
        round++;
        s.name = string.concat("Dowser ", vm.toString(round));
        s.symbol = string.concat("DWSR", vm.toString(round));
        s.assets = assets;
        s.units = units;
        s.paths = new PoolKey[][](assets.length);
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] != WHYPE) s.paths[i] = routeOf[assets[i]];
        }
    }

    function _cashSeed(uint256 w) internal returns (DowserDesk.Seed memory) {
        address[] memory a = new address[](1);
        a[0] = WHYPE;
        uint256[] memory u = new uint256[](1);
        u[0] = w;
        return _seed(a, u);
    }

    function _openCash(uint256 w) internal returns (address c) {
        DowserDesk.Seed memory s = _cashSeed(w);
        vm.prank(boss);
        c = desk.open{value: w}(s);
    }

    function _warm60() internal {
        for (uint256 t; t < 70; t += 10) {
            _step(10);
            recorder.poke(watched);
        }
    }

    /// Opens under a snapshot, finds the best target and plan, then goes back and runs it as one step.
    function _stepTo(DowserDesk.Seed memory s, uint256 seedHype) internal returns (address c, uint256 out) {
        uint256 snap = vm.snapshotState();
        vm.prank(boss);
        c = desk.open{value: seedHype}(s);
        uint256 target = _bestRollTarget(vault);
        assertGt(target, 0, "no roll lands");
        MoverCore.Swap[] memory swaps = _vPlanKeep(vault.current(), c, vault.held(), target, 0);
        vm.revertToState(snap);
        vm.prank(boss);
        uint256 g = gasleft();
        (c, out) = desk.step{value: seedHype}(s, target, swaps, block.timestamp);
        console2.log("step gas:", g - gasleft());
    }

    function _cash() internal view returns (uint256) {
        address[] memory a = IComposite(vault.current()).assets();
        uint256[] memory amts = IComposite(vault.current()).previewRedeem(vault.held());
        for (uint256 i; i < a.length; ++i) {
            if (a[i] == WHYPE) return amts[i];
        }
        return 0;
    }

    function test_buyThenSell() public {
        uint256 cash0 = _cash();
        console2.log("round one supply per seed:", IComposite(R1).totalSupply());
        _warm60();

        // buy: a fifth of the cash into UNSEEN, the seed in the same ratio at a thousandth of the size
        uint256 spend = cash0 / 5;
        PoolKey[] memory p = routeOf[UNSEEN];
        uint256 snap = vm.snapshotState();
        uint256 q = buyer.buy{value: spend}(p, UNSEEN, address(this));
        vm.revertToState(snap);
        address[] memory a = new address[](2);
        uint256[] memory u = new uint256[](2);
        (a[0], a[1]) = WHYPE < UNSEEN ? (WHYPE, UNSEEN) : (UNSEEN, WHYPE);
        u[WHYPE < UNSEEN ? 0 : 1] = (cash0 - spend) / 1000;
        u[WHYPE < UNSEEN ? 1 : 0] = q / 1000;
        (address r2,) = _stepTo(_seed(a, u), 0.01 ether);
        assertEq(vault.current(), r2);
        assertEq(lineage.roundOf(r2), 2);
        assertGt(IERC20(r2).balanceOf(boss), 0, "seed shares to the owner");
        assertEq(address(desk).balance, 0, "desk keeps no HYPE");

        // sell: everything back to cash
        _step(30);
        recorder.poke(watched);
        (address r3,) = _stepTo(_cashSeed(1e15), 1e15);
        assertEq(vault.current(), r3);
        uint256 cash1 = _cash();
        console2.log("cash before, after a round trip (milliHYPE):", cash0 / 1e15, cash1 / 1e15);
        assertGt(cash1, cash0 * 95 / 100, "round trip lost more than fees");

        // alice leaves with it all
        uint256 bal = vault.balanceOf(alice);
        vm.prank(alice);
        vault.withdraw(bal, alice);
        assertEq(vault.totalSupply(), 0);
    }

    function test_revert_onlyOwner() public {
        DowserDesk.Seed memory s = _cashSeed(1e15);
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(DowserDesk.NotOwner.selector);
        desk.open{value: 1e15}(s);
        vm.prank(alice);
        vm.expectRevert(DowserDesk.NotOwner.selector);
        desk.roll(0, new MoverCore.Swap[](0), block.timestamp);
    }

    function test_revert_setVaultOnce() public {
        vm.prank(boss);
        vm.expectRevert(DowserDesk.VaultSet.selector);
        desk.setVault(vault);
    }

    function test_revert_vaultRollOnlyFromDesk() public {
        vm.prank(boss);
        vm.expectRevert(DowserVault.NotKeeper.selector);
        vault.roll(0, new MoverCore.Swap[](0), block.timestamp);
    }
}
