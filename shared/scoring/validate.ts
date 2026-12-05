// Anti-cheat validation of a submitted GhostPath. Runs on the server (submit-run) and in tests.
// Tolerances are deliberately lenient: letting a borderline run through is better than
// rejecting a real player in front of the whole booth.
import type { AgentId, GhostPath, TrackData } from '../types.ts';
import {
  AGENT_BOOSTS,
  BOOST_DURATION_MS,
  BOOST_SPEED_MULT,
  CELL_SIZE,
  HIT_RADIUS,
  OBSTACLE_PENALTY_MS,
  OBSTACLE_SPEED_MULT,
  POS_SCALE,
  SPEED_MAX,
  TIMETRAVEL_MAX_MS,
  TIMETRAVEL_MIN_MS,
} from '../constants.ts';
import { cellCenter, objectHits } from './coins.ts';
import { replayRun } from './replay.ts';
import { sampleCount, tAt, xAt, yAt, zAt } from './path.ts';

/** Relative tolerance for speed / timetravel checks. */
export const VALIDATE_TOL = 0.15;
/** |last sample t - timeMs| allowed (ms). */
export const FINISH_TIME_TOL_MS = 50;
/** Max gap between two consecutive samples (ms). Game records every GHOST_SAMPLE_MS. */
export const MAX_SAMPLE_GAP_MS = 250;
/** Raw units (world * POS_SCALE) a sample may sit off a cell center and still count as "in the cell". */
export const ANCHOR_TOL_RAW = 5;
/** Raw-unit slack for grid bounds and start/finish z (rounding). */
export const BOUNDS_TOL_RAW = 5;
/**
 * Extra radius (world units) when deciding whether a boost MAY have been picked up. Speed changes inside a
 * 100 ms sample window make interpolated crossings slightly off, so be generous where it only loosens checks.
 */
export const BOOST_DETECT_SLACK = 0.4;
/** Slack (ms) around speed-modifier windows (boost pickup, start boost). */
const MODIFIER_SETTLE_MS = 1000;
/**
 * Max time (ms) the plane may spend off cell centers between two anchors: one slowest transition
 * (TIMETRAVEL_MAX_MS) plus tolerance and one sample period of slack.
 */
export const MAX_OFF_CENTER_MS = TIMETRAVEL_MAX_MS * (1 + VALIDATE_TOL) + 100;
/** Average speed during an obstacle penalty may not exceed SPEED_MAX * this (game multiplier + slack). */
export const OBSTACLE_SPEED_CAP = OBSTACLE_SPEED_MULT + 0.25;
/** Minimum window (ms) for speed checks, so keyframes 1 ms apart don't amplify rounding. */
const MIN_SPEED_WINDOW_MS = 100;

const CELL_RAW = CELL_SIZE * POS_SCALE;

export interface ValidateResult {
  ok: boolean;
  reason?: string;
}

const fail = (reason: string): ValidateResult => ({ ok: false, reason });

function startBoost(agent: AgentId): { durationMs: number; speedMult: number } | null {
  const b = AGENT_BOOSTS[agent];
  return b.type === 'start-speed' ? { durationMs: b.durationMs, speedMult: b.speedMult } : null;
}

function timetravelMult(agent: AgentId, t: number): number {
  const b = AGENT_BOOSTS[agent];
  return b.type === 'fast-travel' && t <= b.durationMs ? b.timetravelMult : 1;
}

/** z (raw units) at race time t, linearly interpolated. Assumes t within range. */
function zAtTime(path: GhostPath, n: number, t: number): number {
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (tAt(path, mid) <= t) lo = mid;
    else hi = mid;
  }
  const t0 = tAt(path, lo);
  const t1 = tAt(path, hi);
  if (t1 === t0) return zAt(path, hi);
  const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  return zAt(path, lo) + (zAt(path, hi) - zAt(path, lo)) * f;
}

/** World units / s between race times ta < tb. */
function speedBetween(path: GhostPath, n: number, ta: number, tb: number): number {
  return (zAtTime(path, n, tb) - zAtTime(path, n, ta)) / POS_SCALE / ((tb - ta) / 1000);
}

/** Grid cell of a sample if it sits on a cell center, else null. */
function anchoredCell(x: number, y: number): { col: number; level: number } | null {
  const col = Math.round(x / CELL_RAW) + 1;
  const level = Math.round(y / CELL_RAW) + 1;
  if (col < 0 || col > 2 || level < 0 || level > 2) return null;
  if (Math.abs(x - (col - 1) * CELL_RAW) > ANCHOR_TOL_RAW) return null;
  if (Math.abs(y - (level - 1) * CELL_RAW) > ANCHOR_TOL_RAW) return null;
  return { col, level };
}

