// Generates realistic GhostPaths without the real game: a simplified copy of the game physics
// (60 Hz fixed step, throttle inertia, timetravel, boosts, v2 obstacles with 2 HP + crash, track powerups)
// with keyframes at every transition start/end and at the finish/crash, exactly as the recording rules require.
// Used by scoring tests, mock fixtures and scripts/simulate.ts.
import type { AgentId, GhostPath, TrackData } from '../../shared/types.ts';
import {
  AGENT_BOOSTS,
  BOOST_DURATION_MS,
  BOOST_SPEED_MULT,
  CELL_SIZE,
  GHOST_SAMPLE_MS,
  HIT_RADIUS,
  MAX_HP,
  OBSTACLE_INVULN_MS,
  OBSTACLE_PENALTY_MS,
  OBSTACLE_SPEED_MULT,
  POS_SCALE,
  POWERUP_DURATION_MS,
  SIM_HZ,
  SPEED_MAX,
  SPEED_MIN,
  THROTTLE_RESPONSE,
  TIMETRAVEL_MAX_MS,
  TIMETRAVEL_MIN_MS,
  TRACK_MAGNET_RADIUS,
} from '../../shared/constants.ts';

export interface Move {
  atZ: number; // world units: start moving once the plane reaches this z
  col: 0 | 1 | 2;
  level: 0 | 1 | 2;
}

export interface GenOptions {
  track: TrackData;
  agent: AgentId;
  gas?: number | ((tMs: number) => number);
  moves?: Move[];
  startSpeed?: number;
  startCol?: 0 | 1 | 2;
  startLevel?: 0 | 1 | 2;
}

export interface GenResult {
  path: GhostPath;
  timeMs: number;
  /** Coins as the simulated game counted them (at 60 Hz step granularity). */
  coins: number;
  /** The plane went down on its 2nd unshielded obstacle hit; the path ends there. */
  crashed: boolean;
}

