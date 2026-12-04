import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import type { EnvironmentPlacements } from '../environment/placementRules';
import type { ObservationLogger } from '../observation';
import {
  computeRelativeEvacuationBearing,
  evaluateActiveSpatialDangerWarning,
  evaluateEvacuationGuidance,
  type EvacuationGuidanceResult,
  type LandslideState,
  type RainfallState,
  type SimulationEvent,
  type SimulationState,
  type SpatialDangerWarning,
} from '../simulation';
import { clamp } from '../terrain/mathHelpers';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import {
  SLOPE_WATCH_EYE_HEIGHT,
  buildSlopeWatchEnvironment,
  createInitialSlopeWatchState,
  stepSlopeWatchPlayer,
} from './slopeWatchPhysics';
import type { SlopeHazardStatus, SlopeWatchState, TerrainFootState } from './types';

export interface SlopeWatchTelemetry {
  readonly elevationMeters: number;
  readonly insideHouse: boolean;
  readonly hazardStatus: SlopeHazardStatus;
  readonly distanceToFailureZoneMeters: number;
  readonly distanceToRecommendedShelterMeters: number;
  readonly recommendedShelterId: 'area-a' | 'area-b';
  readonly shelterReached: boolean;
  readonly caughtByHazard: boolean;
  readonly vibrationIntensity: number;
  readonly terrainFootState: TerrainFootState;
  readonly speedMultiplier: number;
  readonly nearestEventDistanceMeters: number;
  readonly rumblePan: number;
  readonly evacuationArrowDeg?: number;
  readonly evacuationTurnLabel?: string;
  readonly evacuationGuidance?: EvacuationGuidanceResult;
  readonly spatialDangerWarning?: SpatialDangerWarning | null;
}

export interface SlopeWatchControllerProps {
  readonly heightfield: TerrainHeightfield;
  readonly placements: EnvironmentPlacements;
  readonly layout?: WorldLayoutConfig;
  readonly landslide?: LandslideState;
  readonly rainfall?: RainfallState;
  readonly events?: readonly SimulationEvent[];
  readonly observationLogger?: ObservationLogger;
  readonly paused: boolean;
  readonly resetToken: number;
  readonly onPositionUpdate?: (x: number, z: number, yaw: number) => void;
  readonly onPauseChange: (paused: boolean) => void;
  readonly onPointerLockChange: (locked: boolean) => void;
  readonly onTelemetry?: (telemetry: SlopeWatchTelemetry) => void;
}

/**
 * First-person exploration controller for Slope Watch.
 * Handles WASD movement, pointer-lock mouse look (with drag fallback),
 * Escape pause on pointer-lock release, terrain following, obstacle collision,
 * and entering/exiting the selected settlement house.
 */
