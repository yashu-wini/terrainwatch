import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import { createSeededRng } from '../environment/seededRng';
import { clamp, lerp } from '../terrain/mathHelpers';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { DEFAULT_SIMULATION_SEED, createSeededEventSchedule } from './eventDirector';
import { createInitialLandslideState, stepLandslideState } from './landslideModel';
import type {
  EpisodeSignature,
  EventStatus,
  RainfallState,
  SimulationEvent,
  SimulationStage,
  SimulationState,
} from './simulationTypes';

// 1 real simulation second = 90 compressed monsoon seconds (1/40 hour)
const SIM_HOURS_PER_SECOND = 1 / 40;

/**
 * Evaluates deterministic monsoon rainfall intensity (mm/hr) at elapsedSeconds
 * for a given seed and episode signature, including realistic squalls and lulls.
 */
export function evaluateMonsoonIntensityMmHr(
  elapsedSeconds: number,
  seed: number,
  signature: EpisodeSignature,
): number {
  if (elapsedSeconds < 0.8) return 0;

  const rng = createSeededRng(seed ^ 0x517cc1b7);
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  const stormPeakScale =
    signature === 'intense-squall' ? 1.25 : signature === 'sparse-warning' ? 0.85 : 1.0;

  // Quick monsoon rain onset within the first ~5 seconds for the 45-60s session
  const onset = clamp((elapsedSeconds - 0.8) / 4.5, 0.15, 1);
  // Multi-wave squalls + brief mid-episode variation so intensity != cumulative rain
  const squall1 = 0.5 + 0.5 * Math.sin(elapsedSeconds * 0.19 + phaseA);
  const squall2 = 0.5 + 0.5 * Math.sin(elapsedSeconds * 0.41 + phaseB);
  const ramp = clamp(elapsedSeconds / 28, 0.42, 1.0);

  const baseRate = (16 + 40 * ramp * (0.55 * squall1 + 0.45 * squall2)) * stormPeakScale;
  return Math.round(onset * baseRate * 10) / 10;
}

function deriveSimulationStage(
  elapsedSeconds: number,
  rainfall: RainfallState,
  events: readonly SimulationEvent[],
): SimulationStage {
  if (elapsedSeconds < 2 || rainfall.cumulativeMm < 0.3) {
    return 'pre-monsoon';
  }
  const hasActiveRoadOrLateCue = events.some(
    (e) => e.status === 'active' && e.category === 'road-hazard',
  );
  const hasActiveDeformation = events.some(
    (e) =>
      e.status === 'active' &&
      (e.category === 'ground-deformation' || e.category === 'vegetation-rock'),
  );

  if (hasActiveRoadOrLateCue || rainfall.soilWetnessIndex >= 0.58) {
    return 'escalating-hazards';
  }
  if (hasActiveDeformation || rainfall.soilWetnessIndex >= 0.36) {
    return 'ground-instability';
  }
  if (rainfall.cumulativeMm >= 2.8 || rainfall.soilWetnessIndex >= 0.22) {
    return 'progressive-wetting';
  }
  return 'early-rainfall';
}

/**
 * Creates a fresh deterministic SimulationState for the given seed.
 */
export function createSimulationState(
  seed: number = DEFAULT_SIMULATION_SEED,
  heightfield: TerrainHeightfield,
  timeScale = 1,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): SimulationState {
  const { signature, events } = createSeededEventSchedule(seed, heightfield);
  const mainBeat = events.find((e) => e.beatKind === 'main-landslide');
  return {
    seed,
    signature,
    elapsedSeconds: 0,
    timeScale,
    stage: 'pre-monsoon',
    rainfall: {
      intensityMmHr: 0,
      cumulativeMm: 0,
      soilWetnessIndex: 0.12,
      runoffIntensity: 0.05,
      cloudCover: 0.25,
      streamTurbidity: 0.04,
      streamFlowMultiplier: 1.0,
      slopeInstabilityIndex: 0.02,
      deformationEnergy: 0,
      sedimentFluxIndex: 0.03,
    },
    events,
    landslideTriggered: false,
    landslide: createInitialLandslideState(
      seed,
      heightfield,
      signature,
      layout,
      mainBeat?.scheduledTimeSec,
    ),
  };
}

/**
 * Advances the central simulation clock, rainfall accumulation, observable
 * hydrological state, and Event Director lifecycle by dtSeconds * timeScale.
 * Returns the exact prior state when paused.
 */
