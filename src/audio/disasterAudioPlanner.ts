import type { SimulationEvent, SimulationState } from '../simulation';
import { clamp, lerp } from '../terrain/mathHelpers';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';

export type DisasterAudioAssetId = 'tree-break' | 'boulders-moving' | 'mud-sluge';

/**
 * Exact audio filenames located in the project root.
 * Imported via Vite `?url` in `monsoonAudio.ts` so they remain untouched in root.
 */
export const DISASTER_AUDIO_FILENAMES: Record<DisasterAudioAssetId, string> = {
  'tree-break': 'tree-break.mp3',
  'boulders-moving': 'boulders_moving.mp3',
  'mud-sluge': 'mud-sluge.mp3',
};

export interface DesiredDisasterSound {
  /** Stable per-run key so active events trigger once without overlapping duplicates. */
  readonly key: string;
  readonly assetId: DisasterAudioAssetId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly gain: number;
  readonly loop: boolean;
  readonly refDistance: number;
  readonly maxDistance: number;
  readonly rolloffFactor: number;
  readonly sourceLabel: string;
}

function interpolateCueLocation(
  evt: SimulationEvent,
  t: number,
  heightfield: TerrainHeightfield,
): { x: number; y: number; z: number } {
  const frac = clamp(t, 0, 1);
  if (!evt.secondaryLocation) {
    return {
      x: evt.location.x,
      y: Math.max(evt.location.y, sampleTerrainHeight(heightfield, evt.location.x, evt.location.z)),
      z: evt.location.z,
    };
  }
  const x = lerp(evt.location.x, evt.secondaryLocation.x, frac);
  const z = lerp(evt.location.z, evt.secondaryLocation.z, frac);
  const y = Math.max(
    lerp(evt.location.y, evt.secondaryLocation.y, frac),
    sampleTerrainHeight(heightfield, x, z),
  );
  return { x, y, z };
}

/**
 * Maps live simulation beats and landslide progression (already spatially adapted
 * for Slope Watch or Road Watch) to the three existing disaster audio cues.
 *
 * Keeps at most one continuous stream per looping asset (`boulders-moving`, `mud-sluge`)
 * while updating its 3D source position as debris/sludge moves downslope.
 */
