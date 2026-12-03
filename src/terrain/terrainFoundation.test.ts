import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
} from '../config/worldLayout';
import {
  createTerrainHeightfield,
  getGridHeight,
  projectOntoPolyline,
  sampleCentripetalCatmullRom,
  sampleTerrainHeight,
  sampleTerrainNormal,
  sampleTerrainPoint,
  sampleTerrainSlopeDegrees,
} from './index';

const ROAD_SPLINE = sampleCentripetalCatmullRom(DEFAULT_WORLD_LAYOUT.road.waypoints, 24);

function samplePolylineWithoutRoadCrossings(
  points: readonly WorldCoordinate[],
  stepMeters = 4,
): { x: number; z: number; targetY: number }[] {
  const samples: { x: number; z: number; targetY: number }[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.round(dist / stepMeters));
    for (let s = 0; s <= steps; s++) {
      if (i > 0 && s === 0) continue;
      const t = s / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const targetY = a.y + (b.y - a.y) * t;

      // Skip road-embankment spans where the continuous drivable road crosses over a stream bed
      // (W4 culvert, W2b culvert, and the W9-W10 stream crossing around (-12.6, 182.7))
      const roadProj = projectOntoPolyline(x, z, ROAD_SPLINE);
      if (roadProj.distance >= 7.0) {
        samples.push({ x, z, targetY });
      }
    }
  }
  return samples;
}

