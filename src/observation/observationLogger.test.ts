import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import { generateEnvironmentPlacements } from '../environment';
import {
  buildSlopeWatchEnvironment,
  createInitialRoadWatchState,
  createInitialSlopeWatchState,
  createRoadWatchContext,
  stepRoadWatchAssisted,
  stepSlopeWatchPlayer,
} from '../gameplay';
import { createSimulationState, stepSimulationState } from '../simulation';
import { createTerrainHeightfield } from '../terrain/terrainGrid';
import {
  ObservationLogger,
  formatObservationLogCsv,
  formatObservationLogJson,
  formatObservationLogMarkdown,
} from './index';

const layout = DEFAULT_WORLD_LAYOUT;
const heightfield = createTerrainHeightfield(layout);

describe('Read-Only Movement and Disaster Event Observation Log', () => {
  it('records Slope Watch player movement positions, states, timestamps, and distance at sampling intervals and transitions', () => {
    const logger = new ObservationLogger({
      initialSeed: 4096,
      initialMode: 'slope-watch',
      sampleIntervalMs: 1250,
    });
    const placements = generateEnvironmentPlacements(heightfield, layout);
    const env = buildSlopeWatchEnvironment(placements, heightfield);
    let player = createInitialSlopeWatchState(heightfield, layout);

    // Step player walking for 3 seconds (simulated real-time ms ticks)
    for (let i = 0; i < 60; i++) {
      player = stepSlopeWatchPlayer(
        player,
        { forward: 1, strafe: 0, sprint: i >= 30 },
        0.05,
        heightfield,
        env,
        layout,
      );
      logger.observeSlopeFrame({
        x: player.x,
        y: player.y - 1.7,
        z: player.z,
        isMoving: true,
        sprint: i >= 30,
        insideHouse: player.insideHouse,
        hazardStatus: player.hazardStatus ?? 'safe',
        simElapsedSec: (i + 1) * 0.05,
        nowMs: i * 50,
      });
    }

    // Stop moving -> triggers transition immediately
    logger.observeSlopeFrame({
      x: player.x,
      y: player.y - 1.7,
      z: player.z,
      isMoving: false,
      sprint: false,
      insideHouse: false,
      hazardStatus: 'sheltered',
      simElapsedSec: 3.1,
      nowMs: 3050,
    });

    const snap = logger.getSnapshot();
    expect(snap.movementEntries.length).toBeGreaterThanOrEqual(4);
    expect(snap.movementEntries[0].mode).toBe('slope-watch');
    expect(snap.movementEntries[0].movementState).toBe('walking');
    expect(snap.movementEntries.some((e) => e.movementState === 'running')).toBe(true);
    expect(snap.movementEntries[snap.movementEntries.length - 1].movementState).toBe('sheltered');
    expect(snap.movementEntries[snap.movementEntries.length - 1].distanceTraveledMeters).toBeGreaterThan(15);
    expect(snap.movementEntries[snap.movementEntries.length - 1].x).toBeCloseTo(player.x, 1);
    expect(snap.movementEntries[snap.movementEntries.length - 1].z).toBeCloseTo(player.z, 1);
  });

  it('records Road Watch vehicle positions, speeds, route distance, and Assisted/Manual modes cleanly', () => {
    const logger = new ObservationLogger({
      initialSeed: 1042,
      initialMode: 'road-watch',
      sampleIntervalMs: 1200,
    });
    const context = createRoadWatchContext(layout);
    let vehicle = createInitialRoadWatchState(heightfield, layout, context);

    for (let i = 0; i < 60; i++) {
      vehicle = stepRoadWatchAssisted(vehicle, 40, 0.05, heightfield, context);
      logger.observeRoadFrame({
        x: vehicle.x,
        y: vehicle.y,
        z: vehicle.z,
        speedMps: vehicle.speed,
        routeDistanceMeters: vehicle.routeDistance,
        driveMode: 'assisted',
        roadCondition: vehicle.roadCondition ?? 'clear',
        blockedAhead: Boolean(vehicle.blockedAhead),
        assistedHaltedForHazard: Boolean(vehicle.assistedHaltedForHazard),
        routeCompleted: vehicle.routeCompleted,
        simElapsedSec: (i + 1) * 0.05,
        nowMs: i * 50,
      });
    }

    // Transition to stopped/manual triggers an immediate final position log entry
    logger.observeRoadFrame({
      x: vehicle.x,
      y: vehicle.y,
      z: vehicle.z,
      speedMps: 0,
      routeDistanceMeters: vehicle.routeDistance,
      driveMode: 'manual',
      roadCondition: vehicle.roadCondition ?? 'clear',
      blockedAhead: Boolean(vehicle.blockedAhead),
      assistedHaltedForHazard: Boolean(vehicle.assistedHaltedForHazard),
      routeCompleted: vehicle.routeCompleted,
      simElapsedSec: 3.05,
      nowMs: 3050,
    });

    const snap = logger.getSnapshot();
    expect(snap.movementEntries.length).toBeGreaterThanOrEqual(4);
    expect(
      snap.movementEntries.some(
        (e) => e.movementState === 'assisted-cruising' && (e.speedKmh ?? 0) > 20,
      ),
    ).toBe(true);
    const last = snap.movementEntries[snap.movementEntries.length - 1];
    expect(last.mode).toBe('road-watch');
    expect(last.driveMode).toBe('manual');
    expect(last.movementState).toBe('manual-stopped');
    expect(last.routeDistanceMeters).toBeGreaterThan(20);
    expect(last.x).toBeCloseTo(vehicle.x, 1);
    expect(last.z).toBeCloseTo(vehicle.z, 1);
  });

  it('logs disaster events at actual moving runtime coordinates and preserves timestamps and seeds', () => {
    const seed = 4096;
    const logger = new ObservationLogger({ initialSeed: seed, initialMode: 'slope-watch' });
    let sim = createSimulationState(seed, heightfield);

    for (let i = 0; i < 2350; i++) {
      sim = stepSimulationState(sim, 0.1, false);
      logger.observeSimulationState(sim, heightfield, layout);
    }

    const snap = logger.getSnapshot();
    expect(snap.seed).toBe(seed);
    expect(snap.disasterEntries.length).toBeGreaterThan(10);

    // Moving debris-flow events must advance downslope in Z along the runout path
    const debrisEntries = snap.disasterEntries.filter((e) => e.eventKey === 'debris-flow');
    expect(debrisEntries.length).toBeGreaterThanOrEqual(4);
    expect(debrisEntries[debrisEntries.length - 1].z).toBeGreaterThan(debrisEntries[0].z);
    expect(debrisEntries[0].startLocation).toBeDefined();
    expect(debrisEntries[0].endLocation).toBeDefined();

    // Moving slope mass must advance downslope across milestones
    const slopeEntries = snap.disasterEntries.filter((e) => e.eventKey === 'slope-movement');
    expect(slopeEntries.length).toBeGreaterThanOrEqual(3);
    expect(slopeEntries[slopeEntries.length - 1].z).toBeGreaterThan(slopeEntries[0].z);

    // W4 overflow and road blockage events must be logged at runtime positions
    expect(snap.disasterEntries.some((e) => e.eventKey === 'w4-culvert-overflow')).toBe(true);
    expect(snap.disasterEntries.some((e) => e.eventKey === 'road-debris-obstruction')).toBe(true);

    // Chronological simulation timestamps
    for (let i = 1; i < snap.disasterEntries.length; i++) {
      expect(snap.disasterEntries[i].simElapsedSec).toBeGreaterThanOrEqual(
        snap.disasterEntries[i - 1].simElapsedSec,
      );
      expect(snap.disasterEntries[i].seed).toBe(seed);
    }
  });

  it('separates simulation runs cleanly on reset and exports valid CSV and JSON including seed and mode', () => {
    const logger = new ObservationLogger({ initialSeed: 1042, initialMode: 'road-watch' });
    let sim = createSimulationState(1042, heightfield);
    for (let i = 0; i < 400; i++) {
      sim = stepSimulationState(sim, 0.1, false);
      logger.observeSimulationState(sim, heightfield, layout);
    }
    logger.observeRoadFrame({
      x: -200,
      y: 54,
      z: 6,
      speedMps: 9,
      routeDistanceMeters: 16,
      driveMode: 'manual',
      roadCondition: 'clear',
      blockedAhead: false,
      assistedHaltedForHazard: false,
      routeCompleted: false,
      simElapsedSec: 40,
      nowMs: 2000,
    });

    const firstSnap = logger.getSnapshot();
    const csv = formatObservationLogCsv(firstSnap);
    const jsonStr = formatObservationLogJson(firstSnap);
    const mdStr = formatObservationLogMarkdown(firstSnap);
    const parsed = JSON.parse(jsonStr);

    expect(csv).toContain('recordType,entryId,runId,seed,activeMode');
    expect(csv).toContain(',1042,road-watch,');
    expect(csv).toContain('movement,');
    expect(csv).toContain('disaster_event,');
    expect(parsed.seed).toBe(1042);
    expect(parsed.activeMode).toBe('road-watch');
    expect(parsed.userMovementLog.length).toBeGreaterThanOrEqual(1);
    expect(parsed.disasterEventLog.length).toBeGreaterThanOrEqual(1);
    expect(mdStr).toContain('# TerrainWatch Observation Log');
    expect(mdStr).toContain('## 1. User Movement Log');
    expect(mdStr).toContain('## 2. Disaster Event Log');

    // Starting a new run cleanly isolates prior logs
    logger.resetForNewRun(2077, 'slope-watch', 0);
    const resetSnap = logger.getSnapshot();
    expect(resetSnap.runId).toBe(firstSnap.runId + 1);
    expect(resetSnap.seed).toBe(2077);
    expect(resetSnap.movementEntries.length).toBe(0);
    expect(resetSnap.disasterEntries.length).toBe(0);
  });

  it('does not alter existing simulation progression when observing passively', () => {
    const logger = new ObservationLogger({ initialSeed: 4096, initialMode: 'overview' });
    let unobserved = createSimulationState(4096, heightfield);
    let observed = createSimulationState(4096, heightfield);

    for (let i = 0; i < 2000; i++) {
      unobserved = stepSimulationState(unobserved, 0.1, false);
      observed = stepSimulationState(observed, 0.1, false);
      logger.observeSimulationState(observed, heightfield, layout);
    }

    expect(observed).toEqual(unobserved);
  });
});
