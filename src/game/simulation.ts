import {
  AGENT_BOOSTS,
  BOOST_DURATION_MS,
  BOOST_SPEED_MULT,
  CELL_SIZE,
  GHOST_SAMPLE_MS,
  OBSTACLE_PENALTY_MS,
  OBSTACLE_SPEED_MULT,
  POS_SCALE,
  SIM_HZ,
  SPEED_MAX,
  SPEED_MIN,
  THROTTLE_RESPONSE,
  TIMETRAVEL_MAX_MS,
  TIMETRAVEL_MIN_MS,
} from '../../shared/constants';
import { hitRadius } from '../../shared/scoring';
import type {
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
  fastTravelActive: boolean;
  shieldCharges: number;
  phase: 'countdown' | 'racing' | 'finished';
  countdown: number;
}

export interface StepEvents {
  collectedCoinIds: string[];
  hitObstacleIds: string[];
  shieldAbsorbedObstacleIds: string[];
  hitBoostIds: string[];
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
  private queuedDir: { dx: Dir; dy: Dir } | null = null;
  private prevInputDx: Dir = 0;
  private prevInputDy: Dir = 0;

  private obstaclePenaltyMs = 0;
  private boostTimerMs = 0;
  private shieldCharges: number;
  private coins = 0;
  private nextObjIdx = 0;

  private rollRad = 0;
  private pitchRad = 0;

  private path: GhostPath = [];
  private nextSampleMs = 0;
  private result: RaceResult | null = null;

  private prevSnapshot: SimSnapshot;
  private currSnapshot: SimSnapshot;

  constructor(track: TrackData, agent: AgentId) {
    this.track = track;
    this.agent = agent;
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
    return {
      timeMs: Math.round(this.timeMs),
      coins: this.coins,
      throttle: this.throttle,
      ghostDeltaMs,
      phase: this.phase,
      countdown: this.getCountdownValue(),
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
      hitObstacleIds: [],
      shieldAbsorbedObstacleIds: [],
      hitBoostIds: [],
      finished: false,
    };

    this.prevSnapshot = this.currSnapshot;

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
        this.pushSample(0, 0, 0, 0);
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
    //    (also appends start keyframes for boost / unshielded obstacle penalty)
    this.processTrackObjects(prevT, prevZ, prevX, prevY, events, keyframes);

    // Keep all sub-step keyframes chronologically ordered before merging with regular samples
    if (keyframes.length > 1) {
      keyframes.sort((a, b) => a.t - b.t);
    }

    // 5. Update visual banking angles (ease applied ONLY to tilt, never to position)
    this.updateAttitude();

    // 6. Check finish line crossing
    if (this.z >= this.track.length_z) {
      const dz = this.z - prevZ;
      const alpha = dz > 0 ? clamp((this.track.length_z - prevZ) / dz, 0, 1) : 1;
      const finishTimeMs = Math.round(prevT + (this.timeMs - prevT) * alpha);
      const finishX = prevX + (this.x - prevX) * alpha;
      const finishY = prevY + (this.y - prevY) * alpha;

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
      };
      events.finished = true;
      this.currSnapshot = this.captureSnapshot();
      return events;
    }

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
  ): void {
    const objects = this.track.objects;
    const dz = this.z - prevZ;

    while (this.nextObjIdx < objects.length && objects[this.nextObjIdx].z <= this.z) {
      const obj = objects[this.nextObjIdx];
      this.nextObjIdx += 1;

      if (obj.z < prevZ && prevZ > 0) {
        continue;
      }

      const u = dz > 0 ? clamp((obj.z - prevZ) / dz, 0, 1) : 0;
      const crossX = prevX + (this.x - prevX) * u;
      const crossY = prevY + (this.y - prevY) * u;
      const crossT = prevT + (this.timeMs - prevT) * u;

      const objX = cellToWorld(obj.col);
      const objY = cellToWorld(obj.level);
      const dist = Math.hypot(crossX - objX, crossY - objY);
      const radius = hitRadius(obj.type, this.agent, crossT);

      if (dist <= radius) {
        if (obj.type === 'coin') {
          this.coins += 1;
          events.collectedCoinIds.push(obj.id);
        } else if (obj.type === 'obstacle') {
          if (this.shieldCharges > 0) {
            this.shieldCharges -= 1;
            events.shieldAbsorbedObstacleIds.push(obj.id);
          } else {
            this.obstaclePenaltyMs = OBSTACLE_PENALTY_MS;
            events.hitObstacleIds.push(obj.id);
            keyframes.push({ t: crossT, z: obj.z, x: crossX, y: crossY });
          }
        } else if (obj.type === 'boost') {
          this.boostTimerMs = BOOST_DURATION_MS;
          events.hitBoostIds.push(obj.id);
          keyframes.push({ t: crossT, z: obj.z, x: crossX, y: crossY });
        }
      }
    }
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
      magnetActive: isRacing && boost.type === 'coin-magnet' && this.timeMs <= boost.durationMs,
      fastTravelActive: isRacing && boost.type === 'fast-travel' && this.timeMs <= boost.durationMs,
      shieldCharges: this.shieldCharges,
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
    fastTravelActive: b.fastTravelActive,
    shieldCharges: b.shieldCharges,
    phase: b.phase,
    countdown: b.countdown,
  };
}
