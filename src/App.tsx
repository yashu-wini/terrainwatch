import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { DebugSimulationPanel } from './app/DebugSimulationPanel';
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
  const [roadDriveMode, setRoadDriveMode] = useState<RoadDriveMode>('assisted');
  const [assistedSpeedKmh, setAssistedSpeedKmh] = useState<number>(20);
  const [resetToken, setResetToken] = useState(0);
  const [roadCameraResetToken, setRoadCameraResetToken] = useState(0);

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
  });

  const shellRef = useRef<HTMLElement>(null);
  const audioRef = useRef<ReturnType<typeof createMonsoonAudioController> | null>(null);
  const prevActiveCuesRef = useRef<Set<string>>(new Set());
  const prevLandslidePhaseRef = useRef<LandslidePhase>('monitoring');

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
    if (mode === 'slope-watch') {
      const canvas = shellRef.current?.querySelector('canvas');
      canvas?.requestPointerLock?.();
    }
  }, [mode]);

  const handleResetPlayer = useCallback(() => {
    observationLogger.notifyPlayerPositionReset();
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
    modeTitle = 'Slope Watch — On-Foot Exploration';
    modeControls =
      'Click view to lock mouse · WASD move · Shift brisk walk · Enter House #2 doorway · Esc pause';
  } else if (mode === 'road-watch') {
    modeTitle =
      roadDriveMode === 'assisted'
        ? 'Road Watch — Assisted Driving (W0 → W10)'
        : 'Road Watch — Manual Driving';
    modeControls =
      roadDriveMode === 'assisted'
        ? 'Auto-following W0–W10 · M switch to Manual · C reset camera · Space/P pause'
        : 'W accelerate · S brake/reverse · A/D steer · Space handbrake · M Assisted · C reset cam';
  }

  return (
    <main ref={shellRef} className="app-shell">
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
              {slopeTelemetry.insideHouse
                ? 'Inside House #2'
                : pointerLocked
                  ? 'Mouse locked'
                  : 'Click viewport to lock mouse'}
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
        {mode === 'road-watch' && (
          <>
            <p className="telemetry-line">
              Mode: {roadDriveMode === 'assisted' ? 'Assisted' : 'Manual'} · Speed:{' '}
              {roadTelemetry.speedKmh} km/h · Route W0→W10: {roadTelemetry.routeProgressPercent}% ·
              Elev: {roadTelemetry.elevationMeters.toFixed(1)} m
              {roadTelemetry.routeCompleted ? ' · Reached W10!' : ''}
            </p>
            {(roadTelemetry.spatialDangerWarning?.active ||
              roadTelemetry.roadCondition !== 'clear' ||
              roadTelemetry.blockedAhead ||
              roadTelemetry.assistedHaltedForHazard) && (
              <p
                className={`hazard-banner ${
                  roadTelemetry.assistedHaltedForHazard ||
                  roadTelemetry.blockedAhead ||
                  roadTelemetry.spatialDangerWarning?.severity === 'danger'
                    ? 'status-danger'
                    : 'status-warn'
                }`}
              >
                {roadTelemetry.assistedHaltedForHazard
                  ? 'Assisted Driving halted safely ahead of road debris & fallen trees.'
                  : roadTelemetry.spatialDangerWarning?.active
                    ? `${roadTelemetry.spatialDangerWarning.headline} — ${roadTelemetry.spatialDangerWarning.detail}`
                    : roadTelemetry.blockedAhead
                      ? `Road blocked ahead (${roadTelemetry.distanceToRoadHazardMeters} m) — stop and avoid crossing debris.`
                      : roadTelemetry.roadCondition === 'muddy-slick'
                        ? `Muddy slick carriageway ahead (grip ${Math.round(roadTelemetry.tractionFactor * 100)}%) — drive cautiously.`
                        : 'Damaged cracked pavement along the roadcut.'}
              </p>
            )}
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
                ? 'CAUGHT IN DEBRIS — Press Reset Pos to relocate safely'
                : slopeTelemetry.shelterReached
                  ? `SAFE GROUND REACHED (${slopeTelemetry.recommendedShelterId.toUpperCase()})`
                  : slopeTelemetry.evacuationGuidance?.recommendedTarget === 'shelter-in-place'
                    ? 'STAY INSIDE HOUSE #2 — Move away from hillside wall'
                    : `${(slopeTelemetry.evacuationTurnLabel ?? 'HEAD TO SAFETY').toUpperCase()} → ${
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
        (roadTelemetry.assistedHaltedForHazard ||
          roadTelemetry.blockedAhead ||
          roadTelemetry.roadCondition !== 'clear') && (
          <aside
            className={`evac-guide-pill ${
              roadTelemetry.assistedHaltedForHazard || roadTelemetry.blockedAhead
                ? 'severity-danger'
                : ''
            }`}
            aria-live="polite"
          >
            <div className="evac-compass" aria-hidden="true">
              {roadTelemetry.assistedHaltedForHazard || roadTelemetry.blockedAhead ? '!' : '⚠'}
            </div>
            <div className="evac-text-col">
              <div className="evac-action-title">
                {roadTelemetry.assistedHaltedForHazard
                  ? 'VEHICLE HALTED — Road blocked by landslide debris ahead'
                  : roadTelemetry.blockedAhead
                    ? `STOP NOW — Road blocked ${roadTelemetry.distanceToRoadHazardMeters} m ahead`
                    : roadTelemetry.roadCondition === 'muddy-slick'
                      ? 'SLOW DOWN — Mud & water crossing road ahead'
                      : 'CAUTION — Cracked & unstable pavement ahead'}
              </div>
              <div className="evac-action-sub">
                {roadTelemetry.assistedHaltedForHazard
                  ? 'Do not force passage through debris. Switch to Manual (M) and reverse (S) if needed.'
                  : roadTelemetry.blockedAhead
                    ? 'Hold position or reverse (S) away from the roadcut bank — never drive into moving debris.'
                    : 'Reduce speed and watch the upslope cut face for falling boulders or trees.'}
              </div>
            </div>
          </aside>
        )}

      {/* Pause modal overlay */}
      {mode !== 'overview' && paused && (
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
