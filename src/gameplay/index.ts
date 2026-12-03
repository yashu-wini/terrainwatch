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
  SLOPE_WATCH_EYE_HEIGHT,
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

export {
  ROAD_WATCH_CORRIDOR_HALF_WIDTH,
  ROAD_WATCH_MAX_FORWARD_SPEED,
  ROAD_WATCH_MAX_REVERSE_SPEED,
  createInitialRoadWatchState,
  createRoadWatchContext,
  findClosestRouteDistance,
  sampleRoadSplineAtDistance,
  stepRoadWatchAssisted,
  stepRoadWatchVehicle,
  type RoadWatchContext,
} from './roadWatchPhysics';

export {
  SlopeWatchController,
  type SlopeWatchControllerProps,
  type SlopeWatchTelemetry,
} from './SlopeWatchController';
export {
  RoadWatchController,
  type RoadWatchControllerProps,
  type RoadWatchTelemetry,
} from './RoadWatchController';
