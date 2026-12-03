import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import { SETTLEMENT_HOUSES, MONITORING_STATION } from '../environment/settlementLayout';
import { createSeededRng } from '../environment/seededRng';
import {
  clamp,
  projectOntoPolyline,
  sampleCentripetalCatmullRom,
} from '../terrain/mathHelpers';
import {
  sampleTerrainGradient,
  sampleTerrainHeight,
  sampleTerrainSlopeDegrees,
} from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { evaluateLocalGroundInstability, sampleFailureSpine } from '../hazards/failureZoneUtils';
import type { DisasterBeatKind, SimulationEvent, SimulationState } from './simulationTypes';

export interface AdaptedCueAnchor {
  readonly location: WorldCoordinate;
  readonly secondaryLocation?: WorldCoordinate;
  readonly spatiallyAdapted: boolean;
  readonly roadRouteMeters?: number;
}

export interface SpatialDangerWarning {
  readonly active: boolean;
  readonly severity: 'warn' | 'danger';
  readonly headline: string;
  readonly detail: string;
  readonly distanceMeters: number;
  readonly beatKind?: DisasterBeatKind;
}

const MIN_CUE_SEPARATION_METERS = 5.5;
const FALLBACK_CUE_SEPARATION_METERS = 3.5;

function hashCueString32(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function isClearOfOccupied(
  x: number,
  z: number,
  occupiedAnchors: readonly WorldCoordinate[],
  minSeparation: number,
): boolean {
  for (const pt of occupiedAnchors) {
    if (Math.hypot(x - pt.x, z - pt.z) < minSeparation) {
      return false;
    }
  }
  return true;
}

function hasClearSightline(
  heightfield: TerrainHeightfield,
  ox: number,
  oz: number,
  tx: number,
  ty: number,
  tz: number,
): boolean {
  const oy = sampleTerrainHeight(heightfield, ox, oz) + 1.65;
  for (let i = 1; i < 12; i++) {
    const t = i / 12;
    const x = ox + (tx - ox) * t;
    const z = oz + (tz - oz) * t;
    const rayY = oy + (ty - oy) * t;
    if (sampleTerrainHeight(heightfield, x, z) > rayY + 0.45) {
      return false;
    }
  }
  return true;
}

function isClearOfStructures(x: number, z: number): boolean {
  for (const h of SETTLEMENT_HOUSES) {
    if (Math.hypot(x - h.x, z - h.z) < Math.max(h.width, h.depth) * 0.75 + 3.0) {
      return false;
    }
  }
  if (Math.hypot(x - MONITORING_STATION.hut.x, z - MONITORING_STATION.hut.z) < 6.5) {
    return false;
  }
  return true;
}

function isAwayFromEscapeCorridor(
  cx: number,
  cz: number,
  ox: number,
  oz: number,
  shelterCenter: WorldCoordinate,
): boolean {
  const ex = shelterCenter.x - ox;
  const ez = shelterCenter.z - oz;
  const eLen = Math.hypot(ex, ez);
  if (eLen < 1e-3) return true;
  const dirX = ex / eLen;
  const dirZ = ez / eLen;
  const dx = cx - ox;
  const dz = cz - oz;
  const along = dx * dirX + dz * dirZ;
  if (along <= 0 || along >= Math.min(eLen, 30)) return true;
  const perp = Math.abs(dx * -dirZ + dz * dirX);
  return perp >= 6.0;
}

function isInsideSafeCandidateClearing(
  x: number,
  z: number,
  layout: WorldLayoutConfig,
): boolean {
  for (const area of layout.candidateAreas) {
    if (
      x >= area.bounds.minX &&
      x <= area.bounds.maxX &&
      z >= area.bounds.minZ &&
      z <= area.bounds.maxZ
    ) {
      return true;
    }
  }
  return false;
}

function sampleRoadSplinePointAtArc(
  arcMeters: number,
  roadSpline: readonly WorldCoordinate[],
  cumulativeDistances: readonly number[],
): { x: number; y: number; z: number; yaw: number; rx: number; rz: number } {
  const total = cumulativeDistances[cumulativeDistances.length - 1] ?? 0;
  const target = clamp(arcMeters, 0, total);
  let idx = 0;
  for (let i = 0; i < cumulativeDistances.length - 1; i++) {
    if (cumulativeDistances[i + 1] >= target) {
      idx = i;
      break;
    }
  }
  const segStart = cumulativeDistances[idx] ?? 0;
  const segEnd = cumulativeDistances[Math.min(cumulativeDistances.length - 1, idx + 1)] ?? segStart;
  const t = segEnd > segStart ? (target - segStart) / (segEnd - segStart) : 0;
  const a = roadSpline[idx];
  const b = roadSpline[Math.min(roadSpline.length - 1, idx + 1)];
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  const z = a.z + (b.z - a.z) * t;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.max(1e-4, Math.hypot(dx, dz));
  const tx = dx / len;
  const tz = dz / len;
  return { x, y, z, yaw: Math.atan2(tx, tz), rx: -tz, rz: tx };
}

function buildRoadArcTable(roadSpline: readonly WorldCoordinate[]): number[] {
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < roadSpline.length; i++) {
    total += Math.hypot(roadSpline[i].x - roadSpline[i - 1].x, roadSpline[i].z - roadSpline[i - 1].z);
    cum.push(total);
  }
  return cum;
}

