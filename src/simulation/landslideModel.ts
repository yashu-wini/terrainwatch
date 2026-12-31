import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import { createSeededRng } from '../environment/seededRng';
import { clamp, lerp, sampleCentripetalCatmullRom, smoothstep } from '../terrain/mathHelpers';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { evaluateCandidateShelters } from './shelterEvaluation';
import type {
  ActiveLandslideModules,
  ChannelHydrologyState,
  EpisodeSignature,
  FailureZoneConfig,
  LandslidePhase,
  LandslideState,
  RainfallState,
  RoadDamageState,
  StreamChannelId,
} from './simulationTypes';

function computeRoadArcSpan(
  targetX: number,
  targetZ: number,
  blockHalfSpanMeters: number,
  layout: WorldLayoutConfig,
): { startMeters: number; endMeters: number; safeStopMeters: number } {
  const spline: WorldCoordinate[] = sampleCentripetalCatmullRom(layout.road.waypoints, 60);
  const cum: number[] = [0];
  let bestArc = 0;
  let bestDistSq = Infinity;

  for (let i = 1; i < spline.length; i++) {
    const segLen = Math.hypot(spline[i].x - spline[i - 1].x, spline[i].z - spline[i - 1].z);
    cum.push(cum[i - 1] + segLen);
  }

  for (let i = 0; i < spline.length - 1; i++) {
    const a = spline[i];
    const b = spline[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    if (lenSq <= 1e-6) continue;
    const t = clamp(((targetX - a.x) * abx + (targetZ - a.z) * abz) / lenSq, 0, 1);
    const px = a.x + abx * t;
    const pz = a.z + abz * t;
    const d2 = (targetX - px) * (targetX - px) + (targetZ - pz) * (targetZ - pz);
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestArc = lerp(cum[i], cum[i + 1], t);
    }
  }

  const startMeters = Math.max(0, bestArc - blockHalfSpanMeters);
  const endMeters = Math.min(cum[cum.length - 1], bestArc + blockHalfSpanMeters);
  const safeStopMeters = Math.max(0, startMeters - 16);
  return { startMeters, endMeters, safeStopMeters };
}

function buildSeededFailureZone(seed: number): FailureZoneConfig {
  // Use a dedicated failure-zone salt independent from selectEpisodeSignature (0x9e3779b9)
  // so storm severity and landslide geometry vary orthogonally per seed.
  const rng = createSeededRng(seed ^ 0x7f4a7c15);

  // Bounded strictly inside REGION_BOUNDS.exposedScarpFace (X in [-10, 75], Z in [-165, -60])
  const crownX = lerp(12, 42, rng());
  const crownZ = lerp(-162, -148, rng());
  const midX = clamp(crownX * 0.72 + 12 * 0.28 + (rng() - 0.5) * 6, 4, 52);
  const midZ = lerp(-114, -102, rng());
  const toeX = clamp(lerp(midX, 14, 0.55) + (rng() - 0.5) * 5, 0, 38);
  const toeZ = lerp(-52, -45, rng());
  const halfWidthMeters = lerp(14, 19, rng());
  const depthMeters = lerp(2.6, 3.6, rng());

  // Runout converges into the W3–W5 roadcut & W4 culvert drainage corridor
  const targetRoadX = clamp(lerp(toeX, 14, 0.45), -6, 36);
  const targetRoadZ = -36.5;

  return {
    crownX,
    crownZ,
    midX,
    midZ,
    toeX,
    toeZ,
    halfWidthMeters,
    depthMeters,
    targetRoadX,
    targetRoadZ,
    culvertX: DEFAULT_WORLD_LAYOUT.culverts[0].x,
    culvertZ: DEFAULT_WORLD_LAYOUT.culverts[0].z,
  };
}

function createBaselineHydrology(): Record<StreamChannelId, ChannelHydrologyState> {
  return {
    mainSlopeGully: {
      id: 'mainSlopeGully',
      waterLevelMeters: 0.04,
      flowSpeedMultiplier: 1.0,
      sedimentLoad: 0.04,
      overflowFactor: 0,
    },
    eastSlopeGully: {
      id: 'eastSlopeGully',
      waterLevelMeters: 0.03,
      flowSpeedMultiplier: 1.0,
      sedimentLoad: 0.04,
      overflowFactor: 0,
    },
    westernTributary: {
      id: 'westernTributary',
      waterLevelMeters: 0.04,
      flowSpeedMultiplier: 1.0,
      sedimentLoad: 0.03,
      overflowFactor: 0,
    },
    downstreamRavineAndValley: {
      id: 'downstreamRavineAndValley',
      waterLevelMeters: 0.05,
      flowSpeedMultiplier: 1.0,
      sedimentLoad: 0.04,
      overflowFactor: 0,
    },
  };
}

