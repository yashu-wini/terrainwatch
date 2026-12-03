import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import {
  evaluateSlideSurfaceDisplacement,
  sampleFailureSpine,
} from '../hazards/failureZoneUtils';
import type { SimulationEvent, SimulationState } from '../simulation/simulationTypes';
import { clamp, lerp, projectOntoPolyline, sampleCentripetalCatmullRom, smoothstep } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import type { DisasterEventCategory } from './observationTypes';

export interface ResolvedDisasterMilestone {
  readonly milestoneKey: string;
  readonly eventKey: string;
  readonly eventName: string;
  readonly category: DisasterEventCategory;
  readonly status: string;
  readonly location: WorldCoordinate;
  readonly startLocation?: WorldCoordinate;
  readonly endLocation?: WorldCoordinate;
  readonly metrics: Readonly<Record<string, string | number | boolean>>;
  readonly details: string;
}

function roundCoord(c: WorldCoordinate): WorldCoordinate {
  return {
    x: Math.round(c.x * 100) / 100,
    y: Math.round(c.y * 100) / 100,
    z: Math.round(c.z * 100) / 100,
  };
}

function sampleGroundedAt(
  heightfield: TerrainHeightfield,
  x: number,
  z: number,
  offsetY = 0,
): WorldCoordinate {
  return roundCoord({
    x,
    y: sampleTerrainHeight(heightfield, x, z) + offsetY,
    z,
  });
}

function samplePolylineInterpolated(
  points: readonly WorldCoordinate[],
  tNorm: number,
  heightfield: TerrainHeightfield,
): WorldCoordinate {
  if (points.length === 0) return { x: 0, y: 0, z: 0 };
  if (points.length === 1) return sampleGroundedAt(heightfield, points[0].x, points[0].z);

  const scaled = clamp(tNorm, 0, 1) * (points.length - 1);
  const idx = Math.min(points.length - 2, Math.floor(scaled));
  const local = scaled - idx;
  const x = lerp(points[idx].x, points[idx + 1].x, local);
  const z = lerp(points[idx].z, points[idx + 1].z, local);
  return sampleGroundedAt(heightfield, x, z);
}

function resolveCueRuntimeMilestone(
  evt: SimulationEvent,
  heightfield: TerrainHeightfield,
): ResolvedDisasterMilestone {
  let location = roundCoord(evt.location);
  let startLocation: WorldCoordinate | undefined;
  let endLocation: WorldCoordinate | undefined;

  if (evt.type === 'small-rockfall') {
    const start = sampleGroundedAt(heightfield, -14, -43.5, 0.35);
    const end = sampleGroundedAt(heightfield, -14, -38.8, 0.35);
    const slideT = clamp(evt.progress * 1.4, 0, 1);
    startLocation = start;
    endLocation = end;
    location = sampleGroundedAt(
      heightfield,
      lerp(start.x, end.x, slideT),
      lerp(start.z, end.z, slideT),
      0.35,
    );
  } else if (evt.type === 'surface-runoff-rill') {
    const start = sampleGroundedAt(heightfield, 24, -104, 0.12);
    const end = sampleGroundedAt(heightfield, 14, -68, 0.12);
    startLocation = start;
    endLocation = end;
    location = sampleGroundedAt(
      heightfield,
      lerp(start.x, end.x, evt.progress),
      lerp(start.z, end.z, evt.progress),
      0.12,
    );
  } else {
    location = sampleGroundedAt(heightfield, evt.location.x, evt.location.z, 0.15);
  }

  const stageKey =
    evt.status === 'active'
      ? evt.progress >= 0.55
        ? 'progressing'
        : 'started'
      : evt.status;

  return {
    milestoneKey: `cue:${evt.id}:${stageKey}`,
    eventKey: evt.id,
    eventName: evt.title,
    category: 'warning-cue',
    status: stageKey,
    location,
    startLocation,
    endLocation,
    metrics: {
      cueType: evt.type,
      cueCategory: evt.category,
      progressPct: Math.round(evt.progress * 100),
      intensity: evt.intensity,
    },
    details: `${evt.title} (${stageKey}, ${Math.round(evt.progress * 100)}%)`,
  };
}

/**
 * Resolves all active disaster milestones and their exact runtime positions at the current
 * SimulationState without mutating state or introducing any simulation logic.
 */
