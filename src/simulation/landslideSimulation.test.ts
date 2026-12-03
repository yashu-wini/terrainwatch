import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import { generateEnvironmentPlacements } from '../environment';
import {
  buildSlopeWatchEnvironment,
  createInitialRoadWatchState,
  createRoadWatchContext,
  sampleRoadSplineAtDistance,
  stepRoadWatchAssisted,
  stepRoadWatchVehicle,
  stepSlopeWatchPlayer,
  type SlopeWatchState,
} from '../gameplay';
import { evaluateLocalGroundInstability, projectPointOntoFailureZone } from '../hazards';
import { createTerrainHeightfield, sampleTerrainHeight } from '../terrain/terrainGrid';
import {
  createSimulationState,
  evaluateCandidateShelters,
  stepSimulationState,
  type LandslidePhase,
  type SimulationState,
} from './index';

const layout = DEFAULT_WORLD_LAYOUT;
const heightfield = createTerrainHeightfield(layout);

function advanceSimulation(
  initial: SimulationState,
  seconds: number,
  stepSec = 0.1,
): SimulationState {
  let sim = initial;
  const steps = Math.round(seconds / stepSec);
  for (let i = 0; i < steps; i++) {
    sim = stepSimulationState(sim, stepSec, false);
  }
  return sim;
}

