import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { clamp } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';

export interface OrbitCameraControlsProps {
  readonly heightfield: TerrainHeightfield;
  readonly target?: readonly [number, number, number];
}

/**
 * OrbitControls wrapper with terrain-aware vertical collision clamping and
 * world-bounds target limits so the camera never clips below the terrain.
 */
export function OrbitCameraControls({
  heightfield,
  target = [-10, 32, 10],
}: OrbitCameraControlsProps) {
  const { camera, gl } = useThree();
  const controlsRef = useRef<OrbitControls | null>(null);
  const [tx, ty, tz] = target;

  useEffect(() => {
    // Restore clean overview framing covering full W0-W10 route and valley
    camera.rotation.order = 'XYZ';
    camera.position.set(-265, 240, 345);

    const controls = new OrbitControls(camera, gl.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 42;
    controls.maxDistance = 680;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.minPolarAngle = 0.12;
    controls.target.set(tx, ty, tz);
    controls.update();

    controlsRef.current = controls;
    return () => {
      controls.dispose();
      controlsRef.current = null;
    };
  }, [camera, gl.domElement, tx, ty, tz]);

  useFrame(() => {
    const controls = controlsRef.current;
    if (!controls) return;

    controls.update();

    // Keep pan target within the world bounds and above ground
    controls.target.x = clamp(controls.target.x, heightfield.minX + 20, heightfield.maxX - 20);
    controls.target.z = clamp(controls.target.z, heightfield.minZ + 20, heightfield.maxZ - 20);
    const targetGroundY = sampleTerrainHeight(heightfield, controls.target.x, controls.target.z);
    controls.target.y = clamp(controls.target.y, targetGroundY + 1.5, 130);

    // Prevent camera from dipping below the terrain surface anywhere inside or near the world
    const camGroundY = sampleTerrainHeight(heightfield, camera.position.x, camera.position.z);
    const minCameraY = camGroundY + 6.0;
    if (camera.position.y < minCameraY) {
      camera.position.y = minCameraY;
    }
  });

  return null;
}
