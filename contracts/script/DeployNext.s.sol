// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";

import {DowserDesk} from "../src/DowserDesk.sol";
import {DowserLineage} from "../src/DowserLineage.sol";
import {DowserPriceRecorder} from "../src/DowserPriceRecorder.sol";
import {DowserVault} from "../src/DowserVault.sol";
import {ICompositeFactory, ICompositeZap, IMontraRegistry} from "../src/interfaces/IMontra.sol";

/// The vault that can make Bedrock in kind. A new desk carries every round of the first lineage across in order,
/// opens the next round as cash, and the new vault starts on it. Recorder, window and bound as live.
/// forge script script/DeployNext.s.sol --rpc-url elysium --broadcast --private-key $PK
contract DeployNext is Script {
    IMontraRegistry constant REGISTRY = IMontraRegistry(0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7);
    address constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;
    DowserLineage constant FIRST_LINEAGE = DowserLineage(0xCd79E9bFD5BaFAF2e73b8C12F841713EDC9a3493);
    DowserPriceRecorder constant RECORDER = DowserPriceRecorder(0xc8466c84792542A1363fBdE264d0876e4c1D66a5);

    function run() external {
        ICompositeFactory factory = ICompositeFactory(REGISTRY.get("compositeFactory"));
        IPoolManager pm = IPoolManager(REGISTRY.get("poolManager"));
        ICompositeZap zap = ICompositeZap(REGISTRY.get("compositeZap"));
        require(factory.wrapped() == WHYPE, "factory wraps another token");

        uint256 n = FIRST_LINEAGE.rounds();
        address[] memory past = new address[](n);
        for (uint256 i; i < n; ++i) {
            past[i] = FIRST_LINEAGE.roundAt(i + 1);
        }

        vm.startBroadcast();
        DowserDesk desk = new DowserDesk(pm, factory, msg.sender);
        desk.adopt(past);

        DowserDesk.Seed memory s;
        s.name = "Dowser";
        s.symbol = string.concat("DWSR", vm.toString(n + 1));
        s.assets = new address[](1);
        s.assets[0] = WHYPE;
        s.units = new uint256[](1);
        s.units[0] = 1e15;
        s.paths = new PoolKey[][](1);
        address cash = desk.open{value: 1e15}(s);

        DowserVault vault = new DowserVault(desk.lineage(), pm, REGISTRY, WHYPE, RECORDER, 60, 1000, zap, cash);
        desk.setVault(vault);
        vm.stopBroadcast();

        require(desk.lineage().rounds() == n + 1, "history not carried");
        console2.log("desk    ", address(desk));
        console2.log("lineage ", address(desk.lineage()));
        console2.log("round   ", n + 1, cash);
        console2.log("vault   ", address(vault));
    }
}
