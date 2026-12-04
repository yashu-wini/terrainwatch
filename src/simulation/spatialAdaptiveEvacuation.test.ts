import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import { generateEnvironmentPlacements } from '../environment';
import {
  buildSlopeWatchEnvironment,
  createInitialRoadWatchState,
  createInitialSlopeWatchState,
  createRoadWatchContext,
  evaluateSlopeTerrainFeedback,
  stepRoadWatchAssisted,
  stepSlopeWatchPlayer,
} from '../gameplay';
import { createTerrainHeightfield, sampleTerrainSlopeDegrees } from '../terrain/terrainGrid';
import { sampleCentripetalCatmullRom } from '../terrain/mathHelpers';
import {
  buildConformingPuddleGeometry,
  buildConformingStreamRibbonGeometry,
  sampleGroundOrRoadSurfaceY,
} from '../hazards/mudStreamUtils';
import {
  GSI_AUTHORITY_NOTE,
  adaptSimulationEventsForObserver,
  adaptSimulationEventsForRoadWatch,
  computeClosestActiveEventDistance,
  computeRelativeEvacuationBearing,
  createSimulationState,
  evaluateActiveSpatialDangerWarning,
  evaluateEvacuationGuidance,
  stepSimulationState,
  type AdaptedCueAnchor,
} from './index';

const layout = DEFAULT_WORLD_LAYOUT;
const heightfield = createTerrainHeightfield(layout);
const placements = generateEnvironmentPlacements(heightfield, layout);
const slopeEnv = buildSlopeWatchEnvironment(placements, heightfield);
const roadCtx = createRoadWatchContext(layout);

