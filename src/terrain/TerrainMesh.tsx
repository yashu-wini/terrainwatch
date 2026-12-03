import { useEffect, useMemo } from 'react';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import { createTerrainHeightfield } from './terrainGrid';
import { buildTerrainGeometry, buildTerrainSkirtGeometry } from './terrainMeshGeometry';
import type { TerrainHeightfield } from './terrainTypes';

export interface TerrainMeshProps {
  readonly heightfield?: TerrainHeightfield;
  readonly layout?: WorldLayoutConfig;
}

/**
 * Renders the 512 x 512 m deterministic Western Ghats terrain mesh
 * directly from the 257 x 257 heightfield plus solid perimeter edge skirts.
 */
export function TerrainMesh({
  heightfield,
  layout = DEFAULT_WORLD_LAYOUT,
}: TerrainMeshProps) {
  const resolvedHeightfield = useMemo(
    () => heightfield ?? createTerrainHeightfield(layout),
    [heightfield, layout],
  );

  const geometry = useMemo(
    () => buildTerrainGeometry(resolvedHeightfield, layout),
    [resolvedHeightfield, layout],
  );

  const skirtGeometry = useMemo(
    () => buildTerrainSkirtGeometry(resolvedHeightfield, -12),
    [resolvedHeightfield],
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
      skirtGeometry.dispose();
    };
  }, [geometry, skirtGeometry]);

  return (
    <group name="terrain-root">
      <mesh name="terrain-mesh" geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.92} metalness={0.02} />
      </mesh>
      <mesh name="terrain-skirt" geometry={skirtGeometry} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.96} metalness={0.01} />
      </mesh>
    </group>
  );
}
