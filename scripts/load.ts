// Load test (osoba-4 task 13): N concurrent players do start-run, stream live positions at LIVE_POSITION_HZ
// for the whole race over their own Realtime connection, then submit-run. One extra client plays /screen
// and measures how many positions actually arrive.
//
// Usage: npx tsx scripts/load.ts [players=50]      (needs .env with VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import type { AgentId, TrackData } from '../shared/types.ts';
import { LIVE_POSITION_HZ } from '../shared/constants.ts';
import { positionAt } from '../shared/scoring/index.ts';
import { generatePath } from './lib/pathgen.ts';

(globalThis as any).WebSocket ??= WebSocket;

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const URL_ = process.env.VITE_SUPABASE_URL!;
const KEY = process.env.VITE_SUPABASE_ANON_KEY!;
if (!URL_ || !KEY) throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env');

const N = Number(process.argv[2] ?? 50);
// LOAD_HZ=2 tries a lower live rate without changing shared/constants.ts.
const HZ = Number(process.env.LOAD_HZ ?? LIVE_POSITION_HZ);
// LOAD_SEND=ws makes every phone SUBSCRIBE to live-race (each phone then also receives everyone else's
// positions: N^2 fan-out). Default 'rest' = phones only send via REST, like src/api does.
const SEND_MODE = process.env.LOAD_SEND === 'ws' ? 'ws' : 'rest';
const track: TrackData = JSON.parse(
  readFileSync(existsSync('shared/track.json') ? 'shared/track.json' : 'shared/track.test.json', 'utf8'),
);
const AGENTS: AgentId[] = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'];
const headers = { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${KEY}` };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const latencies: Record<string, number[]> = { 'register-player': [], 'start-run': [], 'submit-run': [] };
const errors: string[] = [];
async function fn<T>(name: keyof typeof latencies, body: unknown): Promise<T | null> {
  const t0 = performance.now();
  try {
    const r = await fetch(`${URL_}/functions/v1/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
    latencies[name].push(performance.now() - t0);
    const j = await r.json();
    if (!r.ok) {
      errors.push(`${name} ${r.status} ${JSON.stringify(j)}`);
      return null;
    }
    return j as T;
  } catch (e) {
    errors.push(`${name} network ${String(e)}`);
    return null;
  }
}
const pct = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]) : NaN;
};

async function joined(ch: RealtimeChannel): Promise<boolean> {
  return new Promise((r) => {
    const t = setTimeout(() => r(false), 15_000);
    ch.subscribe((s) => {
      if (s === 'SUBSCRIBED') {
        clearTimeout(t);
        r(true);
      } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') {
        clearTimeout(t);
        r(false);
      }
    });
  });
}

async function main() {
  console.log(`Load test: ${N} concurrent players, ${HZ} Hz live positions, track v${track.track_version}`);

  // /screen listener
  const screen = createClient(URL_, KEY);
  let received = 0;
  let finishes = 0;
  const perPlayer = new Map<string, number>();
  const screenCh = screen
    .channel('live-race', { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'pos' }, ({ payload }) => {
      received++;
      const id = (payload as { player_id: string }).player_id;
      perPlayer.set(id, (perPlayer.get(id) ?? 0) + 1);
    })
    .on('broadcast', { event: 'finish' }, () => finishes++);
  if (!(await joined(screenCh))) throw new Error('/screen listener could not join live-race');

  // Players: register + start in parallel
  const players = await Promise.all(
    Array.from({ length: N }, async (_, i) => {
      const id = randomUUID();
      const agent = AGENTS[i % AGENTS.length];
      await fn('register-player', { id, nickname: `Load${String(i).padStart(3, '0')}`, agent });
      const s = await fn<{ ticket: string; track_version: number }>('start-run', { player_id: id, agent, theme_id: 'pycharm' });
      const g = generatePath({ track, agent, gas: 0.7 + (i % 4) * 0.1 });
      const client = createClient(URL_, KEY);
      const ch = client.channel('live-race', { config: { broadcast: { self: false, ack: false } } });
      return { id, agent, s, g, client, ch, ok: false };
    }),
  );
  const joinedOk = await Promise.all(players.map(async (p) => (p.ok = SEND_MODE === 'ws' ? await joined(p.ch) : true)));
  const connected = joinedOk.filter(Boolean).length;
  console.log(`send mode: ${SEND_MODE}, phones ready: ${connected}/${N}, + 1 screen listener`);

  // Race: every player streams its own path at LIVE_POSITION_HZ (staggered start like real phones).
  let sent = 0;
  let sendErrors = 0;
  const t0 = performance.now();
  await Promise.all(
    players.map(async (p, i) => {
      if (!p.ok || !p.s) return;
      await sleep((i * 37) % 200);
      const start = performance.now();
      while (true) {
        const t = performance.now() - start;
        if (t >= p.g.timeMs) break;
        const pos = positionAt(p.g.path, t);
        const payload = { player_id: p.id, nickname: `Load${i}`, agent: p.agent, t: Math.round(t), z: pos.z, x: pos.x, y: pos.y };
        const ok =
          SEND_MODE === 'ws'
            ? (await p.ch.send({ type: 'broadcast', event: 'pos', payload })) === 'ok'
            : await p.ch.httpSend('pos', payload).then((r) => r.success, () => false); // 429 throws
        sent++;
        if (!ok) sendErrors++;
        await sleep(1000 / HZ);
      }
      if (SEND_MODE === 'ws') await p.ch.send({ type: 'broadcast', event: 'finish', payload: { player_id: p.id } });
      else await p.ch.httpSend('finish', { player_id: p.id }).catch(() => undefined);
      await fn('submit-run', {
        ticket: p.s.ticket,
        player_id: p.id,
        agent: p.agent,
        theme_id: 'pycharm',
        track_version: p.s.track_version,
        time_ms: p.g.timeMs,
        ghost: p.g.path,
        crashed: p.g.crashed,
      });
    }),
  );
  const secs = (performance.now() - t0) / 1000;
  await sleep(1500);

  const expectedRate = connected * HZ;
  const minPer = Math.min(...[...perPlayer.values()]);
  console.log('\n--- Results ---');
  console.log(`race wall time: ${secs.toFixed(1)} s`);
  console.log(`positions sent: ${sent} (${(sent / secs).toFixed(0)}/s, expected ~${expectedRate}/s), send errors: ${sendErrors}`);
  console.log(`positions received on /screen: ${received} (${((100 * received) / Math.max(1, sent)).toFixed(1)}%), finishes: ${finishes}/${connected}`);
  console.log(`players seen on /screen: ${perPlayer.size}/${connected}, fewest updates for one player: ${minPer}`);
  for (const [k, v] of Object.entries(latencies)) {
    console.log(`${k}: n=${v.length} p50=${pct(v, 50)} ms p95=${pct(v, 95)} ms max=${pct(v, 100)} ms`);
  }
  console.log(`HTTP errors: ${errors.length}`);
  for (const e of errors.slice(0, 10)) console.log('  ' + e);

  await Promise.all(players.map((p) => p.client.removeAllChannels()));
  await screen.removeAllChannels();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
