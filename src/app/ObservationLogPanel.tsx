import { useState, useSyncExternalStore } from 'react';
import {
  downloadObservationFile,
  formatObservationLogCsv,
  formatObservationLogJson,
  formatObservationLogMarkdown,
  type ObservationLogger,
} from '../observation';

export interface ObservationLogPanelProps {
  readonly logger: ObservationLogger;
  readonly isOpen: boolean;
  readonly onToggleOpen: () => void;
}

type LogTab = 'movement' | 'disaster';

function formatSimTime(sec: number): string {
  const whole = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(whole / 60)).padStart(2, '0');
  const s = String(whole % 60).padStart(2, '0');
  return `${m}:${s} (${sec.toFixed(1)}s)`;
}

/**
 * Small, collapsible, read-only Observation Log panel displaying User Movement Log
 * and Disaster Event Log entries with local CSV / JSON export.
 */
export function ObservationLogPanel({
  logger,
  isOpen,
  onToggleOpen,
}: ObservationLogPanelProps) {
  const [activeTab, setActiveTab] = useState<LogTab>('movement');
  const snapshot = useSyncExternalStore(logger.subscribe, logger.getSnapshot);

  const movementCount = snapshot.movementEntries.length;
  const disasterCount = snapshot.disasterEntries.length;

  const handleExportCsv = () => {
    const csv = formatObservationLogCsv(snapshot);
    downloadObservationFile(
      `terrainwatch-obs-run${snapshot.runId}-seed${snapshot.seed}.csv`,
      csv,
      'text/csv;charset=utf-8;',
    );
  };

  const handleExportJson = () => {
    const json = formatObservationLogJson(snapshot);
    downloadObservationFile(
      `terrainwatch-obs-run${snapshot.runId}-seed${snapshot.seed}.json`,
      json,
      'application/json;charset=utf-8;',
    );
  };

  const handleExportMd = () => {
    const md = formatObservationLogMarkdown(snapshot);
    downloadObservationFile(
      `terrainwatch-obs-run${snapshot.runId}-seed${snapshot.seed}.md`,
      md,
      'text/markdown;charset=utf-8;',
    );
  };

  const recentMovement = snapshot.movementEntries.slice().reverse();
  const recentDisasters = snapshot.disasterEntries.slice().reverse();

  return (
    <aside className="obs-log-root" aria-label="Read-only observation log panel">
      {isOpen && (
        <div className="obs-log-card">
          <div className="obs-log-header">
            <div>
              <strong>Observation Log</strong>
              <span className="obs-meta-sub">
                Run #{snapshot.runId} · Seed #{snapshot.seed} · {snapshot.activeMode}
              </span>
            </div>
            <div className="obs-export-actions">
              <button
                type="button"
                className="mode-btn speed-btn"
                onClick={handleExportCsv}
                disabled={movementCount === 0 && disasterCount === 0}
                title="Download CSV for Excel analysis"
              >
                Export CSV
              </button>
              <button
                type="button"
                className="mode-btn speed-btn"
                onClick={handleExportJson}
                disabled={movementCount === 0 && disasterCount === 0}
                title="Download structured JSON log"
              >
                Export JSON
              </button>
              <button
                type="button"
                className="mode-btn speed-btn"
                onClick={handleExportMd}
                disabled={movementCount === 0 && disasterCount === 0}
                title="Download Markdown log (log.md)"
              >
                Export MD
              </button>
            </div>
          </div>

          <div className="obs-tabs" role="tablist" aria-label="Observation log categories">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'movement'}
              className={`mode-btn speed-btn ${activeTab === 'movement' ? 'active' : ''}`}
              onClick={() => setActiveTab('movement')}
            >
              User Movement ({movementCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'disaster'}
              className={`mode-btn speed-btn ${activeTab === 'disaster' ? 'active' : ''}`}
              onClick={() => setActiveTab('disaster')}
            >
              Disaster Events ({disasterCount})
            </button>
          </div>

          <div className="obs-entries-list">
            {activeTab === 'movement' ? (
              recentMovement.length === 0 ? (
                <p className="obs-empty">
                  Switch to Slope Watch or Road Watch to record player/vehicle movement.
                </p>
              ) : (
                recentMovement.map((entry) => (
                  <div key={entry.id} className="obs-entry-item obs-type-movement">
                    <div className="obs-entry-top">
                      <span className="obs-entry-time">{formatSimTime(entry.simElapsedSec)}</span>
                      <span className="obs-entry-title">{entry.details}</span>
                    </div>
                    <div className="obs-entry-coords">
                      Pos ({entry.x.toFixed(1)}, {entry.y.toFixed(1)}, {entry.z.toFixed(1)}) · Dist{' '}
                      {entry.distanceTraveledMeters.toFixed(1)} m
                      {entry.nearestEventDistanceMeters !== undefined
                        ? ` · Cue ${entry.nearestEventDistanceMeters.toFixed(1)} m`
                        : ''}
                    </div>
                  </div>
                ))
              )
            ) : recentDisasters.length === 0 ? (
              <p className="obs-empty">
                Disaster and cue events will appear here as simulation time progresses.
              </p>
            ) : (
              recentDisasters.map((entry) => (
                <div key={entry.id} className="obs-entry-item obs-type-disaster">
                  <div className="obs-entry-top">
                    <span className="obs-entry-time">{formatSimTime(entry.simElapsedSec)}</span>
                    <span className="obs-entry-title">
                      {entry.eventName} [{entry.status}]
                    </span>
                  </div>
                  <div className="obs-entry-coords">
                    Pos ({entry.x.toFixed(1)}, {entry.y.toFixed(1)}, {entry.z.toFixed(1)})
                    {entry.startLocation && entry.endLocation
                      ? ` · Path (${entry.startLocation.x.toFixed(0)}, ${entry.startLocation.z.toFixed(0)}) → (${entry.endLocation.x.toFixed(0)}, ${entry.endLocation.z.toFixed(0)})`
                      : ''}
                  </div>
                  <div className="obs-entry-detail">{entry.details}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        className="mode-btn obs-log-toggle"
        onClick={onToggleOpen}
        title="Toggle read-only Observation Log (O key)"
      >
        {isOpen
          ? `Hide Obs Log (O) · ${movementCount + disasterCount}`
          : `Obs Log (O) · ${movementCount + disasterCount}`}
      </button>
    </aside>
  );
}
