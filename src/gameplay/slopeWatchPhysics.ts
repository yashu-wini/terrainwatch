import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import type { EnvironmentPlacements } from '../environment/placementRules';
import {
  CANDIDATE_SHELTERS,
  ENTERABLE_HOUSE_ID,
  ENTERABLE_HOUSE_INTERIOR,
  MONITORING_STATION,
  SETTLEMENT_HOUSES,
  computeHouseFoundation,
  sampleEnterableHouseFloorY,
  worldToHouseLocal,
  type HouseFootprint,
} from '../environment/settlementLayout';
import { evaluateLocalGroundInstability } from '../hazards/failureZoneUtils';
import type { LandslideState, RainfallState, SimulationEvent } from '../simulation/simulationTypes';
import { clamp, lerp } from '../terrain/mathHelpers';
import {
  sampleTerrainGradient,
  sampleTerrainHeight,
  sampleTerrainSlopeDegrees,
} from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import type {
  ObstacleCollider,
  OrientedHouseCollider,
  SlopeWatchInput,
  SlopeWatchState,
  TerrainFootState,
} from './types';

export const SLOPE_WATCH_EYE_HEIGHT = 1.7;
export const SLOPE_WATCH_WALK_SPEED = 5.5;
export const SLOPE_WATCH_SPRINT_SPEED = 8.5;
export const SLOPE_WATCH_PLAYER_RADIUS = 0.45;
export const SLOPE_WATCH_MAX_UPHILL_SLOPE_DEG = 38;
export const SLOPE_WATCH_MAX_ANY_SLOPE_DEG = 46;

export interface SlopeWatchEnvironment {
  readonly obstacles: readonly ObstacleCollider[];
  readonly enterableHouse: HouseFootprint;
  readonly houseCollider: OrientedHouseCollider;
}

/**
 * Builds circular 2D obstacle colliders for exterior props plus oriented local wall
 * and furniture box colliders for the single enterable settlement house.
 */
export function buildSlopeWatchEnvironment(
  placements: EnvironmentPlacements,
  heightfield: TerrainHeightfield,
): SlopeWatchEnvironment {
  const obstacles: ObstacleCollider[] = [];

  for (const t of placements.tallTrees) {
    obstacles.push({ x: t.x, z: t.z, radius: 0.65 * t.scale });
  }
  for (const t of placements.broadleafTrees) {
    obstacles.push({ x: t.x, z: t.z, radius: 0.6 * t.scale });
  }
  for (const p of placements.palms) {
    obstacles.push({ x: p.x, z: p.z, radius: 0.45 * p.scale });
  }
  for (const r of placements.rocks) {
    if (r.scale >= 0.75) {
      obstacles.push({ x: r.x, z: r.z, radius: 0.9 * r.scale });
    }
  }

  const hut = MONITORING_STATION.hut;
  obstacles.push({
    x: hut.x,
    z: hut.z,
    radius: Math.max(hut.width, hut.depth) * 0.52,
  });
  obstacles.push({
    x: MONITORING_STATION.weatherMast.x,
    z: MONITORING_STATION.weatherMast.z,
    radius: 0.55,
  });

  let enterableHouse = SETTLEMENT_HOUSES[0];
  for (const house of SETTLEMENT_HOUSES) {
    if (house.id === ENTERABLE_HOUSE_ID) {
      enterableHouse = house;
      continue;
    }
    obstacles.push({
      x: house.x,
      z: house.z,
      radius: Math.max(house.width, house.depth) * 0.52,
    });
  }

  const postOffsets: readonly [number, number][] = [
    [-3.7, -2.7],
    [3.7, -2.7],
    [-3.7, 2.7],
    [3.7, 2.7],
  ];
  for (const shelter of CANDIDATE_SHELTERS) {
    const cosY = Math.cos(shelter.yaw);
    const sinY = Math.sin(shelter.yaw);
    for (const [lx, lz] of postOffsets) {
      obstacles.push({
        x: shelter.x + lx * cosY + lz * sinY,
        z: shelter.z - lx * sinY + lz * cosY,
        radius: 0.4,
      });
    }
  }

  const { plinthTopY } = computeHouseFoundation(enterableHouse, heightfield);
  const hw = enterableHouse.width * 0.5;
  const hd = enterableHouse.depth * 0.5;
  const wt = ENTERABLE_HOUSE_INTERIOR.wallThickness;
  const dw = ENTERABLE_HOUSE_INTERIOR.doorHalfWidth;

  const houseCollider: OrientedHouseCollider = {
    centerX: enterableHouse.x,
    centerZ: enterableHouse.z,
    yaw: enterableHouse.yaw,
    width: enterableHouse.width,
    depth: enterableHouse.depth,
    floorY: plinthTopY,
    boxes: [
      // North back wall
      { minX: -hw, maxX: hw, minZ: -hd, maxZ: -hd + wt },
      // West wall
      { minX: -hw, maxX: -hw + wt, minZ: -hd, maxZ: hd },
      // East wall
      { minX: hw - wt, maxX: hw, minZ: -hd, maxZ: hd },
      // South front wall left of 1.6 m doorway
      { minX: -hw, maxX: -dw, minZ: hd - wt, maxZ: hd },
      // South front wall right of 1.6 m doorway
      { minX: dw, maxX: hw, minZ: hd - wt, maxZ: hd },
      // Interior furniture colliders
      ...ENTERABLE_HOUSE_INTERIOR.furnitureBoxes,
    ],
  };

  return {
    obstacles,
    enterableHouse,
    houseCollider,
  };
}

