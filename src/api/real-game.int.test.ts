// Integration test: plays the REAL game simulation (osoba 1's RaceSimulation) on the CURRENT track with a
// random "human" (joystick flicks, gas changes), then submits through the real src/api exactly like a phone.
// Every run must be stored valid, server coins must equal the game's coins, and the player must be on the board.
// Needs .env; not part of `npm test`. Run: npm run test:int
import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { AgentId, Dir, RaceInput, TrackData } from '../../shared/types.ts';
import { RaceSimulation } from '../game/simulation.ts';
import { currentTrack } from './tracks.ts';

(globalThis as any).WebSocket ??= WebSocket;
const { realApi: api } = await import('./api.real.ts');

const track: TrackData = currentTrack();
const AGENTS: AgentId[] = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function rngFrom(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

function play(agent: AgentId, seed: number) {
  const rng = rngFrom(seed);
  const sim = new RaceSimulation(track, agent);
  let input: RaceInput = { dx: 0, dy: 0, throttle: 0.8 };
  for (let step = 0; step < 60 * 180 && !sim.getResult(); step++) {
    if (step % 15 === 0) {
      const r = rng();
      const dir = (): Dir => (Math.floor(rng() * 3) - 1) as Dir;
      input = {
        dx: r < 0.3 ? dir() : 0,
        dy: r < 0.3 ? dir() : 0,
        throttle: rng() < 0.15 ? 0.4 + rng() * 0.6 : input.throttle,
      };
    }
    sim.step(input);
  }
  const res = sim.getResult();
  if (!res) throw new Error('race did not finish');
  return res;
}

describe(`real game on track v${track.track_version} -> Supabase`, () => {
  it(
    'every agent: run stored valid, server coins == game coins, player on leaderboard',
    async () => {
      const results = await Promise.all(
        AGENTS.map(async (agent, i) => {
          const nickname = `Int${String(900 + i)}`;
          const p = await api.registerPlayer(nickname, agent, crypto.randomUUID());
          const start = await api.startRun(p.id, agent, 'pycharm');
          expect(start.trackVersion).toBe(track.track_version);
          const race = play(agent, 1000 + i * 7919);
          await sleep(race.timeMs + 500); // the server checks wall clock >= time_ms, like a real race
          const res = await api.submitRun({
            ticket: start.ticket,
            playerId: p.id,
            agent,
            themeId: 'pycharm',
            trackVersion: start.trackVersion,
            timeMs: race.timeMs,
            path: race.path,
            crashed: race.crashed === true,
          });
          return { agent, nickname, race, res };
        }),
      );
      const board = await api.getLeaderboard(50);
      for (const { agent, nickname, race, res } of results) {
        console.log(
          `${nickname} ${agent}: time ${race.timeMs} ms, crashed=${race.crashed === true}, coins game=${race.coinsClient} server=${res.coins}, points game=${race.scoreClient} server=${res.points}, valid=${res.valid}, rank=${res.rank}`,
        );
        expect(res.valid, `${agent} run rejected`).toBe(true);
        // The Copilot magnet is not in main's game yet (osoba 1 feat/game-core), so the server may count more.
        if (agent === 'copilot') expect(res.coins).toBeGreaterThanOrEqual(race.coinsClient);
        else expect(res.coins, `${agent} coins`).toBe(race.coinsClient);
        expect(board.some((e) => e.nickname === nickname)).toBe(true);
      }
    },
    240_000,
  );
});
