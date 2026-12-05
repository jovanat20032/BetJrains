import { describe, expect, it } from 'vitest';
import {
  AGENT_BOOSTS,
  CELL_SIZE,
  COIN_VALUE_MS,
  POS_SCALE,
  SIM_HZ,
  TIMETRAVEL_MAX_MS,
  TIMETRAVEL_MIN_MS,
} from '../../shared/constants';
import mockGhostRaw from '../../shared/mocks/ghost.json';
import { countCoins, validatePath } from '../../shared/scoring';
import realTrackRaw from '../../shared/track.json';
import testTrackRaw from '../../shared/track.test.json';
import type { AgentId, Dir, Ghost, RaceInput, TrackData } from '../../shared/types';
import { computeGhostDeltaMs } from './index';
import { COUNTDOWN_TOTAL_MS, FIXED_DT_MS, FIXED_DT_SEC, RaceSimulation } from './simulation';

const realTrack = realTrackRaw as TrackData;
const testTrack = testTrackRaw as TrackData;
const mockGhost = mockGhostRaw as Ghost;

const NEUTRAL: RaceInput = { dx: 0, dy: 0, throttle: 0 };

function skipCountdown(sim: RaceSimulation, throttle = 0): void {
  const steps = Math.round(COUNTDOWN_TOTAL_MS / FIXED_DT_MS);
  for (let i = 0; i < steps; i++) {
    sim.step({ dx: 0, dy: 0, throttle });
  }
}

