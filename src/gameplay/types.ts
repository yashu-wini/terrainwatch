export type ExperienceMode = 'overview' | 'slope-watch' | 'road-watch';

export type RoadDriveMode = 'assisted' | 'manual';

export interface ObstacleCollider {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface LocalBoxCollider {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface OrientedHouseCollider {
  readonly centerX: number;
  readonly centerZ: number;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
  readonly floorY: number;
  readonly boxes: readonly LocalBoxCollider[];
}

export type SlopeHazardStatus = 'safe' | 'at-risk' | 'sliding' | 'caught' | 'sheltered';

export type TerrainFootState = 'stable' | 'wet-muddy' | 'unstable' | 'moving-debris';

export type RoadSurfaceCondition = 'clear' | 'muddy-slick' | 'damaged' | 'blocked';

export interface SlopeWatchState {
  x: number;
  y: number;
  z: number;
  /** Yaw in radians (0 = -Z North, -PI/2 = +X East). */
  yaw: number;
  /** Pitch in radians (clamped to [-1.35, 1.35]). */
  pitch: number;
  insideHouse: boolean;
  hazardExposureSeconds?: number;
  hazardStatus?: SlopeHazardStatus;
  vibrationIntensity?: number;
  distanceToRecommendedShelter?: number;
  terrainFootState?: TerrainFootState;
  speedMultiplier?: number;
  nearestHazardEventDistanceMeters?: number;
  groundY?: number;
  verticalOffset?: number;
  verticalVelocity?: number;
  isGrounded?: boolean;
  isJumping?: boolean;
  isCrouching?: boolean;
  isClimbing?: boolean;
  slopeAngleDeg?: number;
  stridePhase?: number;
  stamina?: number;
  isDashing?: boolean;
  dashTimer?: number;
  dashCooldown?: number;
  dashDirX?: number;
  dashDirZ?: number;
}

export interface SlopeWatchInput {
  forward: number; // +1 forward (W), -1 backward (S)
  strafe: number; // +1 right (D), -1 left (A)
  sprint: boolean;
  jump?: boolean; // Space
  crouch?: boolean; // C or Control (squat)
  dash?: boolean; // F or Right-Click (evade dash)
}

export interface RoadWatchState {
  x: number;
  y: number;
  z: number;
  /** Vehicle heading in radians (+Z at yaw=0; +X at yaw=PI/2). */
  yaw: number;
  pitch: number;
  roll: number;
  /** Longitudinal speed in m/s (positive = forward, negative = reverse). */
  speed: number;
  wheelSpinRadians: number;
  steerAngle: number;
  /** Arc distance in meters along the full W0-W10 road spline. */
  routeDistance: number;
  routeCompleted: boolean;
  roadCondition?: RoadSurfaceCondition;
  vibrationIntensity?: number;
  blockedAhead?: boolean;
  assistedHaltedForHazard?: boolean;
  tractionFactor?: number;
  onKachhaTrack?: boolean;
  activeKachhaTrackId?: string | null;
  activeKachhaTrackName?: string | null;
  kachhaEscapeActive?: boolean;
  insideHazardZone?: boolean;
  nitro?: number;
  isTurbo?: boolean;
  isDrifting?: boolean;
  driftAngle?: number;
}

export interface RoadWatchInput {
  throttle: boolean; // W
  brakeReverse: boolean; // S
  steerLeft: boolean; // A
  steerRight: boolean; // D
  handbrake: boolean; // Space (also drifts when steering at speed)
  turbo?: boolean; // Shift (nitro boost)
}
