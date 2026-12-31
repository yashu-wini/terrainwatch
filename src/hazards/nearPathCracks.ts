import { DEFAULT_WORLD_LAYOUT, type WorldCoordinate, type WorldLayoutConfig } from '../config/worldLayout';
import { createSeededRng } from '../environment/seededRng';
import { MONITORING_STATION, SETTLEMENT_HOUSES } from '../environment/settlementLayout';
import type { ExperienceMode } from '../gameplay/types';
import type { SimulationState } from '../simulation';
import { lerp, projectOntoPolyline } from '../terrain/mathHelpers';
import { sampleTerrainSlopeDegrees } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { sampleGroundOrRoadSurfaceY } from './mudStreamUtils';

export interface NearPathCrackSegment {
  readonly dx: number;
  readonly dz: number;
  readonly rotY: number;
  readonly len: number;
  readonly width: number;
}

export interface NearPathCrackAnchor {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly onRoad: boolean;
  readonly createdAtSec: number;
  readonly segments: readonly NearPathCrackSegment[];
}

export interface NearPathCrackContext {
  readonly mode: ExperienceMode;
  readonly observerX: number;
  readonly observerZ: number;
  readonly observerYaw: number;
  readonly simulation: SimulationState;
  readonly heightfield: TerrainHeightfield;
  readonly roadSpline: readonly WorldCoordinate[];
  readonly layout?: WorldLayoutConfig;
  readonly nextCounter: { current: number };
}

const MAX_NEAR_PATH_CRACKS = 10;

function isInsideExcludedArea(
  x: number,
  z: number,
  heightfield: TerrainHeightfield,
  layout: WorldLayoutConfig,
): boolean {
  if (
    x < layout.bounds.minX + 10 ||
    x > layout.bounds.maxX - 10 ||
    z < layout.bounds.minZ + 10 ||
    z > layout.bounds.maxZ - 10
  ) {
    return true;
  }

  for (const h of SETTLEMENT_HOUSES) {
    const pad = 2.0;
    if (
      Math.abs(x - h.x) <= h.width * 0.5 + pad &&
      Math.abs(z - h.z) <= h.depth * 0.5 + pad
    ) {
      return true;
    }
  }

  const hut = MONITORING_STATION.hut;
  if (
    Math.abs(x - hut.x) <= hut.width * 0.5 + 2.0 &&
    Math.abs(z - hut.z) <= hut.depth * 0.5 + 2.0
  ) {
    return true;
  }

  for (const area of layout.candidateAreas) {
    if (
      x >= area.bounds.minX &&
      x <= area.bounds.maxX &&
      z >= area.bounds.minZ &&
      z <= area.bounds.maxZ
    ) {
      const slopeDeg = sampleTerrainSlopeDegrees(heightfield, x, z);
      if (slopeDeg < 3.5) return true;
    }
  }

  return false;
}

function buildCrackSegments(seed: number, counter: number): readonly NearPathCrackSegment[] {
  const rng = createSeededRng((seed ^ (counter * 0x45d9f3b)) >>> 0);
  const segCount = rng() > 0.45 ? 4 : 3;
  const segments: NearPathCrackSegment[] = [];

  let cursorX = -0.35 * (segCount - 1) * 0.5;
  let cursorZ = (rng() - 0.5) * 0.14;
  let baseAngle = (rng() - 0.5) * 0.65;

  for (let i = 0; i < segCount; i++) {
    const len = lerp(0.42, 0.78, rng());
    const width = lerp(0.026, 0.048, rng());
    const angle = baseAngle + (rng() - 0.5) * 0.52;
    segments.push({
      dx: cursorX + Math.cos(angle) * len * 0.45,
      dz: cursorZ + Math.sin(angle) * len * 0.45,
      rotY: angle,
      len,
      width,
    });
    cursorX += Math.cos(angle) * len * 0.85;
    cursorZ += Math.sin(angle) * len * 0.85;
    baseAngle = angle * 0.65;
  }

  // Optional tiny hairline fork off the middle junction
  if (segCount >= 3 && segments.length > 1) {
    const mid = segments[1];
    segments.push({
      dx: mid.dx + 0.18,
      dz: mid.dz + 0.16,
      rotY: mid.rotY + (rng() > 0.5 ? 0.68 : -0.68),
      len: lerp(0.28, 0.46, rng()),
      width: lerp(0.02, 0.036, rng()),
    });
  }

  return segments;
}

