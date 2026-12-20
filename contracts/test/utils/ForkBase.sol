// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {DowserLineage} from "../../src/DowserLineage.sol";
import {DowserMover} from "../../src/DowserMover.sol";
import {MoverCore} from "../../src/MoverCore.sol";
import {IComposite, ICompositeFactory, IMontraRegistry, IWHYPE} from "../../src/interfaces/IMontra.sol";
import {V4Buyer} from "./V4Buyer.sol";

/// Elysium mainnet fork: real factory, real composites, real v4 pools. Nothing Montra is mocked.
abstract contract ForkBase is Test {
    uint256 internal constant FORK_BLOCK = 27998600;

    IMontraRegistry internal constant REGISTRY = IMontraRegistry(0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7);
    ICompositeFactory internal constant FACTORY = ICompositeFactory(0x8263E6DA770ee872c48A57E934Fc633f519205ab);
    IPoolManager internal constant PM = IPoolManager(0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1);
    address internal constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;
    address internal constant LAUNCH_HOOK = 0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC;
    uint24 internal constant DYNAMIC_FEE = 8388608;

    address internal constant KNTQ = 0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0;
    address internal constant MONTRA = 0x063F7Cc5339f92a5FD7BaF3D22233044FdA1F327;
    address internal constant UNSEEN = 0x6d1523348ad84210eE51d08676618fF5DD2B2819;
    address internal constant EACCAT = 0x32193Afd14c53f12c45A4c04ECA9F7Ba98e3ec71;
    address internal constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;
    address internal constant MEGACAP = 0xC76051eC06D24F434D8CcA2929c90af32fEE3a66;

    address internal keeper = makeAddr("keeper");
    address internal maker = makeAddr("maker");
    address internal holder = makeAddr("holder");

    DowserLineage internal lineage;
    DowserMover internal mover;
    V4Buyer internal buyer;

    mapping(address => PoolKey[]) internal routeOf; // native HYPE to token

    function _setUpFork() internal {
        vm.createSelectFork(vm.rpcUrl("elysium"), FORK_BLOCK);
        lineage = new DowserLineage(FACTORY, keeper);
        mover = new DowserMover(lineage, PM, REGISTRY, WHYPE);
        buyer = new V4Buyer(PM);

        _route1(KNTQ, 3000, 60, address(0));
        _route1(UNSEEN, DYNAMIC_FEE, 200, LAUNCH_HOOK);
        _route1(EACCAT, DYNAMIC_FEE, 200, LAUNCH_HOOK);
        // MONTRA is quoted in KNTQ: HYPE -> KNTQ -> MONTRA
        routeOf[MONTRA].push(_key(address(0), KNTQ, 3000, 60, address(0)));
        routeOf[MONTRA].push(_key(MONTRA, KNTQ, DYNAMIC_FEE, 200, LAUNCH_HOOK));
    }

    function _route1(address token, uint24 fee, int24 ts, address hook) internal {
        routeOf[token].push(_key(address(0), token, fee, ts, hook));
    }

    function _key(address a, address b, uint24 fee, int24 ts, address hook) internal pure returns (PoolKey memory) {
        (address c0, address c1) = a < b ? (a, b) : (b, a);
        return PoolKey(Currency.wrap(c0), Currency.wrap(c1), fee, ts, IHooks(hook));
    }

    function _reverse(PoolKey[] memory p) internal pure returns (PoolKey[] memory r) {
        r = new PoolKey[](p.length);
        for (uint256 i; i < p.length; ++i) {
            r[i] = p[p.length - 1 - i];
        }
    }

    // ------------------------------------------------------------ buying and making composites

    function _acquire(address who, address token, uint256 hype) internal returns (uint256 got) {
        vm.deal(address(this), address(this).balance + hype);
        if (token == WHYPE) {
            IWHYPE(WHYPE).deposit{value: hype}();
            IERC20(WHYPE).transfer(who, hype);
            return hype;
        }
        got = buyer.buy{value: hype}(routeOf[token], token, who);
    }

    function _sort(address[] memory a) internal pure returns (address[] memory) {
        for (uint256 i = 1; i < a.length; ++i) {
            address x = a[i];
            uint256 j = i;
            while (j > 0 && a[j - 1] > x) {
                a[j] = a[j - 1];
                --j;
            }
            a[j] = x;
        }
        return a;
    }

    /// Maker buys `hypeEach` of every asset and seeds the first share with all of it.
    function _makeComposite(string memory sym, address[] memory assets, uint256 hypeEach) internal returns (address c) {
        assets = _sort(assets);
        uint256[] memory units = new uint256[](assets.length);
        for (uint256 i; i < assets.length; ++i) {
            units[i] = _acquire(maker, assets[i], hypeEach);
            vm.prank(maker);
            IERC20(assets[i]).approve(address(FACTORY), units[i]);
        }
        vm.prank(maker);
        c = FACTORY.create(sym, sym, assets, units, 0);
        assertTrue(FACTORY.isComposite(c));
    }

    /// Holder buys `hypeEach` of every asset of `c` and mints the most shares it can, in kind.
    function _mintInKind(address who, address c, uint256 hypeEach) internal returns (uint256 shares) {
        address[] memory assets = IComposite(c).assets();
        uint256 supply = IComposite(c).totalSupply();
        shares = type(uint256).max;
        for (uint256 i; i < assets.length; ++i) {
            uint256 got = _acquire(who, assets[i], hypeEach);
            uint256 b = IERC20(assets[i]).balanceOf(c);
            uint256 s = got * supply / b;
            if (s < shares) shares = s;
        }
        uint256[] memory need = IComposite(c).previewMint(shares);
        vm.startPrank(who);
        for (uint256 i; i < assets.length; ++i) {
            IERC20(assets[i]).approve(c, need[i]);
        }
        IComposite(c).mint(shares, who, need);
        // the holder keeps only shares in these tests: park the leftovers elsewhere
        for (uint256 i; i < assets.length; ++i) {
            uint256 left = IERC20(assets[i]).balanceOf(who);
            if (left != 0) IERC20(assets[i]).transfer(address(0xbeef), left);
        }
        vm.stopPrank();
    }

    // ------------------------------------------------------------ the planner

    function _has(address[] memory list, address x) internal pure returns (bool) {
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == x) return true;
        }
        return false;
    }

    function _idx(address[] memory list, address x) internal pure returns (uint256) {
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == x) return i;
        }
        return type(uint256).max;
    }

    /// The swaps that turn what `shares` of `from` redeem for into what `target` shares of `to` need.
    /// Sells first (dropped coins whole, kept coins only their excess), then buys of exact shortfalls.
    function _plan(address from, address to, uint256 shares, uint256 target)
        internal
        view
        returns (MoverCore.Swap[] memory swaps)
    {
        return _planKeep(from, to, shares, target, 0);
    }

    /// As _plan, but a kept coin whose excess is at most keepBps of what the target needs is not sold:
    /// the excess stays behind as dust. Saves a trade through a pool whose fee alone breaks a price bound.
    function _planKeep(address from, address to, uint256 shares, uint256 target, uint256 keepBps)
        internal
        view
        returns (MoverCore.Swap[] memory swaps)
    {
        address[] memory oldA = IComposite(from).assets();
        address[] memory newA = IComposite(to).assets();
        uint256[] memory got = IComposite(from).previewRedeem(shares);
        uint256[] memory need = IComposite(to).previewMint(target);

        MoverCore.Swap[] memory tmp = new MoverCore.Swap[](oldA.length + newA.length);
        uint256 n;
        // sells
        for (uint256 i; i < oldA.length; ++i) {
            uint256 j = _idx(newA, oldA[i]);
            if (j == type(uint256).max) {
                tmp[n++] = _sell(oldA[i], type(uint256).max);
            } else if (got[i] > need[j] + need[j] * keepBps / 10_000) {
                tmp[n++] = _sell(oldA[i], got[i] - need[j]);
            }
        }
        // buys
        for (uint256 j; j < newA.length; ++j) {
            uint256 i = _idx(oldA, newA[j]);
            uint256 have = i == type(uint256).max ? 0 : got[i];
            if (have < need[j]) tmp[n++] = _buy(newA[j], need[j] - have);
        }
        swaps = new MoverCore.Swap[](n);
        for (uint256 k; k < n; ++k) {
            swaps[k] = tmp[k];
        }
    }

    function _sell(address token, uint256 amount) internal view returns (MoverCore.Swap memory w) {
        w.tokenIn = token;
        w.tokenOut = address(0);
        w.amount = amount;
        if (token != WHYPE) w.path = _reverse(routeOf[token]);
    }

    function _buy(address token, uint256 amount) internal view returns (MoverCore.Swap memory w) {
        w.tokenIn = address(0);
        w.tokenOut = token;
        w.amount = amount;
        if (token != WHYPE) {
            w.path = routeOf[token];
            w.exactOut = true;
            w.limit = type(uint256).max;
        }
    }

    /// Does a move of `shares` aimed at `target` new shares go through at this state?
    function _tryMove(address who, address from, address to, uint256 shares, uint256 target)
        internal
        returns (bool ok)
    {
        MoverCore.Swap[] memory swaps = _plan(from, to, shares, target);
        uint256 snap = vm.snapshotState();
        vm.prank(who);
        try mover.move(from, shares, target, swaps, 0, block.timestamp) returns (address, uint256) {
            ok = true;
        } catch {
            ok = false;
        }
        vm.revertToState(snap);
    }

    /// The largest target the plan reaches, found by simulating the move itself (an eth_call off chain).
    function _bestTarget(address who, address from, address to, uint256 shares) internal returns (uint256 lo) {
        uint256 hi = shares;
        lo = 0;
        while (_tryMove(who, from, to, shares, hi)) {
            lo = hi;
            hi *= 2;
        }
        // lo works (or is zero), hi does not
        while (hi - lo > lo / 2000 + 1) {
            uint256 mid = (lo + hi) / 2;
            if (_tryMove(who, from, to, shares, mid)) lo = mid;
            else hi = mid;
        }
    }

    receive() external payable {}
}
