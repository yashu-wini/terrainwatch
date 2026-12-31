import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import {
  buildFallenRoadTreesData,
  buildRoadDamageRenderData,
  computeBlockedArcEnvelope,
  evaluateActiveRoadObstacles,
} from '../hazards/roadObstacles';
import {
  adaptSimulationEventsForRoadWatch,
  createSimulationState,
  evaluateActiveSpatialDangerWarning,
  stepSimulationState,
  type AdaptedCueAnchor,
} from '../simulation';
import { createTerrainHeightfield, sampleTerrainHeight } from '../terrain/terrainGrid';
import {
  createInitialRoadWatchOutcome,
  createInitialRoadWatchState,
  createRoadWatchContext,
  evaluateRoadWatchOutcome,
  sampleRoadSplineAtDistance,
  stepRoadWatchAssisted,
  stepRoadWatchKachhaEscape,
  stepRoadWatchVehicle,
} from './roadWatchPhysics';

const layout = DEFAULT_WORLD_LAYOUT;
const heightfield = createTerrainHeightfield(layout);
const context = createRoadWatchContext(layout);

function stepSim(seed: number, seconds: number) {
  let sim = createSimulationState(seed, heightfield, 1, layout);
  const steps = Math.ceil(seconds / 0.05);
  for (let i = 0; i < steps; i++) {
    sim = stepSimulationState(sim, 0.05, false);
  }
  return sim;
}

