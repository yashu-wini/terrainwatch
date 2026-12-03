import { createSeededRng } from '../environment/seededRng';
import { clamp } from '../terrain/mathHelpers';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import { buildCueCatalog } from './cueCatalog';
import type {
  CueDefinition,
  CueType,
  DisasterBeatKind,
  EpisodeSignature,
  SimulationEvent,
} from './simulationTypes';

export const DEFAULT_SIMULATION_SEED = 1042;

/**
 * Selects a deterministic episode profile from the seed.
 */
export function selectEpisodeSignature(seed: number): EpisodeSignature {
  const rng = createSeededRng(seed ^ 0x9e3779b9);
  const roll = rng();
  if (roll < 0.25) return 'sparse-warning';
  if (roll < 0.65) return 'gradual-monsoon';
  return 'intense-squall';
}

interface BeatTemplate {
  readonly kind: DisasterBeatKind;
  readonly candidateCueTypes: readonly CueType[];
  readonly labelPool: readonly string[];
  readonly dangerRadiusMeters: number;
}

const BEAT_TEMPLATES: Record<DisasterBeatKind, BeatTemplate> = {
  'ground-shaking': {
    kind: 'ground-shaking',
    candidateCueTypes: ['acoustic-cracking'],
    labelPool: ['Subsurface Ground Shaking & Rumbling', 'Deep Hillslope Tremor & Stone Tumble'],
    dangerRadiusMeters: 20,
  },
  'tree-fall': {
    kind: 'tree-fall',
    candidateCueTypes: ['tilting-tree'],
    labelPool: ['Root-Heaved Tree Tilting & Fall Ahead', 'Slope Margin Tree Snapping Ahead'],
    dangerRadiusMeters: 15,
  },
  'ground-cracks': {
    kind: 'ground-cracks',
    candidateCueTypes: ['tension-crack', 'ground-bulge', 'minor-scarp-slump'],
    labelPool: ['Widening Ground Cracks & Deformation Ahead', 'Tension Fractures & Soil Heave Ahead'],
    dangerRadiusMeters: 15,
  },
  'rockfall-debris': {
    kind: 'rockfall-debris',
    candidateCueTypes: ['small-rockfall', 'surface-runoff-rill', 'slope-seepage'],
    labelPool: ['Falling Rocks & Muddy Debris Surge Ahead', 'Loose Clasts & Mud Runoff Ahead'],
    dangerRadiusMeters: 17,
  },
  'main-landslide': {
    kind: 'main-landslide',
    candidateCueTypes: ['minor-scarp-slump', 'ground-bulge'],
    labelPool: ['Main Landslide & Mudslide Detachment Ahead', 'Major Slope Failure & Debris Flow Ahead'],
    dangerRadiusMeters: 28,
  },
  'road-blockage': {
    kind: 'road-blockage',
    candidateCueTypes: ['roadside-debris', 'pavement-crack', 'mud-accumulation', 'road-water-crossing'],
    labelPool: ['Road Cracking, Debris & Blockage Ahead', 'Pavement Fracture & Mudslide Obstruction Ahead'],
    dangerRadiusMeters: 22,
  },
};

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildBeatEvent(
  beatKind: DisasterBeatKind,
  beatOrder: number,
  scheduledTimeSec: number,
  seed: number,
  signature: EpisodeSignature,
  catalog: readonly CueDefinition[],
  usedCueIds: Set<string>,
  rng: () => number,
): SimulationEvent {
  const tmpl = BEAT_TEMPLATES[beatKind];
  const allMatching = catalog.filter((c) => tmpl.candidateCueTypes.includes(c.type));
  const unusedMatching = allMatching.filter((c) => !usedCueIds.has(c.id));
  const pool = unusedMatching.length > 0 ? unusedMatching : allMatching;
  const cue = pool[Math.floor(rng() * pool.length)] ?? catalog[0];
  usedCueIds.add(cue.id);
  const title = tmpl.labelPool[Math.floor(rng() * tmpl.labelPool.length)];

  // Thresholds scaled smoothly to match the compressed monsoon progression so every beat
  // activates reliably near its seeded schedule while still remaining gated on rainfall/wetness.
  const tFactor = clamp((scheduledTimeSec - 4) / 24, 0, 1);
  const scaleMod = signature === 'intense-squall' ? 0.9 : signature === 'sparse-warning' ? 0.88 : 0.95;

  const minWetness = Math.round(clamp((0.12 + tFactor * 0.2) * scaleMod, 0.12, 0.34) * 100) / 100;
  const minCumulativeMm = Math.round(clamp((0.4 + tFactor * 4.2) * scaleMod, 0.4, 5.2) * 10) / 10;
  const minInstability = Math.round(clamp((0.04 + tFactor * 0.32) * scaleMod, 0.04, 0.38) * 100) / 100;
  const minRunoff = Math.round(clamp((0.08 + tFactor * 0.26) * scaleMod, 0.08, 0.36) * 100) / 100;

  return {
    id: `evt-beat${beatOrder}-${beatKind}-${seed}`,
    cueId: cue.id,
    type: cue.type,
    category: cue.category,
    title,
    location: cue.location,
    secondaryLocation: cue.secondaryLocation,
    scheduledTimeSec: Math.round(scheduledTimeSec * 10) / 10,
    durationSec: beatKind === 'main-landslide' || beatKind === 'road-blockage' ? 32 : 24,
    minWetnessThreshold: minWetness,
    minCumulativeMm,
    minInstabilityThreshold: minInstability,
    minRunoffThreshold: minRunoff,
    beatKind,
    beatOrder,
    dangerRadiusMeters: tmpl.dangerRadiusMeters,
    status: 'scheduled',
    progress: 0,
    intensity: Math.round((0.68 + rng() * 0.32) * 100) / 100,
  };
}

