import { DEFAULT_WORLD_LAYOUT, type WorldCoordinate, type WorldLayoutConfig } from '../config/worldLayout';
import { createSeededRng } from '../environment/seededRng';
import type { LandslideState, RoadDamageState, SimulationEvent } from '../simulation/simulationTypes';
import {
  clamp,
  lerp,
  projectOntoPolyline,
  sampleCentripetalCatmullRom,
  smoothstep,
} from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';

export interface RoadCenterSample {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface RoadCrackRenderSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly len: number;
}

export interface RoadRubbleMoundSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  readonly yaw: number;
  readonly isBigRock: boolean;
}

export interface RoadMudPuddleSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly stretchX: number;
  readonly stretchZ: number;
  readonly yaw: number;
}

export interface FallenRoadTreeSpec {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly length: number;
  readonly radius: number;
  readonly rootOffset: number;
}

export interface FallenRoadBranchSpec {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly length: number;
  readonly radius: number;
  readonly forkAngle: number;
}

export type RoadObstacleKind =
  | 'rubble-mound'
  | 'fallen-tree'
  | 'tree-branch'
  | 'roadside-debris'
  | 'rockfall-stone'
  | 'bridge-collapse';

export interface RoadCircleObstacle2D {
  readonly shape: 'circle';
  readonly id: string;
  readonly kind: RoadObstacleKind;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly blocksFullLane: boolean;
  readonly arc?: number;
}

export interface RoadCapsuleObstacle2D {
  readonly shape: 'capsule';
  readonly id: string;
  readonly kind: 'fallen-tree' | 'tree-branch';
  readonly x1: number;
  readonly z1: number;
  readonly x2: number;
  readonly z2: number;
  readonly radius: number;
  readonly blocksFullLane: boolean;
  readonly arc1?: number;
  readonly arc2?: number;
}

export type RoadObstacle2D = RoadCircleObstacle2D | RoadCapsuleObstacle2D;

interface CachedDamageBase {
  readonly centerSample: RoadCenterSample;
  readonly cracks: readonly RoadCrackRenderSpec[];
  readonly rubbleMounds: readonly RoadRubbleMoundSpec[];
  readonly mudPuddles: readonly RoadMudPuddleSpec[];
  readonly moundArcs: readonly { readonly arc: number; readonly centerDist: number }[];
}

interface CachedTreesBase {
  readonly trees: readonly FallenRoadTreeSpec[];
  readonly branches: readonly FallenRoadBranchSpec[];
}

const DAMAGE_BASE_CACHE = new Map<string, CachedDamageBase>();
const TREES_BASE_CACHE = new Map<string, CachedTreesBase>();
const TREE_CAPSULE_ARC_CACHE = new Map<
  string,
  { readonly minCenterDist: number; readonly arc1: number; readonly arc2: number }
>();

function getSplineSignature(spline: readonly WorldCoordinate[]): string {
  const first = spline[0];
  const last = spline[spline.length - 1];
  return `${spline.length}:${first?.x ?? 0},${first?.z ?? 0}:${last?.x ?? 0},${last?.z ?? 0}`;
}

function setBoundedCache<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.size >= 64) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function computeRoadTangentAt(
  cx: number,
  cz: number,
  spline: readonly WorldCoordinate[],
): { tx: number; tz: number; yaw: number; proj: ReturnType<typeof projectOntoPolyline> } {
  const proj = projectOntoPolyline(cx, cz, spline);
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < spline.length; i++) {
    const dx = spline[i].x - proj.closestX;
    const dz = spline[i].z - proj.closestZ;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }
  const prev = spline[Math.max(0, bestIdx - 1)];
  const next = spline[Math.min(spline.length - 1, bestIdx + 1)];
  const dx = next.x - prev.x;
  const dz = next.z - prev.z;
  const len = Math.max(1e-4, Math.hypot(dx, dz));
  return {
    tx: dx / len,
    tz: dz / len,
    yaw: Math.atan2(dx, dz),
    proj,
  };
}

