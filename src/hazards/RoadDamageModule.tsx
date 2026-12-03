import { useMemo } from 'react';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import { createSeededRng } from '../environment/seededRng';
import type { RoadDamageState } from '../simulation/simulationTypes';
import { clamp, lerp, projectOntoPolyline, sampleCentripetalCatmullRom } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';

export interface RoadDamageModuleProps {
  readonly roadDamage: RoadDamageState;
  readonly heightfield: TerrainHeightfield;
  readonly layout?: WorldLayoutConfig;
  readonly seed: number;
}

/**
 * Module E – Road Damage:
 * Applies localized pavement fracture, shoulder slump/erosion, mud accumulation,
 * and rock/soil road debris accumulation solely along the impacted W3–W5 road section.
 */
export function RoadDamageModule({
  roadDamage,
  heightfield,
  layout = DEFAULT_WORLD_LAYOUT,
  seed,
}: RoadDamageModuleProps) {
  const centerSample = useMemo(() => {
    const spline = sampleCentripetalCatmullRom(layout.road.waypoints, 48);
    const proj = projectOntoPolyline(
      roadDamage.affectedCenterX,
      roadDamage.affectedCenterZ,
      spline,
    );
    const cx = proj.closestX;
    const cz = proj.closestZ;
    const cy = Math.max(proj.elevation, sampleTerrainHeight(heightfield, cx, cz));

    // Local tangent along road
    const projNext = projectOntoPolyline(cx + 2, cz, spline);
    const yaw = Math.atan2(projNext.closestX - cx, projNext.closestZ - cz);
    return { x: cx, y: cy, z: cz, yaw };
  }, [heightfield, layout.road.waypoints, roadDamage.affectedCenterX, roadDamage.affectedCenterZ]);

  const localCracksAndDebris = useMemo(() => {
    const rng = createSeededRng(seed ^ 0x41c0d987);
    const cracks = [];
    for (let i = 0; i < 8; i++) {
      const along = lerp(-14, 14, i / 7) + (rng() - 0.5) * 2.2;
      const across = (rng() - 0.5) * 4.4;
      const yaw = (rng() - 0.5) * 1.1;
      const x = centerSample.x + Math.sin(centerSample.yaw) * along + Math.cos(centerSample.yaw) * across;
      const z = centerSample.z + Math.cos(centerSample.yaw) * along - Math.sin(centerSample.yaw) * across;
      const y = sampleTerrainHeight(heightfield, x, z);
      cracks.push({ x, y: Math.max(centerSample.y, y), z, yaw, len: lerp(2.2, 4.6, rng()) });
    }

    const rubbleMounds = [];
    for (let i = 0; i < 10; i++) {
      const along = lerp(-12, 12, i / 9) + (rng() - 0.5) * 1.8;
      const across = lerp(-2.8, 2.4, rng());
      const x = centerSample.x + Math.sin(centerSample.yaw) * along + Math.cos(centerSample.yaw) * across;
      const z = centerSample.z + Math.cos(centerSample.yaw) * along - Math.sin(centerSample.yaw) * across;
      const y = Math.max(centerSample.y, sampleTerrainHeight(heightfield, x, z));
      rubbleMounds.push({
        x,
        y,
        z,
        rx: lerp(1.1, 2.6, rng()),
        ry: lerp(0.55, 1.35, rng()),
        rz: lerp(1.0, 2.3, rng()),
        yaw: rng() * Math.PI,
      });
    }

    return { cracks, rubbleMounds };
  }, [centerSample, heightfield, seed]);

  const crackAlpha = clamp(roadDamage.crackIntensity, 0, 1);
  const shoulderAlpha = clamp(roadDamage.shoulderErosion, 0, 1);
  const mudAlpha = clamp(roadDamage.mudCoverage, 0, 1);
  const debrisAlpha = clamp(roadDamage.debrisObstruction, 0, 1);

  return (
    <group name="module-road-damage">
      {/* Localized asphalt cracking along affected W3–W5 carriageway */}
      {crackAlpha > 0.05 &&
        localCracksAndDebris.cracks.map((c, idx) => (
          <mesh
            key={`pave-crack-${idx}`}
            position={[c.x, c.y + 0.14, c.z]}
            rotation={[0, c.yaw, 0]}
            receiveShadow
          >
            <boxGeometry args={[lerp(0.08, 0.26, crackAlpha), 0.06, c.len]} />
            <meshStandardMaterial color="#181716" roughness={0.96} />
          </mesh>
        ))}

      {/* Localized downslope shoulder slumping / erosion wedge */}
      {shoulderAlpha > 0.05 && (
        <mesh
          position={[
            centerSample.x + Math.cos(centerSample.yaw) * 4.4,
            centerSample.y - lerp(0.15, 0.65, shoulderAlpha),
            centerSample.z - Math.sin(centerSample.yaw) * 4.4,
          ]}
          rotation={[0, centerSample.yaw, -0.35]}
          receiveShadow
          castShadow
        >
          <boxGeometry args={[2.8, 1.25, 22]} />
          <meshStandardMaterial color="#684128" roughness={0.95} />
        </mesh>
      )}

      {/* Muddy runoff & debris slurry across affected asphalt */}
      {mudAlpha > 0.05 && (
        <mesh
          position={[centerSample.x, centerSample.y + 0.19, centerSample.z]}
          rotation={[-Math.PI / 2, 0, -centerSample.yaw]}
          receiveShadow
        >
          <planeGeometry args={[lerp(4.2, 8.2, mudAlpha), lerp(14, 28, mudAlpha)]} />
          <meshStandardMaterial
            color="#5a3b22"
            transparent
            opacity={lerp(0.28, 0.92, mudAlpha)}
            roughness={0.55}
          />
        </mesh>
      )}

      {/* Accumulated landslide debris pile blocking the carriageway */}
      {debrisAlpha > 0.05 &&
        localCracksAndDebris.rubbleMounds.map((m, idx) => (
          <mesh
            key={`road-debris-${idx}`}
            position={[m.x, m.y + m.ry * 0.35 * debrisAlpha, m.z]}
            rotation={[0, m.yaw, 0]}
            scale={[m.rx * debrisAlpha, m.ry * debrisAlpha, m.rz * debrisAlpha]}
            castShadow
            receiveShadow
          >
            <dodecahedronGeometry args={[1, 0]} />
            <meshStandardMaterial
              color={idx % 3 === 0 ? '#5c554f' : '#633c22'}
              roughness={0.95}
            />
          </mesh>
        ))}
    </group>
  );
}
