import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import { clamp, lerp } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';

export interface HouseFootprint {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly yaw: number;
  readonly wallColor: string;
  readonly roofColor: string;
}

export const ENTERABLE_HOUSE_ID = 'house-2';

export const ENTERABLE_HOUSE_INTERIOR = {
  wallThickness: 0.24,
  doorHalfWidth: 0.8, // 1.6 m wide doorway centered at local x = 0, z = +depth/2
  doorHeight: 2.35,
  furnitureBoxes: [
    // Table + 2 chairs (west-center)
    { minX: -2.42, maxX: -0.28, minZ: -0.92, maxZ: 0.02 },
    // Bed (northeast corner)
    { minX: 1.4, maxX: 2.9, minZ: -2.45, maxZ: -0.25 },
    // Storage bench/shelf (southwest corner)
    { minX: -3.05, maxX: -2.25, minZ: 0.85, maxZ: 2.25 },
  ],
} as const;

export const MONITORING_STATION = {
  hut: {
    x: -141,
    z: -122,
    width: 5.2,
    depth: 4.0,
    height: 2.8,
    yaw: Math.PI * 0.5, // Faces East (+X) toward the vulnerable slope
  },
  weatherMast: { x: -127, z: -117 },
  rainGauge: { x: -129, z: -124 },
  observationRail: {
    x: -124.5,
    z: -120,
    length: 12,
  },
} as const;

export const VILLAGE_LANE_POINTS = [
  { x: 15, y: 11, z: 135 },
  { x: 42, y: 11.8, z: 141 },
  { x: 78, y: 12.6, z: 149 },
] as const;

export interface KachhaTrackPoint {
  readonly x: number;
  readonly z: number;
}

export interface KachhaTrackSpec {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly halfWidthMeters: number;
  readonly leadsToValidatedShelter: 'area-a' | 'area-b' | null;
  readonly destinationNote: string;
  readonly points: readonly KachhaTrackPoint[];
}

/**
 * Unpaved, terrain-following rural earth escape tracks connecting settlement/road
 * corridors to safer lateral foothill terrain or Candidate Shelters without
 * crossing active gullies, streams, or the Region 1 landslide runout.
 */
export const KACHHA_TRACKS: readonly KachhaTrackSpec[] = [
  {
    id: 'kachha-pre-landslide-escape',
    name: 'Pre-Landslide Kachha Escape (W2–W2b Bypass)',
    description:
      'Drivable unpaved mountain cutoff branching south right before the W3–W5 landslide zone to join the western ridge escape route.',
    halfWidthMeters: 1.45,
    leadsToValidatedShelter: null,
    destinationNote:
      'Exits W2–W2b immediately before the W3–W5 failure zone and merges onto Western Ridge Escape Footpath clear of Region 1 runout and westernTributary.',
    points: [
      { x: -78, z: -20 },
      { x: -75, z: -8 },
      { x: -72, z: 6 },
      { x: -72, z: 24 },
      { x: -74, z: 46 },
      { x: -78, z: 70 },
    ],
  },
  {
    id: 'kachha-settlement-area-b',
    name: 'Lower Village to Area B Foothill Track',
    description:
      'Unpaved earth track looping from the settlement lane south of houses and plantation up to Candidate Area B.',
    halfWidthMeters: 1.25,
    leadsToValidatedShelter: 'area-b',
    destinationNote:
      'Reaches Candidate Area B (validated safe elevated pad outside runout and stream channels, when route ahead is clear).',
    points: [
      { x: 78, z: 149 },
      { x: 66, z: 159 },
      { x: 64, z: 176 },
      { x: 68, z: 194 },
      { x: 82, z: 206 },
      { x: 104, z: 207 },
      { x: 126, z: 202 },
      { x: 144, z: 190 },
      { x: 152, z: 174 },
      { x: 148, z: 158 },
      { x: 135, z: 145 },
    ],
  },
  {
    id: 'kachha-west-ridge-spur',
    name: 'Western Ridge Escape Footpath',
    description:
      'Lateral unpaved footpath running south from the W2 overlook strictly west of westernTributary to the lower SW road extension.',
    halfWidthMeters: 1.15,
    leadsToValidatedShelter: null,
    destinationNote:
      'Adjusted west of the sketch center line to avoid crossing westernTributary; reaches unvalidated lower-valley road junction clear of slide runout.',
    points: [
      { x: -85, z: -18 },
      { x: -84, z: -8 },
      { x: -80, z: 6 },
      { x: -76, z: 24 },
      { x: -76, z: 46 },
      { x: -80, z: 70 },
      { x: -78, z: 96 },
      { x: -73, z: 125 },
      { x: -68, z: 158 },
      { x: -65, z: 195 },
      { x: -66, z: 233 },
    ],
  },
  {
    id: 'kachha-sw-foothill-area-a',
    name: 'Southwest Foothill Switchback to Area A',
    description:
      'Worn uphill earth switchback linking the southern valley road extension onto the Candidate Area A spur clearing.',
    halfWidthMeters: 1.15,
    leadsToValidatedShelter: 'area-a',
    destinationNote:
      'Reaches Candidate Area A (validated safe western clearing when lower-valley approach is unobstructed).',
    points: [
      { x: -134, z: 231 },
      { x: -136, z: 204 },
      { x: -144, z: 174 },
      { x: -158, z: 144 },
      { x: -176, z: 118 },
      { x: -188, z: 94 },
      { x: -166, z: 76 },
      { x: -138, z: 56 },
      { x: -148, z: 48 },
      { x: -160, z: 35 },
    ],
  },
] as const;

