import { useMemo } from 'react';
import { createSeededRng } from '../environment/seededRng';
import type { LandslideState } from '../simulation/simulationTypes';
import { clamp, lerp, smoothstep } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { sampleFailureSpine } from './failureZoneUtils';
import {
  buildFallenRoadBranchesData,
  buildFallenRoadTreesData,
  type FallenRoadBranchSpec,
  type FallenRoadTreeSpec,
} from './roadObstacles';

export interface VegetationFailureModuleProps {
  readonly landslide: LandslideState;
  readonly heightfield: TerrainHeightfield;
  readonly seed: number;
}

/**
 * Module B (Supplementary Exposed Roots & Fallen Roadside Timber):
 * Works alongside VegetationAndRocks' failure-zone tree tilting/uprooting to render
 * exposed root plates on uprooted trees and fallen trees blocking the W3–W5 road section.
 */
export function VegetationFailureModule({
  landslide,
  heightfield,
  seed,
}: VegetationFailureModuleProps) {
  const { failureZone: zone, roadDamage } = landslide;

  const slopeRootWads = useMemo(() => {
    const rng = createSeededRng(seed ^ 0x5c31a82e);
    const items: { baseU: number; lateralFrac: number; yaw: number; scale: number }[] = [];
    for (let i = 0; i < 8; i++) {
      items.push({
        baseU: lerp(0.18, 0.62, rng()),
        lateralFrac: lerp(-0.65, 0.65, rng()),
        yaw: rng() * Math.PI * 2,
        scale: lerp(1.05, 1.75, rng()),
      });
    }
    return items;
  }, [seed]);

  const roadFallenTrees = useMemo<readonly FallenRoadTreeSpec[]>(
    () => buildFallenRoadTreesData(roadDamage, heightfield, seed),
    [heightfield, roadDamage, seed],
  );
  const roadFallenBranches = useMemo<readonly FallenRoadBranchSpec[]>(
    () => buildFallenRoadBranchesData(roadDamage, heightfield, seed),
    [heightfield, roadDamage, seed],
  );

  const showUprootedWads = landslide.massDisplacement > 0.12;
  const roadTreeFall = clamp(roadDamage.fallenTreeObstruction, 0, 1);

  return (
    <group name="module-vegetation-failure">
      {/* Exposed upturned root wads moving with failed slope mass */}
      {showUprootedWads &&
        slopeRootWads.map((wad, idx) => {
          const u = clamp(wad.baseU + landslide.massDisplacement * 0.26, 0, 0.92);
          const s = sampleFailureSpine(zone, u);
          const x = s.x + s.perpX * zone.halfWidthMeters * wad.lateralFrac;
          const z = s.z + s.perpZ * zone.halfWidthMeters * wad.lateralFrac;
          const y = sampleTerrainHeight(heightfield, x, z);
          const emerge = smoothstep(0.12, 0.42, landslide.massDisplacement);
          return (
            <mesh
              key={`slope-root-${idx}`}
              position={[x, y + 0.32 * emerge, z]}
              rotation={[0.7, wad.yaw, 0.4]}
              scale={[wad.scale * emerge, wad.scale * emerge, wad.scale * emerge]}
              castShadow
            >
              <dodecahedronGeometry args={[0.92, 0]} />
              <meshStandardMaterial color="#4e3824" roughness={0.96} />
            </mesh>
          );
        })}

      {/* Fallen broken trees and snapped branches slowly settling across carriageway */}
      {roadTreeFall > 0.04 &&
        roadFallenTrees.map((tree, idx) => {
          // Topple from upslope cut down onto the carriageway
          const fallAngle = lerp(0.15, Math.PI * 0.49, roadTreeFall);
          const dropY = lerp(5.2, 0.42, roadTreeFall);
          return (
            <group
              key={tree.id}
              position={[tree.x, tree.y + dropY, tree.z]}
              rotation={[0, tree.yaw, 0]}
            >
              {/* Snapped trunk lying across carriageway */}
              <group rotation={[fallAngle, 0, (idx % 2 === 0 ? 1 : -1) * 0.08]}>
                <mesh castShadow receiveShadow>
                  <cylinderGeometry args={[tree.radius * 0.65, tree.radius, tree.length, 7]} />
                  <meshStandardMaterial color="#584330" roughness={0.95} />
                </mesh>
                {/* Crushed foliage crown */}
                <mesh position={[0, tree.length * 0.36, 0]} castShadow receiveShadow>
                  <dodecahedronGeometry args={[2.1, 0]} />
                  <meshStandardMaterial color="#34532c" roughness={0.92} />
                </mesh>
                {/* Exposed root wad at butt end */}
                <mesh position={[0, tree.rootOffset, 0]} castShadow>
                  <dodecahedronGeometry args={[0.95, 0]} />
                  <meshStandardMaterial color="#493320" roughness={0.96} />
                </mesh>
              </group>
            </group>
          );
        })}

      {roadTreeFall > 0.04 &&
        roadFallenBranches.map((br) => {
          const dropY = lerp(3.4, 0.28, roadTreeFall);
          const tilt = lerp(0.25, Math.PI * 0.48, roadTreeFall);
          const grow = lerp(0.45, 1.0, roadTreeFall);
          return (
            <group
              key={br.id}
              position={[br.x, br.y + dropY, br.z]}
              rotation={[0, br.yaw, 0]}
              scale={[grow, grow, grow]}
            >
              <group rotation={[tilt, 0, 0.05]}>
                {/* Main broken limb */}
                <mesh castShadow receiveShadow>
                  <cylinderGeometry args={[br.radius * 0.55, br.radius, br.length, 6]} />
                  <meshStandardMaterial color="#543f2c" roughness={0.95} />
                </mesh>
                {/* Forked offshoot branch & leaves */}
                <mesh
                  position={[br.forkAngle * 0.4, br.length * 0.18, 0]}
                  rotation={[0, 0, br.forkAngle]}
                  castShadow
                >
                  <cylinderGeometry args={[br.radius * 0.35, br.radius * 0.7, br.length * 0.55, 5]} />
                  <meshStandardMaterial color="#4e3a28" roughness={0.95} />
                </mesh>
                <mesh position={[0, br.length * 0.38, 0]} castShadow>
                  <dodecahedronGeometry args={[0.72, 0]} />
                  <meshStandardMaterial color="#37572e" roughness={0.9} />
                </mesh>
              </group>
            </group>
          );
        })}
    </group>
  );
}
