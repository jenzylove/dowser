// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {VaultBase} from "./utils/VaultBase.sol";
import {EvilCaller} from "./utils/EvilCaller.sol";
import {MoverCore} from "../src/MoverCore.sol";
import {PriceGuard} from "../src/PriceGuard.sol";
import {DowserVault} from "../src/DowserVault.sol";
import {IComposite} from "../src/interfaces/IMontra.sol";

/// Real Montra composites on the fork, one of whose coins calls back into the vault during a roll.
contract DowserVaultReentrancyTest is VaultBase {
    EvilCaller internal evil;
    address internal EVA;
    address internal EVB;
    DowserVault internal vault;
    address internal alice = makeAddr("alice");

    function setUp() public {
        _setUpFork();
        _deployRecorder();
        evil = new EvilCaller();
        EVA = _evilComposite("EVA", false);
        EVB = _evilComposite("EVB", true);
        vm.startPrank(keeper);
        lineage.append(EVA);
        lineage.append(EVB);
        vm.stopPrank();
        vault = _newVault(EVA);

        // alice mints 10 shares of EVA in kind and deposits them
        uint256 shares = 10e18;
        uint256[] memory need = IComposite(EVA).previewMint(shares);
        address[] memory assets = IComposite(EVA).assets();
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == address(evil)) evil.transfer(alice, need[i]);
            else _acquire(alice, WHYPE, need[i]);
        }
        vm.startPrank(alice);
        for (uint256 i; i < assets.length; ++i) {
            IERC20(assets[i]).approve(EVA, need[i]);
        }
        IComposite(EVA).mint(shares, alice, need);
        IERC20(EVA).approve(address(vault), type(uint256).max);
        vault.deposit(5e18, alice);
        vm.stopPrank();
    }

    function _evilComposite(string memory sym, bool withKntq) internal returns (address c) {
        address[] memory assets = new address[](withKntq ? 3 : 2);
        assets[0] = address(evil);
        assets[1] = WHYPE;
        if (withKntq) assets[2] = KNTQ;
        assets = _sort(assets);
        uint256[] memory u = new uint256[](assets.length);
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == address(evil)) {
                u[i] = 1e18;
                evil.transfer(maker, 1e18);
            } else {
                u[i] = _acquire(maker, assets[i], 0.01 ether);
            }
            vm.prank(maker);
            IERC20(assets[i]).approve(address(FACTORY), u[i]);
        }
        vm.prank(maker);
        c = FACTORY.create(sym, sym, assets, u, 0);
    }

    function _rollExpect(bytes memory call) internal {
        // the old composite paying the vault its coins during the roll's redeem triggers the call
        evil.arm(EVA, address(vault), call);
        vm.prank(keeper);
        vm.expectRevert(MoverCore.Reentrant.selector);
        vault.roll(0, new MoverCore.Swap[](0), block.timestamp);
        assertEq(vault.current(), EVA);
    }

    function test_depositDuringRollReverts() public {
        _rollExpect(abi.encodeCall(DowserVault.deposit, (1, address(evil))));
    }

    function test_withdrawDuringRollReverts() public {
        _rollExpect(abi.encodeCall(DowserVault.withdraw, (1, address(evil))));
    }

    function test_withdrawInKindDuringRollReverts() public {
        _rollExpect(abi.encodeCall(DowserVault.withdrawInKind, (1, address(evil), 0, new uint256[](2))));
    }

    function test_rollDuringWithdrawInKindReverts() public {
        // the other way round: a coin paid out by withdrawInKind calls roll as the keeper cannot,
        // and calls deposit, which the lock refuses
        evil.arm(EVA, address(vault), abi.encodeCall(DowserVault.deposit, (1, address(evil))));
        vm.prank(alice);
        vm.expectRevert(MoverCore.Reentrant.selector);
        vault.withdrawInKind(1e18, alice, 0, new uint256[](2));
    }
}