export function evaluateDesiredDisasterAudioCues(
  simulation: SimulationState,
  heightfield: TerrainHeightfield,
): DesiredDisasterSound[] {
  const desired: DesiredDisasterSound[] = [];
  const ls = simulation.landslide;
  const zone = ls.failureZone;

  let activeTreeKey: string | null = null;
  let desiredBoulderCue: DesiredDisasterSound | null = null;
  let desiredMudCue: DesiredDisasterSound | null = null;

  const bf = ls.bridgeFailure;
  const bridgeCollapsedDownstream = bf?.status === 'collapsed';

  // 1. Seed-scheduled 4-beat cues (already localized ahead of the player/vehicle)
  for (const evt of simulation.events) {
    if (evt.status !== 'active') continue;

    // Tree falling / tilting beat -> tree-break.mp3 (suppressed near collapsed bridge)
    if (evt.beatKind === 'tree-fall' || evt.type === 'tilting-tree') {
      if (bridgeCollapsedDownstream && evt.location.z > 80) continue;
      if (evt.progress >= 0.12 && !activeTreeKey) {
        const treeY = Math.max(evt.location.y, sampleTerrainHeight(heightfield, evt.location.x, evt.location.z));
        activeTreeKey = `beat:${evt.id}:tree-break`;
        desired.push({
          key: activeTreeKey,
          assetId: 'tree-break',
          x: evt.location.x,
          y: treeY + 1.5,
          z: evt.location.z,
          gain: clamp(0.78 + evt.intensity * 0.22, 0.72, 1.0),
          loop: false,
          refDistance: 22,
          maxDistance: 220,
          rolloffFactor: 0.65,
          sourceLabel: evt.title,
        });
      }
      continue;
    }

    // Moving rockfall / roadside debris beats -> boulders_moving.mp3 at debris path
    const isBoulderBeat =
      evt.type === 'small-rockfall' || evt.type === 'roadside-debris';
    if (isBoulderBeat && evt.progress >= 0.08 && evt.progress < 0.94) {
      const pos = interpolateCueLocation(evt, clamp((evt.progress - 0.15) * 1.15, 0, 1), heightfield);
      const gain = clamp(0.66 + evt.intensity * 0.24, 0.6, 0.94);
      if (!desiredBoulderCue || gain > desiredBoulderCue.gain) {
        desiredBoulderCue = {
          key: 'channel:boulders-moving',
          assetId: 'boulders-moving',
          x: pos.x,
          y: pos.y + 0.6,
          z: pos.z,
          gain,
          loop: true,
          refDistance: 24,
          maxDistance: 240,
          rolloffFactor: 0.62,
          sourceLabel: evt.title,
        };
      }
      continue;
    }

    // Localized mud-sludge runoff / accumulation beats -> mud-sluge.mp3
    const isMudCue =
      evt.type === 'mud-accumulation' ||
      evt.type === 'road-water-crossing' ||
      (evt.beatKind === 'rockfall-debris' &&
        (evt.type === 'surface-runoff-rill' || evt.type === 'slope-seepage'));
    if (isMudCue && evt.progress >= 0.1 && evt.progress < 0.94) {
      const pos = interpolateCueLocation(evt, clamp(evt.progress * 0.8, 0, 1), heightfield);
      const gain =
        evt.type === 'mud-accumulation' || evt.type === 'road-water-crossing'
          ? 0.68
          : 0.56;
      if (!desiredMudCue || gain > desiredMudCue.gain) {
        desiredMudCue = {
          key: 'channel:mud-sluge',
          assetId: 'mud-sluge',
          x: pos.x,
          y: pos.y + 0.4,
          z: pos.z,
          gain,
          loop: true,
          refDistance: 24,
          maxDistance: 240,
          rolloffFactor: 0.62,
          sourceLabel: evt.title,
        };
      }
    }
  }

  // 2. Main landslide failure / mudslide mass (higher priority than localized mud cues)
  const mainBeatActive = simulation.events.some(
    (e) => e.beatKind === 'main-landslide' && e.status === 'active' && e.progress < 0.97,
  );
  const mainFailureSliding =
    ls.phase === 'initial-detachment' ||
    ls.phase === 'main-movement' ||
    ls.phase === 'debris-flow-propagation' ||
    (ls.phase === 'road-drainage-consequences' && ls.aftermathSettled < 0.4);

  if (mainBeatActive || mainFailureSliding) {
    const slideFrac = clamp(ls.massDisplacement * 0.8, 0, 1);
    const slideX = lerp(zone.midX, zone.toeX, slideFrac);
    const slideZ = lerp(zone.midZ, zone.toeZ, slideFrac);
    const slideY = sampleTerrainHeight(heightfield, slideX, slideZ) + 1.2;
    const surgeFactor = mainFailureSliding
      ? clamp(0.68 + ls.massDisplacement * 0.28 + (ls.phase === 'main-movement' ? 0.1 : 0), 0.68, 1.0)
      : 0.72;

    desiredMudCue = {
      key: 'channel:mud-sluge',
      assetId: 'mud-sluge',
      x: slideX,
      y: slideY,
      z: slideZ,
      gain: surgeFactor,
      loop: true,
      refDistance: 44,
      maxDistance: 360,
      rolloffFactor: 0.45,
      sourceLabel: 'Main Slope Landslide & Mudslide',
    };
  }

  // 3. Major moving boulders in DebrisMovementModule during slide / debris flow
  const hasActiveRoadBoulderBeat = simulation.events.some(
    (e) =>
      e.roadRouteMeters !== undefined &&
      e.status === 'active' &&
      (e.type === 'roadside-debris' || e.type === 'small-rockfall'),
  );
  const majorBouldersMoving =
    ls.activeModules.debrisMovement &&
    ls.debrisProgress >= 0.04 &&
    ls.debrisProgress < 0.94 &&
    ls.phase !== 'stabilization-aftermath';

  if (majorBouldersMoving && (!desiredBoulderCue || !hasActiveRoadBoulderBeat)) {
    const boulderFrac = clamp(ls.debrisProgress, 0, 1);
    const bx = lerp(zone.crownX, zone.toeX, boulderFrac);
    const bz = lerp(zone.crownZ, zone.toeZ, boulderFrac);
    const by = sampleTerrainHeight(heightfield, bx, bz) + 0.8;
    const debrisGain = clamp(0.74 + Math.sin(clamp(boulderFrac, 0, 1) * Math.PI) * 0.22, 0.7, 0.96);

    desiredBoulderCue = {
      key: 'channel:boulders-moving',
      assetId: 'boulders-moving',
      x: bx,
      y: by,
      z: bz,
      gain: debrisGain,
      loop: true,
      refDistance: 36,
      maxDistance: 320,
      rolloffFactor: 0.48,
      sourceLabel: 'Moving Landslide Boulders & Debris',
    };
  }

  // 4. Slope vegetation uprooting & roadside timber failure -> tree-break.mp3
  if (ls.activeModules.vegetationFailure && ls.massDisplacement >= 0.14 && !activeTreeKey) {
    const sy = sampleTerrainHeight(heightfield, zone.midX, zone.midZ) + 1.8;
    desired.push({
      key: 'module:slope-tree-break',
      assetId: 'tree-break',
      x: zone.midX,
      y: sy,
      z: zone.midZ,
      gain: 0.88,
      loop: false,
      refDistance: 36,
      maxDistance: 320,
      rolloffFactor: 0.5,
      sourceLabel: 'Slope Tree Uprooting',
    });
  }

  if (ls.roadDamage.fallenTreeObstruction >= 0.08 && !activeTreeKey && !(bridgeCollapsedDownstream && ls.roadDamage.affectedCenterZ > 80)) {
    const rx = ls.roadDamage.affectedCenterX;
    const rz = ls.roadDamage.affectedCenterZ;
    const ry = sampleTerrainHeight(heightfield, rx, rz) + 1.4;
    desired.push({
      key: 'module:road-tree-break',
      assetId: 'tree-break',
      x: rx,
      y: ry,
      z: rz,
      gain: 0.92,
      loop: false,
      refDistance: 26,
      maxDistance: 260,
      rolloffFactor: 0.58,
      sourceLabel: 'Roadside Timber Collapse',
    });
  }

  // 5. Lower-Valley Bridge fracture & downstream settlement sludge surge
  // Emits structural fracture sound FIRST on 'cracking', then continuous sludge roar.
  if (bf && bf.breakingAudioActive) {
    const bx = -12.85;
    const bz = 178.09;
    const by = Math.max(9.44, sampleTerrainHeight(heightfield, bx, bz)) + 1.2;
    desired.push({
      key: 'bridge:fracture-snap',
      assetId: 'tree-break',
      x: bx,
      y: by,
      z: bz,
      gain: 1.0,
      loop: false,
      refDistance: 55,
      maxDistance: 440,
      rolloffFactor: 0.42,
      sourceLabel: 'Lower-Valley Bridge Fracture',
    });

    if (bf.sludgeSurgeIntensity >= 0.3 && !desiredMudCue) {
      const surgeZ = lerp(142, bz, clamp(bf.sludgeSurgeIntensity, 0, 1));
      const surgeX = lerp(-15, bx, clamp(bf.sludgeSurgeIntensity, 0, 1));
      desiredMudCue = {
        key: 'channel:mud-sluge',
        assetId: 'mud-sluge',
        x: surgeX,
        y: sampleTerrainHeight(heightfield, surgeX, surgeZ) + 1.0,
        z: surgeZ,
        gain: clamp(0.65 + bf.sludgeSurgeIntensity * 0.35, 0.65, 1.0),
        loop: true,
        refDistance: 46,
        maxDistance: 360,
        rolloffFactor: 0.45,
        sourceLabel: 'Settlement Ravine Sludge Surge',
      };
    }
  }

  if (desiredBoulderCue) {
    desired.push(desiredBoulderCue);
  }
  if (desiredMudCue) {
    desired.push(desiredMudCue);
  }

  return desired;
}
