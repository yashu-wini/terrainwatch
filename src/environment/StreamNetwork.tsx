import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import { createContinuousWaterCurrentTexture } from '../hazards/mudStreamUtils';
import type { ChannelHydrologyState, StreamChannelId } from '../simulation/simulationTypes';
import { buildWindingStreamPolyline, clamp, lerp } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';

export interface StreamNetworkProps {
  readonly heightfield: TerrainHeightfield;
  readonly layout?: WorldLayoutConfig;
  readonly turbidity?: number;
  readonly flowMultiplier?: number;
  readonly hydrology?: Record<StreamChannelId, ChannelHydrologyState>;
  readonly paused?: boolean;
}

interface StreamSegmentSpec {
  readonly id: StreamChannelId;
  readonly points: readonly WorldCoordinate[];
  readonly startWidth: number;
  readonly endWidth: number;
  readonly surfaceOffsetY: number;
  readonly meanderAmplitudeMeters?: number;
  readonly meanderCycles?: number;
}

/**
 * Builds an indexed water-surface ribbon along a stream polyline, seated inside
 * the carved channel bed outside road crossings and passing continuously beneath
 * culverts and the lower-valley bridge.
 */
export function buildStreamRibbonGeometry(
  spec: StreamSegmentSpec,
  heightfield: TerrainHeightfield,
  layout: WorldLayoutConfig,
): THREE.BufferGeometry {
  const pts = buildWindingStreamPolyline(
    spec.points,
    3.5,
    spec.meanderAmplitudeMeters ?? 0,
    spec.meanderCycles ?? 1.5,
  );
  const count = pts.length;
  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const colors = new Float32Array(count * 2 * 3);
  const indices = new Uint32Array((count - 1) * 6);
  let cumDist = 0;

  const crossings = [
    ...layout.culverts.map((c) => ({ x: c.x, z: c.z })),
    ...layout.bridges.map((b) => ({ x: b.x, z: b.z })),
  ];

  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const cur = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(count - 1, i + 1)];
    if (i > 0) {
      cumDist += Math.hypot(cur.x - pts[i - 1].x, cur.z - pts[i - 1].z);
    }

    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.max(1e-5, Math.hypot(dx, dz));
    const rx = -dz / len;
    const rz = dx / len;

    const tGlobal = i / Math.max(1, count - 1);
    const halfWidth = lerp(spec.startWidth, spec.endWidth, tGlobal) * 0.5;

    // Outside road embankments, follow terrain channel bed + subtle water depth;
    // directly beneath culverts/bridge, hold exact stream bed elevation + water depth.
    const nearCrossing = crossings.some((c) => Math.hypot(cur.x - c.x, cur.z - c.z) < 8.0);
    const terrainBedY = sampleTerrainHeight(heightfield, cur.x, cur.z);
    const waterY = nearCrossing
      ? cur.y + spec.surfaceOffsetY
      : Math.min(cur.y, terrainBedY) + spec.surfaceOffsetY;

    const lx = cur.x - rx * halfWidth;
    const lz = cur.z - rz * halfWidth;
    const rxPos = cur.x + rx * halfWidth;
    const rzPos = cur.z + rz * halfWidth;

    const vBase = i * 2;
    positions[vBase * 3] = lx;
    positions[vBase * 3 + 1] = waterY;
    positions[vBase * 3 + 2] = lz;

    positions[(vBase + 1) * 3] = rxPos;
    positions[(vBase + 1) * 3 + 1] = waterY;
    positions[(vBase + 1) * 3 + 2] = rzPos;

    uvs[vBase * 2] = 0;
    uvs[vBase * 2 + 1] = cumDist * 0.22;
    uvs[(vBase + 1) * 2] = 1;
    uvs[(vBase + 1) * 2 + 1] = cumDist * 0.22;

    // Subtle natural dark blue-green flow variation along length
    const ripple = 0.025 * Math.sin(i * 0.75);
    tmpColor.setRGB(
      clamp(0.11 + ripple * 0.5, 0.05, 0.35),
      clamp(0.26 + ripple, 0.12, 0.5),
      clamp(0.28 + ripple, 0.14, 0.52),
      THREE.SRGBColorSpace,
    );
    colors[vBase * 3] = tmpColor.r;
    colors[vBase * 3 + 1] = tmpColor.g;
    colors[vBase * 3 + 2] = tmpColor.b;
    colors[(vBase + 1) * 3] = tmpColor.r * 0.92;
    colors[(vBase + 1) * 3 + 1] = tmpColor.g * 0.94;
    colors[(vBase + 1) * 3 + 2] = tmpColor.b * 0.95;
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
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Renders all four Western Ghats stream and gully drainage ribbons, passing
 * beneath both culverts and the Lower-Valley Road Bridge.
 */
