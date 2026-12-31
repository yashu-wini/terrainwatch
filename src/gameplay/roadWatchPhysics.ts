import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import { buildRoadExtensionStations } from '../environment/roadGeometry';
import { KACHHA_TRACKS, VILLAGE_LANE_POINTS } from '../environment/settlementLayout';
import { projectPointOntoFailureZone } from '../hazards/failureZoneUtils';
import {
  computeBlockedArcEnvelope,
  evaluateActiveRoadObstacles,
  evaluateBridgeBlockage,
  findArcAlongSpline,
  type RoadObstacle2D,
} from '../hazards/roadObstacles';
import type { LandslideState, SimulationEvent } from '../simulation/simulationTypes';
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

const VEHICLE_BUMPER_HALF_LENGTH = 1.95;
const VEHICLE_HULL_RADIUS = 0.9;
const VEHICLE_HULL_OFFSETS = [-1.05, 0, 1.05] as const;

export interface KachhaDrivableRoute {
  readonly id: string;
  readonly name: string;
  readonly points: readonly WorldCoordinate[];
  readonly cumulativeDistances: readonly number[];
  readonly totalLength: number;
  readonly corridorHalfWidth: number;
}

export interface RoadWatchContext {
  readonly roadSpline: readonly WorldCoordinate[];
  readonly cumulativeDistances: readonly number[];
  readonly totalLength: number;
  readonly kachhaRoutes: readonly KachhaDrivableRoute[];
}

function buildKachhaDrivableRoutes(heightfield?: TerrainHeightfield): KachhaDrivableRoute[] {
  const specs: {
    id: string;
    name: string;
    rawPts: readonly { readonly x: number; readonly z: number }[];
    halfWidth: number;
  }[] = [
    {
      id: 'village-lane',
      name: 'W9 Lower Settlement Village Lane',
      rawPts: VILLAGE_LANE_POINTS,
      halfWidth: 2.6,
    },
    ...KACHHA_TRACKS.map((t) => ({
      id: t.id,
      name: t.name,
      rawPts: t.points,
      halfWidth: Math.max(2.2, t.halfWidthMeters + 0.85),
    })),
  ];

  return specs.map((spec) => {
    const basePts = spec.rawPts.map((p) => ({
      x: p.x,
      y: heightfield ? sampleTerrainHeight(heightfield, p.x, p.z) : 0,
      z: p.z,
    }));
    const points = sampleCentripetalCatmullRom(basePts, 20);
    const cumulativeDistances: number[] = [0];
    let totalLength = 0;
    for (let i = 1; i < points.length; i++) {
      totalLength += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
      cumulativeDistances.push(totalLength);
    }
    return {
      id: spec.id,
      name: spec.name,
      points,
      cumulativeDistances,
      totalLength,
      corridorHalfWidth: spec.halfWidth,
    };
  });
}

export function createRoadWatchContext(
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
  includeExtension = false,
  heightfield?: TerrainHeightfield,
): RoadWatchContext {
  // Match roadGeometry.ts density (60 samples/segment) across the complete W0-W10 route
  const baseSpline = sampleCentripetalCatmullRom(layout.road.waypoints, 60);
  let roadSpline: readonly WorldCoordinate[] = baseSpline;

  if (includeExtension && layout.roadExtension && layout.roadExtension.waypoints.length >= 2) {
    if (heightfield) {
      const extStations = buildRoadExtensionStations(heightfield, layout);
      // Skip stations[0] (W10) so W0-W10 vertices and cumulative distances remain identical
      roadSpline = [
        ...baseSpline,
        ...extStations.slice(1).map((s) => ({ x: s.x, y: s.y, z: s.z })),
      ];
    } else {
      const w8 = layout.road.waypoints[layout.road.waypoints.length - 3];
      const w9 = layout.road.waypoints[layout.road.waypoints.length - 2];
      const fullExt = sampleCentripetalCatmullRom([w8, w9, ...layout.roadExtension.waypoints], 60);
      roadSpline = [...baseSpline, ...fullExt.slice(121)];
    }
  }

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
    kachhaRoutes: buildKachhaDrivableRoutes(heightfield),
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

interface VehicleObstacleContact {
  readonly pen: number;
  readonly awayX: number;
  readonly awayZ: number;
  readonly obs: RoadObstacle2D;
}

function closestPointOnSegment2D(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): { x: number; z: number } {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-6) return { x: x1, z: z1 };
  const t = clamp(((px - x1) * dx + (pz - z1) * dz) / lenSq, 0, 1);
  return { x: x1 + dx * t, z: z1 + dz * t };
}

function testVehicleHullObstacles(
  x: number,
  z: number,
  yaw: number,
  obstacles: readonly RoadObstacle2D[],
): VehicleObstacleContact[] {
  if (obstacles.length === 0) return [];
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const contacts: VehicleObstacleContact[] = [];

  for (const offset of VEHICLE_HULL_OFFSETS) {
    const vx = x + fx * offset;
    const vz = z + fz * offset;

    for (const obs of obstacles) {
      const closest =
        obs.shape === 'circle'
          ? { x: obs.x, z: obs.z }
          : closestPointOnSegment2D(vx, vz, obs.x1, obs.z1, obs.x2, obs.z2);
      const dx = vx - closest.x;
      const dz = vz - closest.z;
      const dist = Math.hypot(dx, dz);
      const minSep = VEHICLE_HULL_RADIUS + obs.radius;
      if (dist < minSep) {
        const inv = dist > 1e-5 ? 1 / dist : 0;
        const awayX = dist > 1e-5 ? dx * inv : -fx;
        const awayZ = dist > 1e-5 ? dz * inv : -fz;
        contacts.push({
          pen: minSep - dist,
          awayX,
          awayZ,
          obs,
        });
      }
    }
  }

  return contacts;
}

interface ResolvedRoadBlockage {
  readonly obstacles: readonly RoadObstacle2D[];
  readonly laneBlockingObstacles: readonly RoadObstacle2D[];
  readonly blockSpan: { readonly startMeters: number; readonly endMeters: number } | null;
  readonly bridgeBlockSpan: { readonly startMeters: number; readonly endMeters: number } | null;
}

