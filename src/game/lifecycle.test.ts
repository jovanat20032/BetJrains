import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackData } from '../../shared/types';

const sceneStats = {
  created: 0,
  disposed: 0,
  coinEffects: 0,
  obstacleEffects: 0,
  shieldEffects: 0,
  boostEffects: 0,
  magnetEffects: 0,
  doubleScoreEffects: 0,
  repairEffects: 0,
  crashEffects: 0,
  landingFrames: 0,
  opponentScore: 0,
};

vi.mock('./scene', () => {
  class MockRaceScene {
    private container: HTMLElement;
    private canvas: HTMLCanvasElement;
    private isDisposed = false;

    constructor(container: HTMLElement) {
      this.container = container;
      this.canvas = document.createElement('canvas');
      this.container.appendChild(this.canvas);
      sceneStats.created += 1;
    }

    markObjectsCollected(): void {}
    markCoinsCollected(): void {}
    triggerCoinEffect(): void {
      sceneStats.coinEffects += 1;
    }
    triggerObstacleEffect(): void {
      sceneStats.obstacleEffects += 1;
    }
    triggerShieldEffect(): void {
      sceneStats.shieldEffects += 1;
    }
    triggerBoostEffect(): void {
      sceneStats.boostEffects += 1;
    }
    triggerMagnetEffect(): void {
      sceneStats.magnetEffects += 1;
    }
    triggerDoubleScoreEffect(): void {
      sceneStats.doubleScoreEffects += 1;
    }
    triggerRepairEffect(): void {
      sceneStats.repairEffects += 1;
    }
    triggerCrashEffect(): void {
      sceneStats.crashEffects += 1;
    }
    render(): void {}
    setOpponentSnapshot(): void {}
    setOpponentScore(points: number): void {
      sceneStats.opponentScore = points;
    }
    triggerOpponentPickupEffect(): void {}
    triggerOpponentCrashEffect(): void {}
    triggerBlockedEffect(): void {}
    renderLanding(): void {
      sceneStats.landingFrames += 1;
    }

    dispose(): void {
      if (this.isDisposed) return;
      this.isDisposed = true;
      sceneStats.disposed += 1;
      if (this.canvas.parentElement === this.container) {
        this.container.removeChild(this.canvas);
      }
    }
  }

  return { RaceScene: MockRaceScene, LANDING_TOTAL_MS: 1000 };
});

import { startRace } from './index';

