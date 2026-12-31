import * as THREE from 'three';
import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import { clamp, lerp, sampleCentripetalCatmullRom } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';

export interface RoadStation {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Unit forward tangent in XZ plane. */
  readonly tx: number;
  readonly tz: number;
  /** Unit right-hand lateral vector in XZ plane (downslope on W3-W5). */
  readonly rx: number;
  readonly rz: number;
  readonly cumulativeDistance: number;
}

export interface RoadGeometries {
  readonly roadSurface: THREE.BufferGeometry;
  readonly roadShoulders: THREE.BufferGeometry;
  readonly centerLine: THREE.BufferGeometry;
  readonly retainingWall: THREE.BufferGeometry;
  readonly stations: readonly RoadStation[];
}

export interface RoadExtensionGeometries {
  readonly roadSurface: THREE.BufferGeometry;
  readonly roadShoulders: THREE.BufferGeometry;
  readonly centerLine: THREE.BufferGeometry;
  readonly turnaroundApron: THREE.BufferGeometry;
  readonly stations: readonly RoadStation[];
}

function buildStationsFromSamples(
  pts: readonly WorldCoordinate[],
  resolveY?: (pt: WorldCoordinate, cumulativeDist: number) => number,
): RoadStation[] {
  const stations: RoadStation[] = [];
  let cumulativeDistance = 0;

  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const cur = pts[i];

    if (i > 0) {
      cumulativeDistance += Math.hypot(cur.x - pts[i - 1].x, cur.z - pts[i - 1].z);
    }

    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(1e-5, Math.hypot(dx, dz));
    const tx = dx / len;
    const tz = dz / len;
    const rx = -tz;
    const rz = tx;

    stations.push({
      x: cur.x,
      y: resolveY ? resolveY(cur, cumulativeDistance) : cur.y,
      z: cur.z,
      tx,
      tz,
      rx,
      rz,
      cumulativeDistance,
    });
  }

  return stations;
}

/**
 * Generates smooth road spline stations sampled along W0-W10.
 */
export function buildRoadStations(
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): RoadStation[] {
  // 60 samples per segment keeps station chord length (~1.1-1.8 m) finer than the 2 m terrain grid across W0-W10
  const pts: WorldCoordinate[] = sampleCentripetalCatmullRom(layout.road.waypoints, 60);
  return buildStationsFromSamples(pts);
}

/**
 * Generates smooth terrain-conforming stations for the southwest road extension
 * beginning cleanly at W10 with tangent continuity from W9->W10.
 */
export function buildRoadExtensionStations(
  heightfield: TerrainHeightfield,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): RoadStation[] {
  const ext = layout.roadExtension;
  if (!ext || ext.waypoints.length < 2) return [];

  const w8 = layout.road.waypoints[layout.road.waypoints.length - 3];
  const w9 = layout.road.waypoints[layout.road.waypoints.length - 2];
  const guidePts = [w8, w9, ...ext.waypoints];
  const samplesPerSegment = 60;
  const fullPts = sampleCentripetalCatmullRom(guidePts, samplesPerSegment);
  // Slice from W10 onward (2 segments * 60 samples) so stations[0] matches W10
  const extPts = fullPts.slice(samplesPerSegment * 2);
  const w10Y = ext.waypoints[0].y;

  return buildStationsFromSamples(extPts, (pt, dist) => {
    const terrainY = sampleTerrainHeight(heightfield, pt.x, pt.z);
    // Smooth 14 m transition apron off the W10 prism onto unaltered ground
    const blend = clamp(dist / 14, 0, 1);
    const smooth = blend * blend * (3 - 2 * blend);
    return Math.max(terrainY, lerp(w10Y, terrainY, smooth));
  });
}

/**
 * Builds an indexed ribbon strip across stations with specified left/right lateral offsets
 * and vertical lift above station/terrain Y.
 */
