// Local AI opponent for "vs agent" mode. No network, no API key: a small look-ahead heuristic
// that reads the shared track and produces the same RaceInput a touch controller would.
import { HIT_RADIUS, MAX_HP, SPEED_MIN } from '../../shared/constants';
import type { Dir, GridCol, GridLevel, RaceInput, TrackData, TrackObject } from '../../shared/types';
import { FIXED_DT_MS, type RaceSimulation } from './simulation';

export interface AgentBotOptions {
  /** Deterministic RNG seed (same seed + same player moves = same race). */
  seed?: number;
  /** How often the bot re-plans (ms). Acts as its reaction time. */
  decisionMs?: number;
  /** How far ahead it looks (seconds of travel). */
  lookaheadSec?: number;
  /** Throttle while cruising (0..1). */
  cruiseThrottle?: number;
  /** Chance per decision to "look away" for 250-600 ms: keeps the bot beatable. */
  mistakeRate?: number;
}

// Tuned on shared/track.json v2 with the 3-powerup layout (60 seeds): ~27 400 points on average, median
// ~28 900, best ~29 400; about 1 run in 15 crashes. That is just below the best booth players (29 486
// on 2026-12-06), so good players can beat it and newcomers have a target.
const DEFAULTS: Required<AgentBotOptions> = {
  seed: 1,
  decisionMs: 150,
  lookaheadSec: 1.1,
  cruiseThrottle: 0.35,
  mistakeRate: 0.35,
};

/** Throttle on the step a lane change starts: low gas = fast timetravel (same trick a player can use). */
const STEER_THROTTLE = 0.25;
const MOVE_COST = 12;
const SECOND_STEP_WEIGHT = 0.6;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cellIdx = (col: number, level: number): number => level * 3 + col;

export class AgentBot {
  private readonly track: TrackData;
  private readonly opts: Required<AgentBotOptions>;
  private readonly rand: () => number;
  private readonly decisionSteps: number;

  private stepCounter = 0;
  private nextObjIdx = 0;
  private releaseNext = false;

  constructor(track: TrackData, options: AgentBotOptions = {}) {
    this.track = track;
    this.opts = { ...DEFAULTS, ...options };
    this.rand = mulberry32(this.opts.seed);
    this.decisionSteps = Math.max(1, Math.round(this.opts.decisionMs / FIXED_DT_MS));
  }

  /**
   * Input for the bot's next fixed step. `isBlocked` says whether a cell is occupied by the player
   * (the simulation enforces it anyway; the bot uses it to avoid wasting a move).
   */
  decide(self: RaceSimulation, isBlocked: (col: GridCol, level: GridLevel) => boolean): RaceInput {
    const cruise: RaceInput = { dx: 0, dy: 0, throttle: this.opts.cruiseThrottle };
    if (self.getPhase() !== 'racing') return cruise;

    // A gesture only counts when the direction changes, so a move is always followed by a release.
    if (this.releaseNext) {
      this.releaseNext = false;
      return cruise;
    }
    if (self.isTransitioning()) return cruise;

    this.stepCounter += 1;
    if (this.stepCounter < this.decisionSteps) return cruise;
    this.stepCounter = 0;

    if (this.rand() < this.opts.mistakeRate) {
      const blindMs = 250 + this.rand() * 350;
      this.stepCounter = -Math.round(blindMs / FIXED_DT_MS);
      return cruise;
    }

    const snap = self.getCurrSnapshot();
    const scores = this.scoreCells(snap.z, Math.max(snap.speed, SPEED_MIN), snap.hp);

    let bestDx: Dir = 0;
    let bestDy: Dir = 0;
    let best = -Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const col = snap.col + dx;
        const level = snap.level + dy;
        if (col < 0 || col > 2 || level < 0 || level > 2) continue;
        const moving = dx !== 0 || dy !== 0;
        if (moving && isBlocked(col as GridCol, level as GridLevel)) continue;

        let next = -Infinity;
        for (let ny = level - 1; ny <= level + 1; ny++) {
          for (let nx = col - 1; nx <= col + 1; nx++) {
            if (nx < 0 || nx > 2 || ny < 0 || ny > 2) continue;
            next = Math.max(next, scores.far[cellIdx(nx, ny)]);
          }
        }
        const value =
          scores.near[cellIdx(col, level)] +
          scores.far[cellIdx(col, level)] +
          SECOND_STEP_WEIGHT * Math.max(0, next) -
          (moving ? MOVE_COST : 0);
        if (value > best) {
          best = value;
          bestDx = dx as Dir;
          bestDy = dy as Dir;
        }
      }
    }

    if (bestDx === 0 && bestDy === 0) return cruise;
    this.releaseNext = true;
    return { dx: bestDx, dy: bestDy, throttle: STEER_THROTTLE };
  }

  /**
   * Values every cell by what lies ahead in it. `near` holds what the plane reaches within ~0.35 s
   * (it can still dodge one cell), `far` the rest of the look-ahead window, weighted by proximity.
   */
  private scoreCells(z: number, speed: number, hp: number): { near: number[]; far: number[] } {
    const near = new Array<number>(9).fill(0);
    const far = new Array<number>(9).fill(0);
    const objects = this.track.objects;

    while (this.nextObjIdx < objects.length && objects[this.nextObjIdx].z < z - HIT_RADIUS) {
      this.nextObjIdx += 1;
    }

    const horizonZ = z + speed * this.opts.lookaheadSec;
    for (let i = this.nextObjIdx; i < objects.length && objects[i].z <= horizonZ; i++) {
      const obj = objects[i];
      if (obj.z < z) continue;
      const tSec = (obj.z - z) / speed;
      const weight = 1 / (1 + tSec * 2);
      const value = this.objectValue(obj, hp) * weight;
      const idx = cellIdx(obj.col, obj.level);
      if (tSec < 0.35) near[idx] += value;
      else far[idx] += value;
    }
    return { near, far };
  }

  private objectValue(obj: TrackObject, hp: number): number {
    switch (obj.type) {
      case 'obstacle':
        return hp <= 1 ? -2500 : -1200;
      case 'coin':
        return 100;
      case 'boost':
        return 70;
      case 'double-score':
        return 60;
      case 'magnet':
        return 50;
      case 'repair-kit':
        return hp < MAX_HP ? 150 : 5;
    }
  }
}
