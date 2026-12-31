/**
 * Centralized coordinate and elevation layout for TerrainWatch (Kallubetta Valley).
 * Serves as the single source of truth matching WORLD_LAYOUT.md.
 *
 * Coordinate convention:
 * - Right-handed Y-up, 1 unit = 1 meter
 * - -Z = North (upslope), +Z = South (down-valley)
 * - -X = West, +X = East
 */

export interface WorldCoordinate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface HorizontalBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface RoadWaypoint extends WorldCoordinate {
  readonly id: string;
}

export interface CulvertLocation {
  readonly id: string;
  readonly waypointId: string;
  readonly x: number;
  readonly z: number;
  readonly roadDeckY: number;
  readonly streambedY: number;
  readonly clearanceMeters: number;
}

export interface BridgeLocation {
  readonly id: string;
  readonly name: string;
  readonly roadSegment: readonly [string, string];
  readonly streamId: keyof typeof STREAM_PATHS;
  /** Intersection along the active centripetal Catmull-Rom road spline. */
  readonly x: number;
  readonly z: number;
  readonly roadDeckY: number;
  readonly streambedY: number;
  /** Vertical difference from road deck centerline to streambed (before Phase 2 deck thickness). */
  readonly deckToBedHeightMeters: number;
  /** Reference intersection of the straight chord W9 -> W10 and stream segment. */
  readonly chordIntersection: {
    readonly x: number;
    readonly z: number;
    readonly roadDeckY: number;
    readonly streambedY: number;
    readonly deckToBedHeightMeters: number;
  };
  readonly skewAngleDegrees: number;
  readonly channelBedWidthMeters: number;
}

export interface CandidateClearing {
  readonly id: string;
  readonly name: string;
  readonly center: WorldCoordinate;
  readonly bounds: HorizontalBounds;
  readonly targetElevationRange: readonly [number, number];
  /** Candidate clearings remain unvalidated until slope, drainage, and runout checks pass. */
  readonly validatedSafe: false;
}

export const WORLD_BOUNDS = {
  minX: -256,
  maxX: 256,
  minZ: -256,
  maxZ: 256,
  sizeX: 512,
  sizeZ: 512,
  minElevation: 4,
  maxElevation: 112,
  gridSpacingMeters: 2,
  gridResolution: 257,
} as const;

export const REGION_BOUNDS = {
  vulnerableSlope: {
    minX: -40,
    maxX: 110,
    minZ: -210,
    maxZ: -45,
  } satisfies HorizontalBounds,
  exposedScarpFace: {
    minX: -10,
    maxX: 75,
    minZ: -165,
    maxZ: -60,
  } satisfies HorizontalBounds,
  monitoringRidge: {
    minX: -190,
    maxX: -75,
    minZ: -175,
    maxZ: -75,
  } satisfies HorizontalBounds,
  lowerSettlement: {
    minX: 10,
    maxX: 105,
    minZ: 105,
    maxZ: 195,
  } satisfies HorizontalBounds,
} as const;

export const LANDMARKS = {
  escarpmentCrest: { x: 25, y: 106, z: -230 } satisfies WorldCoordinate,
  scarpCrown: { x: 20, y: 90, z: -175 } satisfies WorldCoordinate,
  scarpMidFace: { x: 20, y: 68, z: -115 } satisfies WorldCoordinate,
  // Positioned on the roadcut crest within the cross-section band (X ~ -15..+10), clear of the X=+12 gully floor
  scarpToe: { x: -8, y: 44, z: -45 } satisfies WorldCoordinate,
  westOutcrop: { x: -25, y: 70, z: -135 } satisfies WorldCoordinate,
  eastOutcrop: { x: 78, y: 68, z: -120 } satisfies WorldCoordinate,
  monitoringPlateau: {
    center: { x: -135, y: 84, z: -120 } satisfies WorldCoordinate,
    halfWidthX: 14,
    halfDepthZ: 12,
  },
  settlementAnchor: { x: 55, y: 12, z: 145 } satisfies WorldCoordinate,
  streamConfluence: { x: -15, y: 13, z: 45 } satisfies WorldCoordinate,
} as const;

export const ROAD_CORRIDOR = {
  carriagewayHalfWidth: 3.5,
  shoulderHalfWidth: 5.0,
  blendOuterHalfWidth: 13.5,
  waypoints: [
    { id: 'W0', x: -220, y: 56, z: 10 },
    { id: 'W1', x: -155, y: 51, z: -10 },
    { id: 'W2', x: -85, y: 45, z: -18 },
    { id: 'W2b', x: -55, y: 42, z: -26 },
    { id: 'W3', x: -25, y: 39, z: -35 },
    { id: 'W4', x: 10, y: 36, z: -37 },
    { id: 'W5', x: 55, y: 32, z: -32 },
    { id: 'W6', x: 125, y: 26, z: -5 },
    { id: 'W7', x: 150, y: 20, z: 55 },
    { id: 'W8', x: 80, y: 15, z: 85 },
    { id: 'W9', x: 15, y: 11, z: 135 },
    { id: 'W10', x: -40, y: 8, z: 230 },
  ] as readonly RoadWaypoint[],
} as const;