/**
 * Initializes the deterministic, modular landslide simulation state for a given seed.
 * Evaluates Candidate Areas A and B against terrain and hazard corridors up front.
 */
export function createInitialLandslideState(
  seed: number,
  heightfield: TerrainHeightfield,
  signature: EpisodeSignature,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
  mainTriggerOverrideSec?: number,
): LandslideState {
  const rng = createSeededRng(seed ^ 0x3c6ef372);
  // Seeded physical instability threshold & minimum escalation window synchronized with main-landslide beat
  const baseTrigger =
    signature === 'intense-squall' ? 28.5 : signature === 'sparse-warning' ? 32.0 : 30.0;
  const triggerTimeSec =
    mainTriggerOverrideSec !== undefined
      ? Math.round(mainTriggerOverrideSec * 10) / 10
      : Math.round((baseTrigger + rng() * 3.5) * 10) / 10;
  const triggerInstabilityThreshold = Math.round(
    (signature === 'intense-squall' ? 0.52 : signature === 'sparse-warning' ? 0.48 : 0.5) *
      100,
  ) / 100 + Math.round(rng() * 5) / 100;

  const failureZone = buildSeededFailureZone(seed);
  const roadSpan = computeRoadArcSpan(
    failureZone.targetRoadX,
    failureZone.targetRoadZ,
    Math.max(failureZone.halfWidthMeters * 1.15, 16.5),
    layout,
  );
  const shelterEval = evaluateCandidateShelters(heightfield, failureZone, layout);

  return {
    phase: 'monitoring',
    triggerTimeSec,
    triggerInstabilityThreshold,
    instabilityIndex: 0.02,
    postTriggerSeconds: 0,
    preFailureIntensity: 0,
    scarpSeparation: 0,
    massDisplacement: 0,
    debrisProgress: 0,
    aftermathSettled: 0,
    failureZone,
    hydrology: createBaselineHydrology(),
    roadDamage: {
      affectedCenterX: failureZone.targetRoadX,
      affectedCenterZ: failureZone.targetRoadZ,
      crackIntensity: 0,
      shoulderErosion: 0,
      mudCoverage: 0,
      debrisObstruction: 0,
      fallenTreeObstruction: 0,
      culvertOverflowOnRoad: 0,
      blocked: false,
      blockedRouteStartMeters: roadSpan.startMeters,
      blockedRouteEndMeters: roadSpan.endMeters,
      safeStopRouteMeters: roadSpan.safeStopMeters,
    },
    bridgeFailure: {
      bridgeId: layout.bridges[0]?.id ?? 'lower-valley-bridge',
      status: 'intact',
      breakingAudioActive: false,
      collapseProgress: 0,
      sludgeSurgeIntensity: 0,
      crackingStartedAtSec: null,
    },
    activeModules: {
      terrainFailure: false,
      vegetationFailure: false,
      debrisMovement: false,
      hydrologicalResponse: false,
      roadDamage: false,
      playerVehicleResponse: false,
    },
    recommendedShelterId: shelterEval.recommended.id,
    shelterGuidanceSummary: `${shelterEval.recommended.name} — ${shelterEval.recommended.reason}`,
  };
}

/**
 * Advances all shared landslide progression state variables coherently from the
 * central clock and rainfall/wetness conditions so Modules A–F subscribe to one timeline.
 */
