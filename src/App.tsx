import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { DebugSimulationPanel } from './app/DebugSimulationPanel';
import { GtaMinimap } from './app/GtaMinimap';
import { ObservationLogPanel } from './app/ObservationLogPanel';
import { createMonsoonAudioController } from './audio/monsoonAudio';
import { DEFAULT_WORLD_LAYOUT } from './config/worldLayout';
import { generateEnvironmentPlacements } from './environment';
import type {
  ExperienceMode,
  RoadDriveMode,
  RoadWatchTelemetry,
  SlopeWatchTelemetry,
} from './gameplay';
import { ObservationLogger } from './observation';
import {
  DEFAULT_SIMULATION_SEED,
  createSimulationState,
  type LandslidePhase,
  type SimulationStage,
  type SimulationState,
} from './simulation';
import { TerrainScene } from './scene/TerrainScene';
import { createTerrainHeightfield } from './terrain/terrainGrid';

const ASSISTED_SPEED_OPTIONS = [20, 28, 36] as const;

function pickRandomSimulationSeed(currentSeed: number): number {
  let raw = 0;
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    raw = buf[0];
  } else {
    raw = (Date.now() * 1664525 + 1013904223) >>> 0;
  }
  const candidate = 100 + (raw % 9900);
  return candidate === currentSeed ? 100 + ((candidate + 137) % 9900) : candidate;
}

const STAGE_LABELS: Record<SimulationStage, string> = {
  'pre-monsoon': 'Pre-Monsoon Calm',
  'early-rainfall': 'Early Monsoon Rainfall',
  'progressive-wetting': 'Progressive Wetting & Runoff',
  'ground-instability': 'Ground Instability Indicators',
  'escalating-hazards': 'Escalating Slope & Road Cues',
};

const LANDSLIDE_PHASE_LABELS: Record<LandslidePhase, string> = {
  monitoring: 'Monitoring Slope',
  'pre-failure-escalation': 'Pre-Failure Escalation',
  'initial-detachment': 'Initial Slope Detachment',
  'main-movement': 'Active Slope Movement',
  'debris-flow-propagation': 'Debris-Flow Surge',
  'road-drainage-consequences': 'Road & W4 Culvert Impact',
  'stabilization-aftermath': 'Stabilization & Aftermath',
};