export function stepSimulationState(
  state: SimulationState,
  dtSeconds: number,
  paused: boolean,
): SimulationState {
  if (paused || dtSeconds <= 0) {
    return state;
  }

  const clampedRealDt = clamp(dtSeconds, 0, 0.1);
  const simDt = clampedRealDt * state.timeScale;
  const elapsedSeconds = state.elapsedSeconds + simDt;

  const intensityMmHr = evaluateMonsoonIntensityMmHr(
    elapsedSeconds,
    state.seed,
    state.signature,
  );

  const cumulativeMm = state.rainfall.cumulativeMm + intensityMmHr * simDt * SIM_HOURS_PER_SECOND;

  // Gradual infiltration lag scaled for the ~45-60s demonstration episode
  const infiltration = (intensityMmHr / 48) * 0.032 * simDt;
  const drainage = 0.003 * state.rainfall.soilWetnessIndex * simDt;
  const soilWetnessIndex = clamp(
    state.rainfall.soilWetnessIndex + infiltration - drainage,
    0.08,
    0.96,
  );

  const targetRunoff = clamp(
    (intensityMmHr / 45) * 0.58 + soilWetnessIndex * 0.52,
    0.04,
    1.0,
  );
  const runoffIntensity = lerp(
    state.rainfall.runoffIntensity,
    targetRunoff,
    1 - Math.exp(-0.45 * simDt),
  );

  const targetCloud = clamp(0.24 + (intensityMmHr / 45) * 0.45 + soilWetnessIndex * 0.28, 0.22, 0.92);
  const cloudCover = lerp(state.rainfall.cloudCover, targetCloud, 1 - Math.exp(-0.35 * simDt));

  // Rule-based hydrological -> instability -> deformation metrics (no hardcoded cue timers)
  const targetInstability = clamp(
    soilWetnessIndex * 0.72 +
      clamp(cumulativeMm / 26, 0, 1) * 0.22 +
      runoffIntensity * 0.18,
    0.02,
    1.0,
  );
  const slopeInstabilityIndex = clamp(
    lerp(state.rainfall.slopeInstabilityIndex, targetInstability, 1 - Math.exp(-0.22 * simDt)),
    0.02,
    1.0,
  );
  const deformationEnergy = clamp(
    state.rainfall.deformationEnergy +
      Math.max(0, slopeInstabilityIndex - 0.22) * 0.055 * simDt,
    0,
    1.0,
  );
  const sedimentFluxIndex = clamp(
    runoffIntensity * 0.55 + slopeInstabilityIndex * 0.45,
    0.03,
    1.0,
  );

  // Transition events strictly when BOTH physical rule thresholds and soft readiness apply
  const events: SimulationEvent[] = state.events.map((evt) => {
    let status: EventStatus = evt.status;
    let progress = evt.progress;

    if (status === 'scheduled') {
      if (elapsedSeconds >= evt.scheduledTimeSec) {
        const meetsWetness = soilWetnessIndex >= evt.minWetnessThreshold;
        const meetsRain = cumulativeMm >= (evt.minCumulativeMm ?? 0);
        const meetsInstability = slopeInstabilityIndex >= (evt.minInstabilityThreshold ?? 0);
        const meetsRunoff = runoffIntensity >= (evt.minRunoffThreshold ?? 0);

        if (meetsWetness && meetsRain && meetsInstability && meetsRunoff) {
          status = 'active';
          progress = 0.22;
        } else if (elapsedSeconds >= evt.scheduledTimeSec + 20) {
          status = 'cancelled';
          progress = 0;
        }
      }
    } else if (status === 'active') {
      const activeElapsed = elapsedSeconds - evt.scheduledTimeSec;
      const rampWindow = Math.min(5.0, Math.max(2.2, evt.durationSec * 0.22));
      progress = clamp(0.22 + (activeElapsed / rampWindow) * 0.78, 0.22, 1);

      if (activeElapsed >= evt.durationSec) {
        status = 'completed';
        progress = 1;
      }
    }

    return status === evt.status && progress === evt.progress
      ? evt
      : { ...evt, status, progress };
  });

  // Stream turbidity & flow respond to runoff + active stream cues
  const turbidityEvent = events.find((e) => e.type === 'stream-turbidity' && e.status !== 'scheduled' && e.status !== 'cancelled');
  const anomalyEvent = events.find((e) => e.type === 'stream-flow-anomaly' && e.status === 'active');

  const baseTurbidity = clamp(runoffIntensity * 0.65 + (soilWetnessIndex - 0.15) * 0.4, 0.04, 0.92);
  const streamTurbidity = turbidityEvent
    ? clamp(Math.max(baseTurbidity, turbidityEvent.progress * 0.85), 0.04, 0.96)
    : baseTurbidity;

  let streamFlowMultiplier = 1.0 + runoffIntensity * 0.72;
  if (anomalyEvent) {
    // Realistic partial upstream blockage dip followed by pulse release
    const pulse = Math.sin(anomalyEvent.progress * Math.PI * 2);
    streamFlowMultiplier = clamp(streamFlowMultiplier + pulse * 0.28, 0.72, 1.95);
  }

  const rainfall: RainfallState = {
    intensityMmHr,
    cumulativeMm,
    soilWetnessIndex,
    runoffIntensity,
    cloudCover,
    streamTurbidity,
    streamFlowMultiplier,
    slopeInstabilityIndex,
    deformationEnergy,
    sedimentFluxIndex,
  };

  // Map ground-shaking beat intensity slightly higher into visible/felt tremor readiness
  const stage = deriveSimulationStage(elapsedSeconds, rainfall, events);
  const mainBeatActive = events.some(
    (e) =>
      e.beatKind === 'main-landslide' &&
      (e.status === 'active' || e.status === 'completed'),
  );
  const { landslide, triggered } = stepLandslideState(
    state.landslide,
    mainBeatActive ? Math.max(elapsedSeconds, state.landslide.triggerTimeSec) : elapsedSeconds,
    simDt,
    rainfall,
  );

  return {
    ...state,
    elapsedSeconds,
    stage,
    rainfall,
    events,
    landslideTriggered: triggered,
    landslide,
  };
}
