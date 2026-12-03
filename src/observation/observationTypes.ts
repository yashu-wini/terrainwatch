import type { WorldCoordinate } from '../config/worldLayout';
import type { ExperienceMode, RoadDriveMode } from '../gameplay/types';

export type ObservationCategory = 'movement' | 'disaster_event';

export type DisasterEventCategory =
  | 'warning-cue'
  | 'terrain-failure'
  | 'vegetation-failure'
  | 'debris-movement'
  | 'hydrology'
  | 'culvert-discharge'
  | 'road-damage';

export interface MovementLogEntry {
  readonly id: number;
  readonly runId: number;
  readonly seed: number;
  readonly mode: ExperienceMode;
  readonly simElapsedSec: number;
  readonly recordedAtIso: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly movementState: string;
  readonly driveMode?: RoadDriveMode;
  readonly speedMps?: number;
  readonly speedKmh?: number;
  readonly distanceTraveledMeters: number;
  readonly routeDistanceMeters?: number;
  readonly terrainFootState?: string;
  readonly speedMultiplier?: number;
  readonly rumbleIntensity?: number;
  readonly nearestEventDistanceMeters?: number;
  readonly recommendedEvacuationTarget?: string;
  readonly routeSafetyStatus?: string;
  readonly details: string;
}

export interface DisasterEventLogEntry {
  readonly id: number;
  readonly runId: number;
  readonly seed: number;
  readonly eventKey: string;
  readonly eventName: string;
  readonly category: DisasterEventCategory;
  readonly status: string;
  readonly simElapsedSec: number;
  readonly recordedAtIso: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly startLocation?: WorldCoordinate;
  readonly endLocation?: WorldCoordinate;
  readonly metrics: Readonly<Record<string, string | number | boolean>>;
  readonly details: string;
}

export interface ObservationLogSnapshot {
  readonly runId: number;
  readonly seed: number;
  readonly activeMode: ExperienceMode;
  readonly runStartedAtIso: string;
  readonly movementEntries: readonly MovementLogEntry[];
  readonly disasterEntries: readonly DisasterEventLogEntry[];
}