function buildCachedDamageBase(
  roadDamage: RoadDamageState,
  heightfield: TerrainHeightfield,
  seed: number,
  spline: readonly WorldCoordinate[],
): CachedDamageBase {
  const cxKey = Math.round(roadDamage.affectedCenterX * 100);
  const czKey = Math.round(roadDamage.affectedCenterZ * 100);
  const key = `${seed}:${cxKey}:${czKey}:${heightfield.resolution}:${getSplineSignature(spline)}`;
  const cached = DAMAGE_BASE_CACHE.get(key);
  if (cached) return cached;

  const { proj, yaw } = computeRoadTangentAt(
    roadDamage.affectedCenterX,
    roadDamage.affectedCenterZ,
    spline,
  );
  const cx = proj.closestX;
  const cz = proj.closestZ;
  const cy = Math.max(proj.elevation, sampleTerrainHeight(heightfield, cx, cz));
  const centerSample: RoadCenterSample = { x: cx, y: cy, z: cz, yaw };

  const rng = createSeededRng(seed ^ 0x41c0d987);
  const cracks: RoadCrackRenderSpec[] = [];
  for (let i = 0; i < 8; i++) {
    const along = lerp(-14, 14, i / 7) + (rng() - 0.5) * 2.2;
    const across = (rng() - 0.5) * 4.4;
    const crackYaw = (rng() - 0.5) * 1.1;
    const x = cx + Math.sin(yaw) * along + Math.cos(yaw) * across;
    const z = cz + Math.cos(yaw) * along - Math.sin(yaw) * across;
    const y = sampleTerrainHeight(heightfield, x, z);
    cracks.push({ x, y: Math.max(cy, y), z, yaw: crackYaw, len: lerp(2.2, 4.6, rng()) });
  }

  const rubbleMounds: RoadRubbleMoundSpec[] = [];
  const moundArcs: { arc: number; centerDist: number }[] = [];
  const cum: number[] = [0];
  for (let i = 1; i < spline.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(spline[i].x - spline[i - 1].x, spline[i].z - spline[i - 1].z));
  }

  for (let i = 0; i < 10; i++) {
    const along = lerp(-12, 12, i / 9) + (rng() - 0.5) * 1.8;
    const across = lerp(-2.8, 2.4, rng());
    const x = cx + Math.sin(yaw) * along + Math.cos(yaw) * across;
    const z = cz + Math.cos(yaw) * along - Math.sin(yaw) * across;
    const y = Math.max(cy, sampleTerrainHeight(heightfield, x, z));
    const isBigRock = i % 3 === 0 || i === 5;
    rubbleMounds.push({
      x,
      y,
      z,
      rx: isBigRock ? lerp(1.45, 2.55, rng()) : lerp(1.05, 1.9, rng()),
      ry: isBigRock ? lerp(0.95, 1.6, rng()) : lerp(0.5, 0.95, rng()),
      rz: isBigRock ? lerp(1.35, 2.45, rng()) : lerp(1.0, 1.85, rng()),
      yaw: rng() * Math.PI,
      isBigRock,
    });
    const mProj = projectOntoPolyline(x, z, spline);
    const arc = findArcAlongSpline(x, z, spline, cum);
    moundArcs.push({ arc, centerDist: mProj.distance });
  }

  const mudPuddles: RoadMudPuddleSpec[] = [];
  for (let i = 0; i < 4; i++) {
    const along = lerp(-13, 11, i / 3) + (rng() - 0.5) * 2.5;
    const across = lerp(-2.0, 2.0, rng());
    const x = cx + Math.sin(yaw) * along + Math.cos(yaw) * across;
    const z = cz + Math.cos(yaw) * along - Math.sin(yaw) * across;
    const y = Math.max(cy, sampleTerrainHeight(heightfield, x, z));
    mudPuddles.push({
      x,
      y,
      z,
      radius: lerp(2.2, 3.6, rng()),
      stretchX: lerp(0.85, 1.35, rng()),
      stretchZ: lerp(0.95, 1.45, rng()),
      yaw: rng() * Math.PI,
    });
  }

  const result = { centerSample, cracks, rubbleMounds, mudPuddles, moundArcs };
  setBoundedCache(DAMAGE_BASE_CACHE, key, result);
  return result;
}

/**
 * Computes exact, deterministic cracks, mud puddles, and big rock/rubble placements shared
 * by both `RoadDamageModule` rendering and `roadWatchPhysics` 2D obstacle collision.
 */
