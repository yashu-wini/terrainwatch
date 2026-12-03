import * as THREE from 'three';
import type { WorldCoordinate } from '../config/worldLayout';
import { buildWindingStreamPolyline, clamp, lerp, projectOntoPolyline } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';

/**
 * Samples the visible ground or road carriageway surface height at (x, z),
 * matching roadGeometry.ts (+0.16 m carriageway lift) so wet runoff and mud
 * conform cleanly without floating or z-fighting.
 */
export function sampleGroundOrRoadSurfaceY(
  x: number,
  z: number,
  heightfield: TerrainHeightfield,
  roadSpline?: readonly WorldCoordinate[],
): number {
  const groundY = sampleTerrainHeight(heightfield, x, z);
  if (!roadSpline || roadSpline.length < 2) {
    return groundY;
  }
  const proj = projectOntoPolyline(x, z, roadSpline);
  if (proj.distance <= 3.55) {
    return Math.max(groundY, proj.elevation) + 0.16;
  }
  if (proj.distance <= 5.1) {
    const t = 1 - (proj.distance - 3.55) / 1.55;
    const roadTop = Math.max(groundY, proj.elevation) + 0.16;
    return lerp(groundY, roadTop, clamp(t, 0, 1));
  }
  return groundY;
}

/**
 * Generates a deterministic tileable CanvasTexture depicting flowing muddy water
 * with longitudinal silt streaks and turbulent runoff ripples.
 */
