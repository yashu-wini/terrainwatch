import { useMemo } from 'react';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import type { RoadDamageState } from '../simulation/simulationTypes';
import { clamp, lerp } from '../terrain/mathHelpers';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { buildRoadDamageRenderData } from './roadObstacles';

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
  const { centerSample, cracks, rubbleMounds, mudPuddles } = useMemo(
    () => buildRoadDamageRenderData(roadDamage, heightfield, seed, layout),
    [heightfield, layout, roadDamage, seed],
  );

  const crackAlpha = clamp(roadDamage.crackIntensity, 0, 1);
  const shoulderAlpha = clamp(roadDamage.shoulderErosion, 0, 1);
  const mudAlpha = clamp(roadDamage.mudCoverage, 0, 1);
  const debrisAlpha = clamp(roadDamage.debrisObstruction, 0, 1);

  return (
    <group name="module-road-damage">
      {/* Localized asphalt cracking along affected W3–W5 carriageway */}
      {crackAlpha > 0.05 &&
        cracks.map((c, idx) => (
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

      {/* Forming glistening mud puddles & slurry film across affected asphalt */}
      {mudAlpha > 0.04 && (
        <group name="road-mud-puddles">
          <mesh
            position={[centerSample.x, centerSample.y + 0.185, centerSample.z]}
            rotation={[-Math.PI / 2, 0, -centerSample.yaw]}
            receiveShadow
          >
            <planeGeometry args={[lerp(3.6, 7.6, mudAlpha), lerp(10, 26, mudAlpha)]} />
            <meshStandardMaterial
              color="#5a3b22"
              transparent
              opacity={lerp(0.18, 0.72, mudAlpha)}
              roughness={0.48}
            />
          </mesh>
          {mudPuddles.map((puddle, idx) => {
            const grow = 0.28 + 0.72 * mudAlpha;
            return (
              <group
                key={`mud-puddle-${idx}`}
                position={[puddle.x, puddle.y + 0.2, puddle.z]}
                rotation={[-Math.PI / 2, 0, puddle.yaw]}
                scale={[puddle.stretchX * grow, puddle.stretchZ * grow, 1]}
              >
                {/* Thick dark muddy rim */}
                <mesh receiveShadow>
                  <circleGeometry args={[puddle.radius, 18]} />
                  <meshStandardMaterial
                    color="#4a2e19"
                    transparent
                    opacity={lerp(0.32, 0.92, mudAlpha)}
                    roughness={0.62}
                  />
                </mesh>
                {/* Glossy wet puddle core */}
                <mesh position={[0, 0, 0.008]} receiveShadow>
                  <circleGeometry args={[puddle.radius * 0.76, 16]} />
                  <meshStandardMaterial
                    color="#6a492b"
                    transparent
                    opacity={lerp(0.38, 0.95, mudAlpha)}
                    roughness={0.14}
                    metalness={0.12}
                  />
                </mesh>
              </group>
            );
          })}
        </group>
      )}

      {/* Gradually accumulating big rocks and soil/rubble mounds across the carriageway */}
      {debrisAlpha > 0.04 &&
        rubbleMounds.map((m, idx) => {
          const rockScale = lerp(0.18, 1.0, debrisAlpha);
          return (
            <mesh
              key={`road-debris-${idx}`}
              position={[m.x, m.y + m.ry * 0.36 * rockScale, m.z]}
              rotation={[m.isBigRock ? 0.25 : 0, m.yaw, m.isBigRock ? 0.18 : 0]}
              scale={[m.rx * rockScale, m.ry * rockScale, m.rz * rockScale]}
              castShadow
              receiveShadow
            >
              <dodecahedronGeometry args={[1, 0]} />
              <meshStandardMaterial
                color={m.isBigRock ? (idx % 2 === 0 ? '#55524f' : '#4a4641') : '#633c22'}
                roughness={m.isBigRock ? 0.9 : 0.96}
              />
            </mesh>
          );
        })}
    </group>
  );
}
