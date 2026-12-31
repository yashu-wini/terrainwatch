export type {
  ExperienceMode,
  LocalBoxCollider,
  ObstacleCollider,
  OrientedHouseCollider,
  RoadDriveMode,
  RoadSurfaceCondition,
  RoadWatchInput,
  RoadWatchState,
  SlopeHazardStatus,
  SlopeWatchInput,
  SlopeWatchState,
  TerrainFootState,
} from './types';

export {
  SLOPE_WATCH_CROUCH_EYE_HEIGHT,
  SLOPE_WATCH_EYE_HEIGHT,
  SLOPE_WATCH_JUMP_VELOCITY,
  SLOPE_WATCH_MAX_ANY_SLOPE_DEG,
  SLOPE_WATCH_MAX_UPHILL_SLOPE_DEG,
  SLOPE_WATCH_PLAYER_RADIUS,
  buildSlopeWatchEnvironment,
  buildSlopeWatchObstacles,
  createInitialSlopeWatchState,
  evaluateSlopeTerrainFeedback,
  stepSlopeWatchPlayer,
  type SlopeTerrainFeedback,
  type SlopeWatchEnvironment,
} from './slopeWatchPhysics';

export { SlopeWatchAvatar, type SlopeWatchAvatarProps } from './SlopeWatchAvatar';

export {
  ROAD_WATCH_CORRIDOR_HALF_WIDTH,
  ROAD_WATCH_ESCAPE_TIME_LIMIT_SEC,
  ROAD_WATCH_MAX_FORWARD_SPEED,
  ROAD_WATCH_MAX_REVERSE_SPEED,
  ROAD_WATCH_STRUCK_EXPOSURE_LIMIT_SEC,
  createInitialRoadWatchOutcome,
  createInitialRoadWatchState,
  createRoadWatchContext,
  evaluateRoadWatchOutcome,
  findClosestRouteDistance,
  sampleRoadSplineAtDistance,
  stepRoadWatchAssisted,
  stepRoadWatchKachhaEscape,
  stepRoadWatchVehicle,
  type KachhaDrivableRoute,
  type RoadWatchContext,
  type RoadWatchOutcomeState,
} from './roadWatchPhysics';

export {
  SLOPE_WATCH_EVACUATION_TIME_LIMIT_SEC,
  SlopeWatchController,
  type SlopeWatchControllerProps,
  type SlopeWatchTelemetry,
} from './SlopeWatchController';
export {
  RoadWatchController,
  type RoadWatchControllerProps,
  type RoadWatchTelemetry,
} from './RoadWatchController';