/**
 * Convenience wrapper returning circular obstacle list for external callers.
 */
export function buildSlopeWatchObstacles(
  placements: EnvironmentPlacements,
  heightfield?: TerrainHeightfield,
): ObstacleCollider[] {
  if (heightfield) {
    return [...buildSlopeWatchEnvironment(placements, heightfield).obstacles];
  }
  const obstacles: ObstacleCollider[] = [];
  for (const t of placements.tallTrees) {
    obstacles.push({ x: t.x, z: t.z, radius: 0.65 * t.scale });
  }
  for (const house of SETTLEMENT_HOUSES) {
    if (house.id !== ENTERABLE_HOUSE_ID) {
      obstacles.push({
        x: house.x,
        z: house.z,
        radius: Math.max(house.width, house.depth) * 0.52,
      });
    }
  }
  return obstacles;
}

/**
 * Creates the initial Slope Watch player state at the W2b–W3 roadside overlook,
 * looking Northeast across the roadcut, early warning cues, W4 culvert, and exposed scarp.
 */
export function createInitialSlopeWatchState(
  heightfield: TerrainHeightfield,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): SlopeWatchState {
  const spawn = layout.spawns.slopeWatch;
  const groundY = sampleTerrainHeight(heightfield, spawn.x, spawn.z);
  const recArea = layout.candidateAreas[0];

  return {
    x: spawn.x,
    y: groundY + SLOPE_WATCH_EYE_HEIGHT,
    z: spawn.z,
    // Look Northeast toward W4 culvert & Region 1 slope face (fwdX ~ +0.77, fwdZ ~ -0.64)
    yaw: -0.88,
    pitch: 0.12,
    insideHouse: false,
    hazardExposureSeconds: 0,
    hazardStatus: 'safe',
    vibrationIntensity: 0,
    distanceToRecommendedShelter: Math.hypot(
      spawn.x - recArea.center.x,
      spawn.z - recArea.center.z,
    ),
    terrainFootState: 'stable',
    speedMultiplier: 1,
    nearestHazardEventDistanceMeters: 999,
  };
}

function canTraverseTerrain(
  heightfield: TerrainHeightfield,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
): boolean {
  const fromY = sampleTerrainHeight(heightfield, fromX, fromZ);
  const toY = sampleTerrainHeight(heightfield, toX, toZ);
  const slopeDeg = sampleTerrainSlopeDegrees(heightfield, toX, toZ);

  if (slopeDeg > SLOPE_WATCH_MAX_ANY_SLOPE_DEG) {
    return false;
  }
  if (slopeDeg > SLOPE_WATCH_MAX_UPHILL_SLOPE_DEG && toY > fromY + 0.04) {
    return false;
  }
  return true;
}

