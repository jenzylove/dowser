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

/// Test helper: exact input swaps along a v4 path, for seeding holders and for pushing prices.
contract V4Buyer is IUnlockCallback {
    IPoolManager public immutable pm;

    constructor(IPoolManager pm_) {
        pm = pm_;
    }

    /// Native HYPE in, `token` out to `to`.
    function buy(PoolKey[] calldata path, address token, address to) external payable returns (uint256 out) {
        out = abi.decode(pm.unlock(abi.encode(path, address(0), token, to, msg.value)), (uint256));
    }

    /// `amountIn` of `tokenIn`, already sent to this contract, swapped along `path` to native HYPE for `to`.
    function sell(PoolKey[] calldata path, address tokenIn, uint256 amountIn, address to) external returns (uint256 out) {
        out = abi.decode(pm.unlock(abi.encode(path, tokenIn, address(0), to, amountIn)), (uint256));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(pm), "pm");
        (PoolKey[] memory path, address tokenIn, address tokenOut, address to, uint256 amt) =
            abi.decode(data, (PoolKey[], address, address, address, uint256));
        uint256 amountIn = amt;
        address cur = tokenIn;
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
        require(cur == tokenOut, "path");
        if (tokenIn == address(0)) {
            pm.settle{value: amountIn}();
        } else {
            pm.sync(Currency.wrap(tokenIn));
            IERC20(tokenIn).transfer(address(pm), amountIn);
            pm.settle();
        }
        pm.take(Currency.wrap(tokenOut), to, amt);
        return abi.encode(amt);
    }

    receive() external payable {}
}
