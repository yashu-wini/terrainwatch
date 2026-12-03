import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import { buildTerrainGeometry, createTerrainHeightfield } from './index';

describe('TerrainWatch 3D Terrain Mesh Geometry', () => {
  const grid = createTerrainHeightfield(DEFAULT_WORLD_LAYOUT);
  const geometry = buildTerrainGeometry(grid, DEFAULT_WORLD_LAYOUT);

  it('has the exact 257 x 257 vertex count and 256 x 256 x 2 indexed triangles', () => {
    const pos = geometry.getAttribute('position');
    const index = geometry.getIndex();

    expect(pos.count).toBe(257 * 257);
    expect(index).not.toBeNull();
    expect(index!.count).toBe(256 * 256 * 2 * 3);
  });

  it('matches the underlying heightfield elevations and world-space bounds exactly', () => {
    const pos = geometry.getAttribute('position');
    let mismatchCount = 0;

    for (let iz = 0; iz < grid.resolution; iz++) {
      const expectedZ = grid.minZ + iz * grid.spacingMeters;
      for (let ix = 0; ix < grid.resolution; ix++) {
        const idx = iz * grid.resolution + ix;
        const expectedX = grid.minX + ix * grid.spacingMeters;
        const expectedY = grid.heights[idx];

        if (
          pos.getX(idx) !== expectedX ||
          pos.getY(idx) !== expectedY ||
          pos.getZ(idx) !== expectedZ
        ) {
          mismatchCount++;
        }
      }
    }

    expect(mismatchCount).toBe(0);
    expect(geometry.boundingBox).not.toBeNull();
    expect(geometry.boundingBox!.min.x).toBe(-256);
    expect(geometry.boundingBox!.max.x).toBe(256);
    expect(geometry.boundingBox!.min.z).toBe(-256);
    expect(geometry.boundingBox!.max.z).toBe(256);
    expect(geometry.boundingBox!.min.y).toBeGreaterThanOrEqual(
      DEFAULT_WORLD_LAYOUT.bounds.minElevation,
    );
    expect(geometry.boundingBox!.max.y).toBeLessThanOrEqual(
      DEFAULT_WORLD_LAYOUT.bounds.maxElevation,
    );
  });

  it('computes finite, upward-facing unit vertex normals', () => {
    const normal = geometry.getAttribute('normal');
    expect(normal.count).toBe(257 * 257);

    let invalidNormalCount = 0;
    for (let i = 0; i < normal.count; i++) {
      const nx = normal.getX(i);
      const ny = normal.getY(i);
      const nz = normal.getZ(i);
      const len = Math.hypot(nx, ny, nz);
      if (
        !Number.isFinite(nx) ||
        !Number.isFinite(ny) ||
        !Number.isFinite(nz) ||
        Math.abs(len - 1) > 1e-3 ||
        ny <= 0
      ) {
        invalidNormalCount++;
      }
    }
    expect(invalidNormalCount).toBe(0);
  });

  it('contains no missing, out-of-range, inverted, or degenerate triangles', () => {
    const pos = geometry.getAttribute('position');
    const index = geometry.getIndex()!;
    const vertexCount = pos.count;

    let outOfRangeCount = 0;
    let duplicateVertexCount = 0;
    let invertedOrDegenerateCount = 0;

    for (let i = 0; i < index.count; i += 3) {
      const i0 = index.getX(i);
      const i1 = index.getX(i + 1);
      const i2 = index.getX(i + 2);

      if (
        i0 < 0 || i0 >= vertexCount ||
        i1 < 0 || i1 >= vertexCount ||
        i2 < 0 || i2 >= vertexCount
      ) {
        outOfRangeCount++;
        continue;
      }

      if (i0 === i1 || i1 === i2 || i0 === i2) {
        duplicateVertexCount++;
        continue;
      }

      const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0);
      const bx = pos.getX(i1), by = pos.getY(i1), bz = pos.getZ(i1);
      const cx = pos.getX(i2), cy = pos.getY(i2), cz = pos.getZ(i2);

      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const acx = cx - ax, acy = cy - ay, acz = cz - az;

      // Cross product (b - a) x (c - a) must have positive Y for upward-facing CCW triangles
      const crossX = aby * acz - abz * acy;
      const crossY = abz * acx - abx * acz;
      const crossZ = abx * acy - aby * acx;
      const areaSq2 = crossX * crossX + crossY * crossY + crossZ * crossZ;

      if (crossY <= 0 || areaSq2 <= 1e-6) {
        invertedOrDegenerateCount++;
      }
    }

    expect(outOfRangeCount).toBe(0);
    expect(duplicateVertexCount).toBe(0);
    expect(invertedOrDegenerateCount).toBe(0);
  });

  it('assigns finite vertex colors distinguishing the exposed scarp from forested slopes', () => {
    const color = geometry.getAttribute('color');
    expect(color.count).toBe(257 * 257);

    let invalidColorCount = 0;
    for (let i = 0; i < color.count; i++) {
      const r = color.getX(i);
      const g = color.getY(i);
      const b = color.getZ(i);
      if (
        !Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) ||
        r < 0 || r > 1 || g < 0 || g > 1 || b < 0 || b > 1
      ) {
        invalidColorCount++;
      }
    }
    expect(invalidColorCount).toBe(0);

    const vertexIndexAt = (x: number, z: number): number => {
      const ix = Math.round((x - grid.minX) / grid.spacingMeters);
      const iz = Math.round((z - grid.minZ) / grid.spacingMeters);
      return iz * grid.resolution + ix;
    };

    // Exposed laterite scarp face (20, -115) should read warmer/redder than forested ridge (155, -175)
    const scarpIdx = vertexIndexAt(20, -115);
    const forestIdx = vertexIndexAt(155, -175);
    expect(color.getX(scarpIdx)).toBeGreaterThan(color.getY(scarpIdx));
    expect(color.getY(forestIdx)).toBeGreaterThan(color.getX(forestIdx));
  });
});
