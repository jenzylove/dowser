// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";

import {DowserLineage} from "../src/DowserLineage.sol";
import {DowserMover} from "../src/DowserMover.sol";
import {ICompositeFactory, IMontraRegistry} from "../src/interfaces/IMontra.sol";

/// forge script script/Deploy.s.sol --rpc-url elysium --broadcast --private-key $PK
/// KEEPER env var: the only address that may append rounds.
contract Deploy is Script {
    IMontraRegistry constant REGISTRY = IMontraRegistry(0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7);
    address constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;

    function run() external {
        address keeper = vm.envAddress("KEEPER");
        // read from Montra's registry, then pinned as immutables
        ICompositeFactory factory = ICompositeFactory(REGISTRY.get("compositeFactory"));
        IPoolManager pm = IPoolManager(REGISTRY.get("poolManager"));
        require(factory.wrapped() == WHYPE, "factory wraps another token");

        vm.startBroadcast();
        DowserLineage lineage = new DowserLineage(factory, keeper);
        DowserMover mover = new DowserMover(lineage, pm, REGISTRY, WHYPE);
        vm.stopBroadcast();

        console2.log("lineage", address(lineage));
        console2.log("mover", address(mover));
    }
}
