import type { WorldCoordinate } from '../config/worldLayout';

/** Clamp a numeric value to [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Linear interpolation from a to b by t. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Cubic Hermite smoothstep on [edge0, edge1]. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) {
    return x >= edge1 ? 1 : 0;
  }
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Quintic Perlin smootherstep with zero 1st and 2nd derivatives at endpoints. */
export function smootherstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) {
    return x >= edge1 ? 1 : 0;
  }
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Smooth 2D Gaussian radial bump/basin in XZ space. */
export function gaussian2D(
  x: number,
  z: number,
  cx: number,
  cz: number,
  sigmaX: number,
  sigmaZ: number,
): number {
  const dx = (x - cx) / sigmaX;
  const dz = (z - cz) / sigmaZ;
  return Math.exp(-0.5 * (dx * dx + dz * dz));
}

/**
 * Smooth rectangular/elliptical plateau mask returning 1 inside inner radius
 * and tapering smoothly to 0 across the transition margin.
 */
export function plateauMask(
  x: number,
  z: number,
  cx: number,
  cz: number,
  radiusX: number,
  radiusZ: number,
  margin: number,
): number {
  const nx = (x - cx) / radiusX;
  const nz = (z - cz) / radiusZ;
  const normalizedDist = Math.hypot(nx, nz);
  const marginNorm = margin / Math.min(radiusX, radiusZ);
  return 1 - smootherstep(1, 1 + marginNorm, normalizedDist);
}

export interface PolylineProjection {
  readonly distance: number;
  readonly elevation: number;
  readonly closestX: number;
  readonly closestZ: number;
  /** Signed lateral offset from segment tangent in XZ (positive = right of travel). */
  readonly signedSide: number;
}

/**
 * Densifies a stream polyline and optionally applies a smooth S-curve lateral meander
 * (zero at endpoints and midpoint) so steep slope gullies read organically rather than ruler-straight.
 */
export function buildWindingStreamPolyline(
  points: readonly WorldCoordinate[],
  stepMeters = 4,
  meanderAmplitudeMeters = 0,
  phaseCycles = 1.5,
): WorldCoordinate[] {
  if (points.length < 2) return [...points];

  const dense: WorldCoordinate[] = [];
  let totalLen = 0;
  const cumLengths: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    totalLen += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    cumLengths.push(totalLen);
  }

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.round(segLen / stepMeters));
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.max(1e-5, segLen);
    const nx = -dz / len;
    const nz = dx / len;

    for (let s = 0; s < steps; s++) {
      const u = s / steps;
      const distAlong = lerp(cumLengths[i], cumLengths[i + 1], u);
      const tGlobal = totalLen > 0 ? distAlong / totalLen : 0;
      // Keep ends anchored (sin(0) = 0, sin(pi * 2 * k) = 0)
      const envelope = Math.sin(tGlobal * Math.PI);
      const offset =
        meanderAmplitudeMeters * envelope * Math.sin(tGlobal * Math.PI * 2 * phaseCycles);

      dense.push({
        x: lerp(a.x, b.x, u) + nx * offset,
        y: lerp(a.y, b.y, u),
        z: lerp(a.z, b.z, u) + nz * offset,
      });
    }
  }
  dense.push(points[points.length - 1]);
  return dense;
}

/**
 * Computes the closest horizontal XZ point along a 3D polyline and
 * linearly interpolates its target Y elevation along that segment.
 */
export function projectOntoPolyline(
  x: number,
  z: number,
  points: readonly WorldCoordinate[],
): PolylineProjection {
  let bestDistSq = Infinity;
  let bestElevation = points[0]?.y ?? 0;
  let bestX = points[0]?.x ?? x;
  let bestZ = points[0]?.z ?? z;
  let bestSignedSide = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const lenSq = abx * abx + abz * abz;
    if (lenSq === 0) continue;

    const apx = x - a.x;
    const apz = z - a.z;
    const t = clamp((apx * abx + apz * abz) / lenSq, 0, 1);

    const px = a.x + abx * t;
    const pz = a.z + abz * t;
    const dx = x - px;
    const dz = z - pz;
    const distSq = dx * dx + dz * dz;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestElevation = lerp(a.y, b.y, t);
      bestX = px;
      bestZ = pz;
      const len = Math.sqrt(lenSq);
      // Travel tangent = (abx/len, abz/len); left/north normal in XZ = (abz, -abx)/len
      bestSignedSide = (dx * abz - dz * abx) / len;
    }
  }

  return {
    distance: Math.sqrt(bestDistSq),
    elevation: bestElevation,
    closestX: bestX,
    closestZ: bestZ,
    signedSide: bestSignedSide,
  };
}

/**
 * Generates dense samples along a centripetal Catmull-Rom spline (alpha = 0.5)
 * passing through all control waypoints without cusps or overshoot.
 */
export function sampleCentripetalCatmullRom(
  waypoints: readonly WorldCoordinate[],
  samplesPerSegment = 24,
): WorldCoordinate[] {
  if (waypoints.length < 2) {
    return [...waypoints];
  }

  // Mirror-extend endpoints so first and last segments preserve tangent direction
  const first = waypoints[0];
  const second = waypoints[1];
  const prevLast = waypoints[waypoints.length - 2];
  const last = waypoints[waypoints.length - 1];

  const extended: WorldCoordinate[] = [
    { x: 2 * first.x - second.x, y: 2 * first.y - second.y, z: 2 * first.z - second.z },
    ...waypoints,
    { x: 2 * last.x - prevLast.x, y: 2 * last.y - prevLast.y, z: 2 * last.z - prevLast.z },
  ];

  const out: WorldCoordinate[] = [];
  const alpha = 0.5;

  const knotInterval = (p0: WorldCoordinate, p1: WorldCoordinate): number => {
    const dist = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    return Math.max(1e-4, Math.pow(dist, alpha));
  };

  for (let i = 1; i < extended.length - 2; i++) {
    const p0 = extended[i - 1];
    const p1 = extended[i];
    const p2 = extended[i + 1];
    const p3 = extended[i + 2];

    const t0 = 0;
    const t1 = t0 + knotInterval(p0, p1);
    const t2 = t1 + knotInterval(p1, p2);
    const t3 = t2 + knotInterval(p2, p3);

    const steps = i === extended.length - 3 ? samplesPerSegment + 1 : samplesPerSegment;
    for (let s = 0; s < steps; s++) {
      const u = s / samplesPerSegment;
      const t = lerp(t1, t2, u);

      const a1 = interpCoord(p0, p1, t0, t1, t);
      const a2 = interpCoord(p1, p2, t1, t2, t);
      const a3 = interpCoord(p2, p3, t2, t3, t);

      const b1 = interpCoord(a1, a2, t0, t2, t);
      const b2 = interpCoord(a2, a3, t1, t3, t);

      out.push(interpCoord(b1, b2, t1, t2, t));
    }
  }

  return out;
}

function interpCoord(
  a: WorldCoordinate,
  b: WorldCoordinate,
  ta: number,
  tb: number,
  t: number,
): WorldCoordinate {
  const span = tb - ta;
  if (Math.abs(span) < 1e-6) return a;
  const w = (t - ta) / span;
  return {
    x: lerp(a.x, b.x, w),
    y: lerp(a.y, b.y, w),
    z: lerp(a.z, b.z, w),
  };
}