/// Any sequence of deposits, withdrawals and donations keeps the books whole.
contract DowserVaultFuzzTest is VaultBase {
    address internal A;
    DowserVault internal vault;
    address[3] internal users;

    function setUp() public {
        _setUpFork();
        _deployRecorder();
        address[] memory a = new address[](3);
        a[0] = WHYPE;
        a[1] = KNTQ;
        a[2] = UNSEEN;
        A = _makeComposite("DWSRF", a, 0.05 ether);
        vm.prank(keeper);
        lineage.append(A);
        vault = _newVault(A);
        for (uint256 i; i < 3; ++i) {
            users[i] = address(uint160(0xA11 + i));
            _mintInKind(users[i], A, 0.2 ether);
            vm.prank(users[i]);
            IERC20(A).approve(address(vault), type(uint256).max);
        }
    }

    function testFuzz_booksStayWhole(uint256 seed) public {
        for (uint256 n; n < 12; ++n) {
            uint256 r = uint256(keccak256(abi.encode(seed, n)));
            address u = users[r % 3];
            uint256 op = (r >> 8) % 3;
            if (op == 0) {
                uint256 bal = IERC20(A).balanceOf(u);
                uint256 amt = bal == 0 ? 0 : (r >> 16) % bal + 1;
                if (amt != 0 && vault.previewDeposit(amt) != 0) {
                    vm.prank(u);
                    vault.deposit(amt, u);
                }
            } else if (op == 1) {
                uint256 vb = vault.balanceOf(u);
                uint256 amt = vb == 0 ? 0 : (r >> 16) % vb + 1;
                if (amt != 0 && vault.previewWithdraw(amt) != 0) {
                    vm.prank(u);
                    vault.withdraw(amt, u);
                }
            } else {
                uint256 bal = IERC20(A).balanceOf(u);
                uint256 amt = bal == 0 ? 0 : (r >> 16) % (bal / 100 + 1);
                vm.prank(u);
                IERC20(A).transfer(address(vault), amt); // a gift to everyone in the vault
            }
            _checkBooks();
        }
    }

    function _checkBooks() internal view {
        uint256 held = vault.held();
        uint256 supply = vault.totalSupply();
        uint256 sum;
        for (uint256 i; i < 3; ++i) {
            sum += vault.previewWithdraw(vault.balanceOf(users[i]));
        }
        // nobody can take out more than the vault holds
        assertLe(sum, held);
        // and what holders cannot take is only the virtual holder's slice plus one share-wei of rounding each
        uint256 virtualSlice = (held + 1) * vault.VIRTUAL_SHARES() / (supply + vault.VIRTUAL_SHARES()) + 1;
        assertLe(held - sum, virtualSlice + 3);
    }
}

/// Sixteen asset rounds through the vault: fifteen coins kept, one dropped, one added.
contract DowserVaultGas16Test is VaultBase {
    address internal constant WNVDAX = 0x11265018bF2d5a99fb71EFaE73aD670203C1dF44;
    address internal constant KHYPE = 0x248888D396A546A69A188f3Deb476964e581E9d0;
    address[12] internal LAUNCHES = [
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
    address internal A;
    address internal B;
    DowserVault internal vault;

    function setUp() public {
        _setUpFork();
        _deployRecorder();
        for (uint256 i; i < 12; ++i) {
            if (routeOf[LAUNCHES[i]].length == 0) _route1(LAUNCHES[i], DYNAMIC_FEE, 200, LAUNCH_HOOK);
        }
        _route1(USDC, 3000, 60, address(0));
        _route1(WNVDAX, 3000, 60, address(0));
        _route1(KHYPE, 100, 1, address(0));
        address[] memory a = new address[](16);
        address[] memory b = new address[](16);
        for (uint256 i; i < 12; ++i) {
            a[i] = LAUNCHES[i];
            b[i] = LAUNCHES[i];
            _watch(LAUNCHES[i]);
        }
        a[12] = WHYPE;
        b[12] = WHYPE;
        a[13] = KNTQ;
        b[13] = KNTQ;
        a[14] = USDC;
        b[14] = USDC;
        a[15] = WNVDAX;
        b[15] = KHYPE;
        _watch(KNTQ);
        _watch(USDC);
        _watch(WNVDAX);
        _watch(KHYPE);
        A = _makeComposite("DWSR16A", a, 0.1 ether);
        B = _makeComposite("DWSR16B", b, 0.1 ether);
        vm.startPrank(keeper);
        lineage.append(A);
        lineage.append(B);
        vm.stopPrank();
        vault = _newVault(A); // default 500 bps
        uint256 s = _mintInKind(holder, A, 0.5 ether);
        vm.startPrank(holder);
        IERC20(A).approve(address(vault), s);
        vault.deposit(s, holder);
        vm.stopPrank();
    }

    function test_roll16() public {
        _warm();
        uint256 target = _bestRollTarget(vault);
        MoverCore.Swap[] memory swaps = _vPlanKeep(A, B, vault.held(), target, KEEP_BPS);
        vm.prank(keeper);
        uint256 g = gasleft();
        (, uint256 out) = vault.roll(target, swaps, block.timestamp);
        console2.log("roll gas, 16 assets -> 16 assets:", g - gasleft());
        console2.log("swaps:", swaps.length);
        assertGe(out, target);
        assertEq(vault.current(), B);
    }
}
