import { describe, expect, it } from 'vitest';
import {
  AGENT_BOOSTS,
  CELL_SIZE,
  COIN_SCORE,
  COIN_VALUE_MS,
  MAX_HP,
  OBSTACLE_PENALTY_MS,
  POS_SCALE,
  SCORE_PER_METER,
  SIM_HZ,
  TIMETRAVEL_MAX_MS,
  TIMETRAVEL_MIN_MS,
} from '../../shared/constants';
import mockGhostRaw from '../../shared/mocks/ghost.json';
import { countCoins, validatePath } from '../../shared/scoring';
import realTrackRaw from '../../shared/track.json';
import testTrackRaw from '../../shared/track.test.json';
import type { AgentId, Dir, Ghost, RaceInput, TrackData } from '../../shared/types';
import { buildV2PreviewTrack } from '../dev/game/v2PreviewTrack';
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
    expect(speedDuringObstacle).toBeLessThan(38);
    expect(speedDuringBoost).toBeGreaterThan(75);
    expect(sim.getHp()).toBe(1);
    expect(sim.isCrashed()).toBe(false);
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
    // Expiry keyframes (~OBSTACLE_PENALTY_MS after obstacle hit, ~1500ms after boost hit)
    expect(samples.some((s) => Math.abs(s.t - (obsStart!.t + OBSTACLE_PENALTY_MS)) <= 20)).toBe(true);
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
        // Mix diagonal moves, throttle release before turn, buffered move, and dodge obstacles
        let dx: Dir = 0;
        let dy: Dir = 0;
        let throttle = 0.85;

        if (stepIdx >= 20 && stepIdx <= 45) {
          throttle = 0;
          if (stepIdx === 30) {
            dx = 1;
            dy = 1; // -> (col 2, level 2)
          } else if (stepIdx === 33) {
            dx = -1;
            dy = 0; // buffered -> (col 1, level 2)
          }
        } else if (stepIdx >= 230 && stepIdx <= 255) {
          throttle = 0;
          if (stepIdx === 240) {
            dx = 1;
            dy = 0; // -> (col 2, level 2) clean lane avoiding center obstacles
          }
        } else if (stepIdx >= 890 && stepIdx <= 915) {
          throttle = 0.4;
          if (stepIdx === 900) {
            dx = -1;
            dy = 0; // -> (col 1, level 2)
          }
        }

        sim.step({ dx, dy, throttle });
        stepIdx += 1;
      }

      const res = sim.getResult()!;
      expect(res.crashed).toBe(false);
      expect(res.timeMs).toBeGreaterThan(testTrack.min_possible_time_ms);
      expect(res.path.length % 4).toBe(0);
      expect(res.path[0]).toBe(0);
      expect(res.path[1]).toBe(0);
      expect(res.path[res.path.length - 4]).toBe(res.timeMs);
      expect(res.path[res.path.length - 3]).toBe(testTrack.length_z * POS_SCALE);

      const serverCoins = countCoins(res.path, testTrack, agent);
      expect(res.coinsClient).toBe(serverCoins);

      const validation = validatePath(res.path, testTrack, res.timeMs, agent);
      expect(validation).toEqual({ ok: true });

      const sizeKb = JSON.stringify(res.path).length / 1024;
      expect(sizeKb).toBeLessThan(15);
    }
  });

  it('completes real shared/track.json within 30-45s with exact server parity for all 5 agents', () => {
    const agents: AgentId[] = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'];

    // Precompute blocked cells per obstacle wave z on realTrack
    const waves = new Map<number, Set<string>>();
    for (const obj of realTrack.objects) {
      if (obj.type !== 'obstacle') continue;
      const set = waves.get(obj.z) ?? new Set<string>();
      set.add(`${obj.col},${obj.level}`);
      waves.set(obj.z, set);
    }
    const waveZs = [...waves.keys()].sort((a, b) => a - b);

    for (const agent of agents) {
      const sim = new RaceSimulation(realTrack, agent);
      skipCountdown(sim, 1);

      let stepIdx = 0;
      let targetCol = 1;
      let targetLevel = 1;
      let lastPlannedWave = -1;
      let prevDx: Dir = 0;
      let prevDy: Dir = 0;

      while (sim.getPhase() !== 'finished' && stepIdx < SIM_HZ * 90) {
        const snap = sim.getCurrSnapshot();
        const nextWaveZ = waveZs.find((wz) => wz > snap.z + 4);
        if (nextWaveZ !== undefined && nextWaveZ !== lastPlannedWave && nextWaveZ - snap.z <= 72) {
          lastPlannedWave = nextWaveZ;
          const blocked = waves.get(nextWaveZ)!;
          if (blocked.has(`${targetCol},${targetLevel}`)) {
            let bestDist = Infinity;
            for (const c of [0, 1, 2]) {
              for (const l of [0, 1, 2]) {
                if (blocked.has(`${c},${l}`)) continue;
                const d = Math.max(Math.abs(c - targetCol), Math.abs(l - targetLevel));
                if (d < bestDist) {
                  bestDist = d;
                  targetCol = c;
                  targetLevel = l;
                }
              }
            }
          }
        }

        let dx: Dir = 0;
        let dy: Dir = 0;
        const settledX = Math.abs(snap.x - (snap.col - 1) * CELL_SIZE) < 1e-4;
        const settledY = Math.abs(snap.y - (snap.level - 1) * CELL_SIZE) < 1e-4;
        const needDx = Math.sign(targetCol - snap.col) as Dir;
        const needDy = Math.sign(targetLevel - snap.level) as Dir;
        // Release to neutral for 1 tick between gestures and only step once settled in the current cell
        if (settledX && settledY && (needDx !== 0 || needDy !== 0) && prevDx === 0 && prevDy === 0) {
          dx = needDx;
          dy = needDy;
        }
        const throttle = !settledX || !settledY || needDx !== 0 || needDy !== 0 ? 0.15 : 1;

        sim.step({ dx, dy, throttle });
        prevDx = dx;
        prevDy = dy;
        stepIdx += 1;
      }

      const res = sim.getResult()!;
      expect(res).not.toBeNull();
      expect(res.crashed).toBe(false);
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
          const dy: Dir = stepIdx === 240 ? 1 : 0;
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
    expect(res120.scoreClient).toBe(res60.scoreClient);
    expect(res120.path).toEqual(res60.path);
  });
});