function resolveRoadBlockage(
  landslide: LandslideState | undefined,
  events: readonly SimulationEvent[] | undefined,
  heightfield: TerrainHeightfield,
  context: RoadWatchContext,
  seed: number,
): ResolvedRoadBlockage {
  const debrisObstacles = evaluateActiveRoadObstacles(
    landslide,
    events,
    heightfield,
    context.roadSpline,
    seed,
  );
  const bridge = evaluateBridgeBlockage(
    landslide,
    context.roadSpline,
    context.cumulativeDistances,
    context.totalLength,
  );
  const obstacles =
    bridge.obstacles.length > 0 ? [...debrisObstacles, ...bridge.obstacles] : debrisObstacles;
  const laneBlockingObstacles = obstacles.filter((o) => o.blocksFullLane);
  const envelope = computeBlockedArcEnvelope(
    debrisObstacles,
    context.roadSpline,
    context.cumulativeDistances,
    context.totalLength,
  );

  const rd = landslide?.roadDamage;
  let blockSpan: { startMeters: number; endMeters: number } | null = null;
  if (envelope && rd) {
    blockSpan = {
      startMeters: Math.min(envelope.startMeters, rd.blockedRouteStartMeters),
      endMeters: Math.max(envelope.endMeters, rd.blockedRouteEndMeters),
    };
  } else if (envelope) {
    blockSpan = envelope;
  } else if (rd?.blocked) {
    blockSpan = {
      startMeters: rd.blockedRouteStartMeters,
      endMeters: rd.blockedRouteEndMeters,
    };
  }

  return {
    obstacles,
    laneBlockingObstacles,
    blockSpan,
    bridgeBlockSpan: bridge.blockSpan,
  };
}

function arcOverlapsSpan(
  routeDistance: number,
  span: { readonly startMeters: number; readonly endMeters: number } | null,
  padMeters = 0,
): boolean {
  if (!span) return false;
  return (
    routeDistance + VEHICLE_BUMPER_HALF_LENGTH + padMeters >= span.startMeters &&
    routeDistance - VEHICLE_BUMPER_HALF_LENGTH - padMeters <= span.endMeters
  );
}

function findBestKachhaCorridor(
  x: number,
  z: number,
  context: RoadWatchContext,
): {
  readonly route: KachhaDrivableRoute;
  readonly proj: ReturnType<typeof projectOntoPolyline>;
  readonly ratio: number;
} | null {
  let best: {
    route: KachhaDrivableRoute;
    proj: ReturnType<typeof projectOntoPolyline>;
    ratio: number;
  } | null = null;

  for (const route of context.kachhaRoutes) {
    const proj = projectOntoPolyline(x, z, route.points);
    const ratio = proj.distance / route.corridorHalfWidth;
    if (!best || ratio < best.ratio) {
      best = { route, proj, ratio };
    }
  }
  return best;
}

function sampleVehicleGroundPose(
  x: number,
  z: number,
  yaw: number,
  roadCenterElevation: number,
  onKachhaTrack: boolean,
  heightfield: TerrainHeightfield,
): { y: number; pitch: number; roll: number } {
  if (!onKachhaTrack) {
    return sampleVehiclePoseAngles(x, z, yaw, roadCenterElevation, heightfield);
  }
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const sampleKachhaY = (px: number, pz: number) => sampleTerrainHeight(heightfield, px, pz) + 0.095;
  const centerY = sampleKachhaY(x, z);
  const frontY = sampleKachhaY(x + fx * 1.25, z + fz * 1.25);
  const rearY = sampleKachhaY(x - fx * 1.25, z - fz * 1.25);
  const leftY = sampleKachhaY(x + rx * 0.85, z + rz * 0.85);
  const rightY = sampleKachhaY(x - rx * 0.85, z - rz * 0.85);
  return {
    y: centerY,
    pitch: Math.atan2(rearY - frontY, 2.5),
    roll: Math.atan2(rightY - leftY, 1.7),
  };
}

function evaluateRoadSurfaceAt(
  x: number,
  z: number,
  yaw: number,
  routeDistance: number,
  speed: number,
  landslide: LandslideState | undefined,
  resolved: ResolvedRoadBlockage,
  onKachhaTrack = false,
): {
  readonly roadCondition: RoadSurfaceCondition;
  readonly tractionFactor: number;
  readonly vibrationIntensity: number;
  readonly blockedAhead: boolean;
  readonly insideBlockedZone: boolean;
  readonly localMudFactor: number;
} {
  const activeSpan = getPrimaryUpstreamSpan(routeDistance, resolved, onKachhaTrack, landslide);
  if (!landslide) {
    return {
      roadCondition: 'clear',
      tractionFactor: onKachhaTrack ? 0.86 : 1,
      vibrationIntensity: onKachhaTrack ? clamp(Math.abs(speed) / 14, 0, 0.24) : 0,
      blockedAhead: false,
      insideBlockedZone: false,
      localMudFactor: 0,
    };
  }

  const rd = landslide.roadDamage;
  const distToHazard = Math.hypot(x - rd.affectedCenterX, z - rd.affectedCenterZ);
  const mudFactor =
    !onKachhaTrack && distToHazard < 30
      ? clamp((1 - distToHazard / 30) * rd.mudCoverage, 0, 1)
      : 0;
  const crackFactor =
    !onKachhaTrack && distToHazard < 32
      ? clamp((1 - distToHazard / 32) * rd.crackIntensity, 0, 1)
      : 0;

  const hullContacts = testVehicleHullObstacles(x, z, yaw, resolved.obstacles);
  const touchingBlockage =
    hullContacts.length > 0 || (!onKachhaTrack && arcOverlapsSpan(routeDistance, activeSpan, 0.25));

  const blockedAhead =
    !onKachhaTrack &&
    activeSpan !== null &&
    !touchingBlockage &&
    routeDistance + VEHICLE_BUMPER_HALF_LENGTH + 0.25 < activeSpan.startMeters &&
    activeSpan.startMeters - routeDistance <= 135;

  const baseSurfaceTraction = onKachhaTrack ? 0.86 : 1.0;
  const tractionFactor = clamp(
    baseSurfaceTraction - mudFactor * 0.52 - crackFactor * 0.14,
    0.38,
    1,
  );
  const kachhaJitter = onKachhaTrack ? clamp(Math.abs(speed) / 12, 0.08, 0.25) : 0;
  const vibrationIntensity = clamp(
    Math.max(
      kachhaJitter,
      (crackFactor * 0.75 +
        mudFactor * 0.35 +
        (rd.culvertOverflowOnRoad > 0.25 && distToHazard < 18 ? 0.3 : 0)) *
        clamp(Math.abs(speed) / 8, 0.2, 1),
    ),
    0,
    1,
  );

  let roadCondition: RoadSurfaceCondition = 'clear';
  if (touchingBlockage || (!onKachhaTrack && resolved.blockSpan !== null && rd.blocked && distToHazard < 18)) {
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
    insideBlockedZone: touchingBlockage,
    localMudFactor: mudFactor,
  };
}

