// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// Montra composite, as its docs and deployed clone declare it.
interface IComposite {
    function assets() external view returns (address[] memory);
    function claimMask() external view returns (uint256);
    function mint(uint256 shares, address to, uint256[] calldata maxIn) external returns (uint256[] memory amountsIn);
    function redeem(uint256 shares, address to, uint256 skipMask, uint256[] calldata minOut)
        external
        returns (uint256[] memory amountsOut);
    function harvest(uint256 mask) external;
    function previewMint(uint256 shares) external view returns (uint256[] memory amountsIn);
    function previewRedeem(uint256 shares) external view returns (uint256[] memory amountsOut);
    function totalSupply() external view returns (uint256);
    function balanceOf(address) external view returns (uint256);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external;
}

interface ICompositeFactory {
    function create(
        string calldata name,
        string calldata symbol,
        address[] calldata assets,
        uint256[] calldata units,
        uint256 claimMask
    ) external returns (address composite);
    function isComposite(address composite) external view returns (bool);
    function indexOf(address composite) external view returns (uint256);
    function count() external view returns (uint256);
    function wrapped() external view returns (address);
}

/// Montra's address book on Elysium.
interface IMontraRegistry {
    function get(bytes32 key) external view returns (address);
    function hooks() external view returns (address[] memory);
}

interface IWHYPE {
    function deposit() external payable;
    function withdraw(uint256 amount) external;
}

/// Montra's CompositeZapV3, the buy side only.
interface ICompositeZap {
    struct ZapKey {
        address currency0;
        address currency1;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
    }

    struct Buy {
        address composite;
        uint256 shares;
        ZapKey[][] routes;
        uint256[] maxSpend;
        address to;
        uint256 deadline;
    }

    function zapIn(Buy calldata b) external payable returns (uint256[] memory spent);
}
