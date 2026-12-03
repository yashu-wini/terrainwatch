import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import type {
  ExperienceMode,
  RoadDriveMode,
  RoadSurfaceCondition,
  SlopeHazardStatus,
} from '../gameplay/types';
import type { SimulationState } from '../simulation/simulationTypes';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import type {
  DisasterEventLogEntry,
  MovementLogEntry,
  ObservationLogSnapshot,
} from './observationTypes';
import { resolveCurrentDisasterMilestones } from './runtimePositionResolvers';

export interface SlopeMovementSampleInput {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly isMoving: boolean;
  readonly sprint: boolean;
  readonly insideHouse: boolean;
  readonly hazardStatus: SlopeHazardStatus;
  readonly terrainFootState?: string;
  readonly speedMultiplier?: number;
  readonly rumbleIntensity?: number;
  readonly nearestEventDistanceMeters?: number;
  readonly recommendedEvacuationTarget?: string;
  readonly routeSafetyStatus?: string;
  readonly simElapsedSec?: number;
  readonly nowMs?: number;
}

export interface RoadMovementSampleInput {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly speedMps: number;
  readonly routeDistanceMeters: number;
  readonly driveMode: RoadDriveMode;
  readonly roadCondition: RoadSurfaceCondition;
  readonly blockedAhead: boolean;
  readonly assistedHaltedForHazard: boolean;
  readonly routeCompleted: boolean;
  readonly simElapsedSec?: number;
  readonly nowMs?: number;
}

export interface ObservationLoggerOptions {
  readonly initialSeed: number;
  readonly initialMode?: ExperienceMode;
  readonly sampleIntervalMs?: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Passive, read-only observation logger that records player/vehicle movement
 * and runtime disaster event positions without influencing simulation or physics.
 */
export class ObservationLogger {
  private readonly sampleIntervalMs: number;
  private readonly listeners = new Set<() => void>();

  private runId = 1;
  private seed: number;
  private activeMode: ExperienceMode;
  private runStartedAtIso = new Date().toISOString();
  private latestSimElapsedSec = 0;

  private nextEntryId = 1;
  private movementEntries: MovementLogEntry[] = [];
  private disasterEntries: DisasterEventLogEntry[] = [];
  private emittedMilestones = new Set<string>();

  private lastMovementSampleMs = -Infinity;
  private lastLoggedMovementMode: ExperienceMode | null = null;
  private lastLoggedMovementState: string | null = null;
  private lastLoggedDriveMode: RoadDriveMode | null = null;

  private prevSlopePos: { x: number; z: number } | null = null;
  private slopeDistanceMeters = 0;

  private prevRoadPos: { x: number; z: number } | null = null;
  private roadDistanceMeters = 0;

  private cachedSnapshot: ObservationLogSnapshot;

  constructor(options: ObservationLoggerOptions) {
    this.seed = options.initialSeed;
    this.activeMode = options.initialMode ?? 'overview';
    this.sampleIntervalMs = options.sampleIntervalMs ?? 1250;
    this.cachedSnapshot = this.buildSnapshot();
  }

  private buildSnapshot(): ObservationLogSnapshot {
    return {
      runId: this.runId,
      seed: this.seed,
      activeMode: this.activeMode,
      runStartedAtIso: this.runStartedAtIso,
      movementEntries: this.movementEntries.slice(),
      disasterEntries: this.disasterEntries.slice(),
    };
  }