describe('Spatially Adaptive Landslide Experience, Terrain Feedback & GSI Evacuation', () => {
  it('activates all 4 seed-specific disaster beats and full landslide progression across seeds 1042, 2077, 4096, 1, 777, and 7777 without cancellation', () => {
    const planSignatures = new Set<string>();
    for (const seed of [1042, 2077, 4096, 1, 777, 7777]) {
      let sim = createSimulationState(seed, heightfield, 1, layout);
      let vehicle = createInitialRoadWatchState(heightfield, layout, roadCtx);
      const roadLocked = new Map<string, AdaptedCueAnchor>();
      let adaptedRoadSim = sim;

      for (let i = 0; i < 620; i++) {
        sim = stepSimulationState(sim, 0.1, false);
        adaptedRoadSim = adaptSimulationEventsForRoadWatch(
          sim,
          vehicle.routeDistance,
          heightfield,
          roadLocked,
          layout,
        );
        vehicle = stepRoadWatchAssisted(
          vehicle,
          20,
          0.05,
          heightfield,
          roadCtx,
          adaptedRoadSim.landslide,
        );
        vehicle = stepRoadWatchAssisted(
          vehicle,
          20,
          0.05,
          heightfield,
          roadCtx,
          adaptedRoadSim.landslide,
        );
      }

      const cancelled = adaptedRoadSim.events.filter((e) => e.status === 'cancelled');
      const activated = adaptedRoadSim.events.filter(
        (e) => e.status === 'active' || e.status === 'completed',
      );

      expect(cancelled.length).toBe(0);
      expect(adaptedRoadSim.events).toHaveLength(4);
      expect(activated.length).toBe(4);
      expect(activated.some((e) => e.beatKind === 'main-landslide')).toBe(true);
      expect(sim.landslideTriggered).toBe(true);
      expect(adaptedRoadSim.landslide.roadDamage.blocked).toBe(true);
      expect(vehicle.assistedHaltedForHazard).toBe(true);
      expect(vehicle.routeCompleted).toBe(false);

      planSignatures.add(
        adaptedRoadSim.events
          .map((e) => `${e.beatKind}@${e.scheduledTimeSec}:${e.roadRouteMeters}`)
          .join('|'),
      );
    }
    expect(planSignatures.size).toBe(6);
  });

  it('places all 4 Slope Watch beats ahead in FOV without coordinate stacking across 15 seeds and triggers spatial danger warnings', () => {
    const testSeeds = [1042, 2077, 4096, 1, 42, 100, 333, 512, 777, 1337, 2026, 3141, 5555, 7777, 9001];
    const player = createInitialSlopeWatchState(heightfield, layout);
    const fwdX = -Math.sin(player.yaw);
    const fwdZ = -Math.cos(player.yaw);
    const crownByProfile = new Map<string, number[]>();

    for (const seed of testSeeds) {
      let sim = createSimulationState(seed, heightfield, 1, layout);
      const locked = new Map<string, AdaptedCueAnchor>();
      let adaptedSim = sim;

      for (let i = 0; i < 650; i++) {
        sim = stepSimulationState(sim, 0.1, false);
        adaptedSim = adaptSimulationEventsForObserver(
          sim,
          player.x,
          player.z,
          heightfield,
          locked,
          layout,
          player.yaw,
        );
      }

      const activeOrDone = adaptedSim.events.filter(
        (e) => e.status === 'active' || e.status === 'completed',
      );
      expect(adaptedSim.events).toHaveLength(4);
      expect(activeOrDone).toHaveLength(4);
      expect(adaptedSim.events.filter((e) => e.status === 'cancelled')).toHaveLength(0);
      expect(activeOrDone.some((e) => e.beatKind === 'main-landslide')).toBe(true);
      expect(sim.landslideTriggered).toBe(true);

      // Every beat sits ahead in the forward hemisphere and localized beats do not stack
      const localizedAdapted = activeOrDone.filter(
        (e) => e.spatiallyAdapted && e.beatKind !== 'main-landslide',
      );
      for (let i = 0; i < localizedAdapted.length; i++) {
        const dx = localizedAdapted[i].location.x - player.x;
        const dz = localizedAdapted[i].location.z - player.z;
        const dist = Math.hypot(dx, dz);
        const dot = (dx * fwdX + dz * fwdZ) / Math.max(1e-4, dist);
        expect(dot).toBeGreaterThan(0);

        for (let j = i + 1; j < localizedAdapted.length; j++) {
          const d = Math.hypot(
            localizedAdapted[i].location.x - localizedAdapted[j].location.x,
            localizedAdapted[i].location.z - localizedAdapted[j].location.z,
          );
          expect(d).toBeGreaterThanOrEqual(3.4);
        }
      }

      // Danger warning fires when standing near/approaching an active beat
      const firstBeat = activeOrDone[0];
      const warn = evaluateActiveSpatialDangerWarning(
        'slope-watch',
        firstBeat.location.x - 4,
        firstBeat.location.z + 4,
        0,
        adaptedSim,
      );
      expect(warn?.active).toBe(true);

      const list = crownByProfile.get(sim.signature) ?? [];
      list.push(sim.landslide.failureZone.crownX);
      crownByProfile.set(sim.signature, list);
    }

    const sparseCrowns = crownByProfile.get('sparse-warning') ?? [];
    const intenseCrowns = crownByProfile.get('intense-squall') ?? [];
    expect(Math.max(...sparseCrowns)).toBeGreaterThan(Math.min(...intenseCrowns));

    // Verify conforming muddy stream ribbon & puddle hug sloped W4 road surface closely without floating
    const roadSpline = sampleCentripetalCatmullRom(layout.road.waypoints, 48);
    const streamGeom = buildConformingStreamRibbonGeometry({
      start: { x: 11, z: -41.5 },
      end: { x: 13.5, z: -32.0 },
      halfWidthStart: 1.4,
      halfWidthEnd: 2.1,
      heightfield,
      roadSpline,
    });
    const pos = streamGeom.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const surfY = sampleGroundOrRoadSurfaceY(vx, vz, heightfield, roadSpline);
      expect(vy - surfY).toBeGreaterThanOrEqual(0.01);
      expect(vy - surfY).toBeLessThanOrEqual(0.06);
    }
    streamGeom.dispose();

    const puddleGeom = buildConformingPuddleGeometry(11.2, -36.8, 5.5, heightfield, roadSpline);
    const pPos = puddleGeom.getAttribute('position');
    for (let i = 0; i < pPos.count; i++) {
      const vx = pPos.getX(i);
      const vy = pPos.getY(i);
      const vz = pPos.getZ(i);
      const surfY = sampleGroundOrRoadSurfaceY(vx, vz, heightfield, roadSpline);
      expect(vy - surfY).toBeGreaterThanOrEqual(0.01);
      expect(vy - surfY).toBeLessThanOrEqual(0.06);
    }
    puddleGeom.dispose();
  });

  it('adapts nearby warning cues onto physically plausible sloping terrain within observation proximity and does not fabricate hazards in safe shelter plateaus', () => {
    let sim = createSimulationState(1042, heightfield, 1, layout);
    for (let i = 0; i < 240; i++) {
      sim = stepSimulationState(sim, 0.1, false);
    }

    const player = createInitialSlopeWatchState(heightfield, layout); // (-40, 40.6, -26)
    const locked = new Map<string, AdaptedCueAnchor>();
    const adapted = adaptSimulationEventsForObserver(
      sim,
      player.x,
      player.z,
      heightfield,
      locked,
      layout,
    );

    const adaptedCues = adapted.events.filter((e) => e.spatiallyAdapted);
    expect(adaptedCues.length).toBeGreaterThanOrEqual(2);

    const minDist = computeClosestActiveEventDistance(adapted.events, player.x, player.z);
    expect(minDist).not.toBeNull();
    expect(minDist!).toBeGreaterThanOrEqual(7.0);
    expect(minDist!).toBeLessThanOrEqual(16.0);

    for (const evt of adaptedCues) {
      const slopeDeg = sampleTerrainSlopeDegrees(heightfield, evt.location.x, evt.location.z);
      if (evt.category === 'ground-deformation' || evt.category === 'vegetation-rock') {
        expect(slopeDeg).toBeGreaterThanOrEqual(12);
      }
      expect(Math.hypot(evt.location.x - player.x, evt.location.z - player.z)).toBeGreaterThanOrEqual(7.0);
    }

    // Inside flat safe Candidate Area A (-160, 35), no artificial slope failure cues should be fabricated there
    const areaA = layout.candidateAreas[0];
    const safeLocked = new Map<string, AdaptedCueAnchor>();
    const safeAdapted = adaptSimulationEventsForObserver(
      sim,
      areaA.center.x,
      areaA.center.z,
      heightfield,
      safeLocked,
      layout,
    );
    expect(safeAdapted.events.some((e) => e.spatiallyAdapted)).toBe(false);
  });

  it('applies terrain-dependent movement resistance across stable, wet-muddy, unstable, and moving-debris surfaces', () => {
    let sim = createSimulationState(4096, heightfield, 1, layout);
    for (let i = 0; i < 380; i++) {
      sim = stepSimulationState(sim, 0.1, false);
    }

    const areaA = layout.candidateAreas[0];
    const stableFb = evaluateSlopeTerrainFeedback(
      areaA.center.x,
      areaA.center.z,
      false,
      heightfield,
      undefined,
      undefined,
      undefined,
    );
    expect(stableFb.terrainFootState).toBe('stable');
    expect(stableFb.speedMultiplier).toBe(1);

    // Wet sloping ground at t = 14s (soilWetnessIndex >= 0.36) -> wet-muddy drag
    const earlySim = (() => {
      let s = createSimulationState(4096, heightfield, 1, layout);
      for (let i = 0; i < 140; i++) s = stepSimulationState(s, 0.1, false);
      return s;
    })();
    const mudFb = evaluateSlopeTerrainFeedback(
      16,
      -64,
      false,
      heightfield,
      undefined,
      earlySim.rainfall,
      earlySim.events,
    );
    expect(mudFb.terrainFootState).toBe('wet-muddy');
    expect(mudFb.speedMultiplier).toBeLessThan(0.92);
    expect(mudFb.speedMultiplier).toBeGreaterThan(0.65);

    // Near failure zone edge / active instability -> unstable tremor + slight slip resistance
    const zone = sim.landslide.failureZone;
    const unstableFb = evaluateSlopeTerrainFeedback(
      zone.toeX + zone.halfWidthMeters + 4,
      zone.toeZ,
      false,
      heightfield,
      sim.landslide,
      sim.rainfall,
      sim.events,
    );
    expect(unstableFb.terrainFootState).toBe('unstable');
    expect(unstableFb.vibrationIntensity).toBeGreaterThanOrEqual(0.2);

    // Inside moving debris mass -> moving-debris strong resistance + slip + vibration
    const debrisFb = evaluateSlopeTerrainFeedback(
      zone.midX,
      zone.midZ,
      false,
      heightfield,
      sim.landslide,
      sim.rainfall,
      sim.events,
    );
    expect(debrisFb.terrainFootState).toBe('moving-debris');
    expect(debrisFb.speedMultiplier).toBeLessThan(0.66);
    expect(debrisFb.vibrationIntensity).toBeGreaterThan(0.5);

    // Stepping player on wet muddy ground leaves player in control while moderating speed
    const playerStart = createInitialSlopeWatchState(heightfield, layout);
    const mudPlayer = stepSlopeWatchPlayer(
      playerStart,
      { forward: 1, strafe: 0, sprint: false },
      0.05,
      heightfield,
      slopeEnv,
      layout,
      sim.landslide,
      sim.rainfall,
      sim.events,
    );
    expect(mudPlayer.speedMultiplier).toBeDefined();
    expect(Math.hypot(mudPlayer.x - playerStart.x, mudPlayer.z - playerStart.z)).toBeGreaterThan(0.1);
  });

  it('evaluates GSI evacuation routes dynamically without crossing active slide/stream flow paths', () => {
    let sim = createSimulationState(1042, heightfield, 1, layout);
    for (let i = 0; i < 420; i++) {
      sim = stepSimulationState(sim, 0.1, false);
    }

    // West of W4 (-40, -26): Area A avoids hazard flow; Area B would require crossing active W4 debris/stream
    const westGuidance = evaluateEvacuationGuidance(
      -40,
      -26,
      false,
      heightfield,
      sim.landslide,
      layout,
    );
    expect(westGuidance.recommendedTarget).toBe('area-a');
    expect(westGuidance.routeStatus).toBe('safe-corridor');
    expect(westGuidance.authorityNote).toBe(GSI_AUTHORITY_NOTE);
    const areaBFromWest = westGuidance.candidateRoutes.find((r) => r.candidateId === 'area-b')!;
    expect(areaBFromWest.crossesHazardPath).toBe(true);

    // East of W5 (65, -25): Area B avoids hazard flow; Area A would cross active W4 blockage
    const eastGuidance = evaluateEvacuationGuidance(
      65,
      -25,
      false,
      heightfield,
      sim.landslide,
      layout,
    );
    expect(eastGuidance.recommendedTarget).toBe('area-b');
    const areaAFromEast = eastGuidance.candidateRoutes.find((r) => r.candidateId === 'area-a')!;
    expect(areaAFromEast.crossesHazardPath).toBe(true);

    // Inside active failure runout -> warns DANGER entering-flow-path
    const insideFlowGuidance = evaluateEvacuationGuidance(
      sim.landslide.failureZone.toeX,
      sim.landslide.failureZone.toeZ,
      false,
      heightfield,
      sim.landslide,
      layout,
    );
    expect(insideFlowGuidance.routeStatus).toBe('entering-flow-path');

    // Inside house when outside route crosses active flow -> indoor GSI protection guidance
    const indoorCutOffGuidance = evaluateEvacuationGuidance(
      sim.landslide.roadDamage.affectedCenterX,
      sim.landslide.roadDamage.affectedCenterZ,
      true,
      heightfield,
      sim.landslide,
      layout,
    );
    expect(indoorCutOffGuidance.recommendedTarget).toBe('shelter-in-place');
    expect(indoorCutOffGuidance.routeStatus).toBe('shelter-in-place-guidance');
    expect(indoorCutOffGuidance.targetPoint).toBeNull();
    expect(westGuidance.targetPoint).toEqual({
      x: layout.candidateAreas[0].center.x,
      z: layout.candidateAreas[0].center.z,
    });
    expect(westGuidance.actionInstruction).toContain('AREA-A');

    // Relative bearing checks (yaw = 0 faces North -Z)
    const ahead = computeRelativeEvacuationBearing(0, 0, 0, 0, -50);
    expect(ahead.arrowRotationDeg).toBe(0);
    expect(ahead.turnLabel).toBe('Go Straight Ahead');

    const right = computeRelativeEvacuationBearing(0, 0, 0, 50, 0);
    expect(right.arrowRotationDeg).toBe(90);
    expect(right.turnLabel).toBe('Turn Right');

    const left = computeRelativeEvacuationBearing(0, 0, 0, -50, 0);
    expect(left.arrowRotationDeg).toBe(-90);
    expect(left.turnLabel).toBe('Turn Left');

    const behind = computeRelativeEvacuationBearing(0, 0, 0, 0, 50);
    expect(Math.abs(behind.arrowRotationDeg)).toBe(180);
    expect(behind.turnLabel).toContain('Turn Around');
  });
});
