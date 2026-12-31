import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { MonsoonAudioController } from '../audio/monsoonAudio';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import type { ObservationLogger } from '../observation';
import {
  evaluateActiveSpatialDangerWarning,
  type LandslideState,
  type SimulationEvent,
  type SimulationState,
  type SpatialDangerWarning,
} from '../simulation';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import {
  createInitialRoadWatchOutcome,
  createInitialRoadWatchState,
  createRoadWatchContext,
  evaluateRoadWatchOutcome,
  findClosestRouteDistance,
  stepRoadWatchAssisted,
  stepRoadWatchKachhaEscape,
  stepRoadWatchVehicle,
  type RoadWatchOutcomeState,
} from './roadWatchPhysics';
import type {
  RoadDriveMode,
  RoadSurfaceCondition,
  RoadWatchInput,
  RoadWatchState,
} from './types';

export interface RoadWatchTelemetry {
  readonly vehicleX?: number;
  readonly vehicleZ?: number;
  readonly vehicleYaw?: number;
  readonly speedKmh: number;
  readonly elevationMeters: number;
  readonly routeProgressPercent: number;
  readonly routeCompleted: boolean;
  readonly roadCondition: RoadSurfaceCondition;
  readonly blockedAhead: boolean;
  readonly assistedHaltedForHazard: boolean;
  readonly distanceToRoadHazardMeters: number;
  readonly tractionFactor: number;
  readonly onKachhaTrack?: boolean;
  readonly activeKachhaTrackName?: string | null;
  readonly kachhaEscapeActive?: boolean;
  readonly bridgeAlertState?: 'none' | 'cracking-ahead' | 'collapsed-ahead';
  readonly spatialDangerWarning?: SpatialDangerWarning | null;
  readonly roadFailed?: boolean;
  readonly roadFailureReason?: 'struck' | 'timeout' | null;
  readonly altRouteSucceeded?: boolean;
  readonly succeededRouteName?: string | null;
  readonly escapeTimeRemainingSec?: number | null;
  readonly nitro?: number;
  readonly isTurbo?: boolean;
  readonly isDrifting?: boolean;
  readonly highBeams?: boolean;
}

export interface RoadWatchControllerProps {
  readonly heightfield: TerrainHeightfield;
  readonly layout?: WorldLayoutConfig;
  readonly landslide?: LandslideState;
  readonly events?: readonly SimulationEvent[];
  readonly seed?: number;
  readonly getLiveLandslide?: () => LandslideState;
  readonly getLiveEvents?: () => readonly SimulationEvent[];
  readonly audioControllerRef?: RefObject<MonsoonAudioController | null>;
  readonly audioMuted?: boolean;
  readonly observationLogger?: ObservationLogger;
  readonly paused: boolean;
  readonly driveMode: RoadDriveMode;
  readonly assistedSpeedKmh: number;
  readonly resetToken: number;
  readonly cameraResetToken: number;
  readonly kachhaEscapeToken?: number;
  readonly onVehicleRouteUpdate?: (routeDistanceMeters: number) => void;
  readonly onVehiclePoseUpdate?: (x: number, z: number, yaw: number) => void;
  readonly onPauseChange: (paused: boolean) => void;
  readonly onDriveModeChange: (mode: RoadDriveMode) => void;
  readonly onTelemetry?: (telemetry: RoadWatchTelemetry) => void;
}

/**
 * Road Watch drivable utility vehicle and third-person chase camera controller.
 * Supports both Assisted Driving along the complete W0-W10 spline and Manual W/S/A/D/Space control.
 */
