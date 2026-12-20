import { parseAbi } from 'viem';

// The DowserVault surface the app calls, copied from contracts/src/DowserVault.sol.
// Nothing here runs unless state.json names a nonzero vault.
export const vaultAbi = parseAbi([
  'struct ZapKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct Buy { address composite; uint256 shares; ZapKey[][] routes; uint256[] maxSpend; address to; uint256 deadline; }',
  'function depositHype(Buy b, uint256 minVaultOut, address to) payable returns (uint256 vaultOut)',
  'function withdraw(uint256 vaultShares, address to) returns (address round, uint256 sharesOut)',
  'function previewWithdraw(uint256 vaultShares) view returns (uint256)',
  'function current() view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function totalSupply() view returns (uint256)',
]);
