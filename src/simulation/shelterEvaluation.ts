import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import { projectPointOntoFailureZone } from '../hazards/failureZoneUtils';
import { lerp, projectOntoPolyline } from '../terrain/mathHelpers';
import { sampleTerrainHeight, sampleTerrainSlopeDegrees } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import type { FailureZoneConfig, LandslideState } from './simulationTypes';

export interface ShelterEvaluationResult {
  readonly id: 'area-a' | 'area-b';
  readonly name: string;
  readonly center: { readonly x: number; readonly y: number; readonly z: number };
  readonly terrainSlopeDeg: number;
  readonly elevationMeters: number;
  readonly distFromFailureZoneMeters: number;
  readonly distFromDrainageChannelMeters: number;
  readonly distFromRoadBlockageMeters: number;
  readonly validatedSafe: boolean;
  readonly reason: string;
}

export type EvacuationTargetId = 'area-a' | 'area-b' | 'shelter-in-place' | 'lateral-high-ground';

export type EvacuationRouteStatus =
  | 'monitoring-standby'
  | 'safe-corridor'
  | 'entering-flow-path'
  | 'unsafe-valley-stream'
  | 'reached-safe-ground'
  | 'shelter-in-place-guidance';

export interface RouteAssessment {
  readonly candidateId: 'area-a' | 'area-b';
  readonly candidateName: string;
  readonly distanceMeters: number;
  readonly siteValidatedSafe: boolean;
  readonly crossesHazardPath: boolean;
  readonly crossesBlockedRoadOrStream: boolean;
  readonly reachableSafely: boolean;
  readonly routeNote: string;
}

export interface EvacuationGuidanceResult {
  readonly recommendedTarget: EvacuationTargetId;
  readonly recommendedName: string;
  readonly distanceToTargetMeters: number;
  readonly routeStatus: EvacuationRouteStatus;
  readonly safeRouteAvailable: boolean;
  readonly hazardDirectionHint: string;
  readonly guidanceTitle: string;
  readonly guidanceDetail: string;
  readonly authorityNote: string;
  readonly candidateRoutes: readonly RouteAssessment[];
}

export const GSI_AUTHORITY_NOTE =
  'Educational guide based on GSI / NIDM landslide safety principles: in real emergencies, always follow local authorities and official evacuation notices.';

/**
 * Evaluates existing Candidate Higher-Ground Areas A and B against terrain slope,
 * Region 1 failure/runout proximity, and active drainage/overflow corridors before
 * designating the recommended evacuation shelter location.
 */
export function evaluateCandidateShelters(
  heightfield: TerrainHeightfield,
  failureZone: FailureZoneConfig,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): {
  readonly evaluations: readonly ShelterEvaluationResult[];
  readonly recommended: ShelterEvaluationResult;
} {
  const streams = [
    layout.streams.mainSlopeGully,
    layout.streams.eastSlopeGully,
    layout.streams.westernTributary,
    layout.streams.downstreamRavineAndValley,
  ];

  const evaluations: ShelterEvaluationResult[] = layout.candidateAreas.map((area) => {
    const id = area.id === 'area-b' ? 'area-b' : 'area-a';
    const x = area.center.x;
    const z = area.center.z;
    const elevationMeters = sampleTerrainHeight(heightfield, x, z);
    const terrainSlopeDeg = sampleTerrainSlopeDegrees(heightfield, x, z);

    const distFromFailureZoneMeters = Math.min(
      Math.hypot(x - failureZone.crownX, z - failureZone.crownZ),
      Math.hypot(x - failureZone.midX, z - failureZone.midZ),
      Math.hypot(x - failureZone.toeX, z - failureZone.toeZ),
    );

    let distFromDrainageChannelMeters = Infinity;
    for (const path of streams) {
      const d = projectOntoPolyline(x, z, path).distance;
      if (d < distFromDrainageChannelMeters) distFromDrainageChannelMeters = d;
    }

    const distFromRoadBlockageMeters = Math.hypot(
      x - failureZone.targetRoadX,
      z - failureZone.targetRoadZ,
    );

    const validatedSafe =
      terrainSlopeDeg <= 20 &&
      distFromFailureZoneMeters >= 90 &&
      distFromDrainageChannelMeters >= 45 &&
      distFromRoadBlockageMeters >= 75 &&
      elevationMeters >= 28;

    const reason = validatedSafe
      ? `Validated safe ground (slope ${terrainSlopeDeg.toFixed(1)}°, ${distFromFailureZoneMeters.toFixed(0)} m from slide, ${distFromDrainageChannelMeters.toFixed(0)} m from channels).`
      : `Unsafe/unvalidated clearing: insufficient separation from slope failure, drainage gully, or road runout.`;

    return {
      id,
      name: area.name,
      center: { x, y: elevationMeters, z },
      terrainSlopeDeg,
      elevationMeters,
      distFromFailureZoneMeters,
      distFromDrainageChannelMeters,
      distFromRoadBlockageMeters,
      validatedSafe,
      reason,
    };
  });

  const safeCandidates = evaluations.filter((e) => e.validatedSafe);
  const ranked = (safeCandidates.length > 0 ? safeCandidates : evaluations).slice().sort((a, b) => {
    const scoreA = a.elevationMeters * 0.7 + a.distFromFailureZoneMeters * 0.35 - a.terrainSlopeDeg;
    const scoreB = b.elevationMeters * 0.7 + b.distFromFailureZoneMeters * 0.35 - b.terrainSlopeDeg;
    return scoreB - scoreA;
  });

  return {
    evaluations,
    recommended: ranked[0],
  };
}