export const KACHHA_TURNOFF_SIGNS = [
  {
    id: 'turnoff-pre-landslide',
    x: -81.0,
    z: -16.5,
    yaw: 0.45,
    title: 'KACHHA ESCAPE',
    subtitle: 'Bypass Landslide',
  },
  {
    id: 'turnoff-pre-bridge-settlement',
    x: 18.5,
    z: 131.5,
    yaw: -1.15,
    title: 'KACHHA DETOUR',
    subtitle: 'Bridge Ahead -> Area B',
  },
] as const;

export const HOUSE_ROAD_MIN_CLEARANCE = 13.0;
export const HOUSE_LANE_MIN_CLEARANCE = 8.0;

export const SETTLEMENT_HOUSES: readonly HouseFootprint[] = [
  // Relocated from (32, 124) which intersected W8->W9 to a clear plot on the lower settlement terrace
  { id: 'house-1', x: 42, z: 176, width: 6.2, depth: 5.0, height: 2.9, yaw: 0.14, wallColor: '#d9ceb8', roofColor: '#8d4832' },
  { id: 'house-2', x: 52, z: 125, width: 7.0, depth: 5.4, height: 3.1, yaw: -0.08, wallColor: '#e2d7c3', roofColor: '#964f37' },
  { id: 'house-3', x: 74, z: 131, width: 5.8, depth: 4.8, height: 2.8, yaw: 0.22, wallColor: '#cfc2ab', roofColor: '#84432e' },
  { id: 'house-4', x: 36, z: 158, width: 6.4, depth: 5.2, height: 3.0, yaw: -0.14, wallColor: '#dcd1bc', roofColor: '#8c4731' },
  { id: 'house-5', x: 58, z: 162, width: 7.4, depth: 5.6, height: 3.2, yaw: 0.06, wallColor: '#e0d3bd', roofColor: '#995239' },
  { id: 'house-6', x: 81, z: 167, width: 5.6, depth: 4.6, height: 2.7, yaw: -0.22, wallColor: '#d2c5ae', roofColor: '#83412d' },
] as const;

export const PLANTATION_PATCH_BOUNDS = {
  minX: 70,
  maxX: 114,
  minZ: 144,
  maxZ: 200,
  rowSpacing: 6.5,
  plantSpacing: 5.5,
} as const;

export const CANDIDATE_SHELTERS = [
  {
    id: 'candidate-shelter-a',
    clearingId: DEFAULT_WORLD_LAYOUT.candidateAreas[0].id,
    label: 'CANDIDATE SHELTER A',
    sublabel: 'Unvalidated Higher Ground',
    x: DEFAULT_WORLD_LAYOUT.candidateAreas[0].center.x,
    z: DEFAULT_WORLD_LAYOUT.candidateAreas[0].center.z,
    yaw: 0.35,
  },
  {
    id: 'candidate-shelter-b',
    clearingId: DEFAULT_WORLD_LAYOUT.candidateAreas[1].id,
    label: 'CANDIDATE SHELTER B',
    sublabel: 'Unvalidated Higher Ground',
    x: DEFAULT_WORLD_LAYOUT.candidateAreas[1].center.x,
    z: DEFAULT_WORLD_LAYOUT.candidateAreas[1].center.z,
    yaw: -0.45,
  },
] as const;

/**
 * Computes the grounded masonry plinth / interior floor elevation for a house footprint.
 */
export function computeHouseFoundation(
  house: HouseFootprint,
  heightfield: TerrainHeightfield,
): { baseMinY: number; plinthTopY: number } {
  const hw = house.width * 0.5;
  const hd = house.depth * 0.5;
  const baseMinY = Math.min(
    sampleTerrainHeight(heightfield, house.x, house.z),
    sampleTerrainHeight(heightfield, house.x - hw, house.z - hd),
    sampleTerrainHeight(heightfield, house.x + hw, house.z - hd),
    sampleTerrainHeight(heightfield, house.x - hw, house.z + hd),
    sampleTerrainHeight(heightfield, house.x + hw, house.z + hd),
  );
  const centerY = sampleTerrainHeight(heightfield, house.x, house.z);
  const plinthTopY = Math.max(centerY + 0.25, baseMinY + 0.65);
  return { baseMinY, plinthTopY };
}

/**
 * Transforms world (x, z) into a house's local rotated XZ frame.
 */
export function worldToHouseLocal(
  house: HouseFootprint,
  wx: number,
  wz: number,
): { lx: number; lz: number } {
  const dx = wx - house.x;
  const dz = wz - house.z;
  const cos = Math.cos(house.yaw);
  const sin = Math.sin(house.yaw);
  // Inverse Y-rotation matrix for Three.js rotation.y = yaw
  return {
    lx: dx * cos - dz * sin,
    lz: dx * sin + dz * cos,
  };
}

/**
 * Returns the walkable floor or entrance-step Y elevation when inside/entering the
 * enterable house, or null when outside.
 */
export function sampleEnterableHouseFloorY(
  wx: number,
  wz: number,
  house: HouseFootprint,
  floorY: number,
  heightfield: TerrainHeightfield,
): { floorY: number; inside: boolean } | null {
  const { lx, lz } = worldToHouseLocal(house, wx, wz);
  const hw = house.width * 0.5;
  const hd = house.depth * 0.5;

  // Inside interior walls
  if (Math.abs(lx) <= hw - 0.15 && Math.abs(lz) <= hd - 0.15) {
    return { floorY, inside: true };
  }

  // Smooth transition across south doorway steps (lz from hd+1.15 up to hd-0.15)
  if (Math.abs(lx) <= 1.1 && lz >= hd - 0.15 && lz <= hd + 1.15) {
    const t = clamp((hd + 1.15 - lz) / 1.3, 0, 1);
    const groundY = sampleTerrainHeight(heightfield, wx, wz);
    return {
      floorY: lerp(groundY, floorY, t),
      inside: lz <= hd,
    };
  }

  return null;
}
