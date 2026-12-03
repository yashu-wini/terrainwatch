import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { createSeededRng } from '../environment/seededRng';
import type { RainfallState } from '../simulation';
import { clamp, lerp } from '../terrain/mathHelpers';

export interface MonsoonAtmosphereProps {
  readonly rainfall: RainfallState;
  readonly paused: boolean;
}

const RAIN_STREAK_COUNT = 750;
const VOLUME_HALF_X = 46;
const VOLUME_HEIGHT_Y = 42;
const VOLUME_HALF_Z = 46;

/**
 * Renders monsoon sky/fog darkening, adapted daylighting, and visible falling rain
 * streaks centered around the active camera and scaled by rainfall intensity.
 */
export function MonsoonAtmosphere({ rainfall, paused }: MonsoonAtmosphereProps) {
  const { camera } = useThree();
  const rainRef = useRef<THREE.LineSegments>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const intensityRef = useRef(rainfall.intensityMmHr);
  intensityRef.current = rainfall.intensityMmHr;

  // Deterministic initial local offsets for rain streaks
  const localOffsets = useMemo(() => {
    const rng = createSeededRng(7741);
    const offsets = new Float32Array(RAIN_STREAK_COUNT * 3);
    for (let i = 0; i < RAIN_STREAK_COUNT; i++) {
      offsets[i * 3] = (rng() - 0.5) * VOLUME_HALF_X * 2;
      offsets[i * 3 + 1] = rng() * VOLUME_HEIGHT_Y;
      offsets[i * 3 + 2] = (rng() - 0.5) * VOLUME_HALF_Z * 2;
    }
    return offsets;
  }, []);

  const rainGeometry = useMemo(() => {
    const positions = new Float32Array(RAIN_STREAK_COUNT * 2 * 3);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geom;
  }, []);

  useEffect(() => {
    return () => {
      rainGeometry.dispose();
    };
  }, [rainGeometry]);

  useFrame((_, delta) => {
    const lineObj = rainRef.current;
    if (!lineObj) return;

    const intensity = intensityRef.current;
    const activeRatio = clamp(intensity / 55, 0, 1);
    const visibleCount = intensity < 1 ? 0 : Math.max(80, Math.floor(RAIN_STREAK_COUNT * activeRatio));
    rainGeometry.setDrawRange(0, visibleCount * 2);

    if (visibleCount === 0) return;

    const fallSpeed = 24 + activeRatio * 14;
    const streakLen = 1.05 + activeRatio * 0.85;
    const dt = pausedRef.current ? 0 : Math.min(delta, 0.05);

    const posAttr = rainGeometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;

    for (let i = 0; i < visibleCount; i++) {
      let ly = localOffsets[i * 3 + 1] - fallSpeed * dt;
      if (ly < 0) ly += VOLUME_HEIGHT_Y;
      localOffsets[i * 3 + 1] = ly;

      const wx = cx + localOffsets[i * 3];
      const wy = cy - 12 + ly;
      const wz = cz + localOffsets[i * 3 + 2];

      const base = i * 6;
      arr[base] = wx;
      arr[base + 1] = wy;
      arr[base + 2] = wz;
      // Subtle monsoon wind slant
      arr[base + 3] = wx + 0.14;
      arr[base + 4] = wy - streakLen;
      arr[base + 5] = wz + 0.08;
    }

    posAttr.needsUpdate = true;
    rainGeometry.computeBoundingSphere();
  });

  // Gradual sky & fog transition from clear Western Ghats morning to overcast monsoon
  const cloudT = clamp((rainfall.cloudCover - 0.22) / 0.7, 0, 1);
  const skyColor = useMemo(() => {
    const clear = new THREE.Color('#c6d5df');
    const overcast = new THREE.Color('#778692');
    return clear.lerp(overcast, cloudT).getStyle();
  }, [cloudT]);

  const sunIntensity = lerp(1.55, 0.88, cloudT);
  const hemiIntensity = lerp(1.08, 0.94, cloudT);
  const rainOpacity = rainfall.intensityMmHr < 1 ? 0 : clamp(0.18 + (rainfall.intensityMmHr / 60) * 0.34, 0, 0.52);

  return (
    <>
      <color attach="background" args={[skyColor]} />
      <fog attach="fog" args={[skyColor, lerp(480, 320, cloudT), lerp(1350, 960, cloudT)]} />

      <hemisphereLight args={['#e8f1f7', '#6a765e', hemiIntensity]} />
      <directionalLight
        position={[190, 260, 145]}
        intensity={sunIntensity}
        color="#fff6e6"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-camera-near={50}
        shadow-camera-far={900}
        shadow-camera-left={-290}
        shadow-camera-right={290}
        shadow-camera-top={290}
        shadow-camera-bottom={-290}
      />
      <directionalLight position={[-170, 150, -130]} intensity={0.48} color="#d6e5f2" />

      <lineSegments ref={rainRef} geometry={rainGeometry} frustumCulled={false}>
        <lineBasicMaterial color="#d8e6f0" transparent opacity={rainOpacity} depthWrite={false} />
      </lineSegments>
    </>
  );
}