function assessPathCrossingHazard(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  landslide: LandslideState,
  layout: WorldLayoutConfig,
): { crossesHazardPath: boolean; crossesBlockedRoadOrStream: boolean } {
  const steps = 18;
  const rd = landslide.roadDamage;
  let crossesHazardPath = false;
  let crossesBlockedRoadOrStream = false;

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const sx = lerp(fromX, toX, t);
    const sz = lerp(fromZ, toZ, t);

    const proj = projectPointOntoFailureZone(sx, sz, landslide.failureZone);
    if (proj.insideRunoutCorridor) {
      crossesHazardPath = true;
    }

    const dMain = projectOntoPolyline(sx, sz, layout.streams.mainSlopeGully).distance;
    const dDown = projectOntoPolyline(sx, sz, layout.streams.downstreamRavineAndValley).distance;
    if (dMain < 14 || dDown < 18) {
      crossesBlockedRoadOrStream = true;
      if (landslide.debrisProgress > 0.1 || landslide.hydrology.downstreamRavineAndValley.sedimentLoad > 0.4) {
        crossesHazardPath = true;
      }
    }

    if (Math.hypot(sx - rd.affectedCenterX, sz - rd.affectedCenterZ) < 20 && (rd.blocked || rd.culvertOverflowOnRoad > 0.15)) {
      crossesHazardPath = true;
      crossesBlockedRoadOrStream = true;
    }
  }

  return { crossesHazardPath, crossesBlockedRoadOrStream };
}

function describeDirection(fromX: number, fromZ: number, toX: number, toZ: number): string {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const ns = dz < -12 ? 'North' : dz > 12 ? 'South' : '';
  const ew = dx > 12 ? 'East' : dx < -12 ? 'West' : '';
  return [ns, ew].filter(Boolean).join('-') || 'nearby';
}

/**
 * Computes scientifically grounded GSI/NIDM evacuation guidance from the user's actual
 * world position, checking whether routes to Candidate Areas A & B avoid active slide
 * runout, gullies, and downstream valleys.
 */
