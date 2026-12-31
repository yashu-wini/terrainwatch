import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import {
  projectOntoPolyline,
  sampleCentripetalCatmullRom,
} from '../terrain/mathHelpers';
import {
  sampleTerrainHeight,
  sampleTerrainSlopeDegrees,
} from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { clusterDensity2D, createSeededRng } from './seededRng';
import {
  CANDIDATE_SHELTERS,
  KACHHA_TRACKS,
  MONITORING_STATION,
  PLANTATION_PATCH_BOUNDS,
  SETTLEMENT_HOUSES,
  VILLAGE_LANE_POINTS,
} from './settlementLayout';
import { TILTING_TREE_ANCHORS } from '../simulation/cueCatalog';

export interface InstancePlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yaw: number;
  readonly toneShift: number;
}

export interface EnvironmentPlacements {
  readonly tallTrees: readonly InstancePlacement[];
  readonly broadleafTrees: readonly InstancePlacement[];
  readonly palms: readonly InstancePlacement[];
  readonly bushes: readonly InstancePlacement[];
  readonly grassClumps: readonly InstancePlacement[];
  readonly rocks: readonly InstancePlacement[];
  readonly plantationShrubs: readonly InstancePlacement[];
}

function minDistanceToStreams(
  x: number,
  z: number,
  streams: readonly (readonly WorldCoordinate[])[],
): number {
  let minDist = Infinity;
  for (const s of streams) {
    const proj = projectOntoPolyline(x, z, s);
    if (proj.distance < minDist) minDist = proj.distance;
  }
  return minDist;
}

function isInsideExcludedZones(
  x: number,
  z: number,
  roadSpline: readonly WorldCoordinate[],
  extRoadSpline: readonly WorldCoordinate[],
  kachhaSplines: readonly (readonly WorldCoordinate[])[],
  streams: readonly (readonly WorldCoordinate[])[],
  layout: WorldLayoutConfig,
  clearanceMargin: number,
  isTreeOrPalm = false,
): boolean {
  // Keep clear of main road corridor (extra clearance for wide tree canopies so none touch asphalt)
  const roadProj = projectOntoPolyline(x, z, roadSpline);
  const baseRoadClearance = isTreeOrPalm ? 9.5 : 6.8;
  if (roadProj.distance < baseRoadClearance + clearanceMargin) return true;

  // Keep clear of southwest road extension corridor
  if (extRoadSpline.length > 1) {
    const extProj = projectOntoPolyline(x, z, extRoadSpline);
    if (extProj.distance < baseRoadClearance + clearanceMargin) return true;
  }

  // Extra clearance around culvert & bridge approaches
  for (const culvert of layout.culverts) {
    if (Math.hypot(x - culvert.x, z - culvert.z) < 12 + clearanceMargin) return true;
  }
  for (const bridge of layout.bridges) {
    if (Math.hypot(x - bridge.x, z - bridge.z) < 14 + clearanceMargin) return true;
  }

  // Keep clear of village lane
  const laneProj = projectOntoPolyline(x, z, VILLAGE_LANE_POINTS);
  if (laneProj.distance < (isTreeOrPalm ? 6.8 : 4.5) + clearanceMargin) return true;

  // Keep clear of kachha escape tracks so footpaths stay unobstructed and walkable
  const kachhaClearance = isTreeOrPalm ? 3.2 : 2.0;
  for (const kSpline of kachhaSplines) {
    if (projectOntoPolyline(x, z, kSpline).distance < kachhaClearance + clearanceMargin) {
      return true;
    }
  }

  // Keep clear of streams and gullies
  const streamDist = minDistanceToStreams(x, z, streams);
  const streamExclusion = z > 40 ? 9.5 : 6.2;
  if (streamDist < streamExclusion + clearanceMargin) return true;

  // Keep Monitoring Plateau clearing open
  const mon = layout.landmarks.monitoringPlateau.center;
  if (Math.hypot(x - mon.x, z - mon.z) < 17 + clearanceMargin) return true;
  if (Math.hypot(x - MONITORING_STATION.hut.x, z - MONITORING_STATION.hut.z) < 7) return true;

  // Keep Settlement houses clear
  for (const house of SETTLEMENT_HOUSES) {
    if (Math.hypot(x - house.x, z - house.z) < 7.5 + clearanceMargin) return true;
  }

  // Keep Candidate Shelters A and B clearings open
  for (const shelter of CANDIDATE_SHELTERS) {
    if (Math.hypot(x - shelter.x, z - shelter.z) < 16 + clearanceMargin) return true;
  }

  // Reserve space for dynamic tilting-tree warning cues on scarp margins
  for (const anchor of TILTING_TREE_ANCHORS) {
    if (Math.hypot(x - anchor.x, z - anchor.z) < 4.0 + clearanceMargin) return true;
  }

  return false;
}