describe('TerrainWatch Mathematical Terrain Foundation', () => {
  const grid = createTerrainHeightfield(DEFAULT_WORLD_LAYOUT);

  it('produces a 257 x 257 heightfield at 2 m spacing covering [-256, +256]', () => {
    expect(grid.resolution).toBe(257);
    expect(grid.spacingMeters).toBe(2);
    expect(grid.minX).toBe(-256);
    expect(grid.maxX).toBe(256);
    expect(grid.minZ).toBe(-256);
    expect(grid.maxZ).toBe(256);
    expect(grid.heights.length).toBe(257 * 257);
  });

  it('contains only finite values within documented world elevation bounds [4, 112] m', () => {
    let minH = Infinity;
    let maxH = -Infinity;

    for (let i = 0; i < grid.heights.length; i++) {
      const h = grid.heights[i];
      expect(Number.isFinite(h)).toBe(true);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }

    expect(minH).toBeGreaterThanOrEqual(DEFAULT_WORLD_LAYOUT.bounds.minElevation);
    expect(maxH).toBeLessThanOrEqual(DEFAULT_WORLD_LAYOUT.bounds.maxElevation);
  });

  it('generates deterministic, bit-identical heightfields for the same configuration', () => {
    const secondGrid = createTerrainHeightfield(DEFAULT_WORLD_LAYOUT);
    expect(secondGrid.heights.length).toBe(grid.heights.length);
    for (let i = 0; i < grid.heights.length; i++) {
      expect(secondGrid.heights[i]).toBe(grid.heights[i]);
    }
  });

  it('supports bilinear elevation, gradient, slope, and unit normal queries', () => {
    const exactCorner = getGridHeight(grid, 128, 128);
    expect(sampleTerrainHeight(grid, 0, 0)).toBeCloseTo(exactCorner, 5);

    // Off-grid interpolated query should lie smoothly between adjacent cells
    const sample = sampleTerrainPoint(grid, 13.3, -41.7);
    expect(Number.isFinite(sample.height)).toBe(true);
    expect(Number.isFinite(sample.slopeDegrees)).toBe(true);
    expect(sample.slopeDegrees).toBeGreaterThanOrEqual(0);
    expect(sample.slopeDegrees).toBeLessThan(90);

    const normal = sampleTerrainNormal(grid, 20, -115);
    const length = Math.hypot(normal.x, normal.y, normal.z);
    expect(length).toBeCloseTo(1, 5);
    expect(normal.y).toBeGreaterThan(0);

    // Out-of-bounds queries clamp cleanly to boundary heights
    expect(sampleTerrainHeight(grid, -999, -999)).toBeCloseTo(
      sampleTerrainHeight(grid, -256, -256),
      5,
    );
    expect(sampleTerrainHeight(grid, 999, 999)).toBeCloseTo(
      sampleTerrainHeight(grid, 256, 256),
      5,
    );

    // Monitoring plateau is graded flat while central scarp face remains steep
    expect(sampleTerrainSlopeDegrees(grid, -135, -120)).toBeLessThan(3);
    expect(sampleTerrainSlopeDegrees(grid, 20, -115)).toBeGreaterThan(15);
  });

  it('preserves relative elevations across ridge, scarp, road, ravine, and settlement', () => {
    const { landmarks, spawns, culverts } = DEFAULT_WORLD_LAYOUT;

    const crestY = sampleTerrainHeight(grid, landmarks.escarpmentCrest.x, landmarks.escarpmentCrest.z);
    const crownY = sampleTerrainHeight(grid, landmarks.scarpCrown.x, landmarks.scarpCrown.z);
    const midScarpY = sampleTerrainHeight(grid, landmarks.scarpMidFace.x, landmarks.scarpMidFace.z);
    const toeY = sampleTerrainHeight(grid, landmarks.scarpToe.x, landmarks.scarpToe.z);

    const monitorY = sampleTerrainHeight(
      grid,
      landmarks.monitoringPlateau.center.x,
      landmarks.monitoringPlateau.center.z,
    );
    const westDrawY = sampleTerrainHeight(grid, -63, -120);

    const mainCulvert = culverts[0];
    const roadAtCulvertY = sampleTerrainHeight(grid, mainCulvert.x, mainCulvert.z);
    const culvertInletY = sampleTerrainHeight(grid, mainCulvert.x, mainCulvert.z - 8);
    const culvertOutletY = sampleTerrainHeight(grid, mainCulvert.x, mainCulvert.z + 8);

    const ravineY = sampleTerrainHeight(grid, 5, -5);
    const confluenceY = sampleTerrainHeight(
      grid,
      landmarks.streamConfluence.x,
      landmarks.streamConfluence.z,
    );
    const settlementY = sampleTerrainHeight(
      grid,
      landmarks.settlementAnchor.x,
      landmarks.settlementAnchor.z,
    );
    const valleyStreamAtSettlementY = sampleTerrainHeight(grid, -15, 135);

    // Escarpment descends monotonically toward the road corridor
    expect(crestY).toBeGreaterThan(crownY);
    expect(crownY).toBeGreaterThan(midScarpY);
    expect(midScarpY).toBeGreaterThan(toeY);
    expect(toeY).toBeGreaterThan(roadAtCulvertY);

    // Monitoring ridge sits near 84 m, higher than mid-scarp and separated by the lower West Draw
    expect(monitorY).toBeCloseTo(landmarks.monitoringPlateau.center.y, 0);
    expect(monitorY).toBeGreaterThan(midScarpY);
    expect(westDrawY).toBeLessThan(monitorY - 12);
    expect(westDrawY).toBeLessThan(midScarpY - 5);

    // Road deck at W4 sits cleanly above culvert inlet/outlet stream basins
    expect(roadAtCulvertY).toBeCloseTo(mainCulvert.roadDeckY, 0);
    expect(roadAtCulvertY - culvertInletY).toBeGreaterThan(2.0);
    expect(roadAtCulvertY - culvertOutletY).toBeGreaterThan(3.0);

    // Downstream cascade: culvert outlet -> ravine -> confluence -> valley stream beside settlement
    expect(culvertOutletY).toBeGreaterThan(ravineY);
    expect(ravineY).toBeGreaterThan(confluenceY);
    expect(confluenceY).toBeGreaterThan(valleyStreamAtSettlementY);

    // Settlement terrace sits above the adjacent lower-valley stream channel
    expect(settlementY).toBeGreaterThan(valleyStreamAtSettlementY + 2.0);
    expect(settlementY).toBeGreaterThanOrEqual(9);
    expect(settlementY).toBeLessThanOrEqual(15);

    // Starting spawn heights match their expected regions
    const slopeWatchY = sampleTerrainHeight(grid, spawns.slopeWatch.x, spawns.slopeWatch.z);
    const roadWatchY = sampleTerrainHeight(grid, spawns.roadWatch.x, spawns.roadWatch.z);
    expect(slopeWatchY).toBeCloseTo(spawns.slopeWatch.y, 0);
    expect(roadWatchY).toBeCloseTo(spawns.roadWatch.y, 0);
  });

  it('carves main and eastern slope gullies below surrounding slope shoulders', () => {
    const mainGullyBed = sampleTerrainHeight(grid, 8, -125);
    const westShoulder = sampleTerrainHeight(grid, -6, -125);
    const eastRidgeBetweenGullies = sampleTerrainHeight(grid, 26, -120);
    const eastGullyBed = sampleTerrainHeight(grid, 42, -115);
    const eastShoulder = sampleTerrainHeight(grid, 56, -115);

    expect(mainGullyBed).toBeLessThan(westShoulder);
    expect(mainGullyBed).toBeLessThan(eastRidgeBetweenGullies);
    expect(eastGullyBed).toBeLessThan(eastRidgeBetweenGullies);
    expect(eastGullyBed).toBeLessThan(eastShoulder);
  });

  it('maintains smooth drivable road elevations and realistic grades along W0-W10', () => {
    for (const wp of DEFAULT_WORLD_LAYOUT.road.waypoints) {
      const h = sampleTerrainHeight(grid, wp.x, wp.z);
      expect(Math.abs(h - wp.y)).toBeLessThan(0.6);
    }

    const spline = sampleCentripetalCatmullRom(DEFAULT_WORLD_LAYOUT.road.waypoints, 16);
    for (let i = 1; i < spline.length; i++) {
      const a = spline[i - 1];
      const b = spline[i];
      const horiz = Math.hypot(b.x - a.x, b.z - a.z);
      if (horiz < 1e-3) continue;
      const ha = sampleTerrainHeight(grid, a.x, a.z);
      const hb = sampleTerrainHeight(grid, b.x, b.z);
      const gradePercent = (Math.abs(hb - ha) / horiz) * 100;
      expect(gradePercent).toBeLessThan(12.5);
    }

    // Roadcut bank immediately upslope (north) of W3-W4 should exhibit steep cut geometry
    const roadcutSlope = sampleTerrainSlopeDegrees(grid, 10, -43);
    expect(roadcutSlope).toBeGreaterThan(20);
  });

  it('keeps stream beds monotonically downhill where terrain follows the stream channels', () => {
    const { streams } = DEFAULT_WORLD_LAYOUT;

    const paths = [
      streams.mainSlopeGully,
      streams.eastSlopeGully,
      streams.westernTributary,
      streams.downstreamRavineAndValley,
    ];

    for (const path of paths) {
      const samples = samplePolylineWithoutRoadCrossings(path, 6);
      for (let i = 1; i < samples.length; i++) {
        const prevY = sampleTerrainHeight(grid, samples[i - 1].x, samples[i - 1].z);
        const currY = sampleTerrainHeight(grid, samples[i].x, samples[i].z);
        // Allow <= 0.35 m grid discretization tolerance on flat lower-valley reaches
        expect(
          currY,
          `Stream rose from (${samples[i - 1].x.toFixed(1)}, ${samples[i - 1].z.toFixed(1)}, y=${prevY.toFixed(2)}) to (${samples[i].x.toFixed(1)}, ${samples[i].z.toFixed(1)}, y=${currY.toFixed(2)})`,
        ).toBeLessThanOrEqual(prevY + 0.35);
      }

      const startY = sampleTerrainHeight(grid, samples[0].x, samples[0].z);
      const endY = sampleTerrainHeight(
        grid,
        samples[samples.length - 1].x,
        samples[samples.length - 1].z,
      );
      expect(endY).toBeLessThan(startY);
    }
  });

  it('tracks Candidate Areas A and B as unvalidated elevated clearings for later checks', () => {
    const [areaA, areaB] = DEFAULT_WORLD_LAYOUT.candidateAreas;

    // Must explicitly remain unvalidated before full slope/drainage/debris checks
    expect(areaA.validatedSafe).toBe(false);
    expect(areaB.validatedSafe).toBe(false);

    const hA = sampleTerrainHeight(grid, areaA.center.x, areaA.center.z);
    const hB = sampleTerrainHeight(grid, areaB.center.x, areaB.center.z);
    const settlementY = sampleTerrainHeight(
      grid,
      DEFAULT_WORLD_LAYOUT.landmarks.settlementAnchor.x,
      DEFAULT_WORLD_LAYOUT.landmarks.settlementAnchor.z,
    );

    expect(hA).toBeGreaterThanOrEqual(areaA.targetElevationRange[0]);
    expect(hA).toBeLessThanOrEqual(areaA.targetElevationRange[1]);

    expect(hB).toBeGreaterThanOrEqual(areaB.targetElevationRange[0]);
    expect(hB).toBeLessThanOrEqual(areaB.targetElevationRange[1]);

    // Area B sits substantially higher than the lower settlement terrace
    expect(hB).toBeGreaterThan(settlementY + 15);
  });

  it('formalizes the lower-valley road bridge (W9 -> W10 crossing) with continuous road and open stream approaches', () => {
    expect(DEFAULT_WORLD_LAYOUT.culverts).toHaveLength(2);
    expect(DEFAULT_WORLD_LAYOUT.bridges).toHaveLength(1);

    const bridge = DEFAULT_WORLD_LAYOUT.bridges[0];
    expect(bridge.id).toBe('lower-valley-bridge');
    expect(bridge.roadSegment).toEqual(['W9', 'W10']);
    expect(bridge.streamId).toBe('downstreamRavineAndValley');

    // Verify exact spline crossing lies on the W9->W10 spline & downstream valley stream segment
    const roadProj = projectOntoPolyline(bridge.x, bridge.z, ROAD_SPLINE);
    expect(roadProj.distance).toBeLessThan(0.15);
    expect(roadProj.elevation).toBeCloseTo(bridge.roadDeckY, 1);

    const streamSegment = DEFAULT_WORLD_LAYOUT.streams.downstreamRavineAndValley.slice(-2);
    const streamProj = projectOntoPolyline(bridge.x, bridge.z, streamSegment);
    expect(streamProj.distance).toBeLessThan(0.15);
    expect(streamProj.elevation).toBeCloseTo(bridge.streambedY, 1);

    // Road remains continuous from W9 through the bridge deck to W10
    const w9 = DEFAULT_WORLD_LAYOUT.road.waypoints.find((w) => w.id === 'W9')!;
    const w10 = DEFAULT_WORLD_LAYOUT.road.waypoints.find((w) => w.id === 'W10')!;
    const w9TerrainY = sampleTerrainHeight(grid, w9.x, w9.z);
    const bridgeDeckTerrainY = sampleTerrainHeight(grid, bridge.x, bridge.z);
    const w10TerrainY = sampleTerrainHeight(grid, w10.x, w10.z);

    expect(bridgeDeckTerrainY).toBeCloseTo(bridge.roadDeckY, 0);
    expect(w9TerrainY).toBeGreaterThan(bridgeDeckTerrainY);
    expect(bridgeDeckTerrainY).toBeGreaterThan(w10TerrainY);

    // Stream remains continuous and incised immediately upstream and downstream of the bridge span
    const upstreamBedY = sampleTerrainHeight(grid, -13.4, 166);
    const downstreamBedY = sampleTerrainHeight(grid, -12.2, 192);
    expect(upstreamBedY).toBeLessThan(7.2);
    expect(downstreamBedY).toBeLessThan(upstreamBedY);
    expect(downstreamBedY).toBeGreaterThan(5.4);

    // Channel banks on both sides rise above the carved streambed
    const westBankY = sampleTerrainHeight(grid, -28, bridge.z);
    const eastBankY = sampleTerrainHeight(grid, 4, bridge.z);
    expect(westBankY).toBeGreaterThan(bridge.streambedY + 1.0);
    expect(eastBankY).toBeGreaterThan(bridge.streambedY + 1.0);

    // Deck-to-bed vertical difference (> 2.5 m) leaves room for Phase 2 deck thickness + soffit opening
    expect(bridge.deckToBedHeightMeters).toBeCloseTo(bridge.roadDeckY - bridge.streambedY, 3);
    expect(bridge.deckToBedHeightMeters).toBeGreaterThan(2.5);
  });
});
