// Integration test against the REAL Supabase project (needs .env). Not part of `npm test`.
// Run: npm run test:int
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { LeaderboardEntry, LivePlane, TrackData } from '../../shared/types.ts';
import { generatePath } from '../../scripts/lib/pathgen.ts';
import { mockApi } from './api.mock.ts';
import { currentTrack } from './tracks.ts';
import { ApiError } from './contract.ts';

// Node 20 has no global WebSocket; supabase realtime needs one.
(globalThis as any).WebSocket ??= WebSocket;
const { realApi: api } = await import('./api.real.ts');

const track: TrackData = currentTrack();
const keys = (o: object) => Object.keys(o).sort();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('api.real against Supabase', () => {
  const cleanups: Array<() => void> = [];
  afterAll(() => cleanups.forEach((c) => c()));

  let playerId = '';
  beforeAll(async () => {
    const p = await api.registerPlayer(`Int${Math.floor(Math.random() * 1e6)}`, 'chatgpt', crypto.randomUUID());
    playerId = p.id;
  });

  it('nickname errors surface as ApiError codes', async () => {
    await expect(api.registerPlayer('a', 'chatgpt', crypto.randomUUID())).rejects.toMatchObject({ code: 'nickname_too_short' });
    await expect(api.startRun(crypto.randomUUID(), 'chatgpt', 'pycharm')).rejects.toBeInstanceOf(ApiError);
  });

  it('full race: start -> submit -> retry is idempotent -> board + realtime update; shapes match mock', async () => {
    const updates: LeaderboardEntry[][] = [];
    cleanups.push(api.subscribeLeaderboard((top) => updates.push(top)));
    await sleep(2500); // initial snapshot + channel joined
    const before = updates.length;

    const start = await api.startRun(playerId, 'chatgpt', 'pycharm');
    expect(start.trackVersion).toBe(track.track_version);
    if (start.ghost) {
      const mockGhost = (await mockApi.startRun((await mockApi.registerPlayer('Shape', 'chatgpt', crypto.randomUUID())).id, 'chatgpt', 'pycharm')).ghost!;
      expect(keys(start.ghost)).toEqual(keys(mockGhost));
    }

    // Watch the raw broadcast that /screen relies on, tagged with our run id.
    const { createClient } = await import('@supabase/supabase-js');
    const screen = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
    const seen = new Map<string, number>();
    const bc = screen.channel('leaderboard').on('broadcast', { event: 'changed' }, ({ payload }) => {
      seen.set((payload as { run_id: string }).run_id, Date.now());
    });
    await new Promise<void>((r) => bc.subscribe((st) => st === 'SUBSCRIBED' && r()));

    const g = generatePath({ track, agent: 'chatgpt', gas: 1 });
    await sleep(g.timeMs + 300); // server checks wall clock >= time_ms
    const run = { ticket: start.ticket, playerId, agent: 'chatgpt' as const, themeId: 'pycharm' as const, trackVersion: start.trackVersion, timeMs: g.timeMs, path: g.path };
    const submittedAt = Date.now();
    const res = await api.submitRun(run);
    const answeredAt = Date.now();
    expect(res.valid).toBe(true);
    expect(res.coins).toBe(g.coins);
    expect(res.isPersonalBest).toBe(true);
    expect(res.rank).toBeGreaterThan(0);

    // Same ticket again = lost-response retry: same stored result, no duplicate run.
    const again = await api.submitRun(run);
    expect(again.runId).toBe(res.runId);

    // Shape parity with mock
    const mp = await mockApi.registerPlayer('Shape2', 'chatgpt', crypto.randomUUID());
    const ms = await mockApi.startRun(mp.id, 'chatgpt', 'pycharm');
    const mockRes = await mockApi.submitRun({ ...run, playerId: mp.id, ticket: ms.ticket, trackVersion: ms.trackVersion });
    expect(keys(res)).toEqual(keys(mockRes));

    const board = await api.getLeaderboard(1000);
    const mine = board.find((e) => e.playerId === playerId)!;
    expect(mine.runId).toBe(res.runId);
    expect(keys(mine)).toEqual(keys((await mockApi.getLeaderboard(1))[0]));

    const ghost = await api.getRunGhost(res.runId);
    expect(ghost?.path).toEqual(g.path);

    // Realtime: the leaderboard broadcast for THIS run must reach a listener within 2 s of submitting
    // (osoba-4 "Gotovo je kada"), and subscribeLeaderboard must have refreshed after it.
    const t0 = Date.now();
    while (!seen.has(res.runId) && Date.now() - t0 < 2000) await sleep(25);
    const lag = (seen.get(res.runId) ?? Infinity) - submittedAt;
    console.log(`broadcast for run arrived ${lag} ms after submit (submit took ${answeredAt - submittedAt} ms)`);
    expect(lag).toBeLessThan(2000);
    while (updates.length === before && Date.now() - t0 < 2000) await sleep(25);
    expect(updates.length).toBeGreaterThan(before);
    await screen.removeAllChannels();
  }, 120_000);

  it('live planes: positions arrive on another client, finish removes the plane', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    // A second, independent client plays the "phone" role.
    const phone = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
    const ch = phone.channel('live-race', { config: { broadcast: { self: false } } });
    await new Promise<void>((r) => ch.subscribe((s) => s === 'SUBSCRIBED' && r()));

    let latest: LivePlane[] = [];
    cleanups.push(api.subscribeLivePlanes((p) => (latest = p)));
    await sleep(2000);
    for (let i = 0; i < 5; i++) {
      await ch.send({ type: 'broadcast', event: 'pos', payload: { player_id: 'int-phone', nickname: 'Phone', agent: 'gemini', t: i * 200, z: i * 10, x: 0, y: 3 } });
      await sleep(200);
    }
    await sleep(500);
    expect(latest.find((p) => p.playerId === 'int-phone')).toMatchObject({ nickname: 'Phone', agent: 'gemini', y: 3 });
    await ch.send({ type: 'broadcast', event: 'finish', payload: { player_id: 'int-phone' } });
    await sleep(800);
    expect(latest.find((p) => p.playerId === 'int-phone')).toBeUndefined();
    await phone.removeAllChannels();
  }, 30_000);
});
