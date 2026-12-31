import type { WorldCoordinate } from '../config/worldLayout';

export type SimulationStage =
  | 'pre-monsoon'
  | 'early-rainfall'
  | 'progressive-wetting'
  | 'ground-instability'
  | 'escalating-hazards';

export type EventStatus = 'scheduled' | 'active' | 'completed' | 'cancelled';

export type DisasterBeatKind =
  | 'ground-shaking'
  | 'tree-fall'
  | 'ground-cracks'
  | 'rockfall-debris'
  | 'main-landslide'
  | 'road-blockage';

export type CueCategory =
  | 'hydrological'
  | 'ground-deformation'
  | 'vegetation-rock'
  | 'road-hazard';

export type CueType =
  | 'slope-seepage'
  | 'surface-runoff-rill'
  | 'stream-turbidity'
  | 'stream-flow-anomaly'
  | 'tension-crack'
  | 'ground-bulge'
  | 'minor-scarp-slump'
  | 'tilting-tree'
  | 'small-rockfall'
  | 'acoustic-cracking'
  | 'pavement-crack'
  | 'mud-accumulation'
  | 'road-water-crossing'
  | 'roadside-debris';

export interface CueDefinition {
  readonly id: string;
  readonly type: CueType;
  readonly category: CueCategory;
  readonly label: string;
  readonly scientificBasis: string;
  readonly location: WorldCoordinate;
  readonly secondaryLocation?: WorldCoordinate;
}

export interface SimulationEvent {
  readonly id: string;
  readonly cueId: string;
  readonly type: CueType;
  readonly category: CueCategory;
  readonly title: string;
  readonly location: WorldCoordinate;
  readonly secondaryLocation?: WorldCoordinate;
  readonly scheduledTimeSec: number;
  readonly durationSec: number;
  /** Minimum soil wetness threshold required for activation. */
  readonly minWetnessThreshold: number;
  /** Rule-based physical thresholds evaluated against RainfallState. */
  readonly minCumulativeMm?: number;
  readonly minInstabilityThreshold?: number;
  readonly minRunoffThreshold?: number;
  readonly spatiallyAdapted?: boolean;
  readonly beatKind?: DisasterBeatKind;
  readonly beatOrder?: number;
  readonly roadRouteMeters?: number;
  readonly dangerRadiusMeters?: number;
  readonly status: EventStatus;
  /** Normalized progression in [0, 1] while active or completed. */
  readonly progress: number;
  /** Seed-derived intensity weight in [0.5, 1.0]. */
  readonly intensity: number;
}

export interface RainfallState {
  /** Instantaneous rainfall rate in mm/hr. */
  readonly intensityMmHr: number;
  /** Accumulated rainfall across the episode in mm. */
  readonly cumulativeMm: number;
  /** Observable relative ground saturation proxy in [0, 1] (not direct pore-water measurement). */
  readonly soilWetnessIndex: number;
  /** Surface runoff factor in [0, 1]. */
  readonly runoffIntensity: number;
  /** Sky cloud cover fraction in [0, 1]. */
  readonly cloudCover: number;
  /** Stream sediment turbidity in [0, 1]. */
  readonly streamTurbidity: number;
  /** Relative stream discharge factor (1.0 = baseline, surges or anomalies adjust). */
  readonly streamFlowMultiplier: number;
  /** Composite slope-instability index [0, 1] driven by cumulative rain, infiltration & squalls. */
  readonly slopeInstabilityIndex: number;
  /** Progressive deformation energy [0, 1] enabling cracking, tree tilt & detachment. */
  readonly deformationEnergy: number;
  /** Sediment transport flux proxy [0, 1] driving stream mud & culvert choke risk. */
  readonly sedimentFluxIndex: number;
}

export type EpisodeSignature = 'gradual-monsoon' | 'sparse-warning' | 'intense-squall';

export type LandslidePhase =
  | 'monitoring'
  | 'pre-failure-escalation'
  | 'initial-detachment'
  | 'main-movement'
  | 'debris-flow-propagation'
  | 'road-drainage-consequences'
  | 'stabilization-aftermath';

export type StreamChannelId =
  | 'mainSlopeGully'
  | 'eastSlopeGully'
  | 'westernTributary'
  | 'downstreamRavineAndValley';

export interface FailureZoneConfig {
  readonly crownX: number;
  readonly crownZ: number;
  readonly midX: number;
  readonly midZ: number;
  readonly toeX: number;
  readonly toeZ: number;
  readonly halfWidthMeters: number;
  readonly depthMeters: number;
  readonly targetRoadX: number;
  readonly targetRoadZ: number;
  readonly culvertX: number;
  readonly culvertZ: number;
}

export interface ChannelHydrologyState {
  readonly id: StreamChannelId;
  readonly waterLevelMeters: number;
  readonly flowSpeedMultiplier: number;
  readonly sedimentLoad: number;
  readonly overflowFactor: number;
}

export interface RoadDamageState {
  readonly affectedCenterX: number;
  readonly affectedCenterZ: number;
  readonly crackIntensity: number;
  readonly shoulderErosion: number;
  readonly mudCoverage: number;
  readonly debrisObstruction: number;
  readonly fallenTreeObstruction: number;
  readonly culvertOverflowOnRoad: number;
  readonly blocked: boolean;
  readonly blockedRouteStartMeters: number;
  readonly blockedRouteEndMeters: number;
  readonly safeStopRouteMeters: number;
}

export interface BridgeFailureState {
  readonly bridgeId: string;
  readonly status: 'intact' | 'cracking' | 'collapsed';
  /** True as soon as cracking begins (~2.1 s before collapse) so breaking sound plays first. */
  readonly breakingAudioActive: boolean;
  readonly collapseProgress: number;
  readonly sludgeSurgeIntensity: number;
  readonly crackingStartedAtSec: number | null;
}

export interface ActiveLandslideModules {
  readonly terrainFailure: boolean;
  readonly vegetationFailure: boolean;
  readonly debrisMovement: boolean;
  readonly hydrologicalResponse: boolean;
  readonly roadDamage: boolean;
  readonly playerVehicleResponse: boolean;
}

export interface LandslideState {
  readonly phase: LandslidePhase;
  readonly triggerTimeSec: number;
  readonly triggerInstabilityThreshold: number;
  readonly instabilityIndex: number;
  readonly postTriggerSeconds: number;
  readonly preFailureIntensity: number;
  readonly scarpSeparation: number;
  readonly massDisplacement: number;
  readonly debrisProgress: number;
  readonly aftermathSettled: number;
  readonly failureZone: FailureZoneConfig;
  readonly hydrology: Record<StreamChannelId, ChannelHydrologyState>;
  readonly roadDamage: RoadDamageState;
  readonly bridgeFailure: BridgeFailureState;
  readonly activeModules: ActiveLandslideModules;
  readonly recommendedShelterId: 'area-a' | 'area-b';
  readonly shelterGuidanceSummary: string;
}

export interface SimulationState {
  readonly seed: number;
  readonly signature: EpisodeSignature;
  readonly elapsedSeconds: number;
  readonly timeScale: number;
  readonly stage: SimulationStage;
  readonly rainfall: RainfallState;
  readonly events: readonly SimulationEvent[];
  readonly landslideTriggered: boolean;
  readonly landslide: LandslideState;
}
