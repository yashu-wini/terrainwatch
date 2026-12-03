import treeBreakUrl from '../../tree-break.mp3?url';
import bouldersMovingUrl from '../../boulders_moving.mp3?url';
import mudSlugeUrl from '../../mud-sluge.mp3?url';
import { clamp } from '../terrain/mathHelpers';
import type { DesiredDisasterSound, DisasterAudioAssetId } from './disasterAudioPlanner';

export const DISASTER_AUDIO_ASSET_URLS: Record<DisasterAudioAssetId, string> = {
  'tree-break': treeBreakUrl,
  'boulders-moving': bouldersMovingUrl,
  'mud-sluge': mudSlugeUrl,
};

export type AssetLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface SpatialVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface DisasterAudioSyncOptions {
  readonly active: boolean;
  readonly muted: boolean;
}

export interface MonsoonAudioController {
  unlock: () => void;
  getAssetStatuses: () => Record<DisasterAudioAssetId, AssetLoadStatus>;
  update: (intensityMmHr: number, active: boolean, muted: boolean) => void;
  updateGroundRumble: (intensity: number, pan: number, active: boolean, muted: boolean) => void;
  triggerSubtleRumble: (muted: boolean) => void;
  updateListener: (position: SpatialVec3, forward: SpatialVec3, up: SpatialVec3) => void;
  syncDisasterCues: (
    desiredCues: readonly DesiredDisasterSound[],
    options: DisasterAudioSyncOptions,
  ) => void;
  resetDisasterRun: () => void;
  dispose: () => void;
}

interface ActiveSpatialInstance {
  readonly key: string;
  readonly assetId: DisasterAudioAssetId;
  readonly loop: boolean;
  readonly source: AudioBufferSourceNode;
  readonly panner: PannerNode;
  readonly gain: GainNode;
  stopping: boolean;
}

function setAudioParamSmooth(
  param: AudioParam | undefined,
  value: number,
  now: number,
  tc = 0.05,
): void {
  if (!param) return;
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(value, now, tc);
  } else {
    param.value = value;
  }
}

/**
 * Web Audio controller providing:
 * 1) Procedural monsoon rain & directional low-frequency earth rumble, and
 * 2) Positional 3D HRTF spatial playback of the three primary disaster audio assets
 *    (`tree-break.mp3`, `boulders_moving.mp3`, `mud-sluge.mp3`).
 */