export function buildRoadDamageRenderData(
  roadDamage: RoadDamageState,
  heightfield: TerrainHeightfield,
  seed: number,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
  roadSplineArg?: readonly WorldCoordinate[],
): {
  readonly centerSample: RoadCenterSample;
  readonly cracks: readonly RoadCrackRenderSpec[];
  readonly rubbleMounds: readonly RoadRubbleMoundSpec[];
  readonly mudPuddles: readonly RoadMudPuddleSpec[];
} {
  const spline = roadSplineArg ?? sampleCentripetalCatmullRom(layout.road.waypoints, 48);
  const { centerSample, cracks, rubbleMounds, mudPuddles } = buildCachedDamageBase(
    roadDamage,
    heightfield,
    seed,
    spline,
  );
  return { centerSample, cracks, rubbleMounds, mudPuddles };
}

function buildCachedTreesBase(
  roadDamage: RoadDamageState,
  heightfield: TerrainHeightfield,
  seed: number,
): CachedTreesBase {
  const key = `${seed}:${Math.round(roadDamage.affectedCenterX * 100)}:${Math.round(roadDamage.affectedCenterZ * 100)}:${heightfield.resolution}`;
  const cached = TREES_BASE_CACHE.get(key);
  if (cached) return cached;

  const rng = createSeededRng(seed ^ 0x892b4011);
  const cx = roadDamage.affectedCenterX;
  const cz = roadDamage.affectedCenterZ;

  const specs = [
    { dx: -4.2, dz: -1.2, yaw: 0.42, len: 8.8, rad: 0.34 },
    { dx: 2.8, dz: 0.6, yaw: -0.68, len: 7.9, rad: 0.3 },
    { dx: 9.2, dz: -0.9, yaw: 0.95, len: 7.2, rad: 0.28 },
  ];

  const trees = specs.map((sp, i) => {
    const x = cx + sp.dx + (rng() - 0.5) * 1.4;
    const z = cz + sp.dz + (rng() - 0.5) * 1.0;
    const y = sampleTerrainHeight(heightfield, x, z);
    return {
      id: `fallen-road-tree-${i}`,
      x,
      y,
      z,
      yaw: sp.yaw,
      length: sp.len,
      radius: sp.rad,
      rootOffset: -sp.len * 0.46,
    };
  });

  const branches: FallenRoadBranchSpec[] = [];
  for (let i = 0; i < 5; i++) {
    const x = cx + lerp(-10.5, 10.5, i / 4) + (rng() - 0.5) * 2.2;
    const z = cz + lerp(-2.1, 2.1, rng());
    const y = sampleTerrainHeight(heightfield, x, z);
    branches.push({
      id: `fallen-road-branch-${i}`,
      x,
      y,
      z,
      yaw: (rng() - 0.5) * Math.PI,
      length: lerp(3.0, 4.6, rng()),
      radius: lerp(0.14, 0.24, rng()),
      forkAngle: lerp(0.45, 0.85, rng()) * (i % 2 === 0 ? 1 : -1),
    });
  }

  const entry = { trees, branches };
  setBoundedCache(TREES_BASE_CACHE, key, entry);
  return entry;
}

/**
 * Computes exact deterministic fallen roadside tree trunk placements shared by both
 * `VegetationFailureModule` rendering and `roadWatchPhysics` 2D obstacle collision.
 */
export function buildFallenRoadTreesData(
  roadDamage: RoadDamageState,
  heightfield: TerrainHeightfield,
  seed: number,
): readonly FallenRoadTreeSpec[] {
  return buildCachedTreesBase(roadDamage, heightfield, seed).trees;
}

/**
 * Computes exact deterministic snapped tree branch placements shared by both
 * `VegetationFailureModule` rendering and `roadWatchPhysics` 2D obstacle collision.
 */
export function buildFallenRoadBranchesData(
  roadDamage: RoadDamageState,
  heightfield: TerrainHeightfield,
  seed: number,
): readonly FallenRoadBranchSpec[] {
  return buildCachedTreesBase(roadDamage, heightfield, seed).branches;
}

function segmentDistanceToPolyline(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  polyline: readonly WorldCoordinate[],
): number {
  let minD = Infinity;
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const sx = lerp(x1, x2, t);
    const sz = lerp(z1, z2, t);
    const d = projectOntoPolyline(sx, sz, polyline).distance;
    if (d < minD) minD = d;
  }
  return minD;
}

