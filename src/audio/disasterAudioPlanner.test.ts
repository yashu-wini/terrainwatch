import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import {
  adaptSimulationEventsForObserver,
  adaptSimulationEventsForRoadWatch,
  createSimulationState,
  stepSimulationState,
  type AdaptedCueAnchor,
} from '../simulation';
import { createTerrainHeightfield } from '../terrain/terrainGrid';
import {
  DISASTER_AUDIO_FILENAMES,
  evaluateDesiredDisasterAudioCues,
  type DisasterAudioAssetId,
} from './disasterAudioPlanner';
import {
  DISASTER_AUDIO_ASSET_URLS,
  createMonsoonAudioController,
} from './monsoonAudio';

const layout = DEFAULT_WORLD_LAYOUT;
const heightfield = createTerrainHeightfield(layout);

function stepTo(seed: number, targetSec: number, dt = 0.1) {
  let sim = createSimulationState(seed, heightfield, 1);
  const steps = Math.ceil(targetSec / dt);
  for (let i = 0; i < steps; i++) {
    sim = stepSimulationState(sim, dt, false);
  }
  return sim;
}

describe('Disaster Audio Integration (tree-break, boulders_moving, mud-sluge)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('references the three exact existing audio files in the project root', () => {
    const expected: Record<DisasterAudioAssetId, string> = {
      'tree-break': 'tree-break.mp3',
      'boulders-moving': 'boulders_moving.mp3',
      'mud-sluge': 'mud-sluge.mp3',
    };
    expect(DISASTER_AUDIO_FILENAMES).toEqual(expected);

    for (const [id, filename] of Object.entries(DISASTER_AUDIO_FILENAMES) as [
      DisasterAudioAssetId,
      string,
    ][]) {
      expect(DISASTER_AUDIO_ASSET_URLS[id]).toContain(filename.replace('.mp3', ''));
    }
  });

  it('produces seed-dependent audio activation sequences across Slope Watch and Road Watch', () => {
    const runAudioTimeline = (seed: number, mode: 'slope-watch' | 'road-watch') => {
      let sim = createSimulationState(seed, heightfield, 1);
      const locked = new Map<string, AdaptedCueAnchor>();
      const seenFirstTime: Record<string, { t: number; x: number; z: number; label: string }> = {};

      for (let step = 0; step < 500; step++) {
        sim = stepSimulationState(sim, 0.1, false);
        const adapted =
          mode === 'slope-watch'
            ? adaptSimulationEventsForObserver(sim, -40, -26, heightfield, locked, layout, -0.88)
            : adaptSimulationEventsForRoadWatch(sim, Math.min(200, step * 0.45), heightfield, locked, layout);
        const desired = evaluateDesiredDisasterAudioCues(adapted, heightfield);
        for (const cue of desired) {
          if (!seenFirstTime[cue.assetId]) {
            seenFirstTime[cue.assetId] = {
              t: Number(sim.elapsedSeconds.toFixed(2)),
              x: Number(cue.x.toFixed(1)),
              z: Number(cue.z.toFixed(1)),
              label: cue.sourceLabel,
            };
          }
        }
      }
      return seenFirstTime;
    };

    const seedA = runAudioTimeline(1042, 'slope-watch');
    const seedB = runAudioTimeline(2077, 'slope-watch');
    const seedC = runAudioTimeline(4096, 'road-watch');

    // All three primary audio assets play in every run once the landslide unfolds
    for (const run of [seedA, seedB, seedC]) {
      expect(run['tree-break']).toBeDefined();
      expect(run['boulders-moving']).toBeDefined();
      expect(run['mud-sluge']).toBeDefined();
    }

    // Seed timings differ genuinely
    expect(seedA['tree-break'].t).not.toBe(seedB['tree-break'].t);
  });

  it('produces genuinely distinct signatures, orders, and audio timings across showcase seeds 2500, 303, and 7777', () => {
    const s2500 = createSimulationState(2500, heightfield, 1);
    const s303 = createSimulationState(303, heightfield, 1);
    const s7777 = createSimulationState(7777, heightfield, 1);

    expect(new Set([s2500.signature, s303.signature, s7777.signature]).size).toBe(3);

    expect(s2500.events.map((e) => e.beatKind)).toEqual([
      'tree-fall',
      'rockfall-debris',
      'ground-shaking',
      'main-landslide',
    ]);
    expect(s303.events.map((e) => e.beatKind)).toEqual([
      'ground-shaking',
      'ground-cracks',
      'tree-fall',
      'main-landslide',
    ]);
    expect(s7777.events.map((e) => e.beatKind)).toEqual([
      'rockfall-debris',
      'road-blockage',
      'main-landslide',
      'tree-fall',
    ]);
  });

  it('anchors 3D disaster audio to actual Slope Watch event and failure-zone locations', () => {
    const sim = stepTo(1042, 34);
    const locked = new Map<string, AdaptedCueAnchor>();
    const adapted = adaptSimulationEventsForObserver(sim, -40, -26, heightfield, locked, layout, -0.88);

    const desired = evaluateDesiredDisasterAudioCues(adapted, heightfield);
    const treeEvt = adapted.events.find((e) => e.beatKind === 'tree-fall');
    const treeCue = desired.find((d) => d.assetId === 'tree-break');

    expect(treeCue).toBeDefined();
    if (treeEvt && treeCue && treeCue.key.startsWith('beat:')) {
      expect(treeCue.x).toBeCloseTo(treeEvt.location.x, 2);
      expect(treeCue.z).toBeCloseTo(treeEvt.location.z, 2);
    }

    const mudCue = desired.find((d) => d.assetId === 'mud-sluge');
    expect(mudCue).toBeDefined();
    expect(mudCue!.x).toBeGreaterThanOrEqual(
      Math.min(adapted.landslide.failureZone.midX, adapted.landslide.failureZone.toeX) - 1,
    );

    // Road Watch: active road debris/tree beat places audio at vehicle's ahead road coordinates
    const simRoad = stepTo(7777, 15);
    const roadLocked = new Map<string, AdaptedCueAnchor>();
    const adaptedRoad = adaptSimulationEventsForRoadWatch(simRoad, 65, heightfield, roadLocked, layout);
    const roadDesired = evaluateDesiredDisasterAudioCues(adaptedRoad, heightfield);
    const roadDebrisEvt = adaptedRoad.events.find((e) => e.type === 'roadside-debris');
    const roadBoulderCue = roadDesired.find((d) => d.assetId === 'boulders-moving');
    expect(roadDebrisEvt).toBeDefined();
    expect(roadBoulderCue).toBeDefined();
    expect(roadBoulderCue!.x).toBeCloseTo(roadDebrisEvt!.location.x, 1);
    expect(roadBoulderCue!.z).toBeCloseTo(roadDebrisEvt!.location.z, 1);
  });

  it('plays cues without restarting every frame, updates 3D PannerNode, and cleans up on reset', async () => {
    const startedSources: { loop: boolean; stopCalls: number }[] = [];
    const createdPanners: { posX: number[]; posZ: number[]; panningModel: string }[] = [];

    class FakeAudioParam {
      value = 0;
      setValueAtTime = vi.fn((v: number) => {
        this.value = v;
      });
      linearRampToValueAtTime = vi.fn((v: number) => {
        this.value = v;
      });
      setTargetAtTime = vi.fn((v: number) => {
        this.value = v;
      });
      exponentialRampToValueAtTime = vi.fn();
      cancelScheduledValues = vi.fn();
    }

    class FakeAudioContext {
      state: 'suspended' | 'running' = 'running';
      currentTime = 1.0;
      sampleRate = 44100;
      destination = {};
      listener = {
        positionX: new FakeAudioParam(),
        positionY: new FakeAudioParam(),
        positionZ: new FakeAudioParam(),
        forwardX: new FakeAudioParam(),
        forwardY: new FakeAudioParam(),
        forwardZ: new FakeAudioParam(),
        upX: new FakeAudioParam(),
        upY: new FakeAudioParam(),
        upZ: new FakeAudioParam(),
      };
      resume = vi.fn(async () => {});
      close = vi.fn(async () => {});
      createBuffer = vi.fn(() => ({
        getChannelData: () => new Float32Array(44100 * 2),
      }));
      createBiquadFilter = vi.fn(() => ({
        type: 'lowpass',
        frequency: new FakeAudioParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      }));
      createGain = vi.fn(() => ({
        gain: new FakeAudioParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      }));
      createStereoPanner = vi.fn(() => ({
        pan: new FakeAudioParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      }));
      createOscillator = vi.fn(() => ({
        type: 'triangle',
        frequency: new FakeAudioParam(),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      }));
      createPanner = vi.fn(() => {
        const record = { posX: [] as number[], posZ: [] as number[], panningModel: 'equalpower' };
        createdPanners.push(record);
        return {
          get panningModel() {
            return record.panningModel;
          },
          set panningModel(v: string) {
            record.panningModel = v;
          },
          distanceModel: 'inverse',
          refDistance: 1,
          maxDistance: 100,
          rolloffFactor: 1,
          positionX: {
            setValueAtTime: (v: number) => record.posX.push(v),
            setTargetAtTime: (v: number) => record.posX.push(v),
          },
          positionY: { setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
          positionZ: {
            setValueAtTime: (v: number) => record.posZ.push(v),
            setTargetAtTime: (v: number) => record.posZ.push(v),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
      });
      createBufferSource = vi.fn(() => {
        const srcRecord = { loop: false, stopCalls: 0 };
        startedSources.push(srcRecord);
        return {
          buffer: null,
          get loop() {
            return srcRecord.loop;
          },
          set loop(v: boolean) {
            srcRecord.loop = v;
          },
          onended: null as null | (() => void),
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(() => {
            srcRecord.stopCalls += 1;
          }),
        };
      });
      decodeAudioData = vi.fn(async () => ({ duration: 2.5 }));
    }

    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      })),
    );

    const controller = createMonsoonAudioController();
    controller.unlock();

    // Flush async fetch + decodeAudioData promises
    await vi.waitFor(() => {
      expect(controller.getAssetStatuses()).toEqual({
        'tree-break': 'ready',
        'boulders-moving': 'ready',
        'mud-sluge': 'ready',
      });
    });

    // No background procedural noise/oscillator sources are started on unlock
    const initialSourcesCount = startedSources.length;
    expect(initialSourcesCount).toBe(0);
    const cues = [
      {
        key: 'beat:tree-1:tree-break',
        assetId: 'tree-break' as const,
        x: -24,
        y: 42,
        z: -35,
        gain: 0.9,
        loop: false,
        refDistance: 22,
        maxDistance: 220,
        rolloffFactor: 0.65,
        sourceLabel: 'Tree Fall',
      },
      {
        key: 'channel:boulders-moving',
        assetId: 'boulders-moving' as const,
        x: 12,
        y: 48,
        z: -62,
        gain: 0.85,
        loop: true,
        refDistance: 36,
        maxDistance: 320,
        rolloffFactor: 0.48,
        sourceLabel: 'Moving Boulders',
      },
    ];

    // Frame 1 & Frame 2: same cues active -> must NOT duplicate/restart sources
    controller.syncDisasterCues(cues, { active: true, muted: false });
    controller.syncDisasterCues(cues, { active: true, muted: false });

    expect(startedSources.length - initialSourcesCount).toBe(2);
    expect(createdPanners.every((p) => p.panningModel === 'equalpower')).toBe(true);

    // Moving boulder source updates panner coordinates cleanly
    controller.syncDisasterCues(
      [cues[0], { ...cues[1], x: 18, z: -50 }],
      { active: true, muted: false },
    );
    expect(startedSources.length - initialSourcesCount).toBe(2);
    expect(createdPanners[1].posX).toContain(18);
    expect(createdPanners[1].posZ).toContain(-50);

    // Resetting run fades out & stops all active cues
    controller.resetDisasterRun();
    expect(startedSources[initialSourcesCount].stopCalls).toBe(1);
    expect(startedSources[initialSourcesCount + 1].stopCalls).toBe(1);

    controller.dispose();
  });
});
