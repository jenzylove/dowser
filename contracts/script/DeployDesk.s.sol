// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";

import {DowserDesk} from "../src/DowserDesk.sol";
import {DowserPriceRecorder} from "../src/DowserPriceRecorder.sol";
import {DowserVault} from "../src/DowserVault.sol";
import {ICompositeFactory, ICompositeZap, IMontraRegistry} from "../src/interfaces/IMontra.sol";

/// The live stack: recorder (4 observations, 30 s gaps), desk owned by the broadcaster, round one cash only,
/// vault on a 60 s window with a 10% bound on buys.
/// forge script script/DeployDesk.s.sol --rpc-url elysium --broadcast --private-key $PK
contract DeployDesk is Script {
    IMontraRegistry constant REGISTRY = IMontraRegistry(0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7);
    address constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;

    function run() external {
        ICompositeFactory factory = ICompositeFactory(REGISTRY.get("compositeFactory"));
        IPoolManager pm = IPoolManager(REGISTRY.get("poolManager"));
        ICompositeZap zap = ICompositeZap(REGISTRY.get("compositeZap"));
        require(factory.wrapped() == WHYPE, "factory wraps another token");

        vm.startBroadcast();
        DowserPriceRecorder recorder = new DowserPriceRecorder(pm, 4, 30);
        DowserDesk desk = new DowserDesk(pm, factory, msg.sender);

        DowserDesk.Seed memory s;
        s.name = "Dowser 1";
        s.symbol = "DWSR1";
        s.assets = new address[](1);
        s.assets[0] = WHYPE;
        s.units = new uint256[](1);
        s.units[0] = 1e15;
        s.paths = new PoolKey[][](1);
        address r1 = desk.open{value: 1e15}(s);

        DowserVault vault = new DowserVault(desk.lineage(), pm, REGISTRY, WHYPE, recorder, 60, 1000, zap, r1);
        desk.setVault(vault);
        vm.stopBroadcast();

        console2.log("recorder", address(recorder));
        console2.log("desk    ", address(desk));
        console2.log("lineage ", address(desk.lineage()));
        console2.log("round1  ", r1);
        console2.log("vault   ", address(vault));
    }
}
