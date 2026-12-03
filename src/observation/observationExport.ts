import type { ObservationLogSnapshot } from './observationTypes';

function csvCell(value: string | number | boolean | undefined): string {
  if (value === undefined) return '';
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Formats the combined observation log (User Movement Log + Disaster Event Log)
 * as RFC-4180 CSV with simulation seed and active mode metadata for Excel analysis.
 */
export function formatObservationLogCsv(snapshot: ObservationLogSnapshot): string {
  const header = [
    'recordType',
    'entryId',
    'runId',
    'seed',
    'activeMode',
    'entryMode',
    'simElapsedSec',
    'recordedAtIso',
    'nameOrState',
    'statusOrDriveMode',
    'x',
    'y',
    'z',
    'startX',
    'startY',
    'startZ',
    'endX',
    'endY',
    'endZ',
    'distanceTraveledMeters',
    'routeDistanceMeters',
    'speedKmh',
    'terrainFootState',
    'speedMultiplier',
    'rumbleIntensity',
    'nearestEventDistanceMeters',
    'recommendedEvacuationTarget',
    'routeSafetyStatus',
    'metricsJson',
    'details',
  ].join(',');

  const rows: string[] = [header];

  for (const m of snapshot.movementEntries) {
    rows.push(
      [
        'movement',
        m.id,
        m.runId,
        m.seed,
        snapshot.activeMode,
        m.mode,
        m.simElapsedSec,
        m.recordedAtIso,
        m.movementState,
        m.driveMode ?? '',
        m.x,
        m.y,
        m.z,
        '',
        '',
        '',
        '',
        '',
        '',
        m.distanceTraveledMeters,
        m.routeDistanceMeters ?? '',
        m.speedKmh ?? '',
        m.terrainFootState ?? '',
        m.speedMultiplier ?? '',
        m.rumbleIntensity ?? '',
        m.nearestEventDistanceMeters ?? '',
        m.recommendedEvacuationTarget ?? '',
        m.routeSafetyStatus ?? '',
        '',
        m.details,
      ]
        .map(csvCell)
        .join(','),
    );
  }

  for (const d of snapshot.disasterEntries) {
    rows.push(
      [
        'disaster_event',
        d.id,
        d.runId,
        d.seed,
        snapshot.activeMode,
        '',
        d.simElapsedSec,
        d.recordedAtIso,
        d.eventName,
        d.status,
        d.x,
        d.y,
        d.z,
        d.startLocation?.x ?? '',
        d.startLocation?.y ?? '',
        d.startLocation?.z ?? '',
        d.endLocation?.x ?? '',
        d.endLocation?.y ?? '',
        d.endLocation?.z ?? '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        JSON.stringify(d.metrics),
        d.details,
      ]
        .map(csvCell)
        .join(','),
    );
  }

  return rows.join('\r\n');
}

/**
 * Formats the observation snapshot as pretty-printed structured JSON
 * preserving simulation seed, active mode, movement entries, and disaster events.
 */
export function formatObservationLogJson(snapshot: ObservationLogSnapshot): string {
  return JSON.stringify(
    {
      exportedAtIso: new Date().toISOString(),
      runId: snapshot.runId,
      seed: snapshot.seed,
      activeMode: snapshot.activeMode,
      runStartedAtIso: snapshot.runStartedAtIso,
      counts: {
        movementEntries: snapshot.movementEntries.length,
        disasterEntries: snapshot.disasterEntries.length,
      },
      userMovementLog: snapshot.movementEntries,
      disasterEventLog: snapshot.disasterEntries,
    },
    null,
    2,
  );
}

/**
 * Formats the observation log snapshot as a human-readable GitHub-flavored Markdown
 * report (`log.md`) with seed/mode metadata and coordinate tables.
 */
export function formatObservationLogMarkdown(snapshot: ObservationLogSnapshot): string {
  const lines: string[] = [
    `# TerrainWatch Observation Log`,
    ``,
    `- **Run ID:** \`#${snapshot.runId}\``,
    `- **Simulation Seed:** \`${snapshot.seed}\``,
    `- **Active Mode:** \`${snapshot.activeMode}\``,
    `- **Run Started (ISO):** \`${snapshot.runStartedAtIso}\``,
    `- **Exported (ISO):** \`${new Date().toISOString()}\``,
    `- **Movement Entries:** ${snapshot.movementEntries.length}`,
    `- **Disaster Event Entries:** ${snapshot.disasterEntries.length}`,
    ``,
    `## 1. User Movement Log`,
    ``,
  ];

  if (snapshot.movementEntries.length === 0) {
    lines.push(`_No user movement recorded in this run._`, ``);
  } else {
    lines.push(
      `| Time (s) | Mode | State | Drive | Speed (km/h) | Dist (m) | Route (m) | Terrain | Nearest Cue (m) | Evac Target / Route | X | Y | Z | Details |`,
      `|---:|---|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|`,
    );
    for (const m of snapshot.movementEntries) {
      const evacCol = m.recommendedEvacuationTarget
        ? `${m.recommendedEvacuationTarget} (${m.routeSafetyStatus ?? '-'})`
        : '-';
      lines.push(
        `| ${m.simElapsedSec.toFixed(2)} | ${m.mode} | ${m.movementState} | ${m.driveMode ?? '-'} | ${m.speedKmh ?? '-'} | ${m.distanceTraveledMeters.toFixed(1)} | ${m.routeDistanceMeters !== undefined ? m.routeDistanceMeters.toFixed(1) : '-'} | ${m.terrainFootState ?? '-'} | ${m.nearestEventDistanceMeters !== undefined ? m.nearestEventDistanceMeters.toFixed(1) : '-'} | ${evacCol} | ${m.x.toFixed(2)} | ${m.y.toFixed(2)} | ${m.z.toFixed(2)} | ${m.details.replace(/\|/g, '/')} |`,
      );
    }
    lines.push(``);
  }

  lines.push(`## 2. Disaster Event Log`, ``);

  if (snapshot.disasterEntries.length === 0) {
    lines.push(`_No disaster events recorded in this run._`, ``);
  } else {
    lines.push(
      `| Time (s) | Category | Event | Status | Runtime X | Runtime Y | Runtime Z | Start -> End XZ | Details |`,
      `|---:|---|---|---|---|---:|---:|---:|---|---|`,
    );
    for (const d of snapshot.disasterEntries) {
      const pathStr =
        d.startLocation && d.endLocation
          ? `(${d.startLocation.x.toFixed(1)}, ${d.startLocation.z.toFixed(1)}) -> (${d.endLocation.x.toFixed(1)}, ${d.endLocation.z.toFixed(1)})`
          : '-';
      lines.push(
        `| ${d.simElapsedSec.toFixed(2)} | ${d.category} | ${d.eventName.replace(/\|/g, '/')} | ${d.status} | ${d.x.toFixed(2)} | ${d.y.toFixed(2)} | ${d.z.toFixed(2)} | ${pathStr} | ${d.details.replace(/\|/g, '/')} |`,
      );
    }
    lines.push(``);
  }

  return lines.join('\n');
}

/**
 * Triggers a strictly local browser file download with zero external network calls.
 */
export function downloadObservationFile(
  filename: string,
  content: string,
  mimeType: string,
): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