function resolveCircleCollisions(
  x: number,
  z: number,
  obstacles: readonly ObstacleCollider[],
  playerRadius = SLOPE_WATCH_PLAYER_RADIUS,
): { x: number; z: number } {
  let rx = x;
  let rz = z;

  for (const obs of obstacles) {
    const minDist = obs.radius + playerRadius;
    const dx = rx - obs.x;
    const dz = rz - obs.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq);
      if (dist > 1e-5) {
        const push = (minDist - dist) / dist;
        rx += dx * push;
        rz += dz * push;
      } else {
        rx += minDist;
      }
    }
  }

  return { x: rx, z: rz };
}

function resolveOrientedHouseCollisions(
  wx: number,
  wz: number,
  house: HouseFootprint,
  collider: OrientedHouseCollider,
  playerRadius = SLOPE_WATCH_PLAYER_RADIUS,
): { x: number; z: number } {
  // Quick bounding check before transforming
  if (Math.hypot(wx - house.x, wz - house.z) > house.width + house.depth) {
    return { x: wx, z: wz };
  }

  let { lx, lz } = worldToHouseLocal(house, wx, wz);

  for (const box of collider.boxes) {
    const closestX = clamp(lx, box.minX, box.maxX);
    const closestZ = clamp(lz, box.minZ, box.maxZ);
    const dx = lx - closestX;
    const dz = lz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < playerRadius * playerRadius) {
      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const push = playerRadius - dist;
        lx += (dx / dist) * push;
        lz += (dz / dist) * push;
      } else {
        // Center is inside box; push out along shortest axis
        const dLeft = Math.abs(lx - box.minX);
        const dRight = Math.abs(box.maxX - lx);
        const dTop = Math.abs(lz - box.minZ);
        const dBot = Math.abs(box.maxZ - lz);
        const minPen = Math.min(dLeft, dRight, dTop, dBot);
        if (minPen === dLeft) lx = box.minX - playerRadius;
        else if (minPen === dRight) lx = box.maxX + playerRadius;
        else if (minPen === dTop) lz = box.minZ - playerRadius;
        else lz = box.maxZ + playerRadius;
      }
    }
  }

  // Transform local back to world XZ
  const cos = Math.cos(house.yaw);
  const sin = Math.sin(house.yaw);
  return {
    x: house.x + lx * cos + lz * sin,
    z: house.z - lx * sin + lz * cos,
  };
}

/**
 * Advances Slope Watch first-person movement by dt seconds with terrain following,
 * world-boundary clamping, steep-slope blocking, obstacle collision, and house entry/exit.
 */
export interface SlopeTerrainFeedback {
  readonly terrainFootState: TerrainFootState;
  readonly speedMultiplier: number;
  readonly vibrationIntensity: number;
  readonly nearestEventDist: number;
  readonly lateralSlipX: number;
  readonly lateralSlipZ: number;
}

/**
 * Evaluates terrain-dependent walking resistance, muddy drag, unstable-ground footing
 * disturbance, and proximity vibration at the player's current coordinates.
 */