function findNearbyEligibleAnchor(
  evt: SimulationEvent,
  ox: number,
  oz: number,
  fwdX: number,
  fwdZ: number,
  seed: number,
  heightfield: TerrainHeightfield,
  roadSpline: readonly WorldCoordinate[],
  shelterCenter: WorldCoordinate,
  layout: WorldLayoutConfig,
  occupiedAnchors: readonly WorldCoordinate[],
  simulation: SimulationState,
): AdaptedCueAnchor {
  // Never fabricate artificial instability inside genuinely safe higher-ground shelter plateaus
  if (isInsideSafeCandidateClearing(ox, oz, layout)) {
    return {
      location: evt.location,
      secondaryLocation: evt.secondaryLocation,
      spatiallyAdapted: false,
    };
  }

  // Only keep original catalog coordinate if it is already nearby AND ahead in forward view
  const baseDx = evt.location.x - ox;
  const baseDz = evt.location.z - oz;
  const baseDist = Math.hypot(baseDx, baseDz);
  const baseDot = baseDist > 1e-4 ? (baseDx * fwdX + baseDz * fwdZ) / baseDist : 0;
  if (baseDist >= 7.0 && baseDist <= 24 && baseDot >= 0.35 && isClearOfOccupied(evt.location.x, evt.location.z, occupiedAnchors, FALLBACK_CUE_SEPARATION_METERS)) {
    return {
      location: evt.location,
      secondaryLocation: evt.secondaryLocation,
      spatiallyAdapted: false,
    };
  }

  const cueSalt = (seed >>> 0) ^ hashCueString32(`${evt.id}:${evt.cueId}:${evt.type}`);
  const rng = createSeededRng(cueSalt);

  // Main landslide beat tracks the visible foreground of the seed's actual failure corridor ahead in FOV
  if (evt.beatKind === 'main-landslide') {
    const zone = simulation.landslide.failureZone;
    for (const u of [0.88, 0.76, 0.62, 0.45]) {
      const sp = sampleFailureSpine(zone, u);
      const dx = sp.x - ox;
      const dz = sp.z - oz;
      const d = Math.hypot(dx, dz);
      const dot = d > 1e-4 ? (dx * fwdX + dz * fwdZ) / d : 0;
      const sy = sampleTerrainHeight(heightfield, sp.x, sp.z);
      if (d >= 12 && d <= 85 && dot >= 0.25 && hasClearSightline(heightfield, ox, oz, sp.x, sy + 0.8, sp.z)) {
        return {
          location: { x: sp.x, y: sy + 0.2, z: sp.z },
          spatiallyAdapted: true,
        };
      }
    }
  }

  // 1. Stream cues snap only to actual nearby stream channels
  if (evt.type === 'stream-turbidity' || evt.type === 'stream-flow-anomaly') {
    const streams = [
      layout.streams.mainSlopeGully,
      layout.streams.eastSlopeGully,
      layout.streams.westernTributary,
      layout.streams.downstreamRavineAndValley,
    ];
    let bestPt: WorldCoordinate | null = null;
    let bestD = Infinity;
    for (const path of streams) {
      const proj = projectOntoPolyline(ox, oz, path);
      if (proj.distance < bestD && proj.distance >= 7.0 && proj.distance <= 42.0) {
        bestD = proj.distance;
        bestPt = {
          x: proj.closestX,
          y: sampleTerrainHeight(heightfield, proj.closestX, proj.closestZ) + 0.18,
          z: proj.closestZ,
        };
      }
    }
    if (bestPt) {
      return { location: bestPt, spatiallyAdapted: true };
    }
    return { location: evt.location, secondaryLocation: evt.secondaryLocation, spatiallyAdapted: false };
  }

  // 2. Road cues snap ahead along W0-W10 carriageway outside escape corridor and separated cleanly
  if (evt.category === 'road-hazard' || evt.beatKind === 'road-blockage') {
    const baseOffsets = [10, 14, 19, 24, 29, 34];
    const startIdx = Math.floor(rng() * baseOffsets.length);
    for (const minDot of [0.35, -0.1]) {
      for (const minSep of [MIN_CUE_SEPARATION_METERS, FALLBACK_CUE_SEPARATION_METERS]) {
        for (let i = 0; i < baseOffsets.length; i++) {
          const off = baseOffsets[(startIdx + i) % baseOffsets.length];
          const cx = clamp(ox + fwdX * off, layout.bounds.minX + 12, layout.bounds.maxX - 12);
          const cz = clamp(oz + fwdZ * off, layout.bounds.minZ + 12, layout.bounds.maxZ - 12);
          const proj = projectOntoPolyline(cx, cz, roadSpline);
          const dx = proj.closestX - ox;
          const dz = proj.closestZ - oz;
          const dist = Math.hypot(dx, dz);
          const dot = dist > 1e-4 ? (dx * fwdX + dz * fwdZ) / dist : 0;
          if (
            proj.distance <= 4.5 &&
            dist >= 7.5 &&
            dot >= minDot &&
            isAwayFromEscapeCorridor(proj.closestX, proj.closestZ, ox, oz, shelterCenter) &&
            isClearOfOccupied(proj.closestX, proj.closestZ, occupiedAnchors, minSep)
          ) {
            const y = Math.max(proj.elevation, sampleTerrainHeight(heightfield, proj.closestX, proj.closestZ)) + 0.18;
            return {
              location: { x: proj.closestX, y, z: proj.closestZ },
              spatiallyAdapted: true,
            };
          }
        }
      }
    }
  }

  // 3. Forward-sector slope/crack/tree/rockfall/tremor search strictly ahead of player exploration heading
  const forwardAngle = Math.atan2(fwdZ, fwdX);
  const radii = [9.0, 12.5, 16.5, 22.0, 28.0];
  const minSlope = evt.category === 'hydrological' ? 8.5 : 12.0;
  const maxSlope = 56.0;
  const playerY = sampleTerrainHeight(heightfield, ox, oz);
  const seedFanBias = (rng() - 0.5) * 1.1; // Spreads different seeds & beat orders cleanly left/right ahead

  for (const minDot of [0.42, 0.05]) {
    for (const minSep of [MIN_CUE_SEPARATION_METERS, FALLBACK_CUE_SEPARATION_METERS]) {
      let bestScore = -Infinity;
      let bestCandidate: AdaptedCueAnchor | null = null;

      for (const r of radii) {
        for (let k = 0; k < 16; k++) {
          const theta = forwardAngle + seedFanBias + ((k / 16) - 0.5) * Math.PI * 1.4;
          const cx = clamp(ox + Math.cos(theta) * r, layout.bounds.minX + 12, layout.bounds.maxX - 12);
          const cz = clamp(oz + Math.sin(theta) * r, layout.bounds.minZ + 12, layout.bounds.maxZ - 12);

          const dx = cx - ox;
          const dz = cz - oz;
          const dist = Math.hypot(dx, dz);
          if (dist < 7.5) continue;
          const dot = (dx * fwdX + dz * fwdZ) / dist;
          if (dot < minDot) continue;

          if (!isClearOfStructures(cx, cz)) continue;
          if (!isAwayFromEscapeCorridor(cx, cz, ox, oz, shelterCenter)) continue;
          if (!isClearOfOccupied(cx, cz, occupiedAnchors, minSep)) continue;

          const roadProj = projectOntoPolyline(cx, cz, roadSpline);
          if (roadProj.distance < 4.5) continue; // Keep non-road slope cues off the paved asphalt

          const slopeDeg = sampleTerrainSlopeDegrees(heightfield, cx, cz);
          if (slopeDeg < minSlope || slopeDeg > maxSlope) continue;

          const cy = sampleTerrainHeight(heightfield, cx, cz);
          if (!hasClearSightline(heightfield, ox, oz, cx, cy + 0.4, cz)) continue;

          let chosenEnd: WorldCoordinate | undefined = evt.secondaryLocation;
          if (evt.type === 'surface-runoff-rill' || evt.type === 'small-rockfall') {
            const grad = sampleTerrainGradient(heightfield, cx, cz);
            const gradMag = Math.max(1e-4, Math.hypot(grad.dhdx, grad.dhdz));
            const desiredStep = evt.type === 'surface-runoff-rill' ? 10.5 : 4.5;
            let validEnd: WorldCoordinate | null = null;
            for (const step of [desiredStep, desiredStep * 0.72, desiredStep * 0.48]) {
              const endX = clamp(cx - (grad.dhdx / gradMag) * step, layout.bounds.minX + 12, layout.bounds.maxX - 12);
              const endZ = clamp(cz - (grad.dhdz / gradMag) * step, layout.bounds.minZ + 12, layout.bounds.maxZ - 12);
              const midX = (cx + endX) * 0.5;
              const midZ = (cz + endZ) * 0.5;
              const endRoadDist = projectOntoPolyline(endX, endZ, roadSpline).distance;
              const midRoadDist = projectOntoPolyline(midX, midZ, roadSpline).distance;
              const endDistToPlayer = Math.hypot(endX - ox, endZ - oz);
              if (endDistToPlayer >= 5.5 && endRoadDist >= 4.2 && midRoadDist >= 4.2) {
                validEnd = { x: endX, y: sampleTerrainHeight(heightfield, endX, endZ) + 0.15, z: endZ };
                break;
              }
            }
            if (evt.type === 'surface-runoff-rill' && !validEnd) continue;
            chosenEnd = validEnd ?? { x: cx, y: cy + 0.15, z: cz };
          }

          // Prefer 10-16 m forward visibility, uphill contrast, and seeded azimuth variety
          const preferredR = 10 + (evt.beatOrder ?? 1) * 1.8 + rng() * 3.0;
          const proximityScore = 1 - Math.abs(r - preferredR) / 24;
          const forwardScore = dot * 1.45;
          const elevationScore = clamp((cy - playerY + 1.5) / 6, 0, 1);
          const slopeScore = clamp((slopeDeg - minSlope) / 24, 0, 1);
          const score = proximityScore * 1.8 + forwardScore + elevationScore * 0.8 + slopeScore * 0.6;

          if (score > bestScore) {
            bestScore = score;
            bestCandidate = {
              location: { x: cx, y: cy + 0.15, z: cz },
              secondaryLocation: chosenEnd,
              spatiallyAdapted: true,
            };
          }
        }

        if (bestCandidate && r <= 16.5) {
          break;
        }
      }

      if (bestCandidate) {
        return bestCandidate;
      }
    }
  }

  return {
    location: evt.location,
    secondaryLocation: evt.secondaryLocation,
    spatiallyAdapted: false,
  };
}