export function RoadWatchController({
  heightfield,
  layout = DEFAULT_WORLD_LAYOUT,
  landslide,
  events,
  seed = 1042,
  getLiveLandslide,
  getLiveEvents,
  audioControllerRef,
  audioMuted = false,
  observationLogger,
  paused,
  driveMode,
  assistedSpeedKmh,
  resetToken,
  cameraResetToken,
  kachhaEscapeToken = 0,
  onVehicleRouteUpdate,
  onVehiclePoseUpdate,
  onPauseChange,
  onDriveModeChange,
  onTelemetry,
}: RoadWatchControllerProps) {
  const { camera } = useThree();
  const context = useMemo(
    () => createRoadWatchContext(layout, true, heightfield),
    [heightfield, layout],
  );
  const stateRef = useRef<RoadWatchState>(
    createInitialRoadWatchState(heightfield, layout, context),
  );
  const keysRef = useRef<Set<string>>(new Set());
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const driveModeRef = useRef(driveMode);
  driveModeRef.current = driveMode;
  const assistedSpeedRef = useRef(assistedSpeedKmh);
  assistedSpeedRef.current = assistedSpeedKmh;
  const kachhaEscapeRef = useRef(false);
  const outcomeRef = useRef<RoadWatchOutcomeState>(createInitialRoadWatchOutcome());
  const landslideRef = useRef(landslide);
  landslideRef.current = landslide;
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const seedRef = useRef(seed);
  seedRef.current = seed;
  const audioMutedRef = useRef(audioMuted);
  audioMutedRef.current = audioMuted;
  const vibClockRef = useRef(0);

  const [brakingLights, setBrakingLights] = useState(false);
  const [highBeams, setHighBeams] = useState(false);
  const highBeamsRef = useRef(false);
  highBeamsRef.current = highBeams;

  const vehicleGroupRef = useRef<THREE.Group>(null);
  const frontLeftWheelRef = useRef<THREE.Group>(null);
  const frontRightWheelRef = useRef<THREE.Group>(null);
  const rearLeftWheelRef = useRef<THREE.Mesh>(null);
  const rearRightWheelRef = useRef<THREE.Mesh>(null);
  const flSpinMeshRef = useRef<THREE.Mesh>(null);
  const frSpinMeshRef = useRef<THREE.Mesh>(null);

  const camPosRef = useRef(new THREE.Vector3());
  const camTargetRef = useRef(new THREE.Vector3());
  const telemetryAccumRef = useRef(0);

  const snapCameraBehindVehicle = (s: RoadWatchState) => {
    const fwdX = Math.sin(s.yaw);
    const fwdZ = Math.cos(s.yaw);
    const desiredCamX = s.x - fwdX * 10.5;
    const desiredCamZ = s.z - fwdZ * 10.5;
    const camGroundY = sampleTerrainHeight(heightfield, desiredCamX, desiredCamZ);
    camPosRef.current.set(
      desiredCamX,
      Math.max(s.y + 4.4, camGroundY + 2.4),
      desiredCamZ,
    );
    camTargetRef.current.set(s.x + fwdX * 5.2, s.y + 1.45, s.z + fwdZ * 5.2);
    camera.rotation.order = 'XYZ';
    camera.position.copy(camPosRef.current);
    camera.lookAt(camTargetRef.current);
  };

  // Snap vehicle to W0 spawn on mount or full reset
  useEffect(() => {
    kachhaEscapeRef.current = false;
    outcomeRef.current = createInitialRoadWatchOutcome();
    const initial = createInitialRoadWatchState(heightfield, layout, context);
    stateRef.current = initial;
    onVehicleRouteUpdate?.(initial.routeDistance);
    onVehiclePoseUpdate?.(initial.x, initial.z, initial.yaw);
    snapCameraBehindVehicle(initial);
    onTelemetry?.({
      speedKmh: 0,
      elevationMeters: initial.y,
      routeProgressPercent: 0,
      routeCompleted: false,
      roadCondition: 'clear',
      blockedAhead: false,
      assistedHaltedForHazard: false,
      distanceToRoadHazardMeters: 230,
      tractionFactor: 1,
      roadFailed: false,
      roadFailureReason: null,
      altRouteSucceeded: false,
      succeededRouteName: null,
      escapeTimeRemainingSec: null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, context, heightfield, layout, resetToken]);

  // Snap chase camera without moving the vehicle when cameraResetToken increments
  useEffect(() => {
    if (cameraResetToken > 0) {
      snapCameraBehindVehicle(stateRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraResetToken]);

  useEffect(() => {
    if (kachhaEscapeToken > 0) {
      kachhaEscapeRef.current = true;
    }
  }, [kachhaEscapeToken]);

  // Keep routeDistance synced when switching Manual -> Assisted
  useEffect(() => {
    if (driveMode === 'assisted') {
      const s = stateRef.current;
      stateRef.current = {
        ...s,
        routeDistance: findClosestRouteDistance(s.x, s.z, context),
      };
    }
  }, [context, driveMode]);

  useEffect(() => {
    if (paused) {
      keysRef.current.clear();
      setBrakingLights(false);
    }
  }, [paused]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        e.preventDefault();
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        onPauseChange(!pausedRef.current);
        return;
      }
      if (e.code === 'KeyM') {
        kachhaEscapeRef.current = false;
        onDriveModeChange(driveModeRef.current === 'assisted' ? 'manual' : 'assisted');
        return;
      }
      if (e.code === 'KeyE') {
        kachhaEscapeRef.current = !kachhaEscapeRef.current;
        return;
      }
      if (e.code === 'KeyC') {
        snapCameraBehindVehicle(stateRef.current);
        return;
      }
      if (e.code === 'KeyH' && !e.repeat) {
        audioControllerRef?.current?.playCarHorn(audioMutedRef.current);
        return;
      }
      if (e.code === 'KeyL' && !e.repeat) {
        setHighBeams((b) => !b);
        return;
      }
      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        kachhaEscapeRef.current = false;
        if (driveModeRef.current === 'assisted') {
          driveModeRef.current = 'manual';
          onDriveModeChange('manual');
        }
        if (document.activeElement instanceof HTMLButtonElement) {
          document.activeElement.blur();
        }
      }
      keysRef.current.add(e.code);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const handleBlur = () => {
      keysRef.current.clear();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDriveModeChange, onPauseChange]);

  useFrame((_, delta) => {
    const keys = keysRef.current;
    let brakeActive = pausedRef.current;

    if (!pausedRef.current) {
      const currentLandslide = getLiveLandslide ? getLiveLandslide() : landslideRef.current;
      const currentEvents = getLiveEvents ? getLiveEvents() : eventsRef.current;
      vibClockRef.current += delta;
      if (outcomeRef.current.failed) {
        stateRef.current = { ...stateRef.current, speed: 0 };
        brakeActive = true;
      } else {
        if (kachhaEscapeRef.current) {
          stateRef.current = stepRoadWatchKachhaEscape(
            stateRef.current,
            delta,
            heightfield,
            context,
          );
          if (!stateRef.current.kachhaEscapeActive) {
            kachhaEscapeRef.current = false;
          }
          brakeActive = stateRef.current.speed < 0.2;
        } else if (driveModeRef.current === 'assisted') {
          stateRef.current = stepRoadWatchAssisted(
            stateRef.current,
            assistedSpeedRef.current,
            delta,
            heightfield,
            context,
            currentLandslide,
            currentEvents,
            seedRef.current,
          );
          brakeActive =
            stateRef.current.routeCompleted ||
            Boolean(stateRef.current.assistedHaltedForHazard);
        } else {
          const input: RoadWatchInput = {
            throttle: keys.has('KeyW') || keys.has('ArrowUp'),
            brakeReverse: keys.has('KeyS') || keys.has('ArrowDown'),
            steerLeft: keys.has('KeyA') || keys.has('ArrowLeft'),
            steerRight: keys.has('KeyD') || keys.has('ArrowRight'),
            handbrake: keys.has('Space'),
            turbo: keys.has('ShiftLeft') || keys.has('ShiftRight'),
          };
          stateRef.current = stepRoadWatchVehicle(
            stateRef.current,
            input,
            delta,
            heightfield,
            context,
            currentLandslide,
            currentEvents,
            seedRef.current,
          );
          brakeActive = input.brakeReverse || input.handbrake;
        }

        outcomeRef.current = evaluateRoadWatchOutcome(
          outcomeRef.current,
          stateRef.current,
          currentLandslide,
          delta,
          layout,
        );
        if (outcomeRef.current.failed) {
          stateRef.current = { ...stateRef.current, speed: 0 };
          brakeActive = true;
        }
      }

      const latest = stateRef.current;
      onVehicleRouteUpdate?.(latest.routeDistance);
      onVehiclePoseUpdate?.(latest.x, latest.z, latest.yaw);
      observationLogger?.observeRoadFrame({
        x: latest.x,
        y: latest.y,
        z: latest.z,
        speedMps: latest.speed,
        routeDistanceMeters: latest.routeDistance,
        driveMode: driveModeRef.current,
        roadCondition: latest.roadCondition ?? 'clear',
        blockedAhead: Boolean(latest.blockedAhead),
        assistedHaltedForHazard: Boolean(latest.assistedHaltedForHazard),
        routeCompleted: latest.routeCompleted,
      });
    }

    if (brakeActive !== brakingLights) {
      setBrakingLights(brakeActive);
    }

    const s = stateRef.current;
    const vib = pausedRef.current ? 0 : (s.vibrationIntensity ?? 0);
    const bounceY = vib > 0.01 ? Math.sin(vibClockRef.current * 38) * vib * 0.045 : 0;
    const bounceRoll = vib > 0.01 ? Math.cos(vibClockRef.current * 29) * vib * 0.018 : 0;

    if (vehicleGroupRef.current) {
      vehicleGroupRef.current.position.set(s.x, s.y + bounceY, s.z);
      const driftRoll = (s.driftAngle ?? 0) * 0.24;
      const turboPitch = s.isTurbo ? -0.025 : 0;
      vehicleGroupRef.current.rotation.set(
        s.pitch + turboPitch,
        s.yaw + (s.driftAngle ?? 0),
        s.roll + bounceRoll + driftRoll,
        'YXZ',
      );
    }

    if (frontLeftWheelRef.current) frontLeftWheelRef.current.rotation.y = s.steerAngle;
    if (frontRightWheelRef.current) frontRightWheelRef.current.rotation.y = s.steerAngle;
    if (flSpinMeshRef.current) flSpinMeshRef.current.rotation.x = s.wheelSpinRadians;
    if (frSpinMeshRef.current) frSpinMeshRef.current.rotation.x = s.wheelSpinRadians;
    if (rearLeftWheelRef.current) rearLeftWheelRef.current.rotation.x = s.wheelSpinRadians;
    if (rearRightWheelRef.current) rearRightWheelRef.current.rotation.x = s.wheelSpinRadians;

    const dt = Math.min(delta, 0.05);
    const fwdX = Math.sin(s.yaw);
    const fwdZ = Math.cos(s.yaw);
    const camDist = s.isTurbo ? 11.4 : 10.5;
    const desiredCamX = s.x - fwdX * camDist;
    const desiredCamZ = s.z - fwdZ * camDist;
    const camGroundY = sampleTerrainHeight(heightfield, desiredCamX, desiredCamZ);
    const desiredCamY = Math.max(s.y + 4.3, camGroundY + 2.2);

    const smoothXZ = 1 - Math.exp(-14 * dt);
    const smoothY = 1 - Math.exp(-7.5 * dt);
    const smoothTarget = 1 - Math.exp(-18 * dt);

    camPosRef.current.x = THREE.MathUtils.lerp(camPosRef.current.x, desiredCamX, smoothXZ);
    camPosRef.current.z = THREE.MathUtils.lerp(camPosRef.current.z, desiredCamZ, smoothXZ);
    camPosRef.current.y = THREE.MathUtils.lerp(camPosRef.current.y, desiredCamY, smoothY);

    camTargetRef.current.x = THREE.MathUtils.lerp(camTargetRef.current.x, s.x + fwdX * 5.2, smoothTarget);
    camTargetRef.current.y = THREE.MathUtils.lerp(camTargetRef.current.y, s.y + 1.45, smoothTarget);
    camTargetRef.current.z = THREE.MathUtils.lerp(camTargetRef.current.z, s.z + fwdZ * 5.2, smoothTarget);

    camera.position.copy(camPosRef.current);
    camera.lookAt(camTargetRef.current);

    telemetryAccumRef.current += delta;
    if (telemetryAccumRef.current >= 0.12) {
      telemetryAccumRef.current = 0;
      const pct = Math.min(100, Math.round((s.routeDistance / context.totalLength) * 100));
      const curLs = getLiveLandslide ? getLiveLandslide() : landslideRef.current;
      const curEvents = getLiveEvents ? getLiveEvents() : (eventsRef.current ?? []);
      const distRoadHaz = curLs
        ? Math.hypot(
            s.x - curLs.roadDamage.affectedCenterX,
            s.z - curLs.roadDamage.affectedCenterZ,
          )
        : 230;
      const spatialDangerWarning = curLs
        ? evaluateActiveSpatialDangerWarning('road-watch', s.x, s.z, s.routeDistance, {
            landslide: curLs,
            events: curEvents,
          } as SimulationState)
        : null;
      const bridgeAlertState: 'none' | 'cracking-ahead' | 'collapsed-ahead' =
        curLs?.bridgeFailure &&
        curLs.bridgeFailure.status !== 'intact' &&
        !s.onKachhaTrack &&
        s.routeDistance >= 460 &&
        s.routeDistance <= 652
          ? curLs.bridgeFailure.status === 'cracking'
            ? 'cracking-ahead'
            : 'collapsed-ahead'
          : 'none';

      const outcome = outcomeRef.current;
      onTelemetry?.({
        vehicleX: s.x,
        vehicleZ: s.z,
        vehicleYaw: s.yaw,
        speedKmh: Math.round(Math.abs(s.speed) * 3.6),
        elevationMeters: s.y,
        routeProgressPercent: pct,
        routeCompleted: s.routeCompleted,
        roadCondition: s.roadCondition ?? 'clear',
        blockedAhead: Boolean(s.blockedAhead),
        assistedHaltedForHazard: Boolean(s.assistedHaltedForHazard),
        distanceToRoadHazardMeters: Math.round(distRoadHaz),
        tractionFactor: s.tractionFactor ?? 1,
        onKachhaTrack: Boolean(s.onKachhaTrack),
        activeKachhaTrackName: s.activeKachhaTrackName ?? null,
        kachhaEscapeActive: Boolean(s.kachhaEscapeActive),
        bridgeAlertState,
        spatialDangerWarning,
        roadFailed: outcome.failed,
        roadFailureReason: outcome.failureReason,
        altRouteSucceeded: outcome.succeeded,
        succeededRouteName: outcome.succeededRouteName,
        nitro: Math.round(s.nitro ?? 100),
        isTurbo: Boolean(s.isTurbo),
        isDrifting: Boolean(s.isDrifting),
        highBeams: highBeamsRef.current,
        escapeTimeRemainingSec:
          outcome.timeRemainingSec !== null ? Math.ceil(outcome.timeRemainingSec) : null,
      });
    }
  });

  return (
    <group ref={vehicleGroupRef} name="road-watch-utility-jeep">
      {/* Main lower chassis & bumpers */}
      <mesh position={[0, 0.52, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.76, 0.36, 3.75]} />
        <meshStandardMaterial color="#2b2e30" roughness={0.85} />
      </mesh>

      {/* Jeep body tub & hood */}
      <mesh position={[0, 0.92, -0.1]} castShadow receiveShadow>
        <boxGeometry args={[1.72, 0.56, 3.55]} />
        <meshStandardMaterial color="#4a5f40" roughness={0.72} metalness={0.08} />
      </mesh>

      {/* Cabin / roof frame */}
      <mesh position={[0, 1.48, -0.45]} castShadow receiveShadow>
        <boxGeometry args={[1.56, 0.62, 1.95]} />
        <meshStandardMaterial color="#3b4c33" roughness={0.78} />
      </mesh>

      {/* Tinted windshield & rear glass */}
      <mesh position={[0, 1.46, 0.53]} rotation={[-0.22, 0, 0]}>
        <boxGeometry args={[1.44, 0.48, 0.06]} />
        <meshStandardMaterial color="#24343f" roughness={0.25} metalness={0.4} />
      </mesh>
      <mesh position={[0, 1.48, -1.43]}>
        <boxGeometry args={[1.38, 0.42, 0.06]} />
        <meshStandardMaterial color="#24343f" roughness={0.25} metalness={0.4} />
      </mesh>

      {/* Roof utility rack */}
      <mesh position={[0, 1.84, -0.48]} castShadow>
        <boxGeometry args={[1.42, 0.08, 1.72]} />
        <meshStandardMaterial color="#2a2d2f" roughness={0.7} metalness={0.3} />
      </mesh>

      {/* Front headlights */}
      <mesh position={[-0.58, 0.92, 1.69]}>
        <boxGeometry args={[0.26, 0.16, 0.06]} />
        <meshStandardMaterial
          color="#fff3c4"
          emissive="#ffe599"
          emissiveIntensity={highBeams ? 2.4 : 0.9}
        />
      </mesh>
      <mesh position={[0.58, 0.92, 1.69]}>
        <boxGeometry args={[0.26, 0.16, 0.06]} />
        <meshStandardMaterial
          color="#fff3c4"
          emissive="#ffe599"
          emissiveIntensity={highBeams ? 2.4 : 0.9}
        />
      </mesh>

      {/* Rear taillights (brighter when braking) */}
      <mesh position={[-0.64, 0.92, -1.89]}>
        <boxGeometry args={[0.24, 0.14, 0.06]} />
        <meshStandardMaterial
          color="#a82424"
          emissive="#ff2a2a"
          emissiveIntensity={brakingLights ? 1.8 : 0.45}
        />
      </mesh>
      <mesh position={[0.64, 0.92, -1.89]}>
        <boxGeometry args={[0.24, 0.14, 0.06]} />
        <meshStandardMaterial
          color="#a82424"
          emissive="#ff2a2a"
          emissiveIntensity={brakingLights ? 1.8 : 0.45}
        />
      </mesh>

      {/* Front-left & front-right steerable wheels */}
      <group ref={frontLeftWheelRef} position={[-0.9, 0.38, 1.15]}>
        <mesh ref={flSpinMeshRef} rotation={[0, 0, Math.PI * 0.5]} castShadow>
          <cylinderGeometry args={[0.38, 0.38, 0.28, 14]} />
          <meshStandardMaterial color="#1f2123" roughness={0.9} />
        </mesh>
      </group>
      <group ref={frontRightWheelRef} position={[0.9, 0.38, 1.15]}>
        <mesh ref={frSpinMeshRef} rotation={[0, 0, Math.PI * 0.5]} castShadow>
          <cylinderGeometry args={[0.38, 0.38, 0.28, 14]} />
          <meshStandardMaterial color="#1f2123" roughness={0.9} />
        </mesh>
      </group>

      {/* Rear-left & rear-right wheels */}
      <mesh ref={rearLeftWheelRef} position={[-0.9, 0.38, -1.15]} rotation={[0, 0, Math.PI * 0.5]} castShadow>
        <cylinderGeometry args={[0.38, 0.38, 0.28, 14]} />
        <meshStandardMaterial color="#1f2123" roughness={0.9} />
      </mesh>
      <mesh ref={rearRightWheelRef} position={[0.9, 0.38, -1.15]} rotation={[0, 0, Math.PI * 0.5]} castShadow>
        <cylinderGeometry args={[0.38, 0.38, 0.28, 14]} />
        <meshStandardMaterial color="#1f2123" roughness={0.9} />
      </mesh>
    </group>
  );
}
