import { useEffect, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { evaluateDesiredDisasterAudioCues } from '../audio/disasterAudioPlanner';
import type { MonsoonAudioController } from '../audio/monsoonAudio';
import type { WorldLayoutConfig } from '../config/worldLayout';
import {
  RoadAndCrossings,
  SettlementAndShelters,
  StreamNetwork,
  VegetationAndRocks,
  type EnvironmentPlacements,
} from '../environment';
import {
  RoadWatchController,
  SlopeWatchController,
  type ExperienceMode,
  type RoadDriveMode,
  type RoadWatchTelemetry,
  type SlopeWatchTelemetry,
} from '../gameplay';
import {
  DebrisMovementModule,
  EvacuationArrowsModule,
  HydrologyResponseModule,
  MonsoonAtmosphere,
  NearPathCracksModule,
  RoadDamageModule,
  TerrainFailureModule,
  VegetationFailureModule,
  WarningCues,
} from '../hazards';
import type { ObservationLogger } from '../observation';
import {
  adaptSimulationEventsForObserver,
  adaptSimulationEventsForRoadWatch,
  stepSimulationState,
  type AdaptedCueAnchor,
  type SimulationState,
} from '../simulation';
import { projectOntoPolyline } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import { TerrainMesh } from '../terrain/TerrainMesh';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { OrbitCameraControls } from './OrbitCameraControls';

export interface TerrainSceneProps {
  readonly layout: WorldLayoutConfig;
  readonly heightfield: TerrainHeightfield;
  readonly placements: EnvironmentPlacements;
  readonly mode: ExperienceMode;
  readonly paused: boolean;
  readonly simulation: SimulationState;
  readonly audioControllerRef?: RefObject<MonsoonAudioController | null>;
  readonly audioMuted?: boolean;
  readonly observationLogger?: ObservationLogger;
  readonly onSimulationTick: (nextState: SimulationState) => void;
  readonly roadDriveMode: RoadDriveMode;
  readonly assistedSpeedKmh: number;
  readonly resetToken: number;
  readonly roadCameraResetToken: number;
  readonly roadKachhaEscapeToken?: number;
  readonly slopeViewToggleToken?: number;
  readonly onPauseChange: (paused: boolean) => void;
  readonly onPointerLockChange: (locked: boolean) => void;
  readonly onRoadDriveModeChange: (driveMode: RoadDriveMode) => void;
  readonly onSlopeTelemetry?: (telemetry: SlopeWatchTelemetry) => void;
  readonly onRoadTelemetry?: (telemetry: RoadWatchTelemetry) => void;
}

/**
 * Shared 3D Western Ghats world scene. Keeps terrain, road, crossings, streams,
 * vegetation, structures, and monsoon simulation state synchronized across
 * Overview, Slope Watch, and Road Watch without resetting progress.
 */
export function TerrainScene({
  layout,
  heightfield,
  placements,
  mode,
  paused,
  simulation,
  audioControllerRef,
  audioMuted = false,
  observationLogger,
  onSimulationTick,
  roadDriveMode,
  assistedSpeedKmh,
  resetToken,
  roadCameraResetToken,
  roadKachhaEscapeToken = 0,
  slopeViewToggleToken = 0,
  onPauseChange,
  onPointerLockChange,
  onRoadDriveModeChange,
  onSlopeTelemetry,
  onRoadTelemetry,
}: TerrainSceneProps) {
  const simRef = useRef<SimulationState>(simulation);
  const liveObservedSimRef = useRef<SimulationState>(simulation);
  const syncAccumRef = useRef(0);
  const slopeObserverPosRef = useRef<{ x: number; z: number; yaw: number }>({
    x: layout.spawns.slopeWatch.x,
    z: layout.spawns.slopeWatch.z,
    yaw: -0.88,
  });
  const roadObserverArcRef = useRef(0);
  const roadObserverPoseRef = useRef<{ x: number; z: number; yaw: number }>({
    x: layout.spawns.roadWatch.x,
    z: layout.spawns.roadWatch.z,
    yaw: 0,
  });
  const lockedAnchorsRef = useRef<Map<string, AdaptedCueAnchor>>(new Map());
  const prevSeedRef = useRef(simulation.seed);
  const prevModeRef = useRef(mode);
  const { camera } = useThree();
  const camFwdRef = useRef(new THREE.Vector3());

  // Sync ref whenever parent performs a controlled reset, seed change, or mode switch
  useEffect(() => {
    const isNewRun =
      prevSeedRef.current !== simulation.seed || simulation.elapsedSeconds < 0.05;
    if (isNewRun || prevModeRef.current !== mode) {
      lockedAnchorsRef.current.clear();
      prevSeedRef.current = simulation.seed;
      prevModeRef.current = mode;
    }
    if (isNewRun) {
      audioControllerRef?.current?.resetDisasterRun();
    }
    simRef.current = simulation;
    liveObservedSimRef.current = simulation;
  }, [audioControllerRef, mode, simulation]);

  useEffect(() => {
    if (mode === 'overview' || paused || audioMuted) {
      audioControllerRef?.current?.syncDisasterCues([], {
        active: false,
        muted: audioMuted,
      });
      audioControllerRef?.current?.updateWaterStream(0, 0, 0, 0, false, audioMuted);
      audioControllerRef?.current?.updateSlopeFootsteps(false, false, false, false, false, audioMuted);
    }
  }, [audioControllerRef, audioMuted, mode, paused]);

  useFrame((_, delta) => {
    // Advance shared clock only during active (unpaused) playable experiences
    const simulationRunning = mode !== 'overview' && !paused;
    if (!simulationRunning) return;

    const rawNext = stepSimulationState(simRef.current, delta, false);
    simRef.current = rawNext;

    const observedState =
      mode === 'slope-watch'
        ? adaptSimulationEventsForObserver(
            rawNext,
            slopeObserverPosRef.current.x,
            slopeObserverPosRef.current.z,
            heightfield,
            lockedAnchorsRef.current,
            layout,
            slopeObserverPosRef.current.yaw,
          )
        : mode === 'road-watch'
          ? adaptSimulationEventsForRoadWatch(
              rawNext,
              roadObserverArcRef.current,
              heightfield,
              lockedAnchorsRef.current,
              layout,
            )
          : rawNext;
    liveObservedSimRef.current = observedState;
    observationLogger?.observeSimulationState(observedState, heightfield, layout);

    const audio = audioControllerRef?.current;
    if (audio) {
      camera.getWorldDirection(camFwdRef.current);
      audio.updateListener(camera.position, camFwdRef.current, camera.up);
      const desiredAudio = evaluateDesiredDisasterAudioCues(observedState, heightfield);
      audio.syncDisasterCues(desiredAudio, {
        active: true,
        muted: audioMuted,
      });

      // Quiet water stream ambient loop anchored to nearest stream point from active listener
      const streams = [
        layout.streams.mainSlopeGully,
        layout.streams.eastSlopeGully,
        layout.streams.westernTributary,
        layout.streams.downstreamRavineAndValley,
      ];
      let nearestX = -15;
      let nearestZ = 45;
      let bestDist = Infinity;
      for (const s of streams) {
        const p = projectOntoPolyline(camera.position.x, camera.position.z, s);
        if (p.distance < bestDist) {
          bestDist = p.distance;
          nearestX = p.closestX;
          nearestZ = p.closestZ;
        }
      }
      const nearestY = sampleTerrainHeight(heightfield, nearestX, nearestZ);
      audio.updateWaterStream(
        nearestX,
        nearestY,
        nearestZ,
        observedState.rainfall.intensityMmHr,
        true,
        audioMuted,
      );
    }

    syncAccumRef.current += delta;
    if (syncAccumRef.current >= 0.04) {
      syncAccumRef.current = 0;
      onSimulationTick(simRef.current);
    }
  });

  const displaySimulation =
    mode === 'slope-watch'
      ? adaptSimulationEventsForObserver(
          simulation,
          slopeObserverPosRef.current.x,
          slopeObserverPosRef.current.z,
          heightfield,
          lockedAnchorsRef.current,
          layout,
          slopeObserverPosRef.current.yaw,
        )
      : mode === 'road-watch'
        ? adaptSimulationEventsForRoadWatch(
            simulation,
            roadObserverArcRef.current,
            heightfield,
            lockedAnchorsRef.current,
            layout,
          )
        : simulation;

  return (
    <>
      <MonsoonAtmosphere
        rainfall={simulation.rainfall}
        paused={mode === 'overview' || paused}
      />

      {/* Shared persistent environment */}
      <TerrainMesh heightfield={heightfield} layout={layout} />
      <RoadAndCrossings
        heightfield={heightfield}
        layout={layout}
        bridgeFailure={displaySimulation.landslide.bridgeFailure}
        hazardActive={
          displaySimulation.landslide.phase !== 'monitoring' ||
          displaySimulation.landslide.roadDamage.blocked ||
          displaySimulation.landslide.bridgeFailure.status !== 'intact'
        }
      />
      <StreamNetwork
        heightfield={heightfield}
        layout={layout}
        turbidity={simulation.rainfall.streamTurbidity}
        flowMultiplier={simulation.rainfall.streamFlowMultiplier}
        hydrology={simulation.landslide.hydrology}
        paused={mode === 'overview' || paused}
      />
      <VegetationAndRocks
        heightfield={heightfield}
        placements={placements}
        layout={layout}
        landslide={simulation.landslide}
      />
      <SettlementAndShelters heightfield={heightfield} layout={layout} />

      {/* Task 3 scientifically grounded warning cues (spatially adapted in Slope Watch) */}
      <WarningCues
        simulation={displaySimulation}
        heightfield={heightfield}
        paused={mode === 'overview' || paused}
      />
      <NearPathCracksModule
        mode={mode}
        paused={paused}
        simulation={displaySimulation}
        getLiveSimulation={() => liveObservedSimRef.current}
        observerPoseRef={mode === 'road-watch' ? roadObserverPoseRef : slopeObserverPosRef}
        heightfield={heightfield}
        layout={layout}
      />
      <EvacuationArrowsModule
        mode={mode}
        paused={paused}
        landslide={displaySimulation.landslide}
        observerPoseRef={mode === 'road-watch' ? roadObserverPoseRef : slopeObserverPosRef}
        heightfield={heightfield}
        layout={layout}
      />

      {/* Task 4 modular landslide disaster systems driven by shared SimulationState */}
      <TerrainFailureModule
        landslide={displaySimulation.landslide}
        heightfield={heightfield}
        seed={displaySimulation.seed}
      />
      <VegetationFailureModule
        landslide={displaySimulation.landslide}
        heightfield={heightfield}
        seed={displaySimulation.seed}
      />
      <DebrisMovementModule
        landslide={displaySimulation.landslide}
        heightfield={heightfield}
        seed={displaySimulation.seed}
      />
      <HydrologyResponseModule
        landslide={displaySimulation.landslide}
        heightfield={heightfield}
        layout={layout}
        paused={mode === 'overview' || paused}
      />
      <RoadDamageModule
        roadDamage={displaySimulation.landslide.roadDamage}
        heightfield={heightfield}
        layout={layout}
        seed={displaySimulation.seed}
      />

      {/* Active experience camera & controller */}
      {mode === 'overview' && (
        <OrbitCameraControls heightfield={heightfield} target={[-10, 32, 10]} />
      )}
      {mode === 'slope-watch' && (
        <SlopeWatchController
          heightfield={heightfield}
          placements={placements}
          layout={layout}
          landslide={displaySimulation.landslide}
          rainfall={displaySimulation.rainfall}
          events={displaySimulation.events}
          audioControllerRef={audioControllerRef}
          audioMuted={audioMuted}
          observationLogger={observationLogger}
          paused={paused}
          resetToken={resetToken}
          viewToggleToken={slopeViewToggleToken}
          onPositionUpdate={(x, z, yaw) => {
            slopeObserverPosRef.current.x = x;
            slopeObserverPosRef.current.z = z;
            slopeObserverPosRef.current.yaw = yaw;
          }}
          onPauseChange={onPauseChange}
          onPointerLockChange={onPointerLockChange}
          onTelemetry={onSlopeTelemetry}
        />
      )}
      {mode === 'road-watch' && (
        <RoadWatchController
          heightfield={heightfield}
          layout={layout}
          landslide={displaySimulation.landslide}
          events={displaySimulation.events}
          seed={displaySimulation.seed}
          getLiveLandslide={() => liveObservedSimRef.current.landslide}
          getLiveEvents={() => liveObservedSimRef.current.events}
          audioControllerRef={audioControllerRef}
          audioMuted={audioMuted}
          observationLogger={observationLogger}
          paused={paused}
          driveMode={roadDriveMode}
          assistedSpeedKmh={assistedSpeedKmh}
          resetToken={resetToken}
          cameraResetToken={roadCameraResetToken}
          kachhaEscapeToken={roadKachhaEscapeToken}
          onVehicleRouteUpdate={(arc) => {
            roadObserverArcRef.current = arc;
          }}
          onVehiclePoseUpdate={(x, z, yaw) => {
            roadObserverPoseRef.current.x = x;
            roadObserverPoseRef.current.z = z;
            roadObserverPoseRef.current.yaw = yaw;
          }}
          onPauseChange={onPauseChange}
          onDriveModeChange={onRoadDriveModeChange}
          onTelemetry={onRoadTelemetry}
        />
      )}
    </>
  );
}