export function evaluateSlopeTerrainFeedback(
  x: number,
  z: number,
  insideHouse: boolean,
  heightfield: TerrainHeightfield,
  landslide?: LandslideState,
  rainfall?: RainfallState,
  events?: readonly SimulationEvent[],
): SlopeTerrainFeedback {
  if (insideHouse) {
    return {
      terrainFootState: 'stable',
      speedMultiplier: 1,
      vibrationIntensity: 0,
      nearestEventDist: 999,
      lateralSlipX: 0,
      lateralSlipZ: 0,
    };
  }

  let nearestEventDist = 999;
  let nearestMudOrSeepage = 999;
  let nearestCrackOrBulge = 999;
  if (events) {
    for (const evt of events) {
      if (evt.status !== 'active' && evt.status !== 'completed') continue;
      const d = Math.hypot(evt.location.x - x, evt.location.z - z);
      if (d < nearestEventDist) nearestEventDist = d;
      if (
        evt.type === 'slope-seepage' ||
        evt.type === 'surface-runoff-rill' ||
        evt.type === 'mud-accumulation' ||
        evt.type === 'road-water-crossing'
      ) {
        if (d < nearestMudOrSeepage) nearestMudOrSeepage = d;
      } else if (
        evt.type === 'tension-crack' ||
        evt.type === 'ground-bulge' ||
        evt.type === 'minor-scarp-slump' ||
        evt.type === 'small-rockfall' ||
        evt.type === 'acoustic-cracking' ||
        evt.beatKind === 'ground-shaking'
      ) {
        if (d < nearestCrackOrBulge) nearestCrackOrBulge = d;
      }
    }
  }

  const slopeDeg = sampleTerrainSlopeDegrees(heightfield, x, z);
  const grad = sampleTerrainGradient(heightfield, x, z);
  const gradMag = Math.max(1e-4, Math.hypot(grad.dhdx, grad.dhdz));
  const downX = -grad.dhdx / gradMag;
  const downZ = -grad.dhdz / gradMag;

  const instability = landslide
    ? evaluateLocalGroundInstability(x, z, landslide)
    : { proximityFactor: 0, onMovingGround: false, slideIntensity: 0 };

  if (instability.onMovingGround && instability.slideIntensity > 0.14) {
    return {
      terrainFootState: 'moving-debris',
      speedMultiplier: clamp(0.62 - instability.slideIntensity * 0.16, 0.44, 0.65),
      vibrationIntensity: clamp(0.55 + instability.slideIntensity * 0.4, 0, 1),
      nearestEventDist,
      lateralSlipX: downX * instability.slideIntensity * 4.5,
      lateralSlipZ: downZ * instability.slideIntensity * 4.5,
    };
  }

  const roadMudNear =
    landslide &&
    landslide.roadDamage.mudCoverage >= 0.25 &&
    Math.hypot(x - landslide.roadDamage.affectedCenterX, z - landslide.roadDamage.affectedCenterZ) <
      28;
  const nearUnstableCue = nearestCrackOrBulge <= 18;
  const highSoilInstabilityOnSlope =
    (rainfall?.slopeInstabilityIndex ?? 0) >= 0.48 && slopeDeg >= 13;

  if (instability.proximityFactor > 0.18 || nearUnstableCue || highSoilInstabilityOnSlope) {
    const sev = clamp(
      Math.max(
        instability.proximityFactor,
        nearUnstableCue ? 0.35 : 0,
        highSoilInstabilityOnSlope ? 0.28 : 0,
      ),
      0.18,
      0.75,
    );
    const pulse = 0.5 + 0.5 * Math.sin(x * 0.7 + z * 0.9);
    return {
      terrainFootState: 'unstable',
      speedMultiplier: clamp(0.84 - sev * 0.12, 0.7, 0.85),
      vibrationIntensity: clamp(0.2 + sev * 0.45, 0, 0.65),
      nearestEventDist,
      lateralSlipX: downX * sev * 0.75 * pulse,
      lateralSlipZ: downZ * sev * 0.75 * pulse,
    };
  }

  const wetness = rainfall?.soilWetnessIndex ?? 0;
  if (nearestMudOrSeepage <= 16 || roadMudNear || (wetness >= 0.36 && slopeDeg >= 7)) {
    return {
      terrainFootState: 'wet-muddy',
      speedMultiplier: clamp(lerp(0.9, 0.75, wetness), 0.74, 0.9),
      vibrationIntensity: 0.05,
      nearestEventDist,
      lateralSlipX: 0,
      lateralSlipZ: 0,
    };
  }

  return {
    terrainFootState: 'stable',
    speedMultiplier: 1,
    vibrationIntensity: instability.proximityFactor * 0.25,
    nearestEventDist,
    lateralSlipX: 0,
    lateralSlipZ: 0,
  };
}