/**
 * Evaluates and stamps slight hairline ground/road cracks directly ahead on the
 * player's or vehicle's path (~1.2–2.2 m ahead on foot, ~2.4–4.0 m ahead of car)
 * once monsoon wetting begins, anchoring each crack in fixed world coordinates.
 */
export function stepNearPathCracks(
  prevCracks: readonly NearPathCrackAnchor[],
  ctx: NearPathCrackContext,
): readonly NearPathCrackAnchor[] {
  const { mode, observerX, observerZ, observerYaw, simulation, heightfield, roadSpline } = ctx;
  const layout = ctx.layout ?? DEFAULT_WORLD_LAYOUT;

  if (mode === 'overview' || simulation.elapsedSeconds < 0.05) {
    return prevCracks.length === 0 ? prevCracks : [];
  }

  // After bridge collapse, stop stamping dynamic cracks in the settlement/bridge area
  if (simulation.landslide.bridgeFailure?.status === 'collapsed' && observerZ >= 120) {
    return prevCracks;
  }

  // Road Watch keeps the first 20 s of driving completely clear; Slope Watch starts on wetting (~3.5 s)
  const ready =
    mode === 'road-watch'
      ? simulation.elapsedSeconds >= 20.0
      : simulation.rainfall.soilWetnessIndex >= 0.16 || simulation.elapsedSeconds >= 3.5;
  if (!ready) {
    return prevCracks;
  }

  // Observer forward conventions match SlopeWatch (-sin, -cos) and RoadWatch (+sin, +cos)
  const fwdX = mode === 'road-watch' ? Math.sin(observerYaw) : -Math.sin(observerYaw);
  const fwdZ = mode === 'road-watch' ? Math.cos(observerYaw) : -Math.cos(observerYaw);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const minLook = mode === 'road-watch' ? 2.0 : 0.85;
  const maxLook = mode === 'road-watch' ? 5.2 : 2.75;

  // Check if a slight crack already exists right ahead in the player's field of travel
  const hasCrackRightAhead = prevCracks.some((c) => {
    const dx = c.x - observerX;
    const dz = c.z - observerZ;
    const dist = Math.hypot(dx, dz);
    if (dist < minLook || dist > maxLook) return false;
    const dot = (dx * fwdX + dz * fwdZ) / Math.max(1e-4, dist);
    return dot >= 0.55;
  });

  if (hasCrackRightAhead) {
    return prevCracks;
  }

  const counter = ctx.nextCounter.current + 1;
  const rng = createSeededRng((simulation.seed ^ (counter * 0x27d4eb2d)) >>> 0);

  const lookAheadDist =
    mode === 'road-watch' ? lerp(2.5, 4.1, rng()) : lerp(1.25, 2.15, rng());
  const lateralJitter =
    mode === 'road-watch' ? (rng() - 0.5) * 1.4 : (rng() - 0.5) * 0.9;

  const cx = observerX + fwdX * lookAheadDist + rightX * lateralJitter;
  const cz = observerZ + fwdZ * lookAheadDist + rightZ * lateralJitter;

  if (isInsideExcludedArea(cx, cz, heightfield, layout)) {
    return prevCracks;
  }

  const roadProj = projectOntoPolyline(cx, cz, roadSpline);
  const onRoad = roadProj.distance <= 3.7;
  const cy = sampleGroundOrRoadSurfaceY(cx, cz, heightfield, roadSpline) + 0.024;

  // Don't double-stack within 1.1 m of another already-placed path crack
  if (prevCracks.some((c) => Math.hypot(c.x - cx, c.z - cz) < 1.1)) {
    return prevCracks;
  }

  ctx.nextCounter.current = counter;
  const anchor: NearPathCrackAnchor = {
    id: `path-crack-${simulation.seed}-${counter}`,
    x: cx,
    y: cy,
    z: cz,
    yaw: observerYaw + (rng() - 0.5) * 0.9,
    onRoad,
    createdAtSec: simulation.elapsedSeconds,
    segments: buildCrackSegments(simulation.seed, counter),
  };

  const pruned = prevCracks.filter((c) => Math.hypot(c.x - observerX, c.z - observerZ) <= 22);
  const trimmed =
    pruned.length >= MAX_NEAR_PATH_CRACKS
      ? pruned.slice(pruned.length - (MAX_NEAR_PATH_CRACKS - 1))
      : pruned;

  return [...trimmed, anchor];
}