/**
 * Evaluates Slope Watch observer position and forward heading to place each active beat
 * ahead along the walkable slope/exploration corridor with clear line of sight and separation.
 */
export function adaptSimulationEventsForObserver(
  simulation: SimulationState,
  observerX: number,
  observerZ: number,
  heightfield: TerrainHeightfield,
  lockedAnchors: Map<string, AdaptedCueAnchor>,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
  observerYaw = -0.88,
): SimulationState {
  const shelter =
    layout.candidateAreas.find((a) => a.id === simulation.landslide.recommendedShelterId) ??
    layout.candidateAreas[0];
  const roadSpline = sampleCentripetalCatmullRom(layout.road.waypoints, 48);
  const fwdX = -Math.sin(observerYaw);
  const fwdZ = -Math.cos(observerYaw);

  const occupiedLocalized: WorldCoordinate[] = [];
  const occupiedStream: WorldCoordinate[] = [];
  for (const evt of simulation.events) {
    if (evt.status === 'scheduled' || evt.status === 'cancelled') continue;
    const locked = lockedAnchors.get(evt.id);
    if (!locked) continue;
    if (evt.type === 'stream-turbidity' || evt.type === 'stream-flow-anomaly') {
      occupiedStream.push(locked.location);
    } else {
      occupiedLocalized.push(locked.location);
    }
  }

  let anyChanged = false;
  const adaptedEvents = simulation.events.map((evt) => {
    if (evt.status === 'scheduled' || evt.status === 'cancelled') {
      return evt;
    }

    const isStreamCue = evt.type === 'stream-turbidity' || evt.type === 'stream-flow-anomaly';
    let anchor = lockedAnchors.get(evt.id);
    if (!anchor) {
      anchor = findNearbyEligibleAnchor(
        evt,
        observerX,
        observerZ,
        fwdX,
        fwdZ,
        simulation.seed,
        heightfield,
        roadSpline,
        shelter.center,
        layout,
        isStreamCue ? occupiedStream : occupiedLocalized,
        simulation,
      );
      lockedAnchors.set(evt.id, anchor);
      if (isStreamCue) {
        occupiedStream.push(anchor.location);
      } else {
        occupiedLocalized.push(anchor.location);
      }
    }

    if (
      anchor.location.x === evt.location.x &&
      anchor.location.z === evt.location.z &&
      Boolean(anchor.spatiallyAdapted) === Boolean(evt.spatiallyAdapted)
    ) {
      return evt;
    }

    anyChanged = true;
    return {
      ...evt,
      location: anchor.location,
      secondaryLocation: anchor.secondaryLocation,
      spatiallyAdapted: anchor.spatiallyAdapted,
    };
  });

  if (!anyChanged) return simulation;
  return {
    ...simulation,
    events: adaptedEvents,
  };
}