function buildStripGeometry(
  stations: readonly RoadStation[],
  leftOffset: number,
  rightOffset: number,
  leftLiftY: number,
  rightLiftY: number,
  heightfield?: TerrainHeightfield,
  clampAboveStation = false,
): THREE.BufferGeometry {
  const count = stations.length;
  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices = new Uint32Array((count - 1) * 6);

  for (let i = 0; i < count; i++) {
    const s = stations[i];
    const lx = s.x + s.rx * leftOffset;
    const lz = s.z + s.rz * leftOffset;
    const rx = s.x + s.rx * rightOffset;
    const rz = s.z + s.rz * rightOffset;

    const lGround = heightfield ? sampleTerrainHeight(heightfield, lx, lz) : s.y;
    const rGround = heightfield ? sampleTerrainHeight(heightfield, rx, rz) : s.y;

    const ly = (clampAboveStation ? Math.max(s.y, lGround) : lGround) + leftLiftY;
    const ry = (clampAboveStation ? Math.max(s.y, rGround) : rGround) + rightLiftY;

    const vBase = i * 2;
    positions[vBase * 3] = lx;
    positions[vBase * 3 + 1] = ly;
    positions[vBase * 3 + 2] = lz;

    positions[(vBase + 1) * 3] = rx;
    positions[(vBase + 1) * 3 + 1] = ry;
    positions[(vBase + 1) * 3 + 2] = rz;

    const vCoord = s.cumulativeDistance * 0.1;
    uvs[vBase * 2] = 0;
    uvs[vBase * 2 + 1] = vCoord;
    uvs[(vBase + 1) * 2] = 1;
    uvs[(vBase + 1) * 2 + 1] = vCoord;
  }

  let idx = 0;
  for (let i = 0; i < count - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;

    // Counter-clockwise +Y normal when leftOffset < rightOffset
    indices[idx++] = a;
    indices[idx++] = b;
    indices[idx++] = c;

    indices[idx++] = b;
    indices[idx++] = d;
    indices[idx++] = c;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Builds two-sided shoulder verges flanking the carriageway, keeping clear of bridge span.
 */
function buildRoadShouldersGeometry(
  stations: readonly RoadStation[],
  heightfield: TerrainHeightfield,
): THREE.BufferGeometry {
  const leftShoulder = buildStripGeometry(stations, -4.6, -3.35, 0.04, 0.1, heightfield);
  const rightShoulder = buildStripGeometry(stations, 3.35, 4.6, 0.1, 0.04, heightfield);

  const lPos = leftShoulder.getAttribute('position').array as Float32Array;
  const rPos = rightShoulder.getAttribute('position').array as Float32Array;
  const lIdx = leftShoulder.getIndex()!.array as Uint32Array;
  const rIdx = rightShoulder.getIndex()!.array as Uint32Array;

  const lVerts = lPos.length / 3;
  const mergedPos = new Float32Array(lPos.length + rPos.length);
  mergedPos.set(lPos, 0);
  mergedPos.set(rPos, lPos.length);

  const mergedIdx = new Uint32Array(lIdx.length + rIdx.length);
  mergedIdx.set(lIdx, 0);
  for (let i = 0; i < rIdx.length; i++) {
    mergedIdx[lIdx.length + i] = rIdx[i] + lVerts;
  }

  leftShoulder.dispose();
  rightShoulder.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
  merged.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
  merged.computeVertexNormals();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Builds dashed center road marking segments along the W0-W10 carriageway.
 */
function buildCenterLineGeometry(
  stations: readonly RoadStation[],
  heightfield: TerrainHeightfield,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const halfMark = 0.09;
  let vertCursor = 0;

  for (let i = 0; i < stations.length - 1; i++) {
    const s0 = stations[i];
    const s1 = stations[i + 1];
    // 4m dash, 4m gap pattern along cumulative road distance
    if (Math.floor(s0.cumulativeDistance / 4) % 2 !== 0) continue;

    const y0 = Math.max(s0.y, sampleTerrainHeight(heightfield, s0.x, s0.z)) + 0.21;
    const y1 = Math.max(s1.y, sampleTerrainHeight(heightfield, s1.x, s1.z)) + 0.21;

    positions.push(
      s0.x - s0.rx * halfMark, y0, s0.z - s0.rz * halfMark,
      s0.x + s0.rx * halfMark, y0, s0.z + s0.rz * halfMark,
      s1.x - s1.rx * halfMark, y1, s1.z - s1.rz * halfMark,
      s1.x + s1.rx * halfMark, y1, s1.z + s1.rz * halfMark,
    );

    indices.push(
      vertCursor, vertCursor + 1, vertCursor + 2,
      vertCursor + 1, vertCursor + 3, vertCursor + 2,
    );
    vertCursor += 4;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Builds the downslope masonry retaining wall along the W3-W5 roadcut corridor
 * (leaving an opening around the W4 main culvert outlet).
 */
function buildRetainingWallGeometry(
  stations: readonly RoadStation[],
  layout: WorldLayoutConfig,
): THREE.BufferGeometry {
  const mainCulvert = layout.culverts[0];
  const positions: number[] = [];
  const indices: number[] = [];

  // Two continuous wall runs flanking W4 culvert outlet along W3..W5 (X in [-25, +55])
  const segments: RoadStation[][] = [];
  let current: RoadStation[] = [];

  for (const s of stations) {
    const inCorridor = s.x >= -26 && s.x <= 56 && s.z < 0;
    const clearOfCulvert = Math.hypot(s.x - mainCulvert.x, s.z - mainCulvert.z) > 6.5;

    if (inCorridor && clearOfCulvert) {
      current.push(s);
    } else if (current.length > 1) {
      segments.push(current);
      current = [];
    } else {
      current = [];
    }
  }
  if (current.length > 1) segments.push(current);

  let vertCursor = 0;
  for (const run of segments) {
    const startIdx = vertCursor;
    for (const s of run) {
      // Wall sits on south/right road shoulder (inner offset +3.55 m, outer battered face +4.3..+4.9 m)
      const topInnerX = s.x + s.rx * 3.55;
      const topInnerZ = s.z + s.rz * 3.55;
      const topOuterX = s.x + s.rx * 4.25;
      const topOuterZ = s.z + s.rz * 4.25;
      const botOuterX = s.x + s.rx * 4.95;
      const botOuterZ = s.z + s.rz * 4.95;

      const topY = s.y + 0.52;
      const botY = s.y - 4.2;

      positions.push(
        topInnerX, topY, topInnerZ,
        topOuterX, topY, topOuterZ,
        botOuterX, botY, botOuterZ,
      );
      vertCursor += 3;
    }

    for (let i = 0; i < run.length - 1; i++) {
      const a0 = startIdx + i * 3;
      const a1 = a0 + 1;
      const a2 = a0 + 2;
      const b0 = a0 + 3;
      const b1 = a0 + 4;
      const b2 = a0 + 5;

      // Top parapet cap
      indices.push(a0, a1, b0, a1, b1, b0);
      // Outer battered masonry face
      indices.push(a1, a2, b1, a2, b2, b1);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Generates all static road corridor, shoulder, centerline, and retaining-wall geometries
 * aligned cleanly with the TerrainHeightfield.
 */
export function buildRoadGeometries(
  heightfield: TerrainHeightfield,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): RoadGeometries {
  const stations = buildRoadStations(layout);
  // Carriageway ribbon sits +0.16 m above max(splineY, terrainY) so 2 m terrain triangles never bury it
  const roadSurface = buildStripGeometry(stations, -3.45, 3.45, 0.16, 0.16, heightfield, true);
  const roadShoulders = buildRoadShouldersGeometry(stations, heightfield);
  const centerLine = buildCenterLineGeometry(stations, heightfield);
  const retainingWall = buildRetainingWallGeometry(stations, layout);

  return {
    roadSurface,
    roadShoulders,
    centerLine,
    retainingWall,
    stations,
  };
}

/**
 * Builds a 3-column terrain-conforming carriageway strip (-3.45 m, 0 m, +3.45 m)
 * so cross-sloped or mildly crowned terrain never clips the centerline or edges.
 */
function buildCrownedRoadStripGeometry(
  stations: readonly RoadStation[],
  halfWidth: number,
  liftY: number,
  heightfield: TerrainHeightfield,
  junctionY?: number,
): THREE.BufferGeometry {
  const count = stations.length;
  const positions = new Float32Array(count * 3 * 3);
  const uvs = new Float32Array(count * 3 * 2);
  const indices = new Uint32Array((count - 1) * 12);

  for (let i = 0; i < count; i++) {
    const s = stations[i];
    const lx = s.x - s.rx * halfWidth;
    const lz = s.z - s.rz * halfWidth;
    const cx = s.x;
    const cz = s.z;
    const rxPos = s.x + s.rx * halfWidth;
    const rzPos = s.z + s.rz * halfWidth;

    const lGround = sampleTerrainHeight(heightfield, lx, lz);
    const cGround = sampleTerrainHeight(heightfield, cx, cz);
    const rGround = sampleTerrainHeight(heightfield, rxPos, rzPos);

    // Smoothly blend off the W10 prism height over 12 m onto natural terrain without floating outer edges
    const blend = clamp(s.cumulativeDistance / 12, 0, 1);
    const smooth = blend * blend * (3 - 2 * blend);
    const resolveEdgeY = (ground: number, extraLift: number) =>
      junctionY !== undefined && blend < 1
        ? Math.max(ground, lerp(junctionY, ground, smooth)) + extraLift
        : ground + extraLift;

    const ly = resolveEdgeY(lGround, liftY);
    const cy = Math.max(s.y, resolveEdgeY(cGround, 0)) + liftY + 0.025;
    const ry = resolveEdgeY(rGround, liftY);

    const vBase = i * 3;
    positions[vBase * 3] = lx;
    positions[vBase * 3 + 1] = ly;
    positions[vBase * 3 + 2] = lz;

    positions[(vBase + 1) * 3] = cx;
    positions[(vBase + 1) * 3 + 1] = cy;
    positions[(vBase + 1) * 3 + 2] = cz;

    positions[(vBase + 2) * 3] = rxPos;
    positions[(vBase + 2) * 3 + 1] = ry;
    positions[(vBase + 2) * 3 + 2] = rzPos;

    const vCoord = s.cumulativeDistance * 0.1;
    uvs[vBase * 2] = 0;
    uvs[vBase * 2 + 1] = vCoord;
    uvs[(vBase + 1) * 2] = 0.5;
    uvs[(vBase + 1) * 2 + 1] = vCoord;
    uvs[(vBase + 2) * 2] = 1;
    uvs[(vBase + 2) * 2 + 1] = vCoord;
  }

  let idx = 0;
  for (let i = 0; i < count - 1; i++) {
    const aL = i * 3;
    const aC = aL + 1;
    const aR = aL + 2;
    const bL = aL + 3;
    const bC = aL + 4;
    const bR = aL + 5;

    indices[idx++] = aL;
    indices[idx++] = aC;
    indices[idx++] = bL;
    indices[idx++] = aC;
    indices[idx++] = bC;
    indices[idx++] = bL;

    indices[idx++] = aC;
    indices[idx++] = aR;
    indices[idx++] = bC;
    indices[idx++] = aR;
    indices[idx++] = bR;
    indices[idx++] = bC;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

function buildTurnaroundApronGeometry(
  endStation: RoadStation,
  heightfield: TerrainHeightfield,
): THREE.BufferGeometry {
  const segments = 24;
  const radius = 6.2;
  const positions = new Float32Array((segments + 1) * 3);
  const indices: number[] = [];

  positions[0] = endStation.x;
  positions[1] = Math.max(endStation.y, sampleTerrainHeight(heightfield, endStation.x, endStation.z)) + 0.175;
  positions[2] = endStation.z;

  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const vx = endStation.x + Math.cos(angle) * radius;
    const vz = endStation.z + Math.sin(angle) * radius;
    const vy = sampleTerrainHeight(heightfield, vx, vz) + 0.15;
    positions[(i + 1) * 3] = vx;
    positions[(i + 1) * 3 + 1] = vy;
    positions[(i + 1) * 3 + 2] = vz;

    const next = i + 1 < segments ? i + 2 : 1;
    indices.push(0, next, i + 1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Generates terrain-conforming road geometry for the southwest road extension (W10 -> E9).
 */
export function buildRoadExtensionGeometries(
  heightfield: TerrainHeightfield,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): RoadExtensionGeometries | null {
  const stations = buildRoadExtensionStations(heightfield, layout);
  if (stations.length < 2) return null;

  const w10Y = layout.roadExtension?.waypoints[0].y;
  const roadSurface = buildCrownedRoadStripGeometry(stations, 3.45, 0.16, heightfield, w10Y);
  const roadShoulders = buildRoadShouldersGeometry(stations, heightfield);
  const centerLine = buildCenterLineGeometry(stations, heightfield);
  const turnaroundApron = buildTurnaroundApronGeometry(stations[stations.length - 1], heightfield);

  return {
    roadSurface,
    roadShoulders,
    centerLine,
    turnaroundApron,
    stations,
  };
}