export function createMonsoonAudioController(): MonsoonAudioController {
  let ctx: AudioContext | null = null;
  let disasterMasterGain: GainNode | null = null;
  let initialized = false;
  let disposed = false;
  let lastListenerKey = '';

  const assetBuffers = new Map<DisasterAudioAssetId, AudioBuffer>();
  const assetStatuses = new Map<DisasterAudioAssetId, AssetLoadStatus>([
    ['tree-break', 'idle'],
    ['boulders-moving', 'idle'],
    ['mud-sluge', 'idle'],
  ]);

  const activeInstances = new Map<string, ActiveSpatialInstance>();
  const triggeredKeysThisRun = new Set<string>();

  const loadAssetBuffer = (audioCtx: AudioContext, assetId: DisasterAudioAssetId) => {
    const currentStatus = assetStatuses.get(assetId);
    if (currentStatus === 'loading' || currentStatus === 'ready') return;
    if (typeof fetch !== 'function') {
      assetStatuses.set(assetId, 'error');
      return;
    }

    assetStatuses.set(assetId, 'loading');
    const url = DISASTER_AUDIO_ASSET_URLS[assetId];

    void fetch(url)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} loading ${url}`);
        }
        return res.arrayBuffer();
      })
      .then((arr) => audioCtx.decodeAudioData(arr))
      .then((decoded) => {
        if (disposed) return;
        assetBuffers.set(assetId, decoded);
        assetStatuses.set(assetId, 'ready');
      })
      .catch(() => {
        if (disposed) return;
        assetStatuses.set(assetId, 'error');
      });
  };

  const preloadAllAssets = (audioCtx: AudioContext) => {
    loadAssetBuffer(audioCtx, 'tree-break');
    loadAssetBuffer(audioCtx, 'boulders-moving');
    loadAssetBuffer(audioCtx, 'mud-sluge');
  };

  const ensureContext = (): AudioContext | null => {
    if (disposed || typeof window === 'undefined') return null;
    if (!ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    if (!initialized && ctx) {
      initialized = true;

      disasterMasterGain = ctx.createGain();
      disasterMasterGain.gain.value = 1;
      disasterMasterGain.connect(ctx.destination);

      preloadAllAssets(ctx);
    }

    return ctx;
  };

  const fadeOutAndStopInstance = (inst: ActiveSpatialInstance, fadeDurationSec: number) => {
    if (inst.stopping) return;
    inst.stopping = true;
    activeInstances.delete(inst.key);

    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      const currentVal = clamp(inst.gain.gain.value, 0.0001, 1.5);
      inst.gain.gain.cancelScheduledValues(now);
      inst.gain.gain.setValueAtTime(currentVal, now);
      inst.gain.gain.linearRampToValueAtTime(0.0001, now + fadeDurationSec);
      inst.source.stop(now + fadeDurationSec + 0.03);
    } catch {
      try {
        inst.source.stop();
      } catch {
        // Ignore already-stopped node
      }
    }
  };

  const applyPannerCoords = (
    panner: PannerNode,
    cue: DesiredDisasterSound,
    now: number,
    immediate: boolean,
  ) => {
    if (panner.positionX) {
      if (immediate) {
        panner.positionX.setValueAtTime(cue.x, now);
        panner.positionY.setValueAtTime(cue.y, now);
        panner.positionZ.setValueAtTime(cue.z, now);
      } else {
        setAudioParamSmooth(panner.positionX, cue.x, now, 0.04);
        setAudioParamSmooth(panner.positionY, cue.y, now, 0.04);
        setAudioParamSmooth(panner.positionZ, cue.z, now, 0.04);
      }
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(cue.x, cue.y, cue.z);
    }
  };

  const startSpatialCue = (audioCtx: AudioContext, cue: DesiredDisasterSound) => {
    if (!disasterMasterGain || audioCtx.state === 'suspended') return;
    const buffer = assetBuffers.get(cue.assetId);
    if (!buffer) {
      loadAssetBuffer(audioCtx, cue.assetId);
      return;
    }

    if (!cue.loop) {
      if (triggeredKeysThisRun.has(cue.key)) return;
      triggeredKeysThisRun.add(cue.key);
    }

    const now = audioCtx.currentTime;
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.loop = cue.loop;
    if (cue.loop && typeof buffer.duration === 'number' && buffer.duration > 0.25) {
      // Trim standard MP3 encoder padding at loop boundaries to avoid subtle ticks
      source.loopStart = 0.04;
      source.loopEnd = Math.max(0.1, buffer.duration - 0.04);
    }

    const panner = audioCtx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = cue.refDistance;
    panner.maxDistance = cue.maxDistance;
    panner.rolloffFactor = cue.rolloffFactor;
    applyPannerCoords(panner, cue, now, true);

    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(clamp(cue.gain, 0.01, 1.25), now + 0.08);

    source.connect(panner);
    panner.connect(gain);
    gain.connect(disasterMasterGain);

    const inst: ActiveSpatialInstance = {
      key: cue.key,
      assetId: cue.assetId,
      loop: cue.loop,
      source,
      panner,
      gain,
      stopping: false,
    };

    source.onended = () => {
      if (activeInstances.get(cue.key) === inst) {
        activeInstances.delete(cue.key);
      }
      try {
        source.disconnect();
        panner.disconnect();
        gain.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };

    activeInstances.set(cue.key, inst);
    source.start(now);
  };

  return {
    unlock() {
      const audioCtx = ensureContext();
      if (audioCtx) {
        if (audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        preloadAllAssets(audioCtx);
      }
    },

    getAssetStatuses() {
      return {
        'tree-break': assetStatuses.get('tree-break') ?? 'idle',
        'boulders-moving': assetStatuses.get('boulders-moving') ?? 'idle',
        'mud-sluge': assetStatuses.get('mud-sluge') ?? 'idle',
      };
    },

    update(_intensityMmHr: number, _active: boolean, _muted: boolean) {
      // Procedural looping noise buffer removed so no background loop ticks occur.
    },

    updateGroundRumble(_intensity: number, _pan: number, _active: boolean, _muted: boolean) {
      // Continuous oscillator loop removed to keep background completely silent and tick-free.
    },

    triggerSubtleRumble(muted: boolean) {
      if (muted) return;
      const audioCtx = ensureContext();
      if (!audioCtx || audioCtx.state === 'suspended') return;

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(80, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.9);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.095, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 1.0);
    },

    updateListener(position: SpatialVec3, forward: SpatialVec3, up: SpatialVec3) {
      if (!ctx) return;
      const listener = ctx.listener;
      if (!listener) return;

      const poseKey = `${position.x.toFixed(2)},${position.y.toFixed(2)},${position.z.toFixed(2)}|${forward.x.toFixed(2)},${forward.y.toFixed(2)},${forward.z.toFixed(2)}`;
      if (poseKey === lastListenerKey) return;
      lastListenerKey = poseKey;

      const now = ctx.currentTime;
      if (listener.positionX) {
        setAudioParamSmooth(listener.positionX, position.x, now, 0.02);
        setAudioParamSmooth(listener.positionY, position.y, now, 0.02);
        setAudioParamSmooth(listener.positionZ, position.z, now, 0.02);
        setAudioParamSmooth(listener.forwardX, forward.x, now, 0.02);
        setAudioParamSmooth(listener.forwardY, forward.y, now, 0.02);
        setAudioParamSmooth(listener.forwardZ, forward.z, now, 0.02);
        setAudioParamSmooth(listener.upX, up.x, now, 0.02);
        setAudioParamSmooth(listener.upY, up.y, now, 0.02);
        setAudioParamSmooth(listener.upZ, up.z, now, 0.02);
      } else {
        const legacy = listener as unknown as {
          setPosition?: (x: number, y: number, z: number) => void;
          setOrientation?: (
            fx: number,
            fy: number,
            fz: number,
            ux: number,
            uy: number,
            uz: number,
          ) => void;
        };
        legacy.setPosition?.(position.x, position.y, position.z);
        legacy.setOrientation?.(forward.x, forward.y, forward.z, up.x, up.y, up.z);
      }
    },

    syncDisasterCues(
      desiredCues: readonly DesiredDisasterSound[],
      options: DisasterAudioSyncOptions,
    ) {
      if (!options.active || options.muted) {
        if (ctx && disasterMasterGain) {
          setAudioParamSmooth(disasterMasterGain.gain, 0.0001, ctx.currentTime, 0.05);
        }
        return;
      }

      const audioCtx = ensureContext();
      if (!audioCtx || !disasterMasterGain) return;
      setAudioParamSmooth(disasterMasterGain.gain, 1.0, audioCtx.currentTime, 0.05);

      const now = audioCtx.currentTime;
      const desiredMap = new Map<string, DesiredDisasterSound>();
      for (const cue of desiredCues) {
        desiredMap.set(cue.key, cue);
      }

      // 1. Fade out active looping cues whose underlying event/slide completed
      for (const [key, inst] of [...activeInstances.entries()]) {
        if (inst.loop && !desiredMap.has(key)) {
          fadeOutAndStopInstance(inst, 0.42);
        }
      }

      // 2. Start newly activated cues or update spatial position & gain of active cues
      for (const cue of desiredCues) {
        const existing = activeInstances.get(cue.key);
        if (existing) {
          applyPannerCoords(existing.panner, cue, now, false);
          setAudioParamSmooth(existing.gain.gain, clamp(cue.gain, 0.01, 1.25), now, 0.08);
        } else {
          startSpatialCue(audioCtx, cue);
        }
      }
    },

    resetDisasterRun() {
      triggeredKeysThisRun.clear();
      for (const inst of [...activeInstances.values()]) {
        fadeOutAndStopInstance(inst, 0.08);
      }
      activeInstances.clear();
    },

    dispose() {
      disposed = true;
      for (const inst of [...activeInstances.values()]) {
        fadeOutAndStopInstance(inst, 0.04);
      }
      activeInstances.clear();
      triggeredKeysThisRun.clear();

      if (ctx) {
        void ctx.close().catch(() => {});
      }
      ctx = null;
      disasterMasterGain = null;
      initialized = false;
    },
  };
}
