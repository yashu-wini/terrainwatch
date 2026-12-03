import * as THREE from 'three';
import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import {
  clamp,
  lerp,
  projectOntoPolyline,
  sampleCentripetalCatmullRom,
  smoothstep,
} from './mathHelpers';
import type { TerrainHeightfield } from './terrainTypes';

interface RGB {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

// Restrained, natural Western Ghats palette (linear-friendly sRGB values converted cleanly via THREE.Color)
const COLOR_LOWER_VALLEY: RGB = { r: 0.25, g: 0.35, b: 0.20 };
const COLOR_FORESTED_SLOPE: RGB = { r: 0.19, g: 0.29, b: 0.17 };
const COLOR_UPPER_RIDGE: RGB = { r: 0.29, g: 0.33, b: 0.22 };
const COLOR_EXPOSED_LATERITE: RGB = { r: 0.49, g: 0.26, b: 0.17 };
const COLOR_ROCK_OUTCROP: RGB = { r: 0.39, g: 0.35, b: 0.31 };
const COLOR_STREAM_BED: RGB = { r: 0.27, g: 0.26, b: 0.22 };
const COLOR_CORRIDOR_EARTH: RGB = { r: 0.38, g: 0.35, b: 0.30 };

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return {
    r: lerp(a.r, b.r, k),
    g: lerp(a.g, b.g, k),
    b: lerp(a.b, b.b, k),
  };
}

function minStreamDistance(
  x: number,
  z: number,
  streams: readonly (readonly WorldCoordinate[])[],
): number {
  let minDist = Infinity;
  for (const stream of streams) {
    const proj = projectOntoPolyline(x, z, stream);
    if (proj.distance < minDist) {
      minDist = proj.distance;
    }
  }
  return minDist;
}

/**
 * Computes restrained elevation-, slope-, and region-based terrain vertex colors
 * in linear color space for Three.js vertexColors rendering.
 */
