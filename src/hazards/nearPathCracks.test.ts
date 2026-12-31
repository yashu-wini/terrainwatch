import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import { SETTLEMENT_HOUSES } from '../environment/settlementLayout';
import { createSimulationState, stepSimulationState } from '../simulation';
import { sampleCentripetalCatmullRom } from '../terrain/mathHelpers';
import { createTerrainHeightfield } from '../terrain/terrainGrid';
import { stepNearPathCracks, type NearPathCrackAnchor } from './nearPathCracks';

const layout = DEFAULT_WORLD_LAYOUT;
const heightfield = createTerrainHeightfield(layout);
const roadSpline = sampleCentripetalCatmullRom(layout.road.waypoints, 48);

function stepSim(seed: number, seconds: number) {
  let sim = createSimulationState(seed, heightfield, 1, layout);
  const steps = Math.ceil(seconds / 0.1);
  for (let i = 0; i < steps; i++) {
    sim = stepSimulationState(sim, 0.1, false);
  }
  return sim;
}

describe('Near-Path Slight Cracks (1–2 m Ahead Along Player Path)', () => {
  it('stays clear during calm pre-monsoon start and overview mode', () => {
    const calm = stepSim(1042, 1.0);
    const counter = { current: 0 };
    const result = stepNearPathCracks([], {
      mode: 'slope-watch',
      observerX: layout.spawns.slopeWatch.x,
      observerZ: layout.spawns.slopeWatch.z,
      observerYaw: -0.88,
      simulation: calm,
      heightfield,
      roadSpline,
      layout,
      nextCounter: counter,
    });
    expect(result).toHaveLength(0);
  });

  it('places slight cracks 1.2–2.2 m ahead of Slope Watch observer without duplicating stationary cracks', () => {
    const wet = stepSim(1042, 5.5);
    const counter = { current: 0 };
    const ox = layout.spawns.slopeWatch.x;
    const oz = layout.spawns.slopeWatch.z;
    const yaw = -0.88;

    const first = stepNearPathCracks([], {
      mode: 'slope-watch',
      observerX: ox,
      observerZ: oz,
      observerYaw: yaw,
      simulation: wet,
      heightfield,
      roadSpline,
      layout,
      nextCounter: counter,
    });

    expect(first).toHaveLength(1);
    const dist = Math.hypot(first[0].x - ox, first[0].z - oz);
    expect(dist).toBeGreaterThanOrEqual(1.1);
    expect(dist).toBeLessThanOrEqual(2.5);
    expect(first[0].segments.length).toBeGreaterThanOrEqual(3);
    for (const seg of first[0].segments) {
      expect(seg.width).toBeLessThan(0.06);
      expect(seg.len).toBeLessThan(0.85);
    }

    // Calling again at the same spot must keep the existing world-anchored crack intact
    const second = stepNearPathCracks(first, {
      mode: 'slope-watch',
      observerX: ox,
      observerZ: oz,
      observerYaw: yaw,
      simulation: wet,
      heightfield,
      roadSpline,
      layout,
      nextCounter: counter,
    });
    expect(second).toBe(first);

    // Walking forward past the first crack spawns the next crack ahead on the way
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const third = stepNearPathCracks(second, {
      mode: 'slope-watch',
      observerX: ox + fwdX * 4.5,
      observerZ: oz + fwdZ * 4.5,
      observerYaw: yaw,
      simulation: wet,
      heightfield,
      roadSpline,
      layout,
      nextCounter: counter,
    });
    expect(third).toHaveLength(2);
  });

  it('never spawns soil cracks inside House #2', () => {
    const wet = stepSim(2500, 12);
    const house2 = SETTLEMENT_HOUSES.find((h) => h.id === 'house-2')!;
    const counter = { current: 0 };

    const result = stepNearPathCracks([], {
      mode: 'slope-watch',
      observerX: house2.x,
      observerZ: house2.z + 1.0,
      observerYaw: 0, // facing North into center of House #2
      simulation: wet,
      heightfield,
      roadSpline,
      layout,
      nextCounter: counter,
    });
    expect(result).toHaveLength(0);
  });

  it('keeps Road Watch asphalt clear during the initial 20 s drive, then places hairline cracks ahead and resets on new run', () => {
    const roadStart = layout.road.waypoints[0];
    const nextWp = layout.road.waypoints[1];
    const yaw = Math.atan2(nextWp.x - roadStart.x, nextWp.z - roadStart.z);
    const counter = { current: 0 };

    const earlyDrive = stepSim(303, 12.0);
    const earlyCracks = stepNearPathCracks([], {
      mode: 'road-watch',
      observerX: roadStart.x,
      observerZ: roadStart.z,
      observerYaw: yaw,
      simulation: earlyDrive,
      heightfield,
      roadSpline,
      layout,
      nextCounter: counter,
    });
    expect(earlyCracks).toHaveLength(0);

    const wet = stepSim(303, 22.0);
    const roadCracks: readonly NearPathCrackAnchor[] = stepNearPathCracks([], {
      mode: 'road-watch',
      observerX: roadStart.x,
      observerZ: roadStart.z,
      observerYaw: yaw,
      simulation: wet,
      heightfield,
      roadSpline,
      layout,
      nextCounter: counter,
    });

    expect(roadCracks).toHaveLength(1);
    const dist = Math.hypot(roadCracks[0].x - roadStart.x, roadCracks[0].z - roadStart.z);
    expect(dist).toBeGreaterThanOrEqual(2.2);
    expect(dist).toBeLessThanOrEqual(4.5);
    expect(roadCracks[0].onRoad).toBe(true);

    const freshSim = createSimulationState(303, heightfield, 1, layout);
    const cleared = stepNearPathCracks(roadCracks, {
      mode: 'road-watch',
      observerX: roadStart.x,
      observerZ: roadStart.z,
      observerYaw: yaw,
      simulation: freshSim,
      heightfield,
      roadSpline,
      layout,
      nextCounter: counter,
    });
    expect(cleared).toHaveLength(0);
  });
});
