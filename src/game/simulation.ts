import {
  AGENT_BOOSTS,
  BOOST_DURATION_MS,
  BOOST_SPEED_MULT,
  CELL_SIZE,
  COIN_SCORE,
  DOUBLE_SCORE_MULT,
  FINISH_BONUS_PER_MS,
  FINISH_TIME_REF_MS,
  GHOST_SAMPLE_MS,
  HIT_RADIUS,
  MAX_HP,
  OBSTACLE_INVULN_MS,
  OBSTACLE_PENALTY_MS,
  OBSTACLE_SPEED_MULT,
  POS_SCALE,
  POWERUP_DURATION_MS,
  SCORE_PER_METER,
  SCORE_SPEED_BONUS_RATE,
  SIM_HZ,
  SPEED_MAX,
  SPEED_MIN,
  THROTTLE_RESPONSE,
  TIMETRAVEL_MAX_MS,
  TIMETRAVEL_MIN_MS,
  TRACK_MAGNET_RADIUS,
  TRACK_MAGNET_Z_AHEAD,
} from '../../shared/constants';
import { hitRadius } from '../../shared/scoring';
import type {
  ActivePowerupType,
  AgentId,
  Dir,
  GhostPath,
  GridCol,
  GridLevel,
  PlanePosition,
  RaceInput,
  RaceResult,
  RaceState,
  TrackData,
} from '../../shared/types';

export const FIXED_DT_SEC = 1 / SIM_HZ;
export const FIXED_DT_MS = 1000 / SIM_HZ;
export const COUNTDOWN_STEP_MS = 1000;
export const COUNTDOWN_TOTAL_MS = 3000;

/**
 * Vs-agent mode: another plane "occupies" a grid cell only while it is this close along z
 * (world units, ~1.5 plane lengths). Farther apart they may share a lane.
 */
export const CELL_BLOCK_DZ = 6;

export interface SimOptions {
  /** Starting cell (default centre 1/1). The player always starts in the centre. */
  startCol?: GridCol;
  startLevel?: GridLevel;
}

/** Returns true when the plane may NOT enter (col, level) right now. */
export type CellBlocker = (col: GridCol, level: GridLevel) => boolean;

export interface SimSnapshot {
  timeMs: number;
  z: number;
  x: number;
  y: number;
  col: GridCol;
  level: GridLevel;
  throttle: number;
  speed: number;
  rollRad: number;
  pitchRad: number;
  obstaclePenaltyMs: number;
  boostTimerMs: number;
  startBoostActive: boolean;
  magnetActive: boolean;
  magnetPullRadius: number;
  doubleScoreActive: boolean;
  fastTravelActive: boolean;
  shieldCharges: number;
  hp: number;
  maxHp: number;
  smoking: boolean;
  crashed: boolean;
  score: number;
  phase: 'countdown' | 'racing' | 'finished';
  countdown: number;
}

export interface StepEvents {
  collectedCoinIds: string[];
  collectedMagnetIds: string[];
  collectedDoubleScoreIds: string[];
  collectedRepairIds: string[];
  hitObstacleIds: string[];
  shieldAbsorbedObstacleIds: string[];
  hitBoostIds: string[];
  repairedHp: boolean;
  /** A lane change was refused because the target cell is occupied by the other plane. */
  blocked: boolean;
  crashed: boolean;
  finished: boolean;
}

interface ActiveTransition {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  targetCol: GridCol;
  targetLevel: GridLevel;
  elapsedMs: number;
  durationMs: number;
  dx: Dir;
  dy: Dir;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function cellToWorld(index: GridCol | GridLevel): number {
  return (index - 1) * CELL_SIZE;
}

export class RaceSimulation {
  readonly track: TrackData;
  readonly agent: AgentId;

  private phase: 'countdown' | 'racing' | 'finished' = 'countdown';
  private countdownSteps = 0;
  private raceSteps = 0;

  private timeMs = 0;
  private z = 0;
  private x = 0;
  private y = 0;
  private col: GridCol = 1;
  private level: GridLevel = 1;

  private throttle = 0;
  private baseSpeed = SPEED_MIN;
  private effectiveSpeed = SPEED_MIN;

