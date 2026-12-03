/**
 * Deterministic 32-bit PRNG (Mulberry32) for repeatable procedural environment placement.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Smooth deterministic 2D cluster density field in [0, 1] for non-uniform
 * Western Ghats tree groves and clearings.
 */
export function clusterDensity2D(x: number, z: number): number {
  const wave1 = Math.sin(x * 0.031 + z * 0.023) * Math.cos(x * 0.019 - z * 0.027);
  const wave2 = Math.sin(x * 0.067 - z * 0.053 + 1.3);
  return 0.5 + 0.32 * wave1 + 0.18 * wave2;
}
