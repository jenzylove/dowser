// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";

import {DowserLineage} from "../src/DowserLineage.sol";
import {DowserMover} from "../src/DowserMover.sol";
import {DowserPriceRecorder} from "../src/DowserPriceRecorder.sol";
import {DowserVault} from "../src/DowserVault.sol";
import {ICompositeFactory, ICompositeZap, IMontraRegistry} from "../src/interfaces/IMontra.sol";

/// forge script script/Deploy.s.sol --rpc-url elysium --broadcast --private-key $PK
///
/// Env:
///   KEEPER        the only address that may append rounds and roll the vault
///   FIRST_ROUND   optional: round 1 composite. When set, the broadcaster must be KEEPER: it appends the
///                 round to the lineage and deploys the vault on it. Without it, the vault is not deployed.
///   MAX_DEV_BPS   optional, default 500: the vault's per hop bound against the TWAP
///   MIN_OBS       optional, default 10: least observations in a TWAP window
///   MAX_GAP       optional, default 120: most seconds between observations
///   WINDOW        optional, default 1800: TWAP window in seconds
contract Deploy is Script {
    IMontraRegistry constant REGISTRY = IMontraRegistry(0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7);
    address constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;

    function run() external {
        address keeper = vm.envAddress("KEEPER");
        address firstRound = vm.envOr("FIRST_ROUND", address(0));

        // read from Montra's registry, then pinned as immutables
        ICompositeFactory factory = ICompositeFactory(REGISTRY.get("compositeFactory"));
        IPoolManager pm = IPoolManager(REGISTRY.get("poolManager"));
        ICompositeZap zap = ICompositeZap(REGISTRY.get("compositeZap"));
        require(factory.wrapped() == WHYPE, "factory wraps another token");

        vm.startBroadcast();
        DowserLineage lineage = new DowserLineage(factory, keeper);
        DowserMover mover = new DowserMover(lineage, pm, REGISTRY, WHYPE);
        DowserPriceRecorder recorder =
            new DowserPriceRecorder(pm, vm.envOr("MIN_OBS", uint256(10)), vm.envOr("MAX_GAP", uint256(120)));
        DowserVault vault;
        if (firstRound != address(0)) {
            lineage.append(firstRound); // reverts unless the broadcaster is the keeper
            vault = _vault(lineage, pm, recorder, zap, firstRound);
        }
        vm.stopBroadcast();

        console2.log("lineage ", address(lineage));
        console2.log("mover   ", address(mover));
        console2.log("recorder", address(recorder));
        console2.log("vault   ", address(vault));
        if (firstRound == address(0)) console2.log("vault not deployed: set FIRST_ROUND (as the keeper)");
    }

    function _vault(
        DowserLineage lineage,
        IPoolManager pm,
        DowserPriceRecorder recorder,
        ICompositeZap zap,
        address firstRound
    ) internal returns (DowserVault) {
        return new DowserVault(
            lineage,
            pm,
            REGISTRY,
            WHYPE,
            recorder,
            vm.envOr("WINDOW", uint256(1800)),
            vm.envOr("MAX_DEV_BPS", uint256(500)),
            zap,
            firstRound
        );
    }
}