export function evaluateEvacuationGuidance(
  playerX: number,
  playerZ: number,
  insideHouse: boolean,
  heightfield: TerrainHeightfield,
  landslide: LandslideState,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): EvacuationGuidanceResult {
  const { evaluations } = evaluateCandidateShelters(heightfield, landslide.failureZone, layout);
  const zone = landslide.failureZone;

  const candidateRoutes: RouteAssessment[] = evaluations.map((ev) => {
    const dist = Math.hypot(ev.center.x - playerX, ev.center.z - playerZ);
    const { crossesHazardPath, crossesBlockedRoadOrStream } = assessPathCrossingHazard(
      playerX,
      playerZ,
      ev.center.x,
      ev.center.z,
      landslide,
      layout,
    );
    const reachableSafely = ev.validatedSafe && !crossesHazardPath;
    const routeNote = !ev.validatedSafe
      ? 'Site fails slope/runout/drainage clearance checks.'
      : crossesHazardPath
        ? 'Route crosses active landslide runout, overflowing gully, or blocked road corridor.'
        : 'Clear lateral route avoiding slide runout and valley flood channels.';

    return {
      candidateId: ev.id,
      candidateName: ev.name,
      distanceMeters: Math.round(dist),
      siteValidatedSafe: ev.validatedSafe,
      crossesHazardPath,
      crossesBlockedRoadOrStream,
      reachableSafely,
      routeNote,
    };
  });

  const safeReachable = candidateRoutes
    .filter((r) => r.reachableSafely)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);

  const playerInFailure = projectPointOntoFailureZone(playerX, playerZ, zone);
  const dMain = projectOntoPolyline(playerX, playerZ, layout.streams.mainSlopeGully).distance;
  const dDown = projectOntoPolyline(playerX, playerZ, layout.streams.downstreamRavineAndValley).distance;
  const dRoadHaz = Math.hypot(
    playerX - landslide.roadDamage.affectedCenterX,
    playerZ - landslide.roadDamage.affectedCenterZ,
  );
  const inActiveFlowOrStream =
    playerInFailure.insideRunoutCorridor ||
    dMain < 14 ||
    dDown < 18 ||
    (dRoadHaz < 20 && landslide.phase !== 'monitoring');

  const hazardDir = describeDirection(playerX, playerZ, zone.midX, zone.midZ);
  const reachedTarget = candidateRoutes.find(
    (r) => r.reachableSafely && r.distanceMeters <= 26,
  );

  // If player is inside a sturdy house when nearby/outside escape would cross hazard
  if (insideHouse && (safeReachable.length === 0 || inActiveFlowOrStream)) {
    return {
      recommendedTarget: 'shelter-in-place',
      recommendedName: 'Indoor Protective Position (Do Not Cross Slide Path)',
      distanceToTargetMeters: 0,
      routeStatus: 'shelter-in-place-guidance',
      safeRouteAvailable: false,
      hazardDirectionHint: `Hazard lies to the ${hazardDir}.`,
      guidanceTitle: 'Shelter in Place — Escape Route Unsafe Across Flow Path',
      guidanceDetail:
        'Move to the side of House #2 farthest from the hillside, shelter beneath sturdy furniture, protect your head, and wait for official clearance before stepping out.',
      authorityNote: GSI_AUTHORITY_NOTE,
      candidateRoutes,
    };
  }

  if (reachedTarget && landslide.phase !== 'monitoring') {
    return {
      recommendedTarget: reachedTarget.candidateId,
      recommendedName: reachedTarget.candidateName,
      distanceToTargetMeters: reachedTarget.distanceMeters,
      routeStatus: 'reached-safe-ground',
      safeRouteAvailable: true,
      hazardDirectionHint: `Slide & gully lie ${hazardDir}; stay clear during aftermath.`,
      guidanceTitle: `Safe Higher Ground Reached (${reachedTarget.candidateId.toUpperCase()})`,
      guidanceDetail:
        'Validated clear of failure runout, gullies, and downstream valley. Do not return to the slide area after initial movement as secondary failures can occur.',
      authorityNote: GSI_AUTHORITY_NOTE,
      candidateRoutes,
    };
  }

  if (safeReachable.length === 0) {
    return {
      recommendedTarget: 'lateral-high-ground',
      recommendedName: 'Move Laterally Away from Flow Path',
      distanceToTargetMeters: 0,
      routeStatus: inActiveFlowOrStream ? 'entering-flow-path' : 'shelter-in-place-guidance',
      safeRouteAvailable: false,
      hazardDirectionHint: `Slide & debris path lie ${hazardDir}.`,
      guidanceTitle: 'No Direct Shelter Route Clear — Move Laterally Out of Flow Path',
      guidanceDetail:
        'Move quickly perpendicular to the gully/debris flow onto stable side-slope ground; avoid crossing streams, gullies, or the slope toe.',
      authorityNote: GSI_AUTHORITY_NOTE,
      candidateRoutes,
    };
  }

  const chosen = safeReachable[0];
  const targetArea = evaluations.find((e) => e.id === chosen.candidateId)!;
  const escDir = describeDirection(playerX, playerZ, targetArea.center.x, targetArea.center.z);

  let routeStatus: EvacuationRouteStatus = 'safe-corridor';
  if (inActiveFlowOrStream) {
    routeStatus = playerInFailure.insideRunoutCorridor ? 'entering-flow-path' : 'unsafe-valley-stream';
  } else if (landslide.phase === 'monitoring') {
    routeStatus = 'monitoring-standby';
  }

  const guidanceTitle =
    routeStatus === 'entering-flow-path'
      ? `DANGER: Inside Landslide / Runout Path — Escape ${escDir} to ${chosen.candidateId.toUpperCase()}`
      : routeStatus === 'unsafe-valley-stream'
        ? `Avoid Stream/Gully Flow — Move ${escDir} Toward ${chosen.candidateId.toUpperCase()}`
        : `Safe Lateral Evacuation: Head ${escDir} to ${chosen.candidateId.toUpperCase()} (${chosen.distanceMeters} m)`;

  const blockedOther = candidateRoutes.find(
    (r) => r.candidateId !== chosen.candidateId && r.crossesHazardPath,
  );
  const guidanceDetail = blockedOther
    ? `${chosen.routeNote} (${blockedOther.candidateId.toUpperCase()} is across the ${hazardDir} slide/drainage path and should NOT be crossed.)`
    : chosen.routeNote;

  return {
    recommendedTarget: chosen.candidateId,
    recommendedName: chosen.candidateName,
    distanceToTargetMeters: chosen.distanceMeters,
    routeStatus,
    safeRouteAvailable: true,
    hazardDirectionHint: `Active slope & gully corridor lies ${hazardDir}.`,
    guidanceTitle,
    guidanceDetail: `${guidanceDetail} Do not return to the slide area after movement.`,
    authorityNote: GSI_AUTHORITY_NOTE,
    candidateRoutes,
  };
}
