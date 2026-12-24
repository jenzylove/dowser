// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";

import {IComposite, IMontraRegistry} from "./interfaces/IMontra.sol";
import {DowserLineage} from "./DowserLineage.sol";
import {MoverCore} from "./MoverCore.sol";

/// @title DowserMover
/// @notice The holder moves their own shares to the next round. The holder's minNewShares is the price check.
contract DowserMover is MoverCore {
    constructor(DowserLineage lineage_, IPoolManager poolManager_, IMontraRegistry registry_, address wrapped_)
        MoverCore(lineage_, poolManager_, registry_, wrapped_)
    {}

    function move(address from, uint256 shares, uint256 minNewShares, Swap[] calldata swaps, uint256 skipMask, uint256 deadline)
        external
        returns (address to, uint256 newShares)
    {
        return _move(msg.sender, from, shares, minNewShares, swaps, skipMask, deadline, 0, "");
    }

    /// Same as move, after an ERC-2612 permit on the old composite. A permit that fails
    /// (already used by a front runner) is ignored; the pull then needs the allowance.
    function moveWithPermit(
        address from,
        uint256 shares,
        uint256 minNewShares,
        Swap[] calldata swaps,
        uint256 skipMask,
        uint256 deadline,
        Permit calldata p
    ) external returns (address to, uint256 newShares) {
        try IComposite(from).permit(msg.sender, address(this), p.value, p.deadline, p.v, p.r, p.s) {} catch {}
        return _move(msg.sender, from, shares, minNewShares, swaps, skipMask, deadline, 0, "");
    }
}
