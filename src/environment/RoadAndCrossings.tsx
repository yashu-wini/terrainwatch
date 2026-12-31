import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import {
  DEFAULT_WORLD_LAYOUT,
  type CulvertLocation,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import type { BridgeFailureState } from '../simulation/simulationTypes';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import {
  buildRoadExtensionGeometries,
  buildRoadGeometries,
  type RoadStation,
} from './roadGeometry';
import { KACHHA_TURNOFF_SIGNS } from './settlementLayout';

export interface RoadAndCrossingsProps {
  readonly heightfield: TerrainHeightfield;
  readonly layout?: WorldLayoutConfig;
  readonly bridgeFailure?: BridgeFailureState;
  readonly hazardActive?: boolean;
}

function createTurnoffSignTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d98a1f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#1b1a17';
    ctx.lineWidth = 12;
    ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
    ctx.fillStyle = '#171512';
    ctx.font = 'bold 42px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, canvas.width / 2, 78);
    ctx.font = '700 28px system-ui, sans-serif';
    ctx.fillText(subtitle, canvas.width / 2, 134);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function findClosestStation(
  stations: readonly RoadStation[],
  x: number,
  z: number,
): RoadStation {
  let best = stations[0];
  let bestDistSq = Infinity;
  for (const s of stations) {
    const d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
    if (d < bestDistSq) {
      bestDistSq = d;
      best = s;
    }
  }
  return best;
}

function CulvertStructure({
  culvert,
  station,
}: {
  readonly culvert: CulvertLocation;
  readonly station: RoadStation;
}) {
  const yaw = Math.atan2(station.tx, station.tz);
  // Inlet sits on the upslope/north side (-rx, -rz); outlet sits on the downslope/south side (+rx, +rz)
  const headwallOffset = 4.2;
  const inletX = culvert.x - station.rx * headwallOffset;
  const inletZ = culvert.z - station.rz * headwallOffset;
  const outletX = culvert.x + station.rx * headwallOffset;
  const outletZ = culvert.z + station.rz * headwallOffset;
  const headwallCenterY = (culvert.roadDeckY + culvert.streambedY) * 0.5;
  const headwallHeight = culvert.roadDeckY - culvert.streambedY + 1.1;
  const mouthY = culvert.streambedY + 0.8;

  return (
    <group name={`culvert-${culvert.id}`}>
      {/* Upstream headwall + wingwalls + dark culvert mouth */}
      <group position={[inletX, 0, inletZ]} rotation={[0, yaw, 0]}>
        <mesh position={[0, headwallCenterY, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.9, headwallHeight, 5.4]} />
          <meshStandardMaterial color="#6e6a63" roughness={0.92} />
        </mesh>
        <mesh position={[-0.4, mouthY, 0]}>
          <boxGeometry args={[0.35, 1.45, 2.2]} />
          <meshStandardMaterial color="#181c1e" roughness={0.95} />
        </mesh>
        <mesh position={[-0.95, headwallCenterY - 0.35, 2.6]} rotation={[0, 0.35, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.8, headwallHeight - 0.7, 0.55]} />
          <meshStandardMaterial color="#67635c" roughness={0.92} />
        </mesh>
        <mesh position={[-0.95, headwallCenterY - 0.35, -2.6]} rotation={[0, -0.35, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.8, headwallHeight - 0.7, 0.55]} />
          <meshStandardMaterial color="#67635c" roughness={0.92} />
        </mesh>
      </group>

      {/* Downstream headwall + wingwalls + dark culvert mouth */}
      <group position={[outletX, 0, outletZ]} rotation={[0, yaw, 0]}>
        <mesh position={[0, headwallCenterY, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.9, headwallHeight, 5.4]} />
          <meshStandardMaterial color="#6e6a63" roughness={0.92} />
        </mesh>
        <mesh position={[0.4, mouthY, 0]}>
          <boxGeometry args={[0.35, 1.45, 2.2]} />
          <meshStandardMaterial color="#181c1e" roughness={0.95} />
        </mesh>
        <mesh position={[0.95, headwallCenterY - 0.35, 2.6]} rotation={[0, -0.35, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.8, headwallHeight - 0.7, 0.55]} />
          <meshStandardMaterial color="#67635c" roughness={0.92} />
        </mesh>
        <mesh position={[0.95, headwallCenterY - 0.35, -2.6]} rotation={[0, 0.35, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.8, headwallHeight - 0.7, 0.55]} />
          <meshStandardMaterial color="#67635c" roughness={0.92} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Renders the continuous W0-W10 mountain road, gravel shoulders, center markings,
 * W3-W5 masonry retaining wall, W4/W2b culverts, and the Lower-Valley Road Bridge.
 */
export function RoadAndCrossings({
  heightfield,
  layout = DEFAULT_WORLD_LAYOUT,
  bridgeFailure,
  hazardActive = false,
}: RoadAndCrossingsProps) {
  const signTextures = useMemo(
    () =>
      KACHHA_TURNOFF_SIGNS.map((s) => ({
        id: s.id,
        texture:
          typeof document !== 'undefined'
            ? createTurnoffSignTexture(s.title, s.subtitle)
            : null,
      })),
    [],
  );

  useEffect(() => {
    return () => {
      for (const s of signTextures) s.texture?.dispose();
    };
  }, [signTextures]);
  const geometries = useMemo(
    () => buildRoadGeometries(heightfield, layout),
    [heightfield, layout],
  );
  const extGeometries = useMemo(
    () => buildRoadExtensionGeometries(heightfield, layout),
    [heightfield, layout],
  );

  useEffect(() => {
    return () => {
      geometries.roadSurface.dispose();
      geometries.roadShoulders.dispose();
      geometries.centerLine.dispose();
      geometries.retainingWall.dispose();
    };
  }, [geometries]);

  useEffect(() => {
    if (!extGeometries) return;
    return () => {
      extGeometries.roadSurface.dispose();
      extGeometries.roadShoulders.dispose();
      extGeometries.centerLine.dispose();
      extGeometries.turnaroundApron.dispose();
    };
  }, [extGeometries]);

  const culvertStations = useMemo(
    () => layout.culverts.map((c) => findClosestStation(geometries.stations, c.x, c.z)),
    [geometries.stations, layout.culverts],
  );

  const bridge = layout.bridges[0];
  const bridgeStation = useMemo(
    () => findClosestStation(geometries.stations, bridge.x, bridge.z),
    [geometries.stations, bridge.x, bridge.z],
  );
  const bridgeYaw = Math.atan2(bridgeStation.tx, bridgeStation.tz);
  const bridgeSpanLength = 24;

  return (
    <group name="road-and-crossings">
      {/* Asphalt mountain road surface */}
      <mesh geometry={geometries.roadSurface} receiveShadow>
        <meshStandardMaterial
          color="#3f4348"
          roughness={0.86}
          metalness={0.04}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-2}
        />
      </mesh>

      {/* Compacted laterite/gravel road shoulders */}
      <mesh geometry={geometries.roadShoulders} receiveShadow>
        <meshStandardMaterial
          color="#6c6255"
          roughness={0.94}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>

      {/* Dashed road centerline markings */}
      <mesh geometry={geometries.centerLine}>
        <meshStandardMaterial
          color="#dfd094"
          roughness={0.7}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-4}
        />
      </mesh>

      {/* W3-W5 downslope masonry retaining wall */}
      <mesh geometry={geometries.retainingWall} castShadow receiveShadow>
        <meshStandardMaterial color="#6c665d" roughness={0.93} />
      </mesh>

      {/* Culverts at W4 and W2b */}
      {layout.culverts.map((culvert, i) => (
        <CulvertStructure
          key={culvert.id}
          culvert={culvert}
          station={culvertStations[i]}
        />
      ))}

      {/* Lower-Valley Road Bridge (W9 -> W10 crossing) */}
      <group
        name={bridge.id}
        position={[bridge.x, bridge.roadDeckY, bridge.z]}
        rotation={[0, bridgeYaw, 0]}
      >
        {(() => {
          const status = bridgeFailure?.status ?? 'intact';
          const cp = bridgeFailure?.collapseProgress ?? 0;
          const sludge = bridgeFailure?.sludgeSurgeIntensity ?? 0;
          if (status !== 'collapsed') {
            return (
              <>
                {/* Intact or cracking concrete deck slab */}
                <mesh position={[0, -0.22 - cp * 0.35, 0]} castShadow receiveShadow>
                  <boxGeometry args={[8.2, 0.55, bridgeSpanLength]} />
                  <meshStandardMaterial color={status === 'cracking' ? '#6c6860' : '#7d7c77'} roughness={0.88} />
                </mesh>
                <mesh position={[-3.85, 0.65 - cp * 0.25, 0]} castShadow receiveShadow>
                  <boxGeometry args={[0.42, 0.95, bridgeSpanLength]} />
                  <meshStandardMaterial color="#8f8d87" roughness={0.85} />
                </mesh>
                <mesh position={[3.85, 0.65 - cp * 0.25, 0]} castShadow receiveShadow>
                  <boxGeometry args={[0.42, 0.95, bridgeSpanLength]} />
                  <meshStandardMaterial color="#8f8d87" roughness={0.85} />
                </mesh>
                {status === 'cracking' && (
                  <>
                    <mesh position={[0, 0.22, -2.2]} rotation={[0, 0.24, 0]}>
                      <boxGeometry args={[8.1, 0.08, 0.38]} />
                      <meshStandardMaterial color="#181410" roughness={0.96} />
                    </mesh>
                    <mesh position={[0, 0.22, 2.6]} rotation={[0, -0.28, 0]}>
                      <boxGeometry args={[8.1, 0.08, 0.42]} />
                      <meshStandardMaterial color="#181410" roughness={0.96} />
                    </mesh>
                  </>
                )}
              </>
            );
          }

          // Collapsed bridge: central span fractures into two dipping slabs, rubble & sludge chasm
          const tilt = 0.36 * cp + 0.14;
          const dropY = 2.65 * cp + 0.45;
          return (
            <group name="collapsed-bridge-span">
              {/* North collapsed half pitching down into chasm */}
              <group position={[0, 0, -bridgeSpanLength * 0.27]} rotation={[tilt, 0, 0.04 * cp]}>
                <mesh position={[0, -0.22 - dropY * 0.42, 0]} castShadow receiveShadow>
                  <boxGeometry args={[8.2, 0.55, bridgeSpanLength * 0.46]} />
                  <meshStandardMaterial color="#68645d" roughness={0.93} />
                </mesh>
                <mesh position={[-3.85, 0.62 - dropY * 0.42, 0]} castShadow>
                  <boxGeometry args={[0.42, 0.95, bridgeSpanLength * 0.44]} />
                  <meshStandardMaterial color="#7e7b74" roughness={0.9} />
                </mesh>
                <mesh position={[3.85, 0.62 - dropY * 0.42, 0]} castShadow>
                  <boxGeometry args={[0.42, 0.95, bridgeSpanLength * 0.44]} />
                  <meshStandardMaterial color="#7e7b74" roughness={0.9} />
                </mesh>
              </group>

              {/* South collapsed half pitching opposite */}
              <group position={[0, 0, bridgeSpanLength * 0.27]} rotation={[-tilt * 0.92, 0, -0.05 * cp]}>
                <mesh position={[0, -0.22 - dropY * 0.45, 0]} castShadow receiveShadow>
                  <boxGeometry args={[8.2, 0.55, bridgeSpanLength * 0.46]} />
                  <meshStandardMaterial color="#635f58" roughness={0.93} />
                </mesh>
                <mesh position={[-3.85, 0.62 - dropY * 0.45, 0]} castShadow>
                  <boxGeometry args={[0.42, 0.95, bridgeSpanLength * 0.44]} />
                  <meshStandardMaterial color="#7c7972" roughness={0.9} />
                </mesh>
                <mesh position={[3.85, 0.62 - dropY * 0.45, 0]} castShadow>
                  <boxGeometry args={[0.42, 0.95, bridgeSpanLength * 0.44]} />
                  <meshStandardMaterial color="#7c7972" roughness={0.9} />
                </mesh>
              </group>

              {/* Washout dark chasm gap & concrete rubble barriers across deck entry */}
              <mesh position={[0, 0.24, 0]} receiveShadow>
                <boxGeometry args={[8.4, 0.28, 7.6]} />
                <meshStandardMaterial color="#2c2118" roughness={0.95} />
              </mesh>
              <mesh position={[-1.9, 0.72, -5.8]} rotation={[0.25, 0.4, 0.15]} castShadow>
                <boxGeometry args={[2.1, 0.9, 1.5]} />
                <meshStandardMaterial color="#76736c" roughness={0.94} />
              </mesh>
              <mesh position={[2.1, 0.68, -6.2]} rotation={[-0.2, -0.35, 0.18]} castShadow>
                <boxGeometry args={[2.3, 0.85, 1.4]} />
                <meshStandardMaterial color="#6d6a63" roughness={0.94} />
              </mesh>

              {/* Surging muddy sludge crest rushing over/around collapsed bridge piers */}
              {sludge > 0.15 && (
                <mesh position={[0, 0.45 - (1 - sludge) * 0.6, 0]} rotation={[0, 0.08, 0]}>
                  <boxGeometry args={[12.5, 0.75, 10.5]} />
                  <meshStandardMaterial color="#583c23" roughness={0.35} transparent opacity={0.9} />
                </mesh>
              )}

              {/* A few asphalt/slab cracks on the opposite (South / W10) bridge end only */}
              {[
                { x: -1.1, z: bridgeSpanLength * 0.5 + 2.2, yaw: 0.34, len: 3.4, w: 0.16 },
                { x: 1.4, z: bridgeSpanLength * 0.5 + 4.1, yaw: -0.42, len: 3.9, w: 0.18 },
                { x: -0.4, z: bridgeSpanLength * 0.5 + 6.4, yaw: 0.18, len: 2.8, w: 0.14 },
                { x: 0.9, z: bridgeSpanLength * 0.5 + 8.3, yaw: -0.25, len: 3.1, w: 0.15 },
              ].map((cr, idx) => (
                <mesh
                  key={`bridge-opposite-crack-${idx}`}
                  position={[cr.x, 0.21, cr.z]}
                  rotation={[0, cr.yaw, 0]}
                >
                  <boxGeometry args={[cr.w, 0.06, cr.len]} />
                  <meshStandardMaterial color="#171411" roughness={0.97} />
                </mesh>
              ))}
            </group>
          );
        })()}

        {/* North & South concrete bridge abutments seated deep into channel banks */}
        <mesh position={[0, -2.0, -bridgeSpanLength * 0.5 + 0.9]} castShadow receiveShadow>
          <boxGeometry args={[8.8, 3.8, 2.2]} />
          <meshStandardMaterial color="#64615b" roughness={0.92} />
        </mesh>
        <mesh position={[0, -2.0, bridgeSpanLength * 0.5 - 0.9]} castShadow receiveShadow>
          <boxGeometry args={[8.8, 3.8, 2.2]} />
          <meshStandardMaterial color="#64615b" roughness={0.92} />
        </mesh>
      </group>

      {/* Kachha escape & slowdown turnoff signboards before W3 landslide & W9 bridge */}
      {KACHHA_TURNOFF_SIGNS.map((sign, idx) => {
        const gy = sampleTerrainHeight(heightfield, sign.x, sign.z);
        const tex = signTextures[idx]?.texture ?? null;
        return (
          <group
            key={sign.id}
            name={sign.id}
            position={[sign.x, gy, sign.z]}
            rotation={[0, sign.yaw, 0]}
          >
            <mesh position={[0, 1.25, 0]} castShadow>
              <cylinderGeometry args={[0.07, 0.09, 2.6, 8]} />
              <meshStandardMaterial color="#49453e" roughness={0.85} />
            </mesh>
            <mesh position={[0, 2.45, 0]} castShadow>
              <boxGeometry args={[2.3, 0.95, 0.12]} />
              <meshStandardMaterial
                map={tex}
                color={hazardActive ? '#ffc857' : '#e6a532'}
                emissive={hazardActive ? '#b85c00' : '#000000'}
                emissiveIntensity={hazardActive ? 0.55 : 0}
                roughness={0.55}
              />
            </mesh>
          </group>
        );
      })}

      {/* Main road southwest extension (W10 -> E9 turnaround, clear of stream channels) */}
      {extGeometries && (
        <group name="main-road-extension">
          <mesh geometry={extGeometries.roadSurface} receiveShadow>
            <meshStandardMaterial
              color="#3f4348"
              roughness={0.86}
              metalness={0.04}
              polygonOffset
              polygonOffsetFactor={-1}
              polygonOffsetUnits={-2}
            />
          </mesh>
          <mesh geometry={extGeometries.roadShoulders} receiveShadow>
            <meshStandardMaterial
              color="#6c6255"
              roughness={0.94}
              polygonOffset
              polygonOffsetFactor={-1}
              polygonOffsetUnits={-1}
            />
          </mesh>
          <mesh geometry={extGeometries.centerLine}>
            <meshStandardMaterial
              color="#dfd094"
              roughness={0.7}
              polygonOffset
              polygonOffsetFactor={-2}
              polygonOffsetUnits={-4}
            />
          </mesh>
          <mesh geometry={extGeometries.turnaroundApron} receiveShadow>
            <meshStandardMaterial
              color="#3f4348"
              roughness={0.88}
              metalness={0.03}
              polygonOffset
              polygonOffsetFactor={-1}
              polygonOffsetUnits={-2}
            />
          </mesh>
          {(() => {
            const end = extGeometries.stations[extGeometries.stations.length - 1];
            return [-3.8, 0, 3.8].map((lat, idx) => (
              <mesh
                key={idx}
                position={[
                  end.x + end.rx * lat + end.tx * 5.8,
                  end.y + 0.55,
                  end.z + end.rz * lat + end.tz * 5.8,
                ]}
                castShadow
              >
                <cylinderGeometry args={[0.12, 0.14, 1.1, 8]} />
                <meshStandardMaterial color={idx === 1 ? '#b84333' : '#d7cbb5'} roughness={0.75} />
              </mesh>
            ));
          })()}
        </group>
      )}
    </group>
  );
}
