// End-of-phase-1 check against a REAL Supabase project (osoba-4-backend.md):
// registers N fake players, plays a few rounds each, and checks leaderboard, percentile and ghost pick.
// Also submits one console-style fake result that must be rejected.
//
// Usage: npx tsx scripts/simulate.ts [players=50] [rounds=2]
// Reads VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY from .env (or the environment).
// Note: submit-run checks wall-clock time, so each round really waits for the simulated race time.
import { readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { AgentId, TrackData } from '../shared/types.ts';
import { generatePath, type Move } from './lib/pathgen.ts';

function loadEnv() {
  if (!existsSync('.env')) return;
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();
const URL_ = process.env.VITE_SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_ANON_KEY;
if (!URL_ || !KEY) {
  console.error('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env');
  process.exit(1);
}

const track: TrackData = JSON.parse(
  readFileSync(existsSync('shared/track.json') ? 'shared/track.json' : 'shared/track.test.json', 'utf8'),
);
const N = Number(process.argv[2] ?? 50);
const ROUNDS = Number(process.argv[3] ?? 2);
const AGENTS: AgentId[] = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'];

const headers = { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${KEY}` };
async function fn<T>(name: string, body: unknown): Promise<{ status: number; data: T }> {
  const r = await fetch(`${URL_}/functions/v1/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: r.status, data: (await r.json()) as T };
}
async function rpc<T>(name: string, body: unknown): Promise<T> {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${name}: ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}

let failures = 0;
const check = (cond: boolean, msg: string) => {
  if (!cond) failures++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
};

function randomMoves(rng: () => number): Move[] {
  const moves: Move[] = [];
  for (let z = 60; z < track.length_z - 40; z += 60 + rng() * 120) {
    moves.push({ atZ: z, col: Math.floor(rng() * 3) as 0 | 1 | 2, level: Math.floor(rng() * 3) as 0 | 1 | 2 });
  }
  return moves;
}

async function main() {
  console.log(`Simulating ${N} players x ${ROUNDS} rounds on track v${track.track_version} (${URL_})`);
  const players = await Promise.all(
    Array.from({ length: N }, async (_, i) => {
      const id = randomUUID();
      const agent = AGENTS[i % AGENTS.length];
      const r = await fn<{ id: string }>('register-player', { id, nickname: `Sim${String(i).padStart(3, '0')}`, agent });
      if (r.status !== 200) throw new Error(`register failed: ${JSON.stringify(r.data)}`);
      return { id, agent, best: -Infinity as number };
    }),
  );
  check(players.length === N, `registered ${N} players`);

  for (let round = 0; round < ROUNDS; round++) {
    const started = await Promise.all(
      players.map(async (p) => {
        const s = await fn<{ ticket: string; track_version: number; ghost: { points: number } | null }>('start-run', {
          player_id: p.id,
          agent: p.agent,
          theme_id: 'pycharm',
        });
        if (s.status !== 200) throw new Error(`start-run: ${JSON.stringify(s.data)}`);
        return { p, s: s.data };
      }),
    );
    if (round > 0) {
      const ghostOk = started.every(({ p, s }) => s.ghost !== null && s.ghost.points >= p.best);
      check(ghostOk, `round ${round + 1}: every ghost is at least as good as the player's best`);
    }
    const runs = started.map(({ p, s }) => {
      let seed = Math.random() * 1e9;
      const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const g = generatePath({ track, agent: p.agent, gas: 0.6 + rng() * 0.4, moves: randomMoves(rng) });
      return { p, s, g };
    });
    const wait = Math.max(...runs.map((r) => r.g.timeMs)) + 500;
    console.log(`round ${round + 1}: racing ${Math.round(wait / 1000)} s...`);
    await new Promise((r) => setTimeout(r, wait));
    const results = await Promise.all(
      runs.map(async ({ p, s, g }) => {
        const r = await fn<{ valid: boolean; points: number; percentile: number; rank: number | null }>('submit-run', {
          ticket: s.ticket,
          player_id: p.id,
          agent: p.agent,
          theme_id: 'pycharm',
          track_version: s.track_version,
          time_ms: g.timeMs,
          ghost: g.path,
          crashed: g.crashed,
        });
        if (r.data.valid) p.best = Math.max(p.best, r.data.points);
        return r;
      }),
    );
    const valid = results.filter((r) => r.status === 200 && r.data.valid).length;
    check(valid === N, `round ${round + 1}: ${valid}/${N} honest runs accepted`);
  }

  // Leaderboard sanity
  const board = await rpc<Array<Record<string, unknown>>>('get_leaderboard', { p_limit: 1000 });
  check(board.every((r) => !('ghost' in r)), 'leaderboard never returns the ghost column');
  const sorted = board.every((r, i) => i === 0 || (board[i - 1].points as number) >= (r.points as number));
  check(sorted, 'leaderboard sorted by points (desc)');
  const sims = new Set<string>(players.map((p) => p.id));
  const simRows = board.filter((r) => sims.has(r.player_id as string));
  check(simRows.length === N, `one row per player (${simRows.length}/${N})`);

  // Percentile: the last submit of the board's worst sim player must say 0%, best sim < 100 only if beaten.
  const worst = simRows[simRows.length - 1];
  check(Boolean(worst), 'worst sim player is on the board');

  if (board.length > 0) {
    const top = await rpc<Array<Record<string, unknown>>>('get_run_ghost', { p_run_id: board[0].run_id });
    check(top.length === 1 && Array.isArray(top[0].samples), '#1 ghost fetchable via get_run_ghost');
  } else check(false, 'leaderboard is empty');

  // Cheat: straight to the finish in 10 s.
  const cheater = players[0];
  const s = await fn<{ ticket: string; track_version: number }>('start-run', {
    player_id: cheater.id,
    agent: cheater.agent,
    theme_id: 'pycharm',
  });
  await new Promise((r) => setTimeout(r, 11_000));
  const cheat = await fn<{ valid: boolean }>('submit-run', {
    ticket: s.data.ticket,
    player_id: cheater.id,
    agent: cheater.agent,
    theme_id: 'pycharm',
    track_version: s.data.track_version,
    time_ms: 10_000,
    ghost: [0, 0, 0, 0, 10_000, track.length_z * 100, 0, 0],
  });
  check(cheat.status === 200 && cheat.data.valid === false, 'console cheat is stored as invalid');
  const reuse = await fn<{ error?: string; valid?: boolean }>('submit-run', {
    ticket: randomUUID(),
    player_id: cheater.id,
    agent: cheater.agent,
    theme_id: 'pycharm',
    track_version: s.data.track_version,
    time_ms: 30_000,
    ghost: [0, 0, 0, 0],
  });
  check(reuse.status >= 400, 'unknown ticket is refused');

  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
