import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { MonsoonAudioController } from '../audio/monsoonAudio';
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
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { SlopeWatchAvatar } from './SlopeWatchAvatar';
import {
  SLOPE_WATCH_CROUCH_EYE_HEIGHT,
  SLOPE_WATCH_EYE_HEIGHT,
  buildSlopeWatchEnvironment,
  createInitialSlopeWatchState,
  stepSlopeWatchPlayer,
} from './slopeWatchPhysics';
import type { SlopeHazardStatus, SlopeWatchState, TerrainFootState } from './types';

export const SLOPE_WATCH_EVACUATION_TIME_LIMIT_SEC = 45.0;

export interface SlopeWatchTelemetry {
  readonly playerX?: number;
  readonly playerZ?: number;
  readonly playerYaw?: number;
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
  readonly isCrouching?: boolean;
  readonly isJumping?: boolean;
  readonly isClimbing?: boolean;
  readonly isDashing?: boolean;
  readonly isSprinting?: boolean;
  readonly stamina?: number;
  readonly thirdPersonView?: boolean;
  readonly evacuationFailed?: boolean;
  readonly evacuationFailureReason?: 'caught' | 'timeout' | null;
  readonly evacuationTimeRemainingSec?: number | null;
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
  readonly audioControllerRef?: RefObject<MonsoonAudioController | null>;
  readonly audioMuted?: boolean;
  readonly observationLogger?: ObservationLogger;
  readonly paused: boolean;
  readonly resetToken: number;
  readonly viewToggleToken?: number;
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
  audioControllerRef,
  audioMuted = false,
  observationLogger,
  paused,
  resetToken,
  viewToggleToken = 0,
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
  const crouchToggleRef = useRef(false);
  const dashQueuedRef = useRef(false);
  const thirdPersonRef = useRef(true);
  const [thirdPersonView, setThirdPersonView] = useState(true);
  const evacFailedReasonRef = useRef<'caught' | 'timeout' | null>(null);
  const winUnlockedRef = useRef(false);
  const draggingRef = useRef(false);
  const lastClientPosRef = useRef<{ x: number; y: number } | null>(null);
  const cursorNormXRef = useRef(0);
  const wasLockedRef = useRef(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const audioMutedRef = useRef(audioMuted);
  audioMutedRef.current = audioMuted;
  const landslideRef = useRef(landslide);
  landslideRef.current = landslide;
  const rainfallRef = useRef(rainfall);
  rainfallRef.current = rainfall;
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const tremorClockRef = useRef(0);
  const stepBobClockRef = useRef(0);
  const telemetryAccumRef = useRef(0);

  const positionCameraFromState = (s: SlopeWatchState, tremorX = 0, tremorY = 0, tremorRoll = 0) => {
    if (!thirdPersonRef.current) {
      camera.position.set(s.x + tremorX, s.y + tremorY, s.z);
      camera.rotation.set(s.pitch, s.yaw, tremorRoll, 'YXZ');
      return;
    }
    const fwdX = -Math.sin(s.yaw);
    const fwdZ = -Math.cos(s.yaw);
    const rightX = Math.cos(s.yaw);
    const rightZ = -Math.sin(s.yaw);
    const distBack = s.insideHouse ? 1.55 : 2.85;
    const sideOffset = s.insideHouse ? 0.25 : 0.42;
    const camX = s.x - fwdX * distBack + rightX * sideOffset + tremorX;
    const camZ = s.z - fwdZ * distBack + rightZ * sideOffset;
    const groundAtCam = sampleTerrainHeight(heightfield, camX, camZ);
    const pitchLift = Math.sin(s.pitch) * distBack * 0.65;
    const eyeClear = s.isCrouching ? 0.35 : 0.48;
    const desiredCamY = s.y + eyeClear - pitchLift + tremorY;
    const camY = s.insideHouse ? desiredCamY : Math.max(desiredCamY, groundAtCam + 0.6);
    camera.position.set(camX, camY, camZ);
    camera.rotation.set(s.pitch, s.yaw, tremorRoll, 'YXZ');
  };

  useEffect(() => {
    const initial = createInitialSlopeWatchState(heightfield, layout);
    stateRef.current = initial;
    crouchToggleRef.current = false;
    evacFailedReasonRef.current = null;
    winUnlockedRef.current = false;
    onPositionUpdate?.(initial.x, initial.z, initial.yaw);
    camera.rotation.order = 'YXZ';
    positionCameraFromState(initial);
    const curLs = landslideRef.current;
    const distFail = curLs
      ? Math.hypot(initial.x - curLs.failureZone.midX, initial.z - curLs.failureZone.midZ)
      : 108;
    const guidance = curLs
      ? evaluateEvacuationGuidance(initial.x, initial.z, initial.insideHouse, heightfield, curLs, layout)
      : undefined;
    onTelemetry?.({
      playerX: initial.x,
      playerZ: initial.z,
      playerYaw: initial.yaw,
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
      isCrouching: false,
      isJumping: false,
      isClimbing: false,
      thirdPersonView: thirdPersonRef.current,
      evacuationFailed: false,
      evacuationFailureReason: null,
      evacuationTimeRemainingSec: null,
      evacuationArrowDeg: 0,
      evacuationTurnLabel: 'Go Straight Ahead',
      evacuationGuidance: guidance,
    });

    return () => {
      audioControllerRef?.current?.updateSlopeFootsteps(false, false, false, false, false, true);
      camera.rotation.order = 'XYZ';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, heightfield, layout, onTelemetry, resetToken]);

  useEffect(() => {
    if (viewToggleToken > 0) {
      thirdPersonRef.current = !thirdPersonRef.current;
      setThirdPersonView(thirdPersonRef.current);
    }
  }, [viewToggleToken]);

  useEffect(() => {
    if (paused) {
      keysRef.current.clear();
      draggingRef.current = false;
      audioControllerRef?.current?.updateSlopeFootsteps(false, false, false, false, false, audioMutedRef.current);
      if (document.pointerLockElement === gl.domElement) {
        document.exitPointerLock?.();
      }
    }
  }, [audioControllerRef, gl.domElement, paused]);

  useEffect(() => {
    const dom = gl.domElement;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
      }
      if (e.code === 'KeyP') {
        onPauseChange(!pausedRef.current);
        return;
      }
      if (e.code === 'KeyC' && !e.repeat) {
        crouchToggleRef.current = !crouchToggleRef.current;
        return;
      }
      if (e.code === 'KeyV' && !e.repeat) {
        thirdPersonRef.current = !thirdPersonRef.current;
        setThirdPersonView(thirdPersonRef.current);
        return;
      }
      if (e.code === 'KeyF' && !e.repeat) {
        dashQueuedRef.current = true;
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
      lastClientPosRef.current = null;
      cursorNormXRef.current = 0;
    };

    const handleMouseLeave = () => {
      lastClientPosRef.current = null;
      cursorNormXRef.current = 0;
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (pausedRef.current) return;
      if (e.button === 0) {
        draggingRef.current = true;
      } else if (e.button === 2) {
        dashQueuedRef.current = true;
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (!pausedRef.current) {
        e.preventDefault();
      }
    };

    const handleMouseUp = () => {
      draggingRef.current = false;
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (pausedRef.current) return;
      const locked = document.pointerLockElement === dom;
      const s = stateRef.current;

      if (locked) {
        const sensitivity = 0.0022;
        s.yaw -= e.movementX * sensitivity;
        s.pitch = clamp(s.pitch - e.movementY * sensitivity, -1.35, 1.35);
        cursorNormXRef.current = 0;
        return;
      }

      // Direct cursor-follow turning: moving the cursor immediately turns the character
      // toward that side without requiring pointer lock or holding a mouse button.
      const prev = lastClientPosRef.current;
      lastClientPosRef.current = { x: e.clientX, y: e.clientY };

      const rect = dom.getBoundingClientRect();
      if (rect.width > 0) {
        const normX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        cursorNormXRef.current = clamp(normX, -1, 1);
      }

      if (prev) {
        const dx = clamp(e.clientX - prev.x, -80, 80);
        const dy = clamp(e.clientY - prev.y, -80, 80);
        const sensitivity = 0.0034;
        s.yaw -= dx * sensitivity;
        s.pitch = clamp(s.pitch - dy * sensitivity, -1.35, 1.35);
      }
    };

    const handlePointerLockChange = () => {
      const locked = document.pointerLockElement === dom;
      const wasLocked = wasLockedRef.current;
      wasLockedRef.current = locked;
      onPointerLockChange(locked);
      if (
        wasLocked &&
        !locked &&
        !pausedRef.current &&
        evacFailedReasonRef.current === null &&
        !winUnlockedRef.current
      ) {
        onPauseChange(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    dom.addEventListener('mouseleave', handleMouseLeave);
    dom.addEventListener('mousedown', handleMouseDown);
    dom.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('pointerlockchange', handlePointerLockChange);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      dom.removeEventListener('mouseleave', handleMouseLeave);
      dom.removeEventListener('mousedown', handleMouseDown);
      dom.removeEventListener('contextmenu', handleContextMenu);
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
      const jump = keys.has('Space');
      const crouch =
        crouchToggleRef.current || keys.has('ControlLeft') || keys.has('ControlRight');
      const dash = dashQueuedRef.current;
      dashQueuedRef.current = false;
      isMoving = forward !== 0 || strafe !== 0;

      const blockedByFailure = evacFailedReasonRef.current !== null;
      if (
        !blockedByFailure &&
        document.pointerLockElement !== gl.domElement &&
        Math.abs(cursorNormXRef.current) > 0.78
      ) {
        const edgeStrength = (Math.abs(cursorNormXRef.current) - 0.78) / 0.22;
        const turnSign = Math.sign(cursorNormXRef.current);
        s.yaw -= turnSign * edgeStrength * 1.9 * Math.min(delta, 0.05);
      }

      stateRef.current = blockedByFailure
        ? s
        : stepSlopeWatchPlayer(
            s,
            { forward, strafe, sprint, jump, crouch, dash },
            delta,
            heightfield,
            environment,
            layout,
            landslideRef.current,
            rainfallRef.current,
            eventsRef.current,
          );
      tremorClockRef.current += delta;
      if (isMoving && !blockedByFailure) {
        stepBobClockRef.current += delta * (sprint ? 9.5 : 6.8);
      }

      const latest = stateRef.current;
      onPositionUpdate?.(latest.x, latest.z, latest.yaw);

      audioControllerRef?.current?.updateSlopeFootsteps(
        !blockedByFailure && isMoving && Boolean(latest.isGrounded ?? true) && latest.hazardStatus !== 'caught',
        sprint,
        Boolean(latest.isCrouching),
        Boolean(latest.isClimbing),
        true,
        audioMutedRef.current,
      );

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

      const safeNow =
        guidance?.routeStatus === 'reached-safe-ground' ||
        latest.hazardStatus === 'sheltered' ||
        (latest.insideHouse && guidance?.recommendedTarget === 'shelter-in-place');

      if (evacFailedReasonRef.current === null) {
        if (latest.hazardStatus === 'caught') {
          evacFailedReasonRef.current = 'caught';
          if (document.pointerLockElement === gl.domElement) {
            document.exitPointerLock?.();
          }
        } else if (
          curLs &&
          curLs.phase !== 'monitoring' &&
          curLs.phase !== 'pre-failure-escalation' &&
          curLs.postTriggerSeconds >= SLOPE_WATCH_EVACUATION_TIME_LIMIT_SEC &&
          !safeNow
        ) {
          evacFailedReasonRef.current = 'timeout';
          if (document.pointerLockElement === gl.domElement) {
            document.exitPointerLock?.();
          }
        } else if (safeNow && !winUnlockedRef.current && curLs && curLs.phase !== 'monitoring') {
          winUnlockedRef.current = true;
          if (document.pointerLockElement === gl.domElement) {
            document.exitPointerLock?.();
          }
        }
      }

      observationLogger?.observeSlopeFrame({
        x: latest.x,
        y:
          latest.y -
          (latest.isCrouching ? SLOPE_WATCH_CROUCH_EYE_HEIGHT : SLOPE_WATCH_EYE_HEIGHT),
        z: latest.z,
        isMoving: isMoving && !blockedByFailure,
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
      !pausedRef.current && isMoving && footState === 'wet-muddy' && Boolean(updated.isGrounded ?? true)
        ? Math.sin(stepBobClockRef.current) * 0.022
        : 0;
    const tremorX = vib > 0.05 ? Math.sin(tremorClockRef.current * 29) * vib * 0.036 : 0;
    const tremorY =
      (vib > 0.05 ? Math.cos(tremorClockRef.current * 41) * vib * 0.032 : 0) + muddyStepBob;
    const tremorRoll = vib > 0.05 ? Math.sin(tremorClockRef.current * 21) * vib * 0.015 : 0;

    positionCameraFromState(updated, tremorX, tremorY, tremorRoll);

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
      const evacActive =
        Boolean(curLs) &&
        curLs!.phase !== 'monitoring' &&
        curLs!.phase !== 'pre-failure-escalation';
      const remainingTime = evacActive
        ? Math.max(0, Math.ceil(SLOPE_WATCH_EVACUATION_TIME_LIMIT_SEC - curLs!.postTriggerSeconds))
        : null;
      const shelterReached =
        guidance?.routeStatus === 'reached-safe-ground' || status === 'sheltered';
      onTelemetry?.({
        playerX: updated.x,
        playerZ: updated.z,
        playerYaw: updated.yaw,
        elevationMeters:
          updated.y -
          (updated.isCrouching ? SLOPE_WATCH_CROUCH_EYE_HEIGHT : SLOPE_WATCH_EYE_HEIGHT),
        insideHouse: updated.insideHouse,
        hazardStatus: status,
        distanceToFailureZoneMeters: Math.round(distFail),
        distanceToRecommendedShelterMeters: Math.round(
          guidance?.distanceToTargetMeters ?? updated.distanceToRecommendedShelter ?? 135,
        ),
        recommendedShelterId:
          guidance?.recommendedTarget === 'area-b' ? 'area-b' : 'area-a',
        shelterReached,
        caughtByHazard: status === 'caught',
        vibrationIntensity: vib,
        terrainFootState: footState,
        speedMultiplier: updated.speedMultiplier ?? 1,
        nearestEventDistanceMeters: updated.nearestHazardEventDistanceMeters ?? 999,
        rumblePan,
        isCrouching: Boolean(updated.isCrouching),
        isJumping: Boolean(updated.isJumping),
        isClimbing: Boolean(updated.isClimbing),
        isDashing: Boolean(updated.isDashing),
        isSprinting: sprint && isMoving && !Boolean(updated.isCrouching),
        stamina: Math.round(updated.stamina ?? 100),
        thirdPersonView: thirdPersonRef.current,
        evacuationFailed: evacFailedReasonRef.current !== null,
        evacuationFailureReason: evacFailedReasonRef.current,
        evacuationTimeRemainingSec: remainingTime,
        evacuationArrowDeg: bearing?.arrowRotationDeg,
        evacuationTurnLabel: bearing?.turnLabel,
        evacuationGuidance: guidance,
        spatialDangerWarning,
      });
    }
  });

  return (
    <SlopeWatchAvatar
      stateRef={stateRef}
      visible={thirdPersonView}
      paused={paused}
    />
  );
}