  private transition: ActiveTransition | null = null;
  private cellBlocker: CellBlocker | null = null;
  private blockedThisStep = false;
  private queuedDir: { dx: Dir; dy: Dir } | null = null;
  private prevInputDx: Dir = 0;
  private prevInputDy: Dir = 0;

  private hp = MAX_HP;
  private crashed = false;
  private hitInvulnMs = 0;

  private obstaclePenaltyMs = 0;
  private boostTimerMs = 0;
  private trackMagnetTimerMs = 0;
  private doubleScoreTimerMs = 0;
  private shieldCharges: number;

  private coins = 0;
  private coinScoreTotal = 0;
  private distanceScoreTotal = 0;
  private collectedCoinIds = new Set<string>();
  private nextObjIdx = 0;

  private rollRad = 0;
  private pitchRad = 0;

  private path: GhostPath = [];
  private nextSampleMs = 0;
  private result: RaceResult | null = null;

  private prevSnapshot: SimSnapshot;
  private currSnapshot: SimSnapshot;

  constructor(track: TrackData, agent: AgentId, options: SimOptions = {}) {
    this.track = track;
    this.agent = agent;
    this.col = options.startCol ?? 1;
    this.level = options.startLevel ?? 1;
    this.x = cellToWorld(this.col);
    this.y = cellToWorld(this.level);
    const boost = AGENT_BOOSTS[agent];
    this.shieldCharges = boost.type === 'shield' ? boost.count : 0;
    this.currSnapshot = this.captureSnapshot();
    this.prevSnapshot = { ...this.currSnapshot };
  }

  getPhase(): 'countdown' | 'racing' | 'finished' {
    return this.phase;
  }

  getCoins(): number {
    return this.coins;
  }

  getHp(): number {
    return this.hp;
  }

  /** Vs-agent mode: lane changes into cells this callback rejects are refused. */
  setCellBlocker(blocker: CellBlocker | null): void {
    this.cellBlocker = blocker;
  }

  isTransitioning(): boolean {
    return this.transition !== null;
  }

  /** True if this plane sits in, or is moving into or out of, (col, level). */
  occupiesCell(col: GridCol, level: GridLevel): boolean {
    if (this.col === col && this.level === level) return true;
    const tr = this.transition;
    return tr !== null && tr.targetCol === col && tr.targetLevel === level;
  }

  /**
   * True if this plane blocks (col, level) for another plane at forward position `z`:
   * it is racing, alive, close along z and occupies the cell.
   */
  blocksCellAt(col: GridCol, level: GridLevel, z: number): boolean {
    if (this.phase !== 'racing' || this.crashed) return false;
    if (Math.abs(this.z - z) >= CELL_BLOCK_DZ) return false;
    return this.occupiesCell(col, level);
  }

  isCrashed(): boolean {
    return this.crashed;
  }

  getScore(): number {
    return this.computeScore();
  }

  getResult(): RaceResult | null {
    return this.result;
  }

  getPrevSnapshot(): SimSnapshot {
    return this.prevSnapshot;
  }

  getCurrSnapshot(): SimSnapshot {
    return this.currSnapshot;
  }

  getRaceState(ghostDeltaMs: number | null = null): RaceState {
    const { activePowerup, activePowerupMs } = this.getActivePowerupInfo();
    return {
      timeMs: Math.round(this.timeMs),
      coins: this.coins,
      throttle: this.throttle,
      ghostDeltaMs,
      phase: this.phase,
      countdown: this.getCountdownValue(),
      score: this.computeScore(),
      hp: this.hp,
      maxHp: MAX_HP,
      crashed: this.crashed,
      activePowerup,
      activePowerupMs,
    };
  }

  getPlanePosition(): PlanePosition {
    return {
      t: Math.round(this.timeMs),
      z: this.z,
      x: this.x,
      y: this.y,
    };
  }