/**
 * Generates a deterministic, seed-specific 4-beat disaster plan.
 * Each seed selects a different combination, sequence, timing, and path-aligned anchors
 * from the 6 disaster beat kinds while ensuring the main landslide remains observable.
 */
export function createSeededEventSchedule(
  seed: number,
  heightfield: TerrainHeightfield,
): { signature: EpisodeSignature; events: SimulationEvent[] } {
  const rng = createSeededRng(seed);
  const signature = selectEpisodeSignature(seed);
  const catalog = buildCueCatalog(heightfield);

  const precursorPool: readonly DisasterBeatKind[] = [
    'ground-shaking',
    'tree-fall',
    'ground-cracks',
    'rockfall-debris',
    'road-blockage',
  ];
  const pickedPrecursors = shuffleWithRng(precursorPool, rng).slice(0, 3);

  // Place 'main-landslide' at beat index 2 or 3 and keep 'road-blockage' out of beat index 0
  // so Road Watch vehicles always drive smoothly through at least one early beat before road closure.
  const mainIndex = rng() < 0.35 ? 2 : 3;
  const beatSequence: DisasterBeatKind[] = [...pickedPrecursors];
  beatSequence.splice(mainIndex, 0, 'main-landslide');
  if (beatSequence[0] === 'road-blockage') {
    const swapIdx = beatSequence[1] !== 'main-landslide' ? 1 : 2;
    beatSequence[0] = beatSequence[swapIdx];
    beatSequence[swapIdx] = 'road-blockage';
  }

  // Four well-spaced windows within ~5-28s so all 4 beats unfold cleanly in a normal run
  const windowRanges: readonly [number, number][] = [
    [4.2, 7.8],
    [9.2, 13.6],
    [14.8, 20.2],
    [20.8, 27.2],
  ];

  const usedCueIds = new Set<string>();
  const events = beatSequence.map((kind, idx) => {
    const [lo, hi] = windowRanges[idx];
    const scheduledTimeSec = lo + rng() * (hi - lo);
    return buildBeatEvent(kind, idx + 1, scheduledTimeSec, seed, signature, catalog, usedCueIds, rng);
  });

  return { signature, events };
}
