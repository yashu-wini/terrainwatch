import treeBreakUrl from '../../tree-break.mp3?url';
import bouldersMovingUrl from '../../boulders_moving.mp3?url';
import mudSlugeUrl from '../../mud-sluge.mp3?url';
import mountainWalkStepsUrl from '../../mountain_walk_steps.mp3?url';
import waterStreamUrl from '../../water_stream.mp3?url';
import { clamp } from '../terrain/mathHelpers';
import type { DesiredDisasterSound, DisasterAudioAssetId } from './disasterAudioPlanner';

export const DISASTER_AUDIO_ASSET_URLS: Record<DisasterAudioAssetId, string> = {
  'tree-break': treeBreakUrl,
  'boulders-moving': bouldersMovingUrl,
  'mud-sluge': mudSlugeUrl,
};

export type AmbientAudioAssetId = 'mountain-walk-steps' | 'water-stream';

export const AMBIENT_AUDIO_ASSET_URLS: Record<AmbientAudioAssetId, string> = {
  'mountain-walk-steps': mountainWalkStepsUrl,
  'water-stream': waterStreamUrl,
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
  updateWaterStream: (
    streamX: number,
    streamY: number,
    streamZ: number,
    rainIntensityMmHr: number,
    active: boolean,
    muted: boolean,
  ) => void;
  updateSlopeFootsteps: (
    isMoving: boolean,
    sprint: boolean,
    isCrouching: boolean,
    isClimbing: boolean,
    active: boolean,
    muted: boolean,
  ) => void;
  triggerSubtleRumble: (muted: boolean) => void;
  playWastedSound: (muted: boolean) => void;
  playCarHorn: (muted: boolean) => void;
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
  const ambientBuffers = new Map<AmbientAudioAssetId, AudioBuffer>();
  const ambientLoading = new Set<AmbientAudioAssetId>();
  let streamNode: { source: AudioBufferSourceNode; gain: GainNode; panner: PannerNode } | null = null;
  let footstepNode: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

  const loadAmbientBuffer = (audioCtx: AudioContext, id: AmbientAudioAssetId) => {
    if (ambientBuffers.has(id) || ambientLoading.has(id) || typeof fetch !== 'function') return;
    ambientLoading.add(id);
    const url = AMBIENT_AUDIO_ASSET_URLS[id];
    void fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
        return res.arrayBuffer();
      })
      .then((arr) => audioCtx.decodeAudioData(arr))
      .then((decoded) => {
        ambientLoading.delete(id);
        if (!disposed) ambientBuffers.set(id, decoded);
      })
      .catch(() => {
        ambientLoading.delete(id);
      });
  };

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
    loadAmbientBuffer(audioCtx, 'mountain-walk-steps');
    loadAmbientBuffer(audioCtx, 'water-stream');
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

  const triggerBridgeBreakTransient = (audioCtx: AudioContext, cue: DesiredDisasterSound) => {
    if (!disasterMasterGain || audioCtx.state === 'suspended') return;
    const now = audioCtx.currentTime;
    const panner = audioCtx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = cue.refDistance;
    panner.maxDistance = cue.maxDistance;
    panner.rolloffFactor = cue.rolloffFactor;
    applyPannerCoords(panner, cue, now, true);
    panner.connect(disasterMasterGain);

    // Low concrete/masonry structural thud
    const subOsc = audioCtx.createOscillator();
    const subGain = audioCtx.createGain();
    subOsc.type = 'sawtooth';
    subOsc.frequency.setValueAtTime(110, now);
    subOsc.frequency.exponentialRampToValueAtTime(32, now + 0.75);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.32, now + 0.03);
    subGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.85);
    subOsc.connect(subGain);
    subGain.connect(panner);
    subOsc.start(now);
    subOsc.stop(now + 0.9);

    // Crisp concrete/steel cracking noise burst
    const len = Math.floor(audioCtx.sampleRate * 0.65);
    const noiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.exp(-i / (audioCtx.sampleRate * 0.16));
      ch[i] = (Math.random() * 2 - 1) * env;
    }
    const noiseSrc = audioCtx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    const bp = audioCtx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1150, now);
    bp.Q.value = 1.4;
    const nGain = audioCtx.createGain();
    nGain.gain.setValueAtTime(0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    noiseSrc.connect(bp);
    bp.connect(nGain);
    nGain.connect(panner);
    noiseSrc.start(now);
    noiseSrc.stop(now + 0.65);
  };

  const startSpatialCue = (audioCtx: AudioContext, cue: DesiredDisasterSound) => {
    if (!disasterMasterGain || audioCtx.state === 'suspended') return;
    if (!cue.loop && triggeredKeysThisRun.has(cue.key)) return;

    const buffer = assetBuffers.get(cue.assetId);
    if (cue.key === 'bridge:fracture-snap') {
      triggeredKeysThisRun.add(cue.key);
      triggerBridgeBreakTransient(audioCtx, cue);
      if (!buffer) {
        loadAssetBuffer(audioCtx, cue.assetId);
        return;
      }
    } else if (!buffer) {
      loadAssetBuffer(audioCtx, cue.assetId);
      return;
    }

    if (!cue.loop) {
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

    updateWaterStream(
      streamX: number,
      streamY: number,
      streamZ: number,
      rainIntensityMmHr: number,
      active: boolean,
      muted: boolean,
    ) {
      if (!active || muted) {
        if (ctx && streamNode) {
          setAudioParamSmooth(streamNode.gain.gain, 0.0001, ctx.currentTime, 0.08);
        }
        return;
      }
      const audioCtx = ensureContext();
      if (!audioCtx || audioCtx.state === 'suspended') return;
      const buf = ambientBuffers.get('water-stream');
      if (!buf) {
        loadAmbientBuffer(audioCtx, 'water-stream');
        return;
      }
      const now = audioCtx.currentTime;
      if (!streamNode) {
        const source = audioCtx.createBufferSource();
        source.buffer = buf;
        source.loop = true;
        if (buf.duration > 0.3) {
          source.loopStart = 0.05;
          source.loopEnd = Math.max(0.15, buf.duration - 0.05);
        }
        const panner = audioCtx.createPanner();
        panner.panningModel = 'equalpower';
        panner.distanceModel = 'inverse';
        panner.refDistance = 26;
        panner.maxDistance = 220;
        panner.rolloffFactor = 0.55;
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        source.connect(panner);
        panner.connect(gain);
        gain.connect(audioCtx.destination);
        source.start(now);
        streamNode = { source, gain, panner };
      }

      if (streamNode.panner.positionX) {
        setAudioParamSmooth(streamNode.panner.positionX, streamX, now, 0.08);
        setAudioParamSmooth(streamNode.panner.positionY, streamY, now, 0.08);
        setAudioParamSmooth(streamNode.panner.positionZ, streamZ, now, 0.08);
      }

      // Very quiet ambient stream volume — automatically ducks down whenever disaster cues or heavy storm are active
      const loudDisasterActive = activeInstances.size > 0;
      const rainDuck = clamp(1 - (rainIntensityMmHr - 18) / 45, 0.25, 1);
      const targetGain = loudDisasterActive ? 0.004 : 0.038 * rainDuck;
      setAudioParamSmooth(streamNode.gain.gain, targetGain, now, 0.14);
    },

    updateSlopeFootsteps(
      isMoving: boolean,
      sprint: boolean,
      isCrouching: boolean,
      isClimbing: boolean,
      active: boolean,
      muted: boolean,
    ) {
      if (!active || muted || !isMoving) {
        if (ctx && footstepNode) {
          setAudioParamSmooth(footstepNode.gain.gain, 0.0001, ctx.currentTime, 0.04);
        }
        return;
      }
      const audioCtx = ensureContext();
      if (!audioCtx || audioCtx.state === 'suspended') return;
      const buf = ambientBuffers.get('mountain-walk-steps');
      if (!buf) {
        loadAmbientBuffer(audioCtx, 'mountain-walk-steps');
        return;
      }
      const now = audioCtx.currentTime;
      if (!footstepNode) {
        const source = audioCtx.createBufferSource();
        source.buffer = buf;
        source.loop = true;
        if (buf.duration > 0.3) {
          source.loopStart = 0.04;
          source.loopEnd = Math.max(0.12, buf.duration - 0.04);
        }
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        source.connect(gain);
        gain.connect(audioCtx.destination);
        source.start(now);
        footstepNode = { source, gain };
      }

      const rate = sprint ? 1.24 : isCrouching ? 0.78 : isClimbing ? 0.92 : 1.0;
      if (typeof footstepNode.source.playbackRate.setTargetAtTime === 'function') {
        footstepNode.source.playbackRate.setTargetAtTime(rate, now, 0.06);
      }
      const loudDisasterActive = activeInstances.size > 0;
      const baseGain = sprint ? 0.085 : isCrouching ? 0.036 : 0.062;
      const targetGain = loudDisasterActive ? baseGain * 0.65 : baseGain;
      setAudioParamSmooth(footstepNode.gain.gain, targetGain, now, 0.04);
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

    playWastedSound(muted: boolean) {
      if (muted) return;
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }

      const now = audioCtx.currentTime;

      // 1. Deep GTA-style impact sub-boom
      const boomOsc = audioCtx.createOscillator();
      const boomGain = audioCtx.createGain();
      boomOsc.type = 'sine';
      boomOsc.frequency.setValueAtTime(118, now);
      boomOsc.frequency.exponentialRampToValueAtTime(28, now + 0.55);
      boomGain.gain.setValueAtTime(0.001, now);
      boomGain.gain.linearRampToValueAtTime(0.45, now + 0.018);
      boomGain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
      boomOsc.connect(boomGain);
      boomGain.connect(audioCtx.destination);
      boomOsc.start(now);
      boomOsc.stop(now + 1.2);

      // 2. Short low-passed noise transient for the heavy "hit"
      const bufLen = Math.floor(audioCtx.sampleRate * 0.35);
      const noiseBuf = audioCtx.createBuffer(1, bufLen, audioCtx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (audioCtx.sampleRate * 0.08));
      }
      const noiseSrc = audioCtx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      const noiseFilter = audioCtx.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.setValueAtTime(650, now);
      noiseFilter.frequency.exponentialRampToValueAtTime(110, now + 0.32);
      const noiseGain = audioCtx.createGain();
      noiseGain.gain.setValueAtTime(0.28, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(audioCtx.destination);
      noiseSrc.start(now);

      // 3. Dramatic slow-down descending minor/tritone chord drone
      const droneFilter = audioCtx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.Q.setValueAtTime(2.2, now);
      droneFilter.frequency.setValueAtTime(980, now + 0.05);
      droneFilter.frequency.exponentialRampToValueAtTime(125, now + 2.4);

      const droneMaster = audioCtx.createGain();
      droneMaster.gain.setValueAtTime(0.001, now);
      droneMaster.gain.linearRampToValueAtTime(0.22, now + 0.12);
      droneMaster.gain.setValueAtTime(0.2, now + 0.85);
      droneMaster.gain.exponentialRampToValueAtTime(0.0008, now + 2.65);

      droneFilter.connect(droneMaster);
      droneMaster.connect(audioCtx.destination);

      const freqs = [146.83, 174.61, 207.65, 293.66]; // D3, F3, G#3 (diminished/tritone), D4
      for (let i = 0; i < freqs.length; i++) {
        const osc = audioCtx.createOscillator();
        osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
        const startFreq = freqs[i];
        osc.frequency.setValueAtTime(startFreq, now);
        // Subtle pitch sag mimicking time-slowdown
        osc.frequency.exponentialRampToValueAtTime(startFreq * 0.82, now + 2.5);
        osc.detune.setValueAtTime((i - 1.5) * 9, now);

        const voiceGain = audioCtx.createGain();
        voiceGain.gain.setValueAtTime(0.25, now);
        osc.connect(voiceGain);
        voiceGain.connect(droneFilter);
        osc.start(now);
        osc.stop(now + 2.7);
      }
    },

    playCarHorn(muted: boolean) {
      if (muted) return;
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }

      const now = audioCtx.currentTime;
      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, now);

      const master = audioCtx.createGain();
      master.gain.setValueAtTime(0.001, now);
      master.gain.linearRampToValueAtTime(0.16, now + 0.02);
      master.gain.setValueAtTime(0.15, now + 0.22);
      master.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      filter.connect(master);
      master.connect(audioCtx.destination);

      for (const freq of [405, 508]) {
        const osc = audioCtx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        osc.connect(filter);
        osc.start(now);
        osc.stop(now + 0.36);
      }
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
      if (ctx && footstepNode) {
        setAudioParamSmooth(footstepNode.gain.gain, 0.0001, ctx.currentTime, 0.04);
      }
    },

    dispose() {
      disposed = true;
      for (const inst of [...activeInstances.values()]) {
        fadeOutAndStopInstance(inst, 0.04);
      }
      activeInstances.clear();
      triggeredKeysThisRun.clear();

      try {
        streamNode?.source.stop();
        footstepNode?.source.stop();
      } catch {
        // Ignore already stopped ambient nodes
      }
      streamNode = null;
      footstepNode = null;

      if (ctx) {
        void ctx.close().catch(() => {});
      }
      ctx = null;
      disasterMasterGain = null;
      initialized = false;
    },
  };
}