/**
 * Places active Road Watch event beats strictly ahead of the vehicle along W0-W10 at
 * seed-dependent route distances (e.g. ~12-34 m ahead when triggered), and aligns the
 * road debris/blockage span so Assisted braking and Manual collision match the active road beat.
 */
export function adaptSimulationEventsForRoadWatch(
  simulation: SimulationState,
  vehicleRouteDistance: number,
  heightfield: TerrainHeightfield,
  lockedAnchors: Map<string, AdaptedCueAnchor>,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): SimulationState {
  const roadSpline = sampleCentripetalCatmullRom(layout.road.waypoints, 60);
  const cum = buildRoadArcTable(roadSpline);
  const totalLength = cum[cum.length - 1] ?? 690;

  const usedArcs: number[] = [];
  for (const evt of simulation.events) {
    if (evt.status === 'scheduled' || evt.status === 'cancelled') continue;
    const locked = lockedAnchors.get(evt.id);
    if (locked?.roadRouteMeters !== undefined) {
      usedArcs.push(locked.roadRouteMeters);
    }
  }

  let anyChanged = false;
  const adaptedEvents = simulation.events.map((evt) => {
    if (evt.status === 'scheduled' || evt.status === 'cancelled') {
      return evt;
    }

    let anchor = lockedAnchors.get(evt.id);
    if (!anchor) {
      const rng = createSeededRng((simulation.seed >>> 0) ^ hashCueString32(`road:${evt.id}:${evt.beatKind ?? evt.type}`));
      const isBlockingBeat = evt.beatKind === 'road-blockage' || evt.beatKind === 'main-landslide';
      const baseLead = isBlockingBeat ? 18 + rng() * 20 : 12 + rng() * 18;
      let targetArc = clamp(vehicleRouteDistance + baseLead, 16, totalLength - 40);

      // Keep distinct beats separated along the W0-W10 route
      for (let attempt = 0; attempt < 5; attempt++) {
        if (!usedArcs.some((a) => Math.abs(a - targetArc) < 9.5)) break;
        targetArc = clamp(targetArc + 10.5, 16, totalLength - 40);
      }
      usedArcs.push(targetArc);

      const sample = sampleRoadSplinePointAtArc(targetArc, roadSpline, cum);
      const isShoulderSlopeBeat =
        evt.beatKind === 'tree-fall' ||
        evt.beatKind === 'rockfall-debris' ||
        evt.beatKind === 'ground-shaking';
      const lateralOffset = isShoulderSlopeBeat ? -(2.6 + rng() * 1.4) : (rng() - 0.5) * 1.6;
      const wx = sample.x + sample.rx * lateralOffset;
      const wz = sample.z + sample.rz * lateralOffset;
      const wy = Math.max(sample.y, sampleTerrainHeight(heightfield, wx, wz)) + 0.16;

      let secondaryLocation = evt.secondaryLocation;
      if (evt.type === 'small-rockfall' || evt.type === 'surface-runoff-rill') {
        secondaryLocation = {
          x: sample.x + sample.rx * 0.6,
          y: Math.max(sample.y, sampleTerrainHeight(heightfield, sample.x, sample.z)) + 0.16,
          z: sample.z + sample.rz * 0.6,
        };
      }

      anchor = {
        location: { x: wx, y: wy, z: wz },
        secondaryLocation,
        spatiallyAdapted: true,
        roadRouteMeters: Math.round(targetArc * 10) / 10,
      };
      lockedAnchors.set(evt.id, anchor);
    }

    if (
      anchor.location.x === evt.location.x &&
      anchor.location.z === evt.location.z &&
      anchor.roadRouteMeters === evt.roadRouteMeters &&
      Boolean(anchor.spatiallyAdapted) === Boolean(evt.spatiallyAdapted)
    ) {
      return evt;
    }

    anyChanged = true;
    return {
      ...evt,
      location: anchor.location,
      secondaryLocation: anchor.secondaryLocation,
      spatiallyAdapted: anchor.spatiallyAdapted,
      roadRouteMeters: anchor.roadRouteMeters,
    };
  });

  // Sync Road Watch roadDamage center & blockage span to the dynamically placed blocking beat ahead
  const blockBeat =
    adaptedEvents.find((e) => e.beatKind === 'road-blockage' && e.roadRouteMeters !== undefined) ??
    adaptedEvents.find((e) => e.beatKind === 'main-landslide' && e.roadRouteMeters !== undefined);

  let nextLandslide = simulation.landslide;
  if (blockBeat && blockBeat.roadRouteMeters !== undefined) {
    const arc = blockBeat.roadRouteMeters;
    const pt = sampleRoadSplinePointAtArc(arc, roadSpline, cum);
    const startMeters = Math.max(0, arc - 6.5);
    const endMeters = Math.min(totalLength, arc + 14.0);
    const safeStopMeters = Math.max(0, startMeters - 6.0);
    const beatObstruction = clamp((blockBeat.progress - 0.15) / 0.65, 0, 1);

    nextLandslide = {
      ...simulation.landslide,
      roadDamage: {
        ...simulation.landslide.roadDamage,
        affectedCenterX: pt.x,
        affectedCenterZ: pt.z,
        crackIntensity: Math.max(simulation.landslide.roadDamage.crackIntensity, blockBeat.progress * 0.85),
        mudCoverage: Math.max(simulation.landslide.roadDamage.mudCoverage, beatObstruction * 0.85),
        debrisObstruction: Math.max(simulation.landslide.roadDamage.debrisObstruction, beatObstruction),
        fallenTreeObstruction: Math.max(
          simulation.landslide.roadDamage.fallenTreeObstruction,
          adaptedEvents.some((e) => e.beatKind === 'tree-fall') ? beatObstruction * 0.9 : 0,
        ),
        blocked: simulation.landslide.roadDamage.blocked || beatObstruction >= 0.25,
        blockedRouteStartMeters: startMeters,
        blockedRouteEndMeters: endMeters,
        safeStopRouteMeters: safeStopMeters,
      },
    };
    anyChanged = true;
  }

  if (!anyChanged) return simulation;
  return {
    ...simulation,
    events: adaptedEvents,
    landslide: nextLandslide,
  };
}

