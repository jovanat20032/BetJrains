/**
 * Web Audio API arcade sound engine for BetJrains.
 * Procedural synthesis = 0 KB external audio assets, zero Wi-Fi lag, instant polyphony,
 * and smooth dynamic engine hum tied to GAS throttle.
 */

const MUTE_STORAGE_KEY = 'betjrains_audio_muted';
const MASTER_VOLUME = 0.42;

type AudioCtxCtor = typeof AudioContext;
type MuteListener = (muted: boolean) => void;

let sharedCtx: AudioContext | null = null;
let sharedMaster: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let muted = loadInitialMute();
const muteListeners = new Set<MuteListener>();

function loadInitialMute(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function getAudioContextCtor(): AudioCtxCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioCtxCtor;
    webkitAudioContext?: AudioCtxCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function ensureContext(): AudioContext | null {
  if (sharedCtx) return sharedCtx;
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    sharedCtx = new Ctor();
    sharedMaster = sharedCtx.createGain();
    sharedMaster.gain.value = muted ? 0 : MASTER_VOLUME;
    sharedMaster.connect(sharedCtx.destination);
    return sharedCtx;
  } catch {
    sharedCtx = null;
    sharedMaster = null;
    return null;
  }
}

function getOutput(): { ctx: AudioContext; out: GainNode } | null {
  if (muted) return null;
  const ctx = ensureContext();
  if (!ctx || !sharedMaster) return null;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return { ctx, out: sharedMaster };
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 1.2));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Unlocks mobile browser audio. Call directly inside a user tap/click handler
 * (e.g. selecting a track or pressing Play Again).
 */
export function unlockAudio(): void {
  const ctx = ensureContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

export function isAudioMuted(): boolean {
  return muted;
}

export function setAudioMuted(nextMuted: boolean): void {
  muted = nextMuted;
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    /* ignore storage restrictions */
  }
  if (sharedCtx && sharedMaster) {
    const t = sharedCtx.currentTime;
    sharedMaster.gain.cancelScheduledValues(t);
    sharedMaster.gain.setTargetAtTime(muted ? 0 : MASTER_VOLUME, t, 0.02);
  }
  for (const listener of muteListeners) {
    listener(muted);
  }
}

export function toggleAudioMuted(): boolean {
  const next = !muted;
  if (!next) {
    unlockAudio();
  }
  setAudioMuted(next);
  return next;
}

export function onAudioMuteChange(listener: MuteListener): () => void {
  muteListeners.add(listener);
  return () => {
    muteListeners.delete(listener);
  };
}

function playTone(
  ctx: AudioContext,
  out: AudioNode,
  opts: {
    type: OscillatorType;
    freqStart: number;
    freqEnd?: number;
    delay?: number;
    duration: number;
    gain: number;
    attack?: number;
  },
): void {
  const start = ctx.currentTime + (opts.delay ?? 0);
  const end = start + opts.duration;
  const attack = Math.min(opts.attack ?? 0.008, opts.duration * 0.4);

  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.freqStart, start);
  if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), end);
  }

  env.gain.setValueAtTime(0.0001, start);
  env.gain.linearRampToValueAtTime(opts.gain, start + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(env);
  env.connect(out);
  osc.start(start);
  osc.stop(end + 0.02);
}

function playNoise(
  ctx: AudioContext,
  out: AudioNode,
  opts: {
    filterType: BiquadFilterType;
    freqStart: number;
    freqEnd?: number;
    q?: number;
    delay?: number;
    duration: number;
    gain: number;
  },
): void {
  const start = ctx.currentTime + (opts.delay ?? 0);
  const end = start + opts.duration;

  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType;
  filter.frequency.setValueAtTime(opts.freqStart, start);
  if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freqStart) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqEnd), end);
  }
  if (opts.q !== undefined) {
    filter.Q.value = opts.q;
  }

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, start);
  env.gain.linearRampToValueAtTime(opts.gain, start + 0.01);
  env.gain.exponentialRampToValueAtTime(0.0001, end);

  src.connect(filter);
  filter.connect(env);
  env.connect(out);
  src.start(start);
  src.stop(end + 0.03);
}

export interface RaceSound {
  playCountdown(step: number): void;
  playGo(): void;
  playCoin(): void;
  playMagnet(): void;
  playDoubleScore(): void;
  playRepair(): void;
  playBoost(): void;
  playHit(): void;
  playShield(): void;
  playBlocked(): void;
  playCrash(): void;
  playFinish(): void;
  updateEngine(throttle: number, active: boolean): void;
  suspendEngine(): void;
  destroy(): void;
}