function getPrimaryUpstreamSpan(
  routeDistance: number,
  resolved: ResolvedRoadBlockage,
  onKachhaTrack: boolean,
  landslide?: LandslideState,
): { readonly startMeters: number; readonly endMeters: number } | null {
  if (onKachhaTrack) return null;
  const candidates: { readonly startMeters: number; readonly endMeters: number }[] = [];
  if (resolved.blockSpan && routeDistance <= resolved.blockSpan.endMeters + VEHICLE_BUMPER_HALF_LENGTH) {
    candidates.push(resolved.blockSpan);
  }
  const bf = landslide?.bridgeFailure;
  if (
    resolved.bridgeBlockSpan &&
    bf &&
    bf.status !== 'intact' &&
    routeDistance <= resolved.bridgeBlockSpan.endMeters + VEHICLE_BUMPER_HALF_LENGTH
  ) {
    candidates.push(resolved.bridgeBlockSpan);
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.startMeters - b.startMeters);
  return candidates[0];
}

/**
 * Steps the utility vehicle in Manual Driving mode (W/S/A/D/Space) with
 * road corridor containment along W0-W10, muddy traction reduction, vibration on
 * damaged pavement, and 2D + spline obstacle collision without teleporting.
 */
export function stepRoadWatchVehicle(
  state: RoadWatchState,
  input: RoadWatchInput,
  dtSeconds: number,
  heightfield: TerrainHeightfield,
  context: RoadWatchContext = createRoadWatchContext(),
  landslide?: LandslideState,
  events?: readonly SimulationEvent[],
  seed = 1042,
): RoadWatchState {
  const dt = clamp(dtSeconds, 0, 0.05);
  const resolved = resolveRoadBlockage(landslide, events, heightfield, context, seed);

  const preSurface = evaluateRoadSurfaceAt(
    state.x,
    state.z,
    state.yaw,
    state.routeDistance,
    state.speed,
    landslide,
    resolved,
  );
  const traction = preSurface.tractionFactor;
  let speed = state.speed;
  const rawSteer = (input.steerLeft ? 1 : 0) - (input.steerRight ? 1 : 0);

  let nitro = state.nitro ?? 100;
  const wantsThrottle = input.throttle || Boolean(input.turbo && !input.brakeReverse);
  const isTurbo = Boolean(input.turbo && wantsThrottle && !input.handbrake && nitro > 2);
  if (isTurbo && dt > 0) {
    nitro = Math.max(0, nitro - 28 * dt);
  } else if (dt > 0) {
    nitro = Math.min(100, nitro + 14 * dt);
  }

  const isDrifting = Boolean(input.handbrake && rawSteer !== 0 && speed > 5.0);

  if (isDrifting) {
    // Handbrake drift: kick the rear out with gentler speed bleed so player can whip around corners
    const driftDecel = 9.5 * lerp(0.7, 1, traction);
    speed = Math.max(3.5, speed - driftDecel * dt);
  } else if (input.handbrake) {
    const decel = ROAD_WATCH_HANDBRAKE_DECEL * lerp(0.55, 1, traction);
    if (Math.abs(speed) <= decel * dt) {
      speed = 0;
    } else {
      speed -= Math.sign(speed) * decel * dt;
    }
  } else if (wantsThrottle && !input.brakeReverse) {
    const accelMult = isTurbo ? 1.65 : 1.0;
    speed += ROAD_WATCH_ACCEL * accelMult * traction * dt;
  } else if (input.brakeReverse && !input.throttle) {
    if (speed > 0.3) {
      speed -= ROAD_WATCH_BRAKE_DECEL * lerp(0.52, 1, traction) * dt;
    } else {
      speed -= ROAD_WATCH_REVERSE_ACCEL * traction * dt;
    }
  } else {
    const mudDrag = preSurface.localMudFactor * 2.8;
    const drag = ROAD_WATCH_COAST_DRAG + mudDrag;
    if (Math.abs(speed) <= drag * dt) {
      speed = 0;
    } else {
      speed -= Math.sign(speed) * drag * dt;
    }
  }

  const maxSpeedHere =
    (isTurbo ? 27.5 : ROAD_WATCH_MAX_FORWARD_SPEED) * lerp(0.62, 1.0, traction);
  speed = clamp(speed, ROAD_WATCH_MAX_REVERSE_SPEED, maxSpeedHere);

  const steerAngle = lerp(state.steerAngle, rawSteer * 0.42, 1 - Math.exp(-12 * dt));
  const speedRatio = clamp(Math.abs(speed) / 4.0, 0, 1);
  const reverseFactor = speed >= -0.05 ? 1 : -1;
  const driftTurnMult = isDrifting ? 1.72 : 1.0;
  const driftAngle = lerp(
    state.driftAngle ?? 0,
    isDrifting ? rawSteer * 0.28 : 0,
    1 - Math.exp(-9 * dt),
  );
  const mudSlipYaw =
    preSurface.localMudFactor > 0.25 && Math.abs(speed) > 1.5
      ? Math.sin(state.routeDistance * 0.35) * preSurface.localMudFactor * 0.16 * dt
      : 0;
  let yaw = normalizeAngle(
    state.yaw +
      rawSteer *
        ROAD_WATCH_STEER_RATE *
        driftTurnMult *
        lerp(0.65, 1.0, traction) *
        speedRatio *
        reverseFactor *
        dt +
      mudSlipYaw,
  );

  let nextX = state.x + Math.sin(yaw) * speed * dt;
  let nextZ = state.z + Math.cos(yaw) * speed * dt;

  let proj = projectOntoPolyline(nextX, nextZ, context.roadSpline);
  let kachhaMatch = findBestKachhaCorridor(nextX, nextZ, context);
  const onRoadCorridor = proj.distance <= ROAD_WATCH_CORRIDOR_HALF_WIDTH;
  const onKachhaCorridor =
    kachhaMatch !== null && kachhaMatch.proj.distance <= kachhaMatch.route.corridorHalfWidth;

  if (!onRoadCorridor && !onKachhaCorridor) {
    const roadRatio = proj.distance / ROAD_WATCH_CORRIDOR_HALF_WIDTH;
    const useKachhaBoundary = kachhaMatch !== null && kachhaMatch.ratio < roadRatio;

    if (useKachhaBoundary && kachhaMatch) {
      const dx = nextX - kachhaMatch.proj.closestX;
      const dz = nextZ - kachhaMatch.proj.closestZ;
      const dist = Math.max(1e-5, kachhaMatch.proj.distance);
      nextX = kachhaMatch.proj.closestX + (dx / dist) * kachhaMatch.route.corridorHalfWidth;
      nextZ = kachhaMatch.proj.closestZ + (dz / dist) * kachhaMatch.route.corridorHalfWidth;

      const tangentYaw = getNearestRoadTangentYaw(nextX, nextZ, kachhaMatch.route.points);
      const fwdAlign = normalizeAngle(tangentYaw - yaw);
      const revAlign = normalizeAngle(tangentYaw + Math.PI - yaw);
      const bestDiff = Math.abs(fwdAlign) <= Math.abs(revAlign) ? fwdAlign : revAlign;
      yaw = normalizeAngle(yaw + bestDiff * clamp(dt * 2.6, 0, 0.25));
      speed *= Math.exp(-1.6 * dt);
      proj = projectOntoPolyline(nextX, nextZ, context.roadSpline);
      kachhaMatch = findBestKachhaCorridor(nextX, nextZ, context);
    } else {
      const dx = nextX - proj.closestX;
      const dz = nextZ - proj.closestZ;
      const dist = Math.max(1e-5, proj.distance);
      nextX = proj.closestX + (dx / dist) * ROAD_WATCH_CORRIDOR_HALF_WIDTH;
      nextZ = proj.closestZ + (dz / dist) * ROAD_WATCH_CORRIDOR_HALF_WIDTH;

      const tangentYaw = getNearestRoadTangentYaw(nextX, nextZ, context.roadSpline);
      const targetAlignYaw = speed >= 0 ? tangentYaw : normalizeAngle(tangentYaw + Math.PI);
      const diff = normalizeAngle(targetAlignYaw - yaw);
      yaw = normalizeAngle(yaw + diff * clamp(dt * 2.6, 0, 0.25));
      speed *= Math.exp(-1.6 * dt);
      proj = projectOntoPolyline(nextX, nextZ, context.roadSpline);
      kachhaMatch = findBestKachhaCorridor(nextX, nextZ, context);
    }
  }

  let onKachhaTrack =
    kachhaMatch !== null &&
    kachhaMatch.proj.distance <= kachhaMatch.route.corridorHalfWidth + 0.05 &&
    proj.distance > ROAD_WATCH_CORRIDOR_HALF_WIDTH + 0.35;

  let routeDistance = findClosestRouteDistance(nextX, nextZ, context);

  // Check both upstream debris span and bridge collapse span independently (when on road)
  const hardBridgeSpan =
    landslide?.bridgeFailure?.status === 'collapsed' && !onKachhaTrack
      ? resolved.bridgeBlockSpan
      : null;
  const activeSpan =
    !onKachhaTrack && hardBridgeSpan && arcOverlapsSpan(routeDistance, hardBridgeSpan, 18)
      ? hardBridgeSpan
      : onKachhaTrack
        ? null
        : resolved.blockSpan;

  // 2D + spline obstacle collision checking from either travel direction without teleporting
  const prevContacts = testVehicleHullObstacles(state.x, state.z, state.yaw, resolved.obstacles);
  const nextContacts = testVehicleHullObstacles(nextX, nextZ, yaw, resolved.obstacles);
  const prevInSpan = arcOverlapsSpan(state.routeDistance, activeSpan, 0);
  const nextInSpan = arcOverlapsSpan(routeDistance, activeSpan, 0);

  const spanMid = activeSpan ? (activeSpan.startMeters + activeSpan.endMeters) * 0.5 : 0;
  const crossedSpanTunnel =
    activeSpan !== null &&
    ((state.routeDistance < spanMid && routeDistance >= spanMid) ||
      (state.routeDistance > spanMid && routeDistance <= spanMid));

  if (prevContacts.length > 0 || prevInSpan) {
    const mdx = nextX - state.x;
    const mdz = nextZ - state.z;
    const pushesDeeperInto2D = prevContacts.some((c) => mdx * c.awayX + mdz * c.awayZ < -1e-4);
    const pushesDeeperIntoSpan =
      prevInSpan &&
      activeSpan !== null &&
      (crossedSpanTunnel || Math.abs(routeDistance - spanMid) < Math.abs(state.routeDistance - spanMid));

    if (pushesDeeperInto2D || pushesDeeperIntoSpan) {
      nextX = state.x;
      nextZ = state.z;
      yaw = state.yaw;
      routeDistance = state.routeDistance;
      speed = 0;
      proj = projectOntoPolyline(nextX, nextZ, context.roadSpline);
      kachhaMatch = findBestKachhaCorridor(nextX, nextZ, context);
      onKachhaTrack =
        kachhaMatch !== null &&
        kachhaMatch.proj.distance <= kachhaMatch.route.corridorHalfWidth + 0.05 &&
        proj.distance > ROAD_WATCH_CORRIDOR_HALF_WIDTH + 0.35;
    }
  } else if (nextContacts.length > 0 || nextInSpan || crossedSpanTunnel) {
    const onlyShoulderHit =
      nextContacts.length > 0 &&
      nextContacts.every((c) => !c.obs.blocksFullLane) &&
      !nextInSpan &&
      !crossedSpanTunnel;

    let resolvedCleanly = false;
    if (onlyShoulderHit) {
      let strongest = nextContacts[0];
      for (const c of nextContacts) {
        if (c.pen > strongest.pen) strongest = c;
      }
      const pushX = nextX + strongest.awayX * (strongest.pen + 0.02);
      const pushZ = nextZ + strongest.awayZ * (strongest.pen + 0.02);
      const pushProj = projectOntoPolyline(pushX, pushZ, context.roadSpline);
      const pushContacts = testVehicleHullObstacles(pushX, pushZ, yaw, resolved.obstacles);
      const moveNorm = Math.max(1e-4, Math.hypot(nextX - state.x, nextZ - state.z));
      const headOnDot =
        ((nextX - state.x) / moveNorm) * strongest.awayX +
        ((nextZ - state.z) / moveNorm) * strongest.awayZ;

      if (
        pushContacts.length === 0 &&
        pushProj.distance <= ROAD_WATCH_CORRIDOR_HALF_WIDTH &&
        headOnDot > -0.78
      ) {
        nextX = pushX;
        nextZ = pushZ;
        routeDistance = findClosestRouteDistance(nextX, nextZ, context);
        proj = pushProj;
        speed *= 0.45;
        resolvedCleanly = true;
      }
    }

    if (!resolvedCleanly) {
      let lo = 0;
      let hi = 1;
      for (let iter = 0; iter < 8; iter++) {
        const mid = (lo + hi) * 0.5;
        const tx = lerp(state.x, nextX, mid);
        const tz = lerp(state.z, nextZ, mid);
        const tArc = findClosestRouteDistance(tx, tz, context);
        const tContacts = testVehicleHullObstacles(tx, tz, yaw, resolved.obstacles);
        const tInSpan = arcOverlapsSpan(tArc, activeSpan, 0);
        const tCrossed =
          activeSpan !== null &&
          ((state.routeDistance < spanMid && tArc >= spanMid) ||
            (state.routeDistance > spanMid && tArc <= spanMid));
        if (tContacts.length === 0 && !tInSpan && !tCrossed) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      nextX = lerp(state.x, nextX, lo);
      nextZ = lerp(state.z, nextZ, lo);
      routeDistance = findClosestRouteDistance(nextX, nextZ, context);
      speed = 0;
      proj = projectOntoPolyline(nextX, nextZ, context.roadSpline);
      kachhaMatch = findBestKachhaCorridor(nextX, nextZ, context);
      onKachhaTrack =
        kachhaMatch !== null &&
        kachhaMatch.proj.distance <= kachhaMatch.route.corridorHalfWidth + 0.05 &&
        proj.distance > ROAD_WATCH_CORRIDOR_HALF_WIDTH + 0.35;
    }
  }

  const startPt = context.roadSpline[0];
  const endPt = context.roadSpline[context.roadSpline.length - 1];
  if (!onKachhaTrack && Math.hypot(nextX - startPt.x, nextZ - startPt.z) < 2.0 && speed < 0) {
    speed = 0;
  }
  if (!onKachhaTrack && Math.hypot(nextX - endPt.x, nextZ - endPt.z) < 2.0 && speed > 0) {
    speed = 0;
  }

  const pose = sampleVehicleGroundPose(nextX, nextZ, yaw, proj.elevation, onKachhaTrack, heightfield);
  const postSurface = evaluateRoadSurfaceAt(
    nextX,
    nextZ,
    yaw,
    routeDistance,
    speed,
    landslide,
    resolved,
    onKachhaTrack,
  );

  const smoothFactor = dt > 0 ? 1 - Math.exp(-18 * dt) : 1;
  const rotSmooth = dt > 0 ? 1 - Math.exp(-12 * dt) : 1;

  return {
    x: nextX,
    y: lerp(state.y, pose.y, smoothFactor),
    z: nextZ,
    yaw,
    pitch: lerp(state.pitch, pose.pitch, rotSmooth),
    roll: lerp(state.roll, pose.roll, rotSmooth),
    speed,
    wheelSpinRadians: state.wheelSpinRadians + (speed * dt) / 0.38,
    steerAngle,
    routeDistance,
    routeCompleted: !onKachhaTrack && routeDistance >= context.totalLength - 3.0,
    roadCondition: postSurface.roadCondition,
    vibrationIntensity: postSurface.vibrationIntensity,
    blockedAhead: postSurface.blockedAhead,
    assistedHaltedForHazard: false,
    tractionFactor: postSurface.tractionFactor,
    onKachhaTrack,
    activeKachhaTrackId: onKachhaTrack ? kachhaMatch?.route.id ?? null : null,
    activeKachhaTrackName: onKachhaTrack ? kachhaMatch?.route.name ?? null : null,
    insideHazardZone: postSurface.insideBlockedZone,
    nitro,
    isTurbo,
    isDrifting,
    driftAngle,
  };
}

/**
 * Steps the utility vehicle in Assisted Driving mode continuously along the
 * complete W0-W10 spline, moderating speed on curves and automatically braking
 * safely before impassable road debris or fallen trees (never halting solely for
 * shoulder-only mounds or teleporting across debris).
 */
export function stepRoadWatchAssisted(
  state: RoadWatchState,
  targetCruiseKmh: number,
  dtSeconds: number,
  heightfield: TerrainHeightfield,
  context: RoadWatchContext = createRoadWatchContext(),
  landslide?: LandslideState,
  events?: readonly SimulationEvent[],
  seed = 1042,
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

  const resolved = resolveRoadBlockage(landslide, events, heightfield, context, seed);
  const rd = landslide?.roadDamage;
  const blockSpan = getPrimaryUpstreamSpan(state.routeDistance, resolved, false, landslide);
  const usingBridgeBlock =
    blockSpan !== null &&
    resolved.bridgeBlockSpan !== null &&
    blockSpan.startMeters === resolved.bridgeBlockSpan.startMeters;

  const hullTouchingLaneObstacle =
    testVehicleHullObstacles(state.x, state.z, state.yaw, resolved.laneBlockingObstacles).length > 0;
  const alreadyTouchingSpan = arcOverlapsSpan(state.routeDistance, blockSpan, 0.25);

  const obstacleDetectedUpstream =
    blockSpan !== null &&
    state.routeDistance <= blockSpan.endMeters + VEHICLE_BUMPER_HALF_LENGTH;

  const barrierFaceDistance = blockSpan
    ? Math.max(0, blockSpan.startMeters - VEHICLE_BUMPER_HALF_LENGTH - 2.2)
    : context.totalLength;

  // Immediate safe halt in place if debris activates while already touching or switched from Manual near blockage
  if (
    hullTouchingLaneObstacle ||
    alreadyTouchingSpan ||
    (obstacleDetectedUpstream && state.routeDistance >= barrierFaceDistance - 0.15)
  ) {
    const curSample = sampleRoadSplineAtDistance(state.routeDistance, context);
    const pose = sampleVehiclePoseAngles(
      state.x,
      state.z,
      state.yaw,
      curSample.y,
      heightfield,
    );
    return {
      ...state,
      y: pose.y,
      pitch: lerp(state.pitch, pose.pitch, 1 - Math.exp(-12 * dt)),
      roll: lerp(state.roll, pose.roll, 1 - Math.exp(-12 * dt)),
      speed: 0,
      steerAngle: 0,
      routeCompleted: false,
      roadCondition:
        rd?.blocked ||
        landslide?.bridgeFailure?.status === 'collapsed' ||
        alreadyTouchingSpan ||
        hullTouchingLaneObstacle
          ? 'blocked'
          : 'muddy-slick',
      vibrationIntensity: 0,
      blockedAhead: true,
      assistedHaltedForHazard: true,
      tractionFactor: 0.85,
    };
  }

  const stopLineDistance =
    !usingBridgeBlock && rd
      ? state.routeDistance <= rd.safeStopRouteMeters + 0.5
        ? Math.min(rd.safeStopRouteMeters, barrierFaceDistance)
        : barrierFaceDistance
      : barrierFaceDistance;
  const distToStopLine = obstacleDetectedUpstream
    ? Math.max(0, stopLineDistance - state.routeDistance)
    : Infinity;

  if (obstacleDetectedUpstream && distToStopLine <= 0.35 && Math.abs(state.speed) <= 0.65) {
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
    state.yaw,
    state.routeDistance,
    state.speed,
    landslide,
    resolved,
  );
  const baseTargetMps =
    clamp(targetCruiseKmh / 3.6, 3, ROAD_WATCH_MAX_FORWARD_SPEED) *
    lerp(0.68, 1.0, surface.tractionFactor);
  const distToHazardZone = usingBridgeBlock && blockSpan
    ? blockSpan.startMeters - state.routeDistance
    : rd
      ? rd.blockedRouteStartMeters - state.routeDistance
      : Infinity;
  const activeSlideAhead =
    Boolean(landslide) &&
    (usingBridgeBlock ||
      (landslide!.phase !== 'monitoring' && landslide!.phase !== 'pre-failure-escalation'));
  const wetMonsoonCautionMps =
    landslide &&
    distToHazardZone > 0 &&
    ((usingBridgeBlock && landslide.bridgeFailure?.status !== 'intact') ||
      (rd?.crackIntensity ?? 0) >= 0.08 ||
      (rd?.mudCoverage ?? 0) >= 0.1 ||
      (rd?.debrisObstruction ?? 0) >= 0.05 ||
      (rd?.fallenTreeObstruction ?? 0) >= 0.05)
      ? activeSlideAhead && distToHazardZone <= 48
        ? lerp(1.35, 3.4, clamp(distToHazardZone / 48, 0, 1))
        : distToHazardZone <= 95
          ? lerp(2.85, 4.85, clamp(distToHazardZone / 95, 0, 1))
          : 4.85
      : baseTargetMps;
  const arrivalCap = remaining < 16 ? Math.max(2.5, remaining * 0.65) : baseTargetMps;
  const hazardStopCap =
    obstacleDetectedUpstream && distToStopLine < 68
      ? distToStopLine <= 0.35
        ? 0
        : Math.sqrt(2 * 5.8 * distToStopLine)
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
      : Math.max(targetSpeed, state.speed - (obstacleDetectedUpstream ? 18.0 : 12.0) * dt);

  const rawNextDistance = Math.min(context.totalLength, state.routeDistance + speed * dt);
  const nextDistance = obstacleDetectedUpstream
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
    yaw,
    nextDistance,
    speed,
    landslide,
    resolved,
  );

  return {
    ...state,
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
    blockedAhead: obstacleDetectedUpstream || postSurface.blockedAhead,
    assistedHaltedForHazard: false,
    tractionFactor: postSurface.tractionFactor,
    onKachhaTrack: false,
    activeKachhaTrackId: null,
    activeKachhaTrackName: null,
    kachhaEscapeActive: false,
  };
}