describe('Road Watch 2D + Spline Object Collision & Shared Obstacles', () => {
  it('uses exact identical rubble mound and fallen tree coordinates for rendering and collision', () => {
    const sim = stepSim(4096, 46);
    const rd = sim.landslide.roadDamage;
    const renderDamage = buildRoadDamageRenderData(rd, heightfield, 4096, layout, context.roadSpline);
    const renderTrees = buildFallenRoadTreesData(rd, heightfield, 4096);

    const obstacles = evaluateActiveRoadObstacles(
      sim.landslide,
      sim.events,
      heightfield,
      context.roadSpline,
      4096,
      layout,
    );

    const rubbleObs = obstacles.filter((o) => o.kind === 'rubble-mound');
    expect(rubbleObs).toHaveLength(renderDamage.rubbleMounds.length);
    for (let i = 0; i < renderDamage.rubbleMounds.length; i++) {
      const obs = rubbleObs[i];
      expect(obs.shape).toBe('circle');
      if (obs.shape === 'circle') {
        expect(obs.x).toBe(renderDamage.rubbleMounds[i].x);
        expect(obs.z).toBe(renderDamage.rubbleMounds[i].z);
      }
    }

    const treeObs = obstacles.filter((o) => o.kind === 'fallen-tree');
    expect(treeObs).toHaveLength(renderTrees.length);
  });

  it('does not treat a shoulder-only roadside pile as a full road blockage while blocking direct shoulder hits', () => {
    const baseSim = createSimulationState(7777, heightfield, 1, layout);
    const shoulderOnlyEvents = baseSim.events.map((e, idx) =>
      idx === 0
        ? {
            ...e,
            type: 'roadside-debris' as const,
            category: 'road-hazard' as const,
            status: 'active' as const,
            progress: 1.0,
            spatiallyAdapted: false,
          }
        : e,
    );

    // Fixed cue-roadside-debris at (34, -38.8) sits on north shoulder, leaving centerline open
    const obstacles = evaluateActiveRoadObstacles(
      baseSim.landslide,
      shoulderOnlyEvents,
      heightfield,
      context.roadSpline,
      7777,
      layout,
    );
    const shoulderObs = obstacles.find((o) => o.id === 'cue-roadside-debris-0');
    expect(shoulderObs).toBeDefined();
    expect(shoulderObs!.blocksFullLane).toBe(false);

    const envelope = computeBlockedArcEnvelope(
      obstacles,
      context.roadSpline,
      context.cumulativeDistances,
      context.totalLength,
    );
    expect(envelope).toBeNull();

    // Assisted vehicle passes x = 34 smoothly along centerline without stopping
    const startSample = sampleRoadSplineAtDistance(240, context);
    let assisted = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: startSample.x,
      y: startSample.y + 0.16,
      z: startSample.z,
      yaw: startSample.yaw,
      routeDistance: 240,
      speed: 7,
    };
    for (let i = 0; i < 80; i++) {
      assisted = stepRoadWatchAssisted(
        assisted,
        28,
        0.05,
        heightfield,
        context,
        baseSim.landslide,
        shoulderOnlyEvents,
        7777,
      );
      expect(assisted.assistedHaltedForHazard).toBe(false);
    }
    expect(assisted.x).toBeGreaterThan(38);

    // Manual jeep steered straight into the north-shoulder mound at (34, -38.8) stops at 2D contact
    let manualIntoShoulder = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: 27,
      y: 35,
      z: -38.2,
      yaw: Math.atan2(34 - 27, -38.8 - -38.2),
      speed: 8,
      routeDistance: 255,
    };
    for (let i = 0; i < 45; i++) {
      manualIntoShoulder = stepRoadWatchVehicle(
        manualIntoShoulder,
        { throttle: true, brakeReverse: false, steerLeft: false, steerRight: false, handbrake: false },
        0.05,
        heightfield,
        context,
        baseSim.landslide,
        shoulderOnlyEvents,
        7777,
      );
    }
    const distToMound = Math.hypot(manualIntoShoulder.x - 34, manualIntoShoulder.z - -38.8);
    expect(distToMound).toBeGreaterThan(2.2);
  });

  it('halts safely ahead of adapted road blockage across all three Assisted speeds (20, 28, 36 km/h)', () => {
    for (const cruiseKmh of [20, 28, 36] as const) {
      let sim = createSimulationState(4096, heightfield, 1, layout);
      const locked = new Map<string, AdaptedCueAnchor>();
      let v = createInitialRoadWatchState(heightfield, layout, context);
      let adapted = sim;
      let prevArc = v.routeDistance;

      for (let i = 0; i < 1100; i++) {
        sim = stepSimulationState(sim, 0.05, false);
        adapted = adaptSimulationEventsForRoadWatch(sim, v.routeDistance, heightfield, locked, layout);
        v = stepRoadWatchAssisted(
          v,
          cruiseKmh,
          0.05,
          heightfield,
          context,
          adapted.landslide,
          adapted.events,
          4096,
        );
        expect(v.routeDistance).toBeGreaterThanOrEqual(prevArc - 0.01);
        prevArc = v.routeDistance;
      }

      expect(v.assistedHaltedForHazard).toBe(true);
      expect(v.speed).toBe(0);
      expect(v.routeCompleted).toBe(false);
      expect(v.routeDistance).toBeLessThan(adapted.landslide.roadDamage.blockedRouteStartMeters);
    }
  });

  it('prevents Manual driving from passing through the obstruction in both directions of travel', () => {
    const sim = stepSim(4096, 46);
    const rd = sim.landslide.roadDamage;
    const obstacles = evaluateActiveRoadObstacles(
      sim.landslide,
      sim.events,
      heightfield,
      context.roadSpline,
      4096,
      layout,
    );
    const envelope = computeBlockedArcEnvelope(
      obstacles,
      context.roadSpline,
      context.cumulativeDistances,
      context.totalLength,
    )!;
    const effectiveStart = Math.min(envelope.startMeters, rd.blockedRouteStartMeters);
    const effectiveEnd = Math.max(envelope.endMeters, rd.blockedRouteEndMeters);

    // 1. Upstream approach (W0 -> W10 direction)
    const upArc = effectiveStart - 8;
    const upSample = sampleRoadSplineAtDistance(upArc, context);
    let upstreamManual = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: upSample.x,
      y: upSample.y + 0.16,
      z: upSample.z,
      yaw: upSample.yaw,
      speed: 18,
      routeDistance: upArc,
    };
    for (let i = 0; i < 60; i++) {
      upstreamManual = stepRoadWatchVehicle(
        upstreamManual,
        { throttle: true, brakeReverse: false, steerLeft: false, steerRight: false, handbrake: false },
        0.05,
        heightfield,
        context,
        sim.landslide,
        sim.events,
        4096,
      );
    }
    expect(upstreamManual.speed).toBe(0);
    expect(upstreamManual.routeDistance).toBeLessThanOrEqual(effectiveStart - 1.5);

    // 2. Downstream approach (W10 -> W0 direction, turned 180 deg back toward blockage)
    const downArc = effectiveEnd + 8;
    const downSample = sampleRoadSplineAtDistance(downArc, context);
    let downstreamManual = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: downSample.x,
      y: downSample.y + 0.16,
      z: downSample.z,
      yaw: downSample.yaw + Math.PI,
      speed: 16,
      routeDistance: downArc,
    };
    for (let i = 0; i < 60; i++) {
      downstreamManual = stepRoadWatchVehicle(
        downstreamManual,
        { throttle: true, brakeReverse: false, steerLeft: false, steerRight: false, handbrake: false },
        0.05,
        heightfield,
        context,
        sim.landslide,
        sim.events,
        4096,
      );
    }
    expect(downstreamManual.speed).toBe(0);
    expect(downstreamManual.routeDistance).toBeGreaterThanOrEqual(effectiveEnd + 1.5);
  });

  it('stops safely without teleporting when debris appears while already touching the jeep, and allows backing out', () => {
    const sim = stepSim(4096, 46);
    const rd = sim.landslide.roadDamage;
    const touchArc = rd.blockedRouteStartMeters - 0.5;
    const touchSample = sampleRoadSplineAtDistance(touchArc, context);

    // Jeep is already inside/touching the upstream rubble edge when debris becomes active
    let overlappingManual = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: touchSample.x,
      y: touchSample.y + 0.16,
      z: touchSample.z,
      yaw: touchSample.yaw,
      speed: 6,
      routeDistance: touchArc,
    };

    for (let i = 0; i < 30; i++) {
      overlappingManual = stepRoadWatchVehicle(
        overlappingManual,
        { throttle: true, brakeReverse: false, steerLeft: false, steerRight: false, handbrake: false },
        0.05,
        heightfield,
        context,
        sim.landslide,
        sim.events,
        4096,
      );
    }
    // Must stop safely right where it was — NEVER teleport to downstreamContactArc!
    expect(overlappingManual.speed).toBe(0);
    expect(overlappingManual.routeDistance).toBeLessThan(rd.blockedRouteEndMeters);
    expect(Math.abs(overlappingManual.routeDistance - touchArc)).toBeLessThan(1.5);

    // Reversing (S) lets the driver back safely clear of the pile
    for (let i = 0; i < 50; i++) {
      overlappingManual = stepRoadWatchVehicle(
        overlappingManual,
        { throttle: false, brakeReverse: true, steerLeft: false, steerRight: false, handbrake: false },
        0.05,
        heightfield,
        context,
        sim.landslide,
        sim.events,
        4096,
      );
    }
    expect(overlappingManual.routeDistance).toBeLessThan(touchArc - 3.0);
  });

  it('halts safely without teleporting when switching from Manual to Assisted near or touching the blockage', () => {
    const sim = stepSim(4096, 46);
    const rd = sim.landslide.roadDamage;
    const nearArc = rd.blockedRouteStartMeters - 1.2;
    const sample = sampleRoadSplineAtDistance(nearArc, context);

    const afterManual = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: sample.x,
      y: sample.y + 0.16,
      z: sample.z,
      yaw: sample.yaw,
      speed: 4,
      routeDistance: nearArc,
    };

    let afterSwitch = stepRoadWatchAssisted(
      afterManual,
      28,
      0.05,
      heightfield,
      context,
      sim.landslide,
      sim.events,
      4096,
    );
    expect(afterSwitch.speed).toBe(0);
    expect(afterSwitch.assistedHaltedForHazard).toBe(true);
    expect(afterSwitch.routeDistance).toBe(nearArc);
    expect(afterSwitch.routeDistance).toBeLessThan(rd.blockedRouteEndMeters);

    for (let i = 0; i < 20; i++) {
      afterSwitch = stepRoadWatchAssisted(
        afterSwitch,
        28,
        0.05,
        heightfield,
        context,
        sim.landslide,
        sim.events,
        4096,
      );
    }
    expect(afterSwitch.speed).toBe(0);
    expect(afterSwitch.assistedHaltedForHazard).toBe(true);
  });

  it('provides an initial 20 s uninterrupted drive before slowly forming mud puddles, big rocks, and tree branches', () => {
    let sim = createSimulationState(4096, heightfield, 1, layout);
    const locked = new Map<string, AdaptedCueAnchor>();
    let v = createInitialRoadWatchState(heightfield, layout, context);

    // First 19.5 seconds: completely clear road, no obstacles, no early braking
    for (let i = 0; i < 390; i++) {
      sim = stepSimulationState(sim, 0.05, false);
      const adapted = adaptSimulationEventsForRoadWatch(sim, v.routeDistance, heightfield, locked, layout);
      v = stepRoadWatchAssisted(v, 28, 0.05, heightfield, context, adapted.landslide, adapted.events, 4096);
      expect(adapted.landslide.roadDamage.blocked).toBe(false);
      expect(adapted.landslide.roadDamage.mudCoverage).toBe(0);
      expect(adapted.landslide.roadDamage.debrisObstruction).toBe(0);
      expect(adapted.landslide.roadDamage.fallenTreeObstruction).toBe(0);
      expect(v.roadCondition).toBe('clear');
      expect(v.assistedHaltedForHazard).toBe(false);
    }
    expect(v.routeDistance).toBeGreaterThan(140);

    // Continue through t = 45 s: mud puddles appear first, then big rocks and tree branches ramp in
    let sawMudBeforeDebris = false;
    let sawBigRocksAndBranches = false;
    for (let i = 0; i < 510; i++) {
      sim = stepSimulationState(sim, 0.05, false);
      const adapted = adaptSimulationEventsForRoadWatch(sim, v.routeDistance, heightfield, locked, layout);
      v = stepRoadWatchAssisted(v, 28, 0.05, heightfield, context, adapted.landslide, adapted.events, 4096);
      const rd = adapted.landslide.roadDamage;
      if (rd.mudCoverage > 0.05 && rd.debrisObstruction === 0) {
        sawMudBeforeDebris = true;
      }
      const obs = evaluateActiveRoadObstacles(adapted.landslide, adapted.events, heightfield, context.roadSpline, 4096, layout);
      if (obs.some((o) => o.kind === 'rubble-mound') && obs.some((o) => o.kind === 'tree-branch')) {
        sawBigRocksAndBranches = true;
      }
    }

    expect(sawMudBeforeDebris).toBe(true);
    expect(sawBigRocksAndBranches).toBe(true);
    expect(v.assistedHaltedForHazard).toBe(true);
    expect(v.speed).toBe(0);
  });

  it('allows driving manually and via Kachha Escape onto pre-landslide and settlement kachha roads', () => {
    // 1. Pre-landslide kachha cutoff at (-78, -20): Manual steer south off W2-W2b onto kachha track
    const preSample = sampleRoadSplineAtDistance(146, context);
    let manualPre = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: -78,
      y: preSample.y + 0.16,
      z: -19,
      yaw: 0.24, // steering S-SE along kachha-pre-landslide-escape
      speed: 5,
      routeDistance: 146,
    };

    for (let i = 0; i < 60; i++) {
      manualPre = stepRoadWatchVehicle(
        manualPre,
        { throttle: true, brakeReverse: false, steerLeft: false, steerRight: false, handbrake: false },
        0.05,
        heightfield,
        context,
      );
    }
    expect(manualPre.z).toBeGreaterThan(-5);
    expect(manualPre.onKachhaTrack).toBe(true);
    expect(manualPre.activeKachhaTrackId).toBe('kachha-pre-landslide-escape');
    const gy = sampleTerrainHeight(heightfield, manualPre.x, manualPre.z);
    expect(manualPre.y).toBeGreaterThanOrEqual(gy + 0.04);

    // 2. Guided Kachha Escape from upstream diverts cleanly before W3-W5 landslide
    const upstreamSample = sampleRoadSplineAtDistance(132, context);
    let escapePre = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: upstreamSample.x,
      y: upstreamSample.y + 0.16,
      z: upstreamSample.z,
      yaw: upstreamSample.yaw,
      speed: 5,
      routeDistance: 132,
    };
    let enteredPreKachha = false;
    for (let i = 0; i < 160; i++) {
      escapePre = stepRoadWatchKachhaEscape(escapePre, 0.05, heightfield, context);
      if (escapePre.onKachhaTrack) enteredPreKachha = true;
    }
    expect(enteredPreKachha).toBe(true);
    expect(escapePre.z).toBeGreaterThan(-5);
  });

  it('breaks Lower-Valley Bridge ahead of approaching vehicle, warns driver, halts Assisted & Manual, and allows W9 kachha escape', () => {
    let sim = createSimulationState(2077, heightfield, 1, layout);
    const locked = new Map<string, AdaptedCueAnchor>();

    // Spawn approaching settlement/W9 corridor at arc = 515 m (121 m upstream of bridge at 636.5 m)
    const startSample = sampleRoadSplineAtDistance(515, context);
    let v = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: startSample.x,
      y: startSample.y + 0.16,
      z: startSample.z,
      yaw: startSample.yaw,
      speed: 5.5,
      routeDistance: 515,
    };

    let sawCrackingBeforeCollapse = false;
    let sawCollapseAheadOfCar = false;
    let sawSlowdownWarning = false;

    for (let i = 0; i < 720; i++) {
      sim = stepSimulationState(sim, 0.05, false);
      const adapted = adaptSimulationEventsForRoadWatch(sim, v.routeDistance, heightfield, locked, layout);
      v = stepRoadWatchAssisted(v, 24, 0.05, heightfield, context, adapted.landslide, adapted.events, 2077);

      const bf = adapted.landslide.bridgeFailure;
      if (bf.status === 'cracking' && bf.breakingAudioActive) {
        sawCrackingBeforeCollapse = true;
        const warn = evaluateActiveSpatialDangerWarning('road-watch', v.x, v.z, v.routeDistance, adapted);
        if (warn?.headline.includes('SLOW DOWN')) sawSlowdownWarning = true;
      }
      if (bf.status === 'collapsed' && v.routeDistance < 622) {
        sawCollapseAheadOfCar = true;
      }
    }

    expect(sawCrackingBeforeCollapse).toBe(true);
    expect(sawSlowdownWarning).toBe(true);
    expect(sawCollapseAheadOfCar).toBe(true);
    expect(v.assistedHaltedForHazard).toBe(true);
    expect(v.routeDistance).toBeLessThan(623);

    // Ensure zero falling trees / boulders / events are spawned in the bridge/opposite area after collapse
    const postCollapseSim = adaptSimulationEventsForRoadWatch(sim, v.routeDistance, heightfield, locked, layout);
    const activeNearBridge = postCollapseSim.events.filter(
      (e) => (e.status === 'active' || e.status === 'completed') && (e.location.z >= 95 || (e.roadRouteMeters ?? 0) >= 460),
    );
    expect(activeNearBridge).toHaveLength(0);
    const postObs = evaluateActiveRoadObstacles(
      postCollapseSim.landslide,
      postCollapseSim.events,
      heightfield,
      context.roadSpline,
      2077,
      layout,
    );
    expect(postObs.some((o) => o.kind === 'fallen-tree' || o.kind === 'tree-branch')).toBe(false);

    // Manual mode also cannot cross the collapsed bridge
    const collapsedSim = adaptSimulationEventsForRoadWatch(sim, v.routeDistance, heightfield, locked, layout);
    let manualAtBridge = { ...v, speed: 12 };
    for (let i = 0; i < 80; i++) {
      manualAtBridge = stepRoadWatchVehicle(
        manualAtBridge,
        { throttle: true, brakeReverse: false, steerLeft: false, steerRight: false, handbrake: false },
        0.05,
        heightfield,
        context,
        collapsedSim.landslide,
        collapsedSim.events,
        2077,
      );
    }
    expect(manualAtBridge.routeDistance).toBeLessThan(626);
    expect(manualAtBridge.speed).toBe(0);

    // Guided Kachha Escape from near W9 (565 m) diverts East through Settlement Village Lane toward Area B
    const w9Approach = sampleRoadSplineAtDistance(565, context);
    let escapeVillage = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: w9Approach.x,
      y: w9Approach.y + 0.16,
      z: w9Approach.z,
      yaw: w9Approach.yaw,
      speed: 5,
      routeDistance: 565,
    };
    for (let i = 0; i < 320; i++) {
      escapeVillage = stepRoadWatchKachhaEscape(escapeVillage, 0.05, heightfield, context);
    }
    expect(escapeVillage.onKachhaTrack).toBe(true);
    expect(escapeVillage.x).toBeGreaterThan(45);
  });

  it('triggers road-watch failure banner state when trapped in landslide/blockage or timed out, and victory when taking alternate Kachha route', () => {
    // 1. Trapped/struck inside active hazard zone >= 2.2s -> failed ('struck')
    const sim = stepSim(1042, 42);
    let struckOutcome = createInitialRoadWatchOutcome();
    const trappedState = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      insideHazardZone: true,
      speed: 0,
    };
    for (let i = 0; i < 50; i++) {
      struckOutcome = evaluateRoadWatchOutcome(struckOutcome, trappedState, sim.landslide, 0.05, layout);
    }
    expect(struckOutcome.failed).toBe(true);
    expect(struckOutcome.failureReason).toBe('struck');

    // 2. Stalled on blocked highway past 40s without diverting -> failed ('timeout')
    let timeoutOutcome = createInitialRoadWatchOutcome();
    const haltedState = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      assistedHaltedForHazard: true,
      blockedAhead: true,
      insideHazardZone: false,
      speed: 0,
    };
    for (let i = 0; i < 820; i++) {
      timeoutOutcome = evaluateRoadWatchOutcome(timeoutOutcome, haltedState, sim.landslide, 0.05, layout);
    }
    expect(timeoutOutcome.failed).toBe(true);
    expect(timeoutOutcome.failureReason).toBe('timeout');

    // 3. Taking alternate Kachha Escape route from near W9 (565 m) to Area B -> succeeded
    const w9Approach = sampleRoadSplineAtDistance(565, context);
    let escapeVehicle = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: w9Approach.x,
      y: w9Approach.y + 0.16,
      z: w9Approach.z,
      yaw: w9Approach.yaw,
      speed: 5,
      routeDistance: 565,
    };
    let successOutcome = createInitialRoadWatchOutcome();
    for (let i = 0; i < 1150; i++) {
      escapeVehicle = stepRoadWatchKachhaEscape(escapeVehicle, 0.05, heightfield, context);
      successOutcome = evaluateRoadWatchOutcome(successOutcome, escapeVehicle, sim.landslide, 0.05, layout);
    }
    expect(successOutcome.failed).toBe(false);
    expect(successOutcome.succeeded).toBe(true);
    expect(successOutcome.succeededRouteName).toBeTruthy();
  });
});
