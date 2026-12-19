// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {DowserMover} from "../../src/DowserMover.sol";
import {MoverCore} from "../../src/MoverCore.sol";

/// Attack token: on a transfer from `trigger`, calls back into the mover.
contract EvilToken is ERC20 {
    DowserMover public mover;
    address public trigger;
    uint8 public mode; // 1: reenter move, 2: call unlockCallback, 3: reenter moveWithPermit
    address public target;

    constructor() ERC20("Evil", "EVIL") {
        _mint(msg.sender, 1e30);
    }

    function arm(DowserMover m, address trigger_, uint8 mode_, address target_) external {
        mover = m;
        trigger = trigger_;
        mode = mode_;
        target = target_;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (mode != 0 && from == trigger) {
            uint8 m = mode;
            mode = 0;
            if (m == 1) {
                mover.move(target, 1, 0, new MoverCore.Swap[](0), 0, block.timestamp);
            } else if (m == 2) {
                mover.unlockCallback("");
            } else if (m == 3) {
                MoverCore.Permit memory p;
                mover.moveWithPermit(target, 1, 0, new MoverCore.Swap[](0), 0, block.timestamp, p);
            }
        }
    }
}