/**
 * Evaluates all active 2D road obstacles matching rendered hazard geometry at the
 * current simulation state. Shoulder-only piles retain 2D collision on contact while
 * `blocksFullLane` marks only obstacles encroaching into the carriageway lane.
 */
export function evaluateActiveRoadObstacles(
  landslide: LandslideState | undefined,
  events: readonly SimulationEvent[] | undefined,
  heightfield: TerrainHeightfield,
  roadSpline: readonly WorldCoordinate[],
  seed: number,
  _layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): readonly RoadObstacle2D[] {
  const obstacles: RoadObstacle2D[] = [];

  if (landslide) {
    const rd = landslide.roadDamage;
    const debrisAlpha = clamp(rd.debrisObstruction, 0, 1);
    if (debrisAlpha >= 0.08) {
      const { rubbleMounds, moundArcs } = buildCachedDamageBase(rd, heightfield, seed, roadSpline);
      for (let i = 0; i < rubbleMounds.length; i++) {
        const m = rubbleMounds[i];
        const radius = Math.max(m.rx, m.rz) * debrisAlpha * 0.84;
        const centerDist = moundArcs[i].centerDist;
        const blocksFullLane = rd.blocked || centerDist - radius < 1.15;
        obstacles.push({
          shape: 'circle',
          id: `rubble-mound-${i}`,
          kind: 'rubble-mound',
          x: m.x,
          z: m.z,
          radius,
          blocksFullLane,
          arc: moundArcs[i].arc,
        });
      }
    }

    const roadTreeFall = clamp(rd.fallenTreeObstruction, 0, 1);
    if (roadTreeFall >= 0.1) {
      const trees = buildFallenRoadTreesData(rd, heightfield, seed);
      const treeFallQ = Math.round(roadTreeFall * 25) / 25;
      const fallAngle = lerp(0.15, Math.PI * 0.49, treeFallQ);
      const horizScale = Math.sin(fallAngle);
      const trunkReach = smoothstep(0.1, 0.72, roadTreeFall);
      const splineSig = getSplineSignature(roadSpline);

      let cum: number[] | null = null;
      const getCum = () => {
        if (!cum) {
          cum = [0];
          for (let k = 1; k < roadSpline.length; k++) {
            cum.push(
              cum[k - 1] +
                Math.hypot(roadSpline[k].x - roadSpline[k - 1].x, roadSpline[k].z - roadSpline[k - 1].z),
            );
          }
        }
        return cum;
      };

      for (const tree of trees) {
        const dirX = Math.sin(tree.yaw);
        const dirZ = Math.cos(tree.yaw);
        const startAlong = tree.rootOffset * horizScale;
        const endAlong = tree.length * 0.38 * horizScale;
        const x1 = tree.x + dirX * startAlong;
        const z1 = tree.z + dirZ * startAlong;
        const x2 = tree.x + dirX * endAlong;
        const z2 = tree.z + dirZ * endAlong;
        const trunkRad = tree.radius + 0.55 * trunkReach;

        const treeKey = `${tree.id}:${Math.round(tree.x * 100)}:${Math.round(tree.z * 100)}:${treeFallQ}:${splineSig}`;
        let cachedArc = TREE_CAPSULE_ARC_CACHE.get(treeKey);
        if (!cachedArc) {
          const minCenterDist = segmentDistanceToPolyline(x1, z1, x2, z2, roadSpline);
          const cumTable = getCum();
          const arc1 = findArcAlongSpline(x1, z1, roadSpline, cumTable);
          const arc2 = findArcAlongSpline(x2, z2, roadSpline, cumTable);
          cachedArc = { minCenterDist, arc1, arc2 };
          setBoundedCache(TREE_CAPSULE_ARC_CACHE, treeKey, cachedArc);
        }

        const blocksFullLane = rd.blocked || cachedArc.minCenterDist - trunkRad < 1.2;

        obstacles.push({
          shape: 'capsule',
          id: tree.id,
          kind: 'fallen-tree',
          x1,
          z1,
          x2,
          z2,
          radius: trunkRad,
          blocksFullLane,
          arc1: cachedArc.arc1,
          arc2: cachedArc.arc2,
        });
      }

      const branches = buildFallenRoadBranchesData(rd, heightfield, seed);
      for (const br of branches) {
        const dirX = Math.sin(br.yaw);
        const dirZ = Math.cos(br.yaw);
        const halfLen = br.length * 0.5 * horizScale;
        const x1 = br.x - dirX * halfLen;
        const z1 = br.z - dirZ * halfLen;
        const x2 = br.x + dirX * halfLen;
        const z2 = br.z + dirZ * halfLen;
        const branchRad = br.radius + 0.35 * trunkReach;

        const brKey = `${br.id}:${Math.round(br.x * 100)}:${Math.round(br.z * 100)}:${treeFallQ}:${splineSig}`;
        let cachedArc = TREE_CAPSULE_ARC_CACHE.get(brKey);
        if (!cachedArc) {
          const minCenterDist = segmentDistanceToPolyline(x1, z1, x2, z2, roadSpline);
          const cumTable = getCum();
          const arc1 = findArcAlongSpline(x1, z1, roadSpline, cumTable);
          const arc2 = findArcAlongSpline(x2, z2, roadSpline, cumTable);
          cachedArc = { minCenterDist, arc1, arc2 };
          setBoundedCache(TREE_CAPSULE_ARC_CACHE, brKey, cachedArc);
        }

        obstacles.push({
          shape: 'capsule',
          id: br.id,
          kind: 'tree-branch',
          x1,
          z1,
          x2,
          z2,
          radius: branchRad,
          blocksFullLane: rd.blocked || cachedArc.minCenterDist - branchRad < 1.15,
          arc1: cachedArc.arc1,
          arc2: cachedArc.arc2,
        });
      }
    }
  }

  if (events) {
    const roadDebrisEvt = events.find((e) => e.type === 'roadside-debris');
    if (roadDebrisEvt && (roadDebrisEvt.status === 'active' || roadDebrisEvt.status === 'completed')) {
      const piles = [
        { x: 34, z: -38.8, scaleFactor: 1 },
        ...(roadDebrisEvt.spatiallyAdapted
          ? [{ x: roadDebrisEvt.location.x, z: roadDebrisEvt.location.z, scaleFactor: 0.78 }]
          : []),
      ];
      for (let i = 0; i < piles.length; i++) {
        const p = piles[i];
        const s = (0.5 + 0.5 * roadDebrisEvt.progress) * p.scaleFactor;
        const radius = 2.0 * s;
        const centerDist = projectOntoPolyline(p.x, p.z, roadSpline).distance;
        // Shoulder-only pile (like fixed (34, -38.8) on north shoulder) stays passable along center/south lane
        const blocksFullLane = centerDist <= 1.75 && centerDist - radius < 0.7;
        obstacles.push({
          shape: 'circle',
          id: `cue-roadside-debris-${i}`,
          kind: 'roadside-debris',
          x: p.x,
          z: p.z,
          radius,
          blocksFullLane,
        });
      }
    }

    const rockfallEvt = events.find((e) => e.type === 'small-rockfall');
    if (rockfallEvt && (rockfallEvt.status === 'active' || rockfallEvt.status === 'completed')) {
      const stones = [
        { sx: -14, sz: -43.5, ex: -14, ez: -38.8, r: 0.62 },
        { sx: -12.8, sz: -43.0, ex: -12.6, ez: -38.4, r: 0.48 },
        { sx: 24, sz: -42.5, ex: 24, ez: -38.6, r: 0.66 },
        ...(rockfallEvt.spatiallyAdapted && rockfallEvt.secondaryLocation
          ? [
              {
                sx: rockfallEvt.location.x,
                sz: rockfallEvt.location.z,
                ex: rockfallEvt.secondaryLocation.x,
                ez: rockfallEvt.secondaryLocation.z,
                r: 0.58,
              },
              {
                sx: rockfallEvt.location.x - 0.55,
                sz: rockfallEvt.location.z + 0.35,
                ex: rockfallEvt.secondaryLocation.x - 0.35,
                ez: rockfallEvt.secondaryLocation.z + 0.2,
                r: 0.4,
              },
              {
                sx: rockfallEvt.location.x + 0.65,
                sz: rockfallEvt.location.z - 0.25,
                ex: rockfallEvt.secondaryLocation.x + 0.5,
                ez: rockfallEvt.secondaryLocation.z - 0.15,
                r: 0.46,
              },
            ]
          : []),
      ];
      const slideT = clamp(rockfallEvt.progress * 1.4, 0, 1);
      for (let i = 0; i < stones.length; i++) {
        const st = stones[i];
        const x = lerp(st.sx, st.ex, slideT);
        const z = lerp(st.sz, st.ez, slideT);
        const roadDist = projectOntoPolyline(x, z, roadSpline).distance;
        if (roadDist <= 3.6 + st.r) {
          obstacles.push({
            shape: 'circle',
            id: `cue-rockfall-stone-${i}`,
            kind: 'rockfall-stone',
            x,
            z,
            radius: st.r,
            blocksFullLane: false,
          });
        }
      }
    }
  }

  return obstacles;
}