export function createMuddyFlowTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([120, 88, 52, 230]);
    const fallback = new THREE.DataTexture(data, 1, 1);
    fallback.needsUpdate = true;
    return fallback;
  }
  const width = 128;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#735331';
    ctx.fillRect(0, 0, width, height);

    // Horizontal edge feather + central turbulent muddy flow streaks
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;
    for (let py = 0; py < height; py++) {
      const v = (py / height) * Math.PI * 2;
      for (let px = 0; px < width; px++) {
        const u = px / (width - 1);
        const edgeDist = Math.abs(u * 2 - 1);
        const bankMask = clamp(1 - Math.pow(edgeDist, 2.4), 0, 1);

        const streak1 = Math.sin(u * 18 + Math.sin(v * 2 + u * 5) * 1.4 + v * 3);
        const streak2 = Math.cos(u * 31 - v * 5 + Math.sin(v + u * 12) * 0.9);
        const ripple = Math.sin(v * 4 + u * 9) * 0.5 + 0.5;
        const mix = clamp(0.5 + 0.28 * streak1 + 0.18 * streak2 + 0.12 * ripple, 0, 1);

        // Rich wet clay-silt palette (#4c321b dark wet edges -> #997449 foamy silt streaks)
        const r = Math.round(lerp(82, 162, mix));
        const g = Math.round(lerp(56, 122, mix));
        const b = Math.round(lerp(31, 76, mix));
        const alpha = Math.round(clamp(bankMask * lerp(0.55, 0.96, mix), 0, 1) * 255);

        const idx = (py * width + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = alpha;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a neutral luminance-based continuous water current & ripple texture
 * so StreamNetwork vertex colors transition seamlessly from clear stream to muddy slurry.
 */
export function createContinuousWaterCurrentTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([220, 220, 220, 255]);
    const fallback = new THREE.DataTexture(data, 1, 1);
    fallback.needsUpdate = true;
    return fallback;
  }
  const width = 128;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(width, height);
    const data = img.data;
    for (let py = 0; py < height; py++) {
      const v = (py / height) * Math.PI * 2;
      for (let px = 0; px < width; px++) {
        const u = px / (width - 1);
        const f1 = Math.sin(u * 14 + Math.sin(v * 2 + u * 6) * 1.2 + v * 3);
        const f2 = Math.cos(u * 26 - v * 4 + Math.sin(v * 2 + u * 9) * 0.8);
        const ripple = Math.sin(v * 5 + u * 8) * 0.5 + 0.5;
        const lum = Math.round(lerp(178, 255, clamp(0.52 + 0.22 * f1 + 0.16 * f2 + 0.1 * ripple, 0, 1)));
        const idx = (py * width + px) * 4;
        data[idx] = lum;
        data[idx + 1] = lum;
        data[idx + 2] = lum;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Builds a continuous meandering sediment/surge overlay ribbon seated directly along
 * a stream polyline (outside road deck crossings) with scrolling flow UVs.
 */
export function buildStreamSurgeOverlayGeometry(
  points: readonly WorldCoordinate[],
  startWidth: number,
  endWidth: number,
  heightfield: TerrainHeightfield,
  meanderAmplitudeMeters = 0,
  meanderCycles = 1.5,
  surfaceOffsetY = 0.28,
): THREE.BufferGeometry {
  const pts = buildWindingStreamPolyline(points, 3.5, meanderAmplitudeMeters, meanderCycles);
  const count = pts.length;
  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices = new Uint32Array(Math.max(0, count - 1) * 6);
  let cumDist = 0;

  for (let i = 0; i < count; i++) {
    const cur = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(count - 1, i + 1)];
    if (i > 0) {
      cumDist += Math.hypot(cur.x - prev.x, cur.z - prev.z);
    }
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(1e-5, Math.hypot(dx, dz));
    const rx = -dz / len;
    const rz = dx / len;

    const halfW = lerp(startWidth, endWidth, i / Math.max(1, count - 1)) * 0.5;
    const terrainBedY = sampleTerrainHeight(heightfield, cur.x, cur.z);
    const y = Math.min(cur.y, terrainBedY) + surfaceOffsetY;

    const vBase = i * 2;
    positions[vBase * 3] = cur.x - rx * halfW;
    positions[vBase * 3 + 1] = y;
    positions[vBase * 3 + 2] = cur.z - rz * halfW;
    positions[(vBase + 1) * 3] = cur.x + rx * halfW;
    positions[(vBase + 1) * 3 + 1] = y;
    positions[(vBase + 1) * 3 + 2] = cur.z + rz * halfW;

    uvs[vBase * 2] = 0;
    uvs[vBase * 2 + 1] = cumDist * 0.24;
    uvs[(vBase + 1) * 2] = 1;
    uvs[(vBase + 1) * 2 + 1] = cumDist * 0.24;
  }

  let writeIdx = 0;
  for (let i = 0; i < count - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices[writeIdx++] = a;
    indices[writeIdx++] = b;
    indices[writeIdx++] = c;
    indices[writeIdx++] = b;
    indices[writeIdx++] = d;
    indices[writeIdx++] = c;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

export interface ConformingStreamRibbonOptions {
  readonly start: { readonly x: number; readonly z: number };
  readonly end: { readonly x: number; readonly z: number };
  readonly halfWidthStart: number;
  readonly halfWidthEnd: number;
  readonly heightfield: TerrainHeightfield;
  readonly roadSpline?: readonly WorldCoordinate[];
  readonly segments?: number;
  readonly meanderMeters?: number;
  readonly centerLiftMeters?: number;
  readonly edgeLiftMeters?: number;
}

/**
 * Builds a terrain- and road-conforming triangular strip mesh (3 verts per cross-section:
 * left bank, arched wet center, right bank) so muddy stream flow hugs slopes and
 * asphalt camber smoothly with no spherical blobs or rigid clipping boxes.
 */
export function buildConformingStreamRibbonGeometry({
  start,
  end,
  halfWidthStart,
  halfWidthEnd,
  heightfield,
  roadSpline,
  segments = 20,
  meanderMeters = 0.55,
  centerLiftMeters = 0.045,
  edgeLiftMeters = 0.018,
}: ConformingStreamRibbonOptions): THREE.BufferGeometry {
  const rows = Math.max(4, segments) + 1;
  const cols = 3; // left edge, crown center, right edge
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const colors = new Float32Array(rows * cols * 3);
  const indices: number[] = [];

  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const totalLen = Math.max(0.5, Math.hypot(dx, dz));
  const dirX = dx / totalLen;
  const dirZ = dz / totalLen;
  const perpX = -dirZ;
  const perpZ = dirX;

  const edgeColor = new THREE.Color('#4a311a');
  const midColor = new THREE.Color('#8c6841');

  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    const meander = Math.sin(t * Math.PI * 2.2) * meanderMeters * Math.sin(t * Math.PI);
    const cx = lerp(start.x, end.x, t) + perpX * meander;
    const cz = lerp(start.z, end.z, t) + perpZ * meander;
    const halfW = lerp(halfWidthStart, halfWidthEnd, t) * (0.88 + 0.24 * Math.sin(t * Math.PI));

    const samples = [
      { ox: -halfW, u: 0, lift: edgeLiftMeters, c: edgeColor },
      { ox: 0, u: 0.5, lift: centerLiftMeters, c: midColor },
      { ox: halfW, u: 1, lift: edgeLiftMeters, c: edgeColor },
    ];

    for (let c = 0; c < cols; c++) {
      const s = samples[c];
      const wx = cx + perpX * s.ox;
      const wz = cz + perpZ * s.ox;
      const wy = sampleGroundOrRoadSurfaceY(wx, wz, heightfield, roadSpline) + s.lift;

      const idx = r * cols + c;
      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;

      uvs[idx * 2] = s.u;
      uvs[idx * 2 + 1] = t * Math.max(1.2, totalLen * 0.28);

      colors[idx * 3] = s.c.r;
      colors[idx * 3 + 1] = s.c.g;
      colors[idx * 3 + 2] = s.c.b;
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Builds a ground/road-conforming muddy puddle disc for localized W4 culvert overflow
 * so water sheets conform to sloped ghat carriageway camber without floating edges.
 */
export function buildConformingPuddleGeometry(
  cx: number,
  cz: number,
  radiusMeters: number,
  heightfield: TerrainHeightfield,
  roadSpline?: readonly WorldCoordinate[],
  liftMeters = 0.032,
): THREE.BufferGeometry {
  const rings = 3;
  const sectors = 20;
  const positions: number[] = [cx, sampleGroundOrRoadSurfaceY(cx, cz, heightfield, roadSpline) + liftMeters + 0.015, cz];
  const uvs: number[] = [0.5, 0.5];
  const indices: number[] = [];

  for (let ring = 1; ring <= rings; ring++) {
    const rFrac = ring / rings;
    for (let s = 0; s < sectors; s++) {
      const theta = (s / sectors) * Math.PI * 2;
      const lobe = 1 + 0.14 * Math.sin(theta * 3 + 0.8) + 0.08 * Math.cos(theta * 5);
      const rad = radiusMeters * rFrac * lobe;
      const wx = cx + Math.cos(theta) * rad;
      const wz = cz + Math.sin(theta) * rad;
      const wy = sampleGroundOrRoadSurfaceY(wx, wz, heightfield, roadSpline) + lerp(liftMeters + 0.012, 0.015, rFrac);

      positions.push(wx, wy, wz);
      uvs.push(0.5 + 0.5 * Math.cos(theta) * rFrac, 0.5 + 0.5 * Math.sin(theta) * rFrac);
    }
  }

  for (let s = 0; s < sectors; s++) {
    const next = (s + 1) % sectors;
    indices.push(0, 1 + s, 1 + next);
  }
  for (let ring = 1; ring < rings; ring++) {
    const innerBase = 1 + (ring - 1) * sectors;
    const outerBase = 1 + ring * sectors;
    for (let s = 0; s < sectors; s++) {
      const next = (s + 1) % sectors;
      const a = innerBase + s;
      const b = innerBase + next;
      const c = outerBase + s;
      const d = outerBase + next;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}