export const ROAD_EXTENSION_CORRIDOR = {
  carriagewayHalfWidth: 3.5,
  shoulderHalfWidth: 5.0,
  startWaypointId: 'W10',
  endReason:
    'Terminates at SW foothill turnaround (-235, 126) where grades toward W0 steepen to 37-51% across 26-31 deg cross-slopes and W0 road-cut walls.',
  waypoints: [
    { id: 'W10', x: -40, y: 8, z: 230 },
    { id: 'E1', x: -56, y: 7.5, z: 233 },
    { id: 'E2', x: -82, y: 10.1, z: 233 },
    { id: 'E3', x: -114, y: 13.9, z: 232 },
    { id: 'E4', x: -148, y: 17.5, z: 230 },
    { id: 'E5', x: -182, y: 19.3, z: 227 },
    { id: 'E6', x: -210, y: 20.5, z: 215 },
    { id: 'E7', x: -226, y: 23.4, z: 192 },
    { id: 'E8', x: -233, y: 26.8, z: 162 },
    { id: 'E9', x: -235, y: 31.8, z: 128 },
  ] as readonly RoadWaypoint[],
} as const;

export const CULVERTS: readonly CulvertLocation[] = [
  {
    id: 'main-culvert',
    waypointId: 'W4',
    x: 10,
    z: -37,
    roadDeckY: 36.0,
    streambedY: 32.5,
    clearanceMeters: 3.5,
  },
  {
    id: 'western-tributary-culvert',
    waypointId: 'W2b',
    x: -55,
    z: -26,
    roadDeckY: 42.0,
    streambedY: 38.5,
    clearanceMeters: 3.5,
  },
] as const;

export const BRIDGES: readonly BridgeLocation[] = [
  {
    id: 'lower-valley-bridge',
    name: 'Lower-Valley Road Bridge',
    roadSegment: ['W9', 'W10'],
    streamId: 'downstreamRavineAndValley',
    x: -12.8456,
    z: 178.0878,
    roadDeckY: 9.4446,
    streambedY: 6.4228,
    deckToBedHeightMeters: 3.0218,
    chordIntersection: {
      x: -12.6151,
      z: 182.6987,
      roadDeckY: 9.4937,
      streambedY: 6.3075,
      deckToBedHeightMeters: 3.1862,
    },
    skewAngleDegrees: 32.93,
    channelBedWidthMeters: 15.0,
  },
] as const;

export const STREAM_PATHS = {
  mainSlopeGully: [
    { x: 5, y: 88, z: -175 },
    { x: 8, y: 66, z: -125 },
    { x: 10, y: 48, z: -75 },
    { x: 12, y: 34, z: -44 },
    { x: 10, y: 32.5, z: -37 },
  ] as readonly WorldCoordinate[],
  eastSlopeGully: [
    { x: 55, y: 85, z: -165 },
    { x: 42, y: 62, z: -115 },
    { x: 25, y: 42, z: -60 },
    { x: 12, y: 34, z: -44 },
  ] as readonly WorldCoordinate[],
  westernTributary: [
    { x: -75, y: 62, z: -145 },
    { x: -62, y: 48, z: -90 },
    { x: -55, y: 38.5, z: -26 },
    { x: -35, y: 24, z: 10 },
    { x: -15, y: 13, z: 45 },
  ] as readonly WorldCoordinate[],
  downstreamRavineAndValley: [
    { x: 10, y: 32.5, z: -37 },
    { x: 10, y: 31.5, z: -32 },
    { x: 5, y: 23, z: -5 },
    { x: -15, y: 13, z: 45 },
    { x: -20, y: 10, z: 85 },
    { x: -15, y: 7.5, z: 135 },
    { x: -10, y: 5.0, z: 235 },
  ] as readonly WorldCoordinate[],
} as const;

export const CANDIDATE_HIGHER_GROUND_AREAS: readonly CandidateClearing[] = [
  {
    id: 'area-a',
    name: 'Candidate Area A — Western Spur Clearing',
    center: { x: -160, y: 62, z: 35 },
    bounds: { minX: -185, maxX: -135, minZ: 5, maxZ: 65 },
    targetElevationRange: [58, 66],
    validatedSafe: false,
  },
  {
    id: 'area-b',
    name: 'Candidate Area B — Southeastern Plantation Crest',
    center: { x: 135, y: 34, z: 145 },
    bounds: { minX: 105, maxX: 165, minZ: 115, maxZ: 175 },
    targetElevationRange: [32, 38],
    validatedSafe: false,
  },
] as const;

export const SPAWN_POINTS = {
  // Elevated gentle W2b–W3 roadside overlook facing Region 1 scarp, roadcut cues & W4 culvert
  slopeWatch: { x: -40, y: 40.6, z: -26 } satisfies WorldCoordinate,
  roadWatch: { x: -215, y: 55.6, z: 8.5 } satisfies WorldCoordinate,
} as const;

export type WorldLayoutConfig = {
  readonly bounds: typeof WORLD_BOUNDS;
  readonly regions: typeof REGION_BOUNDS;
  readonly landmarks: typeof LANDMARKS;
  readonly road: typeof ROAD_CORRIDOR;
  readonly roadExtension?: typeof ROAD_EXTENSION_CORRIDOR;
  readonly culverts: readonly CulvertLocation[];
  readonly bridges: readonly BridgeLocation[];
  readonly streams: typeof STREAM_PATHS;
  readonly candidateAreas: readonly CandidateClearing[];
  readonly spawns: typeof SPAWN_POINTS;
};

export const DEFAULT_WORLD_LAYOUT: WorldLayoutConfig = {
  bounds: WORLD_BOUNDS,
  regions: REGION_BOUNDS,
  landmarks: LANDMARKS,
  road: ROAD_CORRIDOR,
  roadExtension: ROAD_EXTENSION_CORRIDOR,
  culverts: CULVERTS,
  bridges: BRIDGES,
  streams: STREAM_PATHS,
  candidateAreas: CANDIDATE_HIGHER_GROUND_AREAS,
  spawns: SPAWN_POINTS,
};