  /**
   * Advances simulation by exactly one fixed step (1 / SIM_HZ seconds).
   */
  step(rawInput: RaceInput): StepEvents {
    const events: StepEvents = {
      collectedCoinIds: [],
      collectedMagnetIds: [],
      collectedDoubleScoreIds: [],
      collectedRepairIds: [],
      hitObstacleIds: [],
      shieldAbsorbedObstacleIds: [],
      hitBoostIds: [],
      repairedHp: false,
      blocked: false,
      crashed: false,
      finished: false,
    };

    this.prevSnapshot = this.currSnapshot;
    this.blockedThisStep = false;

    const dx: Dir = rawInput.dx < 0 ? -1 : rawInput.dx > 0 ? 1 : 0;
    const dy: Dir = rawInput.dy < 0 ? -1 : rawInput.dy > 0 ? 1 : 0;
    this.throttle = clamp(Number.isFinite(rawInput.throttle) ? rawInput.throttle : 0, 0, 1);

    if (this.phase === 'finished') {
      this.currSnapshot = this.captureSnapshot();
      return events;
    }

    if (this.phase === 'countdown') {
      this.countdownSteps += 1;
      const elapsedCountdownMs = this.countdownSteps * FIXED_DT_MS;
      if (elapsedCountdownMs >= COUNTDOWN_TOTAL_MS) {
        this.phase = 'racing';
        this.raceSteps = 0;
        this.timeMs = 0;
        this.prevInputDx = 0;
        this.prevInputDy = 0;
        this.queuedDir = null;
        this.pushSample(0, 0, this.x, this.y);
        this.nextSampleMs = GHOST_SAMPLE_MS;
      }
      this.currSnapshot = this.captureSnapshot();
      return events;
    }

    // ---------- Racing step ----------
    const prevT = this.timeMs;
    const prevZ = this.z;
    const prevX = this.x;
    const prevY = this.y;

    this.raceSteps += 1;
    this.timeMs = this.raceSteps * FIXED_DT_MS;

    // 1. Update speed toward target throttle with inertia THROTTLE_RESPONSE
    const targetSpeed = SPEED_MIN + (SPEED_MAX - SPEED_MIN) * this.throttle;
    this.baseSpeed += (targetSpeed - this.baseSpeed) * Math.min(1, THROTTLE_RESPONSE * FIXED_DT_SEC);

    const prevObstaclePenaltyMs = this.obstaclePenaltyMs;
    const prevBoostTimerMs = this.boostTimerMs;
    const wasDoubleScoreActive = this.doubleScoreTimerMs > 0;

    if (this.hitInvulnMs > 0) {
      this.hitInvulnMs = Math.max(0, this.hitInvulnMs - FIXED_DT_MS);
    }
    if (this.trackMagnetTimerMs > 0) {
      this.trackMagnetTimerMs = Math.max(0, this.trackMagnetTimerMs - FIXED_DT_MS);
    }
    if (this.doubleScoreTimerMs > 0) {
      this.doubleScoreTimerMs = Math.max(0, this.doubleScoreTimerMs - FIXED_DT_MS);
    }

    let speedMult = 1;
    const agentBoost = AGENT_BOOSTS[this.agent];
    if (agentBoost.type === 'start-speed' && prevT < agentBoost.durationMs) {
      speedMult *= agentBoost.speedMult;
    }
    if (this.obstaclePenaltyMs > 0) {
      speedMult *= OBSTACLE_SPEED_MULT;
      this.obstaclePenaltyMs = Math.max(0, this.obstaclePenaltyMs - FIXED_DT_MS);
    }
    if (this.boostTimerMs > 0) {
      speedMult *= BOOST_SPEED_MULT;
      this.boostTimerMs = Math.max(0, this.boostTimerMs - FIXED_DT_MS);
    }

    this.effectiveSpeed = this.baseSpeed * speedMult;
    const nextZ = prevZ + this.effectiveSpeed * FIXED_DT_SEC;
    const zAt = (tMs: number): number => {
      const u = clamp((tMs - prevT) / FIXED_DT_MS, 0, 1);
      return prevZ + (nextZ - prevZ) * u;
    };

    // Pending sub-step keyframes (grid transitions + speed-multiplier changes)
    const keyframes: Array<{ t: number; z: number; x: number; y: number }> = [];

    // 2. Detect new directional gesture (no repeat while held in the same direction)
    const isNewGesture = (dx !== 0 || dy !== 0) && (dx !== this.prevInputDx || dy !== this.prevInputDy);
    this.prevInputDx = dx;
    this.prevInputDy = dy;

    if (isNewGesture) {
      if (this.transition) {
        // Buffer at most 1 queued input during an active transition
        this.queuedDir = { dx, dy };
      } else {
        this.tryStartTransition(dx, dy, prevT, prevZ, keyframes);
      }
    }

    // 3. Advance active grid transition linearly along X and Y
    this.advanceTransition(FIXED_DT_MS, this.timeMs, zAt, keyframes);
    this.z = nextZ;
    events.blocked = this.blockedThisStep;

    const posAt = (tMs: number): { t: number; z: number; x: number; y: number } => {
      const u = clamp((tMs - prevT) / FIXED_DT_MS, 0, 1);
      return {
        t: tMs,
        z: prevZ + (this.z - prevZ) * u,
        x: prevX + (this.x - prevX) * u,
        y: prevY + (this.y - prevY) * u,
      };
    };

    // Speed-multiplier expiry keyframes (end of obstacle penalty, track boost, or agent start-speed)
    if (prevObstaclePenaltyMs > 0 && this.obstaclePenaltyMs === 0) {
      keyframes.push(posAt(prevT + prevObstaclePenaltyMs));
    }
    if (prevBoostTimerMs > 0 && this.boostTimerMs === 0) {
      keyframes.push(posAt(prevT + prevBoostTimerMs));
    }
    if (agentBoost.type === 'start-speed' && prevT < agentBoost.durationMs && this.timeMs >= agentBoost.durationMs) {
      keyframes.push(posAt(agentBoost.durationMs));
    }

    // 4. Check track object crossings in [prevZ, z] using linear (x, y) interpolation
    const crashInfo = this.processTrackObjects(prevT, prevZ, prevX, prevY, events, keyframes);

    // Keep all sub-step keyframes chronologically ordered before merging with regular samples
    if (keyframes.length > 1) {
      keyframes.sort((a, b) => a.t - b.t);
    }

    // 5. Update visual banking angles (ease applied ONLY to tilt, never to position)
    this.updateAttitude();

    const stepScoreMult = wasDoubleScoreActive ? DOUBLE_SCORE_MULT : 1;

    // 6a. Handle fatal 2nd obstacle hit (crash): save score earned up to crash!
    if (crashInfo) {
      const crashTimeMs = Math.round(crashInfo.t);
      this.distanceScoreTotal += Math.max(0, crashInfo.z - prevZ) * SCORE_PER_METER * stepScoreMult;
      for (const kf of keyframes) {
        if (kf.t < crashTimeMs) {
          this.pushSample(kf.t, kf.z, kf.x, kf.y);
        }
      }

      this.timeMs = crashTimeMs;
      this.z = crashInfo.z;
      this.x = crashInfo.x;
      this.y = crashInfo.y;
      this.hp = 0;
      this.crashed = true;
      this.phase = 'finished';

      this.pushSample(crashTimeMs, this.z, this.x, this.y);
      this.result = {
        timeMs: crashTimeMs,
        coinsClient: this.coins,
        path: this.path.slice(),
        scoreClient: this.computeScore(),
        crashed: true,
        distanceZ: this.z,
      };
      events.crashed = true;
      events.finished = true;
      this.currSnapshot = this.captureSnapshot();
      return events;
    }

    // 6b. Check finish line crossing
    if (this.z >= this.track.length_z) {
      const dz = this.z - prevZ;
      const alpha = dz > 0 ? clamp((this.track.length_z - prevZ) / dz, 0, 1) : 1;
      const finishTimeMs = Math.round(prevT + (this.timeMs - prevT) * alpha);
      const finishX = prevX + (this.x - prevX) * alpha;
      const finishY = prevY + (this.y - prevY) * alpha;

      this.distanceScoreTotal += Math.max(0, this.track.length_z - prevZ) * SCORE_PER_METER * stepScoreMult;

      for (const kf of keyframes) {
        if (kf.t < finishTimeMs) {
          this.pushSample(kf.t, kf.z, kf.x, kf.y);
        }
      }

      this.timeMs = finishTimeMs;
      this.z = this.track.length_z;
      this.x = finishX;
      this.y = finishY;
      this.phase = 'finished';

      this.pushSample(finishTimeMs, this.z, this.x, this.y);
      this.result = {
        timeMs: finishTimeMs,
        coinsClient: this.coins,
        path: this.path.slice(),
        scoreClient: this.computeScore(),
        crashed: false,
        distanceZ: this.z,
      };
      events.finished = true;
      this.currSnapshot = this.captureSnapshot();
      return events;
    }

    this.distanceScoreTotal += Math.max(0, this.z - prevZ) * SCORE_PER_METER * stepScoreMult;

    // 7. Merge-emit keyframes and regular GHOST_SAMPLE_MS samples in chronological order
    let kfIdx = 0;
    while (this.timeMs >= this.nextSampleMs) {
      const sampleT = this.nextSampleMs;
      while (kfIdx < keyframes.length && keyframes[kfIdx].t <= sampleT) {
        const kf = keyframes[kfIdx++];
        this.pushSample(kf.t, kf.z, kf.x, kf.y);
      }
      const u = clamp((sampleT - prevT) / FIXED_DT_MS, 0, 1);
      const sz = prevZ + (this.z - prevZ) * u;
      const sx = prevX + (this.x - prevX) * u;
      const sy = prevY + (this.y - prevY) * u;
      this.pushSample(sampleT, sz, sx, sy);
      this.nextSampleMs += GHOST_SAMPLE_MS;
    }
    while (kfIdx < keyframes.length) {
      const kf = keyframes[kfIdx++];
      this.pushSample(kf.t, kf.z, kf.x, kf.y);
    }

    this.currSnapshot = this.captureSnapshot();
    return events;
  }

