import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { buildRoadStations } from './roadGeometry';
import {
  CANDIDATE_SHELTERS,
  ENTERABLE_HOUSE_ID,
  ENTERABLE_HOUSE_INTERIOR,
  HOUSE_LANE_MIN_CLEARANCE,
  HOUSE_ROAD_MIN_CLEARANCE,
  KACHHA_TRACKS,
  MONITORING_STATION,
  SETTLEMENT_HOUSES,
  VILLAGE_LANE_POINTS,
  computeHouseFoundation,
  type HouseFootprint,
  type KachhaTrackSpec,
} from './settlementLayout';
import { projectOntoPolyline, sampleCentripetalCatmullRom } from '../terrain/mathHelpers';

export interface SettlementAndSheltersProps {
  readonly heightfield: TerrainHeightfield;
  readonly layout?: WorldLayoutConfig;
}

function sampleFootprintMinY(
  heightfield: TerrainHeightfield,
  x: number,
  z: number,
  halfW: number,
  halfD: number,
): number {
  const samples = [
    sampleTerrainHeight(heightfield, x, z),
    sampleTerrainHeight(heightfield, x - halfW, z - halfD),
    sampleTerrainHeight(heightfield, x + halfW, z - halfD),
    sampleTerrainHeight(heightfield, x - halfW, z + halfD),
    sampleTerrainHeight(heightfield, x + halfW, z + halfD),
  ];
  return Math.min(...samples);
}

function createShelterSignTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#24343a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#d4a64a';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

    ctx.fillStyle = '#f2ead7';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, canvas.width / 2, 78);

    ctx.fillStyle = '#e0b75e';
    ctx.font = '600 24px system-ui, sans-serif';
    ctx.fillText(subtitle, canvas.width / 2, 134);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildVillageLaneGeometry(heightfield: TerrainHeightfield): THREE.BufferGeometry {
  const steps = 16;
  const pts: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < VILLAGE_LANE_POINTS.length - 1; i++) {
    const a = VILLAGE_LANE_POINTS[i];
    const b = VILLAGE_LANE_POINTS[i + 1];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      pts.push({ x, y: sampleTerrainHeight(heightfield, x, z) + 0.09, z });
    }
  }
  const last = VILLAGE_LANE_POINTS[VILLAGE_LANE_POINTS.length - 1];
  pts.push({ x: last.x, y: sampleTerrainHeight(heightfield, last.x, last.z) + 0.09, z: last.z });

  const positions = new Float32Array(pts.length * 2 * 3);
  const indices: number[] = [];
  const halfWidth = 2.0;

  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const cur = pts[i];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(1e-5, Math.hypot(dx, dz));
    const rx = -dz / len;
    const rz = dx / len;

    const lx = cur.x - rx * halfWidth;
    const lz = cur.z - rz * halfWidth;
    const rxP = cur.x + rx * halfWidth;
    const rzP = cur.z + rz * halfWidth;

    const vBase = i * 2;
    positions[vBase * 3] = lx;
    positions[vBase * 3 + 1] = sampleTerrainHeight(heightfield, lx, lz) + 0.09;
    positions[vBase * 3 + 2] = lz;

    positions[(vBase + 1) * 3] = rxP;
    positions[(vBase + 1) * 3 + 1] = sampleTerrainHeight(heightfield, rxP, rzP) + 0.09;
    positions[(vBase + 1) * 3 + 2] = rzP;

    if (i < pts.length - 1) {
      const a = vBase;
      const b = vBase + 1;
      const c = vBase + 2;
      const d = vBase + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

export interface KachhaTrackGeometries {
  readonly id: string;
  readonly earthBed: THREE.BufferGeometry;
  readonly wheelRuts: THREE.BufferGeometry;
}

/**
 * Samples a terrain-conforming 3-column ribbon along a kachha earth track centerline
 * (compacted soil bed + dual worn wheel-rut tracks), with zero asphalt or lane markings.
 */
export function buildKachhaTrackGeometries(
  track: KachhaTrackSpec,
  heightfield: TerrainHeightfield,
): KachhaTrackGeometries {
  const pts2d = track.points.map((p) => ({
    x: p.x,
    y: sampleTerrainHeight(heightfield, p.x, p.z),
    z: p.z,
  }));
  // 20 samples per segment keeps spacing (~1.2-1.8 m) finer than the 2 m terrain grid
  const sampled = sampleCentripetalCatmullRom(pts2d, 20);
  const count = sampled.length;
  const hw = track.halfWidthMeters;

  const bedPositions = new Float32Array(count * 3 * 3);
  const bedIndices = new Uint32Array((count - 1) * 12);

  // Two narrow wheel ruts at -0.52*hw and +0.52*hw
  const rutWidthHalf = Math.min(0.24, hw * 0.2);
  const rutPositions = new Float32Array(count * 4 * 3);
  const rutIndices: number[] = [];

  for (let i = 0; i < count; i++) {
    const prev = sampled[Math.max(0, i - 1)];
    const next = sampled[Math.min(count - 1, i + 1)];
    const cur = sampled[i];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(1e-5, Math.hypot(dx, dz));
    const rx = -dz / len;
    const rz = dx / len;

    const lx = cur.x - rx * hw;
    const lz = cur.z - rz * hw;
    const rxP = cur.x + rx * hw;
    const rzP = cur.z + rz * hw;

    const bBase = i * 3;
    bedPositions[bBase * 3] = lx;
    bedPositions[bBase * 3 + 1] = sampleTerrainHeight(heightfield, lx, lz) + 0.075;
    bedPositions[bBase * 3 + 2] = lz;

    bedPositions[(bBase + 1) * 3] = cur.x;
    bedPositions[(bBase + 1) * 3 + 1] = sampleTerrainHeight(heightfield, cur.x, cur.z) + 0.095;
    bedPositions[(bBase + 1) * 3 + 2] = cur.z;

    bedPositions[(bBase + 2) * 3] = rxP;
    bedPositions[(bBase + 2) * 3 + 1] = sampleTerrainHeight(heightfield, rxP, rzP) + 0.075;
    bedPositions[(bBase + 2) * 3 + 2] = rzP;

    const rutCenter = hw * 0.52;
    const offsets = [
      -rutCenter - rutWidthHalf,
      -rutCenter + rutWidthHalf,
      rutCenter - rutWidthHalf,
      rutCenter + rutWidthHalf,
    ];
    for (let j = 0; j < 4; j++) {
      const vx = cur.x + rx * offsets[j];
      const vz = cur.z + rz * offsets[j];
      const vIdx = i * 4 + j;
      rutPositions[vIdx * 3] = vx;
      rutPositions[vIdx * 3 + 1] = sampleTerrainHeight(heightfield, vx, vz) + 0.11;
      rutPositions[vIdx * 3 + 2] = vz;
    }
  }

  let bIdx = 0;
  for (let i = 0; i < count - 1; i++) {
    const aL = i * 3;
    const aC = aL + 1;
    const aR = aL + 2;
    const bL = aL + 3;
    const bC = aL + 4;
    const bR = aL + 5;
    bedIndices[bIdx++] = aL;
    bedIndices[bIdx++] = aC;
    bedIndices[bIdx++] = bL;
    bedIndices[bIdx++] = aC;
    bedIndices[bIdx++] = bC;
    bedIndices[bIdx++] = bL;
    bedIndices[bIdx++] = aC;
    bedIndices[bIdx++] = aR;
    bedIndices[bIdx++] = bC;
    bedIndices[bIdx++] = aR;
    bedIndices[bIdx++] = bR;
    bedIndices[bIdx++] = bC;

    const r0 = i * 4;
    const r1 = r0 + 4;
    // Left rut quad
    rutIndices.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
    // Right rut quad
    rutIndices.push(r0 + 2, r0 + 3, r1 + 2, r0 + 3, r1 + 3, r1 + 2);
  }

  const earthBed = new THREE.BufferGeometry();
  earthBed.setAttribute('position', new THREE.BufferAttribute(bedPositions, 3));
  earthBed.setIndex(new THREE.BufferAttribute(bedIndices, 1));
  earthBed.computeVertexNormals();
  earthBed.computeBoundingBox();
  earthBed.computeBoundingSphere();

  const wheelRuts = new THREE.BufferGeometry();
  wheelRuts.setAttribute('position', new THREE.BufferAttribute(rutPositions, 3));
  wheelRuts.setIndex(rutIndices);
  wheelRuts.computeVertexNormals();
  wheelRuts.computeBoundingBox();
  wheelRuts.computeBoundingSphere();

  return { id: track.id, earthBed, wheelRuts };
}

function WallWithWindow({
  length,
  height,
  thickness,
  windowWidth,
  windowHeight,
  windowSillY,
  wallColor,
  position,
  rotationY = 0,
}: {
  readonly length: number;
  readonly height: number;
  readonly thickness: number;
  readonly windowWidth: number;
  readonly windowHeight: number;
  readonly windowSillY: number;
  readonly wallColor: string;
  readonly position: readonly [number, number, number];
  readonly rotationY?: number;
}) {
  const sideWidth = (length - windowWidth) * 0.5;
  const topHeight = height - (windowSillY + windowHeight);

  return (
    <group position={[position[0], position[1], position[2]]} rotation={[0, rotationY, 0]}>
      {/* Bottom sill wall */}
      <mesh position={[0, windowSillY * 0.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[length, windowSillY, thickness]} />
        <meshStandardMaterial color={wallColor} roughness={0.88} />
      </mesh>
      {/* Top lintel wall */}
      <mesh position={[0, windowSillY + windowHeight + topHeight * 0.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[length, topHeight, thickness]} />
        <meshStandardMaterial color={wallColor} roughness={0.88} />
      </mesh>
      {/* Left & right jambs */}
      <mesh position={[-(windowWidth * 0.5 + sideWidth * 0.5), windowSillY + windowHeight * 0.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[sideWidth, windowHeight, thickness]} />
        <meshStandardMaterial color={wallColor} roughness={0.88} />
      </mesh>
      <mesh position={[windowWidth * 0.5 + sideWidth * 0.5, windowSillY + windowHeight * 0.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[sideWidth, windowHeight, thickness]} />
        <meshStandardMaterial color={wallColor} roughness={0.88} />
      </mesh>
      {/* Wooden frame & glazed window pane */}
      <mesh position={[0, windowSillY + windowHeight * 0.5, 0]}>
        <boxGeometry args={[windowWidth - 0.08, windowHeight - 0.08, 0.04]} />
        <meshStandardMaterial color="#8eb4c9" roughness={0.2} metalness={0.1} transparent opacity={0.32} />
      </mesh>
      <mesh position={[0, windowSillY + 0.03, 0]}>
        <boxGeometry args={[windowWidth + 0.06, 0.06, thickness + 0.06]} />
        <meshStandardMaterial color="#4c3828" roughness={0.88} />
      </mesh>
    </group>
  );
}

function EnterableRuralHouse({
  house,
  heightfield,
}: {
  readonly house: HouseFootprint;
  readonly heightfield: TerrainHeightfield;
}) {
  const { baseMinY, plinthTopY } = computeHouseFoundation(house, heightfield);
  const plinthHeight = plinthTopY - (baseMinY - 0.9);
  const plinthCenterY = (plinthTopY + (baseMinY - 0.9)) * 0.5;
  const roofRadius = Math.hypot(house.width, house.depth) * 0.56;

  const { wallThickness, doorHalfWidth, doorHeight } = ENTERABLE_HOUSE_INTERIOR;
  const hw = house.width * 0.5;
  const hd = house.depth * 0.5;
  const frontSideWidth = hw - doorHalfWidth;
  const frontHeaderHeight = house.height - doorHeight;

  return (
    <group name={house.id} position={[house.x, 0, house.z]} rotation={[0, house.yaw, 0]}>
      {/* Grounded stone masonry plinth */}
      <mesh position={[0, plinthCenterY, 0]} castShadow receiveShadow>
        <boxGeometry args={[house.width + 0.5, plinthHeight, house.depth + 0.5]} />
        <meshStandardMaterial color="#6e685f" roughness={0.94} />
      </mesh>

      {/* Two front entrance steps leading up to the south doorway */}
      <mesh position={[0, plinthTopY - 0.14, hd + 0.45]} castShadow receiveShadow>
        <boxGeometry args={[2.1, 0.28, 0.55]} />
        <meshStandardMaterial color="#756f66" roughness={0.93} />
      </mesh>
      <mesh position={[0, plinthTopY - 0.34, hd + 0.92]} castShadow receiveShadow>
        <boxGeometry args={[2.2, 0.28, 0.5]} />
        <meshStandardMaterial color="#6b655c" roughness={0.93} />
      </mesh>

      {/* Interior floor */}
      <mesh position={[0, plinthTopY + 0.02, 0]} receiveShadow>
        <boxGeometry args={[house.width - 0.08, 0.04, house.depth - 0.08]} />
        <meshStandardMaterial color="#9c8b78" roughness={0.9} />
      </mesh>

      {/* Interior timber ceiling */}
      <mesh position={[0, plinthTopY + house.height - 0.04, 0]} receiveShadow>
        <boxGeometry args={[house.width - 0.08, 0.08, house.depth - 0.08]} />
        <meshStandardMaterial color="#6e5741" roughness={0.9} />
      </mesh>

      {/* Warm interior light & lamp shade */}
      <pointLight
        position={[0, plinthTopY + house.height - 0.45, 0]}
        intensity={3.6}
        distance={10}
        decay={1.6}
        color="#ffe2b8"
      />
      <mesh position={[0, plinthTopY + house.height - 0.18, 0]}>
        <cylinderGeometry args={[0.16, 0.28, 0.16, 10]} />
        <meshStandardMaterial color="#f5d8a8" emissive="#ffcf8c" emissiveIntensity={0.8} />
      </mesh>

      {/* North back wall with window */}
      <WallWithWindow
        length={house.width}
        height={house.height}
        thickness={wallThickness}
        windowWidth={1.6}
        windowHeight={1.0}
        windowSillY={1.0}
        wallColor={house.wallColor}
        position={[0, plinthTopY, -hd + wallThickness * 0.5]}
      />

      {/* West side wall with window */}
      <WallWithWindow
        length={house.depth - wallThickness * 2}
        height={house.height}
        thickness={wallThickness}
        windowWidth={1.4}
        windowHeight={1.0}
        windowSillY={1.0}
        wallColor={house.wallColor}
        position={[-hw + wallThickness * 0.5, plinthTopY, 0]}
        rotationY={Math.PI * 0.5}
      />

      {/* East side wall with window */}
      <WallWithWindow
        length={house.depth - wallThickness * 2}
        height={house.height}
        thickness={wallThickness}
        windowWidth={1.4}
        windowHeight={1.0}
        windowSillY={1.0}
        wallColor={house.wallColor}
        position={[hw - wallThickness * 0.5, plinthTopY, 0]}
        rotationY={Math.PI * 0.5}
      />

      {/* South front wall split around 1.6 m doorway */}
      <mesh
        position={[-(doorHalfWidth + frontSideWidth * 0.5), plinthTopY + house.height * 0.5, hd - wallThickness * 0.5]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[frontSideWidth, house.height, wallThickness]} />
        <meshStandardMaterial color={house.wallColor} roughness={0.88} />
      </mesh>
      <mesh
        position={[doorHalfWidth + frontSideWidth * 0.5, plinthTopY + house.height * 0.5, hd - wallThickness * 0.5]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[frontSideWidth, house.height, wallThickness]} />
        <meshStandardMaterial color={house.wallColor} roughness={0.88} />
      </mesh>
      <mesh
        position={[0, plinthTopY + doorHeight + frontHeaderHeight * 0.5, hd - wallThickness * 0.5]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[doorHalfWidth * 2, frontHeaderHeight, wallThickness]} />
        <meshStandardMaterial color={house.wallColor} roughness={0.88} />
      </mesh>

      {/* Open wooden door leaf swung inward against west jamb */}
      <mesh
        position={[-doorHalfWidth + 0.08, plinthTopY + doorHeight * 0.5, hd - 0.72]}
        rotation={[0, 1.35, 0]}
        castShadow
      >
        <boxGeometry args={[0.92, doorHeight - 0.06, 0.06]} />
        <meshStandardMaterial color="#593d29" roughness={0.86} />
      </mesh>

      {/* Exterior pitched hip roof */}
      <mesh
        position={[0, plinthTopY + house.height + 0.95, 0]}
        rotation={[0, Math.PI * 0.25, 0]}
        castShadow
        receiveShadow
      >
        <coneGeometry args={[roofRadius, 2.0, 4]} />
        <meshStandardMaterial color={house.roofColor} roughness={0.84} />
      </mesh>

      {/* Interior Furniture: Table + 2 Chairs */}
      <group position={[-1.35, plinthTopY, -0.45]}>
        <mesh position={[0, 0.74, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.35, 0.08, 0.85]} />
          <meshStandardMaterial color="#6e4b30" roughness={0.82} />
        </mesh>
        {[
          [-0.58, -0.34],
          [0.58, -0.34],
          [-0.58, 0.34],
          [0.58, 0.34],
        ].map(([lx, lz], idx) => (
          <mesh key={idx} position={[lx, 0.36, lz]} castShadow>
            <boxGeometry args={[0.08, 0.72, 0.08]} />
            <meshStandardMaterial color="#573a24" roughness={0.86} />
          </mesh>
        ))}
        {/* Two wooden chairs */}
        {[-0.84, 0.84].map((cx, idx) => (
          <group key={idx} position={[cx, 0, 0]}>
            <mesh position={[0, 0.44, 0]} castShadow>
              <boxGeometry args={[0.42, 0.06, 0.42]} />
              <meshStandardMaterial color="#7a5537" roughness={0.84} />
            </mesh>
            <mesh position={[cx < 0 ? -0.18 : 0.18, 0.72, 0]} castShadow>
              <boxGeometry args={[0.06, 0.52, 0.42]} />
              <meshStandardMaterial color="#68462c" roughness={0.84} />
            </mesh>
            <mesh position={[0, 0.22, 0]}>
              <boxGeometry args={[0.36, 0.44, 0.36]} />
              <meshStandardMaterial color="#543823" roughness={0.9} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Interior Furniture: Bed (northeast corner) */}
      <group position={[2.15, plinthTopY, -1.35]}>
        <mesh position={[0, 0.24, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.35, 0.36, 2.05]} />
          <meshStandardMaterial color="#5c3e29" roughness={0.86} />
        </mesh>
        <mesh position={[0, 0.48, 0.04]} castShadow receiveShadow>
          <boxGeometry args={[1.24, 0.16, 1.92]} />
          <meshStandardMaterial color="#d8d4c8" roughness={0.92} />
        </mesh>
        <mesh position={[0, 0.6, -0.72]} castShadow>
          <boxGeometry args={[0.85, 0.12, 0.38]} />
          <meshStandardMaterial color="#ece9df" roughness={0.9} />
        </mesh>
      </group>

      {/* Interior Furniture: Storage shelf / bench (southwest corner) */}
      <mesh position={[-2.65, plinthTopY + 0.55, 1.55]} castShadow receiveShadow>
        <boxGeometry args={[0.62, 1.1, 1.25]} />
        <meshStandardMaterial color="#684930" roughness={0.88} />
      </mesh>
    </group>
  );
}

function RuralHouse({
  house,
  heightfield,
}: {
  readonly house: HouseFootprint;
  readonly heightfield: TerrainHeightfield;
}) {
  const { baseMinY, plinthTopY } = computeHouseFoundation(house, heightfield);
  const plinthHeight = plinthTopY - (baseMinY - 0.9);
  const plinthCenterY = (plinthTopY + (baseMinY - 0.9)) * 0.5;
  const roofRadius = Math.hypot(house.width, house.depth) * 0.56;

  return (
    <group name={house.id} position={[house.x, 0, house.z]} rotation={[0, house.yaw, 0]}>
      {/* Stone masonry plinth extending underground so corners never float */}
      <mesh position={[0, plinthCenterY, 0]} castShadow receiveShadow>
        <boxGeometry args={[house.width + 0.5, plinthHeight, house.depth + 0.5]} />
        <meshStandardMaterial color="#6e685f" roughness={0.94} />
      </mesh>

      {/* Main masonry house walls */}
      <mesh position={[0, plinthTopY + house.height * 0.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[house.width, house.height, house.depth]} />
        <meshStandardMaterial color={house.wallColor} roughness={0.88} />
      </mesh>

      {/* Pitched hip roof (4-sided pyramid rotated 45 deg) */}
      <mesh
        position={[0, plinthTopY + house.height + 0.95, 0]}
        rotation={[0, Math.PI * 0.25, 0]}
        castShadow
        receiveShadow
      >
        <coneGeometry args={[roofRadius, 2.0, 4]} />
        <meshStandardMaterial color={house.roofColor} roughness={0.84} />
      </mesh>

      {/* Front doorway recess */}
      <mesh position={[0, plinthTopY + 1.05, house.depth * 0.5 + 0.03]}>
        <boxGeometry args={[1.05, 2.05, 0.08]} />
        <meshStandardMaterial color="#463325" roughness={0.9} />
      </mesh>
    </group>
  );
}

function CandidateShelter({
  shelter,
  heightfield,
}: {
  readonly shelter: (typeof CANDIDATE_SHELTERS)[number];
  readonly heightfield: TerrainHeightfield;
}) {
  const minY = sampleFootprintMinY(heightfield, shelter.x, shelter.z, 4.8, 3.8);
  const centerY = sampleTerrainHeight(heightfield, shelter.x, shelter.z);
  const padTopY = Math.max(centerY + 0.25, minY + 0.55);
  const padBottomY = minY - 1.1;
  const padHeight = padTopY - padBottomY;
  const padCenterY = (padTopY + padBottomY) * 0.5;

  const signTexture = useMemo(
    () => createShelterSignTexture(shelter.label, shelter.sublabel),
    [shelter.label, shelter.sublabel],
  );

  useEffect(() => {
    return () => {
      signTexture.dispose();
    };
  }, [signTexture]);

  const colHeight = 3.2;
  const colPositions: readonly [number, number][] = [
    [-3.7, -2.7],
    [3.7, -2.7],
    [-3.7, 2.7],
    [3.7, 2.7],
  ];

  return (
    <group name={shelter.id} position={[shelter.x, 0, shelter.z]} rotation={[0, shelter.yaw, 0]}>
      {/* Raised gravel/concrete shelter pad */}
      <mesh position={[0, padCenterY, 0]} castShadow receiveShadow>
        <boxGeometry args={[9.4, padHeight, 7.4]} />
        <meshStandardMaterial color="#8c887f" roughness={0.92} />
      </mesh>

      {/* Open-sided pavilion columns */}
      {colPositions.map(([cx, cz], idx) => (
        <mesh
          key={idx}
          position={[cx, padTopY + colHeight * 0.5, cz]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.35, colHeight, 0.35]} />
          <meshStandardMaterial color="#d9d5cc" roughness={0.8} />
        </mesh>
      ))}

      {/* Protective pitched metal roof */}
      <mesh
        position={[0, padTopY + colHeight + 0.8, 0]}
        rotation={[0, Math.PI * 0.25, 0]}
        castShadow
        receiveShadow
      >
        <coneGeometry args={[6.1, 1.8, 4]} />
        <meshStandardMaterial color="#466878" roughness={0.62} metalness={0.18} />
      </mesh>

      {/* Emergency supply bench / crate inside shelter */}
      <mesh position={[-1.8, padTopY + 0.45, -1.2]} castShadow receiveShadow>
        <boxGeometry args={[2.0, 0.9, 1.1]} />
        <meshStandardMaterial color="#b9863c" roughness={0.8} />
      </mesh>

      {/* Identifiable Candidate Shelter Signboard (not labelled as confirmed safe zone) */}
      <group position={[0, padTopY, 3.65]}>
        <mesh position={[0, 1.35, 0]} castShadow>
          <cylinderGeometry args={[0.09, 0.1, 2.7, 8]} />
          <meshStandardMaterial color="#595a5c" roughness={0.7} />
        </mesh>
        <mesh position={[0, 2.45, 0.08]} castShadow>
          <boxGeometry args={[3.4, 1.25, 0.12]} />
          <meshStandardMaterial color="#24343a" roughness={0.75} />
        </mesh>
        <mesh position={[0, 2.45, 0.15]}>
          <planeGeometry args={[3.25, 1.15]} />
          <meshStandardMaterial map={signTexture} roughness={0.65} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Renders the Region 2 Monitoring Station, Region 5 Lower Settlement & utility poles,
 * and the two Region 6 Candidate Higher-Ground Shelter pavilions.
 */
export function SettlementAndShelters({
  heightfield,
  layout = DEFAULT_WORLD_LAYOUT,
}: SettlementAndSheltersProps) {
  const villageLaneGeom = useMemo(
    () => buildVillageLaneGeometry(heightfield),
    [heightfield],
  );
  const kachhaTrackGeoms = useMemo(
    () => KACHHA_TRACKS.map((track) => buildKachhaTrackGeometries(track, heightfield)),
    [heightfield],
  );

  useEffect(() => {
    return () => {
      villageLaneGeom.dispose();
    };
  }, [villageLaneGeom]);

  useEffect(() => {
    return () => {
      for (const g of kachhaTrackGeoms) {
        g.earthBed.dispose();
        g.wheelRuts.dispose();
      }
    };
  }, [kachhaTrackGeoms]);

  const hut = MONITORING_STATION.hut;
  const hutGroundY = sampleFootprintMinY(
    heightfield,
    hut.x,
    hut.z,
    hut.width * 0.5,
    hut.depth * 0.5,
  );
  const hutTopPlinthY = sampleTerrainHeight(heightfield, hut.x, hut.z) + 0.25;
  const hutPlinthH = hutTopPlinthY - (hutGroundY - 0.8);

  const mastY = sampleTerrainHeight(
    heightfield,
    MONITORING_STATION.weatherMast.x,
    MONITORING_STATION.weatherMast.z,
  );
  const gaugeY = sampleTerrainHeight(
    heightfield,
    MONITORING_STATION.rainGauge.x,
    MONITORING_STATION.rainGauge.z,
  );
  const railY = sampleTerrainHeight(
    heightfield,
    MONITORING_STATION.observationRail.x,
    MONITORING_STATION.observationRail.z,
  );

  const utilityPoleCoords = useMemo(() => {
    const stations = buildRoadStations(layout);
    const bridge = layout.bridges[0];
    const poles: { x: number; y: number; z: number }[] = [];

    // Place roadside poles cleanly at +5.6 m outside road shoulder along lower corridor (W6-W10)
    for (let i = Math.floor(stations.length * 0.62); i < stations.length - 8; i += 34) {
      const s = stations[i];
      if (Math.hypot(s.x - bridge.x, s.z - bridge.z) < 16) continue;
      const px = s.x + s.rx * 5.6;
      const pz = s.z + s.rz * 5.6;
      poles.push({ x: px, y: sampleTerrainHeight(heightfield, px, pz), z: pz });
    }

    // Add 2 utility poles beside the village spur lane (offset +3.8 m north of lane)
    for (const [vx, vz] of [[34, 135], [64, 141]] as const) {
      poles.push({ x: vx, y: sampleTerrainHeight(heightfield, vx, vz), z: vz });
    }

    return poles;
  }, [heightfield, layout]);

  // Enforce road & village lane exclusion for all settlement houses before rendering
  const validHouses = useMemo(() => {
    const stations = buildRoadStations(layout);
    return SETTLEMENT_HOUSES.filter((house) => {
      const roadDist = projectOntoPolyline(house.x, house.z, stations).distance;
      const laneDist = projectOntoPolyline(house.x, house.z, VILLAGE_LANE_POINTS).distance;
      return roadDist >= HOUSE_ROAD_MIN_CLEARANCE && laneDist >= HOUSE_LANE_MIN_CLEARANCE;
    });
  }, [layout]);

  return (
    <group name="settlement-and-shelters">
      {/* Region 2: Monitoring Hut & Instruments */}
      <group name="monitoring-station">
        <group position={[hut.x, 0, hut.z]} rotation={[0, hut.yaw, 0]}>
          <mesh position={[0, (hutTopPlinthY + (hutGroundY - 0.8)) * 0.5, 0]} castShadow receiveShadow>
            <boxGeometry args={[hut.width + 0.6, hutPlinthH, hut.depth + 0.6]} />
            <meshStandardMaterial color="#68635b" roughness={0.93} />
          </mesh>
          <mesh position={[0, hutTopPlinthY + hut.height * 0.5, 0]} castShadow receiveShadow>
            <boxGeometry args={[hut.width, hut.height, hut.depth]} />
            <meshStandardMaterial color="#7d644b" roughness={0.88} />
          </mesh>
          <mesh
            position={[0, hutTopPlinthY + hut.height + 0.85, 0]}
            rotation={[0, Math.PI * 0.25, 0]}
            castShadow
            receiveShadow
          >
            <coneGeometry args={[3.9, 1.8, 4]} />
            <meshStandardMaterial color="#58665e" roughness={0.82} />
          </mesh>
          <mesh position={[0, hutTopPlinthY + 1.0, hut.depth * 0.5 + 0.03]}>
            <boxGeometry args={[1.0, 1.95, 0.08]} />
            <meshStandardMaterial color="#3c2b1e" roughness={0.9} />
          </mesh>
        </group>

        {/* Weather & Slope Monitoring Mast */}
        <group position={[MONITORING_STATION.weatherMast.x, mastY, MONITORING_STATION.weatherMast.z]}>
          <mesh position={[0, 2.2, 0]} castShadow>
            <cylinderGeometry args={[0.08, 0.12, 4.6, 8]} />
            <meshStandardMaterial color="#c4c8cc" roughness={0.45} metalness={0.5} />
          </mesh>
          <mesh position={[0, 4.1, 0]} castShadow>
            <boxGeometry args={[1.4, 0.1, 0.1]} />
            <meshStandardMaterial color="#c4c8cc" roughness={0.45} metalness={0.5} />
          </mesh>
          <mesh position={[0.45, 3.5, 0]} rotation={[0.45, 0, 0]} castShadow>
            <boxGeometry args={[0.7, 0.06, 0.5]} />
            <meshStandardMaterial color="#233a54" roughness={0.35} metalness={0.3} />
          </mesh>
        </group>

        {/* Rain Gauge Station */}
        <group position={[MONITORING_STATION.rainGauge.x, gaugeY, MONITORING_STATION.rainGauge.z]}>
          <mesh position={[0, 0.55, 0]} castShadow>
            <cylinderGeometry args={[0.24, 0.28, 1.2, 10]} />
            <meshStandardMaterial color="#d2d4d6" roughness={0.5} metalness={0.2} />
          </mesh>
        </group>

        {/* Timber observation railing overlooking the vulnerable slope */}
        <group position={[MONITORING_STATION.observationRail.x, railY, MONITORING_STATION.observationRail.z]}>
          {[-5, -2.5, 0, 2.5, 5].map((dz, i) => (
            <mesh key={i} position={[0, 0.5, dz]} castShadow>
              <boxGeometry args={[0.14, 1.2, 0.14]} />
              <meshStandardMaterial color="#5e4733" roughness={0.92} />
            </mesh>
          ))}
          <mesh position={[0, 1.0, 0]} castShadow>
            <boxGeometry args={[0.14, 0.12, MONITORING_STATION.observationRail.length]} />
            <meshStandardMaterial color="#6d533c" roughness={0.9} />
          </mesh>
        </group>
      </group>

      {/* Region 5: Village Spur Lane, Kachha Escape Tracks, Houses & Utility Poles */}
      <mesh geometry={villageLaneGeom} receiveShadow>
        <meshStandardMaterial color="#706253" roughness={0.94} />
      </mesh>
      {kachhaTrackGeoms.map((trackGeom) => (
        <group key={trackGeom.id} name={trackGeom.id}>
          <mesh geometry={trackGeom.earthBed} receiveShadow>
            <meshStandardMaterial
              color="#7b6349"
              roughness={0.97}
              polygonOffset
              polygonOffsetFactor={-1}
              polygonOffsetUnits={-1}
            />
          </mesh>
          <mesh geometry={trackGeom.wheelRuts} receiveShadow>
            <meshStandardMaterial
              color="#594634"
              roughness={0.98}
              polygonOffset
              polygonOffsetFactor={-2}
              polygonOffsetUnits={-2}
            />
          </mesh>
        </group>
      ))}

      {validHouses.map((house) =>
        house.id === ENTERABLE_HOUSE_ID ? (
          <EnterableRuralHouse key={house.id} house={house} heightfield={heightfield} />
        ) : (
          <RuralHouse key={house.id} house={house} heightfield={heightfield} />
        ),
      )}

      {utilityPoleCoords.map((pole, idx) => (
        <group key={idx} position={[pole.x, pole.y, pole.z]}>
          <mesh position={[0, 3.2, 0]} castShadow>
            <cylinderGeometry args={[0.11, 0.16, 7.2, 7]} />
            <meshStandardMaterial color="#7b766d" roughness={0.9} />
          </mesh>
          <mesh position={[0, 6.45, 0]} castShadow>
            <boxGeometry args={[1.6, 0.12, 0.12]} />
            <meshStandardMaterial color="#595650" roughness={0.8} />
          </mesh>
        </group>
      ))}

      {/* Region 6: Two Candidate Higher-Ground Shelter Pavilions */}
      {CANDIDATE_SHELTERS.map((shelter) => (
        <CandidateShelter key={shelter.id} shelter={shelter} heightfield={heightfield} />
      ))}
    </group>
  );
}
