import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import type { LandslideState } from '../simulation/simulationTypes';
import {
  clamp,
  lerp,
  projectOntoPolyline,
  sampleCentripetalCatmullRom,
} from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import type { RoadSurfaceCondition, RoadWatchInput, RoadWatchState } from './types';

export const ROAD_WATCH_MAX_FORWARD_SPEED = 20.0; // ~72 km/h
export const ROAD_WATCH_MAX_REVERSE_SPEED = -7.0;
export const ROAD_WATCH_ACCEL = 11.5;
export const ROAD_WATCH_BRAKE_DECEL = 22.0;
export const ROAD_WATCH_REVERSE_ACCEL = 7.5;
export const ROAD_WATCH_HANDBRAKE_DECEL = 32.0;
export const ROAD_WATCH_COAST_DRAG = 3.2;
export const ROAD_WATCH_STEER_RATE = 1.65;
export const ROAD_WATCH_CORRIDOR_HALF_WIDTH = 3.0; // Keeps ~1.85 m vehicle inside +-3.45 m asphalt

export interface RoadWatchContext {
  readonly roadSpline: readonly WorldCoordinate[];
  readonly cumulativeDistances: readonly number[];
  readonly totalLength: number;
}

export function createRoadWatchContext(
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): RoadWatchContext {
  // Match roadGeometry.ts density (60 samples/segment) across the complete W0-W10 route
  const roadSpline = sampleCentripetalCatmullRom(layout.road.waypoints, 60);
  const cumulativeDistances: number[] = [0];
  let total = 0;

  for (let i = 1; i < roadSpline.length; i++) {
    total += Math.hypot(
      roadSpline[i].x - roadSpline[i - 1].x,
      roadSpline[i].z - roadSpline[i - 1].z,
    );
    cumulativeDistances.push(total);
  }

  return {
    roadSpline,
    cumulativeDistances,
    totalLength: total,
  };
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function sampleVehiclePoseAngles(
  x: number,
  z: number,
  yaw: number,
  roadCenterElevation: number,
  heightfield: TerrainHeightfield,
): { y: number; pitch: number; roll: number } {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);

  const sampleRoadDeckY = (px: number, pz: number): number =>
    Math.max(roadCenterElevation, sampleTerrainHeight(heightfield, px, pz)) + 0.16;

  const centerY = sampleRoadDeckY(x, z);
  const frontY = sampleRoadDeckY(x + fx * 1.25, z + fz * 1.25);
  const rearY = sampleRoadDeckY(x - fx * 1.25, z - fz * 1.25);
  const leftY = sampleRoadDeckY(x + rx * 0.85, z + rz * 0.85);
  const rightY = sampleRoadDeckY(x - rx * 0.85, z - rz * 0.85);

  const pitch = Math.atan2(rearY - frontY, 2.5);
  const roll = Math.atan2(rightY - leftY, 1.7);
  return { y: centerY, pitch, roll };
}

/**
 * Computes the closest arc distance in meters along the W0-W10 spline for (x, z).
 */