  private computeScore(): number {
    const speedBonus = Math.max(0, this.z - SPEED_MIN * (this.timeMs / 1000)) * SCORE_SPEED_BONUS_RATE;
    const finishBonus =
      this.phase === 'finished' && !this.crashed
        ? Math.max(0, (FINISH_TIME_REF_MS - this.timeMs) * FINISH_BONUS_PER_MS)
        : 0;
    return Math.round(this.distanceScoreTotal + speedBonus + this.coinScoreTotal + finishBonus);
  }

  private getActivePowerupInfo(): { activePowerup: ActivePowerupType | null; activePowerupMs: number } {
    if (this.doubleScoreTimerMs > 0 && this.doubleScoreTimerMs >= this.trackMagnetTimerMs) {
      return { activePowerup: 'double-score', activePowerupMs: Math.ceil(this.doubleScoreTimerMs) };
    }
    if (this.trackMagnetTimerMs > 0) {
      return { activePowerup: 'magnet', activePowerupMs: Math.ceil(this.trackMagnetTimerMs) };
    }
    return { activePowerup: null, activePowerupMs: 0 };
  }

  private tryStartTransition(
    dx: Dir,
    dy: Dir,
    startTimeMs: number,
    startZ: number,
    keyframes: Array<{ t: number; z: number; x: number; y: number }>,
  ): boolean {
    const nextCol = clamp(this.col + dx, 0, 2) as GridCol;
    const nextLevel = clamp(this.level + dy, 0, 2) as GridLevel;
    if (nextCol === this.col && nextLevel === this.level) {
      return false;
    }
    if (this.cellBlocker && this.cellBlocker(nextCol, nextLevel)) {
      this.blockedThisStep = true;
      return false;
    }

    // Timetravel locked at transition start based on current throttle + Gemini boost (first 5s)
    const baseDurationMs =
      TIMETRAVEL_MIN_MS + (TIMETRAVEL_MAX_MS - TIMETRAVEL_MIN_MS) * this.throttle;
    const boost = AGENT_BOOSTS[this.agent];
    const agentMult =
      boost.type === 'fast-travel' && startTimeMs <= boost.durationMs ? boost.timetravelMult : 1;
    const durationMs = baseDurationMs * agentMult;

    this.transition = {
      fromX: this.x,
      fromY: this.y,
      toX: cellToWorld(nextCol),
      toY: cellToWorld(nextLevel),
      targetCol: nextCol,
      targetLevel: nextLevel,
      elapsedMs: 0,
      durationMs,
      dx: (nextCol - this.col) as Dir,
      dy: (nextLevel - this.level) as Dir,
    };

    // Record keyframe at transition start
    keyframes.push({ t: startTimeMs, z: startZ, x: this.x, y: this.y });
    return true;
  }

