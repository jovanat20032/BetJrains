// Server-side replay of a recorded run against track.json (v2 rules, DEC-011): pickups, track powerups,
// shield, HP and the crash, in the same order as the game (src/game/simulation.ts processTrackObjects).
// Runtime-agnostic: used by submit-run (Deno), the mock API and tests.
import type { AgentId, GhostPath, TrackData } from '../types.ts';
import {
  AGENT_BOOSTS,
  COIN_SCORE,
  DOUBLE_SCORE_MULT,
  FINISH_BONUS_PER_MS,
  FINISH_TIME_REF_MS,
  HIT_RADIUS,
  MAX_HP,
  OBSTACLE_INVULN_MS,
  POS_SCALE,
  POWERUP_DURATION_MS,
  SCORE_PER_METER,
  SCORE_SPEED_BONUS_RATE,
  SPEED_MIN,
  TRACK_MAGNET_RADIUS,
} from '../constants.ts';
import { cellCenter, hitRadius } from './coins.ts';
import { crossingAtZ, sampleCount, tAt, zAt } from './path.ts';

/**
 * The game sets a powerup timer at the end of the 60 Hz step in which the pickup happened, so it lasts up to
 * one step past crossing time + duration.
 */
const STEP_MS = 1000 / 60;

export interface ReplayHit {
  t: number; // ms
  x: number; // world units
  y: number;
  z: number; // world units (object z)
}

export interface Replay {
  /** Coins picked up (agent + track magnet radius included). */
  coins: number;
  /** Race times of each coin pickup, in order. */
  coinTimes: number[];
  /** Points from coins (+COIN_SCORE, x DOUBLE_SCORE_MULT while double-score is active). */
  coinPoints: number;
  /** Merged [from, to] race-time windows in which double-score doubles distance points. */
  doubleWindows: Array<[number, number]>;
  /** Obstacle hits that slow the plane (shielded ones too); excludes the fatal one. */
  slowHits: ReplayHit[];
  /** The hit that brings HP to 0, if any. The game ends the run there. */
  fatal: ReplayHit | null;
}

/**
 * Replays the run. `obstacleSlack` widens (+) or narrows (-) the obstacle hit radius: validation uses a
 * negative slack (clear hits only) so an edge case never fails a real run.
 */
export function replayRun(path: GhostPath, track: TrackData, agent: AgentId, obstacleSlack = 0): Replay {
  const boost = AGENT_BOOSTS[agent];
  let shields = boost?.type === 'shield' ? boost.count : 0;
  let hp = MAX_HP;
  let magnetUntil = -Infinity;
  let doubleUntil = -Infinity;
  let invulnUntil = -Infinity;

  const coinTimes: number[] = [];
  let coinPoints = 0;
  const doubleWindows: Array<[number, number]> = [];
  const slowHits: ReplayHit[] = [];
  let fatal: ReplayHit | null = null;

  for (const obj of track.objects) {
    const at = crossingAtZ(path, obj.z);
    if (!at) continue; // never reached (crashed earlier)
    const c = cellCenter(obj);
    const d = Math.hypot(at.x - c.x, at.y - c.y);

    switch (obj.type) {
      case 'coin': {
        let r = hitRadius('coin', agent, at.t);
        if (at.t <= magnetUntil) r = Math.max(r, TRACK_MAGNET_RADIUS);
        if (d <= r) {
          coinTimes.push(at.t);
          coinPoints += COIN_SCORE * (at.t <= doubleUntil ? DOUBLE_SCORE_MULT : 1);
        }
        break;
      }
      case 'magnet':
        if (d <= HIT_RADIUS) magnetUntil = at.t + POWERUP_DURATION_MS + STEP_MS;
        break;
      case 'double-score':
        if (d <= HIT_RADIUS) {
          doubleUntil = at.t + POWERUP_DURATION_MS + STEP_MS;
          const last = doubleWindows[doubleWindows.length - 1];
          if (last && at.t <= last[1]) last[1] = at.t + POWERUP_DURATION_MS;
          else doubleWindows.push([at.t, at.t + POWERUP_DURATION_MS]);
        }
        break;
      case 'repair-kit':
        if (d <= HIT_RADIUS && hp < MAX_HP) hp += 1;
        break;
      case 'obstacle': {
        if (d > HIT_RADIUS + obstacleSlack || at.t < invulnUntil) break;
        invulnUntil = at.t + OBSTACLE_INVULN_MS;
        const hit = { t: at.t, x: at.x, y: at.y, z: obj.z };
        if (shields > 0) {
          shields -= 1; // ChatGPT shield absorbs the HP loss but still slows the plane
          slowHits.push(hit);
        } else if (hp > 1) {
          hp -= 1;
          slowHits.push(hit);
        } else {
          fatal = hit;
        }
        break;
      }
      default:
        break; // boosts are checked by validatePath
    }
    if (fatal) break;
  }

  return { coins: coinTimes.length, coinTimes, coinPoints, doubleWindows, slowHits, fatal };
}

