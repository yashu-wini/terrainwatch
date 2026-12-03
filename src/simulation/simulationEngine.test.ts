import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import { createTerrainHeightfield, sampleTerrainHeight } from '../terrain/terrainGrid';
import {
  DEFAULT_SIMULATION_SEED,
  createSimulationState,
  stepSimulationState,
} from './index';

function advanceSim(
  initial: ReturnType<typeof createSimulationState>,
  seconds: number,
  stepDt = 0.1,
) {
  let sim = initial;
  const steps = Math.round(seconds / stepDt);
  for (let i = 0; i < steps; i++) {
    sim = stepSimulationState(sim, stepDt, false);
  }
  return sim;
}

describe('TerrainWatch Shared Simulation & Warning Cues (Task 3)', () => {
  const layout = DEFAULT_WORLD_LAYOUT;
  const heightfield = createTerrainHeightfield(layout);

  it('advances the shared simulation clock when active and freezes cleanly when paused', () => {
    let sim = createSimulationState(DEFAULT_SIMULATION_SEED, heightfield);
    expect(sim.elapsedSeconds).toBe(0);
    expect(sim.stage).toBe('pre-monsoon');

    sim = advanceSim(sim, 1.0, 0.1);
    expect(sim.elapsedSeconds).toBeCloseTo(1.0, 5);

    // Paused (including Overview or Pause overlay) must not advance clock or rainfall
    const pausedSnapshot = stepSimulationState(sim, 0.1, true);
    expect(pausedSnapshot).toBe(sim);
    expect(pausedSnapshot.elapsedSeconds).toBeCloseTo(1.0, 5);
  });

  it('reproduces identical schedules, rainfall progression, and event transitions for the same seed', () => {
    const simA = advanceSim(createSimulationState(1042, heightfield), 120);
    const simB = advanceSim(createSimulationState(1042, heightfield), 120);

    expect(simA.signature).toBe(simB.signature);
    expect(simA.elapsedSeconds).toBeCloseTo(simB.elapsedSeconds, 5);
    expect(simA.rainfall).toEqual(simB.rainfall);
    expect(simA.events).toEqual(simB.events);
  });

  it('produces varied 4-beat schedules and progressions across different seeds', () => {
    const seeds = [1042, 2077, 4096, 1, 777, 7777];
    const runs = seeds.map((s) => advanceSim(createSimulationState(s, heightfield), 110));

    const signatures = new Set(runs.map((r) => r.signature));
    const rainTotals = new Set(runs.map((r) => r.rainfall.cumulativeMm.toFixed(2)));
    const beatPlans = new Set(
      runs.map((r) => r.events.map((e) => `${e.beatKind}@${e.scheduledTimeSec}`).join(',')),
    );

    for (const r of runs) {
      expect(r.events).toHaveLength(4);
    }
    expect(signatures.size).toBeGreaterThanOrEqual(2);
    expect(rainTotals.size).toBeGreaterThanOrEqual(4);
    expect(beatPlans.size).toBe(seeds.length);
  });

  it('distinguishes rainfall intensity from cumulative rainfall and prevents instant saturation from short bursts', () => {
    const sim = advanceSim(createSimulationState(DEFAULT_SIMULATION_SEED, heightfield), 6);

    expect(sim.rainfall.intensityMmHr).toBeGreaterThan(0);
    expect(sim.rainfall.cumulativeMm).toBeGreaterThan(0);
    expect(sim.rainfall.cumulativeMm).toBeLessThan(8);
    expect(sim.rainfall.soilWetnessIndex).toBeLessThan(0.28);
    expect(sim.events.some((e) => e.category === 'road-hazard' && e.status === 'active')).toBe(
      false,
    );
  });

  it('transitions events cleanly across scheduled, active, completed, and cancelled states', () => {
    let sim = createSimulationState(2077, heightfield);
    // Inject a test-controlled scheduled event with an unreachable moisture threshold to verify cancellation
    sim = {
      ...sim,
      events: [
        ...sim.events,
        {
          id: 'evt-test-high-threshold',
          cueId: 'cue-test',
          type: 'roadside-debris',
          category: 'road-hazard',
          title: 'Threshold-Gated Cue',
          location: { x: 34, y: 34, z: -36 },
          scheduledTimeSec: 5,
          durationSec: 20,
          minWetnessThreshold: 0.99,
          status: 'scheduled',
          progress: 0,
          intensity: 0.8,
        },
      ],
    };

    const sawActive = new Set<string>();
    const sawCompleted = new Set<string>();

    for (let i = 0; i < 1800; i++) {
      sim = stepSimulationState(sim, 0.1, false);
      for (const evt of sim.events) {
        if (evt.status === 'active') sawActive.add(evt.id);
        if (evt.status === 'completed') sawCompleted.add(evt.id);
      }
    }

    expect(sawActive.size).toBeGreaterThanOrEqual(4);
    expect(sawCompleted.size).toBeGreaterThanOrEqual(2);

    const cancelledEvt = sim.events.find((e) => e.id === 'evt-test-high-threshold');
    expect(cancelledEvt?.status).toBe('cancelled');
  });

  it('progresses monsoon atmosphere, soil wetness, stream turbidity, and flow over time while keeping cues active before detachment', () => {
    let sim = createSimulationState(4096, heightfield);
    const initialCloud = sim.rainfall.cloudCover;
    const initialTurbidity = sim.rainfall.streamTurbidity;

    // At t = 12s (during early beat progression prior to main-landslide beat detachment)
    sim = advanceSim(sim, 12);

    expect(sim.rainfall.cumulativeMm).toBeGreaterThan(2.5);
    expect(sim.rainfall.soilWetnessIndex).toBeGreaterThan(0.24);
    expect(sim.rainfall.cloudCover).toBeGreaterThan(initialCloud);
    expect(sim.rainfall.streamTurbidity).toBeGreaterThan(initialTurbidity);
    expect(sim.landslideTriggered).toBe(false);

    // Advancing through t = 40s triggers the main landslide sequence
    sim = advanceSim(sim, 28);
    expect(sim.landslideTriggered).toBe(true);

    // Verify all cue locations stay inside world bounds and grounded near terrain
    for (const evt of sim.events) {
      expect(Math.abs(evt.location.x)).toBeLessThanOrEqual(layout.bounds.maxX);
      expect(Math.abs(evt.location.z)).toBeLessThanOrEqual(layout.bounds.maxZ);
      const groundY = sampleTerrainHeight(heightfield, evt.location.x, evt.location.z);
      expect(Math.abs(evt.location.y - groundY)).toBeLessThan(1.5);
    }
  });

  it('preserves exact simulation progress across mode switches and supports controlled restart', () => {
    const sim = advanceSim(createSimulationState(1042, heightfield), 65);

    // Switching from Slope Watch -> Overview (paused) -> Road Watch preserves exact state
    const afterOverviewPause = stepSimulationState(sim, 0.1, true);
    expect(afterOverviewPause.elapsedSeconds).toBe(sim.elapsedSeconds);
    expect(afterOverviewPause.rainfall.cumulativeMm).toBe(sim.rainfall.cumulativeMm);

    // Resuming in Road Watch continues seamlessly from t=65s
    const afterRoadWatchResume = advanceSim(afterOverviewPause, 5);
    expect(afterRoadWatchResume.elapsedSeconds).toBeCloseTo(70, 4);
    expect(afterRoadWatchResume.rainfall.cumulativeMm).toBeGreaterThan(
      sim.rainfall.cumulativeMm,
    );

    // Controlled restart resets to clean t=0 state
    const restarted = createSimulationState(1042, heightfield);
    expect(restarted.elapsedSeconds).toBe(0);
    expect(restarted.rainfall.cumulativeMm).toBe(0);
    expect(restarted.stage).toBe('pre-monsoon');
  });
});