export function createRaceSound(): RaceSound {
  let destroyed = false;
  let coinStreak = 0;
  let lastCoinMs = 0;

  // Continuous warm jet-engine loop (started lazily once racing begins)
  let engineOsc: OscillatorNode | null = null;
  let engineSubOsc: OscillatorNode | null = null;
  let engineFilter: BiquadFilterNode | null = null;
  let engineGain: GainNode | null = null;

  const stopEngineNodes = (): void => {
    if (engineOsc) {
      try {
        engineOsc.stop();
        engineOsc.disconnect();
      } catch {
        /* already stopped */
      }
      engineOsc = null;
    }
    if (engineSubOsc) {
      try {
        engineSubOsc.stop();
        engineSubOsc.disconnect();
      } catch {
        /* already stopped */
      }
      engineSubOsc = null;
    }
    if (engineFilter) {
      engineFilter.disconnect();
      engineFilter = null;
    }
    if (engineGain) {
      engineGain.disconnect();
      engineGain = null;
    }
  };

  const ensureEngineNodes = (ctx: AudioContext, out: GainNode): void => {
    if (engineOsc || destroyed) return;
    try {
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 84;

      engineSubOsc = ctx.createOscillator();
      engineSubOsc.type = 'triangle';
      engineSubOsc.frequency.value = 42;

      engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 240;
      engineFilter.Q.value = 1.4;

      engineGain = ctx.createGain();
      engineGain.gain.value = 0.0001;

      engineOsc.connect(engineFilter);
      engineSubOsc.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(out);

      engineOsc.start();
      engineSubOsc.start();
    } catch {
      stopEngineNodes();
    }
  };

  const suspendEngine = (): void => {
    if (!engineGain || !sharedCtx) return;
    const t = sharedCtx.currentTime;
    engineGain.gain.cancelScheduledValues(t);
    engineGain.gain.setTargetAtTime(0.0001, t, 0.06);
  };

  const unsubMute = onAudioMuteChange((isMuted) => {
    if (isMuted) suspendEngine();
  });

  return {
    playCountdown(step: number): void {
      if (destroyed) return;
      const audio = getOutput();
      if (!audio) return;
      // Warm ascending countdown tone: 3 -> 440 Hz, 2 -> 494 Hz, 1 -> 554 Hz
      const baseFreq = step === 1 ? 554.37 : step === 2 ? 493.88 : 440;
      playTone(audio.ctx, audio.out, {
        type: 'triangle',
        freqStart: baseFreq,
        duration: 0.14,
        gain: 0.28,
      });
      playTone(audio.ctx, audio.out, {
        type: 'sine',
        freqStart: baseFreq * 2,
        duration: 0.09,
        gain: 0.09,
      });
    },

    playGo(): void {
      if (destroyed) return;
      const audio = getOutput();
      if (!audio) return;
      // Energetic major-chord takeoff fanfare + brief turbine whoosh
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        playTone(audio.ctx, audio.out, {
          type: 'triangle',
          freqStart: freq,
          delay: idx * 0.035,
          duration: 0.24,
          gain: 0.22,
        });
      });
      playNoise(audio.ctx, audio.out, {
        filterType: 'bandpass',
        freqStart: 350,
        freqEnd: 1600,
        q: 1.2,
        duration: 0.26,
        gain: 0.14,
      });
    },

    playCoin(): void {
      if (destroyed) return;
      const audio = getOutput();
      if (!audio) return;
      const now = Date.now();
      coinStreak = now - lastCoinMs < 1100 ? Math.min(coinStreak + 1, 6) : 0;
      lastCoinMs = now;
      const pitchMul = Math.pow(1.045, coinStreak);

      // Classic crisp glassy two-note arcade coin chime
      playTone(audio.ctx, audio.out, {
        type: 'sine',
        freqStart: 987.77 * pitchMul, // B5
        duration: 0.085,
        gain: 0.26,
      });
      playTone(audio.ctx, audio.out, {
        type: 'sine',
        freqStart: 1318.51 * pitchMul, // E6
        delay: 0.055,
        duration: 0.19,
        gain: 0.28,
      });
      playTone(audio.ctx, audio.out, {
        type: 'triangle',
        freqStart: 2637.02 * pitchMul, // E7 shimmer
        delay: 0.055,
        duration: 0.11,
        gain: 0.07,
      });
    },

    playMagnet(): void {
      if (destroyed) return;
      const audio = getOutput();
      if (!audio) return;
      // Futuristic magnetic hum sweep
      playTone(audio.ctx, audio.out, {
        type: 'sine',
        freqStart: 280,
        freqEnd: 880,
        duration: 0.34,
        gain: 0.24,
      });
      playTone(audio.ctx, audio.out, {
        type: 'triangle',
        freqStart: 420,
        freqEnd: 1320,
        delay: 0.04,
        duration: 0.3,
        gain: 0.14,
      });
    },

    playDoubleScore(): void {
      if (destroyed) return;
      const audio = getOutput();
      if (!audio) return;
      // Energizing 2X ascending arpeggio
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
      notes.forEach((freq, idx) => {
        playTone(audio.ctx, audio.out, {
          type: 'triangle',
          freqStart: freq,
          delay: idx * 0.045,
          duration: 0.18,
          gain: 0.2,
        });
      });
    },

    playRepair(): void {
      if (destroyed) return;
      const audio = getOutput();
      if (!audio) return;
      // Warm healing triad
      const notes = [349.23, 440, 523.25, 698.46];
      notes.forEach((freq, idx) => {
        playTone(audio.ctx, audio.out, {
          type: 'sine',
          freqStart: freq,
          delay: idx * 0.055,
          duration: 0.25,
          gain: 0.22,
        });
      });
    },

    playBoost(): void {
      if (destroyed) return;
      const audio = getOutput();
      if (!audio) return;
      playTone(audio.ctx, audio.out, {
        type: 'sawtooth',
        freqStart: 220,
        freqEnd: 920,
        duration: 0.26,
        gain: 0.12,
      });
      playNoise(audio.ctx, audio.out, {
        filterType: 'bandpass',
        freqStart: 500,
        freqEnd: 2400,
        q: 1.4,
        duration: 0.28,
        gain: 0.16,
      });
    },

    playHit(): void {
      if (destroyed) return;
      const audio = getOutput();
      if (!audio) return;
      // Punchy low impact thump + short crunch
      playTone(audio.ctx, audio.out, {
        type: 'sawtooth',
        freqStart: 155,
        freqEnd: 46,
        duration: 0.2,
        gain: 0.34,
        attack: 0.004,
      });
      playNoise(audio.ctx, audio.out, {
        filterType: 'lowpass',
        freqStart: 950,
        freqEnd: 180,
        duration: 0.16,
        gain: 0.28,
      });
    },

    playShield(): void {
      if (destroyed) return;
      const audio = getOutput();
      if (!audio) return;
      // Crystalline metallic deflect ping
      playTone(audio.ctx, audio.out, {
        type: 'sine',
        freqStart: 784,
        freqEnd: 1174.66,
        duration: 0.22,
        gain: 0.26,
      });
      playTone(audio.ctx, audio.out, {
        type: 'triangle',
        freqStart: 1568,
        freqEnd: 1046.5,
        delay: 0.02,
        duration: 0.2,
        gain: 0.14,
      });
    },

    playBlocked(): void {
      if (destroyed) return;
      const audio = getOutput();
      if (!audio) return;
      // Soft muted bump when trying to enter opponent's cell
      playTone(audio.ctx, audio.out, {
        type: 'sine',
        freqStart: 190,
        freqEnd: 115,
        duration: 0.08,
        gain: 0.2,
      });
    },

    playCrash(): void {
      if (destroyed) return;
      suspendEngine();
      const audio = getOutput();
      if (!audio) return;
      // Deep explosion boom + descending rumble
      playNoise(audio.ctx, audio.out, {
        filterType: 'lowpass',
        freqStart: 1300,
        freqEnd: 95,
        duration: 0.68,
        gain: 0.45,
      });
      playTone(audio.ctx, audio.out, {
        type: 'sawtooth',
        freqStart: 120,
        freqEnd: 28,
        duration: 0.62,
        gain: 0.34,
        attack: 0.004,
      });
      playTone(audio.ctx, audio.out, {
        type: 'sine',
        freqStart: 85,
        freqEnd: 24,
        duration: 0.72,
        gain: 0.32,
      });
    },

    playFinish(): void {
      if (destroyed) return;
      suspendEngine();
      const audio = getOutput();
      if (!audio) return;
      // Uplifting JetBrains Air landing fanfare
      const melody = [
        { freq: 523.25, delay: 0, dur: 0.22 }, // C5
        { freq: 659.25, delay: 0.1, dur: 0.22 }, // E5
        { freq: 783.99, delay: 0.2, dur: 0.24 }, // G5
        { freq: 1046.5, delay: 0.32, dur: 0.52 }, // C6
      ];
      for (const note of melody) {
        playTone(audio.ctx, audio.out, {
          type: 'triangle',
          freqStart: note.freq,
          delay: note.delay,
          duration: note.dur,
          gain: 0.22,
        });
        playTone(audio.ctx, audio.out, {
          type: 'sine',
          freqStart: note.freq * 0.5,
          delay: note.delay,
          duration: note.dur,
          gain: 0.1,
        });
      }
    },

    updateEngine(throttle: number, active: boolean): void {
      if (destroyed || !active || muted) {
        suspendEngine();
        return;
      }
      const audio = getOutput();
      if (!audio || audio.ctx.state !== 'running') return;

      ensureEngineNodes(audio.ctx, audio.out);
      if (!engineOsc || !engineSubOsc || !engineFilter || !engineGain) return;

      const clamped = Math.max(0, Math.min(1, throttle));
      const t = audio.ctx.currentTime;
      const targetFreq = 82 + clamped * 64; // 82 Hz cruise -> 146 Hz full GAS
      const targetCutoff = 210 + clamped * 390;
      const targetGain = 0.055 + clamped * 0.055; // subtle, pleasant hum

      engineOsc.frequency.setTargetAtTime(targetFreq, t, 0.08);
      engineSubOsc.frequency.setTargetAtTime(targetFreq * 0.5, t, 0.08);
      engineFilter.frequency.setTargetAtTime(targetCutoff, t, 0.08);
      engineGain.gain.setTargetAtTime(targetGain, t, 0.08);
    },

    suspendEngine,

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      unsubMute();
      stopEngineNodes();
    },
  };
}
