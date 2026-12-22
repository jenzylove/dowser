import { parseAbi } from 'viem';

// The DowserVault surface the app calls, and the one composite read it needs to size minOut.
export const vaultAbi = parseAbi([
  'function withdrawInKind(uint256 vaultShares, address to, uint256 skipMask, uint256[] minOut) returns (uint256[] amountsOut)',
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function current() view returns (address)',
]);
export const compositeAbi = parseAbi(['function assets() view returns (address[])']);