/** z (world units) at race time t, linearly interpolated and clamped to the path. */
function zWorldAt(path: GhostPath, t: number): number {
  const n = sampleCount(path);
  if (n === 0) return 0;
  if (t <= tAt(path, 0)) return zAt(path, 0) / POS_SCALE;
  if (t >= tAt(path, n - 1)) return zAt(path, n - 1) / POS_SCALE;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (tAt(path, mid) <= t) lo = mid;
    else hi = mid;
  }
  const t0 = tAt(path, lo);
  const t1 = tAt(path, hi);
  const f = t1 === t0 ? 1 : (t - t0) / (t1 - t0);
  return (zAt(path, lo) + (zAt(path, hi) - zAt(path, lo)) * f) / POS_SCALE;
}

export interface RunScore {
  coins: number;
  points: number;
}

/**
 * v2 points (PROJECT_CONTEXT.md §4.6), same formula as RaceSimulation.computeScore:
 * distance x SCORE_PER_METER (doubled during double-score) + speed bonus + coin points
 * + finish time bonus (only when the run reached the finish without crashing).
 */
export function scoreRun(
  path: GhostPath,
  track: TrackData,
  agent: AgentId,
  timeMs: number,
  crashed: boolean,
  replay: Replay = replayRun(path, track, agent),
): RunScore {
  const n = sampleCount(path);
  if (n === 0) return { coins: 0, points: 0 };
  const zEnd = zAt(path, n - 1) / POS_SCALE;
  let doubleMeters = 0;
  for (const [a, b] of replay.doubleWindows) doubleMeters += Math.max(0, zWorldAt(path, b) - zWorldAt(path, a));
  const distancePoints = zEnd * SCORE_PER_METER + doubleMeters * SCORE_PER_METER * (DOUBLE_SCORE_MULT - 1);
  const speedBonus = Math.max(0, zEnd - SPEED_MIN * (timeMs / 1000)) * SCORE_SPEED_BONUS_RATE;
  const finishBonus = crashed ? 0 : Math.max(0, (FINISH_TIME_REF_MS - timeMs) * FINISH_BONUS_PER_MS);
  return {
    coins: replay.coins,
    points: Math.max(0, Math.round(distancePoints + speedBonus + replay.coinPoints + finishBonus)),
  };
}

/** Coins collected over the whole run (track magnet included). The server uses ONLY this number. */
export function countCoins(path: GhostPath, track: TrackData, agent: AgentId): number {
  return replayRun(path, track, agent).coins;
}

/** Coins collected up to race time tMs (for ghost delta on HUD). */
export function coinsAt(path: GhostPath, track: TrackData, agent: AgentId, tMs: number): number {
  let n = 0;
  for (const t of replayRun(path, track, agent).coinTimes) if (t <= tMs) n++;
  return n;
}
