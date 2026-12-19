// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {ForkBase} from "./utils/ForkBase.sol";
import {DowserMover} from "../src/DowserMover.sol";
import {MoverCore} from "../src/MoverCore.sol";
import {IComposite} from "../src/interfaces/IMontra.sol";

/// Sixteen asset rounds: fifteen coins kept, one dropped, one added. Real launch pools on the fork.
contract DowserGas16Test is ForkBase {
    address internal constant WNVDAX = 0x11265018bF2d5a99fb71EFaE73aD670203C1dF44;
    address internal constant KHYPE = 0x248888D396A546A69A188f3Deb476964e581E9d0;

    address[12] internal LAUNCHES = [
        0xBf9bbdcCA34FF3EdF640ced2d78Cc1B02b2382a9, // EQTR
        0x32193Afd14c53f12c45A4c04ECA9F7Ba98e3ec71, // EACCAT
        0x0d442948A8748F0296aF853c85EC054D875c010f, // LEASH
        0xE9C952CD198Ff412113a465D34Ff2C233F6F4ca1, // NUM
        0xd662D66eC991A3eae4EcBdA34327264c53d4cF38, // CHAMELEON
        0x892723Bf41F2E1af70ADb1fF19036810888473a3, // PANTHEON
        0x6d1523348ad84210eE51d08676618fF5DD2B2819, // UNSEEN
        0x1de6DC5e51967671Bbc85244A5cE29aeF141B7D9, // HERMES
        0x594267928A0e4Aa76e34aC441B116E01ff231dF5, // HYDE
        0xd12609Ddb1CD18280C7C14fB2CB5091CFEa37f2D, // LiquidV
        0x5eBd8EfB0ff0387702365Ec0BACcDA20621F54eb, // YTR
        0xA0D3C65d7DE62931C1A0cf62FB9BbDAC7af29215 // CORPUS
    ];

    address internal A;
    address internal B;
    uint256 internal held;

    function setUp() public {
        _setUpFork();
        for (uint256 i; i < LAUNCHES.length; ++i) {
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
        }
        a[12] = WHYPE;
        b[12] = WHYPE;
        a[13] = KNTQ;
        b[13] = KNTQ;
        a[14] = USDC;
        b[14] = USDC;
        a[15] = WNVDAX; // dropped in B
        b[15] = KHYPE; // added in B

        A = _makeComposite("DWSR16A", a, 0.1 ether);
        B = _makeComposite("DWSR16B", b, 0.1 ether);
        vm.startPrank(keeper);
        lineage.append(A);
        lineage.append(B);
        vm.stopPrank();

        held = _mintInKind(holder, A, 0.5 ether);
        vm.prank(holder);
        IERC20(A).approve(address(mover), type(uint256).max);
    }

    function test_move16() public {
        uint256 target = _bestTarget(holder, A, B, held);
        assertGt(target, 0);
        MoverCore.Swap[] memory swaps = _plan(A, B, held, target);
        vm.prank(holder);
        uint256 g = gasleft();
        (, uint256 out) = mover.move(A, held, target, swaps, 0, block.timestamp);
        g -= gasleft();
        console2.log("move gas, 16 assets -> 16 assets:", g);
        console2.log("swaps:", swaps.length);
        console2.log("old shares in:", held);
        console2.log("new shares out:", out);
        assertGe(out, target);
        assertEq(IERC20(B).balanceOf(holder), out);
        assertEq(address(mover).balance, 0);
        address[] memory na = IComposite(B).assets();
        for (uint256 i; i < na.length; ++i) {
            assertEq(IERC20(na[i]).balanceOf(address(mover)), 0);
        }
        assertEq(IERC20(WNVDAX).balanceOf(address(mover)), 0);
    }
}