  private advanceTransition(
    dtMs: number,
    stepEndTimeMs: number,
    zAt: (tMs: number) => number,
    keyframes: Array<{ t: number; z: number; x: number; y: number }>,
  ): void {
    let remainingMs = dtMs;

    while (this.transition && remainingMs > 0) {
      const tr = this.transition;
      const timeLeft = tr.durationMs - tr.elapsedMs;

      if (remainingMs < timeLeft) {
        tr.elapsedMs += remainingMs;
        const u = tr.elapsedMs / tr.durationMs;
        this.x = tr.fromX + (tr.toX - tr.fromX) * u;
        this.y = tr.fromY + (tr.toY - tr.fromY) * u;
        remainingMs = 0;
      } else {
        // Transition arrives at target cell
        remainingMs -= timeLeft;
        this.col = tr.targetCol;
        this.level = tr.targetLevel;
        this.x = tr.toX;
        this.y = tr.toY;
        this.transition = null;

        const arrivalT = stepEndTimeMs - remainingMs;
        const arrivalZ = zAt(arrivalT);
        keyframes.push({ t: arrivalT, z: arrivalZ, x: this.x, y: this.y });

        // Immediately execute buffered directional input if present
        if (this.queuedDir) {
          const next = this.queuedDir;
          this.queuedDir = null;
          this.tryStartTransition(next.dx, next.dy, arrivalT, arrivalZ, keyframes);
        }
      }
    }
  }