export function findArcAlongSpline(
  x: number,
  z: number,
  roadSpline: readonly WorldCoordinate[],
  cumulativeDistances: readonly number[],
): number {
  let bestDistSq = Infinity;
  let bestArc = 0;

  for (let i = 0; i < roadSpline.length - 1; i++) {
    const a = roadSpline[i];
    const b = roadSpline[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    if (lenSq <= 1e-6) continue;
    const t = clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1);
    const px = a.x + abx * t;
    const pz = a.z + abz * t;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestArc = lerp(cumulativeDistances[i], cumulativeDistances[i + 1], t);
    }
  }

  return bestArc;
}

/**
 * Computes the true minimum/maximum spline arc span covered by full-lane-blocking
 * obstacles so Assisted braking and HUD blockage boundaries match rendered debris edges.
 */
export function computeBlockedArcEnvelope(
  obstacles: readonly RoadObstacle2D[],
  roadSpline: readonly WorldCoordinate[],
  cumulativeDistances: readonly number[],
  totalLength: number,
): { startMeters: number; endMeters: number } | null {
  let minArc = Infinity;
  let maxArc = -Infinity;

  for (const obs of obstacles) {
    if (!obs.blocksFullLane) continue;
    if (obs.shape === 'circle') {
      const arc = obs.arc ?? findArcAlongSpline(obs.x, obs.z, roadSpline, cumulativeDistances);
      minArc = Math.min(minArc, arc - obs.radius);
      maxArc = Math.max(maxArc, arc + obs.radius);
    } else {
      const a1 = obs.arc1 ?? findArcAlongSpline(obs.x1, obs.z1, roadSpline, cumulativeDistances);
      const a2 = obs.arc2 ?? findArcAlongSpline(obs.x2, obs.z2, roadSpline, cumulativeDistances);
      minArc = Math.min(minArc, a1 - obs.radius, a2 - obs.radius);
      maxArc = Math.max(maxArc, a1 + obs.radius, a2 + obs.radius);
    }
  }

  if (!Number.isFinite(minArc) || !Number.isFinite(maxArc)) {
    return null;
  }

  return {
    startMeters: clamp(minArc, 0, totalLength),
    endMeters: clamp(maxArc, 0, totalLength),
  };
}

