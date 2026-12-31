import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import { projectOntoPolyline, sampleCentripetalCatmullRom } from '../terrain/mathHelpers';
import {
  buildTerrainSkirtGeometry,
  createTerrainHeightfield,
  sampleTerrainHeight,
} from '../terrain/index';
import {
  CANDIDATE_SHELTERS,
  HOUSE_LANE_MIN_CLEARANCE,
  HOUSE_ROAD_MIN_CLEARANCE,
  KACHHA_TRACKS,
  MONITORING_STATION,
  SETTLEMENT_HOUSES,
  VILLAGE_LANE_POINTS,
  buildKachhaTrackGeometries,
  buildRoadExtensionGeometries,
  buildRoadGeometries,
  buildStreamRibbonGeometry,
  generateEnvironmentPlacements,
} from './index';
import { createInitialLandslideState } from '../simulation/landslideModel';
import { evaluateCandidateShelters } from '../simulation/shelterEvaluation';

describe('TerrainWatch Static Environment (Task 1)', () => {
  const layout = DEFAULT_WORLD_LAYOUT;
  const heightfield = createTerrainHeightfield(layout);
  const roadGeometries = buildRoadGeometries(heightfield, layout);
  const placements = generateEnvironmentPlacements(heightfield, layout);

  it('aligns the full W0-W10 road ribbon, shoulders, and markings cleanly above the terrain', () => {
    const w0 = layout.road.waypoints[0];
    const w10 = layout.road.waypoints[layout.road.waypoints.length - 1];
    const first = roadGeometries.stations[0];
    const last = roadGeometries.stations[roadGeometries.stations.length - 1];

    expect(roadGeometries.stations.length).toBeGreaterThan(600);
    expect(first.x).toBeCloseTo(w0.x, 3);
    expect(first.z).toBeCloseTo(w0.z, 3);
    expect(last.x).toBeCloseTo(w10.x, 3);
    expect(last.z).toBeCloseTo(w10.z, 3);

    let maxErr = 0;
    for (const s of roadGeometries.stations) {
      const terrainY = sampleTerrainHeight(heightfield, s.x, s.z);
      const err = Math.abs(s.y - terrainY);
      if (err > maxErr) maxErr = err;
    }
    expect(maxErr).toBeLessThan(0.05);

    const pos = roadGeometries.roadSurface.getAttribute('position');
    expect(pos.count).toBe(roadGeometries.stations.length * 2);
    expect(roadGeometries.retainingWall.getAttribute('position').count).toBeGreaterThan(20);

    // Every road ribbon cross-section (edges, quarter points, center) across W0-W10 must sit above terrain
    let buriedVertexCount = 0;
    let buriedCenterCount = 0;
    let buriedQuarterCount = 0;
    let floatingVertexCount = 0;
    const crossings = [
      ...layout.culverts.map((c) => ({ x: c.x, z: c.z, radius: 10.5 })),
      ...layout.bridges.map((b) => ({ x: b.x, z: b.z, radius: 16.5 })),
    ];
    for (let i = 0; i < pos.count; i++) {
      const rx = pos.getX(i);
      const ry = pos.getY(i);
      const rz = pos.getZ(i);
      const groundY = sampleTerrainHeight(heightfield, rx, rz);
      const clearance = ry - groundY;
      if (clearance < 0.05) buriedVertexCount++;
      const nearCrossing = crossings.some((c) => Math.hypot(rx - c.x, rz - c.z) < c.radius);
      if (!nearCrossing && clearance > 0.65) floatingVertexCount++;
    }
    for (let i = 0; i < roadGeometries.stations.length; i++) {
      const s = roadGeometries.stations[i];
      const ly = pos.getY(i * 2);
      const ry = pos.getY(i * 2 + 1);
      const midY = (ly + ry) * 0.5;
      const gMid = sampleTerrainHeight(heightfield, s.x, s.z);
      if (midY - gMid < 0.05) buriedCenterCount++;

      const q1Y = ly * 0.75 + ry * 0.25;
      const q3Y = ly * 0.25 + ry * 0.75;
      const gQ1 = sampleTerrainHeight(heightfield, s.x - s.rx * 1.725, s.z - s.rz * 1.725);
      const gQ3 = sampleTerrainHeight(heightfield, s.x + s.rx * 1.725, s.z + s.rz * 1.725);
      if (q1Y - gQ1 < 0.05 || q3Y - gQ3 < 0.05) buriedQuarterCount++;
    }

    const clPos = roadGeometries.centerLine.getAttribute('position');
    let buriedCenterLineCount = 0;
    for (let i = 0; i < clPos.count; i++) {
      const cx = clPos.getX(i);
      const cy = clPos.getY(i);
      const cz = clPos.getZ(i);
      const groundY = sampleTerrainHeight(heightfield, cx, cz);
      if (cy < groundY + 0.16) buriedCenterLineCount++;
    }

    expect(buriedVertexCount).toBe(0);
    expect(buriedCenterCount).toBe(0);
    expect(buriedQuarterCount).toBe(0);
    expect(buriedCenterLineCount).toBe(0);
    expect(floatingVertexCount).toBe(0);
  });

  it('builds continuous downhill water ribbons passing beneath culverts and the lower-valley bridge', () => {
    const streamGeom = buildStreamRibbonGeometry(
      {
        id: 'downstreamRavineAndValley',
        points: layout.streams.downstreamRavineAndValley,
        startWidth: 3.8,
        endWidth: 9.2,
        surfaceOffsetY: 0.45,
      },
      heightfield,
      layout,
    );

    const pos = streamGeom.getAttribute('position');
    expect(pos.count).toBeGreaterThan(30);

    // Sample centerline midpoints between left/right ribbon vertices; must stay strictly downhill
    // and beneath the road deck at W4 (36m) and Lower-Valley Bridge (9.44m)
    let prevMidY = Infinity;
    let passedUnderW4 = false;
    let passedUnderBridge = false;
    const w4 = layout.culverts[0];
    const bridge = layout.bridges[0];

    for (let i = 0; i < pos.count; i += 2) {
      const mx = (pos.getX(i) + pos.getX(i + 1)) * 0.5;
      const my = (pos.getY(i) + pos.getY(i + 1)) * 0.5;
      const mz = (pos.getZ(i) + pos.getZ(i + 1)) * 0.5;

      expect(Number.isFinite(my)).toBe(true);
      expect(my).toBeLessThanOrEqual(prevMidY + 0.15);
      prevMidY = my;

      if (Math.hypot(mx - w4.x, mz - w4.z) < 4.0) {
        passedUnderW4 = true;
        expect(my).toBeLessThan(w4.roadDeckY - 2.0);
      }
      if (Math.hypot(mx - bridge.x, mz - bridge.z) < 4.0) {
        passedUnderBridge = true;
        expect(my).toBeLessThan(bridge.roadDeckY - 2.0);
      }
    }

    expect(passedUnderW4).toBe(true);
    expect(passedUnderBridge).toBe(true);
    streamGeom.dispose();
  });

  it('places vegetation and rocks deterministically outside road, streams, scarp core, and clearings', () => {
    const secondRun = generateEnvironmentPlacements(heightfield, layout);
    expect(placements.tallTrees.length).toBeGreaterThan(250);
    expect(placements.broadleafTrees.length).toBeGreaterThan(200);
    expect(placements.palms.length).toBeGreaterThan(50);
    expect(placements.bushes.length).toBeGreaterThan(250);
    expect(placements.grassClumps.length).toBeGreaterThan(300);
    expect(placements.rocks.length).toBeGreaterThan(100);
    expect(placements.plantationShrubs.length).toBeGreaterThan(40);
    expect(placements.tallTrees[0]).toEqual(secondRun.tallTrees[0]);

    const roadSpline = sampleCentripetalCatmullRom(layout.road.waypoints, 24);
    const scarp = layout.regions.exposedScarpFace;

    // Trees must not cover the exposed scarp face or sit on the carriageway
    let scarpTreeViolation = 0;
    let roadTreeViolation = 0;
    let floatingTreeViolation = 0;

    for (const t of [...placements.tallTrees, ...placements.broadleafTrees, ...placements.palms]) {
      if (
        t.x >= scarp.minX + 3 &&
        t.x <= scarp.maxX - 5 &&
        t.z >= scarp.minZ + 5 &&
        t.z <= scarp.maxZ - 3
      ) {
        scarpTreeViolation++;
      }
      const roadProj = projectOntoPolyline(t.x, t.z, roadSpline);
      if (roadProj.distance < 9.4) {
        roadTreeViolation++;
      }
      const groundY = sampleTerrainHeight(heightfield, t.x, t.z);
      if (t.y > groundY + 0.05 || t.y < groundY - 0.8) {
        floatingTreeViolation++;
      }
    }

    expect(scarpTreeViolation).toBe(0);
    expect(roadTreeViolation).toBe(0);
    expect(floatingTreeViolation).toBe(0);
  });

  it('grounds monitoring station, settlement houses, and candidate shelters cleanly on terrain', () => {
    const monGroundY = sampleTerrainHeight(
      heightfield,
      MONITORING_STATION.hut.x,
      MONITORING_STATION.hut.z,
    );
    expect(monGroundY).toBeCloseTo(layout.landmarks.monitoringPlateau.center.y, 0);

    for (const house of SETTLEMENT_HOUSES) {
      const hy = sampleTerrainHeight(heightfield, house.x, house.z);
      expect(hy).toBeGreaterThanOrEqual(8.5);
      expect(hy).toBeLessThanOrEqual(15.5);

      const roadDist = projectOntoPolyline(house.x, house.z, roadGeometries.stations).distance;
      const laneDist = projectOntoPolyline(house.x, house.z, VILLAGE_LANE_POINTS).distance;
      expect(roadDist).toBeGreaterThanOrEqual(HOUSE_ROAD_MIN_CLEARANCE);
      expect(laneDist).toBeGreaterThanOrEqual(HOUSE_LANE_MIN_CLEARANCE);
    }

    expect(CANDIDATE_SHELTERS).toHaveLength(2);
    for (const shelter of CANDIDATE_SHELTERS) {
      expect(shelter.label).toContain('CANDIDATE SHELTER');
      expect(shelter.label).not.toContain('SAFE ZONE');
      const sy = sampleTerrainHeight(heightfield, shelter.x, shelter.z);
      expect(Number.isFinite(sy)).toBe(true);
    }
  });

  it('builds closed perimeter terrain skirts down to -12 m without missing triangles', () => {
    const skirt = buildTerrainSkirtGeometry(heightfield, -12);
    const pos = skirt.getAttribute('position');
    const index = skirt.getIndex()!;
    expect(pos.count).toBe(257 * 2 * 4);
    expect(index.count).toBe(256 * 2 * 3 * 4);
    skirt.dispose();
  });

  it('builds a terrain-conforming southwest road extension clear of streams and vegetation', () => {
    const ext = buildRoadExtensionGeometries(heightfield, layout);
    expect(ext).not.toBeNull();
    if (!ext) return;

    const w10 = layout.road.waypoints[layout.road.waypoints.length - 1];
    const first = ext.stations[0];
    const last = ext.stations[ext.stations.length - 1];
    expect(first.x).toBeCloseTo(w10.x, 3);
    expect(first.z).toBeCloseTo(w10.z, 3);
    expect(last.z).toBeLessThan(140);
    expect(ext.stations[ext.stations.length - 1].cumulativeDistance).toBeGreaterThan(240);

    // Zero buried or floating vertices across left, center, and right columns of roadSurface
    const pos = ext.roadSurface.getAttribute('position');
    expect(pos.count).toBe(ext.stations.length * 3);
    let buried = 0;
    let floating = 0;
    for (let i = 0; i < pos.count; i++) {
      const rx = pos.getX(i);
      const ry = pos.getY(i);
      const rz = pos.getZ(i);
      const gy = sampleTerrainHeight(heightfield, rx, rz);
      const clearance = ry - gy;
      if (clearance < 0.05) buried++;
      if (clearance > 0.72) floating++;
    }
    expect(buried).toBe(0);
    expect(floating).toBe(0);

    // Must not cross any stream channel or overlap trees
    const streams = Object.values(layout.streams);
    let minStreamDist = Infinity;
    for (const s of ext.stations) {
      for (const stream of streams) {
        const d = projectOntoPolyline(s.x, s.z, stream).distance;
        if (d < minStreamDist) minStreamDist = d;
      }
    }
    expect(minStreamDist).toBeGreaterThanOrEqual(25);

    const extSpline = ext.stations.map((s) => ({ x: s.x, y: s.y, z: s.z }));
    let treeViolation = 0;
    for (const t of [...placements.tallTrees, ...placements.broadleafTrees, ...placements.palms]) {
      if (projectOntoPolyline(t.x, t.z, extSpline).distance < 9.4) {
        treeViolation++;
      }
    }
    expect(treeViolation).toBe(0);

    ext.roadSurface.dispose();
    ext.roadShoulders.dispose();
    ext.centerLine.dispose();
    ext.turnaroundApron.dispose();
  });

  it('builds walkable, stream-free kachha escape tracks conforming cleanly to terrain and shelter checks', () => {
    expect(KACHHA_TRACKS.length).toBeGreaterThanOrEqual(2);
    const streams = Object.values(layout.streams);
    const scarp = layout.regions.exposedScarpFace;
    const fz = createInitialLandslideState(1042, heightfield, 'gradual-monsoon', layout).failureZone;
    const shelterReport = evaluateCandidateShelters(heightfield, fz, layout);

    for (const track of KACHHA_TRACKS) {
      const geom = buildKachhaTrackGeometries(track, heightfield);
      const bedPos = geom.earthBed.getAttribute('position');
      const rutPos = geom.wheelRuts.getAttribute('position');

      let buried = 0;
      let floating = 0;
      for (let i = 0; i < bedPos.count; i++) {
        const x = bedPos.getX(i);
        const y = bedPos.getY(i);
        const z = bedPos.getZ(i);
        const gy = sampleTerrainHeight(heightfield, x, z);
        const cl = y - gy;
        if (cl < 0.03) buried++;
        if (cl > 0.25) floating++;

        for (const stream of streams) {
          expect(projectOntoPolyline(x, z, stream).distance).toBeGreaterThan(22);
        }
        const insideScarp =
          x >= scarp.minX && x <= scarp.maxX && z >= scarp.minZ && z <= scarp.maxZ;
        expect(insideScarp).toBe(false);
      }

      for (let i = 0; i < rutPos.count; i++) {
        const gy = sampleTerrainHeight(heightfield, rutPos.getX(i), rutPos.getZ(i));
        expect(rutPos.getY(i) - gy).toBeGreaterThan(0.05);
        expect(rutPos.getY(i) - gy).toBeLessThan(0.25);
      }

      expect(buried).toBe(0);
      expect(floating).toBe(0);

      // Shelter labeling honesty check
      if (track.leadsToValidatedShelter) {
        const evalEntry = shelterReport.evaluations.find((e) => e.id === track.leadsToValidatedShelter);
        expect(evalEntry?.validatedSafe).toBe(true);
      }

      // Trees must not block kachha tracks
      const kSpline = track.points.map((p) => ({ x: p.x, y: 0, z: p.z }));
      for (const t of [...placements.tallTrees, ...placements.broadleafTrees, ...placements.palms]) {
        expect(projectOntoPolyline(t.x, t.z, kSpline).distance).toBeGreaterThanOrEqual(3.0);
      }

      geom.earthBed.dispose();
      geom.wheelRuts.dispose();
    }
  });
});