describe('startRace lifecycle & VFX wiring (Phase 3 & v2)', () => {
  let nextRafId = 1;
  let rafQueue = new Map<number, FrameRequestCallback>();

  beforeEach(() => {
    sceneStats.created = 0;
    sceneStats.disposed = 0;
    sceneStats.coinEffects = 0;
    sceneStats.obstacleEffects = 0;
    sceneStats.shieldEffects = 0;
    sceneStats.boostEffects = 0;
    sceneStats.magnetEffects = 0;
    sceneStats.doubleScoreEffects = 0;
    sceneStats.repairEffects = 0;
    sceneStats.crashEffects = 0;
    sceneStats.landingFrames = 0;
    nextRafId = 1;
    rafQueue = new Map();

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafQueue.delete(id);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const flushRaf = (timestampMs: number): void => {
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) {
      cb(timestampMs);
    }
  };

  it('cleanly tears down 20 consecutive startRace -> destroy() lifecycles without leaks', () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');

    const container = document.createElement('div');
    const track: TrackData = {
      track_version: 2,
      length_z: 600,
      min_possible_time_ms: 8000,
      objects: [],
    };

    for (let i = 0; i < 20; i++) {
      const handle = startRace(
        container,
        {
          track,
          ghost: null,
          agent: 'claude-code',
          planeId: 'claude-plane',
          theme: 'pycharm',
          input: {
            read: () => ({ dx: 0, dy: 0, throttle: 1 }),
            destroy: () => {},
          },
        },
        {
          onState: () => {},
          onPosition: () => {},
        },
      );

      expect(container.children.length).toBe(1);
      flushRaf(1000 + i * 50);
      flushRaf(1016 + i * 50);

      handle.destroy();
      handle.destroy();

      expect(container.children.length).toBe(0);
      expect(rafQueue.size).toBe(0);
    }

    expect(sceneStats.created).toBe(20);
    expect(sceneStats.disposed).toBe(20);

    const addedVis = addSpy.mock.calls.filter(([ev]) => ev === 'visibilitychange').length;
    const removedVis = removeSpy.mock.calls.filter(([ev]) => ev === 'visibilitychange').length;
    expect(addedVis).toBe(20);
    expect(removedVis).toBe(20);
  });

  it('triggers coin, shield, obstacle, boost, powerup, repair, and crash VFX hooks', async () => {
    const container = document.createElement('div');
    const track: TrackData = {
      track_version: 2,
      length_z: 420,
      min_possible_time_ms: 1000,
      objects: [
        { id: 'c1', type: 'coin', z: 30, col: 1, level: 1 },
        { id: 'm1', type: 'magnet', z: 50, col: 1, level: 1 },
        { id: 'd1', type: 'double-score', z: 70, col: 1, level: 1 },
        { id: 'b1', type: 'boost', z: 90, col: 1, level: 1 },
        { id: 'o1', type: 'obstacle', z: 130, col: 1, level: 1 }, // ChatGPT shield absorbs HP
        { id: 'o2', type: 'obstacle', z: 180, col: 1, level: 1 }, // HP 2 -> 1 (smoke)
        { id: 'r1', type: 'repair-kit', z: 220, col: 1, level: 1 }, // HP 1 -> 2
        { id: 'o3', type: 'obstacle', z: 260, col: 1, level: 1 }, // HP 2 -> 1
        { id: 'o4', type: 'obstacle', z: 320, col: 1, level: 1 }, // HP 1 -> 0 (crash!)
      ],
    };

    const handle = startRace(
      container,
      {
        track,
        ghost: null,
        agent: 'chatgpt',
        planeId: 'chatgpt-spitfire',
        theme: 'goland',
        input: {
          read: () => ({ dx: 0, dy: 0, throttle: 1 }),
          destroy: () => {},
        },
      },
      {
        onState: () => {},
        onPosition: () => {},
      },
    );

    let nowMs = 0;
    for (let f = 0; f < 1000 && rafQueue.size > 0; f++) {
      nowMs += 16.6667;
      flushRaf(nowMs);
    }

    const res = await handle.result;
    expect(res.crashed).toBe(true);
    expect((res.scoreClient ?? 0)).toBeGreaterThan(0);
    expect(res.coinsClient).toBe(1);
    expect(sceneStats.coinEffects).toBe(1);
    expect(sceneStats.magnetEffects).toBe(1);
    expect(sceneStats.doubleScoreEffects).toBe(1);
    expect(sceneStats.boostEffects).toBe(1);
    expect(sceneStats.shieldEffects).toBe(1);
    expect(sceneStats.obstacleEffects).toBe(2); // o2 and o3
    expect(sceneStats.repairEffects).toBe(1);
    expect(sceneStats.crashEffects).toBe(1); // o4

    handle.destroy();
    expect(container.children.length).toBe(0);
  });

  it('plays the landing animation after crossing the finish line before resolving the result', async () => {
    const container = document.createElement('div');
    const track: TrackData = {
      track_version: 1,
      length_z: 120,
      min_possible_time_ms: 1000,
      objects: [{ id: 'c1', type: 'coin', z: 30, col: 1, level: 1 }],
    };
    let finishedAtFrame = -1;
    let resolvedAtFrame = -1;
    let frame = 0;
    const handle = startRace(
      container,
      {
        track,
        ghost: null,
        agent: 'junie',
        planeId: 'junie-ufo',
        theme: 'pycharm',
        input: { read: () => ({ dx: 0, dy: 0, throttle: 1 }), destroy: () => {} },
      },
      {
        onState: (s) => {
          if (s.phase === 'finished' && finishedAtFrame < 0) finishedAtFrame = frame;
        },
        onPosition: () => {},
      },
    );
    void handle.result.then(() => {
      resolvedAtFrame = frame;
    });

    let nowMs = 0;
    for (; frame < 1000 && rafQueue.size > 0; frame++) {
      nowMs += 16.6667;
      flushRaf(nowMs);
      await Promise.resolve();
    }

    const res = await handle.result;
    expect(res.crashed ?? false).toBe(false);
    expect(finishedAtFrame).toBeGreaterThan(0);
    // LANDING_TOTAL_MS is 1000 in this mock: ~60 frames of landing before the result is handed over
    expect(sceneStats.landingFrames).toBeGreaterThanOrEqual(59);
    expect(resolvedAtFrame - finishedAtFrame).toBeGreaterThanOrEqual(59);
    handle.destroy();
  });
  it('vs agent: reports the agent finishing mid-race and attaches its final result to the race result', async () => {
    const container = document.createElement('div');
    const track: TrackData = { track_version: 1, length_z: 150, min_possible_time_ms: 1000, objects: [] };
    const run = async (playerThrottle: number) => {
      const ends: Array<{ points: number; crashed: boolean }> = [];
      let playerFinished = false;
      let agentEndedBeforePlayer = false;
      const handle = startRace(
        container,
        {
          track,
          ghost: null,
          agent: 'claude-code',
          planeId: 'claude-plane',
          theme: 'pycharm',
          input: { read: () => ({ dx: 0, dy: 0, throttle: playerThrottle }), destroy: () => {} },
          opponent: { nickname: 'Junie', agent: 'junie' },
        },
        {
          onState: (s) => {
            if (s.phase === 'finished') playerFinished = true;
          },
          onPosition: () => {},
          onOpponentEnd: (r) => {
            ends.push(r);
            if (!playerFinished) agentEndedBeforePlayer = true;
          },
        },
      );
      let nowMs = 0;
      for (let frame = 0; frame < 2000 && rafQueue.size > 0; frame++) {
        nowMs += 16.6667;
        flushRaf(nowMs);
        await Promise.resolve();
      }
      const res = await handle.result;
      handle.destroy();
      return { res, ends, agentEndedBeforePlayer };
    };

    // Slow player: the agent (cruise gas 0.6) reaches the finish first and is announced during the race.
    const slow = await run(0);
    expect(slow.agentEndedBeforePlayer).toBe(true);
    expect(slow.ends).toHaveLength(1);
    expect(slow.res.opponent).toMatchObject({ crashed: false });
    expect(slow.res.opponent!.points).toBeGreaterThan(0);
    expect(sceneStats.opponentScore).toBeGreaterThan(0);

    // Fast player: finishes first; the agent's race is completed in the background for the result screen.
    const fast = await run(1);
    expect(fast.agentEndedBeforePlayer).toBe(false);
    expect(fast.res.opponent).toMatchObject({ crashed: false });
    expect(fast.res.opponent!.timeMs).toBeGreaterThan(fast.res.timeMs);
  });
});