function isInsideExposedScarpCore(
  x: number,
  z: number,
  layout: WorldLayoutConfig,
): boolean {
  const scarp = layout.regions.exposedScarpFace;
  return (
    x >= scarp.minX + 2 &&
    x <= scarp.maxX - 4 &&
    z >= scarp.minZ + 4 &&
    z <= scarp.maxZ - 2
  );
}

/**
 * Deterministically generates all non-uniform Western Ghats vegetation, plantation,
 * and rock placements grounded directly onto the TerrainHeightfield.
 */
export function generateEnvironmentPlacements(
  heightfield: TerrainHeightfield,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
  seed = 20261201,
): EnvironmentPlacements {
  const rng = createSeededRng(seed);
  const roadSpline = sampleCentripetalCatmullRom(layout.road.waypoints, 24);
  const extRoadSpline =
    layout.roadExtension && layout.roadExtension.waypoints.length >= 2
      ? sampleCentripetalCatmullRom(layout.roadExtension.waypoints, 24)
      : [];
  const kachhaSplines = KACHHA_TRACKS.map((track) =>
    sampleCentripetalCatmullRom(
      track.points.map((p) => ({ x: p.x, y: 0, z: p.z })),
      14,
    ),
  );
  const allStreams: readonly (readonly WorldCoordinate[])[] = [
    layout.streams.mainSlopeGully,
    layout.streams.eastSlopeGully,
    layout.streams.westernTributary,
    layout.streams.downstreamRavineAndValley,
  ];

  const tallTrees: InstancePlacement[] = [];
  const broadleafTrees: InstancePlacement[] = [];
  const palms: InstancePlacement[] = [];
  const bushes: InstancePlacement[] = [];
  const grassClumps: InstancePlacement[] = [];
  const rocks: InstancePlacement[] = [];
  const plantationShrubs: InstancePlacement[] = [];

  const minBound = layout.bounds.minX + 10;
  const maxBound = layout.bounds.maxX - 10;
  const span = maxBound - minBound;

  // 1. Tall & Broadleaf Western Ghats trees (non-uniform clusters, clear of exposed scarp core)
  let attempts = 0;
  while ((tallTrees.length < 340 || broadleafTrees.length < 300) && attempts < 5500) {
    attempts++;
    const x = minBound + rng() * span;
    const z = minBound + rng() * span;
    const yaw = rng() * Math.PI * 2;
    const toneShift = (rng() - 0.5) * 0.14;

    if (isInsideExposedScarpCore(x, z, layout)) continue;
    if (isInsideExcludedZones(x, z, roadSpline, extRoadSpline, kachhaSplines, allStreams, layout, 1.5, true)) continue;

    // Keep plantation patch free for neat plantation rows
    if (
      x >= PLANTATION_PATCH_BOUNDS.minX &&
      x <= PLANTATION_PATCH_BOUNDS.maxX &&
      z >= PLANTATION_PATCH_BOUNDS.minZ &&
      z <= PLANTATION_PATCH_BOUNDS.maxZ
    ) {
      continue;
    }

    const density = clusterDensity2D(x, z);
    if (rng() > density * 0.92) continue;

    const slope = sampleTerrainSlopeDegrees(heightfield, x, z);
    if (slope > 33) continue;

    const y = sampleTerrainHeight(heightfield, x, z);
    // Keep slightly sparser on lower settlement floor so hamlet stays legible
    if (
      x >= layout.regions.lowerSettlement.minX &&
      x <= layout.regions.lowerSettlement.maxX &&
      z >= layout.regions.lowerSettlement.minZ &&
      z <= layout.regions.lowerSettlement.maxZ &&
      rng() < 0.72
    ) {
      continue;
    }

    if (tallTrees.length < 340 && rng() < 0.52) {
      tallTrees.push({
        x,
        y: y - 0.45,
        z,
        scale: 0.85 + rng() * 0.6,
        yaw,
        toneShift,
      });
    } else if (broadleafTrees.length < 300) {
      broadleafTrees.push({
        x,
        y: y - 0.4,
        z,
        scale: 0.8 + rng() * 0.55,
        yaw,
        toneShift,
      });
    }
  }

  // 2. Tropical Palms (warm lower valley, settlement outskirts, foothills Y < 36 m)
  attempts = 0;
  while (palms.length < 85 && attempts < 2200) {
    attempts++;
    const x = -95 + rng() * 265;
    const z = 15 + rng() * 215;
    if (isInsideExcludedZones(x, z, roadSpline, extRoadSpline, kachhaSplines, allStreams, layout, 1.2, true)) continue;

    const y = sampleTerrainHeight(heightfield, x, z);
    const slope = sampleTerrainSlopeDegrees(heightfield, x, z);
    if (y > 38 || slope > 22) continue;

    palms.push({
      x,
      y: y - 0.15,
      z,
      scale: 0.85 + rng() * 0.45,
      yaw: rng() * Math.PI * 2,
      toneShift: (rng() - 0.5) * 0.1,
    });
  }

  // 3. Bushes & understory shrubs
  attempts = 0;
  while (bushes.length < 360 && attempts < 4000) {
    attempts++;
    const x = minBound + rng() * span;
    const z = minBound + rng() * span;

    if (isInsideExposedScarpCore(x, z, layout)) continue;
    if (isInsideExcludedZones(x, z, roadSpline, extRoadSpline, kachhaSplines, allStreams, layout, 0.5)) continue;

    const slope = sampleTerrainSlopeDegrees(heightfield, x, z);
    if (slope > 35) continue;

    const density = clusterDensity2D(x + 35, z - 20);
    if (rng() > density * 0.95) continue;

    const y = sampleTerrainHeight(heightfield, x, z);
    bushes.push({
      x,
      y: y - 0.15,
      z,
      scale: 0.7 + rng() * 0.7,
      yaw: rng() * Math.PI * 2,
      toneShift: (rng() - 0.5) * 0.12,
    });
  }

  // 4. Grass & fern clumps in clearings and lower valley
  attempts = 0;
  while (grassClumps.length < 420 && attempts < 4000) {
    attempts++;
    const x = minBound + rng() * span;
    const z = minBound + rng() * span;

    if (isInsideExposedScarpCore(x, z, layout)) continue;
    if (isInsideExcludedZones(x, z, roadSpline, extRoadSpline, kachhaSplines, allStreams, layout, 0.2)) continue;

    const slope = sampleTerrainSlopeDegrees(heightfield, x, z);
    if (slope > 25) continue;

    const y = sampleTerrainHeight(heightfield, x, z);
    grassClumps.push({
      x,
      y: y - 0.08,
      z,
      scale: 0.75 + rng() * 0.7,
      yaw: rng() * Math.PI * 2,
      toneShift: (rng() - 0.5) * 0.12,
    });
  }

  // 5. Rocks & weathered boulders (clustered around outcrops, ravine flanks & steep slopes)
  const rockAnchors = [
    layout.landmarks.westOutcrop,
    layout.landmarks.eastOutcrop,
    { x: 10, y: 23, z: -5 },
    { x: -12, y: 44, z: -46 },
    { x: 35, y: 40, z: -42 },
  ];

  // Anchor rock clusters around documented outcrop shoulders & ravine ledges
  for (const anchor of rockAnchors) {
    for (let k = 0; k < 22; k++) {
      const angle = rng() * Math.PI * 2;
      const dist = 3 + rng() * 22;
      const x = anchor.x + Math.cos(angle) * dist;
      const z = anchor.z + Math.sin(angle) * dist;
      if (isInsideExcludedZones(x, z, roadSpline, extRoadSpline, kachhaSplines, allStreams, layout, 0.0)) continue;
      const y = sampleTerrainHeight(heightfield, x, z);
      const scale = 0.65 + rng() * 1.45;
      rocks.push({
        x,
        y: y - 0.25 * scale,
        z,
        scale,
        yaw: rng() * Math.PI * 2,
        toneShift: (rng() - 0.5) * 0.14,
      });
    }
  }

  // Additional scattered hillside boulders
  attempts = 0;
  while (rocks.length < 190 && attempts < 2200) {
    attempts++;
    const x = minBound + rng() * span;
    const z = minBound + rng() * span;
    if (isInsideExcludedZones(x, z, roadSpline, extRoadSpline, kachhaSplines, allStreams, layout, 0.2)) continue;

    const slope = sampleTerrainSlopeDegrees(heightfield, x, z);
    if (slope < 18 && rng() < 0.78) continue;

    const y = sampleTerrainHeight(heightfield, x, z);
    const scale = 0.55 + rng() * 1.1;
    rocks.push({
      x,
      y: y - 0.22 * scale,
      z,
      scale,
      yaw: rng() * Math.PI * 2,
      toneShift: (rng() - 0.5) * 0.14,
    });
  }

  // 6. Neat coffee / spice plantation rows near Lower Settlement
  for (
    let px = PLANTATION_PATCH_BOUNDS.minX;
    px <= PLANTATION_PATCH_BOUNDS.maxX;
    px += PLANTATION_PATCH_BOUNDS.rowSpacing
  ) {
    for (
      let pz = PLANTATION_PATCH_BOUNDS.minZ;
      pz <= PLANTATION_PATCH_BOUNDS.maxZ;
      pz += PLANTATION_PATCH_BOUNDS.plantSpacing
    ) {
      const x = px + (rng() - 0.5) * 0.8;
      const z = pz + (rng() - 0.5) * 0.8;
      if (isInsideExcludedZones(x, z, roadSpline, extRoadSpline, kachhaSplines, allStreams, layout, 0.3)) continue;
      const y = sampleTerrainHeight(heightfield, x, z);
      plantationShrubs.push({
        x,
        y: y - 0.12,
        z,
        scale: 0.85 + rng() * 0.3,
        yaw: rng() * Math.PI * 2,
        toneShift: (rng() - 0.5) * 0.08,
      });
    }
  }

  return {
    tallTrees,
    broadleafTrees,
    palms,
    bushes,
    grassClumps,
    rocks,
    plantationShrubs,
  };
}
