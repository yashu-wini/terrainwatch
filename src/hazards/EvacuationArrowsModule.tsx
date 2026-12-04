import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import type { ExperienceMode } from '../gameplay/types';
import { evaluateEvacuationGuidance, type LandslideState } from '../simulation';
import { clamp, sampleCentripetalCatmullRom } from '../terrain/mathHelpers';
import { sampleTerrainHeight, sampleTerrainNormal } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { sampleGroundOrRoadSurfaceY } from './mudStreamUtils';
import type { ObserverPose } from './NearPathCracksModule';

export interface EvacuationArrowsModuleProps {
  readonly mode: ExperienceMode;
  readonly paused: boolean;
  readonly landslide: LandslideState;
  readonly observerPoseRef: RefObject<ObserverPose>;
  readonly heightfield: TerrainHeightfield;
  readonly layout?: WorldLayoutConfig;
}

const CHEVRON_OFFSETS_METERS = [2.8, 6.2, 10.0, 14.4] as const;

/**
 * Renders glowing, sequentially pulsing 3D ground chevron arrows from the Slope Watch
 * user toward the active GSI-validated evacuation direction, plus a destination beacon
 * on the recommended safe shelter clearing.
 */
export function EvacuationArrowsModule({
  mode,
  paused,
  landslide,
  observerPoseRef,
  heightfield,
  layout = DEFAULT_WORLD_LAYOUT,
}: EvacuationArrowsModuleProps) {
  const chevronGroupRefs = useRef<(THREE.Group | null)[]>([null, null, null, null]);
  const beaconRef = useRef<THREE.Group>(null);
  const pulseClockRef = useRef(0);

  const roadSpline = useMemo(
    () => sampleCentripetalCatmullRom(layout.road.waypoints, 48),
    [layout.road.waypoints],
  );

  const geometries = useMemo(() => {
    const wing = new THREE.BoxGeometry(0.18, 0.08, 0.72);
    const stem = new THREE.BoxGeometry(0.16, 0.08, 0.65);
    const beaconRing = new THREE.TorusGeometry(4.2, 0.22, 10, 36);
    const beaconBeam = new THREE.CylinderGeometry(0.45, 1.15, 22, 14, 1, true);
    return { wing, stem, beaconRing, beaconBeam };
  }, []);

  const materials = useMemo(() => {
    const chevrons = CHEVRON_OFFSETS_METERS.map(
      () =>
        new THREE.MeshBasicMaterial({
          color: '#34eb95',
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        }),
    );
    const beacon = new THREE.MeshBasicMaterial({
      color: '#32e68e',
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    return { chevrons, beacon };
  }, []);

  useEffect(() => {
    return () => {
      geometries.wing.dispose();
      geometries.stem.dispose();
      geometries.beaconRing.dispose();
      geometries.beaconBeam.dispose();
      materials.chevrons.forEach((m) => m.dispose());
      materials.beacon.dispose();
    };
  }, [geometries, materials]);

  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const normVec = useMemo(() => new THREE.Vector3(), []);
  const slopeQ = useMemo(() => new THREE.Quaternion(), []);
  const yawQ = useMemo(() => new THREE.Quaternion(), []);

  useFrame((_, delta) => {
    const active = mode === 'slope-watch' && landslide.phase !== 'monitoring';
    if (!active) {
      for (const g of chevronGroupRefs.current) {
        if (g) g.visible = false;
      }
      if (beaconRef.current) beaconRef.current.visible = false;
      return;
    }

    const pose = observerPoseRef.current;
    if (!pose) return;

    if (!paused) {
      pulseClockRef.current += Math.min(delta, 0.05);
    }

    const guidance = evaluateEvacuationGuidance(
      pose.x,
      pose.z,
      false,
      heightfield,
      landslide,
      layout,
    );
    const target = guidance.targetPoint;
    if (!target || guidance.routeStatus === 'reached-safe-ground') {
      for (const g of chevronGroupRefs.current) {
        if (g) g.visible = false;
      }
      if (beaconRef.current) beaconRef.current.visible = false;
      return;
    }

    const dx = target.x - pose.x;
    const dz = target.z - pose.z;
    const totalDist = Math.hypot(dx, dz);
    if (totalDist < 2.0) {
      for (const g of chevronGroupRefs.current) {
        if (g) g.visible = false;
      }
      return;
    }

    const dirX = dx / totalDist;
    const dirZ = dz / totalDist;
    // Tip points along local -Z; rotate (0,0,-1) -> (dirX, 0, dirZ)
    const dirYaw = Math.atan2(-dirX, -dirZ);

    for (let i = 0; i < CHEVRON_OFFSETS_METERS.length; i++) {
      const grp = chevronGroupRefs.current[i];
      if (!grp) continue;
      const distAhead = CHEVRON_OFFSETS_METERS[i];
      if (distAhead >= totalDist - 1.5) {
        grp.visible = false;
        continue;
      }

      grp.visible = true;
      const ax = clamp(pose.x + dirX * distAhead, layout.bounds.minX + 6, layout.bounds.maxX - 6);
      const az = clamp(pose.z + dirZ * distAhead, layout.bounds.minZ + 6, layout.bounds.maxZ - 6);
      const ay = sampleGroundOrRoadSurfaceY(ax, az, heightfield, roadSpline) + 0.34;
      grp.position.set(ax, ay, az);

      const n = sampleTerrainNormal(heightfield, ax, az);
      normVec.set(n.x, n.y, n.z).normalize();
      slopeQ.setFromUnitVectors(upVec, normVec);
      yawQ.setFromAxisAngle(upVec, dirYaw);
      grp.quaternion.copy(slopeQ).multiply(yawQ);

      // Sequential outward wave so user naturally reads the direction of travel
      const wave = 0.5 + 0.5 * Math.sin(pulseClockRef.current * 4.4 - i * 1.15);
      const s = 0.88 + wave * 0.24;
      grp.scale.set(s, 1, s);
      materials.chevrons[i].opacity = 0.42 + wave * 0.52;
    }

    // Show destination beacon at Area A / Area B when directing to a validated clearing
    const beacon = beaconRef.current;
    if (beacon) {
      const showBeacon =
        guidance.recommendedTarget === 'area-a' || guidance.recommendedTarget === 'area-b';
      beacon.visible = showBeacon;
      if (showBeacon) {
        const by = sampleTerrainHeight(heightfield, target.x, target.z);
        beacon.position.set(target.x, by, target.z);
        materials.beacon.opacity = 0.22 + 0.14 * Math.sin(pulseClockRef.current * 2.8);
      }
    }
  });

  return (
    <group name="evacuation-guide-arrows">
      {CHEVRON_OFFSETS_METERS.map((_, idx) => (
        <group
          key={idx}
          visible={false}
          ref={(el) => {
            chevronGroupRefs.current[idx] = el;
          }}
        >
          {/* Left wing pointing forward (-Z) */}
          <mesh
            geometry={geometries.wing}
            material={materials.chevrons[idx]}
            position={[-0.24, 0, 0.04]}
            rotation={[0, -0.68, 0]}
          />
          {/* Right wing pointing forward (-Z) */}
          <mesh
            geometry={geometries.wing}
            material={materials.chevrons[idx]}
            position={[0.24, 0, 0.04]}
            rotation={[0, 0.68, 0]}
          />
          {/* Short tail stem */}
          <mesh
            geometry={geometries.stem}
            material={materials.chevrons[idx]}
            position={[0, 0, 0.36]}
          />
        </group>
      ))}

      {/* Destination safe-zone ring & beacon */}
      <group ref={beaconRef} visible={false}>
        <mesh
          geometry={geometries.beaconRing}
          material={materials.beacon}
          position={[0, 0.35, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        />
        <mesh
          geometry={geometries.beaconBeam}
          material={materials.beacon}
          position={[0, 11, 0]}
        />
      </group>
    </group>
  );
}
