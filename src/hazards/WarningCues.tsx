import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DEFAULT_WORLD_LAYOUT, type WorldCoordinate } from '../config/worldLayout';
import { clamp, lerp, projectOntoPolyline, sampleCentripetalCatmullRom } from '../terrain/mathHelpers';
import { sampleTerrainHeight, sampleTerrainNormal } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import type { SimulationEvent, SimulationState } from '../simulation';
import { TILTING_TREE_ANCHORS } from '../simulation/cueCatalog';
import {
  buildConformingPuddleGeometry,
  buildConformingStreamRibbonGeometry,
  createMuddyFlowTexture,
} from './mudStreamUtils';

export interface WarningCuesProps {
  readonly simulation: SimulationState;
  readonly heightfield: TerrainHeightfield;
  readonly paused?: boolean;
}

function getSlopeQuaternion(heightfield: TerrainHeightfield, x: number, z: number): THREE.Quaternion {
  const n = sampleTerrainNormal(heightfield, x, z);
  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3(n.x, n.y, n.z).normalize();
  return new THREE.Quaternion().setFromUnitVectors(up, normal);
}

function findEvent(
  events: readonly SimulationEvent[],
  type: SimulationEvent['type'],
): SimulationEvent | undefined {
  return events.find((e) => e.type === type);
}