  private processTrackObjects(
    prevT: number,
    prevZ: number,
    prevX: number,
    prevY: number,
    events: StepEvents,
    keyframes: Array<{ t: number; z: number; x: number; y: number }>,
  ): { t: number; z: number; x: number; y: number } | null {
    const objects = this.track.objects;
    const dz = this.z - prevZ;

    while (this.nextObjIdx < objects.length && objects[this.nextObjIdx].z <= this.z) {
      const obj = objects[this.nextObjIdx];
      this.nextObjIdx += 1;

      if (obj.z < prevZ && prevZ > 0) {
        continue;
      }
      if (obj.type === 'coin' && this.collectedCoinIds.has(obj.id)) {
        continue;
      }

      const u = dz > 0 ? clamp((obj.z - prevZ) / dz, 0, 1) : 0;
      const crossX = prevX + (this.x - prevX) * u;
      const crossY = prevY + (this.y - prevY) * u;
      const crossT = prevT + (this.timeMs - prevT) * u;

      const objX = cellToWorld(obj.col);
      const objY = cellToWorld(obj.level);
      const dist = Math.hypot(crossX - objX, crossY - objY);

      let radius = HIT_RADIUS;
      if (obj.type === 'coin') {
        radius = hitRadius('coin', this.agent, crossT);
        if (this.trackMagnetTimerMs > 0) {
          radius = Math.max(radius, TRACK_MAGNET_RADIUS);
        }
      }

      if (dist <= radius) {
        if (obj.type === 'coin') {
          this.collectedCoinIds.add(obj.id);
          this.coins += 1;
          const mult = this.doubleScoreTimerMs > 0 ? DOUBLE_SCORE_MULT : 1;
          this.coinScoreTotal += COIN_SCORE * mult;
          events.collectedCoinIds.push(obj.id);
        } else if (obj.type === 'boost') {
          this.boostTimerMs = BOOST_DURATION_MS;
          events.hitBoostIds.push(obj.id);
          keyframes.push({ t: crossT, z: obj.z, x: crossX, y: crossY });
        } else if (obj.type === 'magnet') {
          this.trackMagnetTimerMs = POWERUP_DURATION_MS;
          events.collectedMagnetIds.push(obj.id);
        } else if (obj.type === 'double-score') {
          this.doubleScoreTimerMs = POWERUP_DURATION_MS;
          events.collectedDoubleScoreIds.push(obj.id);
        } else if (obj.type === 'repair-kit') {
          events.collectedRepairIds.push(obj.id);
          if (this.hp === 1) {
            this.hp = Math.min(MAX_HP, this.hp + 1);
            events.repairedHp = true;
          }
        } else if (obj.type === 'obstacle') {
          // Invulnerability window prevents multi-cell 2x1/1x2/2x2 blocks at the same z from double-hitting
          if (this.hitInvulnMs > 0) {
            continue;
          }
          this.hitInvulnMs = OBSTACLE_INVULN_MS;

          if (this.shieldCharges > 0) {
            // ChatGPT shield absorbs HP loss, but STILL applies 60% slowdown
            this.shieldCharges -= 1;
            this.obstaclePenaltyMs = OBSTACLE_PENALTY_MS;
            events.shieldAbsorbedObstacleIds.push(obj.id);
            keyframes.push({ t: crossT, z: obj.z, x: crossX, y: crossY });
          } else if (this.hp > 1) {
            // 1st unshielded hit: slows to 60% and plane begins smoking (hp = 1)
            this.hp -= 1;
            this.obstaclePenaltyMs = OBSTACLE_PENALTY_MS;
            events.hitObstacleIds.push(obj.id);
            keyframes.push({ t: crossT, z: obj.z, x: crossX, y: crossY });
          } else {
            // 2nd unshielded hit: plane crashes/explodes, score up to crash is preserved
            this.hp = 0;
            events.hitObstacleIds.push(obj.id);
            return { t: crossT, z: obj.z, x: crossX, y: crossY };
          }
        }
      }
    }

    // Track magnet also pulls coins across the entire 3x3 grid up to ~1m ahead of the plane
    if (this.trackMagnetTimerMs > 0) {
      const magnetMaxZ = this.z + TRACK_MAGNET_Z_AHEAD;
      for (let lookIdx = this.nextObjIdx; lookIdx < objects.length; lookIdx++) {
        const obj = objects[lookIdx];
        if (obj.z > magnetMaxZ) {
          break;
        }
        if (obj.type !== 'coin' || this.collectedCoinIds.has(obj.id)) {
          continue;
        }
        const dist = Math.hypot(this.x - cellToWorld(obj.col), this.y - cellToWorld(obj.level));
        if (dist <= TRACK_MAGNET_RADIUS) {
          this.collectedCoinIds.add(obj.id);
          this.coins += 1;
          const mult = this.doubleScoreTimerMs > 0 ? DOUBLE_SCORE_MULT : 1;
          this.coinScoreTotal += COIN_SCORE * mult;
          events.collectedCoinIds.push(obj.id);
        }
      }
    }

    return null;
  }