/**
 * Evaluates full-lane barrier obstacles & spline span for a collapsed or cracking
 * Lower-Valley Bridge independently from upstream W3-W5 landslide debris.
 */
export function evaluateBridgeBlockage(
  landslide: LandslideState | undefined,
  roadSpline: readonly WorldCoordinate[],
  cumulativeDistances: readonly number[],
  totalLength: number,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): {
  readonly obstacles: readonly RoadObstacle2D[];
  readonly blockSpan: { readonly startMeters: number; readonly endMeters: number } | null;
} {
  const bf = landslide?.bridgeFailure;
  const bridge = layout.bridges[0];
  if (!bf || !bridge || bf.status === 'intact') {
    return { obstacles: [], blockSpan: null };
  }

  const bridgeArc = findArcAlongSpline(bridge.x, bridge.z, roadSpline, cumulativeDistances);
  const startMeters = clamp(bridgeArc - 13.5, 0, totalLength);
  const endMeters = clamp(bridgeArc + 13.5, 0, totalLength);

  // Only hard-block 2D collision once collapsed; cracking triggers Assisted slowdown & warning
  const obstacles: RoadObstacle2D[] =
    bf.status === 'collapsed'
      ? [
          {
            shape: 'circle',
            id: `bridge-collapse-${bridge.id}`,
            kind: 'bridge-collapse',
            x: bridge.x,
            z: bridge.z,
            radius: 12.0,
            blocksFullLane: true,
            arc: bridgeArc,
          },
        ]
      : [];

  return {
    obstacles,
    blockSpan: { startMeters, endMeters },
  };
}