export function generatePath(opts: GenOptions): GenResult {
  const { track, agent } = opts;
  const gasAt = typeof opts.gas === 'function' ? opts.gas : () => (opts.gas as number | undefined) ?? 1;
  const moves = [...(opts.moves ?? [])].sort((a, b) => a.atZ - b.atZ);
  const dtMs = 1000 / SIM_HZ;
  const dt = 1 / SIM_HZ;
  const boost = AGENT_BOOSTS[agent];

  let t = 0;
  let z = 0;
  let v = opts.startSpeed ?? SPEED_MIN;
  let col: number = opts.startCol ?? 1;
  let level: number = opts.startLevel ?? 1;
  let x = (col - 1) * CELL_SIZE;
  let y = (level - 1) * CELL_SIZE;
  let tr: { fx: number; fy: number; tx: number; ty: number; col: number; level: number; t0: number; dur: number } | null =
    null;
  let boostUntil = -1;
  let penaltyUntil = -1;
  let shield = boost.type === 'shield' ? boost.count : 0;
  let hp = MAX_HP;
  let invulnUntil = -1;
  let magnetUntil = -1;
  let nextSample = GHOST_SAMPLE_MS;
  let objIdx = 0;
  let coins = 0;
  let goal: Move | null = null;
  const objects = [...track.objects].sort((a, b) => a.z - b.z);

  const path: number[] = [];
  const record = (tt: number) => {
    const s = [Math.round(tt), Math.round(z * POS_SCALE), Math.round(x * POS_SCALE), Math.round(y * POS_SCALE)];
    const n = path.length;
    if (n >= 4 && path[n - 4] === s[0]) path.splice(n - 4, 4, ...s);
    else path.push(...s);
  };
  record(0);

  for (let step = 0; step < 10 * 60 * SIM_HZ; step++) {
    const g = Math.min(1, Math.max(0, gasAt(t)));
    const targetSpeed = SPEED_MIN + (SPEED_MAX - SPEED_MIN) * g;
    v += (targetSpeed - v) * THROTTLE_RESPONSE * dt;
    let mult = 1;
    if (boost.type === 'start-speed' && t < boost.durationMs) mult *= boost.speedMult;
    if (t < boostUntil) mult *= BOOST_SPEED_MULT;
    if (t < penaltyUntil) mult *= OBSTACLE_SPEED_MULT;

    const zPrev = z;
    const tPrev = t;
    const xPrev = x;
    const yPrev = y;
    z += v * mult * dt;
    t += dtMs;

    // Lateral movement
    let keyframe = false;
    if (tr) {
      const f = Math.min(1, (t - tr.t0) / tr.dur);
      x = tr.fx + (tr.tx - tr.fx) * f;
      y = tr.fy + (tr.ty - tr.fy) * f;
      if (f >= 1) {
        col = tr.col;
        level = tr.level;
        tr = null;
        keyframe = true;
      }
    }

    // Finish
    if (z >= track.length_z) {
      const f = (track.length_z - zPrev) / (z - zPrev);
      const tf = tPrev + (t - tPrev) * f;
      z = track.length_z;
      record(tf);
      return { path, timeMs: Math.round(tf), coins, crashed: false };
    }

    // Objects crossed this step
    while (objIdx < objects.length && objects[objIdx].z <= z) {
      const o = objects[objIdx++];
      // Position at the exact moment z was crossed (same rule as shared/scoring).
      const f = (o.z - zPrev) / (z - zPrev);
      const ox = xPrev + (x - xPrev) * f;
      const oy = yPrev + (y - yPrev) * f;
      const ot = tPrev + (t - tPrev) * f;
      const d = Math.hypot(ox - (o.col - 1) * CELL_SIZE, oy - (o.level - 1) * CELL_SIZE);
      if (o.type === 'coin') {
        let r = boost.type === 'coin-magnet' && ot <= boost.durationMs ? boost.radius : HIT_RADIUS;
        if (t <= magnetUntil) r = Math.max(r, TRACK_MAGNET_RADIUS);
        if (d <= r) coins++;
        continue;
      }
      if (d > HIT_RADIUS) continue;
      if (o.type === 'boost') boostUntil = t + BOOST_DURATION_MS;
      if (o.type === 'magnet') magnetUntil = t + POWERUP_DURATION_MS;
      if (o.type === 'repair-kit' && hp < MAX_HP) hp++;
      if (o.type === 'obstacle' && t >= invulnUntil) {
        invulnUntil = t + OBSTACLE_INVULN_MS;
        if (shield > 0) {
          shield--; // v2: the shield saves the HP, the plane still slows down
          penaltyUntil = t + OBSTACLE_PENALTY_MS;
        } else if (hp > 1) {
          hp--;
          penaltyUntil = t + OBSTACLE_PENALTY_MS;
        } else {
          // 2nd unshielded hit: crash at the obstacle; the path ends there.
          z = o.z;
          x = ox;
          y = oy;
          record(ot);
          return { path, timeMs: Math.round(ot), coins, crashed: true };
        }
      }
    }

    if (keyframe) record(t);

    // Start next transition: one cell (incl. diagonal) at a time toward the current move target,
    // like a held joystick with a 1-input queue.
    if (!tr && !goal && moves.length && moves[0].atZ <= z) goal = moves.shift()!;
    if (!tr && goal) {
      if (goal.col === col && goal.level === level) {
        goal = null;
      } else {
        const nc = col + Math.sign(goal.col - col);
        const nl = level + Math.sign(goal.level - level);
        const ttMult = boost.type === 'fast-travel' && t <= boost.durationMs ? boost.timetravelMult : 1;
        record(t); // keyframe at transition start
        tr = {
          fx: x,
          fy: y,
          tx: (nc - 1) * CELL_SIZE,
          ty: (nl - 1) * CELL_SIZE,
          col: nc,
          level: nl,
          t0: t,
          dur: (TIMETRAVEL_MIN_MS + (TIMETRAVEL_MAX_MS - TIMETRAVEL_MIN_MS) * g) * ttMult,
        };
      }
    }

    if (t >= nextSample - 1e-6) {
      record(t);
      nextSample += GHOST_SAMPLE_MS;
    }
  }
  throw new Error('generatePath: plane never finished');
}