/**
 * Guides the vehicle smoothly onto a nearby kachha escape road (e.g., Pre-Landslide Escape
 * before W3-W5 or W9 Village Lane -> Settlement Area B Track before the collapsed bridge)
 * so the user can escape either manually or with a single Escape key / button press.
 */
export function stepRoadWatchKachhaEscape(
  state: RoadWatchState,
  dtSeconds: number,
  heightfield: TerrainHeightfield,
  context: RoadWatchContext,
): RoadWatchState {
  const dt = clamp(dtSeconds, 0, 0.05);

  const nearSettlementOrBridge =
    state.routeDistance >= 460 ||
    Math.hypot(state.x - 15, state.z - 135) < 80 ||
    state.x > 10;

  let escapeWaypoints: readonly WorldCoordinate[] = [];
  let routeId = 'kachha-pre-landslide-escape';
  let routeName = 'Pre-Landslide Kachha Escape';

  if (nearSettlementOrBridge) {
    const lane = context.kachhaRoutes.find((r) => r.id === 'village-lane');
    const areaB = context.kachhaRoutes.find((r) => r.id === 'kachha-settlement-area-b');
    if (lane && areaB) {
      escapeWaypoints = [...lane.points, ...areaB.points.slice(1)];
      routeId = areaB.id;
      routeName = 'Settlement Kachha Escape -> Area B';
    }
  } else {
    const pre = context.kachhaRoutes.find((r) => r.id === 'kachha-pre-landslide-escape');
    const west = context.kachhaRoutes.find((r) => r.id === 'kachha-west-ridge-spur');
    if (pre && west) {
      const joinIdx = west.points.findIndex((p) => p.z >= 70);
      escapeWaypoints = [
        ...pre.points,
        ...(joinIdx >= 0 ? west.points.slice(joinIdx) : []),
      ];
      routeId = pre.id;
      routeName = pre.name;
    }
  }

  if (escapeWaypoints.length < 2) {
    return stepRoadWatchAssisted(state, 20, dt, heightfield, context);
  }

  const entry = escapeWaypoints[0];
  const entryArc = findClosestRouteDistance(entry.x, entry.z, context);
  const projKachha = projectOntoPolyline(state.x, state.z, escapeWaypoints);

  if (!state.onKachhaTrack && projKachha.distance > 4.5 && state.routeDistance < entryArc + 12) {
    const dirToEntry = Math.sign(entryArc - state.routeDistance);
    const stepArc = clamp(state.routeDistance + dirToEntry * 6.5 * dt, 0, context.totalLength);
    const targetSample = sampleRoadSplineAtDistance(stepArc, context);
    const desiredYaw = dirToEntry >= 0 ? targetSample.yaw : normalizeAngle(targetSample.yaw + Math.PI);
    const yawDiff = normalizeAngle(desiredYaw - state.yaw);
    const yaw = normalizeAngle(state.yaw + yawDiff * clamp(dt * 8, 0, 1));
    const speed = 6.2;
    const nx = state.x + Math.sin(yaw) * speed * dt;
    const nz = state.z + Math.cos(yaw) * speed * dt;
    const pose = sampleVehicleGroundPose(nx, nz, yaw, targetSample.y, false, heightfield);
    return {
      ...state,
      x: nx,
      y: pose.y,
      z: nz,
      yaw,
      pitch: lerp(state.pitch, pose.pitch, 1 - Math.exp(-12 * dt)),
      roll: lerp(state.roll, pose.roll, 1 - Math.exp(-12 * dt)),
      speed,
      wheelSpinRadians: state.wheelSpinRadians + (speed * dt) / 0.38,
      steerAngle: clamp(yawDiff, -0.4, 0.4),
      routeDistance: stepArc,
      routeCompleted: false,
      roadCondition: 'clear',
      vibrationIntensity: 0.08,
      blockedAhead: false,
      assistedHaltedForHazard: false,
      tractionFactor: 0.9,
      onKachhaTrack: false,
      activeKachhaTrackId: routeId,
      activeKachhaTrackName: routeName,
      kachhaEscapeActive: true,
    };
  }

  const kCum: number[] = [0];
  for (let i = 1; i < escapeWaypoints.length; i++) {
    kCum.push(
      kCum[i - 1] +
        Math.hypot(
          escapeWaypoints[i].x - escapeWaypoints[i - 1].x,
          escapeWaypoints[i].z - escapeWaypoints[i - 1].z,
        ),
    );
  }
  const kTotal = kCum[kCum.length - 1];
  const curKArc = findArcAlongSpline(state.x, state.z, escapeWaypoints, kCum);
  const lookArc = Math.min(kTotal, curKArc + 4.2);
  let targetPt = escapeWaypoints[escapeWaypoints.length - 1];
  for (let i = 0; i < escapeWaypoints.length - 1; i++) {
    if (lookArc <= kCum[i + 1]) {
      const segLen = Math.max(1e-4, kCum[i + 1] - kCum[i]);
      const t = (lookArc - kCum[i]) / segLen;
      targetPt = {
        x: lerp(escapeWaypoints[i].x, escapeWaypoints[i + 1].x, t),
        y: lerp(escapeWaypoints[i].y, escapeWaypoints[i + 1].y, t),
        z: lerp(escapeWaypoints[i].z, escapeWaypoints[i + 1].z, t),
      };
      break;
    }
  }

  const endPt = escapeWaypoints[escapeWaypoints.length - 1];
  const distToEnd = Math.hypot(endPt.x - state.x, endPt.z - state.z);
  if (distToEnd < 3.0) {
    const pose = sampleVehicleGroundPose(state.x, state.z, state.yaw, state.y, true, heightfield);
    return {
      ...state,
      y: pose.y,
      speed: 0,
      steerAngle: 0,
      roadCondition: 'clear',
      vibrationIntensity: 0,
      blockedAhead: false,
      assistedHaltedForHazard: false,
      tractionFactor: 0.86,
      onKachhaTrack: true,
      activeKachhaTrackId: routeId,
      activeKachhaTrackName: routeName,
      kachhaEscapeActive: false,
    };
  }

  const desiredYaw = Math.atan2(targetPt.x - state.x, targetPt.z - state.z);
  const yawDiff = normalizeAngle(desiredYaw - state.yaw);
  const yaw = normalizeAngle(state.yaw + yawDiff * clamp(dt * 9.5, 0, 1));
  const targetMps = distToEnd < 12 ? lerp(2.2, 5.4, distToEnd / 12) : 5.4;
  const nx = state.x + Math.sin(yaw) * targetMps * dt;
  const nz = state.z + Math.cos(yaw) * targetMps * dt;
  const pose = sampleVehicleGroundPose(nx, nz, yaw, state.y, true, heightfield);

  return {
    ...state,
    x: nx,
    y: pose.y,
    z: nz,
    yaw,
    pitch: lerp(state.pitch, pose.pitch, 1 - Math.exp(-12 * dt)),
    roll: lerp(state.roll, pose.roll, 1 - Math.exp(-12 * dt)),
    speed: targetMps,
    wheelSpinRadians: state.wheelSpinRadians + (targetMps * dt) / 0.38,
    steerAngle: clamp(yawDiff, -0.42, 0.42),
    routeDistance: findClosestRouteDistance(nx, nz, context),
    routeCompleted: false,
    roadCondition: 'clear',
    vibrationIntensity: 0.16,
    blockedAhead: false,
    assistedHaltedForHazard: false,
    tractionFactor: 0.86,
    onKachhaTrack: true,
    activeKachhaTrackId: routeId,
    activeKachhaTrackName: routeName,
    kachhaEscapeActive: true,
    insideHazardZone: false,
  };
}

