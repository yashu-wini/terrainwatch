export type {
  TerrainGradient,
  TerrainHeightfield,
  TerrainSample,
  Vec2,
  Vec3,
} from './terrainTypes';

export {
  createTerrainContext,
  sampleAnalyticalTerrainHeight,
  type PrecomputedTerrainContext,
} from './terrainHeightFunction';

export {
  createTerrainHeightfield,
  getGridHeight,
  sampleTerrainGradient,
  sampleTerrainHeight,
  sampleTerrainNormal,
  sampleTerrainPoint,
  sampleTerrainSlopeDegrees,
} from './terrainGrid';

export {
  buildWindingStreamPolyline,
  projectOntoPolyline,
  sampleCentripetalCatmullRom,
} from './mathHelpers';

export { buildTerrainGeometry, buildTerrainSkirtGeometry } from './terrainMeshGeometry';