export function findClosestRouteDistance(
  x: number,
  z: number,
  context: RoadWatchContext,
): number {
  const { roadSpline, cumulativeDistances } = context;
  let bestDistSq = Infinity;
  let bestArc = 0;

  for (let i = 0; i < roadSpline.length - 1; i++) {
    const a = roadSpline[i];
    const b = roadSpline[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    if (lenSq === 0) continue;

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
 * Samples position, elevation, and tangent yaw along the W0-W10 spline at arc distance s.
 */
export function sampleRoadSplineAtDistance(
  distanceMeters: number,
  context: RoadWatchContext,
): { x: number; y: number; z: number; yaw: number } {
  const { roadSpline, cumulativeDistances, totalLength } = context;
  const s = clamp(distanceMeters, 0, totalLength);

  // Binary search segment containing s
  let lo = 0;
  let hi = cumulativeDistances.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumulativeDistances[mid] <= s) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const d0 = cumulativeDistances[lo];
  const d1 = cumulativeDistances[lo + 1];
  const span = Math.max(1e-5, d1 - d0);
  const t = clamp((s - d0) / span, 0, 1);

  const a = roadSpline[lo];
  const b = roadSpline[lo + 1];
  const x = lerp(a.x, b.x, t);
  const y = lerp(a.y, b.y, t);
  const z = lerp(a.z, b.z, t);
  const yaw = Math.atan2(b.x - a.x, b.z - a.z);

  return { x, y, z, yaw };
}

/**
 * Spawns the Road Watch utility vehicle at SPAWN_POINTS.roadWatch aligned
 * down the W0 -> W1 ghat road tangent.
 */
export function createInitialRoadWatchState(
  heightfield: TerrainHeightfield,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
  context: RoadWatchContext = createRoadWatchContext(layout),
): RoadWatchState {
  const spawn = layout.spawns.roadWatch;
  const w0 = layout.road.waypoints[0];
  const w1 = layout.road.waypoints[1];
  const yaw = Math.atan2(w1.x - w0.x, w1.z - w0.z);

  const proj = projectOntoPolyline(spawn.x, spawn.z, context.roadSpline);
  const pose = sampleVehiclePoseAngles(spawn.x, spawn.z, yaw, proj.elevation, heightfield);
  const routeDistance = findClosestRouteDistance(spawn.x, spawn.z, context);

  return {
    x: spawn.x,
    y: pose.y,
    z: spawn.z,
    yaw,
    pitch: pose.pitch,
    roll: pose.roll,
    speed: 0,
    wheelSpinRadians: 0,
    steerAngle: 0,
    routeDistance,
    routeCompleted: false,
    roadCondition: 'clear',
    vibrationIntensity: 0,
    blockedAhead: false,
    assistedHaltedForHazard: false,
    tractionFactor: 1,
  };
}

function getNearestRoadTangentYaw(
  x: number,
  z: number,
  roadSpline: readonly WorldCoordinate[],
): number {
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < roadSpline.length; i++) {
    const dx = x - roadSpline[i].x;
    const dz = z - roadSpline[i].z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }
  const prev = roadSpline[Math.max(0, bestIdx - 1)];
  const next = roadSpline[Math.min(roadSpline.length - 1, bestIdx + 1)];
  return Math.atan2(next.x - prev.x, next.z - prev.z);
}

const VEHICLE_BUMPER_HALF_LENGTH = 1.95;

function hasImpassableRoadObstruction(landslide?: LandslideState): boolean {
  if (!landslide) return false;
  const rd = landslide.roadDamage;
  return (
    rd.blocked ||
    rd.debrisObstruction >= 0.08 ||
    rd.fallenTreeObstruction >= 0.1
  );
}

function evaluateRoadSurfaceAt(
  x: number,
  z: number,
  routeDistance: number,
  speed: number,
  landslide: LandslideState | undefined,
): {
  readonly roadCondition: RoadSurfaceCondition;
  readonly tractionFactor: number;
  readonly vibrationIntensity: number;
  readonly blockedAhead: boolean;
  readonly insideBlockedZone: boolean;
  readonly localMudFactor: number;
} {
  if (!landslide) {
    return {
      roadCondition: 'clear',
      tractionFactor: 1,
      vibrationIntensity: 0,
      blockedAhead: false,
      insideBlockedZone: false,
      localMudFactor: 0,
    };
  }

  const rd = landslide.roadDamage;
  const obstructionActive = hasImpassableRoadObstruction(landslide);
  const distToHazard = Math.hypot(x - rd.affectedCenterX, z - rd.affectedCenterZ);
  const mudFactor = distToHazard < 30 ? clamp((1 - distToHazard / 30) * rd.mudCoverage, 0, 1) : 0;
  const crackFactor = distToHazard < 32 ? clamp((1 - distToHazard / 32) * rd.crackIntensity, 0, 1) : 0;
  const insideBlockedZone =
    obstructionActive &&
    routeDistance + VEHICLE_BUMPER_HALF_LENGTH + 0.25 >= rd.blockedRouteStartMeters &&
    routeDistance - VEHICLE_BUMPER_HALF_LENGTH <= rd.blockedRouteEndMeters;
  const blockedAhead =
    obstructionActive &&
    routeDistance + VEHICLE_BUMPER_HALF_LENGTH + 0.25 < rd.blockedRouteStartMeters &&
    rd.blockedRouteStartMeters - routeDistance <= 75;

  const tractionFactor = clamp(1 - mudFactor * 0.56 - crackFactor * 0.14, 0.38, 1);
  const vibrationIntensity = clamp(
    (crackFactor * 0.75 + mudFactor * 0.35 + (rd.culvertOverflowOnRoad > 0.25 && distToHazard < 18 ? 0.3 : 0)) *
      clamp(Math.abs(speed) / 8, 0.2, 1),
    0,
    1,
  );

  let roadCondition: RoadSurfaceCondition = 'clear';
  if (insideBlockedZone || (rd.blocked && distToHazard < 18)) {
    roadCondition = 'blocked';
  } else if (mudFactor >= 0.28) {
    roadCondition = 'muddy-slick';
  } else if (crackFactor >= 0.22) {
    roadCondition = 'damaged';
  }

  return {
    roadCondition,
    tractionFactor,
    vibrationIntensity,
    blockedAhead,
    insideBlockedZone,
    localMudFactor: mudFactor,
  };
}

/**
 * Steps the utility vehicle in Manual Driving mode (W/S/A/D/Space) with
 * road corridor containment along W0-W10, muddy traction reduction, vibration on
 * damaged pavement, and debris barrier collision blocking.
 */
export function stepRoadWatchVehicle(
  state: RoadWatchState,
  input: RoadWatchInput,
  dtSeconds: number,
  heightfield: TerrainHeightfield,
  context: RoadWatchContext = createRoadWatchContext(),
  landslide?: LandslideState,
): RoadWatchState {
  const dt = clamp(dtSeconds, 0, 0.05);
  const preSurface = evaluateRoadSurfaceAt(
    state.x,
    state.z,
    state.routeDistance,
    state.speed,
    landslide,
  );
  const traction = preSurface.tractionFactor;
  let speed = state.speed;

  if (input.handbrake) {
    const decel = ROAD_WATCH_HANDBRAKE_DECEL * lerp(0.55, 1, traction);
    if (Math.abs(speed) <= decel * dt) {
      speed = 0;
    } else {
      speed -= Math.sign(speed) * decel * dt;
    }
  } else if (input.throttle && !input.brakeReverse) {
    speed += ROAD_WATCH_ACCEL * traction * dt;
  } else if (input.brakeReverse && !input.throttle) {
    if (speed > 0.3) {
      speed -= ROAD_WATCH_BRAKE_DECEL * lerp(0.52, 1, traction) * dt;
    } else {
      speed -= ROAD_WATCH_REVERSE_ACCEL * traction * dt;
    }
  } else {
    // Mud adds extra rolling drag while reducing tire grip
    const mudDrag = preSurface.localMudFactor * 2.8;
    const drag = ROAD_WATCH_COAST_DRAG + mudDrag;
    if (Math.abs(speed) <= drag * dt) {
      speed = 0;
    } else {
      speed -= Math.sign(speed) * drag * dt;
    }
  }

  const maxSpeedHere = ROAD_WATCH_MAX_FORWARD_SPEED * lerp(0.62, 1.0, traction);
  speed = clamp(speed, ROAD_WATCH_MAX_REVERSE_SPEED, maxSpeedHere);

  const rawSteer = (input.steerLeft ? 1 : 0) - (input.steerRight ? 1 : 0);
  const steerAngle = lerp(state.steerAngle, rawSteer * 0.42, 1 - Math.exp(-12 * dt));
  const speedRatio = clamp(Math.abs(speed) / 4.0, 0, 1);
  const reverseFactor = speed >= -0.05 ? 1 : -1;
  // Slightly reduced lateral steering authority & mild mud pull on slick sections
  const mudSlipYaw =
    preSurface.localMudFactor > 0.25 && Math.abs(speed) > 1.5
      ? Math.sin(state.routeDistance * 0.35) * preSurface.localMudFactor * 0.16 * dt
      : 0;
  let yaw = normalizeAngle(
    state.yaw +
      rawSteer * ROAD_WATCH_STEER_RATE * lerp(0.65, 1.0, traction) * speedRatio * reverseFactor * dt +
      mudSlipYaw,
  );

  let nextX = state.x + Math.sin(yaw) * speed * dt;
  let nextZ = state.z + Math.cos(yaw) * speed * dt;

  let proj = projectOntoPolyline(nextX, nextZ, context.roadSpline);
  if (proj.distance > ROAD_WATCH_CORRIDOR_HALF_WIDTH) {
    const dx = nextX - proj.closestX;
    const dz = nextZ - proj.closestZ;
    const dist = Math.max(1e-5, proj.distance);
    nextX = proj.closestX + (dx / dist) * ROAD_WATCH_CORRIDOR_HALF_WIDTH;
    nextZ = proj.closestZ + (dz / dist) * ROAD_WATCH_CORRIDOR_HALF_WIDTH;

    const tangentYaw = getNearestRoadTangentYaw(nextX, nextZ, context.roadSpline);
    const targetAlignYaw = speed >= 0 ? tangentYaw : normalizeAngle(tangentYaw + Math.PI);
    const diff = normalizeAngle(targetAlignYaw - yaw);
    yaw = normalizeAngle(yaw + diff * clamp(dt * 4.5, 0, 0.5));
    speed *= 0.94;
    proj = projectOntoPolyline(nextX, nextZ, context.roadSpline);
  }

  let routeDistance = findClosestRouteDistance(nextX, nextZ, context);

  // Prevent driving through impassable boulders, debris, or fallen trees on the blocked road span
  if (hasImpassableRoadObstruction(landslide)) {
    const rd = landslide!.roadDamage;
    const upstreamContactArc = Math.max(0, rd.blockedRouteStartMeters - VEHICLE_BUMPER_HALF_LENGTH);
    const downstreamContactArc = Math.min(
      context.totalLength,
      rd.blockedRouteEndMeters + VEHICLE_BUMPER_HALF_LENGTH,
    );
    const prevOverlaps =
      state.routeDistance + VEHICLE_BUMPER_HALF_LENGTH >= rd.blockedRouteStartMeters &&
      state.routeDistance - VEHICLE_BUMPER_HALF_LENGTH <= rd.blockedRouteEndMeters;
    const nextOverlaps =
      routeDistance + VEHICLE_BUMPER_HALF_LENGTH >= rd.blockedRouteStartMeters &&
      routeDistance - VEHICLE_BUMPER_HALF_LENGTH <= rd.blockedRouteEndMeters;

    if (nextOverlaps || (state.routeDistance <= upstreamContactArc && routeDistance >= upstreamContactArc)) {
      // Determine which side the vehicle approached from (never teleport forward through debris!)
      const approachingFromUpstream =
        state.routeDistance <= upstreamContactArc + 1.0 ||
        (!prevOverlaps && state.routeDistance < rd.blockedRouteEndMeters);
      const clampArc = approachingFromUpstream
        ? Math.min(state.routeDistance, upstreamContactArc)
        : Math.max(state.routeDistance, downstreamContactArc);
      const safePt = sampleRoadSplineAtDistance(clampArc, context);
      nextX = safePt.x;
      nextZ = safePt.z;
      routeDistance = clampArc;
      speed = 0;
      proj = projectOntoPolyline(nextX, nextZ, context.roadSpline);
    }
  }

  const startPt = context.roadSpline[0];
  const endPt = context.roadSpline[context.roadSpline.length - 1];
  if (Math.hypot(nextX - startPt.x, nextZ - startPt.z) < 2.0 && speed < 0) {
    speed = 0;
  }
  if (Math.hypot(nextX - endPt.x, nextZ - endPt.z) < 2.0 && speed > 0) {
    speed = 0;
  }

  const pose = sampleVehiclePoseAngles(nextX, nextZ, yaw, proj.elevation, heightfield);
  const postSurface = evaluateRoadSurfaceAt(nextX, nextZ, routeDistance, speed, landslide);

  return {
    x: nextX,
    y: pose.y,
    z: nextZ,
    yaw,
    pitch: lerp(state.pitch, pose.pitch, 1 - Math.exp(-12 * dt)),
    roll: lerp(state.roll, pose.roll, 1 - Math.exp(-12 * dt)),
    speed,
    wheelSpinRadians: state.wheelSpinRadians + (speed * dt) / 0.38,
    steerAngle,
    routeDistance,
    routeCompleted: routeDistance >= context.totalLength - 3.0,
    roadCondition: postSurface.roadCondition,
    vibrationIntensity: postSurface.vibrationIntensity,
    blockedAhead: postSurface.blockedAhead,
    assistedHaltedForHazard: false,
    tractionFactor: postSurface.tractionFactor,
  };
}

/**
 * Steps the utility vehicle in Assisted Driving mode continuously along the
 * complete W0-W10 spline, moderating speed on curves and automatically braking
 * safely before impassable road debris or fallen trees.
 */
export function stepRoadWatchAssisted(
  state: RoadWatchState,
  targetCruiseKmh: number,
  dtSeconds: number,
  heightfield: TerrainHeightfield,
  context: RoadWatchContext = createRoadWatchContext(),
  landslide?: LandslideState,
): RoadWatchState {
  const dt = clamp(dtSeconds, 0, 0.05);
  const remaining = Math.max(0, context.totalLength - state.routeDistance);

  if (remaining <= 0.35) {
    const endSample = sampleRoadSplineAtDistance(context.totalLength, context);
    const pose = sampleVehiclePoseAngles(
      endSample.x,
      endSample.z,
      endSample.yaw,
      endSample.y,
      heightfield,
    );
    return {
      ...state,
      x: endSample.x,
      y: pose.y,
      z: endSample.z,
      yaw: endSample.yaw,
      pitch: pose.pitch,
      roll: pose.roll,
      speed: 0,
      steerAngle: 0,
      routeDistance: context.totalLength,
      routeCompleted: true,
      roadCondition: 'clear',
      vibrationIntensity: 0,
      blockedAhead: false,
      assistedHaltedForHazard: false,
      tractionFactor: 1,
    };
  }

  // Check if impassable landslide blockage lies ahead on the upstream approach
  const rd = landslide?.roadDamage;
  const obstructionActive = hasImpassableRoadObstruction(landslide);
  const barrierFaceDistance = rd
    ? Math.max(0, rd.blockedRouteStartMeters - VEHICLE_BUMPER_HALF_LENGTH - 2.5)
    : context.totalLength;
  const obstacleDetectedAhead =
    obstructionActive &&
    Boolean(rd) &&
    state.routeDistance <= (rd?.blockedRouteEndMeters ?? 0) &&
    state.routeDistance <= (rd?.blockedRouteStartMeters ?? 0);

  // Use safeStopRouteMeters when ahead of it; if already slightly closer when debris falls, stop smoothly before the barrier face (never teleport backward)
  const stopLineDistance = rd
    ? state.routeDistance <= rd.safeStopRouteMeters + 0.5
      ? Math.min(rd.safeStopRouteMeters, barrierFaceDistance)
      : Math.min(barrierFaceDistance, Math.max(state.routeDistance, rd.safeStopRouteMeters))
    : context.totalLength;
  const distToStopLine = obstacleDetectedAhead
    ? Math.max(0, stopLineDistance - state.routeDistance)
    : Infinity;

  if (obstacleDetectedAhead && distToStopLine <= 0.35 && Math.abs(state.speed) <= 0.65) {
    const holdDistance = Math.min(state.routeDistance, barrierFaceDistance);
    const stopSample = sampleRoadSplineAtDistance(holdDistance, context);
    const pose = sampleVehiclePoseAngles(
      stopSample.x,
      stopSample.z,
      stopSample.yaw,
      stopSample.y,
      heightfield,
    );
    return {
      ...state,
      x: stopSample.x,
      y: pose.y,
      z: stopSample.z,
      yaw: stopSample.yaw,
      pitch: lerp(state.pitch, pose.pitch, 1 - Math.exp(-12 * dt)),
      roll: lerp(state.roll, pose.roll, 1 - Math.exp(-12 * dt)),
      speed: 0,
      steerAngle: 0,
      routeDistance: holdDistance,
      routeCompleted: false,
      roadCondition: rd?.blocked ? 'blocked' : 'muddy-slick',
      vibrationIntensity: 0,
      blockedAhead: true,
      assistedHaltedForHazard: true,
      tractionFactor: 0.85,
    };
  }

  // Look ahead along the spline to smooth curves & slow gently before W10 arrival or road hazard
  const curSample = sampleRoadSplineAtDistance(state.routeDistance, context);
  const lookAheadSample = sampleRoadSplineAtDistance(
    Math.min(context.totalLength, state.routeDistance + 12),
    context,
  );
  const headingDelta = Math.abs(normalizeAngle(lookAheadSample.yaw - curSample.yaw));
  const curveSpeedFactor = clamp(1 - headingDelta * 0.45, 0.58, 1);

  const surface = evaluateRoadSurfaceAt(
    state.x,
    state.z,
    state.routeDistance,
    state.speed,
    landslide,
  );
  const baseTargetMps =
    clamp(targetCruiseKmh / 3.6, 3, ROAD_WATCH_MAX_FORWARD_SPEED) *
    lerp(0.68, 1.0, surface.tractionFactor);
  // Moderate speed on wet monsoon ghat road as pre-failure deformation & active slide approach W3-W5 ahead
  const distToHazardZone = rd ? rd.blockedRouteStartMeters - state.routeDistance : Infinity;
  const activeSlideAhead =
    Boolean(landslide) &&
    landslide!.phase !== 'monitoring' &&
    landslide!.phase !== 'pre-failure-escalation';
  const wetMonsoonCautionMps =
    landslide &&
    distToHazardZone > 0 &&
    (landslide.preFailureIntensity >= 0.14 || (rd?.crackIntensity ?? 0) >= 0.12)
      ? activeSlideAhead && distToHazardZone <= 48
        ? lerp(1.35, 3.4, clamp(distToHazardZone / 48, 0, 1))
        : distToHazardZone <= 95
          ? lerp(2.85, 4.85, clamp(distToHazardZone / 95, 0, 1))
          : 4.85
      : baseTargetMps;
  const arrivalCap = remaining < 16 ? Math.max(2.5, remaining * 0.65) : baseTargetMps;
  const hazardStopCap =
    obstacleDetectedAhead && distToStopLine < 52
      ? distToStopLine <= 0.35
        ? 0
        : Math.sqrt(2 * 5.2 * distToStopLine)
      : baseTargetMps;
  const targetSpeed = Math.min(
    baseTargetMps * curveSpeedFactor,
    wetMonsoonCautionMps,
    arrivalCap,
    hazardStopCap,
  );

  const speed =
    state.speed < targetSpeed
      ? Math.min(targetSpeed, state.speed + 7.5 * surface.tractionFactor * dt)
      : Math.max(targetSpeed, state.speed - (obstacleDetectedAhead ? 16.0 : 12.0) * dt);

  const rawNextDistance = Math.min(context.totalLength, state.routeDistance + speed * dt);
  const nextDistance = obstacleDetectedAhead
    ? Math.min(rawNextDistance, barrierFaceDistance)
    : rawNextDistance;
  const nextSample = sampleRoadSplineAtDistance(nextDistance, context);
  const steerSample = sampleRoadSplineAtDistance(
    Math.min(context.totalLength, nextDistance + 6),
    context,
  );

  const desiredYaw = nextSample.yaw;
  const yawDiff = normalizeAngle(desiredYaw - state.yaw);
  const yaw = normalizeAngle(state.yaw + yawDiff * clamp(dt * 10, 0, 1));
  const rawTurn = clamp(normalizeAngle(steerSample.yaw - nextSample.yaw) * 1.4, -0.42, 0.42);
  const steerAngle = lerp(state.steerAngle, rawTurn, 1 - Math.exp(-10 * dt));

  const pose = sampleVehiclePoseAngles(
    nextSample.x,
    nextSample.z,
    yaw,
    nextSample.y,
    heightfield,
  );
  const postSurface = evaluateRoadSurfaceAt(
    nextSample.x,
    nextSample.z,
    nextDistance,
    speed,
    landslide,
  );

  return {
    x: nextSample.x,
    y: pose.y,
    z: nextSample.z,
    yaw,
    pitch: lerp(state.pitch, pose.pitch, 1 - Math.exp(-12 * dt)),
    roll: lerp(state.roll, pose.roll, 1 - Math.exp(-12 * dt)),
    speed,
    wheelSpinRadians: state.wheelSpinRadians + (speed * dt) / 0.38,
    steerAngle,
    routeDistance: nextDistance,
    routeCompleted: nextDistance >= context.totalLength - 0.35,
    roadCondition: postSurface.roadCondition,
    vibrationIntensity: postSurface.vibrationIntensity,
    blockedAhead: obstacleDetectedAhead || postSurface.blockedAhead,
    assistedHaltedForHazard: false,
    tractionFactor: postSurface.tractionFactor,
  };
}