export function SlopeWatchController({
  heightfield,
  placements,
  layout = DEFAULT_WORLD_LAYOUT,
  landslide,
  rainfall,
  events,
  observationLogger,
  paused,
  resetToken,
  onPositionUpdate,
  onPauseChange,
  onPointerLockChange,
  onTelemetry,
}: SlopeWatchControllerProps) {
  const { camera, gl } = useThree();
  const environment = useMemo(
    () => buildSlopeWatchEnvironment(placements, heightfield),
    [heightfield, placements],
  );
  const stateRef = useRef<SlopeWatchState>(createInitialSlopeWatchState(heightfield, layout));
  const keysRef = useRef<Set<string>>(new Set());
  const draggingRef = useRef(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const landslideRef = useRef(landslide);
  landslideRef.current = landslide;
  const rainfallRef = useRef(rainfall);
  rainfallRef.current = rainfall;
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const tremorClockRef = useRef(0);
  const stepBobClockRef = useRef(0);
  const telemetryAccumRef = useRef(0);

  useEffect(() => {
    const initial = createInitialSlopeWatchState(heightfield, layout);
    stateRef.current = initial;
    onPositionUpdate?.(initial.x, initial.z, initial.yaw);
    camera.rotation.order = 'YXZ';
    camera.position.set(initial.x, initial.y, initial.z);
    camera.rotation.set(initial.pitch, initial.yaw, 0, 'YXZ');
    const curLs = landslideRef.current;
    const distFail = curLs
      ? Math.hypot(initial.x - curLs.failureZone.midX, initial.z - curLs.failureZone.midZ)
      : 108;
    const guidance = curLs
      ? evaluateEvacuationGuidance(initial.x, initial.z, initial.insideHouse, heightfield, curLs, layout)
      : undefined;
    onTelemetry?.({
      elevationMeters: initial.y - SLOPE_WATCH_EYE_HEIGHT,
      insideHouse: initial.insideHouse,
      hazardStatus: 'safe',
      distanceToFailureZoneMeters: Math.round(distFail),
      distanceToRecommendedShelterMeters: Math.round(initial.distanceToRecommendedShelter ?? 135),
      recommendedShelterId: curLs?.recommendedShelterId ?? 'area-a',
      shelterReached: false,
      caughtByHazard: false,
      vibrationIntensity: 0,
      terrainFootState: 'stable',
      speedMultiplier: 1,
      nearestEventDistanceMeters: 999,
      rumblePan: 0,
      evacuationArrowDeg: 0,
      evacuationTurnLabel: 'Go Straight Ahead',
      evacuationGuidance: guidance,
    });

    return () => {
      camera.rotation.order = 'XYZ';
    };
  }, [camera, heightfield, layout, onTelemetry, resetToken]);

  useEffect(() => {
    if (paused) {
      keysRef.current.clear();
      draggingRef.current = false;
      if (document.pointerLockElement === gl.domElement) {
        document.exitPointerLock?.();
      }
    }
  }, [gl.domElement, paused]);

  useEffect(() => {
    const dom = gl.domElement;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyP') {
        onPauseChange(!pausedRef.current);
        return;
      }
      keysRef.current.add(e.code);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const handleBlur = () => {
      keysRef.current.clear();
      draggingRef.current = false;
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (pausedRef.current) return;
      if (e.button === 0) {
        draggingRef.current = true;
        if (document.pointerLockElement !== dom) {
          dom.requestPointerLock?.();
        }
      }
    };

    const handleMouseUp = () => {
      draggingRef.current = false;
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (pausedRef.current) return;
      const locked = document.pointerLockElement === dom;
      if (!locked && !draggingRef.current) return;

      const sensitivity = 0.0022;
      const s = stateRef.current;
      s.yaw -= e.movementX * sensitivity;
      s.pitch = clamp(s.pitch - e.movementY * sensitivity, -1.35, 1.35);
    };

    const handlePointerLockChange = () => {
      const locked = document.pointerLockElement === dom;
      onPointerLockChange(locked);
      if (!locked && !pausedRef.current) {
        onPauseChange(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    dom.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('pointerlockchange', handlePointerLockChange);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      dom.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      if (document.pointerLockElement === dom) {
        document.exitPointerLock?.();
      }
    };
  }, [gl.domElement, onPauseChange, onPointerLockChange]);

  useFrame((_, delta) => {
    const s = stateRef.current;
    let isMoving = false;
    let sprint = false;

    if (!pausedRef.current) {
      const keys = keysRef.current;
      const forward =
        (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
        (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const strafe =
        (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
        (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
      isMoving = forward !== 0 || strafe !== 0;

      stateRef.current = stepSlopeWatchPlayer(
        s,
        { forward, strafe, sprint },
        delta,
        heightfield,
        environment,
        layout,
        landslideRef.current,
        rainfallRef.current,
        eventsRef.current,
      );
      tremorClockRef.current += delta;
      if (isMoving) {
        stepBobClockRef.current += delta * (sprint ? 9.5 : 6.8);
      }

      const latest = stateRef.current;
      onPositionUpdate?.(latest.x, latest.z, latest.yaw);

      const curLs = landslideRef.current;
      const guidance = curLs
        ? evaluateEvacuationGuidance(
            latest.x,
            latest.z,
            latest.insideHouse,
            heightfield,
            curLs,
            layout,
          )
        : undefined;

      observationLogger?.observeSlopeFrame({
        x: latest.x,
        y: latest.y - SLOPE_WATCH_EYE_HEIGHT,
        z: latest.z,
        isMoving,
        sprint,
        insideHouse: latest.insideHouse,
        hazardStatus: latest.hazardStatus ?? 'safe',
        terrainFootState: latest.terrainFootState ?? 'stable',
        speedMultiplier: latest.speedMultiplier ?? 1,
        rumbleIntensity: latest.vibrationIntensity ?? 0,
        nearestEventDistanceMeters: latest.nearestHazardEventDistanceMeters,
        recommendedEvacuationTarget: guidance?.recommendedTarget,
        routeSafetyStatus: guidance?.routeStatus,
      });
    }

    const updated = stateRef.current;
    const vib = pausedRef.current ? 0 : (updated.vibrationIntensity ?? 0);
    const footState = updated.terrainFootState ?? 'stable';
    const muddyStepBob =
      !pausedRef.current && isMoving && footState === 'wet-muddy'
        ? Math.sin(stepBobClockRef.current) * 0.022
        : 0;
    const tremorX = vib > 0.05 ? Math.sin(tremorClockRef.current * 29) * vib * 0.036 : 0;
    const tremorY =
      (vib > 0.05 ? Math.cos(tremorClockRef.current * 41) * vib * 0.032 : 0) + muddyStepBob;
    const tremorRoll = vib > 0.05 ? Math.sin(tremorClockRef.current * 21) * vib * 0.015 : 0;

    camera.position.set(updated.x + tremorX, updated.y + tremorY, updated.z);
    camera.rotation.set(updated.pitch, updated.yaw, tremorRoll, 'YXZ');

    telemetryAccumRef.current += delta;
    const telemetryInterval =
      landslideRef.current && landslideRef.current.phase !== 'monitoring' ? 0.08 : 0.15;
    if (telemetryAccumRef.current >= telemetryInterval) {
      telemetryAccumRef.current = 0;
      const curLs = landslideRef.current;
      const distFail = curLs
        ? Math.hypot(updated.x - curLs.failureZone.midX, updated.z - curLs.failureZone.midZ)
        : 108;
      const status = updated.hazardStatus ?? 'safe';
      let rumblePan = 0;
      if (curLs) {
        const toHazX = curLs.failureZone.midX - updated.x;
        const toHazZ = curLs.failureZone.midZ - updated.z;
        const mag = Math.max(1e-4, Math.hypot(toHazX, toHazZ));
        const rightX = Math.cos(updated.yaw);
        const rightZ = -Math.sin(updated.yaw);
        rumblePan = clamp((toHazX / mag) * rightX + (toHazZ / mag) * rightZ, -0.85, 0.85);
      }
      const guidance = curLs
        ? evaluateEvacuationGuidance(
            updated.x,
            updated.z,
            updated.insideHouse,
            heightfield,
            curLs,
            layout,
          )
        : undefined;
      const bearing = guidance?.targetPoint
        ? computeRelativeEvacuationBearing(
            updated.x,
            updated.z,
            updated.yaw,
            guidance.targetPoint.x,
            guidance.targetPoint.z,
          )
        : null;
      const spatialDangerWarning = curLs
        ? evaluateActiveSpatialDangerWarning('slope-watch', updated.x, updated.z, 0, {
            landslide: curLs,
            events: eventsRef.current ?? [],
          } as SimulationState)
        : null;
      onTelemetry?.({
        elevationMeters: updated.y - SLOPE_WATCH_EYE_HEIGHT,
        insideHouse: updated.insideHouse,
        hazardStatus: status,
        distanceToFailureZoneMeters: Math.round(distFail),
        distanceToRecommendedShelterMeters: Math.round(
          guidance?.distanceToTargetMeters ?? updated.distanceToRecommendedShelter ?? 135,
        ),
        recommendedShelterId:
          guidance?.recommendedTarget === 'area-b' ? 'area-b' : 'area-a',
        shelterReached:
          guidance?.routeStatus === 'reached-safe-ground' || status === 'sheltered',
        caughtByHazard: status === 'caught',
        vibrationIntensity: vib,
        terrainFootState: footState,
        speedMultiplier: updated.speedMultiplier ?? 1,
        nearestEventDistanceMeters: updated.nearestHazardEventDistanceMeters ?? 999,
        rumblePan,
        evacuationArrowDeg: bearing?.arrowRotationDeg,
        evacuationTurnLabel: bearing?.turnLabel,
        evacuationGuidance: guidance,
        spatialDangerWarning,
      });
    }
  });

  return null;
}
