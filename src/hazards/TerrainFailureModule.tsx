import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { createSeededRng } from '../environment/seededRng';
import type { LandslideState } from '../simulation/simulationTypes';
import { clamp, lerp, smoothstep } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { sampleFailureSpine } from './failureZoneUtils';

export interface TerrainFailureModuleProps {
  readonly landslide: LandslideState;
  readonly heightfield: TerrainHeightfield;
  readonly seed: number;
}

interface SlideLobeSpec {
  readonly id: string;
  readonly baseU: number;
  readonly lateralFrac: number;
  readonly lengthU: number;
  readonly widthScale: number;
  readonly travelU: number;
  readonly heightScale: number;
  readonly releaseDelay: number;
  readonly geometry: THREE.BufferGeometry;
}

function buildIrregularScarpGeometry(
  landslide: LandslideState,
  heightfield: TerrainHeightfield,
  seed: number,
): THREE.BufferGeometry {
  const zone = landslide.failureZone;
  const rng = createSeededRng(seed ^ 0x4b1d2e33);
  const cols = 18;
  const rows = 24;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const soilTop = new THREE.Color('#23150d');
  const lateriteRed = new THREE.Color('#6b2d17');
  const saproliteOchre = new THREE.Color('#a46c38');
  const bedrockGrey = new THREE.Color('#635b54');
  const tmpColor = new THREE.Color();

  // Seeded organic edge modulation so scarp outline is jagged/concave, never rectangular
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;

  for (let r = 0; r < rows; r++) {
    const ru = r / (rows - 1);
    const u = lerp(0.05, 0.68, ru);
    const arcEnvelope = Math.sin(Math.pow(ru, 0.72) * Math.PI);
    const jaggedHalfW =
      zone.halfWidthMeters *
      (0.32 + 0.74 * arcEnvelope) *
      (1 + 0.14 * Math.sin(ru * 11 + phaseA));

    for (let c = 0; c < cols; c++) {
      const cv = (c / (cols - 1)) * 2 - 1; // [-1, 1]
      const lateralOffset = cv * jaggedHalfW;
      const uJitter = 0.015 * Math.cos(cv * 4.5 + phaseB) * (1 - Math.abs(cv));
      const sampleSpine = sampleFailureSpine(zone, clamp(u + uJitter, 0.03, 0.72));

      const x = sampleSpine.x + sampleSpine.perpX * lateralOffset;
      const z = sampleSpine.z + sampleSpine.perpZ * lateralOffset;
      const groundY = sampleTerrainHeight(heightfield, x, z);

      // Because TerrainMesh remains static at groundY, keep the exposed stratified scarp
      // proud of groundY with raised laterite rim shoulders and stepped internal ledges so
      // the cavity is never buried/occluded behind the hillside surface.
      const edgeFade = smoothstep(1.0, 0.72, Math.abs(cv));
      const headWall = smoothstep(0.0, 0.22, ru) * smoothstep(1.0, 0.56, ru);
      const rimCollar = smoothstep(0.55, 0.92, Math.abs(cv)) * edgeFade * 0.65;
      const benchRelief = zone.depthMeters * 0.28 * edgeFade * headWall;
      const stepLedge = Math.sin(ru * 18 + cv * 3) * 0.28 * edgeFade;
      const y = groundY + 0.18 * edgeFade + benchRelief + rimCollar + Math.max(-0.08, stepLedge);

      const idx = r * cols + c;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      // Stratified colors: upper headscarp exposes dark soil & laterite; deep center exposes ochre & dark rock
      const layerNoise = 0.5 + 0.5 * Math.sin(ru * 16 + cv * 5 + phaseA);
      if (ru < 0.22) {
        tmpColor.copy(soilTop).lerp(lateriteRed, 0.65);
      } else if (Math.abs(cv) < 0.45 && ru < 0.58) {
        tmpColor.copy(lateriteRed).lerp(bedrockGrey, 0.35 * layerNoise);
      } else {
        tmpColor.copy(lateriteRed).lerp(saproliteOchre, 0.5 + 0.3 * layerNoise);
      }
      colors[idx * 3] = tmpColor.r;
      colors[idx * 3 + 1] = tmpColor.g;
      colors[idx * 3 + 2] = tmpColor.b;
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

function buildSlideLobeGeometry(
  widthMeters: number,
  lengthMeters: number,
  heightMeters: number,
  rng: () => number,
): THREE.BufferGeometry {
  const cols = 11;
  const rows = 13;
  const vertCount = cols * rows;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const mudDark = new THREE.Color('#2d1c11');
  const clayRed = new THREE.Color('#834321');
  const wetSilt = new THREE.Color('#4f5b2c'); // Torn hillside turf & wet earth riding displaced blocks
  const tmp = new THREE.Color();
  const seedPhase = rng() * Math.PI * 2;

  for (let r = 0; r < rows; r++) {
    const v = (r / (rows - 1)) * 2 - 1; // [-1, 1] along downslope Z
    for (let c = 0; c < cols; c++) {
      const u = (c / (cols - 1)) * 2 - 1; // [-1, 1] across X
      const radial = Math.hypot(u * 0.95, v * 0.92);
      const irregular = 0.84 + 0.22 * Math.sin(Math.atan2(v, u) * 3 + seedPhase);
      const dome = Math.max(0, 1 - Math.pow(radial / irregular, 2));
      const hummock =
        0.5 +
        0.5 * Math.sin(u * 6.5 + seedPhase) * Math.cos(v * 5.2 - seedPhase);

      const x = u * widthMeters * (0.88 + 0.14 * Math.sin(v * 3.1 + seedPhase));
      const z = v * lengthMeters;
      // Skirt drops -0.95m at boundary so displaced patches always anchor into sloped terrain
      const y = dome > 0.02 ? dome * heightMeters * (0.75 + 0.45 * hummock) : -0.95;

      const idx = r * cols + c;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      tmp.copy(mudDark).lerp(clayRed, clamp(dome * 0.8 + hummock * 0.25, 0, 1));
      if (dome > 0.48 && hummock > 0.45) tmp.lerp(wetSilt, 0.48);
      colors[idx * 3] = tmp.r;
      colors[idx * 3 + 1] = tmp.g;
      colors[idx * 3 + 2] = tmp.b;
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Module A – Terrain Failure:
 * Subscribes to shared LandslideState to render widening crown fissures,
 * irregular stratified failure scarp cavity with exposed roots/rock layers,
 * and segmented hummocky soil lobes moving downslope along terrain gradients.
 */
export function TerrainFailureModule({
  landslide,
  heightfield,
  seed,
}: TerrainFailureModuleProps) {
  const { failureZone: zone } = landslide;

  const scarpGeometry = useMemo(
    () => buildIrregularScarpGeometry(landslide, heightfield, seed),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [heightfield, seed, zone.crownX, zone.crownZ, zone.midX, zone.toeX],
  );

  const lobeSpecs = useMemo<readonly SlideLobeSpec[]>(() => {
    const rng = createSeededRng(seed ^ 0x7a2f18c9);
    const configs = [
      { id: 'upper-block-w', baseU: 0.12, lateralFrac: -0.34, lengthU: 12.0, widthScale: 0.58, travelU: 0.32, heightScale: 2.65, releaseDelay: 0.0 },
      { id: 'upper-block-e', baseU: 0.18, lateralFrac: 0.28, lengthU: 13.0, widthScale: 0.56, travelU: 0.34, heightScale: 2.55, releaseDelay: 0.05 },
      { id: 'mid-slump-core', baseU: 0.30, lateralFrac: -0.05, lengthU: 15.0, widthScale: 0.74, travelU: 0.42, heightScale: 3.15, releaseDelay: 0.10 },
      { id: 'mid-flank-e', baseU: 0.36, lateralFrac: 0.32, lengthU: 12.5, widthScale: 0.52, travelU: 0.38, heightScale: 2.45, releaseDelay: 0.14 },
      { id: 'gully-tongue-w', baseU: 0.44, lateralFrac: -0.22, lengthU: 13.5, widthScale: 0.56, travelU: 0.44, heightScale: 2.55, releaseDelay: 0.18 },
      { id: 'toe-lobe-spread', baseU: 0.54, lateralFrac: 0.14, lengthU: 14.5, widthScale: 0.68, travelU: 0.40, heightScale: 2.65, releaseDelay: 0.22 },
      { id: 'toe-surge-front', baseU: 0.58, lateralFrac: -0.08, lengthU: 13.0, widthScale: 0.64, travelU: 0.38, heightScale: 2.40, releaseDelay: 0.28 },
    ];

    return configs.map((cfg) => ({
      ...cfg,
      geometry: buildSlideLobeGeometry(
        zone.halfWidthMeters * cfg.widthScale,
        cfg.lengthU,
        cfg.heightScale,
        rng,
      ),
    }));
  }, [seed, zone.halfWidthMeters]);

  const tensionCrackStrips = useMemo(() => {
    const crownSpine = sampleFailureSpine(zone, 0.06);
    const upperSpine = sampleFailureSpine(zone, 0.18);
    const midSpine = sampleFailureSpine(zone, 0.34);
    const lowerSpine = sampleFailureSpine(zone, 0.52);
    const strips = [
      {
        x: crownSpine.x - crownSpine.perpX * zone.halfWidthMeters * 0.24,
        z: crownSpine.z - crownSpine.perpZ * zone.halfWidthMeters * 0.24,
        yaw: Math.atan2(crownSpine.perpX, crownSpine.perpZ) + 0.18,
        len: zone.halfWidthMeters * 1.05,
      },
      {
        x: crownSpine.x + crownSpine.perpX * zone.halfWidthMeters * 0.28,
        z: crownSpine.z + crownSpine.perpZ * zone.halfWidthMeters * 0.28,
        yaw: Math.atan2(crownSpine.perpX, crownSpine.perpZ) - 0.22,
        len: zone.halfWidthMeters * 0.95,
      },
      {
        x: upperSpine.x,
        z: upperSpine.z,
        yaw: Math.atan2(upperSpine.perpX, upperSpine.perpZ) + 0.08,
        len: zone.halfWidthMeters * 1.15,
      },
      {
        x: midSpine.x - midSpine.perpX * zone.halfWidthMeters * 0.14,
        z: midSpine.z - midSpine.perpZ * zone.halfWidthMeters * 0.14,
        yaw: Math.atan2(midSpine.perpX, midSpine.perpZ) - 0.15,
        len: zone.halfWidthMeters * 1.05,
      },
      {
        x: lowerSpine.x + lowerSpine.perpX * zone.halfWidthMeters * 0.12,
        z: lowerSpine.z + lowerSpine.perpZ * zone.halfWidthMeters * 0.12,
        yaw: Math.atan2(lowerSpine.perpX, lowerSpine.perpZ) + 0.12,
        len: zone.halfWidthMeters * 0.95,
      },
    ];
    return strips.map((s) => ({
      ...s,
      y: sampleTerrainHeight(heightfield, s.x, s.z),
    }));
  }, [heightfield, zone]);

  // Exposed broken rock ledges & dangling root ribbons along upper scarp wall
  const scarpDetails = useMemo(() => {
    const rng = createSeededRng(seed ^ 0x19d44f01);
    const items: { x: number; y: number; z: number; yaw: number; scale: number; isRoot: boolean }[] = [];
    for (let i = 0; i < 14; i++) {
      const u = lerp(0.08, 0.34, rng());
      const frac = lerp(-0.68, 0.68, rng());
      const s = sampleFailureSpine(zone, u);
      const x = s.x + s.perpX * zone.halfWidthMeters * frac;
      const z = s.z + s.perpZ * zone.halfWidthMeters * frac;
      const y = sampleTerrainHeight(heightfield, x, z);
      items.push({
        x,
        y,
        z,
        yaw: rng() * Math.PI * 2,
        scale: lerp(0.7, 1.5, rng()),
        isRoot: i % 2 === 0,
      });
    }
    return items;
  }, [heightfield, seed, zone]);

  useEffect(() => {
    return () => {
      scarpGeometry.dispose();
      lobeSpecs.forEach((l) => l.geometry.dispose());
    };
  }, [lobeSpecs, scarpGeometry]);

  const showFissures = landslide.preFailureIntensity > 0.08;
  const scarpAlpha = clamp(landslide.scarpSeparation, 0, 1);

  return (
    <group name="module-terrain-failure">
      {/* Widening crown & upper-slope tension fractures */}
      {showFissures &&
        tensionCrackStrips.map((strip, idx) => {
          const width = lerp(0.26, 1.75, clamp(landslide.preFailureIntensity * 0.45 + scarpAlpha * 0.75, 0, 1));
          return (
            <mesh
              key={`fissure-${idx}`}
              position={[strip.x, strip.y + 0.24, strip.z]}
              rotation={[-0.32, strip.yaw, 0]}
              receiveShadow
            >
              <boxGeometry args={[width, 0.38, strip.len]} />
              <meshStandardMaterial color="#1f150e" roughness={0.98} />
            </mesh>
          );
        })}

      {/* Irregular exposed layered scarp face & displaced topsoil rim */}
      {scarpAlpha > 0.02 && (
        <mesh
          geometry={scarpGeometry}
          position={[0, lerp(-0.15, 0.22, scarpAlpha), 0]}
          receiveShadow
          castShadow
        >
          <meshStandardMaterial vertexColors roughness={0.94} />
        </mesh>
      )}

      {/* Exposed weathered basalt slabs & snapped root wisps at the scarp rim */}
      {scarpAlpha > 0.15 &&
        scarpDetails.map((d, idx) => (
          <mesh
            key={`scarp-detail-${idx}`}
            position={[d.x, d.y + 0.2, d.z]}
            rotation={[d.isRoot ? 0.55 : 0.25, d.yaw, d.isRoot ? 0.4 : -0.15]}
            scale={[d.scale * (d.isRoot ? 0.25 : 1.1), d.scale * (d.isRoot ? 1.4 : 0.55), d.scale * 0.8]}
            castShadow
            receiveShadow
          >
            <dodecahedronGeometry args={[0.75, 0]} />
            <meshStandardMaterial
              color={d.isRoot ? '#59412d' : '#554d47'}
              roughness={0.95}
            />
          </mesh>
        ))}

      {/* Segmented, irregular downslope-moving soil/mud/root lobes */}
      {(landslide.massDisplacement > 0.01 || landslide.scarpSeparation > 0.25) &&
        lobeSpecs.map((lobe) => {
          const localProg = smoothstep(
            lobe.releaseDelay,
            1.0,
            landslide.massDisplacement,
          );
          const u = clamp(lobe.baseU + localProg * lobe.travelU, 0, 0.98);
          const spine = sampleFailureSpine(zone, u);
          const lateral =
            zone.halfWidthMeters * lobe.lateralFrac * (1 - localProg * 0.28);
          const wx = spine.x + spine.perpX * lateral;
          const wz = spine.z + spine.perpZ * lateral;
          const wy = sampleTerrainHeight(heightfield, wx, wz);
          const aheadSpine = sampleFailureSpine(zone, Math.min(1, u + 0.04));
          const aheadX = aheadSpine.x + aheadSpine.perpX * lateral;
          const aheadZ = aheadSpine.z + aheadSpine.perpZ * lateral;
          const aheadY = sampleTerrainHeight(heightfield, aheadX, aheadZ);

          const heading = Math.atan2(spine.dirX, spine.dirZ);
          const slopePitch = Math.atan2(wy - aheadY, Math.max(0.5, Math.hypot(aheadX - wx, aheadZ - wz)));
          const emergeScale = clamp(landslide.scarpSeparation * 1.4, 0.15, 1);

          return (
            <mesh
              key={lobe.id}
              geometry={lobe.geometry}
              position={[wx, wy + 0.08, wz]}
              rotation={[slopePitch, heading, 0]}
              scale={[1, emergeScale, 1]}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial vertexColors roughness={0.92} />
            </mesh>
          );
        })}
    </group>
  );
}
