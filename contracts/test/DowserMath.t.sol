// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {FullMath} from "v4-core/src/libraries/FullMath.sol";

/// The mover mints s = min_i floor(have_i * S / B_i). Montra's mint pulls ceil(B_i * s / S).
/// Property: that pull always fits what the mover holds, and one share-wei more never does for the binding asset.
contract DowserMathTest is Test {
    function testFuzz_maxSharesFitsAndIsMax(uint256 b, uint256 supply, uint256 have) public pure {
        b = bound(b, 1e3, 1e33);
        supply = bound(supply, 1e15, 1e30);
        have = bound(have, 0, 1e33);
        uint256 s = FullMath.mulDiv(have, supply, b);
        uint256 pull = FullMath.mulDivRoundingUp(b, s, supply);
        assertLe(pull, have, "mint would pull more than held");
        uint256 pullNext = FullMath.mulDivRoundingUp(b, s + 1, supply);
        assertGt(pullNext, have, "one more share-wei would also fit");
    }
}
