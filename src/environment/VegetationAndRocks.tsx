import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import {
  evaluateSlideSurfaceDisplacement,
  projectPointOntoFailureZone,
} from '../hazards/failureZoneUtils';
import type { LandslideState } from '../simulation/simulationTypes';
import { clamp, lerp, smoothstep } from '../terrain/mathHelpers';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import {
  generateEnvironmentPlacements,
  type EnvironmentPlacements,
  type InstancePlacement,
} from './placementRules';

export interface VegetationAndRocksProps {
  readonly heightfield: TerrainHeightfield;
  readonly placements?: EnvironmentPlacements;
  readonly layout?: WorldLayoutConfig;
  readonly landslide?: LandslideState;
}

interface AffectedTreeEntry {
  readonly index: number;
  readonly u: number;
  readonly signedLateral: number;
  readonly fallAzimuth: number;
  readonly releaseOrder: number;
  readonly snaps: boolean;
}

function findAffectedEntries(
  items: readonly InstancePlacement[],
  landslide: LandslideState | undefined,
): AffectedTreeEntry[] {
  if (!landslide) return [];
  const entries: AffectedTreeEntry[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const proj = projectPointOntoFailureZone(item.x, item.z, landslide.failureZone);
    if (proj.insideRunoutCorridor || (proj.u >= 0.02 && proj.u <= 0.98 && proj.normalizedLateral <= 1.24)) {
      const hash = Math.abs(Math.sin(item.x * 12.9898 + item.z * 78.233) * 43758.5453) % 1;
      entries.push({
        index: i,
        u: proj.u,
        signedLateral: proj.signedLateral,
        fallAzimuth: lerp(-0.55, 0.55, hash),
        releaseOrder: clamp(proj.u * 0.45 + hash * 0.25, 0, 0.55),
        snaps: hash > 0.55,
      });
    }
  }
  return entries;
}

function updateAffectedTreeMeshes(
  trunkMesh: THREE.InstancedMesh | null,
  canopyMesh: THREE.InstancedMesh | null,
  items: readonly InstancePlacement[],
  affected: readonly AffectedTreeEntry[],
  landslide: LandslideState,
  heightfield: TerrainHeightfield,
  trunkYOffset: number,
  canopyYOffset: number,
  canopyNonUniformY = 1,
): void {
  if (!trunkMesh || !canopyMesh || affected.length === 0) return;

  const pivotObj = new THREE.Object3D();
  const childObj = new THREE.Object3D();
  const mat = new THREE.Matrix4();
  const spineDirAngle = Math.atan2(
    landslide.failureZone.toeX - landslide.failureZone.crownX,
    landslide.failureZone.toeZ - landslide.failureZone.crownZ,
  );
  const resetToUpright =
    landslide.phase === 'monitoring' &&
    landslide.preFailureIntensity < 0.05 &&
    landslide.massDisplacement === 0;

  for (const entry of affected) {
    const item = items[entry.index];
    if (resetToUpright) {
      childObj.position.set(item.x, item.y + trunkYOffset * item.scale, item.z);
      childObj.rotation.set(0, item.yaw, 0);
      childObj.scale.set(item.scale, item.scale, item.scale);
      childObj.updateMatrix();
      trunkMesh.setMatrixAt(entry.index, childObj.matrix);

      childObj.position.set(item.x, item.y + canopyYOffset * item.scale, item.z);
      childObj.scale.set(item.scale, item.scale * canopyNonUniformY, item.scale);
      childObj.updateMatrix();
      canopyMesh.setMatrixAt(entry.index, childObj.matrix);
      continue;
    }

    const moveProg = smoothstep(entry.releaseOrder, 1.0, landslide.massDisplacement);
    const preTilt = landslide.preFailureIntensity * 0.22;

    const pos =
      moveProg > 0.005
        ? evaluateSlideSurfaceDisplacement(
            landslide.failureZone,
            entry.u,
            entry.signedLateral,
            moveProg,
            heightfield,
          )
        : { x: item.x, y: item.y, z: item.z };

    const fallAngle =
      preTilt +
      smoothstep(0.05, 0.72, moveProg + landslide.scarpSeparation * 0.35) *
        (entry.snaps ? Math.PI * 0.48 : Math.PI * 0.43);

    pivotObj.position.set(pos.x, pos.y, pos.z);
    pivotObj.rotation.set(0, spineDirAngle + entry.fallAzimuth, 0);
    pivotObj.rotateX(fallAngle);
    pivotObj.updateMatrix();

    childObj.position.set(0, trunkYOffset * item.scale, 0);
    childObj.rotation.set(0, item.yaw, 0);
    childObj.scale.set(item.scale, item.scale, item.scale);
    childObj.updateMatrix();
    mat.multiplyMatrices(pivotObj.matrix, childObj.matrix);
    trunkMesh.setMatrixAt(entry.index, mat);

    childObj.position.set(0, canopyYOffset * item.scale, 0);
    childObj.scale.set(item.scale, item.scale * canopyNonUniformY, item.scale);
    childObj.updateMatrix();
    mat.multiplyMatrices(pivotObj.matrix, childObj.matrix);
    canopyMesh.setMatrixAt(entry.index, mat);
  }

  trunkMesh.instanceMatrix.needsUpdate = true;
  canopyMesh.instanceMatrix.needsUpdate = true;
}