  private updateAttitude(): void {
    let targetRoll = 0;
    let targetPitch = 0;

    if (this.transition) {
      // Stronger bank on faster transitions (smaller durationMs)
      const agilityFactor = clamp(
        1.15 -
          ((this.transition.durationMs - TIMETRAVEL_MIN_MS) /
            (TIMETRAVEL_MAX_MS - TIMETRAVEL_MIN_MS)) *
            0.55,
        0.55,
        1.35,
      );
      const progress = this.transition.elapsedMs / this.transition.durationMs;
      const bell = Math.sin(progress * Math.PI);
      targetRoll = -this.transition.dx * 0.65 * agilityFactor * bell;
      targetPitch = this.transition.dy * 0.32 * agilityFactor * bell;
    }

    const blend = Math.min(1, 16 * FIXED_DT_SEC);
    this.rollRad += (targetRoll - this.rollRad) * blend;
    this.pitchRad += (targetPitch - this.pitchRad) * blend;
  }

  private pushSample(tMs: number, z: number, x: number, y: number): void {
    const tInt = Math.max(0, Math.round(tMs));
    const zInt = Math.round(z * POS_SCALE);
    const xInt = Math.round(x * POS_SCALE);
    const yInt = Math.round(y * POS_SCALE);

    const len = this.path.length;
    if (len >= 4) {
      const lastT = this.path[len - 4];
      const lastZ = this.path[len - 3];
      if (tInt < lastT) {
        return;
      }
      if (tInt === lastT) {
        // Keep latest coordinates for the same millisecond timestamp without regressing z
        this.path[len - 3] = Math.max(lastZ, zInt);
        this.path[len - 2] = xInt;
        this.path[len - 1] = yInt;
        return;
      }
      this.path.push(tInt, Math.max(lastZ, zInt), xInt, yInt);
      return;
    }

    this.path.push(tInt, zInt, xInt, yInt);
  }