  private emitChange(): void {
    this.cachedSnapshot = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ObservationLogSnapshot => {
    return this.cachedSnapshot;
  };

  setActiveMode(mode: ExperienceMode): void {
    if (this.activeMode === mode) return;
    this.activeMode = mode;
    // Allow immediate baseline sample when entering a playable mode
    this.lastMovementSampleMs = -Infinity;
    this.lastLoggedMovementState = null;
    this.emitChange();
  }

  notifyPlayerPositionReset(): void {
    this.prevSlopePos = null;
    this.prevRoadPos = null;
    this.lastMovementSampleMs = -Infinity;
    this.lastLoggedMovementState = null;
  }

  resetForNewRun(seed: number, mode: ExperienceMode = this.activeMode, simElapsedSec = 0): void {
    this.runId += 1;
    this.seed = seed;
    this.activeMode = mode;
    this.runStartedAtIso = new Date().toISOString();
    this.latestSimElapsedSec = simElapsedSec;
    this.nextEntryId = 1;
    this.movementEntries = [];
    this.disasterEntries = [];
    this.emittedMilestones.clear();
    this.lastMovementSampleMs = -Infinity;
    this.lastLoggedMovementMode = null;
    this.lastLoggedMovementState = null;
    this.lastLoggedDriveMode = null;
    this.prevSlopePos = null;
    this.slopeDistanceMeters = 0;
    this.prevRoadPos = null;
    this.roadDistanceMeters = 0;
    this.emitChange();
  }

  observeSlopeFrame(sample: SlopeMovementSampleInput): void {
    const nowMs = sample.nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (sample.simElapsedSec !== undefined) {
      this.latestSimElapsedSec = sample.simElapsedSec;
    }

    if (this.prevSlopePos) {
      const stepDist = Math.hypot(sample.x - this.prevSlopePos.x, sample.z - this.prevSlopePos.z);
      // Ignore instantaneous spawn/reset teleports while accumulating genuine walking movement
      if (stepDist < 12) {
        this.slopeDistanceMeters += stepDist;
      }
    }
    this.prevSlopePos = { x: sample.x, z: sample.z };

    let movementState = 'stationary';
    if (sample.hazardStatus === 'caught') {
      movementState = 'caught';
    } else if (sample.hazardStatus === 'sheltered') {
      movementState = 'sheltered';
    } else if (sample.hazardStatus === 'sliding') {
      movementState = 'sliding';
    } else if (sample.insideHouse && !sample.isMoving) {
      movementState = 'inside-house';
    } else if (sample.isMoving) {
      movementState = sample.sprint ? 'running' : 'walking';
    }

    const importantTransition =
      this.lastLoggedMovementMode !== 'slope-watch' ||
      this.lastLoggedMovementState !== movementState;
    const intervalElapsed = nowMs - this.lastMovementSampleMs >= this.sampleIntervalMs;

    if (!importantTransition && !intervalElapsed) {
      return;
    }

    this.lastMovementSampleMs = nowMs;
    this.lastLoggedMovementMode = 'slope-watch';
    this.lastLoggedMovementState = movementState;

    const detailsParts = [`Slope Watch (${movementState})`];
    if (sample.terrainFootState && sample.terrainFootState !== 'stable') {
      detailsParts.push(
        `terrain ${sample.terrainFootState} (${Math.round((sample.speedMultiplier ?? 1) * 100)}% pace)`,
      );
    }
    if ((sample.rumbleIntensity ?? 0) >= 0.15) {
      detailsParts.push(`rumble ${Math.round((sample.rumbleIntensity ?? 0) * 100)}%`);
    }
    if (sample.recommendedEvacuationTarget) {
      detailsParts.push(
        `evac -> ${sample.recommendedEvacuationTarget} (${sample.routeSafetyStatus ?? 'safe'})`,
      );
    }
    if (sample.insideHouse) detailsParts.push('inside House #2');
    if (sample.hazardStatus === 'sheltered') detailsParts.push('reached safe shelter');
    if (sample.hazardStatus === 'caught') detailsParts.push('caught in active debris');

    this.movementEntries.push({
      id: this.nextEntryId++,
      runId: this.runId,
      seed: this.seed,
      mode: 'slope-watch',
      simElapsedSec: round2(this.latestSimElapsedSec),
      recordedAtIso: new Date().toISOString(),
      x: round2(sample.x),
      y: round2(sample.y),
      z: round2(sample.z),
      movementState,
      distanceTraveledMeters: round1(this.slopeDistanceMeters),
      terrainFootState: sample.terrainFootState,
      speedMultiplier:
        sample.speedMultiplier !== undefined ? round2(sample.speedMultiplier) : undefined,
      rumbleIntensity:
        sample.rumbleIntensity !== undefined ? round2(sample.rumbleIntensity) : undefined,
      nearestEventDistanceMeters:
        sample.nearestEventDistanceMeters !== undefined
          ? round1(sample.nearestEventDistanceMeters)
          : undefined,
      recommendedEvacuationTarget: sample.recommendedEvacuationTarget,
      routeSafetyStatus: sample.routeSafetyStatus,
      details: detailsParts.join(' · '),
    });
    this.emitChange();
  }

  observeRoadFrame(sample: RoadMovementSampleInput): void {
    const nowMs = sample.nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (sample.simElapsedSec !== undefined) {
      this.latestSimElapsedSec = sample.simElapsedSec;
    }

    if (this.prevRoadPos) {
      const stepDist = Math.hypot(sample.x - this.prevRoadPos.x, sample.z - this.prevRoadPos.z);
      if (stepDist < 15) {
        this.roadDistanceMeters += stepDist;
      }
    }
    this.prevRoadPos = { x: sample.x, z: sample.z };

    let movementState = 'manual-stopped';
    if (sample.driveMode === 'assisted') {
      if (sample.routeCompleted) {
        movementState = 'assisted-completed';
      } else if (sample.assistedHaltedForHazard) {
        movementState = 'assisted-halted-for-hazard';
      } else if (Math.abs(sample.speedMps) < 0.15) {
        movementState = 'assisted-stopped';
      } else {
        movementState = 'assisted-cruising';
      }
    } else {
      if (sample.roadCondition === 'blocked' && Math.abs(sample.speedMps) < 0.25) {
        movementState = 'manual-blocked';
      } else if (sample.speedMps < -0.25) {
        movementState = 'manual-reversing';
      } else if (Math.abs(sample.speedMps) < 0.15) {
        movementState = 'manual-stopped';
      } else {
        movementState = 'manual-driving';
      }
    }

    const importantTransition =
      this.lastLoggedMovementMode !== 'road-watch' ||
      this.lastLoggedDriveMode !== sample.driveMode ||
      this.lastLoggedMovementState !== movementState;
    const intervalElapsed = nowMs - this.lastMovementSampleMs >= this.sampleIntervalMs;

    if (!importantTransition && !intervalElapsed) {
      return;
    }

    this.lastMovementSampleMs = nowMs;
    this.lastLoggedMovementMode = 'road-watch';
    this.lastLoggedDriveMode = sample.driveMode;
    this.lastLoggedMovementState = movementState;

    const speedKmh = Math.round(Math.abs(sample.speedMps) * 3.6);
    const detailsParts = [
      `Road Watch (${sample.driveMode}: ${movementState})`,
      `${speedKmh} km/h`,
      `route ${Math.round(sample.routeDistanceMeters)} m`,
    ];
    if (sample.roadCondition !== 'clear') {
      detailsParts.push(`surface ${sample.roadCondition}`);
    } else if (sample.blockedAhead) {
      detailsParts.push('road blocked ahead');
    }

    this.movementEntries.push({
      id: this.nextEntryId++,
      runId: this.runId,
      seed: this.seed,
      mode: 'road-watch',
      simElapsedSec: round2(this.latestSimElapsedSec),
      recordedAtIso: new Date().toISOString(),
      x: round2(sample.x),
      y: round2(sample.y),
      z: round2(sample.z),
      movementState,
      driveMode: sample.driveMode,
      speedMps: round2(sample.speedMps),
      speedKmh,
      distanceTraveledMeters: round1(this.roadDistanceMeters),
      routeDistanceMeters: round1(sample.routeDistanceMeters),
      details: detailsParts.join(' · '),
    });
    this.emitChange();
  }

  observeSimulationState(
    simulation: SimulationState,
    heightfield: TerrainHeightfield,
    layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
  ): void {
    this.latestSimElapsedSec = simulation.elapsedSeconds;

    if (simulation.seed !== this.seed) {
      this.resetForNewRun(simulation.seed, this.activeMode, simulation.elapsedSeconds);
    }

    const milestones = resolveCurrentDisasterMilestones(simulation, heightfield, layout);
    let addedAny = false;

    for (const m of milestones) {
      if (this.emittedMilestones.has(m.milestoneKey)) continue;
      this.emittedMilestones.add(m.milestoneKey);
      addedAny = true;

      this.disasterEntries.push({
        id: this.nextEntryId++,
        runId: this.runId,
        seed: simulation.seed,
        eventKey: m.eventKey,
        eventName: m.eventName,
        category: m.category,
        status: m.status,
        simElapsedSec: round2(simulation.elapsedSeconds),
        recordedAtIso: new Date().toISOString(),
        x: m.location.x,
        y: m.location.y,
        z: m.location.z,
        startLocation: m.startLocation,
        endLocation: m.endLocation,
        metrics: m.metrics,
        details: m.details,
      });
    }

    if (addedAny) {
      this.emitChange();
    }
  }
}
