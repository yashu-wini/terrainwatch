export { RoadAndCrossings, type RoadAndCrossingsProps } from './RoadAndCrossings';
export { StreamNetwork, buildStreamRibbonGeometry, type StreamNetworkProps } from './StreamNetwork';
export { VegetationAndRocks, type VegetationAndRocksProps } from './VegetationAndRocks';
export { SettlementAndShelters, type SettlementAndSheltersProps } from './SettlementAndShelters';
export { buildRoadGeometries, buildRoadStations, type RoadGeometries, type RoadStation } from './roadGeometry';
export { generateEnvironmentPlacements, type EnvironmentPlacements, type InstancePlacement } from './placementRules';
export {
  CANDIDATE_SHELTERS,
  ENTERABLE_HOUSE_ID,
  ENTERABLE_HOUSE_INTERIOR,
  HOUSE_LANE_MIN_CLEARANCE,
  HOUSE_ROAD_MIN_CLEARANCE,
  MONITORING_STATION,
  PLANTATION_PATCH_BOUNDS,
  SETTLEMENT_HOUSES,
  VILLAGE_LANE_POINTS,
  computeHouseFoundation,
  sampleEnterableHouseFloorY,
  worldToHouseLocal,
} from './settlementLayout';