function computeTerrainVertexColors(
  grid: TerrainHeightfield,
  positions: Float32Array,
  normals: Float32Array,
  layout: WorldLayoutConfig,
): Float32Array {
  const vertexCount = grid.resolution * grid.resolution;
  const colors = new Float32Array(vertexCount * 3);
  const roadSpline = sampleCentripetalCatmullRom(layout.road.waypoints, 24);
  const allStreams: readonly (readonly WorldCoordinate[])[] = [
    layout.streams.mainSlopeGully,
    layout.streams.eastSlopeGully,
    layout.streams.westernTributary,
    layout.streams.downstreamRavineAndValley,
  ];
  const scarpBounds = layout.regions.exposedScarpFace;
  const tmpColor = new THREE.Color();

  for (let i = 0; i < vertexCount; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const ny = clamp(normals[i * 3 + 1], 0, 1);
    const slopeDegrees = (Math.acos(ny) * 180) / Math.PI;

    // 1. Base elevation biome blend: lower valley -> forested hillside -> upper ridge
    const forestWeight = smoothstep(14, 38, y);
    const ridgeWeight = smoothstep(78, 102, y);
    let rgb = lerpRgb(COLOR_LOWER_VALLEY, COLOR_FORESTED_SLOPE, forestWeight);
    rgb = lerpRgb(rgb, COLOR_UPPER_RIDGE, ridgeWeight * 0.78);

    // Subtle deterministic tonal variation so large slopes do not look flat
    const microTone = 0.015 * Math.sin(x * 0.045 + z * 0.037);

    // 2. Exposed landslide-prone scarp face (reddish-brown lateritic soil)
    const inScarpX =
      smoothstep(scarpBounds.minX - 10, scarpBounds.minX + 6, x) *
      (1 - smoothstep(scarpBounds.maxX - 8, scarpBounds.maxX + 10, x));
    const inScarpZ =
      smoothstep(scarpBounds.minZ - 12, scarpBounds.minZ + 8, z) *
      (1 - smoothstep(scarpBounds.maxZ - 6, scarpBounds.maxZ + 12, z));
    const scarpMask = inScarpX * inScarpZ;
    rgb = lerpRgb(rgb, COLOR_EXPOSED_LATERITE, scarpMask * 0.88);

    // 3. Steep cliff/roadcut rock tones (31-44 deg) so normal 24-30 deg green slopes stay green
    const steepRockMask = smoothstep(31, 44, slopeDegrees);
    const roadcutRock = lerpRgb(COLOR_EXPOSED_LATERITE, COLOR_ROCK_OUTCROP, 0.65);
    rgb = lerpRgb(rgb, roadcutRock, steepRockMask * 0.72);

    // Subtle warm laterite accent confined to steep W3-W5 roadcut bank immediately north of road
    const roadProj = projectOntoPolyline(x, z, roadSpline);
    if (x >= -30 && x <= 58 && z < -25 && roadProj.signedSide > 0 && roadProj.distance < 11) {
      const cutFaceMask = (1 - smoothstep(5, 11, roadProj.distance)) * smoothstep(22, 34, slopeDegrees);
      rgb = lerpRgb(rgb, COLOR_EXPOSED_LATERITE, cutFaceMask * 0.55);
    }

    // Flanking outcrop highlights on Region 1 shoulders
    const dWestOutcrop = Math.hypot(x - layout.landmarks.westOutcrop.x, z - layout.landmarks.westOutcrop.z);
    const dEastOutcrop = Math.hypot(x - layout.landmarks.eastOutcrop.x, z - layout.landmarks.eastOutcrop.z);
    const outcropMask =
      Math.max(1 - smoothstep(8, 22, dWestOutcrop), 1 - smoothstep(10, 26, dEastOutcrop)) *
      smoothstep(16, 26, slopeDegrees);
    rgb = lerpRgb(rgb, COLOR_ROCK_OUTCROP, outcropMask * 0.85);

    // 4. Incised stream channels & gullies -> damp silty earth/stone bed tone
    const streamDist = minStreamDistance(x, z, allStreams);
    const streamBedWeight = 1 - smoothstep(2.0, 6.8, streamDist);
    rgb = lerpRgb(rgb, COLOR_STREAM_BED, streamBedWeight * 0.58);

    // 5. Compacted earth trim confined tightly under road shoulders (<= 4.5 m)
    const roadTrackWeight = 1 - smoothstep(3.4, 4.5, roadProj.distance);
    rgb = lerpRgb(rgb, COLOR_CORRIDOR_EARTH, roadTrackWeight * 0.45);

    // Convert sRGB palette tones into linear color space expected by MeshStandardMaterial
    tmpColor.setRGB(
      clamp(rgb.r + microTone, 0.02, 0.95),
      clamp(rgb.g + microTone * 0.8, 0.02, 0.95),
      clamp(rgb.b + microTone * 0.6, 0.02, 0.95),
      THREE.SRGBColorSpace,
    );
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  return colors;
}

/**
 * Builds an indexed Three.js BufferGeometry directly from the 257 x 257 terrain heightfield.
 * Preserves world-space X/Z bounds [-256, +256] and Y-up elevations without extra subdivision.
 */
export function buildTerrainGeometry(
  grid: TerrainHeightfield,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): THREE.BufferGeometry {
  const res = grid.resolution;
  const vertexCount = res * res;
  const cells = res - 1;
  const triangleCount = cells * cells * 2;

  const positions = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(triangleCount * 3);

  for (let iz = 0; iz < res; iz++) {
    const z = grid.minZ + iz * grid.spacingMeters;
    const rowOffset = iz * res;
    for (let ix = 0; ix < res; ix++) {
      const idx = rowOffset + ix;
      const x = grid.minX + ix * grid.spacingMeters;
      const y = grid.heights[idx];

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
    }
  }

  let writeIdx = 0;
  for (let iz = 0; iz < cells; iz++) {
    for (let ix = 0; ix < cells; ix++) {
      const a = iz * res + ix;
      const b = a + 1;
      const c = a + res;
      const d = c + 1;

      // Alternate quad diagonal to reduce directional grid shading bias while keeping +Y winding
      if ((ix + iz) % 2 === 0) {
        indices[writeIdx++] = a;
        indices[writeIdx++] = c;
        indices[writeIdx++] = b;

        indices[writeIdx++] = b;
        indices[writeIdx++] = c;
        indices[writeIdx++] = d;
      } else {
        indices[writeIdx++] = a;
        indices[writeIdx++] = c;
        indices[writeIdx++] = d;

        indices[writeIdx++] = a;
        indices[writeIdx++] = d;
        indices[writeIdx++] = b;
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  const normalAttr = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const colors = computeTerrainVertexColors(
    grid,
    positions,
    normalAttr.array as Float32Array,
    layout,
  );
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return geometry;
}

/**
 * Builds solid geological perimeter side skirts around the 4 outer edges of the
 * 512 x 512 m heightfield down to baseY so the terrain never looks like a floating sheet.
 */
export function buildTerrainSkirtGeometry(
  grid: TerrainHeightfield,
  baseY = -12,
): THREE.BufferGeometry {
  const res = grid.resolution;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const topColor = new THREE.Color('#4a433b');
  const botColor = new THREE.Color('#2c2824');

  const addPerimeterEdge = (
    edgePoints: readonly { x: number; y: number; z: number }[],
    flipWinding: boolean,
  ): void => {
    const startVert = positions.length / 3;
    for (const p of edgePoints) {
      positions.push(p.x, p.y, p.z);
      colors.push(topColor.r, topColor.g, topColor.b);
      positions.push(p.x, baseY, p.z);
      colors.push(botColor.r, botColor.g, botColor.b);
    }

    for (let i = 0; i < edgePoints.length - 1; i++) {
      const top0 = startVert + i * 2;
      const bot0 = top0 + 1;
      const top1 = top0 + 2;
      const bot1 = top0 + 3;

      if (flipWinding) {
        indices.push(top0, bot0, top1, top1, bot0, bot1);
      } else {
        indices.push(top0, top1, bot0, top1, bot1, bot0);
      }
    }
  };

  const north: { x: number; y: number; z: number }[] = [];
  const south: { x: number; y: number; z: number }[] = [];
  const west: { x: number; y: number; z: number }[] = [];
  const east: { x: number; y: number; z: number }[] = [];

  for (let i = 0; i < res; i++) {
    const x = grid.minX + i * grid.spacingMeters;
    const z = grid.minZ + i * grid.spacingMeters;
    north.push({ x, y: grid.heights[i], z: grid.minZ });
    south.push({ x, y: grid.heights[(res - 1) * res + i], z: grid.maxZ });
    west.push({ x: grid.minX, y: grid.heights[i * res], z });
    east.push({ x: grid.maxX, y: grid.heights[i * res + (res - 1)], z });
  }

  addPerimeterEdge(north, false);
  addPerimeterEdge(south, true);
  addPerimeterEdge(west, true);
  addPerimeterEdge(east, false);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}
