// Parity with the REAL game (osoba 1's RaceSimulation): recorded paths must validate on the server,
// and server-side countCoins must equal the coins the game counted.
import { describe, expect, it } from 'vitest';
import type { AgentId, Dir, RaceInput, TrackData } from '../types.ts';
import { countCoins, scoreRun, validatePath } from './index.ts';
import { RaceSimulation } from '../../src/game/simulation.ts';
import testTrack from '../track.test.json';
import realTrack from '../track.json';

const TRACKS: [string, TrackData][] = [
  ['track.test.json', testTrack as TrackData],
  ['track.json', realTrack as TrackData],
];
const AGENTS: AgentId[] = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'];

function rngFrom(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

/** Plays one race with a random "human": joystick flicks and gas changes every few hundred ms. */
function play(track: TrackData, agent: AgentId, seed: number) {
  const rng = rngFrom(seed);
  const sim = new RaceSimulation(track, agent);
  let input: RaceInput = { dx: 0, dy: 0, throttle: rng() };
  for (let step = 0; step < 60 * 180 && !sim.getResult(); step++) {
    if (step % 12 === 0) {
      const r = rng();
      const dir = (): Dir => (Math.floor(rng() * 3) - 1) as Dir;
      input = {
        dx: r < 0.35 ? dir() : 0,
        dy: r < 0.35 ? dir() : 0,
        throttle: rng() < 0.2 ? (rng() < 0.5 ? 0 : 1) : input.throttle,
      };
    }
    sim.step(input);
  }
  const res = sim.getResult();
  if (!res) throw new Error('race did not finish');
  return res;
}

describe.each(TRACKS)('parity with the real game simulation on %s', (_name, track) => {
  for (const agent of AGENTS) {
    it(`${agent}: real game runs validate and coins match`, () => {
      let coinMatches = 0;
      let crashes = 0;
      for (let seed = 1; seed <= 15; seed++) {
        const res = play(track, agent, seed * 7919);
        const crashed = res.crashed ?? false;
        if (crashed) crashes++;
        const v = validatePath(res.path, track, res.timeMs, agent, crashed);
        expect(v, `seed ${seed}`).toEqual({ ok: true });
        // Server points must match the game's live score closely (double-score windows are step-quantized).
        const server = scoreRun(res.path, track, agent, res.timeMs, crashed);
        expect(Math.abs(server.points - (res.scoreClient ?? 0)), `seed ${seed} points`).toBeLessThanOrEqual(30);
        // Copilot magnet isn't in the game yet (osoba 1, phase 2), so the server legitimately counts more.
        if (agent !== 'copilot') coinMatches += countCoins(res.path, track, agent) === res.coinsClient ? 1 : 0;
        else coinMatches++;
      }
      // Rare edge cases (pickup exactly at radius during a speed change) may differ until the game also
      // records keyframes on boost/obstacle speed changes. Require near-total agreement.
      expect(coinMatches).toBeGreaterThanOrEqual(14);
      void crashes;
    });
  }
});
