/**
 * Shared TypeScript types for TerrainWatch's mathematical heightfield foundation.
 */

export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface TerrainGradient {
  /** Partial derivative dh/dx (meters rise per meter East). */
  readonly dhdx: number;
  /** Partial derivative dh/dz (meters rise per meter South). */
  readonly dhdz: number;
}

export interface TerrainSample {
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly gradient: TerrainGradient;
  readonly slopeRadians: number;
  readonly slopeDegrees: number;
  readonly slopePercent: number;
  readonly normal: Vec3;
}

export interface TerrainHeightfield {
  readonly resolution: number;
  readonly spacingMeters: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  /** Row-major height samples indexed by iz * resolution + ix. */
  readonly heights: Float32Array;
}