/**
 * Evaluates active spatial danger zones near the Slope Watch player or ahead of the
 * Road Watch vehicle so hazard-specific warnings appear as the player approaches danger.
 */
export function evaluateActiveSpatialDangerWarning(
  mode: 'overview' | 'slope-watch' | 'road-watch',
  x: number,
  z: number,
  routeDistance: number,
  simulation: SimulationState,
): SpatialDangerWarning | null {
  if (mode === 'overview') return null;

  const activeBeats = simulation.events.filter(
    (e) => e.status === 'active' || e.status === 'completed',
  );

  if (mode === 'road-watch') {
    const rd = simulation.landslide.roadDamage;
    if (rd.blocked && routeDistance <= rd.blockedRouteEndMeters && rd.blockedRouteStartMeters - routeDistance <= 60) {
      const dist = Math.max(0, Math.round(rd.blockedRouteStartMeters - routeDistance));
      return {
        active: true,
        severity: 'danger',
        headline: `DANGER: Road blocked ${dist} m ahead`,
        detail: 'Impassable landslide debris & fallen trees across carriageway — stop before blockage.',
        distanceMeters: dist,
        beatKind: 'road-blockage',
      };
    }

    let closestAhead: { evt: SimulationEvent; dist: number } | null = null;
    for (const evt of activeBeats) {
      const arc = evt.roadRouteMeters;
      if (arc === undefined) continue;
      const aheadDist = arc - routeDistance;
      if (aheadDist >= -4 && aheadDist <= 48) {
        if (!closestAhead || aheadDist < closestAhead.dist) {
          closestAhead = { evt, dist: Math.max(0, Math.round(aheadDist)) };
        }
      }
    }
    if (!closestAhead) return null;

    const kind = closestAhead.evt.beatKind;
    const d = closestAhead.dist;
    if (kind === 'tree-fall') {
      return {
        active: true,
        severity: 'danger',
        headline: `DANGER: Falling tree ahead (${d} m)`,
        detail: 'Root-heaved tree tilting toward carriageway — reduce speed and watch shoulder.',
        distanceMeters: d,
        beatKind: kind,
      };
    }
    if (kind === 'rockfall-debris') {
      return {
        active: true,
        severity: 'danger',
        headline: `DANGER: Rockfall & mud debris ahead (${d} m)`,
        detail: 'Loose boulders and muddy runoff spilling from roadcut bank.',
        distanceMeters: d,
        beatKind: kind,
      };
    }
    if (kind === 'road-blockage' || kind === 'main-landslide') {
      return {
        active: true,
        severity: 'danger',
        headline: `DANGER: Slope failure & road debris ${d} m ahead`,
        detail: 'Road cracking and sliding debris blocking lanes ahead — prepare to halt.',
        distanceMeters: d,
        beatKind: kind,
      };
    }
    return {
      active: true,
      severity: 'warn',
      headline: `WARNING: Unstable roadbed ahead (${d} m)`,
      detail: `${closestAhead.evt.title} — drive slowly.`,
      distanceMeters: d,
      beatKind: kind,
    };
  }

  // Slope Watch proximity check to active danger beats & failure corridor
  const localInst = evaluateLocalGroundInstability(x, z, simulation.landslide);
  if (localInst.onMovingGround || localInst.proximityFactor >= 0.38) {
    const dToe = Math.round(
      Math.hypot(x - simulation.landslide.failureZone.toeX, z - simulation.landslide.failureZone.toeZ),
    );
    return {
      active: true,
      severity: 'danger',
      headline: 'DANGER: Entering active landslide path',
      detail: 'Ground deforming under foot — move laterally toward validated high ground!',
      distanceMeters: dToe,
      beatKind: 'main-landslide',
    };
  }

  let closestSlope: { evt: SimulationEvent; dist: number } | null = null;
  for (const evt of activeBeats) {
    const d = Math.hypot(evt.location.x - x, evt.location.z - z);
    const radius = evt.dangerRadiusMeters ?? 16;
    if (d <= radius && (!closestSlope || d < closestSlope.dist)) {
      closestSlope = { evt, dist: Math.round(d) };
    }
  }
  if (!closestSlope) return null;

  const { evt, dist } = closestSlope;
  switch (evt.beatKind) {
    case 'tree-fall':
      return {
        active: true,
        severity: 'danger',
        headline: `DANGER: Unstable tree tilting ${dist} m ahead`,
        detail: 'Root heave active — stay outside tree-fall radius.',
        distanceMeters: dist,
        beatKind: 'tree-fall',
      };
    case 'ground-cracks':
      return {
        active: true,
        severity: 'danger',
        headline: `DANGER: Spreading ground cracks ${dist} m ahead`,
        detail: 'Unstable soil deformation ahead — do not step onto fractured slope bench.',
        distanceMeters: dist,
        beatKind: 'ground-cracks',
      };
    case 'rockfall-debris':
      return {
        active: true,
        severity: 'danger',
        headline: `DANGER: Falling rocks & mudflow ${dist} m ahead`,
        detail: 'Active rockfall & saturated runoff path ahead.',
        distanceMeters: dist,
        beatKind: 'rockfall-debris',
      };
    case 'main-landslide':
      return {
        active: true,
        severity: 'danger',
        headline: `DANGER: Main landslide zone ${dist} m ahead`,
        detail: 'Active scarp detachment and downhill debris flow — stay clear!',
        distanceMeters: dist,
        beatKind: 'main-landslide',
      };
    case 'road-blockage':
      return {
        active: true,
        severity: 'danger',
        headline: `DANGER: Road debris & cracked shoulder ${dist} m ahead`,
        detail: 'Carrier road collapsing ahead — avoid crossing damaged carriageway.',
        distanceMeters: dist,
        beatKind: 'road-blockage',
      };
    default:
      return {
        active: true,
        severity: 'warn',
        headline: `WARNING: Ground shaking & fracture ${dist} m nearby`,
        detail: 'Subsurface movement detected — monitor slope ahead and keep evacuation path open.',
        distanceMeters: dist,
        beatKind: 'ground-shaking',
      };
  }
}

/**
 * Computes the horizontal distance from (x, z) to the closest active/completed event.
 */
export function computeClosestActiveEventDistance(
  events: readonly SimulationEvent[],
  x: number,
  z: number,
): number | null {
  let best = Infinity;
  for (const evt of events) {
    if (evt.status !== 'active' && evt.status !== 'completed') continue;
    const d = Math.hypot(evt.location.x - x, evt.location.z - z);
    if (d < best) best = d;
  }
  return Number.isFinite(best) ? Math.round(best * 10) / 10 : null;
}