export function stepLandslideState(
  prev: LandslideState,
  elapsedSeconds: number,
  simDt: number,
  rainfall: RainfallState,
): { readonly landslide: LandslideState; readonly triggered: boolean } {
  const instabilityIndex = rainfall.slopeInstabilityIndex;
  const threshold = prev.triggerInstabilityThreshold ?? 0.62;
  const wetnessFactor = smoothstep(0.22, 0.56, rainfall.soilWetnessIndex);
  // Rule-driven trigger: slope fails once pore-saturation instability crosses seeded threshold
  // at the seed's main-landslide beat time (or saturation/instability failsafe).
  const readyToTrigger =
    (elapsedSeconds >= prev.triggerTimeSec &&
      (instabilityIndex >= threshold || rainfall.soilWetnessIndex >= 0.28)) ||
    elapsedSeconds >= prev.triggerTimeSec + 2.5;

  let phase: LandslidePhase = prev.phase;
  let postTriggerSeconds = prev.postTriggerSeconds;
  let preFailureIntensity = prev.preFailureIntensity;
  let scarpSeparation = prev.scarpSeparation;
  let massDisplacement = prev.massDisplacement;
  let debrisProgress = prev.debrisProgress;
  let aftermathSettled = prev.aftermathSettled;

  if (!readyToTrigger) {
    if (instabilityIndex >= 0.25 || (elapsedSeconds >= 9 && rainfall.soilWetnessIndex >= 0.24)) {
      phase = 'pre-failure-escalation';
      const instRamp = smoothstep(0.24, threshold, instabilityIndex);
      preFailureIntensity = clamp(Math.max(instRamp, wetnessFactor * 0.78), 0.14, 1);
    } else {
      phase = 'monitoring';
      preFailureIntensity = clamp(wetnessFactor * 0.25, 0, 0.25);
    }
  } else {
    postTriggerSeconds += simDt;
    preFailureIntensity = 1;

    // 30-40 s: initial detachment & main movement
    // 40-56 s: debris-flow propagation, road obstruction & hydrological consequences
    // 56 s+: stabilization and aftermath
    if (postTriggerSeconds < 3.5) {
      phase = 'initial-detachment';
    } else if (postTriggerSeconds < 9.5) {
      phase = 'main-movement';
    } else if (postTriggerSeconds < 16.5) {
      phase = 'debris-flow-propagation';
    } else if (postTriggerSeconds < 25.0) {
      phase = 'road-drainage-consequences';
    } else {
      phase = 'stabilization-aftermath';
    }

    scarpSeparation = clamp(smoothstep(0, 6.5, postTriggerSeconds), 0, 1);
    massDisplacement = clamp(smoothstep(1.5, 12.5, postTriggerSeconds), 0, 1);
    debrisProgress = clamp(smoothstep(4.0, 17.5, postTriggerSeconds), 0, 1);
    aftermathSettled = postTriggerSeconds >= 25 ? clamp((postTriggerSeconds - 25) / 7, 0, 1) : 0;
  }

  const triggered =
    phase !== 'monitoring' && phase !== 'pre-failure-escalation';

  // Module D: Channel-specific hydrology & localized W4 culvert overflow
  const eastShare = clamp((prev.failureZone.crownX - 18) / 26, 0.25, 0.85);
  const mainShare = clamp(1.1 - eastShare * 0.45, 0.55, 1.0);
  const runoff = rainfall.runoffIntensity;
  const w4ChokeSurge = triggered ? smoothstep(9.5, 19.5, postTriggerSeconds) : 0;
  const aftermathDrain = triggered ? 1 - 0.35 * aftermathSettled : 1;

  const hydrology: Record<StreamChannelId, ChannelHydrologyState> = {
    mainSlopeGully: {
      id: 'mainSlopeGully',
      waterLevelMeters: 0.04 + runoff * 0.16 + debrisProgress * 0.34 * mainShare * aftermathDrain,
      flowSpeedMultiplier:
        rainfall.streamFlowMultiplier + debrisProgress * 0.95 * mainShare * aftermathDrain,
      sedimentLoad: clamp(
        rainfall.streamTurbidity * 0.78 + scarpSeparation * 0.45 * mainShare,
        0.04,
        1,
      ),
      overflowFactor: clamp(w4ChokeSurge * 0.94 * mainShare * aftermathDrain, 0, 1),
    },
    eastSlopeGully: {
      id: 'eastSlopeGully',
      waterLevelMeters: 0.03 + runoff * 0.12 + debrisProgress * 0.26 * eastShare * aftermathDrain,
      flowSpeedMultiplier:
        rainfall.streamFlowMultiplier + debrisProgress * 0.65 * eastShare * aftermathDrain,
      sedimentLoad: clamp(
        rainfall.streamTurbidity * 0.7 + scarpSeparation * 0.35 * eastShare,
        0.04,
        0.96,
      ),
      overflowFactor: clamp(w4ChokeSurge * 0.55 * eastShare * aftermathDrain, 0, 0.75),
    },
    westernTributary: {
      // Western catchment stays away from the Region 1 failure mass: rises with rain only, does NOT overflow
      id: 'westernTributary',
      waterLevelMeters: 0.04 + runoff * 0.15,
      flowSpeedMultiplier: rainfall.streamFlowMultiplier,
      sedimentLoad: clamp(rainfall.streamTurbidity * 0.55, 0.03, 0.65),
      overflowFactor: 0,
    },
    downstreamRavineAndValley: {
      id: 'downstreamRavineAndValley',
      waterLevelMeters: 0.05 + runoff * 0.2 + debrisProgress * 0.4 * aftermathDrain,
      flowSpeedMultiplier:
        rainfall.streamFlowMultiplier + debrisProgress * 0.85 * aftermathDrain,
      sedimentLoad: clamp(
        rainfall.streamTurbidity * 0.82 + debrisProgress * 0.45,
        0.05,
        0.98,
      ),
      overflowFactor: clamp(smoothstep(12, 22, postTriggerSeconds) * 0.36 * aftermathDrain, 0, 0.48),
    },
  };

  // Module E: Localized W3-W5 road damage & blockage becoming impassable around t ~ 38-41s
  const crackIntensity = clamp(
    preFailureIntensity * 0.38 + scarpSeparation * 0.62,
    0,
    1,
  );
  const shoulderErosion = clamp(
    preFailureIntensity * 0.22 + massDisplacement * 0.78,
    0,
    1,
  );
  const mudCoverage = clamp(
    (rainfall.runoffIntensity > 0.35 ? (rainfall.runoffIntensity - 0.35) * 0.42 : 0) +
      smoothstep(5.5, 16.5, postTriggerSeconds) * 0.88,
    0,
    1,
  );
  const debrisObstruction = triggered
    ? clamp(smoothstep(7.0, 17.5, postTriggerSeconds), 0, 1)
    : 0;
  const fallenTreeObstruction = triggered
    ? clamp(smoothstep(6.0, 15.5, postTriggerSeconds), 0, 1)
    : 0;
  const culvertOverflowOnRoad = triggered
    ? clamp(w4ChokeSurge * 0.95 * aftermathDrain, 0, 1)
    : 0;

  const roadDamage: RoadDamageState = {
    ...prev.roadDamage,
    crackIntensity,
    shoulderErosion,
    mudCoverage,
    debrisObstruction,
    fallenTreeObstruction,
    culvertOverflowOnRoad,
    blocked: debrisObstruction >= 0.14 || fallenTreeObstruction >= 0.16,
  };

  const activeModules: ActiveLandslideModules = {
    terrainFailure: phase !== 'monitoring',
    vegetationFailure: triggered || preFailureIntensity >= 0.45,
    debrisMovement: triggered,
    hydrologicalResponse: rainfall.runoffIntensity >= 0.25 || triggered,
    roadDamage: preFailureIntensity >= 0.32 || triggered,
    playerVehicleResponse: preFailureIntensity >= 0.32 || triggered,
  };

  // Lower-Valley Bridge near Settlement: sludge surge down downstreamRavineAndValley
  // triggers cracking + breaking audio FIRST (2.1 s warning window), then deck collapse.
  const downstreamSediment = hydrology.downstreamRavineAndValley.sedimentLoad;
  const bridgeShouldTrigger =
    prev.bridgeFailure.status !== 'intact' ||
    downstreamSediment >= 0.56 ||
    (triggered && postTriggerSeconds >= 10.5);

  let bridgeFailure = prev.bridgeFailure;
  if (bridgeShouldTrigger) {
    const startSec = prev.bridgeFailure.crackingStartedAtSec ?? elapsedSeconds;
    const bridgeAge = Math.max(0, elapsedSeconds - startSec);
    const isCollapsed = bridgeAge >= 2.1;
    bridgeFailure = {
      bridgeId: prev.bridgeFailure.bridgeId,
      status: isCollapsed ? 'collapsed' : 'cracking',
      breakingAudioActive: true,
      collapseProgress: isCollapsed
        ? clamp(0.16 + (bridgeAge - 2.1) / 1.4, 0.16, 1)
        : clamp((bridgeAge / 2.1) * 0.1, 0.02, 0.1),
      sludgeSurgeIntensity: isCollapsed
        ? clamp(0.75 + (bridgeAge - 2.1) * 0.18, 0.75, 1)
        : clamp(0.32 + (bridgeAge / 2.1) * 0.43, 0.32, 0.75),
      crackingStartedAtSec: startSec,
    };
  }

  return {
    triggered,
    landslide: {
      ...prev,
      phase,
      instabilityIndex,
      postTriggerSeconds,
      preFailureIntensity,
      scarpSeparation,
      massDisplacement,
      debrisProgress,
      aftermathSettled,
      hydrology,
      roadDamage,
      bridgeFailure,
      activeModules,
    },
  };
}
