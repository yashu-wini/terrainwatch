import type { FailureZoneConfig, LandslideState } from '../simulation/simulationTypes';
import { clamp, lerp, smoothstep } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';

export interface SpineSample {
  readonly x: number;
  readonly z: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly perpX: number;
  readonly perpZ: number;
}

/**
 * Evaluates a point along the 4-control-point quadratic/cubic failure path
 * from crown -> mid -> toe -> road runout target.
 */
export function sampleFailureSpine(zone: FailureZoneConfig, u: number): SpineSample {
  const t = clamp(u, 0, 1);
  // Piecewise smooth quadratic blend through crown -> mid -> toe -> road
  const pts = [
    { x: zone.crownX, z: zone.crownZ },
    { x: zone.midX, z: zone.midZ },
    { x: zone.toeX, z: zone.toeZ },
    { x: zone.targetRoadX, z: zone.targetRoadZ },
  ];

  const evalPos = (s: number) => {
    const scaled = clamp(s, 0, 1) * 3;
    const idx = Math.min(2, Math.floor(scaled));
    const local = smoothstep(0, 1, scaled - idx);
    const p0 = pts[idx];
    const p1 = pts[idx + 1];
    // Smooth Catmull blend with neighbors
    const prev = pts[Math.max(0, idx - 1)];
    const next = pts[Math.min(3, idx + 2)];
    const m0x = (p1.x - prev.x) * 0.5;
    const m0z = (p1.z - prev.z) * 0.5;
    const m1x = (next.x - p0.x) * 0.5;
    const m1z = (next.z - p0.z) * 0.5;
    const l2 = local * local;
    const l3 = l2 * local;
    const h00 = 2 * l3 - 3 * l2 + 1;
    const h10 = l3 - 2 * l2 + local;
    const h01 = -2 * l3 + 3 * l2;
    const h11 = l3 - l2;
    return {
      x: h00 * p0.x + h10 * m0x + h01 * p1.x + h11 * m1x,
      z: h00 * p0.z + h10 * m0z + h01 * p1.z + h11 * m1z,
    };
  };

  const p = evalPos(t);
  const eps = 0.015;
  const pPrev = evalPos(Math.max(0, t - eps));
  const pNext = evalPos(Math.min(1, t + eps));
  const dx = pNext.x - pPrev.x;
  const dz = pNext.z - pPrev.z;
  const len = Math.max(1e-5, Math.hypot(dx, dz));
  const dirX = dx / len;
  const dirZ = dz / len;

  return {
    x: p.x,
    z: p.z,
    dirX,
    dirZ,
    perpX: -dirZ,
    perpZ: dirX,
  };
}

export interface FailureZoneProjection {
  readonly u: number;
  readonly signedLateral: number;
  readonly normalizedLateral: number;
  readonly distanceToCenterline: number;
  readonly insideCoreScarp: boolean;
  readonly insideRunoutCorridor: boolean;
}

/**
 * Projects any (x, z) coordinate onto the failure zone spine to determine whether it falls
 * inside the active failure scarp, downslope runout path, or unaffected surrounding hillslope.
 */
export function projectPointOntoFailureZone(
  x: number,
  z: number,
  zone: FailureZoneConfig,
): FailureZoneProjection {
  let bestU = 0;
  let bestDistSq = Infinity;
  let bestLateral = 0;
  const steps = 28;

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const s = sampleFailureSpine(zone, u);
    const dx = x - s.x;
    const dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestU = u;
      bestLateral = dx * s.perpX + dz * s.perpZ;
    }
  }

  // Refine around bestU
  const halfStep = 1 / steps;
  for (let k = -4; k <= 4; k++) {
    const u = clamp(bestU + (k / 4) * halfStep, 0, 1);
    const s = sampleFailureSpine(zone, u);
    const dx = x - s.x;
    const dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestU = u;
      bestLateral = dx * s.perpX + dz * s.perpZ;
    }
  }

  // Natural hourglass width: wider at mid-scarp, narrower in channelized neck, flaring slightly at road toe
  const widthProfile =
    bestU < 0.65
      ? lerp(0.75, 1.05, Math.sin(clamp(bestU / 0.65, 0, 1) * Math.PI))
      : lerp(0.85, 1.2, (bestU - 0.65) / 0.35);
  const localHalfWidth = zone.halfWidthMeters * widthProfile;
  const distanceToCenterline = Math.sqrt(bestDistSq);
  const normalizedLateral = Math.abs(bestLateral) / Math.max(1e-4, localHalfWidth);

  return {
    u: bestU,
    signedLateral: bestLateral,
    normalizedLateral,
    distanceToCenterline,
    insideCoreScarp: bestU >= 0.04 && bestU <= 0.78 && normalizedLateral <= 1.0,
    insideRunoutCorridor: bestU >= 0.02 && bestU <= 1.0 && normalizedLateral <= 1.12,
  };
}

/**
 * Evaluates terrain failure displacement (world X, Y, Z) at normalized progression for
 * a point inside the failure zone so displaced soil masses and trees ride the ground coherently.
 */
export function evaluateSlideSurfaceDisplacement(
  zone: FailureZoneConfig,
  u: number,
  signedLateral: number,
  massDisplacement: number,
  heightfield: TerrainHeightfield,
): { readonly x: number; readonly y: number; readonly z: number } {
  const downslopeShiftU = clamp(u + massDisplacement * lerp(0.32, 0.24, u), 0, 1);
  const s = sampleFailureSpine(zone, downslopeShiftU);
  // Slight channelization as mass flows into gully before fanning at toe
  const squeeze = lerp(1.0, 0.78, smoothstep(0.35, 0.72, downslopeShiftU));
  const x = s.x + s.perpX * signedLateral * squeeze;
  const z = s.z + s.perpZ * signedLateral * squeeze;
  const y = sampleTerrainHeight(heightfield, x, z);
  return { x, y, z };
}

/**
 * Computes normalized intensity [0, 1] for whether ground tremor / slide movement affects (x, z).
 */
export function evaluateLocalGroundInstability(
  x: number,
  z: number,
  landslide: LandslideState,
): {
  readonly proximityFactor: number;
  readonly onMovingGround: boolean;
  readonly slideIntensity: number;
} {
  const proj = projectPointOntoFailureZone(x, z, landslide.failureZone);
  const nearScarpDist = Math.max(0, proj.distanceToCenterline - landslide.failureZone.halfWidthMeters);
  const zoneRadiusFade = clamp(1 - nearScarpDist / 40, 0, 1);

  const activeFailureEnergy =
    landslide.phase === 'monitoring'
      ? 0
      : landslide.phase === 'pre-failure-escalation'
        ? landslide.preFailureIntensity * 0.35
        : landslide.phase === 'stabilization-aftermath'
          ? 0.22 * (1 - landslide.aftermathSettled * 0.85)
          : 0.55 + landslide.massDisplacement * 0.45;

  const proximityFactor = clamp(zoneRadiusFade * activeFailureEnergy, 0, 1);
  const onMovingGround =
    landslide.phase !== 'monitoring' &&
    landslide.phase !== 'pre-failure-escalation' &&
    proj.insideRunoutCorridor &&
    (landslide.phase !== 'stabilization-aftermath' || landslide.aftermathSettled < 0.85);

  const slideIntensity = onMovingGround
    ? clamp(1 - landslide.aftermathSettled * 0.85, 0.1, 1) * (1 - clamp(proj.normalizedLateral, 0, 1) * 0.45)
    : 0;

  return {
    proximityFactor,
    onMovingGround,
    slideIntensity,
  };
}
