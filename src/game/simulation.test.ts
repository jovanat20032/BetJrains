import { describe, expect, it } from 'vitest';
import {
  CELL_SIZE,
  POS_SCALE,
  SIM_HZ,
  TIMETRAVEL_MAX_MS,
  TIMETRAVEL_MIN_MS,
} from '../../shared/constants';
import { countCoins, validatePath } from '../../shared/scoring';
import testTrackRaw from '../../shared/track.test.json';
import type { RaceInput, TrackData } from '../../shared/types';
import { COUNTDOWN_TOTAL_MS, FIXED_DT_MS, RaceSimulation } from './simulation';

const testTrack = testTrackRaw as TrackData;

const NEUTRAL: RaceInput = { dx: 0, dy: 0, throttle: 0 };

function skipCountdown(sim: RaceSimulation, throttle = 0): void {
  const steps = Math.round(COUNTDOWN_TOTAL_MS / FIXED_DT_MS);
  for (let i = 0; i < steps; i++) {
    sim.step({ dx: 0, dy: 0, throttle });
  }
}

describe('RaceSimulation (Phase 1)', () => {
  it('runs 3-2-1 countdown and ignores movement until racing starts', () => {
    const sim = new RaceSimulation(testTrack, 'claude-code');
    expect(sim.getRaceState().phase).toBe('countdown');
    expect(sim.getRaceState().countdown).toBe(3);

    // Push directional input during countdown — plane must stay at (0, 0, 0)
    for (let i = 0; i < SIM_HZ; i++) {
      sim.step({ dx: 1, dy: 1, throttle: 1 });
    }
    expect(sim.getRaceState().phase).toBe('countdown');
    expect(sim.getRaceState().countdown).toBe(2);
    expect(sim.getPlanePosition()).toEqual({ t: 0, z: 0, x: 0, y: 0 });

    // Finish remaining 2 seconds of countdown
    for (let i = 0; i < SIM_HZ * 2; i++) {
      sim.step(NEUTRAL);
    }
    expect(sim.getRaceState().phase).toBe('racing');
    expect(sim.getRaceState().countdown).toBe(0);
  });

  it('locks timetravel duration at transition start regardless of mid-transition throttle changes', () => {
    const emptyTrack: TrackData = {
      track_version: 1,
      length_z: 1000,
      min_possible_time_ms: 10000,
      objects: [],
    };

    // Start transition at throttle = 0 (duration = TIMETRAVEL_MIN_MS = 120 ms), then slam throttle = 1
    const simFast = new RaceSimulation(emptyTrack, 'claude-code');
    skipCountdown(simFast, 0);
    simFast.step({ dx: 1, dy: 0, throttle: 0 }); // starts transition (120 ms = 7.2 steps)

    // Switch throttle to 1 immediately on next step; must still finish in 120 ms (8th step >= 120 ms)
    for (let i = 1; i < 8; i++) {
      simFast.step({ dx: 1, dy: 0, throttle: 1 });
    }
    expect(simFast.getCurrSnapshot().col).toBe(2);
    expect(simFast.getCurrSnapshot().x).toBeCloseTo(CELL_SIZE, 5);

    // Start transition at throttle = 1 (duration = TIMETRAVEL_MAX_MS = 400 ms), then drop throttle = 0
    const simSlow = new RaceSimulation(emptyTrack, 'claude-code');
    skipCountdown(simSlow, 1);
    simSlow.step({ dx: 1, dy: 0, throttle: 1 }); // starts transition (TIMETRAVEL_MAX_MS)

    const fullSteps = Math.round(TIMETRAVEL_MAX_MS / FIXED_DT_MS);
    const halfSteps = Math.floor(fullSteps / 2);

    // At halfSteps (200 ms), plane must be halfway (x ≈ CELL_SIZE / 2), NOT arrived yet
    for (let i = 1; i < halfSteps; i++) {
      simSlow.step({ dx: 1, dy: 0, throttle: 0 });
    }
    expect(simSlow.getCurrSnapshot().col).toBe(1);
    expect(simSlow.getCurrSnapshot().x).toBeCloseTo(CELL_SIZE * 0.5, 2);

    // At fullSteps (400 ms), plane must arrive at col 2
    for (let i = halfSteps; i < fullSteps; i++) {
      simSlow.step({ dx: 1, dy: 0, throttle: 0 });
    }
    expect(simSlow.getCurrSnapshot().col).toBe(2);
    expect(simSlow.getCurrSnapshot().x).toBeCloseTo(CELL_SIZE, 5);
  });

  it('moves diagonally linearly in the exact same timetravel duration as cardinal moves', () => {
    const emptyTrack: TrackData = {
      track_version: 1,
      length_z: 1000,
      min_possible_time_ms: 10000,
      objects: [],
    };
    const sim = new RaceSimulation(emptyTrack, 'claude-code');
    skipCountdown(sim, 0);

    // Start diagonal move (-1, +1) at throttle = 0 (duration = 120 ms)
    sim.step({ dx: -1, dy: 1, throttle: 0 });
    // After 3.6 steps? Check step 3 (50 ms => u = 50 / 120)
    sim.step(NEUTRAL);
    sim.step(NEUTRAL);
    const mid = sim.getCurrSnapshot();
    const expectedU = (3 * FIXED_DT_MS) / TIMETRAVEL_MIN_MS;
    expect(mid.x).toBeCloseTo(-CELL_SIZE * expectedU, 4);
    expect(mid.y).toBeCloseTo(CELL_SIZE * expectedU, 4);

    // Complete 120 ms (total 8 steps = 133.33 ms)
    for (let i = 3; i < 8; i++) {
      sim.step(NEUTRAL);
    }
    expect(sim.getCurrSnapshot().col).toBe(0);
    expect(sim.getCurrSnapshot().level).toBe(2);
    expect(sim.getCurrSnapshot().x).toBeCloseTo(-CELL_SIZE, 5);
    expect(sim.getCurrSnapshot().y).toBeCloseTo(CELL_SIZE, 5);
  });

  it('does not repeat held direction, buffers at most 1 queued input, and clamps at edges', () => {
    const emptyTrack: TrackData = {
      track_version: 1,
      length_z: 1000,
      min_possible_time_ms: 10000,
      objects: [],
    };
    const sim = new RaceSimulation(emptyTrack, 'claude-code');
    skipCountdown(sim, 0);

    // Move left once to col 0 and hold left for 20 steps: must stop at col 0
    for (let i = 0; i < 20; i++) {
      sim.step({ dx: -1, dy: 0, throttle: 0 });
    }
    expect(sim.getCurrSnapshot().col).toBe(0);

    // Edge clamp: at col 0, level 1, pressing (-1, +1) should ignore x and move up to level 2
    sim.step({ dx: -1, dy: 1, throttle: 0 });
    for (let i = 0; i < 10; i++) {
      sim.step(NEUTRAL);
    }
    expect(sim.getCurrSnapshot().col).toBe(0);
    expect(sim.getCurrSnapshot().level).toBe(2);

    // From col 0, tap right (starts 0->1), release, tap right again mid-transition (queues 1->2)
    sim.step({ dx: 1, dy: 0, throttle: 0 });
    sim.step(NEUTRAL);
    sim.step({ dx: 1, dy: 0, throttle: 0 }); // queued!
    sim.step(NEUTRAL);
    for (let i = 0; i < 16; i++) {
      sim.step(NEUTRAL);
    }
    expect(sim.getCurrSnapshot().col).toBe(2);
  });

  it('collects coins, slows on obstacles without dying, and accelerates on boosts', () => {
    const customTrack: TrackData = {
      track_version: 1,
      length_z: 400,
      min_possible_time_ms: 4000,
      objects: [
        { id: 'c1', type: 'coin', z: 20, col: 1, level: 1 },
        { id: 'o1', type: 'obstacle', z: 50, col: 1, level: 1 },
        { id: 'b1', type: 'boost', z: 120, col: 1, level: 1 },
      ],
    };

    const sim = new RaceSimulation(customTrack, 'claude-code');
    skipCountdown(sim, 1);

    let sawCoin = false;
    let sawObstacle = false;
    let sawBoost = false;
    let speedDuringObstacle = Infinity;
    let speedDuringBoost = 0;

    while (sim.getPhase() !== 'finished') {
      const ev = sim.step({ dx: 0, dy: 0, throttle: 1 });
      if (ev.collectedCoinIds.includes('c1')) sawCoin = true;
      if (ev.hitObstacleIds.includes('o1')) sawObstacle = true;
      if (ev.hitBoostIds.includes('b1')) sawBoost = true;

      const snap = sim.getCurrSnapshot();
      if (snap.obstaclePenaltyMs > 0) {
        speedDuringObstacle = Math.min(speedDuringObstacle, snap.speed);
      }
      if (snap.boostTimerMs > 0) {
        speedDuringBoost = Math.max(speedDuringBoost, snap.speed);
      }
    }

    expect(sawCoin).toBe(true);
    expect(sawObstacle).toBe(true);
    expect(sawBoost).toBe(true);
    expect(speedDuringObstacle).toBeLessThan(35);
    expect(speedDuringBoost).toBeGreaterThan(75);
    expect(sim.getResult()?.coinsClient).toBe(1);
  });

  it('produces identical deterministic results and valid path format on shared/track.test.json', () => {
    const runOnce = () => {
      const sim = new RaceSimulation(testTrack, 'claude-code');
      skipCountdown(sim, 0);
      let stepIdx = 0;
      while (sim.getPhase() !== 'finished') {
        const dx = stepIdx === 120 ? -1 : stepIdx === 600 ? 1 : 0;
        const dy = stepIdx === 120 ? 1 : 0;
        sim.step({ dx, dy, throttle: 0.85 });
        stepIdx += 1;
      }
      return sim.getResult()!;
    };

    const resA = runOnce();
    const resB = runOnce();

    expect(resA).toEqual(resB);
    expect(resA.timeMs).toBeGreaterThan(testTrack.min_possible_time_ms);
    expect(resA.coinsClient).toBe(countCoins(resA.path, testTrack, 'claude-code'));
    expect(validatePath(resA.path, testTrack, resA.timeMs, 'claude-code')).toEqual({ ok: true });

    // Verify path integrity: multiple of 4, starts at t=0 z=0, ends at timeMs & length_z*POS_SCALE, monotonic t
    expect(resA.path.length % 4).toBe(0);
    expect(resA.path[0]).toBe(0);
    expect(resA.path[1]).toBe(0);
    expect(resA.path[resA.path.length - 4]).toBe(resA.timeMs);
    expect(resA.path[resA.path.length - 3]).toBe(testTrack.length_z * POS_SCALE);

    for (let i = 4; i < resA.path.length; i += 4) {
      expect(resA.path[i]).toBeGreaterThan(resA.path[i - 4]);
      expect(resA.path[i + 1]).toBeGreaterThanOrEqual(resA.path[i - 3]);
    }

    const sizeKb = JSON.stringify(resA.path).length / 1024;
    expect(sizeKb).toBeLessThan(15);
  });
});