describe('RaceSimulation v2 (Live Score, 2 HP + Crash, Shield Slowdown, Powerups)', () => {
  it('exposes live score from t=0 (+10/m, speed bonus, +100/coin, finish time bonus)', () => {
    const track: TrackData = {
      track_version: 2,
      length_z: 300,
      min_possible_time_ms: 3000,
      objects: [{ id: 'c1', type: 'coin', z: 100, col: 1, level: 1 }],
    };

    const sim = new RaceSimulation(track, 'claude-code');
    expect(sim.getRaceState().score).toBe(0);
    expect(sim.getRaceState().hp).toBe(MAX_HP);

    skipCountdown(sim, 1);

    let prevScore = 0;
    let sawCoinJump = false;
    while (sim.getPhase() !== 'finished') {
      const ev = sim.step({ dx: 0, dy: 0, throttle: 1 });
      const st = sim.getRaceState();
      expect(st.score!).toBeGreaterThanOrEqual(prevScore);
      if (ev.collectedCoinIds.includes('c1')) {
        expect(st.score! - prevScore).toBeGreaterThanOrEqual(COIN_SCORE);
        sawCoinJump = true;
      }
      prevScore = st.score!;
    }

    expect(sawCoinJump).toBe(true);
    const res = sim.getResult()!;
    expect(res.crashed).toBe(false);
    // Must include base distance (300*10=3000) + coin (100) + speed bonus + finish bonus (> 5000)
    expect(res.scoreClient!).toBeGreaterThan(track.length_z * SCORE_PER_METER + COIN_SCORE);
  });

  it('enforces 2 HP: 1st hit slows to 60% + smoke, 2nd hit crashes while still saving earned score', () => {
    const track: TrackData = {
      track_version: 2,
      length_z: 500,
      min_possible_time_ms: 4000,
      objects: [
        { id: 'c1', type: 'coin', z: 40, col: 1, level: 1 },
        { id: 'o1', type: 'obstacle', z: 100, col: 1, level: 1, variant: 'merge-conflict' },
        { id: 'o2', type: 'obstacle', z: 220, col: 1, level: 1, variant: 'segfault' },
      ],
    };

    const sim = new RaceSimulation(track, 'copilot');
    skipCountdown(sim, 1);

    let sawSmoking = false;
    let sawCrashEvent = false;

    while (sim.getPhase() !== 'finished') {
      const ev = sim.step({ dx: 0, dy: 0, throttle: 1 });
      const snap = sim.getCurrSnapshot();
      if (snap.hp === 1 && snap.smoking) {
        sawSmoking = true;
      }
      if (ev.crashed) {
        sawCrashEvent = true;
      }
    }

    expect(sawSmoking).toBe(true);
    expect(sawCrashEvent).toBe(true);
    expect(sim.getHp()).toBe(0);
    expect(sim.isCrashed()).toBe(true);

    const res = sim.getResult()!;
    expect(res.crashed).toBe(true);
    expect(res.distanceZ).toBeCloseTo(220, 1);
    expect(res.coinsClient).toBe(1);
    // Score saved even on crash: ~220*10 + speed bonus + 100 coin (no finish bonus)
    expect(res.scoreClient!).toBeGreaterThan(220 * SCORE_PER_METER + COIN_SCORE);
    expect(res.scoreClient!).toBeLessThan(220 * SCORE_PER_METER + COIN_SCORE + 1000);
  });

  it('recovers from 60% slowdown back to full speed after OBSTACLE_PENALTY_MS (2s) while still smoking at 1 HP', () => {
    const track: TrackData = {
      track_version: 2,
      length_z: 600,
      min_possible_time_ms: 4000,
      objects: [{ id: 'o1', type: 'obstacle', z: 100, col: 1, level: 1 }],
    };

    const sim = new RaceSimulation(track, 'gemini');
    skipCountdown(sim, 1);

    let hitTimeMs = -1;
    let slowedSpeed = Infinity;
    let recoveredSpeed = 0;
    let stillSmokingAfterRecovery = false;

    while (sim.getPhase() !== 'finished') {
      const ev = sim.step({ dx: 0, dy: 0, throttle: 1 });
      const snap = sim.getCurrSnapshot();
      if (ev.hitObstacleIds.includes('o1')) {
        hitTimeMs = snap.timeMs;
      }
      if (hitTimeMs > 0 && snap.timeMs > hitTimeMs + 50 && snap.timeMs < hitTimeMs + OBSTACLE_PENALTY_MS - 50) {
        slowedSpeed = Math.min(slowedSpeed, snap.speed);
      }
      if (hitTimeMs > 0 && snap.phase === 'racing' && snap.timeMs > hitTimeMs + OBSTACLE_PENALTY_MS + 200) {
        recoveredSpeed = Math.max(recoveredSpeed, snap.speed);
        stillSmokingAfterRecovery = snap.smoking && snap.hp === 1;
      }
    }

    expect(hitTimeMs).toBeGreaterThan(0);
    expect(slowedSpeed).toBeLessThan(38); // ~36 u/s (60%)
    expect(recoveredSpeed).toBeGreaterThan(55); // back to full ~60 u/s after 2s!
    expect(stillSmokingAfterRecovery).toBe(true);
  });

  it('ChatGPT shield absorbs 1st hit HP loss while STILL applying 60% slowdown; 3rd hit crashes', () => {
    const track: TrackData = {
      track_version: 2,
      length_z: 600,
      min_possible_time_ms: 4000,
      objects: [
        { id: 'o1', type: 'obstacle', z: 80, col: 1, level: 1 },
        { id: 'o2', type: 'obstacle', z: 180, col: 1, level: 1 },
        { id: 'o3', type: 'obstacle', z: 300, col: 1, level: 1 },
      ],
    };

    const sim = new RaceSimulation(track, 'chatgpt');
    skipCountdown(sim, 1);

    let shieldSlowed = false;
    let hpAfterShield = -1;
    let hpAfterSecond = -1;

    while (sim.getPhase() !== 'finished') {
      const ev = sim.step({ dx: 0, dy: 0, throttle: 1 });
      const snap = sim.getCurrSnapshot();
      if (ev.shieldAbsorbedObstacleIds.includes('o1')) {
        hpAfterShield = snap.hp;
        shieldSlowed = snap.obstaclePenaltyMs > 0;
      }
      if (ev.hitObstacleIds.includes('o2')) {
        hpAfterSecond = snap.hp;
      }
    }

    expect(hpAfterShield).toBe(2); // Shield protected HP
    expect(shieldSlowed).toBe(true); // Still applied 60% slowdown
    expect(hpAfterSecond).toBe(1); // 2nd obstacle drops HP 2 -> 1
    expect(sim.isCrashed()).toBe(true); // 3rd obstacle crashes (HP 1 -> 0)
    expect(sim.getResult()!.distanceZ).toBeCloseTo(300, 1);
  });

  it('does not instant-double-kill when hitting a multi-cell 2x2 roadblock at the same z', () => {
    const track: TrackData = {
      track_version: 2,
      length_z: 300,
      min_possible_time_ms: 2000,
      objects: [
        { id: 'b1', type: 'obstacle', z: 100, col: 1, level: 1, groupId: 'g1', variant: 'indexing' },
        { id: 'b2', type: 'obstacle', z: 100, col: 2, level: 1, groupId: 'g1', variant: 'indexing' },
        { id: 'b3', type: 'obstacle', z: 100, col: 1, level: 2, groupId: 'g1', variant: 'indexing' },
        { id: 'b4', type: 'obstacle', z: 100, col: 2, level: 2, groupId: 'g1', variant: 'indexing' },
      ],
    };

    const sim = new RaceSimulation(track, 'gemini');
    skipCountdown(sim, 1);

    while (sim.getPhase() !== 'finished') {
      sim.step({ dx: 0, dy: 0, throttle: 1 });
    }

    expect(sim.isCrashed()).toBe(false);
    expect(sim.getHp()).toBe(1);
  });

  it('repair-kit restores +1 HP strictly when hp === 1 and clears smoke, no-op at hp === 2', () => {
    const track: TrackData = {
      track_version: 2,
      length_z: 500,
      min_possible_time_ms: 4000,
      objects: [
        { id: 'rep-full', type: 'repair-kit', z: 40, col: 1, level: 1 }, // hp === 2 -> no-op
        { id: 'o1', type: 'obstacle', z: 100, col: 1, level: 1 }, // hp 2 -> 1 (smoking)
        { id: 'rep-dmg', type: 'repair-kit', z: 220, col: 1, level: 1 }, // hp === 1 -> 2 (stops smoking)
        { id: 'o2', type: 'obstacle', z: 360, col: 1, level: 1 }, // survives because repaired (hp 2 -> 1)
      ],
    };

    const sim = new RaceSimulation(track, 'claude-code');
    skipCountdown(sim, 1);

    let repairedAtFull = false;
    let repairedAtDamaged = false;
    let smokingBeforeRepair = false;
    let smokingAfterRepair = true;

    while (sim.getPhase() !== 'finished') {
      const ev = sim.step({ dx: 0, dy: 0, throttle: 1 });
      const snap = sim.getCurrSnapshot();
      if (ev.collectedRepairIds.includes('rep-full')) {
        repairedAtFull = ev.repairedHp;
      }
      if (snap.z > 120 && snap.z < 200) {
        smokingBeforeRepair = snap.smoking;
      }
      if (ev.collectedRepairIds.includes('rep-dmg')) {
        repairedAtDamaged = ev.repairedHp;
        smokingAfterRepair = snap.smoking;
      }
    }

    expect(repairedAtFull).toBe(false);
    expect(smokingBeforeRepair).toBe(true);
    expect(repairedAtDamaged).toBe(true);
    expect(smokingAfterRepair).toBe(false);
    expect(sim.isCrashed()).toBe(false);
    expect(sim.getHp()).toBe(1);
  });

  it('magnet pulls ALL tokens on the plane line or up to ~1m ahead across the 3x3 grid for 3s, then expires', () => {
    const track: TrackData = {
      track_version: 2,
      length_z: 600,
      min_possible_time_ms: 4000,
      objects: [
        // Plane moves to bottom-left corner (col 0, level 0) before z=80
        { id: 'mag1', type: 'magnet', z: 80, col: 0, level: 0 },
        // Opposite corner top-right (col 2, level 2, dist ≈ 8.49) inside 3s window (~1s later)
        { id: 'c-opp-in', type: 'coin', z: 140, col: 2, level: 2 },
        // Another opposite corner coin ~2.3s after pickup (still within 3s)
        { id: 'c-opp-in2', type: 'coin', z: 215, col: 2, level: 2 },
        // Opposite corner coin ~4.5s after pickup (well after 3s expiry) -> must NOT be collected!
        { id: 'c-opp-after', type: 'coin', z: 360, col: 2, level: 2 },
      ],
    };

    const sim = new RaceSimulation(track, 'claude-code');
    skipCountdown(sim, 0);

    const collected: string[] = [];
    let sawActiveMagnet = false;
    let cOppInCollectedAtZ = -1;
    let stepIdx = 0;

    while (sim.getPhase() !== 'finished') {
      // Immediately move from (1,1) -> bottom-left corner (0,0), then full throttle
      const input: RaceInput =
        stepIdx === 0
          ? { dx: -1, dy: -1, throttle: 0 }
          : { dx: 0, dy: 0, throttle: stepIdx < 12 ? 0 : 1 };
      const ev = sim.step(input);
      const st = sim.getRaceState();
      if (st.activePowerup === 'magnet') sawActiveMagnet = true;
      if (ev.collectedCoinIds.includes('c-opp-in')) {
        cOppInCollectedAtZ = sim.getCurrSnapshot().z;
      }
      collected.push(...ev.collectedCoinIds);
      stepIdx += 1;
    }

    expect(sawActiveMagnet).toBe(true);
    expect(collected).toEqual(['c-opp-in', 'c-opp-in2']);
    expect(sim.getResult()!.coinsClient).toBe(2);
    // Collected on plane line or up to ~1m ahead (139 <= z <= 141), never far ahead!
    expect(cOppInCollectedAtZ).toBeGreaterThanOrEqual(139);
    expect(cOppInCollectedAtZ).toBeLessThanOrEqual(141);
  });

  it('x2 multiplier doubles distance and coin points for 3s, but NEVER doubles speed bonus or finish time bonus', () => {
    const baseTrack: TrackData = {
      track_version: 2,
      length_z: 420,
      min_possible_time_ms: 3000,
      objects: [
        { id: 'c-before', type: 'coin', z: 40, col: 1, level: 1 },
        { id: 'c-during', type: 'coin', z: 160, col: 1, level: 1 },
        { id: 'c-after', type: 'coin', z: 360, col: 1, level: 1 },
      ],
    };
    const doubleTrack: TrackData = {
      ...baseTrack,
      objects: [
        { id: 'c-before', type: 'coin', z: 40, col: 1, level: 1 },
        { id: 'dbl1', type: 'double-score', z: 100, col: 1, level: 1 },
        { id: 'c-during', type: 'coin', z: 160, col: 1, level: 1 },
        { id: 'c-after', type: 'coin', z: 360, col: 1, level: 1 },
      ],
    };

    const simBase = new RaceSimulation(baseTrack, 'gemini');
    const simDouble = new RaceSimulation(doubleTrack, 'gemini');
    skipCountdown(simBase, 1);
    skipCountdown(simDouble, 1);

    let pickupZ = 0;
    let pickupScoreBase = 0;
    let pickupScoreDouble = 0;
    let endWindowZ = 0;
    let endWindowScoreBase = 0;
    let endWindowScoreDouble = 0;
    let wasActive = false;
    let sawActive = false;

    while (simBase.getPhase() !== 'finished' || simDouble.getPhase() !== 'finished') {
      simBase.step({ dx: 0, dy: 0, throttle: 1 });
      const evD = simDouble.step({ dx: 0, dy: 0, throttle: 1 });
      const stD = simDouble.getRaceState();

      if (evD.collectedDoubleScoreIds.includes('dbl1')) {
        pickupZ = simDouble.getCurrSnapshot().z;
        pickupScoreBase = simBase.getScore();
        pickupScoreDouble = simDouble.getScore();
        wasActive = true;
      }
      if (stD.activePowerup === 'double-score') {
        sawActive = true;
      }
      if (wasActive && !simDouble.getCurrSnapshot().doubleScoreActive && endWindowScoreDouble === 0) {
        endWindowZ = simDouble.getCurrSnapshot().z;
        endWindowScoreBase = simBase.getScore();
        endWindowScoreDouble = simDouble.getScore();
      }
    }

    expect(sawActive).toBe(true);
    expect(pickupScoreDouble).toBe(pickupScoreBase);

    // Extra points during 3s x2 window MUST equal ONLY extra distance (+10/m) + extra coin (+100),
    // NOT any extra speed bonus!
    const windowDz = endWindowZ - pickupZ;
    const expectedExtraPts = windowDz * SCORE_PER_METER + COIN_SCORE;
    const actualExtraPts = (endWindowScoreDouble - pickupScoreDouble) - (endWindowScoreBase - pickupScoreBase);
    expect(Math.abs(actualExtraPts - expectedExtraPts)).toBeLessThanOrEqual(2);

    // After expiry, both runs earn identical points through the finish line
    const postBase = simBase.getResult()!.scoreClient! - endWindowScoreBase;
    const postDouble = simDouble.getResult()!.scoreClient! - endWindowScoreDouble;
    expect(Math.abs(postDouble - postBase)).toBeLessThanOrEqual(2);

    // Verify finish time bonus is NOT doubled even if x2 is still active at the finish line!
    const shortBase: TrackData = {
      track_version: 2,
      length_z: 200,
      min_possible_time_ms: 2000,
      objects: [],
    };
    const shortDouble: TrackData = {
      ...shortBase,
      objects: [{ id: 'dbl-end', type: 'double-score', z: 140, col: 1, level: 1 }],
    };
    const sb = new RaceSimulation(shortBase, 'gemini');
    const sd = new RaceSimulation(shortDouble, 'gemini');
    skipCountdown(sb, 1);
    skipCountdown(sd, 1);
    let shortPickupZ = 0;
    while (sb.getPhase() !== 'finished') sb.step({ dx: 0, dy: 0, throttle: 1 });
    while (sd.getPhase() !== 'finished') {
      const ev = sd.step({ dx: 0, dy: 0, throttle: 1 });
      if (ev.collectedDoubleScoreIds.includes('dbl-end')) {
        shortPickupZ = sd.getCurrSnapshot().z;
      }
    }
    // Extra points MUST equal ONLY the doubled remaining distance (~60m * 10 = ~600), NOT the ~5600 finish time bonus!
    const expectedShortExtra = (shortBase.length_z - shortPickupZ) * SCORE_PER_METER;
    const actualShortExtra = sd.getResult()!.scoreClient! - sb.getResult()!.scoreClient!;
    expect(Math.abs(actualShortExtra - expectedShortExtra)).toBeLessThanOrEqual(2);
  });

  it('builds v2 2000m preview track with 4 escalating segments (2/9..5/9), dev variants, and the 3 powerups', () => {
    const v2 = buildV2PreviewTrack();
    expect(v2.length_z).toBe(2000);

    // Count blocked cells per wave z in each 500m segment
    const perWave = new Map<number, number>();
    const variants = new Set<string>();
    const types = new Set<string>();

    for (const obj of v2.objects) {
      types.add(obj.type);
      if (obj.type === 'obstacle') {
        perWave.set(obj.z, (perWave.get(obj.z) ?? 0) + 1);
        if (obj.variant) variants.add(obj.variant);
      }
    }

    for (const [z, count] of perWave.entries()) {
      const expected = z < 500 ? 2 : z < 1000 ? 3 : z < 1500 ? 4 : 5;
      expect(count).toBe(expected);
    }

    expect(variants).toEqual(new Set(['merge-conflict', 'syntax-error', 'indexing', 'segfault']));
    expect(types.has('magnet')).toBe(true);
    expect(types.has('double-score')).toBe(true);
    expect(types.has('repair-kit')).toBe(true);
    expect(types.has('boost')).toBe(false);
    expect(types.has('coin')).toBe(true);
  });
});
