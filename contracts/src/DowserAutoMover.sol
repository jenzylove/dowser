// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";

import {IMontraRegistry} from "./interfaces/IMontra.sol";
import {DowserLineage} from "./DowserLineage.sol";
import {DowserPriceRecorder} from "./DowserPriceRecorder.sol";
import {PriceGuard} from "./PriceGuard.sol";

/// @title DowserAutoMover
/// @notice The keeper moves holders who opted in. Every pool hop must land within the holder's
/// deviation of that pool's recorded TWAP, and the move must use what it trades.
/// Each round still needs the holder's approval of that round's composite; DowserVault removes that.
contract DowserAutoMover is PriceGuard {
    struct OptIn {
        uint16 maxDevBps;
        uint128 maxPerMove; // 0: no cap
    }

    uint256 public constant MAX_DEV_BPS = 2000;

    mapping(address => OptIn) public optIns;

    event OptedIn(address indexed holder, uint256 maxDevBps, uint256 maxPerMove);
    event OptedOut(address indexed holder);

    error NotKeeper();
    error NotOptedIn(address holder);
    error BadBound();
    error OverCap(uint256 shares, uint256 cap);

    constructor(
        DowserLineage lineage_,
        IPoolManager poolManager_,
        IMontraRegistry registry_,
        address wrapped_,
        DowserPriceRecorder recorder_,
        uint256 window_
    ) PriceGuard(lineage_, poolManager_, registry_, wrapped_, recorder_, window_) {}

    function optIn(uint16 maxDeviationBps, uint128 maxPerMoveShares) external {
        if (maxDeviationBps == 0 || maxDeviationBps > MAX_DEV_BPS) revert BadBound();
        optIns[msg.sender] = OptIn(maxDeviationBps, maxPerMoveShares);
        emit OptedIn(msg.sender, maxDeviationBps, maxPerMoveShares);
    }

    function optOut() external {
        delete optIns[msg.sender];
        emit OptedOut(msg.sender);
    }

    /// Keeper only: it is the one party that already chooses the rounds, and it keeps the timing of
    /// moves out of the hands of whoever moves a pool. Nothing is skipped: a frozen coin means the
    /// holder moves themselves.
    function moveFor(
        address holder,
        address from,
        uint256 shares,
        uint256 minNewShares,
        Swap[] calldata swaps,
        uint256 deadline
    ) external returns (address to, uint256 newShares) {
        if (msg.sender != lineage.keeper()) revert NotKeeper();
        OptIn memory o = optIns[holder];
        if (o.maxDevBps == 0) revert NotOptedIn(holder);
        if (o.maxPerMove != 0 && shares > o.maxPerMove) revert OverCap(shares, o.maxPerMove);
        return _move(holder, from, shares, minNewShares, swaps, 0, deadline, o.maxDevBps, "");
    }
}