export function StreamNetwork({
  heightfield,
  layout = DEFAULT_WORLD_LAYOUT,
  turbidity = 0,
  flowMultiplier = 1,
  hydrology,
  paused = false,
}: StreamNetworkProps) {
  const flowTexture = useMemo(() => createContinuousWaterCurrentTexture(), []);
  const geometries = useMemo(() => {
    const specs: readonly StreamSegmentSpec[] = [
      {
        id: 'mainSlopeGully',
        points: layout.streams.mainSlopeGully,
        startWidth: 1.1,
        endWidth: 2.2,
        surfaceOffsetY: 0.25,
        meanderAmplitudeMeters: 3.8,
        meanderCycles: 1.5,
      },
      {
        id: 'eastSlopeGully',
        points: layout.streams.eastSlopeGully,
        startWidth: 1.0,
        endWidth: 1.9,
        surfaceOffsetY: 0.24,
        meanderAmplitudeMeters: 3.2,
        meanderCycles: 1.5,
      },
      {
        id: 'westernTributary',
        points: layout.streams.westernTributary,
        startWidth: 2.2,
        endWidth: 4.0,
        surfaceOffsetY: 0.35,
      },
      {
        id: 'downstreamRavineAndValley',
        points: layout.streams.downstreamRavineAndValley,
        startWidth: 3.8,
        endWidth: 9.2,
        surfaceOffsetY: 0.45,
      },
    ];

    return specs.map((spec) => ({
      id: spec.id,
      geometry: buildStreamRibbonGeometry(spec, heightfield, layout),
    }));
  }, [heightfield, layout]);

  useEffect(() => {
    return () => {
      flowTexture.dispose();
      for (const item of geometries) {
        item.geometry.dispose();
      }
    };
  }, [flowTexture, geometries]);

  useFrame((_, delta) => {
    if (paused) return;
    flowTexture.offset.y -= Math.min(delta, 0.05) * 0.42 * clamp(flowMultiplier, 0.8, 3.2);
  });

  const baselineStageLiftY = clamp((flowMultiplier - 1) * 0.35, -0.05, 0.34);

  return (
    <group name="stream-network">
      {geometries.map((item) => {
        const ch = hydrology?.[item.id];
        const chTurbidity = clamp(ch ? ch.sedimentLoad : turbidity, 0, 1);
        const chLiftY = ch ? clamp(ch.waterLevelMeters - 0.04, -0.05, 0.65) : baselineStageLiftY;
        const chColor = new THREE.Color('#ffffff')
          .lerp(new THREE.Color('#cfad78'), clamp(chTurbidity * 1.15, 0, 1))
          .lerp(new THREE.Color('#9f6c3d'), smoothstepSilt(chTurbidity))
          .getStyle();

        return (
          <mesh
            key={item.id}
            name={`stream-${item.id}`}
            geometry={item.geometry}
            position={[0, chLiftY, 0]}
            receiveShadow
          >
            <meshStandardMaterial
              map={flowTexture}
              vertexColors
              color={chColor}
              roughness={lerp(0.18, 0.44, chTurbidity)}
              metalness={0.08}
              transparent
              opacity={lerp(0.88, 0.97, chTurbidity)}
            />
          </mesh>
        );
      })}
    </group>
  );
}

function smoothstepSilt(t: number): number {
  const x = clamp((t - 0.45) / 0.55, 0, 1);
  return x * x * (3 - 2 * x);
}
