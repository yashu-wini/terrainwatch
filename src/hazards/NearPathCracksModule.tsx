import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import type { ExperienceMode } from '../gameplay/types';
import type { SimulationState } from '../simulation';
import { clamp, sampleCentripetalCatmullRom } from '../terrain/mathHelpers';
import { sampleTerrainNormal } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { stepNearPathCracks, type NearPathCrackAnchor } from './nearPathCracks';

export interface ObserverPose {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export interface NearPathCracksModuleProps {
  readonly mode: ExperienceMode;
  readonly paused: boolean;
  readonly simulation: SimulationState;
  readonly getLiveSimulation?: () => SimulationState;
  readonly observerPoseRef: RefObject<ObserverPose>;
  readonly heightfield: TerrainHeightfield;
  readonly layout?: WorldLayoutConfig;
}

function getGroundQuaternion(
  heightfield: TerrainHeightfield,
  x: number,
  z: number,
  yaw: number,
): THREE.Quaternion {
  const n = sampleTerrainNormal(heightfield, x, z);
  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3(n.x, n.y, n.z).normalize();
  const slopeQ = new THREE.Quaternion().setFromUnitVectors(up, normal);
  const yawQ = new THREE.Quaternion().setFromAxisAngle(up, yaw);
  return slopeQ.multiply(yawQ);
}

/**
 * Renders subtle hairline ground/road cracks directly ahead (~1-2 m in Slope Watch,
 * ~2.5-4 m ahead of vehicle in Road Watch) along the user's actual path.
 * Uses one shared BoxGeometry and static materials with zero per-frame allocations.
 */
export function NearPathCracksModule({
  mode,
  paused,
  simulation,
  getLiveSimulation,
  observerPoseRef,
  heightfield,
  layout = DEFAULT_WORLD_LAYOUT,
}: NearPathCracksModuleProps) {
  const [cracks, setCracks] = useState<readonly NearPathCrackAnchor[]>([]);
  const cracksRef = useRef<readonly NearPathCrackAnchor[]>([]);
  const counterRef = useRef(0);
  const prevSeedRef = useRef(simulation.seed);
  const prevModeRef = useRef(mode);

  const roadSpline = useMemo(
    () => sampleCentripetalCatmullRom(layout.road.waypoints, 48),
    [layout.road.waypoints],
  );

  const sharedBox = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const materials = useMemo(
    () => ({
      fissure: new THREE.MeshStandardMaterial({
        color: '#140c08',
        roughness: 0.98,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
      soilEdge: new THREE.MeshStandardMaterial({
        color: '#5a3620',
        roughness: 0.95,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
      asphaltEdge: new THREE.MeshStandardMaterial({
        color: '#252423',
        roughness: 0.96,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    }),
    [],
  );

  useEffect(() => {
    return () => {
      sharedBox.dispose();
      materials.fissure.dispose();
      materials.soilEdge.dispose();
      materials.asphaltEdge.dispose();
    };
  }, [materials, sharedBox]);

  useEffect(() => {
    if (
      mode === 'overview' ||
      prevSeedRef.current !== simulation.seed ||
      prevModeRef.current !== mode ||
      simulation.elapsedSeconds < 0.05
    ) {
      prevSeedRef.current = simulation.seed;
      prevModeRef.current = mode;
      counterRef.current = 0;
      if (cracksRef.current.length > 0) {
        cracksRef.current = [];
        setCracks([]);
      }
    }
  }, [mode, simulation.elapsedSeconds, simulation.seed]);

  useFrame(() => {
    if (mode === 'overview' || paused) return;
    const pose = observerPoseRef.current;
    if (!pose) return;

    const liveSim = getLiveSimulation ? getLiveSimulation() : simulation;
    const next = stepNearPathCracks(cracksRef.current, {
      mode,
      observerX: pose.x,
      observerZ: pose.z,
      observerYaw: pose.yaw,
      simulation: liveSim,
      heightfield,
      roadSpline,
      layout,
      nextCounter: counterRef,
    });

    if (next !== cracksRef.current) {
      cracksRef.current = next;
      setCracks(next);
    }
  });

  if (mode === 'overview' || cracks.length === 0) return null;

  const instabilityScale = 0.8 + 0.65 * clamp(simulation.rainfall.slopeInstabilityIndex, 0, 1);

  return (
    <group name="near-path-slight-cracks">
      {cracks.map((crack) => {
        const ageGrow = clamp((simulation.elapsedSeconds - crack.createdAtSec) / 1.25, 0.35, 1);
        const quat = getGroundQuaternion(heightfield, crack.x, crack.z, crack.yaw);

        return (
          <group key={crack.id} position={[crack.x, crack.y, crack.z]} quaternion={quat}>
            {crack.segments.map((seg, idx) => {
              const len = seg.len * ageGrow;
              const width = seg.width * ageGrow * instabilityScale;
              return (
                <group
                  key={idx}
                  position={[seg.dx * ageGrow, 0, seg.dz * ageGrow]}
                  rotation={[0, seg.rotY, 0]}
                >
                  {/* Subtle disturbed soil or pavement rim */}
                  <mesh
                    geometry={sharedBox}
                    material={crack.onRoad ? materials.asphaltEdge : materials.soilEdge}
                    position={[0, -0.004, 0]}
                    scale={[len + 0.08, 0.016, width + (crack.onRoad ? 0.025 : 0.065)]}
                    receiveShadow
                  />
                  {/* Hairline recessed crack */}
                  <mesh
                    geometry={sharedBox}
                    material={materials.fissure}
                    position={[0, 0.005, 0]}
                    scale={[len, 0.024, width]}
                  />
                </group>
              );
            })}
          </group>
        );
      })}
    </group>
  );
}