export function stepSlopeWatchPlayer(
  state: SlopeWatchState,
  input: SlopeWatchInput,
  dtSeconds: number,
  heightfield: TerrainHeightfield,
  environmentOrObstacles: SlopeWatchEnvironment | readonly ObstacleCollider[],
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
  landslide?: LandslideState,
  rainfall?: RainfallState,
  events?: readonly SimulationEvent[],
): SlopeWatchState {
  const dt = clamp(dtSeconds, 0, 0.05);
  const minX = layout.bounds.minX + 6;
  const maxX = layout.bounds.maxX - 6;
  const minZ = layout.bounds.minZ + 6;
  const maxZ = layout.bounds.maxZ - 6;

  const isEnvObject = !Array.isArray(environmentOrObstacles);
  const obstacles = isEnvObject
    ? (environmentOrObstacles as SlopeWatchEnvironment).obstacles
    : (environmentOrObstacles as readonly ObstacleCollider[]);

  const alreadyCaught = state.hazardStatus === 'caught';
  const instability = landslide
    ? evaluateLocalGroundInstability(state.x, state.z, landslide)
    : { proximityFactor: 0, onMovingGround: false, slideIntensity: 0 };
  const terrainFeedback = evaluateSlopeTerrainFeedback(
    state.x,
    state.z,
    state.insideHouse,
    heightfield,
    landslide,
    rainfall,
    events,
  );

  const fwdX = -Math.sin(state.yaw);
  const fwdZ = -Math.cos(state.yaw);
  const rightX = Math.cos(state.yaw);
  const rightZ = -Math.sin(state.yaw);

  const moveX = fwdX * input.forward + rightX * input.strafe;
  const moveZ = fwdZ * input.forward + rightZ * input.strafe;
  const moveMag = Math.hypot(moveX, moveZ);

  let nextX = state.x;
  let nextZ = state.z;

  if (!alreadyCaught && moveMag > 1e-4 && dt > 0) {
    const baseSpeed = input.sprint ? SLOPE_WATCH_SPRINT_SPEED : SLOPE_WATCH_WALK_SPEED;
    const speed = baseSpeed * terrainFeedback.speedMultiplier;
    const stepX = (moveX / moveMag) * speed * dt;
    const stepZ = (moveZ / moveMag) * speed * dt;

    const candX = clamp(state.x + stepX, minX, maxX);
    const candZ = clamp(state.z + stepZ, minZ, maxZ);

    if (canTraverseTerrain(heightfield, state.x, state.z, candX, candZ)) {
      nextX = candX;
      nextZ = candZ;
    } else {
      if (canTraverseTerrain(heightfield, state.x, state.z, candX, state.z)) {
        nextX = candX;
      }
      if (canTraverseTerrain(heightfield, state.x, state.z, state.x, candZ)) {
        nextZ = candZ;
      }
    }
  }

  // Terrain instability / moving debris slip (only when moving on unstable ground or caught in slide)
  const applySlip =
    instability.onMovingGround ||
    (terrainFeedback.terrainFootState === 'unstable' && moveMag > 1e-4);
  if (!alreadyCaught && applySlip && dt > 0) {
    const slipX = clamp(nextX + terrainFeedback.lateralSlipX * dt, minX, maxX);
    const slipZ = clamp(nextZ + terrainFeedback.lateralSlipZ * dt, minZ, maxZ);
    if (instability.onMovingGround || canTraverseTerrain(heightfield, nextX, nextZ, slipX, slipZ)) {
      nextX = slipX;
      nextZ = slipZ;
    }
  }

  if (!alreadyCaught && dt > 0) {
    const circleResolved = resolveCircleCollisions(nextX, nextZ, obstacles);
    nextX = circleResolved.x;
    nextZ = circleResolved.z;

    if (isEnvObject) {
      const env = environmentOrObstacles as SlopeWatchEnvironment;
      const houseResolved = resolveOrientedHouseCollisions(
        nextX,
        nextZ,
        env.enterableHouse,
        env.houseCollider,
      );
      nextX = houseResolved.x;
      nextZ = houseResolved.z;
    }

    const clampedX = clamp(nextX, minX, maxX);
    const clampedZ = clamp(nextZ, minZ, maxZ);
    if (canTraverseTerrain(heightfield, state.x, state.z, clampedX, clampedZ)) {
      nextX = clampedX;
      nextZ = clampedZ;
    }
  }

  let groundY = sampleTerrainHeight(heightfield, nextX, nextZ);
  let insideHouse = false;

  if (isEnvObject) {
    const env = environmentOrObstacles as SlopeWatchEnvironment;
    const houseSample = sampleEnterableHouseFloorY(
      nextX,
      nextZ,
      env.enterableHouse,
      env.houseCollider.floorY,
      heightfield,
    );
    if (houseSample) {
      groundY = Math.max(groundY, houseSample.floorY);
      insideHouse = houseSample.inside;
    }
  }

  // Hazard exposure, caught consequence, and designated safe shelter completion
  let hazardExposureSeconds = state.hazardExposureSeconds ?? 0;
  let hazardStatus: SlopeWatchState['hazardStatus'] = 'safe';
  let vibrationIntensity = 0;
  const targetShelter =
    layout.candidateAreas.find((a) => a.id === (landslide?.recommendedShelterId ?? 'area-a')) ??
    layout.candidateAreas[0];
  const distanceToRecommendedShelter = Math.hypot(
    nextX - targetShelter.center.x,
    nextZ - targetShelter.center.z,
  );

  const postFeedback = evaluateSlopeTerrainFeedback(
    nextX,
    nextZ,
    insideHouse,
    heightfield,
    landslide,
    rainfall,
    events,
  );
  if (landslide) {
    const postInstability = evaluateLocalGroundInstability(nextX, nextZ, landslide);
    vibrationIntensity = Math.max(
      postFeedback.vibrationIntensity,
      postInstability.proximityFactor *
        (landslide.phase === 'pre-failure-escalation' ? 0.35 : 0.9),
    );

    if (alreadyCaught) {
      hazardStatus = 'caught';
    } else if (
      postInstability.onMovingGround &&
      postInstability.slideIntensity > 0.25 &&
      landslide.debrisProgress > 0.12
    ) {
      hazardExposureSeconds = Math.min(3.0, hazardExposureSeconds + dt);
      hazardStatus = hazardExposureSeconds >= 2.2 ? 'caught' : 'sliding';
    } else {
      hazardExposureSeconds = Math.max(0, hazardExposureSeconds - dt * 1.4);
      if (distanceToRecommendedShelter <= 24 && landslide.phase !== 'monitoring') {
        hazardStatus = 'sheltered';
      } else if (
        landslide.phase !== 'monitoring' &&
        (postInstability.proximityFactor > 0.22 || postFeedback.terrainFootState === 'unstable')
      ) {
        hazardStatus = 'at-risk';
      } else {
        hazardStatus = 'safe';
      }
    }
  }

  const targetEyeY = groundY + SLOPE_WATCH_EYE_HEIGHT;
  const smoothY = dt > 0 ? lerp(state.y, targetEyeY, 1 - Math.exp(-16 * dt)) : targetEyeY;

  return {
    x: nextX,
    y: smoothY,
    z: nextZ,
    yaw: state.yaw,
    pitch: state.pitch,
    insideHouse,
    hazardExposureSeconds,
    hazardStatus,
    vibrationIntensity,
    distanceToRecommendedShelter,
    terrainFootState: postFeedback.terrainFootState,
    speedMultiplier: postFeedback.speedMultiplier,
    nearestHazardEventDistanceMeters: Number.isFinite(postFeedback.nearestEventDist)
      ? Math.round(postFeedback.nearestEventDist * 10) / 10
      : 999,
  };
}
