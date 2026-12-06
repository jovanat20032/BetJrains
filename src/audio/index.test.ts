import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createRaceSound,
  isAudioMuted,
  setAudioMuted,
  toggleAudioMuted,
  unlockAudio,
} from './index';

afterEach(() => {
  setAudioMuted(false);
  vi.restoreAllMocks();
});

describe('audio sound engine', () => {
  it('persists mute state and toggles cleanly', () => {
    expect(isAudioMuted()).toBe(false);
    expect(toggleAudioMuted()).toBe(true);
    expect(isAudioMuted()).toBe(true);
    expect(toggleAudioMuted()).toBe(false);
    expect(isAudioMuted()).toBe(false);
  });

  it('safely no-ops all sound cues and destroy() when Web Audio is unavailable', () => {
    expect(() => unlockAudio()).not.toThrow();
    const sound = createRaceSound();
    expect(() => {
      sound.playCountdown(3);
      sound.playCountdown(2);
      sound.playCountdown(1);
      sound.playGo();
      sound.playCoin();
      sound.playMagnet();
      sound.playDoubleScore();
      sound.playRepair();
      sound.playBoost();
      sound.playHit();
      sound.playShield();
      sound.playBlocked();
      sound.updateEngine(0.8, true);
      sound.suspendEngine();
      sound.playCrash();
      sound.playFinish();
      sound.destroy();
      sound.destroy();
    }).not.toThrow();
  });
});