describe('RaceSimulation (Phase 1 & Phase 2)', () => {
  it('runs 3-2-1 countdown and ignores movement until racing starts', () => {
    const sim = new RaceSimulation(testTrack, 'claude-code');
    expect(sim.getRaceState().phase).toBe('countdown');
    expect(sim.getRaceState().countdown).toBe(3);

    for (let i = 0; i < SIM_HZ; i++) {
      sim.step({ dx: 1, dy: 1, throttle: 1 });
    }
    expect(sim.getRaceState().phase).toBe('countdown');
    expect(sim.getRaceState().countdown).toBe(2);
    expect(sim.getPlanePosition()).toEqual({ t: 0, z: 0, x: 0, y: 0 });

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

    const simFast = new RaceSimulation(emptyTrack, 'claude-code');
    skipCountdown(simFast, 0);
    simFast.step({ dx: 1, dy: 0, throttle: 0 });

    for (let i = 1; i < 8; i++) {
      simFast.step({ dx: 1, dy: 0, throttle: 1 });
    }
    expect(simFast.getCurrSnapshot().col).toBe(2);
    expect(simFast.getCurrSnapshot().x).toBeCloseTo(CELL_SIZE, 5);

    const simSlow = new RaceSimulation(emptyTrack, 'claude-code');
    skipCountdown(simSlow, 1);
    simSlow.step({ dx: 1, dy: 0, throttle: 1 });

    const fullSteps = Math.round(TIMETRAVEL_MAX_MS / FIXED_DT_MS);
    const halfSteps = Math.floor(fullSteps / 2);

    for (let i = 1; i < halfSteps; i++) {
      simSlow.step({ dx: 1, dy: 0, throttle: 0 });
    }
    expect(simSlow.getCurrSnapshot().col).toBe(1);
    expect(simSlow.getCurrSnapshot().x).toBeCloseTo(CELL_SIZE * 0.5, 2);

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

    sim.step({ dx: -1, dy: 1, throttle: 0 });
    sim.step(NEUTRAL);
    sim.step(NEUTRAL);
    const mid = sim.getCurrSnapshot();
    const expectedU = (3 * FIXED_DT_MS) / TIMETRAVEL_MIN_MS;
    expect(mid.x).toBeCloseTo(-CELL_SIZE * expectedU, 4);
    expect(mid.y).toBeCloseTo(CELL_SIZE * expectedU, 4);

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

    for (let i = 0; i < 20; i++) {
      sim.step({ dx: -1, dy: 0, throttle: 0 });
    }
    expect(sim.getCurrSnapshot().col).toBe(0);

    sim.step({ dx: -1, dy: 1, throttle: 0 });
    for (let i = 0; i < 10; i++) {
      sim.step(NEUTRAL);
    }
    expect(sim.getCurrSnapshot().col).toBe(0);
    expect(sim.getCurrSnapshot().level).toBe(2);

    sim.step({ dx: 1, dy: 0, throttle: 0 });
    sim.step(NEUTRAL);
    sim.step({ dx: 1, dy: 0, throttle: 0 });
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

    const sim = new RaceSimulation(customTrack, 'gemini');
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

    // Verify speed-multiplier start/end keyframes are recorded in path (Osoba 4 requirement)
    const path = sim.getResult()!.path;
    const samples: Array<{ t: number; z: number }> = [];
    for (let i = 0; i < path.length; i += 4) {
      samples.push({ t: path[i], z: path[i + 1] });
    }
    const obsStart = samples.find((s) => Math.abs(s.z - 50 * POS_SCALE) <= 2);
    const boostStart = samples.find((s) => Math.abs(s.z - 120 * POS_SCALE) <= 2);
    expect(obsStart).toBeDefined();
    expect(boostStart).toBeDefined();
    // Expiry keyframes (~700ms after obstacle hit, ~1500ms after boost hit)
    expect(samples.some((s) => Math.abs(s.t - (obsStart!.t + 700)) <= 20)).toBe(true);
    expect(samples.some((s) => Math.abs(s.t - (boostStart!.t + 1500)) <= 20)).toBe(true);
    expect(validatePath(path, customTrack, sim.getResult()!.timeMs, 'gemini')).toEqual({ ok: true });
  });

  it('applies ChatGPT shield to the first obstacle only', () => {
    const track: TrackData = {
      track_version: 1,
      length_z: 300,
      min_possible_time_ms: 3000,
      objects: [
        { id: 'o1', type: 'obstacle', z: 40, col: 1, level: 1 },
        { id: 'o2', type: 'obstacle', z: 120, col: 1, level: 1 },
      ],
    };
    const sim = new RaceSimulation(track, 'chatgpt');
    skipCountdown(sim, 1);

    const absorbed: string[] = [];
    const slowed: string[] = [];
    while (sim.getPhase() !== 'finished') {
      const ev = sim.step({ dx: 0, dy: 0, throttle: 1 });
      absorbed.push(...ev.shieldAbsorbedObstacleIds);
      slowed.push(...ev.hitObstacleIds);
    }

    expect(absorbed).toEqual(['o1']);
    expect(slowed).toEqual(['o2']);
    const res = sim.getResult()!;
    expect(validatePath(res.path, track, res.timeMs, 'chatgpt')).toEqual({ ok: true });
  });

  it('applies Copilot coin-magnet (radius 4.5 including diagonals) only during first 5s', () => {
    const track: TrackData = {
      track_version: 1,
      length_z: 600,
      min_possible_time_ms: 5000,
      objects: [
        // Diagonal adjacent cell (col 0, level 2 => dist ≈ 4.24 <= 4.5) crossed at t < 5000ms
        { id: 'c-early-diag', type: 'coin', z: 50, col: 0, level: 2 },
        // Same diagonal cell crossed well after 5000ms (at z=450, t > 7500ms) -> must NOT collect
        { id: 'c-late-diag', type: 'coin', z: 450, col: 0, level: 2 },
      ],
    };
    const sim = new RaceSimulation(track, 'copilot');
    skipCountdown(sim, 1);

    const collected: string[] = [];
    while (sim.getPhase() !== 'finished') {
      const ev = sim.step({ dx: 0, dy: 0, throttle: 1 });
      collected.push(...ev.collectedCoinIds);
    }

    expect(collected).toEqual(['c-early-diag']);
    const res = sim.getResult()!;
    expect(res.coinsClient).toBe(countCoins(res.path, track, 'copilot'));
    expect(validatePath(res.path, track, res.timeMs, 'copilot')).toEqual({ ok: true });
  });

  it('applies Gemini 0.6x fast-travel (72ms at throttle=0) in first 5s and records valid keyframes', () => {
    const track: TrackData = {
      track_version: 1,
      length_z: 500,
      min_possible_time_ms: 5000,
      objects: [
        { id: 'c-right', type: 'coin', z: 30, col: 2, level: 1 },
      ],
    };
    const sim = new RaceSimulation(track, 'gemini');
    skipCountdown(sim, 0);

    // At throttle = 0, Gemini transition = 120 * 0.6 = 72 ms (~4.32 steps -> arrives on step 5)
    const fastDuration = TIMETRAVEL_MIN_MS * AGENT_BOOSTS.gemini.timetravelMult;
    expect(fastDuration).toBe(72);

    sim.step({ dx: 1, dy: 0, throttle: 0 });
    for (let i = 1; i < 5; i++) {
      sim.step(NEUTRAL);
    }
    expect(sim.getCurrSnapshot().col).toBe(2);

    while (sim.getPhase() !== 'finished') {
      sim.step({ dx: 0, dy: 0, throttle: 0.7 });
    }
    const res = sim.getResult()!;
    expect(res.coinsClient).toBe(1);
    expect(res.coinsClient).toBe(countCoins(res.path, track, 'gemini'));
    expect(validatePath(res.path, track, res.timeMs, 'gemini')).toEqual({ ok: true });
  });

  it('applies Claude Code & Junie start-speed boost in first 1.5s', () => {
    const emptyTrack: TrackData = {
      track_version: 1,
      length_z: 800,
      min_possible_time_ms: 8000,
      objects: [],
    };
    const simClaude = new RaceSimulation(emptyTrack, 'claude-code');
    const simChatgpt = new RaceSimulation(emptyTrack, 'chatgpt');
    skipCountdown(simClaude, 1);
    skipCountdown(simChatgpt, 1);

    for (let i = 0; i < SIM_HZ; i++) {
      simClaude.step({ dx: 0, dy: 0, throttle: 1 });
      simChatgpt.step({ dx: 0, dy: 0, throttle: 1 });
    }
    expect(simClaude.getCurrSnapshot().z).toBeGreaterThan(simChatgpt.getCurrSnapshot().z * 1.2);
  });

  it('computes ghostDeltaMs in adjusted time using shared/scoring timeAtZ & coinsAt', () => {
    expect(computeGhostDeltaMs(null, testTrack, 500, 10000, 3)).toBeNull();
    // Past the ghost's own finish (the mock ghost is generated on the current track) there is no delta.
    const ghostEndZ = mockGhost.path[mockGhost.path.length - 3] / POS_SCALE;
    expect(computeGhostDeltaMs(mockGhost, testTrack, ghostEndZ + 50, 40000, 0)).toBeNull();

    // At z = 800, compare a fast coin-rich player vs a slow 0-coin player against mockGhost
    const fastAhead = computeGhostDeltaMs(mockGhost, testTrack, 800, 10000, 10);
    const slowBehind = computeGhostDeltaMs(mockGhost, testTrack, 800, 30000, 0);
    expect(fastAhead).not.toBeNull();
    expect(slowBehind).not.toBeNull();
    expect(fastAhead!).toBeLessThan(0);
    expect(slowBehind!).toBeGreaterThan(0);

    // Extra coin improves delta by exactly -COIN_VALUE_MS
    const delta0 = computeGhostDeltaMs(mockGhost, testTrack, 800, 15000, 0)!;
    const delta1 = computeGhostDeltaMs(mockGhost, testTrack, 800, 15000, 1)!;
    expect(delta1 - delta0).toBe(-COIN_VALUE_MS);
  });

  it('matches server countCoins and passes validatePath across all 5 agents on shared/track.test.json', () => {
    const agents: AgentId[] = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'];

    for (const agent of agents) {
      const sim = new RaceSimulation(testTrack, agent);
      skipCountdown(sim, 0);

      let stepIdx = 0;
      while (sim.getPhase() !== 'finished') {
        // Mix diagonal moves, sudden throttle drop before turn, and buffered chained moves
        let dx: Dir = 0;
        let dy: Dir = 0;
        let throttle = 0.85;

        if (stepIdx >= 20 && stepIdx <= 45) {
          throttle = 0;
          if (stepIdx === 30) {
            dx = 1;
            dy = 1;
          } else if (stepIdx === 33) {
            // Buffered move queued mid-transition after returning to neutral at step 31-32
            dx = -1;
            dy = 0;
          }
        } else if (stepIdx >= 230 && stepIdx <= 255) {
          // Realistic gas release before and during a quick diagonal turn
          throttle = 0;
          if (stepIdx === 240) {
            dx = -1;
            dy = -1;
          }
        } else if (stepIdx === 520) {
          dx = 1;
          dy = 0;
          throttle = 1;
        } else if (stepIdx >= 890 && stepIdx <= 915) {
          throttle = 0.4;
          if (stepIdx === 900) {
            dx = 0;
            dy = 1;
          }
        }

        sim.step({ dx, dy, throttle });
        stepIdx += 1;
      }

      const res = sim.getResult()!;
      expect(res.timeMs).toBeGreaterThan(testTrack.min_possible_time_ms);
      expect(res.path.length % 4).toBe(0);
      expect(res.path[0]).toBe(0);
      expect(res.path[1]).toBe(0);
      expect(res.path[res.path.length - 4]).toBe(res.timeMs);
      expect(res.path[res.path.length - 3]).toBe(testTrack.length_z * POS_SCALE);

      // Exact server parity!
      const serverCoins = countCoins(res.path, testTrack, agent);
      expect(res.coinsClient).toBe(serverCoins);

      const validation = validatePath(res.path, testTrack, res.timeMs, agent);
      expect(validation).toEqual({ ok: true });

      const sizeKb = JSON.stringify(res.path).length / 1024;
      expect(sizeKb).toBeLessThan(15);
    }
  });

  it('completes real shared/track.json v1 within 30-45s with exact server parity for all 5 agents', () => {
    const agents: AgentId[] = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'];

    for (const agent of agents) {
      const sim = new RaceSimulation(realTrack, agent);
      skipCountdown(sim, 1);

      let stepIdx = 0;
      while (sim.getPhase() !== 'finished' && stepIdx < SIM_HZ * 90) {
        let dx: Dir = 0;
        let dy: Dir = 0;
        let throttle = 1;

        // Realistic manoeuvres across realTrack (2300u): brief throttle release before turns
        if (stepIdx >= 110 && stepIdx <= 135) {
          throttle = 0;
          if (stepIdx === 120) {
            dx = 1;
            dy = 0;
          }
        } else if (stepIdx >= 350 && stepIdx <= 375) {
          throttle = 0;
          if (stepIdx === 360) {
            dx = -1;
            dy = 1;
          }
        } else if (stepIdx >= 780 && stepIdx <= 805) {
          throttle = 0.2;
          if (stepIdx === 790) {
            dx = 0;
            dy = -1;
          }
        } else if (stepIdx === 1400) {
          dx = -1;
          dy = 0;
          throttle = 1;
        }

        sim.step({ dx, dy, throttle });
        stepIdx += 1;
      }

      const res = sim.getResult()!;
      expect(res).not.toBeNull();
      expect(res.timeMs).toBeGreaterThanOrEqual(30000);
      expect(res.timeMs).toBeLessThanOrEqual(45000);
      expect(res.timeMs).toBeGreaterThan(realTrack.min_possible_time_ms);

      const serverCoins = countCoins(res.path, realTrack, agent);
      expect(res.coinsClient).toBe(serverCoins);

      const validation = validatePath(res.path, realTrack, res.timeMs, agent);
      expect(validation).toEqual({ ok: true });

      const sizeKb = JSON.stringify(res.path).length / 1024;
      expect(sizeKb).toBeLessThan(15);
    }
  });

  it('produces identical RaceResult under 60 Hz and 120 Hz fixed-timestep accumulators', () => {
    const runAtRefreshHz = (refreshHz: number) => {
      const sim = new RaceSimulation(realTrack, 'gemini');
      const frameDtSec = 1 / refreshHz;
      let accSec = 0;
      let stepIdx = 0;

      while (sim.getPhase() !== 'finished' && stepIdx < SIM_HZ * 90) {
        accSec += frameDtSec;
        while (accSec >= FIXED_DT_SEC && sim.getPhase() !== 'finished') {
          accSec -= FIXED_DT_SEC;
          const dx: Dir = stepIdx === 240 ? 1 : stepIdx === 600 ? -1 : 0;
          const dy: Dir = stepIdx === 420 ? 1 : 0;
          sim.step({ dx, dy, throttle: 1 });
          stepIdx += 1;
        }
      }
      return sim.getResult()!;
    };

    const res60 = runAtRefreshHz(60);
    const res120 = runAtRefreshHz(120);

    expect(res120.timeMs).toBe(res60.timeMs);
    expect(res120.coinsClient).toBe(res60.coinsClient);
    expect(res120.path).toEqual(res60.path);
  });
});
