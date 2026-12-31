import { useMemo } from 'react';
import type { WorldLayoutConfig } from '../config/worldLayout';
import { ENTERABLE_HOUSE_ID, SETTLEMENT_HOUSES } from '../environment/settlementLayout';
import type { ExperienceMode } from '../gameplay';
import type { SimulationState } from '../simulation';

export interface GtaMinimapProps {
  readonly layout: WorldLayoutConfig;
  readonly simulation: SimulationState;
  readonly mode: ExperienceMode;
  readonly playerX: number;
  readonly playerZ: number;
  /** Compass heading in radians: 0 = North (-Z), +PI/2 = East (+X). */
  readonly headingRad: number;
  readonly recommendedShelterId?: 'area-a' | 'area-b';
  readonly shelterInPlace?: boolean;
  readonly dangerActive?: boolean;
}

const RADAR_SIZE = 176;
const RADAR_CENTER = RADAR_SIZE / 2;
const RADAR_CLIP_RADIUS = 78;
const RADAR_RIM_ICON_RADIUS = 70;
const RADAR_RANGE_METERS = 140;
const SCALE = RADAR_CLIP_RADIUS / RADAR_RANGE_METERS;

function projectToRadar(
  wx: number,
  wz: number,
  playerX: number,
  playerZ: number,
  headingRad: number,
): { x: number; y: number; distMeters: number } {
  const dx = wx - playerX;
  const dz = wz - playerZ;
  const cosH = Math.cos(headingRad);
  const sinH = Math.sin(headingRad);
  const localRight = dx * cosH + dz * sinH;
  const localAhead = dx * sinH - dz * cosH;
  return {
    x: RADAR_CENTER + localRight * SCALE,
    y: RADAR_CENTER - localAhead * SCALE,
    distMeters: Math.hypot(dx, dz),
  };
}

function clampToRim(x: number, y: number, maxR = RADAR_RIM_ICON_RADIUS): { x: number; y: number; clamped: boolean } {
  const vx = x - RADAR_CENTER;
  const vy = y - RADAR_CENTER;
  const r = Math.hypot(vx, vy);
  if (r <= maxR || r < 1e-4) {
    return { x, y, clamped: false };
  }
  const f = maxR / r;
  return {
    x: RADAR_CENTER + vx * f,
    y: RADAR_CENTER + vy * f,
    clamped: true,
  };
}

function buildPolylinePoints(
  pts: readonly { readonly x: number; readonly z: number }[],
  playerX: number,
  playerZ: number,
  headingRad: number,
): string {
  return pts
    .map((p) => {
      const proj = projectToRadar(p.x, p.z, playerX, playerZ, headingRad);
      return `${proj.x.toFixed(1)},${proj.y.toFixed(1)}`;
    })
    .join(' ');
}

/**
 * GTA-style bottom-left circular radar minimap showing player heading,
 * highway/streams, active landslide danger sign, and validated safe zones.
 */