function BranchingGroundCrack({
  x,
  z,
  heightfield,
  progress,
  lengthScale = 1,
}: {
  readonly x: number;
  readonly z: number;
  readonly heightfield: TerrainHeightfield;
  readonly progress: number;
  readonly lengthScale?: number;
}) {
  const q = useMemo(() => getSlopeQuaternion(heightfield, x, z), [heightfield, x, z]);
  const y = sampleTerrainHeight(heightfield, x, z) + 0.14;
  const p = clamp(progress, 0.15, 1);

  const segments = [
    { px: -2.2, pz: -0.2, rotY: 0.24, len: 5.4, w: 0.42 },
    { px: 1.6, pz: 0.45, rotY: -0.18, len: 4.8, w: 0.38 },
    { px: -0.3, pz: 1.1, rotY: 0.62, len: 3.6, w: 0.3 },
    { px: 2.8, pz: -0.6, rotY: -0.58, len: 3.1, w: 0.26 },
  ];

  return (
    <group position={[x, y, z]} quaternion={q} scale={[lengthScale, 1, lengthScale]}>
      {segments.map((seg, i) => {
        const w = (seg.w + p * 0.46) * (0.55 + 0.45 * p);
        const len = seg.len * (0.45 + 0.55 * p);
        return (
          <group key={i} position={[seg.px * p, 0, seg.pz * p]} rotation={[0, seg.rotY, 0]}>
            {/* Exposed raised reddish-brown disturbed soil edge */}
            <mesh position={[0, -0.02, 0]} receiveShadow>
              <boxGeometry args={[len + 0.5, 0.18, w + 0.55]} />
              <meshStandardMaterial color="#7d4728" roughness={0.95} />
            </mesh>
            {/* Deep recessed dark fracture fissure */}
            <mesh position={[0, 0.05, 0]}>
              <boxGeometry args={[len, 0.24, w]} />
              <meshStandardMaterial color="#150d08" roughness={0.98} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function ConformingMudStream({
  start,
  end,
  halfWidthStart,
  halfWidthEnd,
  heightfield,
  roadSpline,
  flowTexture,
  progress,
  meanderMeters = 0.45,
}: {
  readonly start: { readonly x: number; readonly z: number };
  readonly end: { readonly x: number; readonly z: number };
  readonly halfWidthStart: number;
  readonly halfWidthEnd: number;
  readonly heightfield: TerrainHeightfield;
  readonly roadSpline: readonly WorldCoordinate[];
  readonly flowTexture: THREE.Texture;
  readonly progress: number;
  readonly meanderMeters?: number;
}) {
  const scaleFactor = 0.6 + 0.4 * clamp(progress, 0, 1);
  const geometry = useMemo(
    () =>
      buildConformingStreamRibbonGeometry({
        start,
        end,
        halfWidthStart: halfWidthStart * scaleFactor,
        halfWidthEnd: halfWidthEnd * scaleFactor,
        heightfield,
        roadSpline,
        segments: 22,
        meanderMeters,
      }),
    [end, halfWidthEnd, halfWidthStart, heightfield, meanderMeters, roadSpline, scaleFactor, start],
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial
        map={flowTexture}
        vertexColors
        roughness={0.28}
        metalness={0.05}
        transparent
        opacity={clamp(0.56 + progress * 0.36, 0, 0.92)}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
      />
    </mesh>
  );
}

function ConformingMudPatch({
  x,
  z,
  radius,
  heightfield,
  roadSpline,
  progress,
}: {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly heightfield: TerrainHeightfield;
  readonly roadSpline: readonly WorldCoordinate[];
  readonly progress: number;
}) {
  const r = radius * (0.55 + 0.45 * clamp(progress, 0, 1));
  const geometry = useMemo(
    () => buildConformingPuddleGeometry(x, z, r, heightfield, roadSpline, 0.028),
    [heightfield, r, roadSpline, x, z],
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial
        color="#664328"
        roughness={0.58}
        metalness={0.04}
        transparent
        opacity={clamp(0.62 + progress * 0.3, 0, 0.9)}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
      />
    </mesh>
  );
}

function getCrossRoadStreamEndpoints(
  cx: number,
  cz: number,
  roadSpline: readonly WorldCoordinate[],
): { start: { x: number; z: number }; end: { x: number; z: number } } {
  const proj = projectOntoPolyline(cx, cz, roadSpline);
  const ahead = projectOntoPolyline(cx + 2.5, cz, roadSpline);
  const dx = ahead.closestX - proj.closestX;
  const dz = ahead.closestZ - proj.closestZ;
  const len = Math.max(1e-4, Math.hypot(dx, dz));
  const tx = dx / len;
  const tz = dz / len;
  // Upslope (-Z) to downslope (+Z) perpendicular across the carriageway
  let nx = -tz;
  let nz = tx;
  if (nz < 0) {
    nx = -nx;
    nz = -nz;
  }
  return {
    start: { x: proj.closestX - nx * 4.8 - tx * 1.1, z: proj.closestZ - nz * 4.8 - tz * 1.1 },
    end: { x: proj.closestX + nx * 4.4 + tx * 1.4, z: proj.closestZ + nz * 4.4 + tz * 1.4 },
  };
}

/**
 * Renders all scientifically grounded, independently controlled landslide warning cues
 * driven by Event Director state (including spatially adapted near-observer locations).
 */
export function WarningCues({ simulation, heightfield, paused = false }: WarningCuesProps) {
  const { events } = simulation;
  const roadSpline = useMemo(
    () => sampleCentripetalCatmullRom(DEFAULT_WORLD_LAYOUT.road.waypoints, 48),
    [],
  );
  const muddyFlowTex = useMemo(() => createMuddyFlowTexture(), []);
  useEffect(() => {
    return () => {
      muddyFlowTex.dispose();
    };
  }, [muddyFlowTex]);

  const seepageEvt = findEvent(events, 'slope-seepage');
  const rillEvt = findEvent(events, 'surface-runoff-rill');
  const crackEvt = findEvent(events, 'tension-crack');
  const bulgeEvt = findEvent(events, 'ground-bulge');
  const slumpEvt = findEvent(events, 'minor-scarp-slump');
  const rockfallEvt = findEvent(events, 'small-rockfall');
  const acousticEvt = findEvent(events, 'acoustic-cracking');
  const paveCrackEvt = findEvent(events, 'pavement-crack');
  const mudEvt = findEvent(events, 'mud-accumulation');
  const roadWaterEvt = findEvent(events, 'road-water-crossing');
  const roadDebrisEvt = findEvent(events, 'roadside-debris');

  const westTiltEvt = events.find((e) => e.cueId === 'cue-tilting-tree-west');
  const eastTiltEvt = events.find((e) => e.cueId === 'cue-tilting-tree-east');

  useFrame((_, delta) => {
    if (paused) return;
    muddyFlowTex.offset.y -= Math.min(delta, 0.05) * (0.75 + simulation.rainfall.runoffIntensity * 1.15);
  });

  const orientations = useMemo(() => {
    return {
      seepageA: getSlopeQuaternion(heightfield, 16, -64),
      seepageB: getSlopeQuaternion(heightfield, 4, -52),
      bulge: getSlopeQuaternion(heightfield, 22, -62),
      slump: getSlopeQuaternion(heightfield, 38, -118),
    };
  }, [heightfield]);

  const isVisible = (e?: SimulationEvent) =>
    e !== undefined && (e.status === 'active' || e.status === 'completed');

  const westTiltAngle =
    westTiltEvt && (westTiltEvt.status === 'active' || westTiltEvt.status === 'completed')
      ? westTiltEvt.progress * 0.52 * westTiltEvt.intensity
      : 0;
  const eastTiltAngle =
    eastTiltEvt && (eastTiltEvt.status === 'active' || eastTiltEvt.status === 'completed')
      ? eastTiltEvt.progress * 0.48 * eastTiltEvt.intensity
      : 0;

  return (
    <group name="warning-cues">
      {/* A1. Slope Seepage & Wet Patches (scenario + spatially adapted local seepage) */}
      {isVisible(seepageEvt) && (
        <group name="cue-slope-seepage">
          {[
            { x: 16, z: -64, q: orientations.seepageA, r: 5.8 },
            { x: 4, z: -52, q: orientations.seepageB, r: 5.0 },
            ...(seepageEvt!.spatiallyAdapted
              ? [{ x: seepageEvt!.location.x, z: seepageEvt!.location.z, q: getSlopeQuaternion(heightfield, seepageEvt!.location.x, seepageEvt!.location.z), r: 3.4 }]
              : []),
          ].map((patch, idx) => {
            const y = sampleTerrainHeight(heightfield, patch.x, patch.z) + 0.11;
            const p = seepageEvt!.progress;
            return (
              <mesh
                key={idx}
                position={[patch.x, y, patch.z]}
                quaternion={patch.q}
                scale={[0.55 + 0.45 * p, 1, 0.55 + 0.45 * p]}
              >
                <cylinderGeometry args={[patch.r, patch.r * 1.18, 0.1, 16]} />
                <meshStandardMaterial
                  color="#2c1a11"
                  roughness={0.18}
                  metalness={0.12}
                  transparent
                  opacity={clamp(0.5 + p * 0.4, 0, 0.88)}
                />
              </mesh>
            );
          })}
        </group>
      )}

      {/* A2. Surface Runoff Erosion Rill with Continuous Terrain-Conforming Muddy Stream */}
      {isVisible(rillEvt) && (
        <group name="cue-surface-runoff-rill">
          <ConformingMudStream
            start={{ x: 24, z: -104 }}
            end={{ x: 14, z: -68 }}
            halfWidthStart={0.55}
            halfWidthEnd={1.05}
            heightfield={heightfield}
            roadSpline={roadSpline}
            flowTexture={muddyFlowTex}
            progress={rillEvt!.progress}
            meanderMeters={0.95}
          />
          {rillEvt!.spatiallyAdapted &&
            rillEvt!.secondaryLocation &&
            Math.hypot(
              rillEvt!.secondaryLocation.x - rillEvt!.location.x,
              rillEvt!.secondaryLocation.z - rillEvt!.location.z,
            ) > 0.75 && (
              <ConformingMudStream
                start={{ x: rillEvt!.location.x, z: rillEvt!.location.z }}
                end={{ x: rillEvt!.secondaryLocation.x, z: rillEvt!.secondaryLocation.z }}
                halfWidthStart={0.36}
                halfWidthEnd={0.68}
                heightfield={heightfield}
                roadSpline={roadSpline}
                flowTexture={muddyFlowTex}
                progress={rillEvt!.progress}
                meanderMeters={0.32}
              />
            )}
        </group>
      )}

      {/* B1. Branching Ground & Crown Tension Cracks (scarp + spatially adapted nearby slope) */}
      {isVisible(crackEvt) && (
        <group name="cue-tension-cracks">
          <BranchingGroundCrack
            x={18}
            z={-156}
            heightfield={heightfield}
            progress={crackEvt!.progress}
            lengthScale={1.45}
          />
          <BranchingGroundCrack
            x={34}
            z={-148}
            heightfield={heightfield}
            progress={crackEvt!.progress}
            lengthScale={1.2}
          />
          {crackEvt!.spatiallyAdapted && (
            <BranchingGroundCrack
              x={crackEvt!.location.x}
              z={crackEvt!.location.z}
              heightfield={heightfield}
              progress={crackEvt!.progress}
              lengthScale={0.85}
            />
          )}
        </group>
      )}

      {/* B2. Localized Toe Ground Bulge */}
      {isVisible(bulgeEvt) && (
        <group name="cue-ground-bulge">
          <mesh
            position={[22, sampleTerrainHeight(heightfield, 22, -62) - 0.1, -62]}
            quaternion={orientations.bulge}
            scale={[1, 0.28 + bulgeEvt!.progress * 0.85, 1]}
            castShadow
            receiveShadow
          >
            <sphereGeometry args={[4.6, 14, 10]} />
            <meshStandardMaterial color="#7c3f26" roughness={0.92} />
          </mesh>
          {bulgeEvt!.spatiallyAdapted && (
            <mesh
              position={[
                bulgeEvt!.location.x,
                sampleTerrainHeight(heightfield, bulgeEvt!.location.x, bulgeEvt!.location.z) - 0.08,
                bulgeEvt!.location.z,
              ]}
              scale={[1, 0.3 + bulgeEvt!.progress * 0.8, 1]}
              castShadow
              receiveShadow
            >
              <sphereGeometry args={[2.5, 12, 8]} />
              <meshStandardMaterial color="#7c3f26" roughness={0.92} />
            </mesh>
          )}
        </group>
      )}

      {/* B3. Minor Scarp Soil Slump (scenario + spatially adapted) */}
      {isVisible(slumpEvt) && (
        <group name="cue-minor-scarp-slump">
          {[
            { x: 38, z: -118, q: orientations.slump, scale: 1 },
            ...(slumpEvt!.spatiallyAdapted
              ? [
                  {
                    x: slumpEvt!.location.x,
                    z: slumpEvt!.location.z,
                    q: getSlopeQuaternion(
                      heightfield,
                      slumpEvt!.location.x,
                      slumpEvt!.location.z,
                    ),
                    scale: 0.56,
                  },
                ]
              : []),
          ].map((slump, idx) => {
            const p = slumpEvt!.progress;
            const y = sampleTerrainHeight(heightfield, slump.x, slump.z) + 0.14;
            return (
              <group
                key={idx}
                position={[slump.x, y, slump.z]}
                quaternion={slump.q}
                scale={[
                  slump.scale * (0.55 + 0.45 * p),
                  slump.scale * (0.35 + 0.7 * p),
                  slump.scale * (0.55 + 0.45 * p),
                ]}
              >
                <mesh castShadow receiveShadow>
                  <boxGeometry args={[8.6, 1.3, 5.4]} />
                  <meshStandardMaterial color="#723a23" roughness={0.94} />
                </mesh>
                <mesh position={[0, 0.35, -2.1]} castShadow>
                  <boxGeometry args={[7.8, 0.65, 0.8]} />
                  <meshStandardMaterial color="#2b170e" roughness={0.97} />
                </mesh>
              </group>
            );
          })}
        </group>
      )}

      {/* C1. Progressive Tilting Trees with Disturbed Soil Mound & Exposed Roots */}
      {[
        { anchor: TILTING_TREE_ANCHORS[0], tilt: westTiltAngle, yaw: 0.3, evt: westTiltEvt },
        { anchor: TILTING_TREE_ANCHORS[1], tilt: eastTiltAngle, yaw: -0.4, evt: eastTiltEvt },
      ].map(({ anchor, tilt, yaw, evt }) => {
        const y = sampleTerrainHeight(heightfield, anchor.x, anchor.z) - 0.25;
        const p = evt?.progress ?? 0;
        const showAdapted = Boolean(evt?.spatiallyAdapted && isVisible(evt));
        const adaptedY = evt ? sampleTerrainHeight(heightfield, evt.location.x, evt.location.z) - 0.15 : 0;

        return (
          <group key={anchor.id}>
            <group name={anchor.id} position={[anchor.x, y, anchor.z]}>
              {/* Root heave & cracked soil collar */}
              {tilt > 0.05 && (
                <mesh position={[0, 0.25, 0]} scale={[1 + p * 0.45, 0.5 + p * 0.5, 1 + p * 0.45]} receiveShadow>
                  <dodecahedronGeometry args={[1.4, 0]} />
                  <meshStandardMaterial color="#583721" roughness={0.95} />
                </mesh>
              )}
              <group rotation={[tilt, yaw, tilt * 0.2]}>
                <mesh position={[0, 3.0, 0]} castShadow receiveShadow>
                  <cylinderGeometry args={[0.22, 0.38, 6.2, 6]} />
                  <meshStandardMaterial color="#5d4936" roughness={0.94} />
                </mesh>
                <mesh position={[0, 7.6, 0]} castShadow receiveShadow>
                  <coneGeometry args={[2.8, 6.9, 7]} />
                  <meshStandardMaterial color="#385b33" roughness={0.88} />
                </mesh>
                {tilt > 0.12 && (
                  <mesh position={[0, 0.2, 0.35]} rotation={[0.5, 0.2, 0]}>
                    <dodecahedronGeometry args={[0.75, 0]} />
                    <meshStandardMaterial color="#4a3320" roughness={0.96} />
                  </mesh>
                )}
              </group>
            </group>

            {/* Nearby spatially adapted tilting slope tree in Slope Watch */}
            {showAdapted && evt && (
              <group position={[evt.location.x, adaptedY, evt.location.z]}>
                <mesh position={[0, 0.2, 0]} receiveShadow>
                  <dodecahedronGeometry args={[1.05, 0]} />
                  <meshStandardMaterial color="#5c3921" roughness={0.95} />
                </mesh>
                <group rotation={[tilt * 1.15, yaw, 0.12]}>
                  <mesh position={[0, 2.3, 0]} castShadow receiveShadow>
                    <cylinderGeometry args={[0.16, 0.28, 4.8, 6]} />
                    <meshStandardMaterial color="#5d4936" roughness={0.94} />
                  </mesh>
                  <mesh position={[0, 5.7, 0]} castShadow receiveShadow>
                    <coneGeometry args={[2.1, 5.2, 7]} />
                    <meshStandardMaterial color="#3b6135" roughness={0.88} />
                  </mesh>
                </group>
              </group>
            )}
          </group>
        );
      })}

      {/* C2. Small Roadcut Rockfall Fragments (scenario + spatially adapted) */}
      {isVisible(rockfallEvt) && (
        <group name="cue-small-rockfall">
          {[
            { sx: -14, sz: -43.5, ex: -14, ez: -38.8, r: 0.62 },
            { sx: -12.8, sz: -43.0, ex: -12.6, ez: -38.4, r: 0.48 },
            { sx: 24, sz: -42.5, ex: 24, ez: -38.6, r: 0.66 },
            ...(rockfallEvt!.spatiallyAdapted && rockfallEvt!.secondaryLocation
              ? [
                  {
                    sx: rockfallEvt!.location.x,
                    sz: rockfallEvt!.location.z,
                    ex: rockfallEvt!.secondaryLocation.x,
                    ez: rockfallEvt!.secondaryLocation.z,
                    r: 0.58,
                  },
                  {
                    sx: rockfallEvt!.location.x - 0.55,
                    sz: rockfallEvt!.location.z + 0.35,
                    ex: rockfallEvt!.secondaryLocation.x - 0.35,
                    ez: rockfallEvt!.secondaryLocation.z + 0.2,
                    r: 0.4,
                  },
                  {
                    sx: rockfallEvt!.location.x + 0.65,
                    sz: rockfallEvt!.location.z - 0.25,
                    ex: rockfallEvt!.secondaryLocation.x + 0.5,
                    ez: rockfallEvt!.secondaryLocation.z - 0.15,
                    r: 0.46,
                  },
                ]
              : []),
          ].map((stone, idx) => {
            const slideT = clamp(rockfallEvt!.progress * 1.4, 0, 1);
            const x = lerp(stone.sx, stone.ex, slideT);
            const z = lerp(stone.sz, stone.ez, slideT);
            const y = sampleTerrainHeight(heightfield, x, z) + stone.r * 0.55;
            return (
              <mesh key={idx} position={[x, y, z]} rotation={[slideT * 2.4, idx, 0]} castShadow receiveShadow>
                <dodecahedronGeometry args={[stone.r, 0]} />
                <meshStandardMaterial color="#6d6257" roughness={0.92} />
              </mesh>
            );
          })}
        </group>
      )}

      {/* C3. Subtle Earth Cracking & Stone Tumble */}
      {isVisible(acousticEvt) && (
        <group name="cue-acoustic-cracking">
          <BranchingGroundCrack
            x={acousticEvt!.location.x}
            z={acousticEvt!.location.z}
            heightfield={heightfield}
            progress={acousticEvt!.progress * 0.7}
            lengthScale={0.62}
          />
          {[
            { dx: -0.7, dz: 0.55, r: 0.34 },
            { dx: 0.8, dz: 0.35, r: 0.28 },
          ].map((clast, idx) => {
            const x = acousticEvt!.location.x + clast.dx * acousticEvt!.progress;
            const z = acousticEvt!.location.z + clast.dz * acousticEvt!.progress;
            const y = sampleTerrainHeight(heightfield, x, z) + clast.r * 0.5;
            return (
              <mesh
                key={idx}
                position={[x, y, z]}
                rotation={[acousticEvt!.progress * 1.8, idx, 0]}
                castShadow
                receiveShadow
              >
                <dodecahedronGeometry args={[clast.r, 0]} />
                <meshStandardMaterial color="#685d52" roughness={0.94} />
              </mesh>
            );
          })}
        </group>
      )}

      {/* D1. Localized Pavement Cracks on W3-W5 Road Deck (+ adapted) */}
      {isVisible(paveCrackEvt) && (
        <group name="cue-pavement-cracks">
          {[
            { x: 4, z: -36.5, rotY: 0.12 },
            { x: 19, z: -36.2, rotY: -0.18 },
            ...(paveCrackEvt!.spatiallyAdapted
              ? [{ x: paveCrackEvt!.location.x, z: paveCrackEvt!.location.z, rotY: 0.15 }]
              : []),
          ].map((cr, idx) => {
            const y = sampleTerrainHeight(heightfield, cr.x, cr.z) + 0.22;
            const p = paveCrackEvt!.progress;
            return (
              <group key={idx} position={[cr.x, y, cr.z]} rotation={[0, cr.rotY, 0]}>
                <mesh scale={[0.5 + 0.5 * p, 1, 0.55 + 0.45 * p]}>
                  <boxGeometry args={[5.8, 0.06, 0.28 + p * 0.28]} />
                  <meshStandardMaterial color="#191817" roughness={0.98} />
                </mesh>
                <mesh position={[1.1, 0, 0.65]} rotation={[0, 0.38, 0]} scale={[0.45 + 0.55 * p, 1, 1]}>
                  <boxGeometry args={[3.1, 0.06, 0.2 + p * 0.2]} />
                  <meshStandardMaterial color="#201e1c" roughness={0.98} />
                </mesh>
              </group>
            );
          })}
        </group>
      )}

      {/* D2. Mud & Silt Accumulation (road-surface conforming) */}
      {isVisible(mudEvt) && (
        <group name="cue-mud-accumulation">
          <ConformingMudPatch
            x={-12}
            z={-37.2}
            radius={3.8}
            heightfield={heightfield}
            roadSpline={roadSpline}
            progress={mudEvt!.progress}
          />
          {mudEvt!.spatiallyAdapted && (
            <ConformingMudPatch
              x={mudEvt!.location.x}
              z={mudEvt!.location.z}
              radius={3.1}
              heightfield={heightfield}
              roadSpline={roadSpline}
              progress={mudEvt!.progress}
            />
          )}
        </group>
      )}

      {/* D3. Continuous Muddy Stream Runoff Crossing Road Near W4 Culvert (+ adapted) */}
      {isVisible(roadWaterEvt) && (
        <group name="cue-road-water-crossing">
          {[
            { ...getCrossRoadStreamEndpoints(12, -36.8, roadSpline), hw: 1.85 },
            ...(roadWaterEvt!.spatiallyAdapted
              ? [
                  {
                    ...getCrossRoadStreamEndpoints(
                      roadWaterEvt!.location.x,
                      roadWaterEvt!.location.z,
                      roadSpline,
                    ),
                    hw: 1.35,
                  },
                ]
              : []),
          ].map((stream, idx) => (
            <ConformingMudStream
              key={idx}
              start={stream.start}
              end={stream.end}
              halfWidthStart={stream.hw * 0.85}
              halfWidthEnd={stream.hw * 1.25}
              heightfield={heightfield}
              roadSpline={roadSpline}
              flowTexture={muddyFlowTex}
              progress={roadWaterEvt!.progress}
              meanderMeters={0.35}
            />
          ))}
        </group>
      )}

      {/* D4. Small Rock & Soil Debris on North Shoulder Near W4-W5 (+ adapted) */}
      {isVisible(roadDebrisEvt) && (
        <group name="cue-roadside-debris">
          {[
            { x: 34, z: -38.8, scaleFactor: 1 },
            ...(roadDebrisEvt!.spatiallyAdapted
              ? [{ x: roadDebrisEvt!.location.x, z: roadDebrisEvt!.location.z, scaleFactor: 0.78 }]
              : []),
          ].map((pile, idx) => {
            const s = (0.5 + 0.5 * roadDebrisEvt!.progress) * pile.scaleFactor;
            return (
              <group
                key={idx}
                position={[
                  pile.x,
                  sampleTerrainHeight(heightfield, pile.x, pile.z) + 0.2,
                  pile.z,
                ]}
                scale={[s, s, s]}
              >
                <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
                  <coneGeometry args={[2.1, 0.85, 9]} />
                  <meshStandardMaterial color="#704832" roughness={0.92} />
                </mesh>
                <mesh position={[-0.85, 0.34, 0.45]} castShadow>
                  <dodecahedronGeometry args={[0.56, 0]} />
                  <meshStandardMaterial color="#675e54" roughness={0.94} />
                </mesh>
                <mesh position={[0.75, 0.28, 0.3]} castShadow>
                  <dodecahedronGeometry args={[0.44, 0]} />
                  <meshStandardMaterial color="#5d544c" roughness={0.94} />
                </mesh>
              </group>
            );
          })}
        </group>
      )}
    </group>
  );
}