export const ROAD_WATCH_STRUCK_EXPOSURE_LIMIT_SEC = 2.2;
export const ROAD_WATCH_ESCAPE_TIME_LIMIT_SEC = 40.0;

export interface RoadWatchOutcomeState {
  readonly struckExposureSec: number;
  readonly blockedWaitSec: number;
  readonly tookAltRoute: boolean;
  readonly failed: boolean;
  readonly failureReason: 'struck' | 'timeout' | null;
  readonly succeeded: boolean;
  readonly succeededRouteName: string | null;
  readonly timeRemainingSec: number | null;
}

export function createInitialRoadWatchOutcome(): RoadWatchOutcomeState {
  return {
    struckExposureSec: 0,
    blockedWaitSec: 0,
    tookAltRoute: false,
    failed: false,
    failureReason: null,
    succeeded: false,
    succeededRouteName: null,
    timeRemainingSec: null,
  };
}

/**
 * Evaluates whether the Road Watch vehicle got struck/trapped in an active landslide
 * or collapsed bridge ("you didn't make it"), or successfully escaped via an alternate
 * Kachha route / unobstructed extension ("you made it, congratulations").
 */
export function evaluateRoadWatchOutcome(
  prev: RoadWatchOutcomeState,
  vehicle: RoadWatchState,
  landslide: LandslideState | undefined,
  dtSeconds: number,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): RoadWatchOutcomeState {
  if (prev.failed || prev.succeeded) {
    return prev;
  }

  const dt = clamp(dtSeconds, 0, 0.05);
  const tookAltRoute = prev.tookAltRoute || Boolean(vehicle.onKachhaTrack);

  // Check alternate route safe completion / refuge arrival
  const nearAreaA = Math.hypot(vehicle.x - layout.candidateAreas[0].center.x, vehicle.z - layout.candidateAreas[0].center.z) <= 24;
  const nearAreaB = Math.hypot(vehicle.x - layout.candidateAreas[1].center.x, vehicle.z - layout.candidateAreas[1].center.z) <= 24;
  const nearPreSlideRefuge = Math.hypot(vehicle.x - -78, vehicle.z - 70) <= 14;
  const nearWestRidgeRefuge = Math.hypot(vehicle.x - -66, vehicle.z - 233) <= 22;

  if (
    tookAltRoute &&
    (nearAreaA ||
      nearAreaB ||
      nearPreSlideRefuge ||
      nearWestRidgeRefuge ||
      (vehicle.onKachhaTrack && !vehicle.kachhaEscapeActive && Math.abs(vehicle.speed) <= 0.25))
  ) {
    return {
      ...prev,
      tookAltRoute: true,
      succeeded: true,
      succeededRouteName: vehicle.activeKachhaTrackName ?? 'Alternate Kachha Escape Route',
      timeRemainingSec: null,
    };
  }

  if (vehicle.routeCompleted) {
    return {
      ...prev,
      tookAltRoute,
      succeeded: true,
      succeededRouteName: 'Main Highway & Southwest Extension',
      timeRemainingSec: null,
    };
  }

  // Check active landslide runout / falling debris trap on vehicle
  let insideActiveRunout = false;
  if (landslide && !vehicle.onKachhaTrack && landslide.debrisProgress > 0.16 && landslide.roadDamage.blocked) {
    insideActiveRunout = projectPointOntoFailureZone(vehicle.x, vehicle.z, landslide.failureZone).insideRunoutCorridor;
  }
  const activelyStruck =
    !vehicle.onKachhaTrack &&
    (Boolean(vehicle.insideHazardZone) || insideActiveRunout) &&
    vehicle.speed >= -0.35;

  let struckExposureSec = prev.struckExposureSec;
  if (activelyStruck) {
    struckExposureSec = Math.min(3.0, struckExposureSec + dt);
    if (struckExposureSec >= ROAD_WATCH_STRUCK_EXPOSURE_LIMIT_SEC) {
      return {
        ...prev,
        tookAltRoute,
        struckExposureSec,
        failed: true,
        failureReason: 'struck',
        timeRemainingSec: 0,
      };
    }
  } else {
    struckExposureSec = Math.max(0, struckExposureSec - dt * 1.5);
  }

  // Escape countdown when halted/blocked on highway without diverting onto Kachha route
  const hazardBlockingHighway =
    !vehicle.onKachhaTrack &&
    !vehicle.kachhaEscapeActive &&
    (Boolean(vehicle.assistedHaltedForHazard) ||
      Boolean(landslide?.roadDamage.blocked && vehicle.blockedAhead) ||
      landslide?.bridgeFailure?.status === 'collapsed');

  let blockedWaitSec = prev.blockedWaitSec;
  let timeRemainingSec: number | null = null;
  if (hazardBlockingHighway) {
    blockedWaitSec += dt;
    timeRemainingSec = Math.max(0, Math.ceil(ROAD_WATCH_ESCAPE_TIME_LIMIT_SEC - blockedWaitSec));
    if (blockedWaitSec >= ROAD_WATCH_ESCAPE_TIME_LIMIT_SEC) {
      return {
        ...prev,
        tookAltRoute,
        struckExposureSec,
        blockedWaitSec,
        failed: true,
        failureReason: 'timeout',
        timeRemainingSec: 0,
      };
    }
  } else {
    blockedWaitSec = Math.max(0, blockedWaitSec - dt * 0.5);
  }

  return {
    ...prev,
    tookAltRoute,
    struckExposureSec,
    blockedWaitSec,
    timeRemainingSec,
  };
}
