// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IComposite, ICompositeFactory} from "./interfaces/IMontra.sol";

/// @title DowserLineage
/// @notice Ordered list of Dowser composites, one per round. Only the keeper appends.
/// Nothing can be removed, reordered or upgraded. The mover reads it to know where a holder goes next.
contract DowserLineage {
    ICompositeFactory public immutable factory;
    address public immutable keeper;

    address[] internal _rounds;
    /// 1 based round of a composite, 0 if not in the lineage
    mapping(address => uint256) public roundOf;

    event RoundAppended(uint256 indexed round, address indexed composite, bytes32 recipeHash);

    error NotKeeper();
    error NotComposite(address composite);
    error AlreadyAppended(address composite);
    error ZeroAddress();

    constructor(ICompositeFactory factory_, address keeper_) {
        if (address(factory_) == address(0) || keeper_ == address(0)) revert ZeroAddress();
        factory = factory_;
        keeper = keeper_;
    }

    function append(address composite) external returns (uint256 round) {
        if (msg.sender != keeper) revert NotKeeper();
        // the factory vouches for the code; a clone it did not make is refused
        if (!factory.isComposite(composite)) revert NotComposite(composite);
        if (roundOf[composite] != 0) revert AlreadyAppended(composite);

        _rounds.push(composite);
        round = _rounds.length;
        roundOf[composite] = round;

        emit RoundAppended(round, composite, recipeHash(composite));
    }

    /// The composite after `composite`, or zero if it is the latest or not in the lineage.
    function next(address composite) external view returns (address) {
        uint256 r = roundOf[composite];
        if (r == 0 || r >= _rounds.length) return address(0);
        return _rounds[r]; // r is 1 based, so this is the following entry
    }

    function latest() external view returns (address) {
        uint256 n = _rounds.length;
        return n == 0 ? address(0) : _rounds[n - 1];
    }

    function rounds() external view returns (uint256) {
        return _rounds.length;
    }

    function roundAt(uint256 round) external view returns (address) {
        return _rounds[round - 1];
    }

    /// Hash of the asset list and what one whole share holds right now.
    function recipeHash(address composite) public view returns (bytes32) {
        IComposite c = IComposite(composite);
        return keccak256(abi.encode(c.assets(), c.previewRedeem(1e18)));
    }
}