export function resolveCurrentDisasterMilestones(
  simulation: SimulationState,
  heightfield: TerrainHeightfield,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): readonly ResolvedDisasterMilestone[] {
  const results: ResolvedDisasterMilestone[] = [];
  const ls = simulation.landslide;
  const zone = ls.failureZone;

  // 1. Seeded Event Director warning cues
  for (const evt of simulation.events) {
    if (evt.status === 'active' || evt.status === 'completed' || evt.status === 'cancelled') {
      results.push(resolveCueRuntimeMilestone(evt, heightfield));
    }
  }

  // Helper to sample failure spine on terrain
  const spineGrounded = (u: number, lateralMeters = 0, offsetY = 0): WorldCoordinate => {
    const s = sampleFailureSpine(zone, u);
    const x = s.x + s.perpX * lateralMeters;
    const z = s.z + s.perpZ * lateralMeters;
    return sampleGroundedAt(heightfield, x, z, offsetY);
  };

  // 2. Crown fissures & ground cracks (pre-failure escalation -> scarp opening)
  if (ls.preFailureIntensity >= 0.08 || ls.scarpSeparation > 0.02) {
    const crownStart = spineGrounded(0.04);
    const crownEnd = spineGrounded(0.18);
    const fissureStage =
      ls.scarpSeparation >= 0.6
        ? 'widened'
        : ls.scarpSeparation > 0.05
          ? 'opening'
          : 'started';
    const currentU = lerp(0.06, 0.16, clamp(ls.scarpSeparation, 0, 1));
    results.push({
      milestoneKey: `crown-fissures:${fissureStage}`,
      eventKey: 'crown-fissures',
      eventName: 'Crown Tension Fissures & Ground Cracks',
      category: 'terrain-failure',
      status: fissureStage,
      location: spineGrounded(currentU, 0, 0.14),
      startLocation: crownStart,
      endLocation: crownEnd,
      metrics: {
        preFailureIntensityPct: Math.round(ls.preFailureIntensity * 100),
        scarpSeparationPct: Math.round(ls.scarpSeparation * 100),
      },
      details: `Upper scarp cracks ${fissureStage} (sep ${Math.round(ls.scarpSeparation * 100)}%)`,
    });
  }

  // 3. Initial slope detachment & moving core slope mass (tracks actual moving lobe coordinates!)
  if (ls.phase !== 'monitoring' && ls.phase !== 'pre-failure-escalation') {
    const startMass = spineGrounded(0.34, -zone.halfWidthMeters * 0.06, 0.1);
    const endMass = spineGrounded(0.7, -zone.halfWidthMeters * 0.06, 0.1);
    const coreLocalProg = smoothstep(0.12, 1.0, ls.massDisplacement);
    const coreU = clamp(0.34 + coreLocalProg * 0.36, 0, 0.98);
    const currentMass = spineGrounded(coreU, -zone.halfWidthMeters * 0.06, 0.1);

    if (ls.phase === 'initial-detachment') {
      results.push({
        milestoneKey: 'slope-failure:initial-detachment',
        eventKey: 'slope-failure',
        eventName: 'Initial Slope Detachment',
        category: 'terrain-failure',
        status: 'started',
        location: spineGrounded(0.16, 0, 0.12),
        startLocation: spineGrounded(0.08),
        endLocation: endMass,
        metrics: {
          scarpSeparationPct: Math.round(ls.scarpSeparation * 100),
          massDisplacementPct: Math.round(ls.massDisplacement * 100),
        },
        details: `Headscarp detached (${Math.round(ls.scarpSeparation * 100)}% separation)`,
      });
    }

    const dispBucket =
      ls.phase === 'stabilization-aftermath'
        ? 'settled'
        : ls.massDisplacement >= 0.75
          ? '75%'
          : ls.massDisplacement >= 0.5
            ? '50%'
            : ls.massDisplacement >= 0.25
              ? '25%'
              : ls.massDisplacement > 0.02
                ? 'started'
                : '';

    if (dispBucket) {
      results.push({
        milestoneKey: `slope-movement:${dispBucket}`,
        eventKey: 'slope-movement',
        eventName: 'Main Slope Mass Movement',
        category: 'terrain-failure',
        status: dispBucket === 'settled' ? 'completed' : dispBucket === 'started' ? 'started' : 'progressing',
        location: currentMass,
        startLocation: startMass,
        endLocation: endMass,
        metrics: {
          massDisplacementPct: Math.round(ls.massDisplacement * 100),
          phase: ls.phase,
        },
        details: `Displaced slope core at u=${coreU.toFixed(2)} (${Math.round(ls.massDisplacement * 100)}%)`,
      });
    }
  }

  // 4. Vegetation failure: tilting -> uprooting on slope -> fallen trees on W3-W5 road
  if (ls.activeModules.vegetationFailure) {
    const repTreeStart = spineGrounded(0.28, zone.halfWidthMeters * 0.22);
    const repTreeEnd = spineGrounded(0.62, zone.halfWidthMeters * 0.22);
    const displacedTreePos = evaluateSlideSurfaceDisplacement(
      zone,
      0.28,
      zone.halfWidthMeters * 0.22,
      ls.massDisplacement,
      heightfield,
    );

    if (ls.massDisplacement < 0.15) {
      results.push({
        milestoneKey: 'vegetation:tilting',
        eventKey: 'vegetation-failure',
        eventName: 'Failure-Zone Tree Tilting',
        category: 'vegetation-failure',
        status: 'started',
        location: repTreeStart,
        startLocation: repTreeStart,
        endLocation: repTreeEnd,
        metrics: { preFailureIntensityPct: Math.round(ls.preFailureIntensity * 100) },
        details: 'Root-zone creep tilting failure-corridor trees',
      });
    } else {
      const uprootStage = ls.massDisplacement >= 0.7 ? 'fallen' : 'uprooting';
      results.push({
        milestoneKey: `vegetation:${uprootStage}`,
        eventKey: 'vegetation-failure',
        eventName: 'Tree Uprooting & Slope Transport',
        category: 'vegetation-failure',
        status: uprootStage === 'fallen' ? 'completed' : 'progressing',
        location: roundCoord(displacedTreePos),
        startLocation: repTreeStart,
        endLocation: repTreeEnd,
        metrics: { massDisplacementPct: Math.round(ls.massDisplacement * 100) },
        details: `Slope trees ${uprootStage} (${Math.round(ls.massDisplacement * 100)}% slide displacement)`,
      });
    }

    if (ls.roadDamage.fallenTreeObstruction >= 0.45) {
      const roadTreeLoc = sampleGroundedAt(
        heightfield,
        ls.roadDamage.affectedCenterX,
        ls.roadDamage.affectedCenterZ,
        0.4,
      );
      results.push({
        milestoneKey: 'vegetation:road-trees-fallen',
        eventKey: 'road-fallen-trees',
        eventName: 'Fallen Trees Blocking W3–W5 Road',
        category: 'vegetation-failure',
        status: 'completed',
        location: roadTreeLoc,
        metrics: {
          fallenTreeObstructionPct: Math.round(ls.roadDamage.fallenTreeObstruction * 100),
        },
        details: `Fallen roadside trees obstructing carriageway (${Math.round(ls.roadDamage.fallenTreeObstruction * 100)}%)`,
      });
    }
  }

  // 5. Boulder / soil debris movement & debris-flow propagation along gully -> toe/road
  if (ls.debrisProgress > 0.01) {
    const debrisStart = spineGrounded(0.14, 0, 0.35);
    const debrisEnd = spineGrounded(0.96, 0, 0.35);
    const frontU = lerp(0.14, 0.96, clamp(ls.debrisProgress, 0, 1));
    const currentDebrisFront = spineGrounded(frontU, 0, 0.35);

    const debrisBucket =
      ls.debrisProgress >= 0.95
        ? 'accumulated'
        : ls.debrisProgress >= 0.75
          ? '75%'
          : ls.debrisProgress >= 0.5
            ? '50%'
            : ls.debrisProgress >= 0.25
              ? '25%'
              : 'started';

    results.push({
      milestoneKey: `debris-flow:${debrisBucket}`,
      eventKey: 'debris-flow',
      eventName:
        debrisBucket === 'accumulated'
          ? 'Debris-Flow Toe & Road Accumulation'
          : 'Boulder & Soil Debris-Flow Propagation',
      category: 'debris-movement',
      status:
        debrisBucket === 'accumulated'
          ? 'completed'
          : debrisBucket === 'started'
            ? 'started'
            : 'progressing',
      location: currentDebrisFront,
      startLocation: debrisStart,
      endLocation: debrisEnd,
      metrics: {
        debrisProgressPct: Math.round(ls.debrisProgress * 100),
        gullySpineU: Math.round(frontU * 100) / 100,
      },
      details: `Debris front at u=${frontU.toFixed(2)} (${Math.round(ls.debrisProgress * 100)}%)`,
    });
  }

  // 6. Hydrology: stream-level & sediment rise, W4 culvert surge & road overflow
  const mainHyd = ls.hydrology.mainSlopeGully;
  const downHyd = ls.hydrology.downstreamRavineAndValley;
  const w4 = layout.culverts[0];

  if (mainHyd.sedimentLoad >= 0.35) {
    results.push({
      milestoneKey: 'hydrology:muddy-stream-gully',
      eventKey: 'stream-sediment',
      eventName: 'Muddy Sediment-Laden Gully Flow',
      category: 'hydrology',
      status: mainHyd.sedimentLoad >= 0.75 ? 'progressing' : 'started',
      location: sampleGroundedAt(heightfield, w4.x, w4.z - 7, mainHyd.waterLevelMeters),
      startLocation: sampleGroundedAt(heightfield, 5, -175),
      endLocation: sampleGroundedAt(heightfield, w4.x, w4.z),
      metrics: {
        waterLevelMeters: Math.round(mainHyd.waterLevelMeters * 100) / 100,
        sedimentLoadPct: Math.round(mainHyd.sedimentLoad * 100),
        flowMultiplier: Math.round(mainHyd.flowSpeedMultiplier * 100) / 100,
      },
      details: `Main gully sediment ${Math.round(mainHyd.sedimentLoad * 100)}%, stage +${mainHyd.waterLevelMeters.toFixed(2)}m`,
    });
  }

  if (mainHyd.flowSpeedMultiplier >= 1.5) {
    const culvertOutlet = roundCoord({
      x: w4.x,
      y: w4.streambedY + 0.35 + mainHyd.waterLevelMeters * 0.6,
      z: w4.z + 5.8,
    });
    results.push({
      milestoneKey: 'culvert:surge',
      eventKey: 'culvert-discharge-surge',
      eventName: 'W4 Culvert Discharge Surge',
      category: 'culvert-discharge',
      status: 'active',
      location: culvertOutlet,
      metrics: {
        flowSpeedMultiplier: Math.round(mainHyd.flowSpeedMultiplier * 100) / 100,
        waterLevelMeters: Math.round(mainHyd.waterLevelMeters * 100) / 100,
      },
      details: `Culvert W4 discharge at ${mainHyd.flowSpeedMultiplier.toFixed(2)}x baseline`,
    });
  }

  if (ls.roadDamage.culvertOverflowOnRoad >= 0.08) {
    const overflowBucket = ls.roadDamage.culvertOverflowOnRoad >= 0.65 ? 'peak' : 'started';
    const roadDeckY = Math.max(w4.roadDeckY, sampleTerrainHeight(heightfield, w4.x, w4.z));
    results.push({
      milestoneKey: `culvert:overflow:${overflowBucket}`,
      eventKey: 'w4-culvert-overflow',
      eventName: 'Localized W4 Culvert Overflow Across Road',
      category: 'culvert-discharge',
      status: overflowBucket === 'peak' ? 'overflowing' : 'started',
      location: roundCoord({ x: w4.x + 1.5, y: roadDeckY + 0.17, z: w4.z + 0.2 }),
      metrics: {
        culvertOverflowPct: Math.round(ls.roadDamage.culvertOverflowOnRoad * 100),
        mainGullyOverflowPct: Math.round(mainHyd.overflowFactor * 100),
      },
      details: `W4 culvert overflow ${Math.round(ls.roadDamage.culvertOverflowOnRoad * 100)}% over deck`,
    });
  }

  if (downHyd.sedimentLoad >= 0.62 || downHyd.overflowFactor >= 0.12) {
    const downPts = layout.streams.downstreamRavineAndValley;
    const surgeT = clamp(ls.debrisProgress, 0.2, 1);
    results.push({
      milestoneKey: downHyd.overflowFactor >= 0.2 ? 'hydrology:downstream-peak' : 'hydrology:downstream-pulse',
      eventKey: 'downstream-stream-rise',
      eventName: 'Downstream Ravine Sediment & Stage Rise',
      category: 'hydrology',
      status: downHyd.overflowFactor >= 0.2 ? 'progressing' : 'started',
      location: samplePolylineInterpolated(downPts, surgeT, heightfield),
      startLocation: sampleGroundedAt(heightfield, downPts[0].x, downPts[0].z),
      endLocation: sampleGroundedAt(
        heightfield,
        downPts[downPts.length - 1].x,
        downPts[downPts.length - 1].z,
      ),
      metrics: {
        waterLevelMeters: Math.round(downHyd.waterLevelMeters * 100) / 100,
        sedimentLoadPct: Math.round(downHyd.sedimentLoad * 100),
        overflowPct: Math.round(downHyd.overflowFactor * 100),
      },
      details: `Downstream stage +${downHyd.waterLevelMeters.toFixed(2)}m, sediment ${Math.round(downHyd.sedimentLoad * 100)}%`,
    });
  }

  // 7. Road damage: cracks, shoulder erosion, mud accumulation, and full debris obstruction
  const rd = ls.roadDamage;
  if (
    rd.crackIntensity >= 0.2 ||
    rd.shoulderErosion >= 0.35 ||
    rd.mudCoverage >= 0.3 ||
    rd.blocked
  ) {
    const spline = sampleCentripetalCatmullRom(layout.road.waypoints, 48);
    const proj = projectOntoPolyline(rd.affectedCenterX, rd.affectedCenterZ, spline);
    const roadCenter = roundCoord({
      x: proj.closestX,
      y: Math.max(proj.elevation, sampleTerrainHeight(heightfield, proj.closestX, proj.closestZ)),
      z: proj.closestZ,
    });

    if (rd.crackIntensity >= 0.2) {
      results.push({
        milestoneKey: 'road:cracks',
        eventKey: 'road-cracking',
        eventName: 'W3–W5 Road Pavement Cracking',
        category: 'road-damage',
        status: rd.crackIntensity >= 0.75 ? 'progressing' : 'started',
        location: roadCenter,
        metrics: { crackIntensityPct: Math.round(rd.crackIntensity * 100) },
        details: `Pavement cracking at ${Math.round(rd.crackIntensity * 100)}% intensity`,
      });
    }

    if (rd.shoulderErosion >= 0.35) {
      results.push({
        milestoneKey: 'road:shoulder-collapse',
        eventKey: 'road-shoulder-erosion',
        eventName: 'W3–W5 Road Shoulder Collapse',
        category: 'road-damage',
        status: 'active',
        location: roadCenter,
        metrics: { shoulderErosionPct: Math.round(rd.shoulderErosion * 100) },
        details: `Downslope shoulder slump ${Math.round(rd.shoulderErosion * 100)}%`,
      });
    }

    if (rd.mudCoverage >= 0.3) {
      results.push({
        milestoneKey: 'road:mud-slurry',
        eventKey: 'road-mud-cover',
        eventName: 'Mud Slurry on W3–W5 Carriageway',
        category: 'road-damage',
        status: 'active',
        location: roadCenter,
        metrics: { mudCoveragePct: Math.round(rd.mudCoverage * 100) },
        details: `Mud coverage ${Math.round(rd.mudCoverage * 100)}% across carriageway`,
      });
    }

    if (rd.blocked) {
      results.push({
        milestoneKey: 'road:blocked',
        eventKey: 'road-debris-obstruction',
        eventName: 'Road Blocked by Landslide Debris',
        category: 'road-damage',
        status: 'blocked',
        location: roadCenter,
        metrics: {
          debrisObstructionPct: Math.round(rd.debrisObstruction * 100),
          fallenTreeObstructionPct: Math.round(rd.fallenTreeObstruction * 100),
          blockedRouteStartMeters: Math.round(rd.blockedRouteStartMeters * 10) / 10,
          blockedRouteEndMeters: Math.round(rd.blockedRouteEndMeters * 10) / 10,
        },
        details: `Carriageway impassable (${Math.round(rd.blockedRouteStartMeters)}–${Math.round(rd.blockedRouteEndMeters)} m)`,
      });
    }
  }

  return results;
}