export function GtaMinimap({
  layout,
  simulation,
  mode,
  playerX,
  playerZ,
  headingRad,
  recommendedShelterId = 'area-a',
  shelterInPlace = false,
  dangerActive = false,
}: GtaMinimapProps) {
  const enterableHouse = useMemo(
    () => SETTLEMENT_HOUSES.find((h) => h.id === ENTERABLE_HOUSE_ID) ?? SETTLEMENT_HOUSES[0],
    [],
  );

  if (mode === 'overview') return null;

  const roadPoints = buildPolylinePoints(layout.road.waypoints, playerX, playerZ, headingRad);
  const extPoints = layout.roadExtension
    ? buildPolylinePoints(layout.roadExtension.waypoints, playerX, playerZ, headingRad)
    : '';

  const streamPolylines = Object.values(layout.streams).map((streamPts) =>
    buildPolylinePoints(streamPts, playerX, playerZ, headingRad),
  );

  // Danger zone & danger sign position
  const fz = simulation.landslide.failureZone;
  const dangerProj = projectToRadar(fz.midX, fz.midZ, playerX, playerZ, headingRad);
  const dangerIconPos = clampToRim(dangerProj.x, dangerProj.y);
  const dangerZoneRadiusPx = Math.max(12, Math.min(34, (fz.halfWidthMeters ?? 22) * SCALE));
  const isLandslideTriggered = simulation.landslide.phase !== 'monitoring' || dangerActive;

  // Safe zones: Area A, Area B, and House #2
  const areaA = layout.candidateAreas[0];
  const areaB = layout.candidateAreas[1];
  const areaAProj = projectToRadar(areaA.center.x, areaA.center.z, playerX, playerZ, headingRad);
  const areaBProj = projectToRadar(areaB.center.x, areaB.center.z, playerX, playerZ, headingRad);
  const houseProj = projectToRadar(enterableHouse.x, enterableHouse.z, playerX, playerZ, headingRad);

  const areaAPos = clampToRim(areaAProj.x, areaAProj.y);
  const areaBPos = clampToRim(areaBProj.x, areaBProj.y);
  const housePos = clampToRim(houseProj.x, houseProj.y);

  // North blip on compass rim (due North = (0, -1) in world)
  const northProj = projectToRadar(playerX, playerZ - 1000, playerX, playerZ, headingRad);
  const northPos = clampToRim(northProj.x, northProj.y, RADAR_CLIP_RADIUS + 4);

  return (
    <aside className="gta-minimap-root" aria-label="Tactical radar minimap">
      <div className={`gta-minimap-frame ${isLandslideTriggered ? 'danger-pulse' : ''}`}>
        <svg
          width={RADAR_SIZE}
          height={RADAR_SIZE}
          viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
          className="gta-minimap-svg"
        >
          <defs>
            <clipPath id="gta-radar-clip">
              <circle cx={RADAR_CENTER} cy={RADAR_CENTER} r={RADAR_CLIP_RADIUS} />
            </clipPath>
            <radialGradient id="gta-radar-bg" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#17241e" />
              <stop offset="75%" stopColor="#0f1814" />
              <stop offset="100%" stopColor="#0a100d" />
            </radialGradient>
            <linearGradient id="gta-fov-grad" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="rgba(165, 243, 212, 0.28)" />
              <stop offset="100%" stopColor="rgba(165, 243, 212, 0)" />
            </linearGradient>
          </defs>

          {/* Radar background */}
          <circle
            cx={RADAR_CENTER}
            cy={RADAR_CENTER}
            r={RADAR_CLIP_RADIUS}
            fill="url(#gta-radar-bg)"
          />

          <g clipPath="url(#gta-radar-clip)">
            {/* Subtle tactical range rings */}
            <circle
              cx={RADAR_CENTER}
              cy={RADAR_CENTER}
              r={RADAR_CLIP_RADIUS * 0.5}
              fill="none"
              stroke="rgba(190, 220, 204, 0.1)"
              strokeWidth="1"
            />
            <line
              x1={RADAR_CENTER}
              y1={RADAR_CENTER - RADAR_CLIP_RADIUS}
              x2={RADAR_CENTER}
              y2={RADAR_CENTER + RADAR_CLIP_RADIUS}
              stroke="rgba(190, 220, 204, 0.08)"
              strokeWidth="1"
            />
            <line
              x1={RADAR_CENTER - RADAR_CLIP_RADIUS}
              y1={RADAR_CENTER}
              x2={RADAR_CENTER + RADAR_CLIP_RADIUS}
              y2={RADAR_CENTER}
              stroke="rgba(190, 220, 204, 0.08)"
              strokeWidth="1"
            />

            {/* Streams / gullies */}
            {streamPolylines.map((pts, idx) => (
              <polyline
                key={idx}
                points={pts}
                fill="none"
                stroke="rgba(72, 168, 214, 0.45)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}

            {/* Highway W0-W10 & extension */}
            <polyline
              points={roadPoints}
              fill="none"
              stroke="rgba(15, 20, 18, 0.85)"
              strokeWidth="5.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <polyline
              points={roadPoints}
              fill="none"
              stroke="#7e8e88"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {extPoints && (
              <polyline
                points={extPoints}
                fill="none"
                stroke="#63726c"
                strokeWidth="2.5"
                strokeDasharray="3 2"
                strokeLinecap="round"
              />
            )}

            {/* Failure zone hazard footprint */}
            <circle
              cx={dangerProj.x}
              cy={dangerProj.y}
              r={dangerZoneRadiusPx}
              fill={isLandslideTriggered ? 'rgba(235, 64, 52, 0.34)' : 'rgba(235, 140, 52, 0.2)'}
              stroke={isLandslideTriggered ? 'rgba(255, 92, 82, 0.85)' : 'rgba(245, 166, 72, 0.6)'}
              strokeWidth="1.4"
              strokeDasharray={isLandslideTriggered ? undefined : '3 2'}
            />

            {/* Player forward FOV cone */}
            <path
              d={`M ${RADAR_CENTER} ${RADAR_CENTER} L ${RADAR_CENTER - 24} ${RADAR_CENTER - 42} A 48 48 0 0 1 ${RADAR_CENTER + 24} ${RADAR_CENTER - 42} Z`}
              fill="url(#gta-fov-grad)"
            />
          </g>

          {/* Outer radar bezel */}
          <circle
            cx={RADAR_CENTER}
            cy={RADAR_CENTER}
            r={RADAR_CLIP_RADIUS}
            fill="none"
            stroke="rgba(220, 236, 228, 0.28)"
            strokeWidth="2"
          />

          {/* Rotating North marker on bezel */}
          <g transform={`translate(${northPos.x}, ${northPos.y})`}>
            <circle r="7.5" fill="#101815" stroke="rgba(230,240,235,0.45)" strokeWidth="1" />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fill="#e8f3ed"
              fontSize="8.5"
              fontWeight="800"
            >
              N
            </text>
          </g>

          {/* Safe Zone: House #2 */}
          <g transform={`translate(${housePos.x}, ${housePos.y})`}>
            {shelterInPlace && (
              <circle r="10.5" fill="none" stroke="#42f59e" strokeWidth="1.5" opacity="0.9" />
            )}
            <circle r="7" fill="#174d33" stroke="#5bf2a5" strokeWidth="1.4" />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fill="#eafff3"
              fontSize="8"
              fontWeight="800"
            >
              H
            </text>
          </g>

          {/* Safe Zone: Area A */}
          <g transform={`translate(${areaAPos.x}, ${areaAPos.y})`}>
            {!shelterInPlace && recommendedShelterId === 'area-a' && (
              <circle r="11" fill="none" stroke="#42f59e" strokeWidth="1.6" opacity="0.95" />
            )}
            <circle r="7.5" fill="#196b42" stroke="#62ffae" strokeWidth="1.5" />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fill="#ffffff"
              fontSize="8.5"
              fontWeight="800"
            >
              A
            </text>
          </g>

          {/* Safe Zone: Area B */}
          <g transform={`translate(${areaBPos.x}, ${areaBPos.y})`}>
            {!shelterInPlace && recommendedShelterId === 'area-b' && (
              <circle r="11" fill="none" stroke="#42f59e" strokeWidth="1.6" opacity="0.95" />
            )}
            <circle r="7.5" fill="#196b42" stroke="#62ffae" strokeWidth="1.5" />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fill="#ffffff"
              fontSize="8.5"
              fontWeight="800"
            >
              B
            </text>
          </g>

          {/* Danger Sign Blip (⚠) */}
          <g transform={`translate(${dangerIconPos.x}, ${dangerIconPos.y})`}>
            <polygon
              points="0,-9 8.5,6.5 -8.5,6.5"
              fill={isLandslideTriggered ? '#e53935' : '#e68a2e'}
              stroke="#fff3e0"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <text
              y="1.5"
              textAnchor="middle"
              dominantBaseline="central"
              fill="#ffffff"
              fontSize="8.5"
              fontWeight="900"
            >
              !
            </text>
          </g>

          {/* Center Player / Vehicle Chevron */}
          <g transform={`translate(${RADAR_CENTER}, ${RADAR_CENTER})`}>
            <polygon
              points="0,-7.5 5.5,6 0,3 -5.5,6"
              fill="#ffffff"
              stroke="#0c1411"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </g>
        </svg>

        <div className="gta-minimap-legend">
          <span className="legend-item legend-danger">▲ Danger</span>
          <span className="legend-item legend-safe">● Safe (A/B/H)</span>
        </div>
      </div>
    </aside>
  );
}
