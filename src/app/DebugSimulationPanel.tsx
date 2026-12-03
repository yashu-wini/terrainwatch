import { useEffect, useState } from 'react';
import type {
  ExperienceMode,
  RoadWatchTelemetry,
  SlopeWatchTelemetry,
} from '../gameplay';
import type { SimulationState } from '../simulation';

export interface DebugSimulationPanelProps {
  readonly simulation: SimulationState;
  readonly mode?: ExperienceMode;
  readonly slopeTelemetry?: SlopeWatchTelemetry;
  readonly roadTelemetry?: RoadWatchTelemetry;
  readonly isOpen: boolean;
  readonly onToggleOpen: () => void;
  readonly onApplySeed: (seed: number) => void;
  readonly onRandomSeed?: () => void;
  readonly onTimeScaleChange: (scale: number) => void;
}

const DEV_TEST_SEEDS = [1042, 2077, 4096] as const;
const TIME_SCALES = [1, 2, 5] as const;

/**
 * Collapsible developer-only verification panel exposing simulation seed,
 * clock, hydrological progression, and Event Director cue records.
 */
export function DebugSimulationPanel({
  simulation,
  mode = 'overview',
  slopeTelemetry,
  roadTelemetry,
  isOpen,
  onToggleOpen,
  onApplySeed,
  onRandomSeed,
  onTimeScaleChange,
}: DebugSimulationPanelProps) {
  const [seedInput, setSeedInput] = useState(String(simulation.seed));

  useEffect(() => {
    setSeedInput(String(simulation.seed));
  }, [simulation.seed]);

  const activeEvents = simulation.events.filter((e) => e.status === 'active');
  const scheduledEvents = simulation.events.filter((e) => e.status === 'scheduled');
  const completedEvents = simulation.events.filter((e) => e.status === 'completed');
  const cancelledEvents = simulation.events.filter((e) => e.status === 'cancelled');

  const ls = simulation.landslide;
  const activeModNames: string[] = [];
  if (ls.activeModules.terrainFailure) activeModNames.push('Terrain');
  if (ls.activeModules.vegetationFailure) activeModNames.push('Veg');
  if (ls.activeModules.debrisMovement) activeModNames.push('Debris');
  if (ls.activeModules.hydrologicalResponse) activeModNames.push('Hydro');
  if (ls.activeModules.roadDamage) activeModNames.push('Road');
  if (ls.activeModules.playerVehicleResponse) activeModNames.push('Resp');

  return (
    <aside className="dev-debug-root" aria-label="Developer simulation debug panel">
      <button
        type="button"
        className="mode-btn dev-debug-toggle"
        onClick={onToggleOpen}
        title="Toggle developer debug panel (` key)"
      >
        {isOpen ? 'Hide Dev Debug (`)' : 'Dev Debug (`)'}
      </button>

      {isOpen && (
        <div className="dev-debug-card">
          <div className="dev-debug-header">
            <strong>Simulation Debug</strong>
            <span className="dev-badge">{simulation.signature}</span>
          </div>

          <div className="dev-grid">
            <span>Seed:</span>
            <span>{simulation.seed}</span>
            <span>Elapsed:</span>
            <span>{simulation.elapsedSeconds.toFixed(1)} s</span>
            <span>Stage:</span>
            <span>{simulation.stage}</span>
            <span>Rain Intensity:</span>
            <span>{simulation.rainfall.intensityMmHr.toFixed(1)} mm/hr</span>
            <span>Cumulative Rain:</span>
            <span>{simulation.rainfall.cumulativeMm.toFixed(1)} mm</span>
            <span>Soil Wetness:</span>
            <span>{(simulation.rainfall.soilWetnessIndex * 100).toFixed(0)}%</span>
            <span>Turbidity / Flow:</span>
            <span>
              {(simulation.rainfall.streamTurbidity * 100).toFixed(0)}% /{' '}
              {simulation.rainfall.streamFlowMultiplier.toFixed(2)}x
            </span>
            <span>Landslide State:</span>
            <span>
              {simulation.landslideTriggered ? 'TRIGGERED' : 'Monitoring'} ({ls.phase})
            </span>
            <span>Active Modules:</span>
            <span>{activeModNames.length > 0 ? activeModNames.join(', ') : 'None'}</span>
            <span>Failure Zone:</span>
            <span>
              Crown ({ls.failureZone.crownX.toFixed(0)}, {ls.failureZone.crownZ.toFixed(0)}) · W=
              {(ls.failureZone.halfWidthMeters * 2).toFixed(0)}m
            </span>
            <span>Slide / Debris:</span>
            <span>
              Scarp {(ls.scarpSeparation * 100).toFixed(0)}% · Mass{' '}
              {(ls.massDisplacement * 100).toFixed(0)}% · Debris{' '}
              {(ls.debrisProgress * 100).toFixed(0)}%
            </span>
            <span>Stream / W4 Ovf:</span>
            <span>
              Gully +{ls.hydrology.mainSlopeGully.waterLevelMeters.toFixed(2)}m · Ovf{' '}
              {(ls.roadDamage.culvertOverflowOnRoad * 100).toFixed(0)}%
            </span>
            <span>Road Obstruction:</span>
            <span>
              {ls.roadDamage.blocked ? 'BLOCKED' : 'Open'} · Crack{' '}
              {(ls.roadDamage.crackIntensity * 100).toFixed(0)}% · Mud{' '}
              {(ls.roadDamage.mudCoverage * 100).toFixed(0)}%
            </span>
            <span>Hazard Proximity:</span>
            <span>
              {mode === 'slope-watch' && slopeTelemetry
                ? `${slopeTelemetry.distanceToFailureZoneMeters}m (${slopeTelemetry.hazardStatus})`
                : mode === 'road-watch' && roadTelemetry
                  ? `${roadTelemetry.distanceToRoadHazardMeters}m (${roadTelemetry.roadCondition})`
                  : `Target Shelter: ${ls.recommendedShelterId.toUpperCase()}`}
            </span>
          </div>

          <div className="dev-controls-row">
            <span className="dev-label">Sim Speed:</span>
            {TIME_SCALES.map((scale) => (
              <button
                key={scale}
                type="button"
                className={`mode-btn speed-btn ${simulation.timeScale === scale ? 'active' : ''}`}
                onClick={() => onTimeScaleChange(scale)}
              >
                {scale}x
              </button>
            ))}
          </div>

          <div className="dev-controls-row">
            <span className="dev-label">Test Seed:</span>
            <input
              type="number"
              className="dev-seed-input"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value)}
            />
            <button
              type="button"
              className="mode-btn speed-btn"
              onClick={() => {
                const parsed = Number.parseInt(seedInput, 10);
                if (Number.isFinite(parsed)) onApplySeed(parsed);
              }}
            >
              Apply
            </button>
            {DEV_TEST_SEEDS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`mode-btn speed-btn ${simulation.seed === preset ? 'active' : ''}`}
                onClick={() => {
                  setSeedInput(String(preset));
                  onApplySeed(preset);
                }}
              >
                #{preset}
              </button>
            ))}
            {onRandomSeed && (
              <button
                type="button"
                className="mode-btn speed-btn"
                onClick={onRandomSeed}
              >
                Random
              </button>
            )}
          </div>

          <div className="dev-events-summary">
            Active: {activeEvents.length} · Scheduled: {scheduledEvents.length} · Completed:{' '}
            {completedEvents.length} · Cancelled: {cancelledEvents.length}
          </div>

          <div className="dev-events-list">
            {simulation.events.map((evt) => (
              <div key={evt.id} className={`dev-event-item status-${evt.status}`}>
                <div className="dev-event-top">
                  <span className="dev-event-status">{evt.status}</span>
                  <span className="dev-event-title">{evt.title}</span>
                </div>
                <div className="dev-event-meta">
                  t={evt.scheduledTimeSec.toFixed(0)}s · p={(evt.progress * 100).toFixed(0)}% · (
                  {evt.location.x.toFixed(0)}, {evt.location.y.toFixed(0)},{' '}
                  {evt.location.z.toFixed(0)})
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