function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const mins = String(Math.floor(whole / 60)).padStart(2, '0');
  const secs = String(whole % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

/**
 * Root application shell for TerrainWatch.
 * Owns the shared terrain/environment data, shared simulation state,
 * mode switching, unobtrusive HUD, audio toggle, and developer debug panel.
 */
export function App() {
  const layout = DEFAULT_WORLD_LAYOUT;
  const heightfield = useMemo(() => createTerrainHeightfield(layout), [layout]);
  const placements = useMemo(
    () => generateEnvironmentPlacements(heightfield, layout),
    [heightfield, layout],
  );

  const [mode, setMode] = useState<ExperienceMode>('overview');
  const [paused, setPaused] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [roadDriveMode, setRoadDriveMode] = useState<RoadDriveMode>('manual');
  const [assistedSpeedKmh, setAssistedSpeedKmh] = useState<number>(20);
  const [resetToken, setResetToken] = useState(0);
  const [roadCameraResetToken, setRoadCameraResetToken] = useState(0);
  const [roadKachhaEscapeToken, setRoadKachhaEscapeToken] = useState(0);
  const [slopeViewToggleToken, setSlopeViewToggleToken] = useState(0);
  const [winBannerDismissed, setWinBannerDismissed] = useState(false);

  const [simulation, setSimulation] = useState<SimulationState>(() =>
    createSimulationState(DEFAULT_SIMULATION_SEED, heightfield, 1),
  );
  const [audioMuted, setAudioMuted] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [observationOpen, setObservationOpen] = useState(false);
  const observationLogger = useMemo(
    () =>
      new ObservationLogger({
        initialSeed: DEFAULT_SIMULATION_SEED,
        initialMode: 'overview',
      }),
    [],
  );

  const [slopeTelemetry, setSlopeTelemetry] = useState<SlopeWatchTelemetry>({
    elevationMeters: 40.6,
    insideHouse: false,
    hazardStatus: 'safe',
    distanceToFailureZoneMeters: 108,
    distanceToRecommendedShelterMeters: 135,
    recommendedShelterId: 'area-a',
    shelterReached: false,
    caughtByHazard: false,
    vibrationIntensity: 0,
    terrainFootState: 'stable',
    speedMultiplier: 1,
    nearestEventDistanceMeters: 999,
    rumblePan: 0,
  });
  const [roadTelemetry, setRoadTelemetry] = useState<RoadWatchTelemetry>({
    speedKmh: 0,
    elevationMeters: 55.6,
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

  const shellRef = useRef<HTMLElement>(null);
  const audioRef = useRef<ReturnType<typeof createMonsoonAudioController> | null>(null);
  const prevActiveCuesRef = useRef<Set<string>>(new Set());
  const prevLandslidePhaseRef = useRef<LandslidePhase>('monitoring');
  const prevDeadRef = useRef(false);

  const isDead =
    (mode === 'slope-watch' && Boolean(slopeTelemetry.evacuationFailed)) ||
    (mode === 'road-watch' && Boolean(roadTelemetry.roadFailed));

  useEffect(() => {
    if (isDead && !prevDeadRef.current) {
      audioRef.current?.playWastedSound(audioMuted);
    }
    prevDeadRef.current = isDead;
  }, [audioMuted, isDead]);

  useEffect(() => {
    const audio = createMonsoonAudioController();
    audioRef.current = audio;

    // Unlock Web Audio & begin decoding MP3 assets on first user interaction
    const handleFirstInteraction = () => {
      audio.unlock();
    };
    window.addEventListener('pointerdown', handleFirstInteraction, { capture: true, passive: true });
    window.addEventListener('keydown', handleFirstInteraction, { capture: true, passive: true });

    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction, { capture: true });
      window.removeEventListener('keydown', handleFirstInteraction, { capture: true });
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  // Global shortcut (` Backquote) to toggle the Developer Debug panel without needing the mouse
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.code === 'Backquote') {
        e.preventDefault();
        setDebugOpen((open) => !open);
      } else if (e.code === 'KeyO') {
        e.preventDefault();
        setObservationOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Update supplementary rain audio & subtle earth-cracking rumbles from simulation state
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const isPlaying = mode !== 'overview' && !paused;
    audio.update(simulation.rainfall.intensityMmHr, isPlaying, audioMuted);

    const activeIds = new Set<string>();
    for (const evt of simulation.events) {
      if (evt.status === 'active') {
        activeIds.add(evt.id);
        if (
          !prevActiveCuesRef.current.has(evt.id) &&
          (evt.type === 'acoustic-cracking' ||
            evt.type === 'tension-crack' ||
            evt.type === 'ground-bulge') &&
          isPlaying
        ) {
          audio.triggerSubtleRumble(audioMuted);
        }
      }
    }
    prevActiveCuesRef.current = activeIds;

    if (
      prevLandslidePhaseRef.current !== simulation.landslide.phase &&
      (simulation.landslide.phase === 'initial-detachment' ||
        simulation.landslide.phase === 'main-movement') &&
      isPlaying
    ) {
      audio.triggerSubtleRumble(audioMuted);
    }
    prevLandslidePhaseRef.current = simulation.landslide.phase;
  }, [audioMuted, mode, paused, simulation]);

  // Continuous low-frequency directional ground rumble for Slope Watch proximity & instability
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const rumbleActive = mode === 'slope-watch' && !paused;
    audio.updateGroundRumble(
      slopeTelemetry.vibrationIntensity,
      slopeTelemetry.rumblePan,
      rumbleActive,
      audioMuted,
    );
  }, [audioMuted, mode, paused, slopeTelemetry.rumblePan, slopeTelemetry.vibrationIntensity]);

  const selectMode = useCallback(
    (nextMode: ExperienceMode) => {
      audioRef.current?.unlock();
      // Switching modes preserves simulation progress & seed without resetting
      setMode(nextMode);
      setPaused(false);
      setPointerLocked(false);
      setWinBannerDismissed(false);
      setResetToken((n) => n + 1);
      observationLogger.setActiveMode(nextMode);
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    },
    [observationLogger],
  );

  const handleResume = useCallback(() => {
    audioRef.current?.unlock();
    setPaused(false);
  }, []);

  const handleResetPlayer = useCallback(() => {
    observationLogger.notifyPlayerPositionReset();
    setWinBannerDismissed(false);
    setResetToken((n) => n + 1);
    setPaused(false);
  }, [observationLogger]);

  const handleNewSimulationRun = useCallback(
    (seedOverride?: number) => {
      audioRef.current?.unlock();
      audioRef.current?.resetDisasterRun();
      const nextSeed = seedOverride ?? simulation.seed;
      prevActiveCuesRef.current.clear();
      prevLandslidePhaseRef.current = 'monitoring';
      observationLogger.resetForNewRun(nextSeed, mode, 0);
      setSimulation((prev) => createSimulationState(nextSeed, heightfield, prev.timeScale));
      setWinBannerDismissed(false);
      setResetToken((n) => n + 1);
      setPaused(false);
    },
    [heightfield, mode, observationLogger, simulation.seed],
  );

  const handleRandomSimulationRun = useCallback(() => {
    handleNewSimulationRun(pickRandomSimulationSeed(simulation.seed));
  }, [handleNewSimulationRun, simulation.seed]);

  const handleTimeScaleChange = useCallback((scale: number) => {
    setSimulation((prev) => ({ ...prev, timeScale: scale }));
  }, []);

  let modeTitle = 'Overview — Kallubetta Valley';
  let modeControls = 'Drag to orbit · Scroll to zoom · Right-drag to pan';
  if (mode === 'slope-watch') {
    modeTitle = 'Slope Watch — Climber Exploration';
    modeControls =
      'Move mouse to turn · WASD move · Shift sprint · F / Right-Click dash · Space jump · C squat · V view · Esc pause';
  } else if (mode === 'road-watch') {
    modeTitle =
      roadDriveMode === 'assisted'
        ? 'Road Watch — Assisted Driving (W0 → W10)'
        : 'Road Watch — Manual Driving';
    modeControls =
      roadDriveMode === 'assisted'
        ? 'Auto-following highway · E Kachha escape · M Manual · H horn · L lights · C reset cam · Esc pause'
        : 'W/S drive · A/D steer · Shift nitro · Space+A/D drift · E Kachha · H horn · L lights · M Assisted';
  }

  const minimapPlayerX =
    mode === 'road-watch'
      ? (roadTelemetry.vehicleX ?? layout.spawns.roadWatch.x)
      : (slopeTelemetry.playerX ?? layout.spawns.slopeWatch.x);
  const minimapPlayerZ =
    mode === 'road-watch'
      ? (roadTelemetry.vehicleZ ?? layout.spawns.roadWatch.z)
      : (slopeTelemetry.playerZ ?? layout.spawns.slopeWatch.z);
  const minimapHeadingRad =
    mode === 'road-watch'
      ? Math.atan2(
          Math.sin(roadTelemetry.vehicleYaw ?? 0),
          -Math.cos(roadTelemetry.vehicleYaw ?? 0),
        )
      : -(slopeTelemetry.playerYaw ?? -0.88);

  return (
    <main ref={shellRef} className={`app-shell ${mode !== 'overview' ? 'minimap-active' : ''}`}>
      {/* Top-left HUD: mode, controls, shared simulation clock & rainfall summary */}
      <header className="viewport-overlay">
        <h1>TerrainWatch</h1>
        <p className="mode-title">{modeTitle}</p>
        <p className="viewport-hint">{modeControls}</p>
        <p className="sim-hud-line">
          Seed #{simulation.seed} · Sim {formatClock(simulation.elapsedSeconds)}
          {mode === 'overview' || paused ? ' (Paused)' : ''} ·{' '}
          {simulation.landslide.phase !== 'monitoring'
            ? LANDSLIDE_PHASE_LABELS[simulation.landslide.phase]
            : STAGE_LABELS[simulation.stage]}{' '}
          · Rain {simulation.rainfall.intensityMmHr.toFixed(0)} mm/hr (
          {simulation.rainfall.cumulativeMm.toFixed(1)} mm)
        </p>
        {mode === 'slope-watch' && (
          <>
            <p className="telemetry-line">
              Elevation: {slopeTelemetry.elevationMeters.toFixed(1)} m · Footing:{' '}
              {slopeTelemetry.terrainFootState === 'stable'
                ? 'Firm'
                : slopeTelemetry.terrainFootState === 'wet-muddy'
                  ? `Wet Mud (${Math.round(slopeTelemetry.speedMultiplier * 100)}% pace)`
                  : slopeTelemetry.terrainFootState === 'unstable'
                    ? `Unstable Tremor (${Math.round(slopeTelemetry.speedMultiplier * 100)}% pace)`
                    : 'Moving Debris!'}{' '}
              ·{' '}
              {slopeTelemetry.isJumping
                ? 'Jumping'
                : slopeTelemetry.isCrouching
                  ? 'Squatting'
                  : slopeTelemetry.isClimbing
                    ? 'Climbing Slope'
                    : slopeTelemetry.insideHouse
                      ? 'Inside House #2'
                      : pointerLocked
                        ? 'Mouse locked'
                        : 'Move mouse to turn'}
            </p>
            {slopeTelemetry.spatialDangerWarning?.active && !slopeTelemetry.caughtByHazard && (
              <div
                className={`hazard-banner ${
                  slopeTelemetry.spatialDangerWarning.severity === 'danger'
                    ? 'status-danger'
                    : 'status-warn'
                }`}
              >
                <div>{slopeTelemetry.spatialDangerWarning.headline}</div>
                <div className="hazard-subdetail">{slopeTelemetry.spatialDangerWarning.detail}</div>
              </div>
            )}
            {simulation.landslide.phase !== 'monitoring' && (
              <div
                className={`hazard-banner ${
                  slopeTelemetry.shelterReached
                    ? 'status-safe'
                    : slopeTelemetry.caughtByHazard ||
                        slopeTelemetry.hazardStatus === 'sliding' ||
                        slopeTelemetry.evacuationGuidance?.routeStatus === 'entering-flow-path' ||
                        slopeTelemetry.evacuationGuidance?.routeStatus === 'unsafe-valley-stream'
                      ? 'status-danger'
                      : 'status-warn'
                }`}
              >
                <div>
                  {slopeTelemetry.caughtByHazard
                    ? 'Caught in active landslide debris — use Reset Pos to relocate.'
                    : slopeTelemetry.evacuationGuidance
                      ? slopeTelemetry.evacuationGuidance.guidanceTitle
                      : `Evacuate to Validated Higher Ground (${slopeTelemetry.recommendedShelterId.toUpperCase()}, ${slopeTelemetry.distanceToRecommendedShelterMeters} m away).`}
                </div>
                {slopeTelemetry.evacuationGuidance && !slopeTelemetry.caughtByHazard && (
                  <div className="hazard-subdetail">
                    {slopeTelemetry.evacuationGuidance.hazardDirectionHint}{' '}
                    {slopeTelemetry.evacuationGuidance.guidanceDetail}
                  </div>
                )}
              </div>
            )}
          </>
        )}
        {mode === 'slope-watch' && (
          <>
            <span className="mode-divider" />
            <button
              type="button"
              className={`mode-btn ${slopeTelemetry.thirdPersonView !== false ? 'active' : ''}`}
              onClick={() => setSlopeViewToggleToken((n) => n + 1)}
              title="Switch between 3rd-Person Climber Avatar and 1st-Person View (V)"
            >
              {slopeTelemetry.thirdPersonView !== false ? '3rd-Person (V)' : '1st-Person (V)'}
            </button>
          </>
        )}

        {mode === 'road-watch' && (
          <>
            <p className="telemetry-line">
              Mode: {roadTelemetry.kachhaEscapeActive ? 'Kachha Escape (Auto)' : roadDriveMode === 'assisted' ? 'Assisted' : 'Manual'} · Speed:{' '}
              {roadTelemetry.speedKmh} km/h ·{' '}
              {roadTelemetry.onKachhaTrack && roadTelemetry.activeKachhaTrackName
                ? `On Kachha Road: ${roadTelemetry.activeKachhaTrackName}`
                : `Route W0→W10 + Ext: ${roadTelemetry.routeProgressPercent}%`} ·{' '}
              Elev: {roadTelemetry.elevationMeters.toFixed(1)} m
              {roadTelemetry.routeCompleted ? ' · Reached Road End!' : ''}
            </p>
            {(roadTelemetry.bridgeAlertState && roadTelemetry.bridgeAlertState !== 'none') ||
            roadTelemetry.spatialDangerWarning?.active ||
            roadTelemetry.roadCondition !== 'clear' ||
            roadTelemetry.blockedAhead ||
            roadTelemetry.assistedHaltedForHazard ? (
              <p
                className={`hazard-banner ${
                  roadTelemetry.bridgeAlertState && roadTelemetry.bridgeAlertState !== 'none' ||
                  roadTelemetry.assistedHaltedForHazard ||
                  roadTelemetry.blockedAhead ||
                  roadTelemetry.spatialDangerWarning?.severity === 'danger'
                    ? 'status-danger'
                    : 'status-warn'
                }`}
              >
                {roadTelemetry.bridgeAlertState === 'cracking-ahead'
                  ? 'SLOW DOWN — BRIDGE CRACKING IN SLUDGE SURGE AHEAD! Take Kachha Road (Press E or steer M).'
                  : roadTelemetry.bridgeAlertState === 'collapsed-ahead'
                    ? 'BRIDGE COLLAPSED AHEAD — Slow down & divert onto W9 Village Kachha Road (Press E or M)!'
                    : roadTelemetry.assistedHaltedForHazard
                      ? 'Vehicle halted before obstruction — Press E or steer Manual (M) onto Kachha Escape Road.'
                      : roadTelemetry.spatialDangerWarning?.active
                        ? `${roadTelemetry.spatialDangerWarning.headline} — Slow down or take Kachha Road (E / M).`
                        : roadTelemetry.blockedAhead
                          ? `SLOW DOWN: Road blocked ahead (${roadTelemetry.distanceToRoadHazardMeters} m) — Take Kachha Escape Road (E / M).`
                          : roadTelemetry.roadCondition === 'muddy-slick'
                            ? `Muddy slick carriageway ahead (grip ${Math.round(roadTelemetry.tractionFactor * 100)}%) — slow down.`
                            : 'Damaged cracked pavement along roadcut — watch for Kachha Escape turnoff.'}
              </p>
            ) : null}
          </>
        )}
      </header>

      {/* Top-right mode switcher & session controls */}
      <nav className="mode-bar" aria-label="Experience mode selector">
        <button
          type="button"
          className={`mode-btn ${mode === 'overview' ? 'active' : ''}`}
          onClick={() => selectMode('overview')}
        >
          Overview
        </button>
        <button
          type="button"
          className={`mode-btn ${mode === 'slope-watch' ? 'active' : ''}`}
          onClick={() => selectMode('slope-watch')}
        >
          Slope Watch
        </button>
        <button
          type="button"
          className={`mode-btn ${mode === 'road-watch' ? 'active' : ''}`}
          onClick={() => selectMode('road-watch')}
        >
          Road Watch
        </button>

        {mode === 'slope-watch' && (
          <>
            <span className="mode-divider" />
            <button
              type="button"
              className={`mode-btn ${slopeTelemetry.thirdPersonView !== false ? 'active' : ''}`}
              onClick={() => setSlopeViewToggleToken((n) => n + 1)}
              title="Switch between 3rd-Person Climber Avatar and 1st-Person View (V)"
            >
              {slopeTelemetry.thirdPersonView !== false ? '3rd-Person (V)' : '1st-Person (V)'}
            </button>
          </>
        )}

        {mode === 'road-watch' && (
          <>
            <span className="mode-divider" />
            <button
              type="button"
              className={`mode-btn ${roadDriveMode === 'assisted' ? 'active' : ''}`}
              onClick={() =>
                setRoadDriveMode((m) => (m === 'assisted' ? 'manual' : 'assisted'))
              }
            >
              {roadDriveMode === 'assisted' ? 'Assisted' : 'Manual'}
            </button>
            {roadDriveMode === 'assisted' &&
              ASSISTED_SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  className={`mode-btn speed-btn ${assistedSpeedKmh === spd ? 'active' : ''}`}
                  onClick={() => setAssistedSpeedKmh(spd)}
                >
                  {spd} km/h
                </button>
              ))}
            <button
              type="button"
              className={`mode-btn ${roadTelemetry.kachhaEscapeActive || roadTelemetry.onKachhaTrack ? 'active' : ''}`}
              onClick={() => setRoadKachhaEscapeToken((n) => n + 1)}
              title="Divert vehicle smoothly onto the nearest Kachha escape road (E)"
            >
              Take Kachha (E)
            </button>
            <button
              type="button"
              className="mode-btn"
              onClick={() => setRoadCameraResetToken((n) => n + 1)}
            >
              Reset Cam
            </button>
          </>
        )}

        <span className="mode-divider" />
        {mode !== 'overview' && (
          <>
            <button
              type="button"
              className="mode-btn"
              onClick={() => (paused ? handleResume() : setPaused(true))}
            >
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button type="button" className="mode-btn" onClick={handleResetPlayer}>
              Reset Pos
            </button>
          </>
        )}
        <button
          type="button"
          className="mode-btn"
          onClick={() => {
            audioRef.current?.unlock();
            setAudioMuted((m) => !m);
          }}
        >
          {audioMuted ? 'Sound Off' : 'Sound On'}
        </button>
        <button
          type="button"
          className="mode-btn"
          onClick={() => handleNewSimulationRun()}
          title={`Restart current seed #${simulation.seed} from t=0`}
        >
          New Run
        </button>
        <button
          type="button"
          className="mode-btn"
          onClick={handleRandomSimulationRun}
          title="Start a new run with a newly generated random seed"
        >
          Random Seed
        </button>
      </nav>

      {/* GTA-style bottom-left tactical minimap showing danger sign and safe zones */}
      <GtaMinimap
        layout={layout}
        simulation={simulation}
        mode={mode}
        playerX={minimapPlayerX}
        playerZ={minimapPlayerZ}
        headingRad={minimapHeadingRad}
        recommendedShelterId={slopeTelemetry.recommendedShelterId}
        shelterInPlace={slopeTelemetry.evacuationGuidance?.recommendedTarget === 'shelter-in-place'}
        dangerActive={Boolean(
          slopeTelemetry.spatialDangerWarning?.active || roadTelemetry.spatialDangerWarning?.active,
        )}
      />

      {/* Interactive Character & Vehicle Action HUD (Stamina/Dash & Nitro/Drift/Horn/Lights) */}
      {mode === 'slope-watch' && !paused && !slopeTelemetry.evacuationFailed && (
        <aside className="action-hud" aria-label="Character abilities and stamina">
          <div className="action-meter-row">
            <span className="action-meter-label">STAMINA</span>
            <div className="action-meter-track">
              <div
                className={`action-meter-fill stamina-fill ${
                  (slopeTelemetry.stamina ?? 100) < 25 ? 'low' : ''
                }`}
                style={{ width: `${slopeTelemetry.stamina ?? 100}%` }}
              />
            </div>
            <span className="action-meter-val">{slopeTelemetry.stamina ?? 100}%</span>
          </div>
          <div className="action-chips">
            <span className={`action-chip ${slopeTelemetry.isSprinting ? 'active' : ''}`}>
              Shift Sprint
            </span>
            <span className={`action-chip ${slopeTelemetry.isDashing ? 'active-burst' : ''}`}>
              F / R-Click Dash
            </span>
            <span className={`action-chip ${slopeTelemetry.isJumping ? 'active' : ''}`}>
              Space Jump
            </span>
            <span className={`action-chip ${slopeTelemetry.isCrouching ? 'active' : ''}`}>
              C Squat
            </span>
          </div>
        </aside>
      )}

      {mode === 'road-watch' && !paused && !roadTelemetry.roadFailed && (
        <aside className="action-hud" aria-label="Vehicle controls and nitro">
          <div className="action-meter-row">
            <span className="action-meter-label">NITRO</span>
            <div className="action-meter-track">
              <div
                className={`action-meter-fill nitro-fill ${roadTelemetry.isTurbo ? 'boosting' : ''}`}
                style={{ width: `${roadTelemetry.nitro ?? 100}%` }}
              />
            </div>
            <span className="action-meter-val">{roadTelemetry.speedKmh} km/h</span>
          </div>
          <div className="action-chips">
            <span className={`action-chip ${roadTelemetry.isTurbo ? 'active-burst' : ''}`}>
              Shift Nitro
            </span>
            <span className={`action-chip ${roadTelemetry.isDrifting ? 'active-drift' : ''}`}>
              Space+A/D Drift
            </span>
            <span className="action-chip">H Horn</span>
            <span className={`action-chip ${roadTelemetry.highBeams ? 'active' : ''}`}>
              L Lights
            </span>
          </div>
        </aside>
      )}

      {/* Collapsible read-only observation log panel */}
      <ObservationLogPanel
        logger={observationLogger}
        isOpen={observationOpen}
        onToggleOpen={() => setObservationOpen((o) => !o)}
      />

      {/* Collapsible developer-only simulation debug panel */}
      <DebugSimulationPanel
        simulation={simulation}
        mode={mode}
        slopeTelemetry={slopeTelemetry}
        roadTelemetry={roadTelemetry}
        isOpen={debugOpen}
        onToggleOpen={() => setDebugOpen((o) => !o)}
        onApplySeed={handleNewSimulationRun}
        onRandomSeed={handleRandomSimulationRun}
        onTimeScaleChange={handleTimeScaleChange}
      />

      {/* Subtle center reticle during active Slope Watch */}
      {mode === 'slope-watch' && !paused && <div className="crosshair" aria-hidden="true" />}

      {/* Red glowing screen corners during active landslide in Road Watch */}
      {mode === 'road-watch' &&
        !paused &&
        simulation.landslide.phase !== 'monitoring' &&
        !roadTelemetry.roadFailed &&
        !roadTelemetry.altRouteSucceeded && (
          <div
            className={`landslide-corner-glow ${
              roadTelemetry.spatialDangerWarning?.active ||
              roadTelemetry.blockedAhead ||
              (roadTelemetry.bridgeAlertState && roadTelemetry.bridgeAlertState !== 'none')
                ? 'intense'
                : ''
            }`}
            aria-hidden="true"
          />
        )}

      {/* Live Evacuation Compass Arrow & Actionable Alert Pill */}
      {mode === 'slope-watch' && !paused && simulation.landslide.phase !== 'monitoring' && (
        <aside
          className={`evac-guide-pill ${
            slopeTelemetry.shelterReached
              ? 'severity-safe'
              : slopeTelemetry.caughtByHazard ||
                  slopeTelemetry.hazardStatus === 'sliding' ||
                  slopeTelemetry.evacuationGuidance?.routeStatus === 'entering-flow-path' ||
                  slopeTelemetry.evacuationGuidance?.routeStatus === 'unsafe-valley-stream'
                ? 'severity-danger'
                : ''
          }`}
          aria-live="polite"
        >
          <div className="evac-compass" aria-hidden="true">
            {slopeTelemetry.shelterReached ? (
              '✓'
            ) : slopeTelemetry.caughtByHazard ? (
              '!'
            ) : slopeTelemetry.evacuationGuidance?.recommendedTarget === 'shelter-in-place' ? (
              '⌂'
            ) : (
              <svg
                className="evac-arrow-svg"
                viewBox="0 0 24 24"
                fill="none"
                style={{
                  transform: `rotate(${slopeTelemetry.evacuationArrowDeg ?? 0}deg)`,
                }}
              >
                <path
                  d="M12 3L19.5 11.5H14.5V21H9.5V11.5H4.5L12 3Z"
                  fill="currentColor"
                />
              </svg>
            )}
          </div>
          <div className="evac-text-col">
            <div className="evac-action-title">
              {slopeTelemetry.caughtByHazard
                ? "COULDN'T REACH SAFETY — Caught in active debris"
                : slopeTelemetry.shelterReached
                  ? `SAFE GROUND REACHED (${slopeTelemetry.recommendedShelterId.toUpperCase()})`
                  : slopeTelemetry.evacuationGuidance?.recommendedTarget === 'shelter-in-place'
                    ? 'STAY INSIDE HOUSE #2 — Move away from hillside wall'
                    : `${slopeTelemetry.evacuationTimeRemainingSec !== null && slopeTelemetry.evacuationTimeRemainingSec !== undefined ? `[${slopeTelemetry.evacuationTimeRemainingSec}s] ` : ''}${(slopeTelemetry.evacuationTurnLabel ?? 'HEAD TO SAFETY').toUpperCase()} → ${
                        slopeTelemetry.evacuationGuidance?.actionInstruction ??
                        `EVACUATE TO ${slopeTelemetry.recommendedShelterId.toUpperCase()} (${slopeTelemetry.distanceToRecommendedShelterMeters} m)`
                      }`}
            </div>
            <div className="evac-action-sub">
              {slopeTelemetry.caughtByHazard
                ? 'Active slide runout reached your position.'
                : slopeTelemetry.shelterReached
                  ? 'Stay clear of the slope & channels until authorities issue an all-clear.'
                  : slopeTelemetry.evacuationGuidance?.recommendedTarget === 'shelter-in-place'
                    ? 'Outdoor paths cross the active slide/drainage corridor. Shelter beneath sturdy furniture.'
                    : 'Follow the glowing green ground arrows — do not cross muddy gullies or blocked road.'}
            </div>
          </div>
        </aside>
      )}

      {mode === 'road-watch' &&
        !paused &&
        !roadTelemetry.onKachhaTrack &&
        (roadTelemetry.bridgeAlertState !== 'none' ||
          roadTelemetry.assistedHaltedForHazard ||
          roadTelemetry.blockedAhead ||
          roadTelemetry.roadCondition !== 'clear') && (
          <aside
            className={`evac-guide-pill ${
              roadTelemetry.bridgeAlertState === 'cracking-ahead' ||
              roadTelemetry.bridgeAlertState === 'collapsed-ahead' ||
              roadTelemetry.assistedHaltedForHazard ||
              roadTelemetry.blockedAhead
                ? 'severity-danger'
                : ''
            }`}
            aria-live="polite"
          >
            <div className="evac-compass" aria-hidden="true">
              {roadTelemetry.bridgeAlertState === 'collapsed-ahead' ||
              roadTelemetry.bridgeAlertState === 'cracking-ahead' ||
              roadTelemetry.assistedHaltedForHazard ||
              roadTelemetry.blockedAhead
                ? '!'
                : '⚠'}
            </div>
            <div className="evac-text-col">
              <div className="evac-action-title">
                {roadTelemetry.escapeTimeRemainingSec !== null &&
                roadTelemetry.escapeTimeRemainingSec !== undefined
                  ? `[${roadTelemetry.escapeTimeRemainingSec}s] `
                  : ''}
                {roadTelemetry.bridgeAlertState === 'cracking-ahead'
                  ? 'SLOW DOWN — BRIDGE CRACKING IN SLUDGE AHEAD! Take Kachha Road (E)'
                  : roadTelemetry.bridgeAlertState === 'collapsed-ahead'
                    ? 'BRIDGE COLLAPSED AHEAD — Slow down & take W9 Kachha Escape (E / M)'
                    : roadTelemetry.assistedHaltedForHazard
                      ? 'ROAD BLOCKED — Press E for Kachha Escape or steer Manual (M)'
                      : roadTelemetry.blockedAhead
                        ? `SLOW DOWN (${roadTelemetry.distanceToRoadHazardMeters} m) — Take Kachha Road (E / M)`
                        : roadTelemetry.roadCondition === 'muddy-slick'
                          ? 'SLOW DOWN — Mud & water crossing road ahead'
                          : 'CAUTION — Slow down or take nearby Kachha Escape Road (E / M)'}
              </div>
              <div className="evac-action-sub">
                {roadTelemetry.bridgeAlertState && roadTelemetry.bridgeAlertState !== 'none'
                  ? 'Sludge wave undermining Lower-Valley Bridge near settlement. Press E to divert onto Village Kachha Road toward Area B, or switch to Manual (M).'
                  : roadTelemetry.assistedHaltedForHazard
                    ? 'Press E to follow the Kachha escape road or switch to Manual (M) and drive off-road onto the earth track.'
                    : roadTelemetry.blockedAhead
                      ? 'Hold position or press E / steer Manual (M) onto the Pre-Landslide Kachha Escape road.'
                      : 'Reduce speed and watch for the amber Kachha Escape turnoff signs.'}
              </div>
            </div>
          </aside>
        )}

      {/* Congratulations banner once user reaches validated safe ground */}
      {mode === 'slope-watch' &&
        slopeTelemetry.shelterReached &&
        !winBannerDismissed &&
        !slopeTelemetry.evacuationFailed && (
          <section className="victory-overlay" role="dialog" aria-label="Evacuation Succeeded">
            <div className="victory-banner">
              <span className="victory-tag">Congratulations</span>
              <h2>YOU MADE IT!</h2>
              <p>
                You safely reached validated higher ground (
                {slopeTelemetry.recommendedShelterId.toUpperCase()}) away from active debris flows
                and swollen drainage channels. Stay clear of the slide area until cleared by local
                authorities.
              </p>
              <div className="game-over-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => setWinBannerDismissed(true)}
                >
                  Continue Exploring
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => handleNewSimulationRun()}
                >
                  Retry Run (Seed #{simulation.seed})
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => selectMode('overview')}
                >
                  Return to Overview
                </button>
              </div>
            </div>
          </section>
        )}

      {/* GTA-style WASTED failure overlay when trapped in landslide or timed out reaching safety */}
      {mode === 'slope-watch' && slopeTelemetry.evacuationFailed && (
        <section className="game-over-overlay wasted-overlay" role="alertdialog" aria-label="Wasted">
          <div className="wasted-band">
            <div className="wasted-title">WASTED</div>
            <p className="wasted-sub">
              {slopeTelemetry.evacuationFailureReason === 'caught'
                ? 'Caught inside active landslide debris flow. Evacuate laterally as soon as cracks and tree tilting begin.'
                : 'The 45-second evacuation window expired before you reached a validated safe zone (Area A / Area B) or House #2.'}
            </p>
            <div className="game-over-actions">
              <button
                type="button"
                className="primary-btn"
                onClick={() => handleNewSimulationRun()}
              >
                Retry Run (Seed #{simulation.seed})
              </button>
              <button type="button" className="secondary-btn" onClick={handleResetPlayer}>
                Reset Position
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => selectMode('overview')}
              >
                Return to Overview
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Road Watch victory banner when alternate Kachha/extended route safely reaches destination */}
      {mode === 'road-watch' &&
        roadTelemetry.altRouteSucceeded &&
        !winBannerDismissed &&
        !roadTelemetry.roadFailed && (
          <section className="victory-overlay" role="dialog" aria-label="Safe Route Reached">
            <div className="victory-banner">
              <span className="victory-tag">Congratulations</span>
              <h2>MADE IT — CONGRATULATIONS!</h2>
              <p>
                {roadTelemetry.succeededRouteName
                  ? `You diverted onto ${roadTelemetry.succeededRouteName} and safely reached clear ground away from active landslide hazards and collapsed road sections.`
                  : 'You safely navigated the alternate escape route and reached clear ground away from active landslide hazards.'}
              </p>
              <div className="game-over-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => setWinBannerDismissed(true)}
                >
                  Continue Driving
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => handleNewSimulationRun()}
                >
                  Retry Run (Seed #{simulation.seed})
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => selectMode('overview')}
                >
                  Return to Overview
                </button>
              </div>
            </div>
          </section>
        )}

      {/* Road Watch failure banner when jeep is struck/trapped or stalled at blocked highway */}
      {mode === 'road-watch' && roadTelemetry.roadFailed && (
        <section className="game-over-overlay wasted-overlay" role="alertdialog" aria-label="Wasted">
          <div className="wasted-band">
            <div className="wasted-title">WASTED</div>
            <p className="wasted-sub">
              {roadTelemetry.roadFailureReason === 'struck'
                ? 'Your vehicle was struck or trapped inside active landslide debris / collapsed bridge wreckage. Divert early onto a Kachha Escape track.'
                : 'The 40-second escape window expired while stalled at the blocked highway. Press E for Kachha Escape or steer Manual (M) to detour early.'}
            </p>
            <div className="game-over-actions">
              <button
                type="button"
                className="primary-btn"
                onClick={() => handleNewSimulationRun()}
              >
                Retry Run (Seed #{simulation.seed})
              </button>
              <button type="button" className="secondary-btn" onClick={handleResetPlayer}>
                Reset Position
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => selectMode('overview')}
              >
                Return to Overview
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Pause modal overlay */}
      {mode !== 'overview' &&
        paused &&
        !(
          mode === 'slope-watch' &&
          (slopeTelemetry.evacuationFailed ||
            (slopeTelemetry.shelterReached && !winBannerDismissed))
        ) &&
        !(
          mode === 'road-watch' &&
          (roadTelemetry.roadFailed ||
            (roadTelemetry.altRouteSucceeded && !winBannerDismissed))
        ) && (
        <section className="pause-overlay" role="dialog" aria-label="Experience paused">
          <div className="pause-card">
            <h2>{mode === 'slope-watch' ? 'Slope Watch Paused' : 'Road Watch Paused'}</h2>
            <p>{modeControls}</p>
            <div className="pause-actions">
              <button type="button" className="primary-btn" onClick={handleResume}>
                Resume
              </button>
              <button type="button" className="secondary-btn" onClick={handleResetPlayer}>
                Reset Position
              </button>
              {mode === 'slope-watch' && (
          <>
            <span className="mode-divider" />
            <button
              type="button"
              className={`mode-btn ${slopeTelemetry.thirdPersonView !== false ? 'active' : ''}`}
              onClick={() => setSlopeViewToggleToken((n) => n + 1)}
              title="Switch between 3rd-Person Climber Avatar and 1st-Person View (V)"
            >
              {slopeTelemetry.thirdPersonView !== false ? '3rd-Person (V)' : '1st-Person (V)'}
            </button>
          </>
        )}

        {mode === 'road-watch' && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() =>
                    setRoadDriveMode((m) => (m === 'assisted' ? 'manual' : 'assisted'))
                  }
                >
                  Switch to {roadDriveMode === 'assisted' ? 'Manual' : 'Assisted'} Driving
                </button>
              )}
              <button
                type="button"
                className="secondary-btn"
                onClick={() => selectMode('overview')}
              >
                Return to Overview
              </button>
            </div>
          </div>
        </section>
      )}

      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{
          position: [-265, 240, 345],
          fov: 45,
          near: 1,
          far: 2200,
        }}
      >
        <TerrainScene
          layout={layout}
          heightfield={heightfield}
          placements={placements}
          mode={mode}
          paused={paused}
          simulation={simulation}
          audioControllerRef={audioRef}
          audioMuted={audioMuted}
          observationLogger={observationLogger}
          onSimulationTick={setSimulation}
          roadDriveMode={roadDriveMode}
          assistedSpeedKmh={assistedSpeedKmh}
          resetToken={resetToken}
          roadCameraResetToken={roadCameraResetToken}
          roadKachhaEscapeToken={roadKachhaEscapeToken}
          slopeViewToggleToken={slopeViewToggleToken}
          onPauseChange={setPaused}
          onPointerLockChange={setPointerLocked}
          onRoadDriveModeChange={setRoadDriveMode}
          onSlopeTelemetry={setSlopeTelemetry}
          onRoadTelemetry={setRoadTelemetry}
        />
      </Canvas>
    </main>
  );
}

export default App;