  private getCountdownValue(): number {
    if (this.phase !== 'countdown') {
      return 0;
    }
    const elapsed = this.countdownSteps * FIXED_DT_MS;
    const remaining = Math.ceil((COUNTDOWN_TOTAL_MS - elapsed) / COUNTDOWN_STEP_MS);
    return clamp(remaining, 1, 3);
  }

  private captureSnapshot(): SimSnapshot {
    const boost = AGENT_BOOSTS[this.agent];
    const isRacing = this.phase === 'racing';
    const agentMagnet = isRacing && boost.type === 'coin-magnet' && this.timeMs <= boost.durationMs;
    const trackMagnet = isRacing && this.trackMagnetTimerMs > 0;
    const magnetPullRadius = trackMagnet
      ? TRACK_MAGNET_RADIUS
      : agentMagnet && boost.type === 'coin-magnet'
        ? boost.radius
        : 0;
    return {
      timeMs: this.timeMs,
      z: this.z,
      x: this.x,
      y: this.y,
      col: this.col,
      level: this.level,
      throttle: this.throttle,
      speed: this.effectiveSpeed,
      rollRad: this.rollRad,
      pitchRad: this.pitchRad,
      obstaclePenaltyMs: this.obstaclePenaltyMs,
      boostTimerMs: this.boostTimerMs,
      startBoostActive: isRacing && boost.type === 'start-speed' && this.timeMs < boost.durationMs,
      magnetActive: agentMagnet || trackMagnet,
      magnetPullRadius,
      doubleScoreActive: isRacing && this.doubleScoreTimerMs > 0,
      fastTravelActive: isRacing && boost.type === 'fast-travel' && this.timeMs <= boost.durationMs,
      shieldCharges: this.shieldCharges,
      hp: this.hp,
      maxHp: MAX_HP,
      smoking: isRacing && this.hp === 1 && !this.crashed,
      crashed: this.crashed,
      score: this.computeScore(),
      phase: this.phase,
      countdown: this.getCountdownValue(),
    };
  }
}

export function interpolateSnapshot(a: SimSnapshot, b: SimSnapshot, alpha: number): SimSnapshot {
  const u = clamp(alpha, 0, 1);
  return {
    timeMs: a.timeMs + (b.timeMs - a.timeMs) * u,
    z: a.z + (b.z - a.z) * u,
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    col: b.col,
    level: b.level,
    throttle: a.throttle + (b.throttle - a.throttle) * u,
    speed: a.speed + (b.speed - a.speed) * u,
    rollRad: a.rollRad + (b.rollRad - a.rollRad) * u,
    pitchRad: a.pitchRad + (b.pitchRad - a.pitchRad) * u,
    obstaclePenaltyMs: b.obstaclePenaltyMs,
    boostTimerMs: b.boostTimerMs,
    startBoostActive: b.startBoostActive,
    magnetActive: b.magnetActive,
    magnetPullRadius: b.magnetPullRadius,
    doubleScoreActive: b.doubleScoreActive,
    fastTravelActive: b.fastTravelActive,
    shieldCharges: b.shieldCharges,
    hp: b.hp,
    maxHp: b.maxHp,
    smoking: b.smoking,
    crashed: b.crashed,
    score: b.score,
    phase: b.phase,
    countdown: b.countdown,
  };
}
