import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createSeededRng } from '../environment/seededRng';
import type { LandslideState } from '../simulation/simulationTypes';
import { clamp, lerp, smoothstep } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { sampleFailureSpine } from './failureZoneUtils';

export interface DebrisMovementModuleProps {
  readonly landslide: LandslideState;
  readonly heightfield: TerrainHeightfield;
  readonly seed: number;
}

interface DebrisParticleSpec {
  readonly startU: number;
  readonly endU: number;
  readonly lateralFrac: number;
  readonly toeSpreadLateral: number;
  readonly scale: number;
  readonly speedTier: number;
  readonly releaseDelay: number;
  readonly yaw: number;
  readonly spinRate: number;
}

/**
 * Module C – Debris and Rock Movement:
 * Simulates boulders and wet soil/mud fragments detaching from the failed slope,
 * descending along the main gully and runout path at size/type-specific speeds,
 * and accumulating at the slope toe and W3–W5 road/culvert entrance.
 */
export function DebrisMovementModule({
  landslide,
  heightfield,
  seed,
}: DebrisMovementModuleProps) {
  const boulderMeshRef = useRef<THREE.InstancedMesh>(null);
  const clodMeshRef = useRef<THREE.InstancedMesh>(null);

  const specs = useMemo(() => {
    const rng = createSeededRng(seed ^ 0x62d9f1a4);
    const boulders: DebrisParticleSpec[] = [];
    const clods: DebrisParticleSpec[] = [];

    for (let i = 0; i < 44; i++) {
      const scale = lerp(0.72, 1.85, rng());
      // Larger boulders travel slightly faster down steep gullies
      const speedTier = lerp(0.85, 1.35, clamp((scale - 0.72) / 1.13, 0, 1));
      boulders.push({
        startU: lerp(0.06, 0.42, rng()),
        endU: lerp(0.76, 1.0, rng()),
        lateralFrac: lerp(-0.6, 0.6, rng()),
        toeSpreadLateral: lerp(-0.9, 0.9, rng()),
        scale,
        speedTier,
        releaseDelay: lerp(0.0, 0.35, rng()),
        yaw: rng() * Math.PI * 2,
        spinRate: lerp(2.0, 5.5, rng()),
      });
    }

    for (let i = 0; i < 60; i++) {
      const scale = lerp(0.5, 1.25, rng());
      clods.push({
        startU: lerp(0.12, 0.52, rng()),
        endU: lerp(0.78, 1.0, rng()),
        lateralFrac: lerp(-0.68, 0.68, rng()),
        toeSpreadLateral: lerp(-0.98, 0.98, rng()),
        scale,
        speedTier: lerp(0.72, 1.12, rng()),
        releaseDelay: lerp(0.03, 0.42, rng()),
        yaw: rng() * Math.PI * 2,
        spinRate: lerp(1.0, 3.2, rng()),
      });
    }

    return { boulders, clods };
  }, [seed]);

  const geometries = useMemo(() => {
    return {
      boulder: new THREE.DodecahedronGeometry(0.78, 0),
      clod: new THREE.IcosahedronGeometry(0.62, 0),
    };
  }, []);

  useEffect(() => {
    return () => {
      geometries.boulder.dispose();
      geometries.clod.dispose();
    };
  }, [geometries]);

  const visible = landslide.debrisProgress > 0.01;

  useLayoutEffect(() => {
    const updateMesh = (
      mesh: THREE.InstancedMesh | null,
      items: readonly DebrisParticleSpec[],
      baseColorHex: string,
    ) => {
      if (!mesh) return;
      const dummy = new THREE.Object3D();
      const baseColor = new THREE.Color(baseColorHex);
      const c = new THREE.Color();

      for (let i = 0; i < items.length; i++) {
        const sp = items[i];
        const localProg = smoothstep(
          sp.releaseDelay,
          1.0,
          clamp(landslide.debrisProgress * sp.speedTier, 0, 1),
        );

        if (!visible || localProg <= 0.005) {
          dummy.position.set(0, -50, 0);
          dummy.scale.set(0.001, 0.001, 0.001);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }

        const u = lerp(sp.startU, sp.endU, localProg);
        const spine = sampleFailureSpine(landslide.failureZone, u);
        // Channelize in mid-runout, flare wider at road toe accumulation zone
        const lateralMeters =
          landslide.failureZone.halfWidthMeters *
          lerp(sp.lateralFrac, sp.toeSpreadLateral, smoothstep(0.65, 1.0, u)) *
          lerp(1.0, 0.65, Math.sin(u * Math.PI));

        const x = spine.x + spine.perpX * lateralMeters;
        const z = spine.z + spine.perpZ * lateralMeters;
        const groundY = sampleTerrainHeight(heightfield, x, z);
        const bounce =
          u < 0.85 && localProg < 0.95
            ? Math.abs(Math.sin(localProg * Math.PI * 6 + i)) * 0.32
            : 0;

        dummy.position.set(x, groundY + sp.scale * 0.44 + bounce, z);
        dummy.rotation.set(
          localProg * sp.spinRate,
          sp.yaw + localProg * 1.4,
          localProg * sp.spinRate * 0.4,
        );
        dummy.scale.set(sp.scale * 1.12, sp.scale * 0.78, sp.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        c.copy(baseColor).offsetHSL(((i % 5) - 2) * 0.015, 0, ((i % 3) - 1) * 0.05);
        mesh.setColorAt(i, c);
      }

      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    updateMesh(boulderMeshRef.current, specs.boulders, '#726a61');
    updateMesh(clodMeshRef.current, specs.clods, '#412615');
  }, [heightfield, landslide.debrisProgress, landslide.failureZone, specs, visible]);

  return (
    <group name="module-debris-movement">
      <instancedMesh
        ref={boulderMeshRef}
        args={[geometries.boulder, undefined, specs.boulders.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.94} />
      </instancedMesh>
      <instancedMesh
        ref={clodMeshRef}
        args={[geometries.clod, undefined, specs.clods.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.96} />
      </instancedMesh>
    </group>
  );
}
