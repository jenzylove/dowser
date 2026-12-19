// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {ForkBase} from "./utils/ForkBase.sol";
import {EvilToken} from "./utils/EvilToken.sol";
import {DowserMover} from "../src/DowserMover.sol";
import {MoverCore} from "../src/MoverCore.sol";
import {IComposite} from "../src/interfaces/IMontra.sol";

/// Real Montra composites on the fork, one of whose assets is an attack token that calls back into the mover.
contract DowserReentrancyTest is ForkBase {
    EvilToken internal evil;
    address internal A;
    address internal B;
    uint256 internal held;

    function setUp() public {
        _setUpFork();
        evil = new EvilToken();

        // A = [EVIL, WHYPE], B = [EVIL, WHYPE, KNTQ]
        A = _create2("EVA", address(evil), 1e18, false);
        B = _create2("EVB", address(evil), 1e18, true);
        vm.startPrank(keeper);
        lineage.append(A);
        lineage.append(B);
        vm.stopPrank();

        // holder mints 10 shares of A in kind
        held = 10e18;
        uint256[] memory need = IComposite(A).previewMint(held);
        address[] memory assets = IComposite(A).assets();
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == address(evil)) evil.transfer(holder, need[i]);
            else _acquire(holder, WHYPE, need[i]);
        }
        vm.startPrank(holder);
        for (uint256 i; i < assets.length; ++i) {
            IERC20(assets[i]).approve(A, need[i]);
        }
        IComposite(A).mint(held, holder, need);
        IERC20(A).approve(address(mover), type(uint256).max);
        vm.stopPrank();
    }

    function _create2(string memory sym, address tok, uint256 units, bool withKntq) internal returns (address c) {
        address[] memory assets = new address[](withKntq ? 3 : 2);
        assets[0] = tok;
        assets[1] = WHYPE;
        if (withKntq) assets[2] = KNTQ;
        assets = _sort(assets);
        uint256[] memory u = new uint256[](assets.length);
        for (uint256 i; i < assets.length; ++i) {
            if (assets[i] == tok) {
                u[i] = units;
                evil.transfer(maker, units);
            } else {
                u[i] = _acquire(maker, assets[i], assets[i] == KNTQ ? 0.001 ether : 0.01 ether);
            }
            vm.prank(maker);
            IERC20(assets[i]).approve(address(FACTORY), u[i]);
        }
        vm.prank(maker);
        c = FACTORY.create(sym, sym, assets, u, 0);
    }

    function _plainMove() internal returns (uint256) {
        MoverCore.Swap[] memory swaps = _swaps();
        vm.prank(holder);
        (, uint256 out) = mover.move(A, held, 5e18, swaps, 0, block.timestamp);
        return out;
    }

    function _attack(uint8 mode, address trigger, bytes4 expected) internal {
        MoverCore.Swap[] memory swaps = _swaps();
        evil.arm(mover, trigger, mode, A);
        vm.prank(holder);
        vm.expectRevert(expected);
        mover.move(A, held, 5e18, swaps, 0, block.timestamp);
    }

    function _swaps() internal view returns (MoverCore.Swap[] memory swaps) {
        // unwrap the spare WHYPE, buy the KNTQ B needs with it; spare EVIL comes back in kind
        uint256 target = 5e18;
        address[] memory newA = IComposite(B).assets();
        uint256[] memory need = IComposite(B).previewMint(target);
        uint256 needW = need[_idx(newA, WHYPE)];
        uint256 haveW = IComposite(A).previewRedeem(held)[_idx(IComposite(A).assets(), WHYPE)];
        swaps = new MoverCore.Swap[](2);
        swaps[0] = _sell(WHYPE, haveW - needW);
        swaps[1] = _buy(KNTQ, need[_idx(newA, KNTQ)]);
    }

    function test_baseline_moveWorksWithEvilAsset() public {
        uint256 out = _plainMove();
        assertGe(out, 5e18);
        assertEq(evil.balanceOf(address(mover)), 0);
        assertEq(address(mover).balance, 0);
    }

    function test_reenterMove_duringRedeem() public {
        // the composite paying the mover triggers a nested move
        _attack(1, A, MoverCore.Reentrant.selector);
    }

    function test_reenterMoveWithPermit_duringMint() public {
        // the mover paying the new composite triggers a nested move
        _attack(3, address(mover), MoverCore.Reentrant.selector);
    }

    function test_callbackFromToken_duringRedeem() public {
        _attack(2, A, MoverCore.NotPoolManager.selector);
    }
}
