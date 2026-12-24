// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";

import {VaultBase} from "./utils/VaultBase.sol";
import {MoverCore} from "../src/MoverCore.sol";
import {DowserDesk} from "../src/DowserDesk.sol";
import {DowserLineage} from "../src/DowserLineage.sol";
import {DowserPriceRecorder} from "../src/DowserPriceRecorder.sol";
import {DowserVault} from "../src/DowserVault.sol";
import {IComposite, ICompositeZap} from "../src/interfaces/IMontra.sol";

/// Rest by making the basket, not buying it. The vault holds cash; the next round holds cash and Bedrock, Montra's
/// own composite. Inside the roll the vault unwraps HYPE and Montra's zap mints new Bedrock shares straight into it.
/// Real Bedrock, real zap, real pools, on a fork of Elysium. Recorder and window as deployed.
contract DowserNestTest is VaultBase {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for *;

    address internal constant BEDROCK = 0x78688be7F30A2c57614eA3ac62ad48bCc8C69806;
    uint256 internal constant W60 = 60;
    uint256 internal constant DEV = 1000;
    uint256 internal constant K = 100_000;

    address internal boss = makeAddr("boss");
    address internal alice = makeAddr("alice");
    DowserDesk internal desk;
    DowserVault internal vault;
    address internal R1;
    PoolKey internal bedrockKey;

    function setUp() public {
        _setUpFork();
        recorder = new DowserPriceRecorder(PM, 4, 30);
        desk = new DowserDesk(PM, FACTORY, boss);
        lineage = desk.lineage();
        keeper = address(desk);
        bedrockKey = _key(address(0), BEDROCK, 3000, 60, address(0));
        routeOf[BEDROCK].push(bedrockKey);
        watched.push(bedrockKey);

        vm.deal(boss, 100 ether);
        R1 = _open(_seedCash(1e15), 1e15);
        vault = new DowserVault(lineage, PM, REGISTRY, WHYPE, recorder, W60, DEV, ZAP, R1);
        vm.prank(boss);
        desk.setVault(vault);

        uint256 a = _mintInKind(alice, R1, 1 ether);
        vm.startPrank(alice);
        IERC20(R1).approve(address(vault), type(uint256).max);
        vault.deposit(a, alice);
        vm.stopPrank();
        _warm60();
    }

    // ------------------------------------------------------------ helpers

    function _seedCash(uint256 w) internal pure returns (DowserDesk.Seed memory s) {
        s.name = "Dowser";
        s.symbol = "DWSR";
        s.assets = new address[](1);
        s.assets[0] = WHYPE;
        s.units = new uint256[](1);
        s.units[0] = w;
        s.paths = new PoolKey[][](1);
    }

    /// Cash and Bedrock, sorted: Bedrock's address is below WHYPE's.
    function _seedRest(uint256 w, uint256 b) internal view returns (DowserDesk.Seed memory s) {
        s.name = "Dowser";
        s.symbol = "DWSR";
        s.assets = new address[](2);
        s.assets[0] = BEDROCK;
        s.assets[1] = WHYPE;
        s.units = new uint256[](2);
        s.units[0] = b;
        s.units[1] = w;
        s.paths = new PoolKey[][](2);
        s.paths[0] = routeOf[BEDROCK];
    }

    function _open(DowserDesk.Seed memory s, uint256 value) internal returns (address c) {
        vm.prank(boss);
        c = desk.open{value: value}(s);
    }

    function _warm60() internal {
        for (uint256 t; t < 70; t += 10) {
            _step(10);
            recorder.poke(watched);
        }
    }

    function _cash() internal view returns (uint256) {
        address[] memory a = IComposite(vault.current()).assets();
        uint256[] memory amts = IComposite(vault.current()).previewRedeem(vault.held());
        for (uint256 i; i < a.length; ++i) {
            if (a[i] == WHYPE) return amts[i];
        }
        return 0;
    }

    /// The zap order for `shares` of Bedrock sent to `to`: one route per part, HYPE first.
    function _bedrockBuy(uint256 shares, address to, uint256 cap) internal view returns (ICompositeZap.Buy memory b) {
        address[] memory parts = IComposite(BEDROCK).assets();
        ICompositeZap.ZapKey[][] memory routes = new ICompositeZap.ZapKey[][](parts.length);
        uint256[] memory maxSpend = new uint256[](parts.length);
        for (uint256 i; i < parts.length; ++i) {
            if (parts[i] != WHYPE) routes[i] = _zapKeys(routeOf[parts[i]]);
            maxSpend[i] = cap;
        }
        b = ICompositeZap.Buy(BEDROCK, shares, routes, maxSpend, to, block.timestamp);
    }

    /// HYPE Montra's zap spends to make `shares` of Bedrock right now, measured by doing it and going back.
    function _mintCost(uint256 shares) internal returns (uint256 spent) {
        uint256 snap = vm.snapshotState();
        address probe = makeAddr("probe");
        vm.deal(probe, 1000 ether);
        ICompositeZap.Buy memory b = _bedrockBuy(shares, probe, type(uint256).max);
        vm.prank(probe);
        ZAP.zapIn{value: 1000 ether}(b);
        spent = 1000 ether - probe.balance;
        vm.revertToState(snap);
    }

    /// HYPE the Bedrock pool charges for `shares` right now, measured the same way.
    function _poolCost(uint256 shares) internal returns (uint256 spent) {
        uint256 snap = vm.snapshotState();
        uint256 probeHype = 0.5 ether;
        uint256 got = _acquire(address(0xcafe), BEDROCK, probeHype);
        spent = probeHype * shares / got;
        vm.revertToState(snap);
    }

    function _unwrap(uint256 amount) internal pure returns (MoverCore.Swap[] memory swaps) {
        swaps = new MoverCore.Swap[](1);
        swaps[0].tokenIn = WHYPE;
        swaps[0].amount = amount;
    }

    /// Plans a rest of `bps` of the vault's cash into Bedrock made through the zap, and the round that holds it.
    struct Plan {
        DowserDesk.Seed s;
        uint256 seedHype;
        MoverCore.Swap[] swaps;
        DowserVault.Nest n;
    }

    function _planRest(uint256 bps) internal returns (Plan memory p) {
        uint256 cash = _cash();
        uint256 held = IERC20(BEDROCK).balanceOf(vault.current()) * vault.held() / IComposite(vault.current()).totalSupply();
        uint256 spend = cash * bps / 10_000;
        uint256 per = _mintCost(1e18);
        uint256 shares = spend * 995 / 1000 * 1e18 / per;
        p.n.buy = _bedrockBuy(shares, address(vault), spend);
        p.n.value = spend;
        p.n.pool = bedrockKey;
        p.swaps = _unwrap(spend);
        p.s = _seedRest((cash - spend) / K, (held + shares) / K);
        p.seedHype = (cash - spend) / K + (held + shares) / K; // far more than the seed's Bedrock costs
    }

    function _run(Plan memory p, uint256 minShares) internal returns (address round, uint256 out) {
        vm.prank(boss);
        uint256 g = gasleft();
        (round, out) = desk.stepNest{value: p.seedHype}(p.s, minShares, p.swaps, p.n, block.timestamp);
        console2.log("stepNest gas:", g - gasleft());
    }

    // ------------------------------------------------------------ tests

    function test_restMakesBedrock_inKind() public {
        uint256 cash0 = _cash();
        uint256 supply0 = IComposite(BEDROCK).totalSupply();
        (uint160 sqrt0,,,) = PM.getSlot0(bedrockKey.toId());
        console2.log("HYPE per Bedrock share, made through the zap:", _mintCost(1e18));
        console2.log("HYPE per Bedrock share, bought in its pool  :", _poolCost(1e18));

        Plan memory p = _planRest(4000);
        (address R2, uint256 out) = _run(p, K * 1e18 * 99 / 100);

        assertEq(vault.current(), R2);
        assertEq(vault.held(), out);
        // the shares are new: Bedrock's own supply grew by what the vault made plus the desk's small seed buy stays
        // in the pool, so the pool's price moved only by that seed
        assertEq(IComposite(BEDROCK).totalSupply() - supply0, p.n.buy.shares, "the vault's Bedrock was minted, not bought");
        (uint160 sqrt1,,,) = PM.getSlot0(bedrockKey.toId());
        assertApproxEqRel(uint256(sqrt1), uint256(sqrt0), 1e14, "the Bedrock pool was left alone");

        // the round holds 40% of the old cash in Bedrock, and nothing of Bedrock's parts is loose in the vault
        uint256[] memory amts = IComposite(R2).previewRedeem(out);
        assertApproxEqRel(amts[1], cash0 * 6000 / 10_000, 2e16, "cash kept");
        assertApproxEqRel(amts[0], p.n.buy.shares, 2e16, "Bedrock held");
        assertEq(IERC20(KNTQ).balanceOf(address(vault)), 0);
        assertEq(IERC20(MONTRA).balanceOf(address(vault)), 0);
        // what was not spent stays as a little idle HYPE, inside the leftover rule
        assertLt(address(vault).balance, p.n.value / 10);
    }

    function test_topUp_addsToBedrockAlreadyHeld() public {
        Plan memory p = _planRest(2000);
        _run(p, K * 1e18 * 99 / 100);
        uint256 first = p.n.buy.shares;
        _warm60();

        p = _planRest(2500);
        (address R3, uint256 out) = _run(p, K * 1e18 * 99 / 100);
        uint256[] memory amts = IComposite(R3).previewRedeem(out);
        assertApproxEqRel(amts[0], first + p.n.buy.shares, 2e16, "both lots held");
    }

    function test_refuses_aMintDearerThanThePoolAllows() public {
        Plan memory p = _planRest(4000);
        // someone runs Bedrock's parts up just before the roll: the same shares now cost far more to make
        _acquire(address(0xbeef), MONTRA, 400 ether);
        _acquire(address(0xbeef), KNTQ, 400 ether);
        uint256 dear = _mintCost(p.n.buy.shares);
        assertGt(dear, p.n.value, "the parts did not move enough for this test");
        // a careless keeper raises its own caps to get the mint through; the vault still refuses
        uint256 cash = _cash();
        p.n.value = cash * 9 / 10;
        p.swaps = _unwrap(p.n.value);
        for (uint256 i; i < p.n.buy.maxSpend.length; ++i) {
            p.n.buy.maxSpend[i] = type(uint256).max;
        }
        p.s.units[1] = (cash - p.n.value) / K;
        vm.prank(boss);
        vm.expectPartialRevert(DowserVault.NestTooDear.selector);
        desk.stepNest{value: p.seedHype}(p.s, 1, p.swaps, p.n, block.timestamp);
    }

    function test_refuses_aBasketTheRoundDoesNotHold() public {
        // the next round is cash only, so there is nothing to make
        address R2 = _open(_seedCash(1e15), 1e15);
        assertEq(lineage.next(R1), R2);
        Plan memory p;
        p.n.buy = _bedrockBuy(1e18, address(vault), type(uint256).max);
        p.n.value = 0.5 ether;
        p.n.pool = bedrockKey;
        p.swaps = _unwrap(0.5 ether);
        vm.prank(address(desk));
        vm.expectRevert(abi.encodeWithSelector(MoverCore.TokenNotInRecipes.selector, BEDROCK));
        vault.rollNest(1, p.swaps, p.n, block.timestamp);
    }

    function test_refuses_sharesSentElsewhere_orTheWrongPool() public {
        Plan memory p = _planRest(4000);
        address R2 = _open(p.s, p.seedHype);
        assertEq(lineage.next(R1), R2);

        p.n.buy.to = boss;
        vm.prank(address(desk));
        vm.expectRevert(DowserVault.BadNest.selector);
        vault.rollNest(1, p.swaps, p.n, block.timestamp);

        p.n.buy.to = address(vault);
        p.n.pool = routeOf[KNTQ][0];
        vm.prank(address(desk));
        vm.expectRevert(DowserVault.BadNest.selector);
        vault.rollNest(1, p.swaps, p.n, block.timestamp);
    }

    function test_onlyTheDeskMayRoll_andOnlyItsOwnerMayStep() public {
        Plan memory p = _planRest(4000);
        vm.prank(alice);
        vm.expectRevert(DowserVault.NotKeeper.selector);
        vault.rollNest(1, p.swaps, p.n, block.timestamp);

        vm.deal(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(DowserDesk.NotOwner.selector);
        desk.stepNest{value: p.seedHype}(p.s, 1, p.swaps, p.n, block.timestamp);
    }

    function test_holderLeavesInKind_afterAMint() public {
        Plan memory p = _planRest(4000);
        _run(p, K * 1e18 * 99 / 100);

        uint256 mine = vault.balanceOf(alice);
        vm.prank(alice);
        uint256[] memory out = vault.withdrawInKind(mine, alice, 0, new uint256[](2));
        assertApproxEqRel(out[0], p.n.buy.shares, 2e16, "alice holds the Bedrock the vault made");
        assertEq(IERC20(BEDROCK).balanceOf(alice), out[0]);
        assertEq(IERC20(WHYPE).balanceOf(alice), out[1]);
    }

    function test_adopt_carriesEarlierRoundsIntoANewDesk() public {
        // an earlier desk's rounds: R1 and a second cash round
        address old2 = _open(_seedCash(2e15), 2e15);

        DowserDesk desk2 = new DowserDesk(PM, FACTORY, boss);
        DowserLineage line2 = desk2.lineage();
        address[] memory rounds = new address[](2);
        rounds[0] = R1;
        rounds[1] = old2;

        vm.prank(alice);
        vm.expectRevert(DowserDesk.NotOwner.selector);
        desk2.adopt(rounds);

        vm.prank(boss);
        desk2.adopt(rounds);
        assertEq(line2.rounds(), 2);
        assertEq(line2.roundOf(R1), 1);
        assertEq(line2.next(R1), old2);

        // the new vault starts on the round the old one holds, and a holder moves across in kind
        DowserVault vault2 = new DowserVault(line2, PM, REGISTRY, WHYPE, recorder, W60, DEV, ZAP, R1);
        vm.prank(boss);
        desk2.setVault(vault2);
        uint256 mine = vault.balanceOf(alice);
        vm.startPrank(alice);
        (, uint256 shares) = vault.withdraw(mine, alice);
        IERC20(R1).approve(address(vault2), shares);
        vault2.deposit(shares, alice);
        vm.stopPrank();
        assertEq(vault2.held(), shares);

        // once the vault is set the history is closed
        vm.prank(boss);
        vm.expectRevert(DowserDesk.VaultSet.selector);
        desk2.adopt(rounds);
    }
}
