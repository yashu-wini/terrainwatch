import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import { clamp, lerp } from './mathHelpers';
import {
  createTerrainContext,
  sampleAnalyticalTerrainHeight,
} from './terrainHeightFunction';
import type {
  TerrainGradient,
  TerrainHeightfield,
  TerrainSample,
  Vec3,
} from './terrainTypes';

/**
 * Generates the 257 x 257 deterministic terrain heightfield sampled at 2 m intervals
 * across [-256, +256] in X and Z.
 */
export function createTerrainHeightfield(
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): TerrainHeightfield {
  const { minX, maxX, minZ, maxZ, gridSpacingMeters, gridResolution } = layout.bounds;
  const expectedResolution = Math.round((maxX - minX) / gridSpacingMeters) + 1;
  if (expectedResolution !== gridResolution) {
    throw new Error(
      `Terrain grid resolution mismatch: expected ${expectedResolution}, got ${gridResolution}`,
    );
  }

  const heights = new Float32Array(gridResolution * gridResolution);
  const context = createTerrainContext(layout);

  for (let iz = 0; iz < gridResolution; iz++) {
    const z = minZ + iz * gridSpacingMeters;
    const rowOffset = iz * gridResolution;
    for (let ix = 0; ix < gridResolution; ix++) {
      const x = minX + ix * gridSpacingMeters;
      heights[rowOffset + ix] = sampleAnalyticalTerrainHeight(x, z, context);
    }
  }

  return {
    resolution: gridResolution,
    spacingMeters: gridSpacingMeters,
    minX,
    maxX,
    minZ,
    maxZ,
    heights,
  };
}

/**
 * Reads an exact height sample by integer grid indices [0, resolution - 1].
 */
export function getGridHeight(
  grid: TerrainHeightfield,
  ix: number,
  iz: number,
): number {
  const cx = clamp(Math.round(ix), 0, grid.resolution - 1);
  const cz = clamp(Math.round(iz), 0, grid.resolution - 1);
  return grid.heights[cz * grid.resolution + cx];
}

/**
 * Samples terrain elevation at arbitrary world (x, z) coordinates using bilinear interpolation.
 */
export function sampleTerrainHeight(
  grid: TerrainHeightfield,
  x: number,
  z: number,
): number {
  const cx = clamp(x, grid.minX, grid.maxX);
  const cz = clamp(z, grid.minZ, grid.maxZ);

  const fx = (cx - grid.minX) / grid.spacingMeters;
  const fz = (cz - grid.minZ) / grid.spacingMeters;

  const x0 = Math.min(Math.floor(fx), grid.resolution - 2);
  const z0 = Math.min(Math.floor(fz), grid.resolution - 2);
  const x1 = x0 + 1;
  const z1 = z0 + 1;

  const tx = fx - x0;
  const tz = fz - z0;

  const h00 = getGridHeight(grid, x0, z0);
  const h10 = getGridHeight(grid, x1, z0);
  const h01 = getGridHeight(grid, x0, z1);
  const h11 = getGridHeight(grid, x1, z1);

  const hx0 = lerp(h00, h10, tx);
  const hx1 = lerp(h01, h11, tx);
  return lerp(hx0, hx1, tz);
}

/**
 * Computes local terrain partial derivatives (dh/dx, dh/dz) via central finite differences.
 */
export function sampleTerrainGradient(
  grid: TerrainHeightfield,
  x: number,
  z: number,
  stepMeters = 1.0,
): TerrainGradient {
  const xPrev = clamp(x - stepMeters, grid.minX, grid.maxX);
  const xNext = clamp(x + stepMeters, grid.minX, grid.maxX);
  const zPrev = clamp(z - stepMeters, grid.minZ, grid.maxZ);
  const zNext = clamp(z + stepMeters, grid.minZ, grid.maxZ);

  const dxSpan = Math.max(1e-4, xNext - xPrev);
  const dzSpan = Math.max(1e-4, zNext - zPrev);

  const dhdx = (sampleTerrainHeight(grid, xNext, z) - sampleTerrainHeight(grid, xPrev, z)) / dxSpan;
  const dhdz = (sampleTerrainHeight(grid, x, zNext) - sampleTerrainHeight(grid, x, zPrev)) / dzSpan;

  return { dhdx, dhdz };
}

/**
 * Returns local slope angle in degrees from horizontal (0 = flat, 90 = vertical).
 */
export function sampleTerrainSlopeDegrees(
  grid: TerrainHeightfield,
  x: number,
  z: number,
): number {
  const { dhdx, dhdz } = sampleTerrainGradient(grid, x, z);
  const magnitude = Math.hypot(dhdx, dhdz);
  return (Math.atan(magnitude) * 180) / Math.PI;
}

/**
 * Computes unit Y-up surface normal at world (x, z).
 */
export function sampleTerrainNormal(
  grid: TerrainHeightfield,
  x: number,
  z: number,
): Vec3 {
  const { dhdx, dhdz } = sampleTerrainGradient(grid, x, z);
  const invLen = 1 / Math.hypot(-dhdx, 1, -dhdz);
  return {
    x: -dhdx * invLen,
    y: 1 * invLen,
    z: -dhdz * invLen,
  };
}

/**
 * Returns full terrain sample (height, gradient, slope angles, and unit normal) at (x, z).
 */
export function sampleTerrainPoint(
  grid: TerrainHeightfield,
  x: number,
  z: number,
): TerrainSample {
  const height = sampleTerrainHeight(grid, x, z);
  const gradient = sampleTerrainGradient(grid, x, z);
  const slopeMagnitude = Math.hypot(gradient.dhdx, gradient.dhdz);
  const slopeRadians = Math.atan(slopeMagnitude);
  const slopeDegrees = (slopeRadians * 180) / Math.PI;
  const slopePercent = slopeMagnitude * 100;
  const invLen = 1 / Math.hypot(-gradient.dhdx, 1, -gradient.dhdz);

  return {
    x,
    z,
    height,
    gradient,
    slopeRadians,
    slopeDegrees,
    slopePercent,
    normal: {
      x: -gradient.dhdx * invLen,
      y: invLen,
      z: -gradient.dhdz * invLen,
    },
  };
}