function applyInstanceTransforms(
  mesh: THREE.InstancedMesh | null,
  items: readonly InstancePlacement[],
  baseColorHex: string,
  yOffset = 0,
  nonUniformY = 1,
): void {
  if (!mesh) return;
  const dummy = new THREE.Object3D();
  const baseColor = new THREE.Color(baseColorHex);
  const color = new THREE.Color();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    dummy.position.set(item.x, item.y + yOffset * item.scale, item.z);
    dummy.rotation.set(0, item.yaw, 0);
    dummy.scale.set(item.scale, item.scale * nonUniformY, item.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    color.copy(baseColor).offsetHSL(item.toneShift * 0.15, 0, item.toneShift * 0.35);
    mesh.setColorAt(i, color);
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/**
 * Renders Western Ghats rainforest trees, broadleaf shola canopies, palms,
 * bushes, grass tufts, plantation shrubs, and rocky boulders via InstancedMesh.
 */
export function VegetationAndRocks({
  heightfield,
  placements: providedPlacements,
  layout = DEFAULT_WORLD_LAYOUT,
  landslide,
}: VegetationAndRocksProps) {
  const placements = useMemo(
    () => providedPlacements ?? generateEnvironmentPlacements(heightfield, layout),
    [heightfield, layout, providedPlacements],
  );

  const affectedSets = useMemo(() => {
    return {
      tall: findAffectedEntries(placements.tallTrees, landslide),
      broad: findAffectedEntries(placements.broadleafTrees, landslide),
      palm: findAffectedEntries(placements.palms, landslide),
    };
    // Only recompute affected indices when placements or failure zone bounds change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placements, landslide?.failureZone.crownX, landslide?.failureZone.toeX]);

  const tallTrunkRef = useRef<THREE.InstancedMesh>(null);
  const tallCanopyRef = useRef<THREE.InstancedMesh>(null);
  const broadTrunkRef = useRef<THREE.InstancedMesh>(null);
  const broadCanopyRef = useRef<THREE.InstancedMesh>(null);
  const palmTrunkRef = useRef<THREE.InstancedMesh>(null);
  const palmCrownRef = useRef<THREE.InstancedMesh>(null);
  const bushRef = useRef<THREE.InstancedMesh>(null);
  const grassRef = useRef<THREE.InstancedMesh>(null);
  const rockRef = useRef<THREE.InstancedMesh>(null);
  const plantationRef = useRef<THREE.InstancedMesh>(null);

  const geometries = useMemo(() => {
    const tallTrunk = new THREE.CylinderGeometry(0.22, 0.38, 6.2, 6);
    const tallCanopy = new THREE.ConeGeometry(2.8, 7.2, 7);
    const broadTrunk = new THREE.CylinderGeometry(0.24, 0.4, 3.8, 6);
    const broadCanopy = new THREE.DodecahedronGeometry(2.6, 1);
    const palmTrunk = new THREE.CylinderGeometry(0.14, 0.24, 7.6, 6);
    const palmCrown = new THREE.ConeGeometry(2.6, 1.8, 7);
    const bush = new THREE.DodecahedronGeometry(1.05, 0);
    const grass = new THREE.ConeGeometry(0.45, 0.85, 5);
    const rock = new THREE.DodecahedronGeometry(1.15, 0);
    const plantation = new THREE.DodecahedronGeometry(1.1, 0);

    return {
      tallTrunk,
      tallCanopy,
      broadTrunk,
      broadCanopy,
      palmTrunk,
      palmCrown,
      bush,
      grass,
      rock,
      plantation,
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(geometries).forEach((g) => g.dispose());
    };
  }, [geometries]);

  useLayoutEffect(() => {
    applyInstanceTransforms(tallTrunkRef.current, placements.tallTrees, '#5d4936', 3.1);
    applyInstanceTransforms(tallCanopyRef.current, placements.tallTrees, '#355931', 8.0);
    applyInstanceTransforms(broadTrunkRef.current, placements.broadleafTrees, '#634f3b', 1.9);
    applyInstanceTransforms(broadCanopyRef.current, placements.broadleafTrees, '#3f6438', 5.1, 0.82);
    applyInstanceTransforms(palmTrunkRef.current, placements.palms, '#786650', 3.8);
    applyInstanceTransforms(palmCrownRef.current, placements.palms, '#4a6f39', 7.9, 0.75);
    applyInstanceTransforms(bushRef.current, placements.bushes, '#43643a', 0.65, 0.72);
    applyInstanceTransforms(grassRef.current, placements.grassClumps, '#56743f', 0.42);
    applyInstanceTransforms(rockRef.current, placements.rocks, '#756a60', 0.55, 0.76);
    applyInstanceTransforms(plantationRef.current, placements.plantationShrubs, '#3a6234', 0.85, 0.9);
  }, [placements]);

  const wasDisplacedRef = useRef(false);

  // Module B: Dynamically tilt, translate, uproot, and fell only trees inside the active failure zone
  useLayoutEffect(() => {
    if (!landslide) return;
    const isCalm =
      landslide.phase === 'monitoring' &&
      landslide.preFailureIntensity < 0.05 &&
      landslide.massDisplacement === 0;
    if (isCalm && !wasDisplacedRef.current) {
      return;
    }
    wasDisplacedRef.current = !isCalm;

    updateAffectedTreeMeshes(
      tallTrunkRef.current,
      tallCanopyRef.current,
      placements.tallTrees,
      affectedSets.tall,
      landslide,
      heightfield,
      3.1,
      8.0,
      1,
    );
    updateAffectedTreeMeshes(
      broadTrunkRef.current,
      broadCanopyRef.current,
      placements.broadleafTrees,
      affectedSets.broad,
      landslide,
      heightfield,
      1.9,
      5.1,
      0.82,
    );
    updateAffectedTreeMeshes(
      palmTrunkRef.current,
      palmCrownRef.current,
      placements.palms,
      affectedSets.palm,
      landslide,
      heightfield,
      3.8,
      7.9,
      0.75,
    );
  }, [affectedSets, heightfield, landslide, placements]);

  return (
    <group name="vegetation-and-rocks">
      {/* Tall rainforest trees */}
      <instancedMesh
        ref={tallTrunkRef}
        args={[geometries.tallTrunk, undefined, placements.tallTrees.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.95} />
      </instancedMesh>
      <instancedMesh
        ref={tallCanopyRef}
        args={[geometries.tallCanopy, undefined, placements.tallTrees.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.88} />
      </instancedMesh>

      {/* Broadleaf shola trees */}
      <instancedMesh
        ref={broadTrunkRef}
        args={[geometries.broadTrunk, undefined, placements.broadleafTrees.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.95} />
      </instancedMesh>
      <instancedMesh
        ref={broadCanopyRef}
        args={[geometries.broadCanopy, undefined, placements.broadleafTrees.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.88} />
      </instancedMesh>

      {/* Valley & foothill palms */}
      <instancedMesh
        ref={palmTrunkRef}
        args={[geometries.palmTrunk, undefined, placements.palms.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.92} />
      </instancedMesh>
      <instancedMesh
        ref={palmCrownRef}
        args={[geometries.palmCrown, undefined, placements.palms.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.84} />
      </instancedMesh>

      {/* Tropical shrubs & bushes */}
      <instancedMesh
        ref={bushRef}
        args={[geometries.bush, undefined, placements.bushes.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.9} />
      </instancedMesh>

      {/* Clearing grass / fern clumps */}
      <instancedMesh
        ref={grassRef}
        args={[geometries.grass, undefined, placements.grassClumps.length]}
        frustumCulled={false}
        receiveShadow
      >
        <meshStandardMaterial roughness={0.92} />
      </instancedMesh>

      {/* Scattered boulders & outcrop rocks */}
      <instancedMesh
        ref={rockRef}
        args={[geometries.rock, undefined, placements.rocks.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.94} metalness={0.04} />
      </instancedMesh>

      {/* Settlement coffee / areca plantation shrubs */}
      <instancedMesh
        ref={plantationRef}
        args={[geometries.plantation, undefined, placements.plantationShrubs.length]}
        frustumCulled={false}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial roughness={0.88} />
      </instancedMesh>
    </group>
  );
}