/**
 * `crashed`: the client says the plane went down on its 2nd unshielded obstacle hit (v2, DEC-011). Such a run
 * ends at that obstacle instead of the finish line. Faking a crash only loses points (no finish bonus, less
 * distance), so it is checked loosely; NOT crashing when the replay says the plane must have is rejected.
 */
export function validatePath(
  path: GhostPath,
  track: TrackData,
  timeMs: number,
  agent: AgentId,
  crashed = false,
): ValidateResult {
  // ---- Shape ----
  if (!Array.isArray(path) || path.length % 4 !== 0) return fail('path_shape');
  const n = sampleCount(path);
  if (n < 2) return fail('path_too_short');
  for (const v of path) if (typeof v !== 'number' || !Number.isFinite(v)) return fail('path_not_numeric');
  if (typeof agent !== 'string' || !Object.hasOwn(AGENT_BOOSTS, agent)) return fail('unknown_agent');
  if (!Number.isFinite(timeMs)) return fail('time_not_numeric');

  // ---- Start / finish ----
  if (tAt(path, 0) !== 0) return fail('start_t_not_zero');
  if (Math.abs(zAt(path, 0)) > BOUNDS_TOL_RAW) return fail('start_z_not_zero');
  const lastT = tAt(path, n - 1);
  if (Math.abs(lastT - timeMs) > FINISH_TIME_TOL_MS) return fail('finish_time_mismatch');
  if (crashed) {
    // The last sample is where the plane went down: on an obstacle's z, inside its hit radius (+ slack).
    const lz = zAt(path, n - 1);
    const lx = xAt(path, n - 1) / POS_SCALE;
    const ly = yAt(path, n - 1) / POS_SCALE;
    const atObstacle = track.objects.some((o) => {
      if (o.type !== 'obstacle' || Math.abs(o.z * POS_SCALE - lz) > BOUNDS_TOL_RAW) return false;
      const c = cellCenter(o);
      return Math.hypot(lx - c.x, ly - c.y) <= HIT_RADIUS + BOOST_DETECT_SLACK;
    });
    if (!atObstacle) return fail('crash_not_at_obstacle');
  } else {
    if (zAt(path, n - 1) < track.length_z * POS_SCALE - BOUNDS_TOL_RAW) return fail('finish_not_reached');
    if (timeMs < track.min_possible_time_ms) return fail('below_min_possible_time');
  }

  // ---- Monotonic, dense, inside the grid ----
  const maxXY = CELL_RAW + BOUNDS_TOL_RAW;
  for (let i = 0; i < n; i++) {
    if (Math.abs(xAt(path, i)) > maxXY || Math.abs(yAt(path, i)) > maxXY) return fail('out_of_grid');
    if (i === 0) continue;
    const dt = tAt(path, i) - tAt(path, i - 1);
    const dz = zAt(path, i) - zAt(path, i - 1);
    if (dt < 0) return fail('time_not_increasing');
    if (dt > MAX_SAMPLE_GAP_MS) return fail('sample_gap_too_large');
    if (dz < 0) return fail('z_going_backwards');
    if (dt === 0 && (dz !== 0 || xAt(path, i) !== xAt(path, i - 1) || yAt(path, i) !== yAt(path, i - 1))) {
      return fail('teleport');
    }
  }

  const sb = startBoost(agent);
  // Windows in which a speed boost may be active (allow BOOST_SPEED_MULT there).
  const boostWindows: Array<[number, number]> = objectHits(path, track, agent, 'boost', BOOST_DETECT_SLACK).map((h) => [
    h.at.t - MODIFIER_SETTLE_MS,
    h.at.t + BOOST_DURATION_MS + MODIFIER_SETTLE_MS,
  ]);
  // Only clear hits (radius - slack) are enforced: an edge case must never fail a real run. With fewer hits
  // counted than the game, the server's HP is never lower than the game's, so a real run can't "crash" here.
  const clear = replayRun(path, track, agent, -BOOST_DETECT_SLACK);
  if (clear.fatal && clear.fatal.t < lastT - FINISH_TIME_TOL_MS) return fail('should_have_crashed');
  // Every hit slows the plane, shielded ones too (v2: the ChatGPT shield only saves the HP).
  const penalties = clear.slowHits.map((h) => h.t);


  // ---- Forward & lateral speed (over windows >= MIN_SPEED_WINDOW_MS) ----
  const lateralMaxPerMs = CELL_RAW / (TIMETRAVEL_MIN_MS * timetravelMult(agent, 0)); // raw units / ms
  for (let i = 0, j = 0; i < n - 1; i++) {
    const ti = tAt(path, i);
    if (j <= i) j = i + 1;
    while (j < n - 1 && tAt(path, j) - ti < MIN_SPEED_WINDOW_MS) j++;
    const dt = tAt(path, j) - ti;
    if (dt < MIN_SPEED_WINDOW_MS / 2) continue; // tail: not enough time to measure reliably
    const v = (zAt(path, j) - zAt(path, i)) / POS_SCALE / (dt / 1000);
    const startMult = sb && ti <= sb.durationMs + MODIFIER_SETTLE_MS ? sb.speedMult : 1;
    const boosted = boostWindows.some(([a, b]) => ti <= b && ti + dt >= a);
    const vMax = SPEED_MAX * (boosted ? BOOST_SPEED_MULT : 1) * startMult * (1 + VALIDATE_TOL);
    if (v > vMax) return fail('speed_too_high');
    const lat = Math.max(Math.abs(xAt(path, j) - xAt(path, i)), Math.abs(yAt(path, j) - yAt(path, i)));
    // Rounding + one cell of slack: a single transition can legitimately fit inside a window.
    if (lat > lateralMaxPerMs * dt * (1 + VALIDATE_TOL) + ANCHOR_TOL_RAW * 2) return fail('lateral_too_fast');
  }

  // ---- Obstacles must slow the plane (ChatGPT shield absorbs the first) ----
  for (const th of penalties) {
    const a = th;
    const b = Math.min(th + OBSTACLE_PENALTY_MS, lastT);
    if (b - a < MIN_SPEED_WINDOW_MS) continue;
    const startMult = sb && a <= sb.durationMs + MODIFIER_SETTLE_MS ? sb.speedMult : 1;
    const boosted = boostWindows.some(([w0, w1]) => a <= w1 && b >= w0);
    const cap = SPEED_MAX * OBSTACLE_SPEED_CAP * (boosted ? BOOST_SPEED_MULT : 1) * startMult * (1 + VALIDATE_TOL);
    if (speedBetween(path, n, a, b) > cap) return fail('obstacle_not_slowed');
  }

  // ---- Timetravel (cell to cell transitions) ----
  // The plane is always either on a cell center or in a transition between two centers
  // (the recorder keyframes both ends). Off-center stretches are therefore short and bounded by anchors.
  if (!anchoredCell(xAt(path, 0), yAt(path, 0))) return fail('start_not_on_cell');
  let anchorIdx = -1;
  let anchor: { col: number; level: number } | null = null;
  for (let i = 0; i < n; i++) {
    const cell = anchoredCell(xAt(path, i), yAt(path, i));
    if (!cell) {
      // Off center for too long (e.g. flying 6 units next to the lane to dodge transition checks).
      if (anchorIdx >= 0 && tAt(path, i) - tAt(path, anchorIdx) > MAX_OFF_CENTER_MS) return fail('off_center_too_long');
      continue;
    }
    if (anchorIdx >= 0 && i - anchorIdx > 1 && tAt(path, i) - tAt(path, anchorIdx) > MAX_OFF_CENTER_MS) {
      return fail('off_center_too_long');
    }
    if (!anchor || (cell.col === anchor.col && cell.level === anchor.level)) {
      anchor = cell;
      anchorIdx = i;
      continue;
    }
    // Moved from `anchor` (last seen at anchorIdx) to `cell` (first seen at i).
    const tStart = tAt(path, anchorIdx);
    const dur = tAt(path, i) - tStart;
    const steps = Math.max(Math.abs(cell.col - anchor.col), Math.abs(cell.level - anchor.level));
    const mult = timetravelMult(agent, tStart);
    const minDur = steps * TIMETRAVEL_MIN_MS * mult * (1 - VALIDATE_TOL);
    if (dur < minDur) return fail('timetravel_too_fast');

    // NOTE: no gas-dependent upper bound. In the game the transition time uses the throttle of the very
    // frame the move starts, and a player may legally tap gas off/on around a flick. Position samples
    // can't reveal that (speed lags throttle via THROTTLE_RESPONSE), so such a check rejected real runs
    // from the game (see game-parity.test.ts). The hard floor above (TIMETRAVEL_MIN_MS) still holds.
    anchor = cell;
    anchorIdx = i;
  }

  return { ok: true };
}