describe('Task 4 Modular Landslide Simulation & Gameplay Consequences', () => {
  it('progresses sequentially through all 6 landslide phases within the 45-60s demonstration window', () => {
    let sim = createSimulationState(4096, heightfield);
    expect(sim.landslideTriggered).toBe(false);
    expect(sim.landslide.phase).toBe('monitoring');

    const observedPhases = new Set<LandslidePhase>([sim.landslide.phase]);
    for (let i = 0; i < 650; i++) {
      sim = stepSimulationState(sim, 0.1, false);
      observedPhases.add(sim.landslide.phase);
    }

    expect(observedPhases.has('pre-failure-escalation')).toBe(true);
    expect(observedPhases.has('initial-detachment')).toBe(true);
    expect(observedPhases.has('main-movement')).toBe(true);
    expect(observedPhases.has('debris-flow-propagation')).toBe(true);
    expect(observedPhases.has('road-drainage-consequences')).toBe(true);
    expect(observedPhases.has('stabilization-aftermath')).toBe(true);
    expect(sim.landslideTriggered).toBe(true);
    expect(sim.landslide.scarpSeparation).toBe(1);
    expect(sim.landslide.massDisplacement).toBe(1);
    expect(sim.landslide.debrisProgress).toBe(1);
  });

  it('produces identical failure location and progression for the same seed and varied failure zones across seeds', () => {
    const a1 = advanceSimulation(createSimulationState(1042, heightfield), 48);
    const a2 = advanceSimulation(createSimulationState(1042, heightfield), 48);
    const b1 = advanceSimulation(createSimulationState(2077, heightfield), 48);

    expect(a1.landslide.failureZone).toEqual(a2.landslide.failureZone);
    expect(a1.landslide.phase).toBe(a2.landslide.phase);
    expect(a1.landslide.roadDamage.blocked).toBe(a2.landslide.roadDamage.blocked);

    expect(a1.landslide.failureZone.crownX).not.toBeCloseTo(b1.landslide.failureZone.crownX, 2);

    // Bounded within Region 1 exposed scarp face
    for (const s of [a1, b1]) {
      expect(s.landslide.failureZone.crownX).toBeGreaterThanOrEqual(
        layout.regions.exposedScarpFace.minX,
      );
      expect(s.landslide.failureZone.crownX).toBeLessThanOrEqual(
        layout.regions.exposedScarpFace.maxX,
      );
      expect(s.landslide.failureZone.crownZ).toBeGreaterThanOrEqual(
        layout.regions.exposedScarpFace.minZ,
      );
      expect(s.landslide.failureZone.crownZ).toBeLessThanOrEqual(
        layout.regions.exposedScarpFace.maxZ,
      );
    }
  });

  it('localizes terrain failure and tree impact to the failure corridor while leaving overlook, Monitoring Ridge and settlement intact', () => {
    const sim = advanceSimulation(createSimulationState(4096, heightfield), 44);
    const { failureZone } = sim.landslide;

    const spawnLocal = evaluateLocalGroundInstability(
      layout.spawns.slopeWatch.x,
      layout.spawns.slopeWatch.z,
      sim.landslide,
    );
    expect(spawnLocal.onMovingGround).toBe(false);
    expect(spawnLocal.proximityFactor).toBeLessThan(0.15);

    const ridgeLocal = evaluateLocalGroundInstability(-132, -118, sim.landslide);
    expect(ridgeLocal.onMovingGround).toBe(false);
    expect(ridgeLocal.proximityFactor).toBe(0);

    const settlementLocal = evaluateLocalGroundInstability(
      layout.landmarks.settlementAnchor.x,
      layout.landmarks.settlementAnchor.z,
      sim.landslide,
    );
    expect(settlementLocal.onMovingGround).toBe(false);

    const scarpLocal = evaluateLocalGroundInstability(
      failureZone.midX,
      failureZone.midZ,
      sim.landslide,
    );
    expect(scarpLocal.onMovingGround).toBe(true);
    expect(scarpLocal.slideIntensity).toBeGreaterThan(0.5);

    const placements = generateEnvironmentPlacements(heightfield, layout);
    const affectedTall = placements.tallTrees.filter(
      (t) => projectPointOntoFailureZone(t.x, t.z, failureZone).insideRunoutCorridor,
    );
    expect(affectedTall.length).toBeGreaterThan(0);
    expect(affectedTall.length).toBeLessThan(placements.tallTrees.length * 0.25);
  });

  it('models localized culvert overflow near W4 and muddy stream rise without overflowing western tributary', () => {
    const sim = advanceSimulation(createSimulationState(4096, heightfield), 48);
    const hyd = sim.landslide.hydrology;

    expect(hyd.mainSlopeGully.sedimentLoad).toBeGreaterThan(0.55);
    expect(hyd.mainSlopeGully.overflowFactor).toBeGreaterThan(0.35);
    expect(hyd.downstreamRavineAndValley.flowSpeedMultiplier).toBeGreaterThan(1.4);
    expect(hyd.westernTributary.overflowFactor).toBe(0);
    expect(sim.landslide.roadDamage.culvertOverflowOnRoad).toBeGreaterThan(0.35);
    expect(sim.landslide.roadDamage.blocked).toBe(true);
  });

  it('validates Candidate Higher Ground Areas and identifies safe evacuation shelter outside hazard and runout paths', () => {
    const sim = createSimulationState(4096, heightfield);
    const evalResult = evaluateCandidateShelters(heightfield, sim.landslide.failureZone, layout);

    expect(evalResult.evaluations.length).toBe(2);
    expect(evalResult.recommended.validatedSafe).toBe(true);
    expect(evalResult.recommended.distFromFailureZoneMeters).toBeGreaterThan(90);
    expect(evalResult.recommended.distFromDrainageChannelMeters).toBeGreaterThan(45);
  });

  it('applies footing slip and caught failure in Slope Watch while allowing safe shelter completion', () => {
    const placements = generateEnvironmentPlacements(heightfield, layout);
    const env = buildSlopeWatchEnvironment(placements, heightfield);
    // Advance to t=39s during active main-movement / debris-flow-propagation
    const sim = advanceSimulation(createSimulationState(4096, heightfield), 39);
    const zone = sim.landslide.failureZone;

    // Standing inside moving failure runout pulls player downslope and marks sliding -> caught
    const slopeY = sampleTerrainHeight(heightfield, zone.midX, zone.midZ);
    let caughtPlayer: SlopeWatchState = {
      x: zone.midX,
      y: slopeY + 1.7,
      z: zone.midZ,
      yaw: 0,
      pitch: 0,
      insideHouse: false,
      hazardExposureSeconds: 0,
      hazardStatus: 'safe',
    };
    const startZ = caughtPlayer.z;
    for (let i = 0; i < 60; i++) {
      caughtPlayer = stepSlopeWatchPlayer(
        caughtPlayer,
        { forward: 0, strafe: 0, sprint: false },
        0.05,
        heightfield,
        env,
        layout,
        sim.landslide,
      );
    }
    expect(caughtPlayer.z).toBeGreaterThan(startZ); // Slid downslope toward +Z
    expect(caughtPlayer.hazardStatus).toBe('caught');

    // Reaching designated Candidate Shelter A marks player as sheltered
    const shelter = layout.candidateAreas.find((a) => a.id === sim.landslide.recommendedShelterId)!;
    const shelterY = sampleTerrainHeight(heightfield, shelter.center.x, shelter.center.z);
    const safePlayer = stepSlopeWatchPlayer(
      {
        x: shelter.center.x,
        y: shelterY + 1.7,
        z: shelter.center.z,
        yaw: 0,
        pitch: 0,
        insideHouse: false,
      },
      { forward: 0, strafe: 0, sprint: false },
      0.05,
      heightfield,
      env,
      layout,
      sim.landslide,
    );
    expect(safePlayer.hazardStatus).toBe('sheltered');
  });

  it('reduces vehicle traction on muddy road, blocks driving through debris, and halts Assisted Driving ahead of blockage', () => {
    const context = createRoadWatchContext(layout);
    const sim = advanceSimulation(createSimulationState(4096, heightfield), 48);
    const rd = sim.landslide.roadDamage;
    expect(rd.blocked).toBe(true);

    // Place vehicle just upstream of the blocked W3–W5 debris zone in Assisted Driving
    const approachArc = Math.max(0, rd.safeStopRouteMeters - 22);
    const sample = sampleRoadSplineAtDistance(approachArc, context);
    let assisted = {
      ...createInitialRoadWatchState(heightfield, layout, context),
      x: sample.x,
      y: sample.y + 0.16,
      z: sample.z,
      yaw: sample.yaw,
      speed: 7,
      routeDistance: approachArc,
    };

    for (let i = 0; i < 260; i++) {
      assisted = stepRoadWatchAssisted(assisted, 20, 0.05, heightfield, context, sim.landslide);
    }

    expect(assisted.assistedHaltedForHazard).toBe(true);
    expect(assisted.speed).toBe(0);
    expect(assisted.routeDistance).toBeLessThanOrEqual(rd.blockedRouteStartMeters);

    // Also verify starting from W0 at t=0 catches the blockage around t=38-45s instead of finishing W10 early
    let fullSim = createSimulationState(1042, heightfield);
    let fullRunVehicle = createInitialRoadWatchState(heightfield, layout, context);
    for (let i = 0; i < 1100; i++) {
      fullSim = stepSimulationState(fullSim, 0.05, false);
      fullRunVehicle = stepRoadWatchAssisted(
        fullRunVehicle,
        20,
        0.05,
        heightfield,
        context,
        fullSim.landslide,
      );
    }
    expect(fullRunVehicle.routeCompleted).toBe(false);
    expect(fullRunVehicle.assistedHaltedForHazard).toBe(true);
    expect(fullRunVehicle.speed).toBe(0);
    expect(fullRunVehicle.routeDistance).toBeLessThanOrEqual(fullSim.landslide.roadDamage.blockedRouteStartMeters);

    // Manual driving cannot pass through the impassable road debris barrier at full throttle
    let manual = {
      ...assisted,
      speed: 19,
      routeDistance: rd.blockedRouteStartMeters - 5.0,
    };
    const beforeBlockSample = sampleRoadSplineAtDistance(manual.routeDistance, context);
    manual = { ...manual, x: beforeBlockSample.x, z: beforeBlockSample.z, yaw: beforeBlockSample.yaw };

    for (let i = 0; i < 60; i++) {
      manual = stepRoadWatchVehicle(
        manual,
        { throttle: true, brakeReverse: false, steerLeft: false, steerRight: false, handbrake: false },
        0.05,
        heightfield,
        context,
        sim.landslide,
      );
    }
    expect(manual.routeDistance).toBeLessThanOrEqual(rd.blockedRouteStartMeters - 1.5);
    expect(manual.speed).toBe(0);
    expect(manual.roadCondition).toBe('blocked');

    // Verify full runs across 1042, 2077, 4096, 777, 7777: road stays open early, then Assisted 28 km/h stops ahead of debris
    for (const seed of [1042, 2077, 4096, 777, 7777]) {
      let s = createSimulationState(seed, heightfield);
      expect(s.landslide.roadDamage.blocked).toBe(false);
      expect(s.landslide.roadDamage.debrisObstruction).toBe(0);
      let v = createInitialRoadWatchState(heightfield, layout, context);
      let prevArc = v.routeDistance;
      for (let i = 0; i < 1200; i++) {
        s = stepSimulationState(s, 0.05, false);
        if (s.elapsedSeconds < 20) {
          expect(s.landslide.roadDamage.blocked).toBe(false);
        }
        v = stepRoadWatchAssisted(v, 28, 0.05, heightfield, context, s.landslide);
        // Never teleport backwards
        expect(v.routeDistance).toBeGreaterThanOrEqual(prevArc - 0.01);
        prevArc = v.routeDistance;
      }
      expect(v.assistedHaltedForHazard).toBe(true);
      expect(v.speed).toBe(0);
      expect(v.routeDistance).toBeLessThanOrEqual(s.landslide.roadDamage.blockedRouteStartMeters);
    }
  });

  it('resets landslide phase, active modules, and road blockage cleanly on controlled restart', () => {
    const progressed = advanceSimulation(createSimulationState(4096, heightfield), 48);
    expect(progressed.landslideTriggered).toBe(true);
    expect(progressed.landslide.roadDamage.blocked).toBe(true);

    const restarted = createSimulationState(4096, heightfield);
    expect(restarted.landslideTriggered).toBe(false);
    expect(restarted.landslide.phase).toBe('monitoring');
    expect(restarted.landslide.roadDamage.blocked).toBe(false);
    expect(restarted.landslide.activeModules.terrainFailure).toBe(false);
  });
});
