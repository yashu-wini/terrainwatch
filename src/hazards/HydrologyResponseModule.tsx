import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import type { LandslideState } from '../simulation/simulationTypes';
import { clamp, lerp, sampleCentripetalCatmullRom } from '../terrain/mathHelpers';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import {
  buildConformingPuddleGeometry,
  buildConformingStreamRibbonGeometry,
  buildStreamSurgeOverlayGeometry,
  createMuddyFlowTexture,
} from './mudStreamUtils';

export interface HydrologyResponseModuleProps {
  readonly landslide: LandslideState;
  readonly heightfield: TerrainHeightfield;
  readonly layout?: WorldLayoutConfig;
  readonly paused: boolean;
}

/**
 * Module D (Continuous Muddy Runoff, Culvert Discharge & Road Overflow):
 * Renders visually connected, continuous muddy sediment flow ribbons along the
 * mountain gullies and ravine, culvert W4 discharge surge, and sloped W4 road overflow
 * without discrete particle blobs.
 */
export function HydrologyResponseModule({
  landslide,
  heightfield,
  layout = DEFAULT_WORLD_LAYOUT,
  paused,
}: HydrologyResponseModuleProps) {
  const w4 = layout.culverts[0];
  const roadSpline = useMemo(
    () => sampleCentripetalCatmullRom(layout.road.waypoints, 48),
    [layout.road.waypoints],
  );
  const muddyFlowTex = useMemo(() => createMuddyFlowTexture(), []);
  const gullySurgeTex = useMemo(() => createMuddyFlowTexture(), []);

  const geometries = useMemo(() => {
    const mainGully = buildStreamSurgeOverlayGeometry(
      layout.streams.mainSlopeGully.slice(0, -1),
      0.95,
      2.3,
      heightfield,
      3.8,
      1.5,
      0.34,
    );
    const eastGully = buildStreamSurgeOverlayGeometry(
      layout.streams.eastSlopeGully,
      0.85,
      1.95,
      heightfield,
      3.2,
      1.5,
      0.33,
    );
    const downstreamRavine = buildStreamSurgeOverlayGeometry(
      layout.streams.downstreamRavineAndValley.slice(1),
      3.4,
      7.2,
      heightfield,
      0,
      1.5,
      0.55,
    );
    const w4Plume = buildConformingStreamRibbonGeometry({
      start: { x: w4.x, z: w4.z + 4.5 },
      end: { x: 6.5, z: -12 },
      halfWidthStart: 1.05,
      halfWidthEnd: 2.35,
      heightfield,
      segments: 18,
      meanderMeters: 0.65,
      centerLiftMeters: 0.36,
      edgeLiftMeters: 0.24,
    });
    const w4Overflow = buildConformingPuddleGeometry(
      w4.x + 1.2,
      w4.z + 0.2,
      6.2,
      heightfield,
      roadSpline,
      0.032,
    );

    return { mainGully, eastGully, downstreamRavine, w4Plume, w4Overflow };
  }, [heightfield, layout.streams, roadSpline, w4.x, w4.z]);

  useEffect(() => {
    return () => {
      muddyFlowTex.dispose();
      gullySurgeTex.dispose();
      Object.values(geometries).forEach((g) => g.dispose());
    };
  }, [geometries, gullySurgeTex, muddyFlowTex]);

  useFrame((_, delta) => {
    if (paused) return;
    const dt = Math.min(delta, 0.05);
    const flowMult = landslide.hydrology.mainSlopeGully.flowSpeedMultiplier;
    gullySurgeTex.offset.y -= dt * (0.68 * clamp(flowMult, 0.85, 3.0));
    muddyFlowTex.offset.y -= dt * (0.72 + flowMult * 0.45);
  });

  const mainHyd = landslide.hydrology.mainSlopeGully;
  const eastHyd = landslide.hydrology.eastSlopeGully;
  const downHyd = landslide.hydrology.downstreamRavineAndValley;
  const overflow = clamp(landslide.roadDamage.culvertOverflowOnRoad, 0, 1);
  const bridgeSludge = clamp(landslide.bridgeFailure?.sludgeSurgeIntensity ?? 0, 0, 1);

  const mainOpacity = clamp((mainHyd.sedimentLoad - 0.16) * 0.92, 0, 0.86);
  const eastOpacity = clamp((eastHyd.sedimentLoad - 0.18) * 0.82, 0, 0.78);
  const downOpacity = clamp(Math.max((downHyd.sedimentLoad - 0.2) * 0.85, bridgeSludge * 0.9), 0, 0.92);
  const surgeIntensity = clamp((mainHyd.flowSpeedMultiplier - 1.0) / 1.4, 0, 1);

  return (
    <group name="module-hydrology-response">
      {/* Continuous muddy turbulent sediment surge flowing down Main Slope Gully */}
      {mainOpacity > 0.04 && (
        <mesh
          geometry={geometries.mainGully}
          position={[0, clamp(mainHyd.waterLevelMeters - 0.05, 0, 0.55), 0]}
          receiveShadow
        >
          <meshStandardMaterial
            map={gullySurgeTex}
            color="#8a6239"
            transparent
            opacity={mainOpacity}
            roughness={0.28}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
      )}

      {/* Continuous muddy surge along East Slope Gully */}
      {eastOpacity > 0.04 && (
        <mesh
          geometry={geometries.eastGully}
          position={[0, clamp(eastHyd.waterLevelMeters - 0.05, 0, 0.5), 0]}
          receiveShadow
        >
          <meshStandardMaterial
            map={gullySurgeTex}
            color="#835d36"
            transparent
            opacity={eastOpacity}
            roughness={0.3}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
      )}

      {/* Continuous muddy flow surge through Downstream Ravine & Confluence */}
      {downOpacity > 0.04 && (
        <mesh
          geometry={geometries.downstreamRavine}
          position={[0, clamp(downHyd.waterLevelMeters - 0.06, 0, 0.55), 0]}
          receiveShadow
        >
          <meshStandardMaterial
            map={gullySurgeTex}
            color="#7e5a35"
            transparent
            opacity={downOpacity}
            roughness={0.28}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
      )}

      {/* Continuous W4 culvert outlet discharge stream entering the downstream ravine */}
      {surgeIntensity > 0.08 && (
        <mesh geometry={geometries.w4Plume} receiveShadow>
          <meshStandardMaterial
            map={muddyFlowTex}
            vertexColors
            transparent
            opacity={lerp(0.35, 0.88, surgeIntensity)}
            roughness={0.26}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
      )}

      {/* Localized culvert-choke muddy sheet flooding cleanly across the sloped W4 carriageway */}
      {overflow > 0.04 && (
        <mesh geometry={geometries.w4Overflow} receiveShadow>
          <meshStandardMaterial
            map={muddyFlowTex}
            color="#8a653f"
            transparent
            opacity={lerp(0.42, 0.9, overflow)}
            roughness={0.26}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
      )}
    </group>
  );
}
