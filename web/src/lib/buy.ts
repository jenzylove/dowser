// Buying with HYPE needs a route for every coin in the current round, built from Montra's pools.
// The route builder lands with the live vault; until then this says so plainly instead of guessing.
export async function buyWithHype(_w: unknown, _vault: `0x${string}`, _to: `0x${string}`, _value: bigint): Promise<`0x${string}`> {
  throw new Error('Buying opens with the first live round.');
}
