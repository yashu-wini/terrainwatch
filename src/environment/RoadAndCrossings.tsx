import { useEffect, useMemo } from 'react';
import {
  DEFAULT_WORLD_LAYOUT,
  type CulvertLocation,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { buildRoadGeometries, type RoadStation } from './roadGeometry';

export interface RoadAndCrossingsProps {
  readonly heightfield: TerrainHeightfield;
  readonly layout?: WorldLayoutConfig;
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
}: RoadAndCrossingsProps) {
  const geometries = useMemo(
    () => buildRoadGeometries(heightfield, layout),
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
        {/* Reinforced concrete bridge deck slab positioned cleanly beneath the asphalt ribbon */}
        <mesh position={[0, -0.22, 0]} castShadow receiveShadow>
          <boxGeometry args={[8.2, 0.55, bridgeSpanLength]} />
          <meshStandardMaterial color="#7d7c77" roughness={0.88} />
        </mesh>

        {/* Left & right bridge parapets / guardrails */}
        <mesh position={[-3.85, 0.65, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.42, 0.95, bridgeSpanLength]} />
          <meshStandardMaterial color="#8f8d87" roughness={0.85} />
        </mesh>
        <mesh position={[3.85, 0.65, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.42, 0.95, bridgeSpanLength]} />
          <meshStandardMaterial color="#8f8d87" roughness={0.85} />
        </mesh>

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
    </group>
  );
}
