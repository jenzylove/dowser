// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// Test helper: buys a token with native HYPE along a v4 path, exact input, and sends it to `to`.
contract V4Buyer is IUnlockCallback {
    IPoolManager public immutable pm;

    constructor(IPoolManager pm_) {
        pm = pm_;
    }

    function buy(PoolKey[] calldata path, address token, address to) external payable returns (uint256 out) {
        bytes memory r = pm.unlock(abi.encode(path, token, to, msg.value));
        out = abi.decode(r, (uint256));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(pm), "pm");
        (PoolKey[] memory path, address token, address to, uint256 amt) =
            abi.decode(data, (PoolKey[], address, address, uint256));
        uint256 amountIn = amt;
        address cur = address(0);
        for (uint256 h; h < path.length; ++h) {
            PoolKey memory k = path[h];
            bool zeroForOne = Currency.unwrap(k.currency0) == cur;
            BalanceDelta d = pm.swap(
                k,
                SwapParams({
                    zeroForOne: zeroForOne,
                    amountSpecified: -int256(amt),
                    sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                ""
            );
            int128 o = zeroForOne ? d.amount1() : d.amount0();
            amt = uint256(uint128(o));
            cur = zeroForOne ? Currency.unwrap(k.currency1) : Currency.unwrap(k.currency0);
        }
        require(cur == token, "path");
        pm.settle{value: amountIn}();
        pm.take(Currency.wrap(token), to, amt);
        return abi.encode(amt);
    }

    receive() external payable {}
}
