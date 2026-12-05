import { describe, expect, it } from 'vitest';
import track from '../../shared/track.json';
import type { GridCol, GridLevel, RaceInput, TrackData } from '../../shared/types';
import { AgentBot } from './agentBot';
import { RaceSimulation } from './simulation';

const realTrack = track as TrackData;
const emptyTrack: TrackData = { track_version: 0, length_z: 400, min_possible_time_ms: 0, objects: [] };
const idle: RaceInput = { dx: 0, dy: 0, throttle: 0.8 };

function runBot(seed: number): RaceSimulation {
  const sim = new RaceSimulation(realTrack, 'junie', { startCol: 0 });
  const bot = new AgentBot(realTrack, { seed });
  for (let i = 0; i < 60 * 120 && sim.getPhase() !== 'finished'; i++) {
    sim.step(bot.decide(sim, () => false));
  }
  return sim;
}

describe('AgentBot', () => {
  it('drives the real track: mostly finishes and collects coins', () => {
    const sims = Array.from({ length: 12 }, (_, i) => runBot(i + 1));
    for (const sim of sims) expect(sim.getPhase()).toBe('finished');
    const finished = sims.filter((s) => !s.isCrashed()).length;
    const avgCoins = sims.reduce((sum, s) => sum + s.getCoins(), 0) / sims.length;
    expect(finished).toBeGreaterThanOrEqual(9);
    expect(avgCoins).toBeGreaterThan(5);
  });

  it('is deterministic for a seed', () => {
    expect(runBot(7).getResult()?.path).toEqual(runBot(7).getResult()?.path);
  });
});

describe('cell blocking', () => {
  function race(): RaceSimulation {
    const sim = new RaceSimulation(emptyTrack, 'claude-code');
    while (sim.getPhase() === 'countdown') sim.step(idle);
    return sim;
  }

  it('refuses a lane change into a blocked cell and reports it', () => {
    const sim = race();
    sim.setCellBlocker((col, level) => col === 2 && level === 1);
    const events = sim.step({ dx: 1, dy: 0, throttle: 0.8 });
    expect(events.blocked).toBe(true);
    expect(sim.isTransitioning()).toBe(false);
    expect(sim.getCurrSnapshot().col).toBe(1);
  });

  it('allows the move into a free cell', () => {
    const sim = race();
    sim.setCellBlocker((col, level) => col === 2 && level === 1);
    const events = sim.step({ dx: -1, dy: 0, throttle: 0.8 });
    expect(events.blocked).toBe(false);
    expect(sim.isTransitioning()).toBe(true);
  });

  it('blocksCellAt only counts a nearby, racing plane in or moving into the cell', () => {
    const other = new RaceSimulation(emptyTrack, 'junie', { startCol: 2 as GridCol, startLevel: 1 as GridLevel });
    expect(other.blocksCellAt(2, 1, 0)).toBe(false); // still in countdown
    while (other.getPhase() === 'countdown') other.step(idle);
    const z = other.getCurrSnapshot().z;
    expect(other.blocksCellAt(2, 1, z)).toBe(true);
    expect(other.blocksCellAt(1, 1, z)).toBe(false);
    expect(other.blocksCellAt(2, 1, z + 50)).toBe(false); // far apart along z
    other.step({ dx: 0, dy: 1, throttle: 0.8 });
    expect(other.blocksCellAt(2, 2, z)).toBe(true); // moving into it
  });

  it('a non-centre start cell starts the recorded path there', () => {
    const sim = new RaceSimulation(emptyTrack, 'junie', { startCol: 0 });
    while (sim.getPhase() === 'countdown') sim.step(idle);
    const path = sim.getResult()?.path ?? (sim as unknown as { path: number[] }).path;
    expect(path[2]).toBe(-300); // x = -3 world units * POS_SCALE
  });
});
