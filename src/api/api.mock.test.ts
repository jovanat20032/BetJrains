import { afterAll, describe, expect, it, vi } from 'vitest';
import { mockApi as api } from './api.mock.ts';
import { generatePath } from '../../scripts/lib/pathgen.ts';
import track from '../../shared/track.test.json';
import type { TrackData } from '../../shared/types.ts';

describe('api.mock end-to-end', () => {
  const unsubs: Array<() => void> = [];
  afterAll(() => unsubs.forEach((u) => u()));

  it('rejects bad nicknames', async () => {
    await expect(api.registerPlayer('a', 'gemini')).rejects.toMatchObject({ code: 'nickname_too_short' });
    await expect(api.registerPlayer('xXkurac99Xx', 'gemini')).rejects.toMatchObject({ code: 'nickname_profanity' });
  });

  it('register -> start (ghost #1) -> valid submit -> leaderboard; cheat is rejected', async () => {
    const updates = vi.fn();
    unsubs.push(api.subscribeLeaderboard(updates));

    const p = await api.registerPlayer('  Jovana ', 'copilot', '20000000-0000-4000-8000-000000000001');
    expect(p).toEqual({ id: '20000000-0000-4000-8000-000000000001', nickname: 'Jovana', agent: 'copilot' });

    const top = await api.getLeaderboard(10);
    expect(top.length).toBeGreaterThan(0);
    expect(top[0]).not.toHaveProperty('path');

    const start = await api.startRun(p.id, 'copilot', 'pycharm');
    expect(start.ghost?.runId).toBe(top[0].runId);
    expect(start.ghost!.path.length).toBeGreaterThan(100);

    const g = generatePath({ track: track as TrackData, agent: 'copilot', gas: 1 });
    const res = await api.submitRun({
      ticket: start.ticket, playerId: p.id, agent: 'copilot', themeId: 'pycharm',
      trackVersion: start.trackVersion, timeMs: g.timeMs, path: g.path,
    });
    expect(res.valid).toBe(true);
    expect(res.coins).toBe(g.coins);
    expect(res.isPersonalBest).toBe(true);
    expect(res.rank).toBeGreaterThan(0);
    expect(res.percentile).toBeGreaterThanOrEqual(0);

    // Ticket is single-use.
    await expect(
      api.submitRun({ ticket: start.ticket, playerId: p.id, agent: 'copilot', themeId: 'pycharm', trackVersion: start.trackVersion, timeMs: g.timeMs, path: g.path }),
    ).rejects.toMatchObject({ code: 'ticket_used' });

    // Console cheat: 10 s run straight to the finish.
    const s2 = await api.startRun(p.id, 'copilot', 'pycharm');
    const cheat = await api.submitRun({
      ticket: s2.ticket, playerId: p.id, agent: 'copilot', themeId: 'pycharm',
      trackVersion: s2.trackVersion, timeMs: 10000, path: [0, 0, 0, 0, 10000, 160000, 0, 0],
    });
    expect(cheat.valid).toBe(false);
    const after = await api.getLeaderboard(50);
    expect(after.find((e) => e.playerId === p.id)!.scoreMs).toBe(res.scoreMs);

    // Second run: ghost should now be someone better than (or equal to) me.
    const s3 = await api.startRun(p.id, 'copilot', 'pycharm');
    expect(s3.ghost!.scoreMs).toBeLessThanOrEqual(res.scoreMs);

    expect(updates).toHaveBeenCalled();
    expect(await api.getRunGhost(res.runId)).toMatchObject({ runId: res.runId, nickname: 'Jovana' });
  }, 15000);

  it('live planes: throttled send, finish removes, bots present', async () => {
    let latest: unknown[] = [];
    unsubs.push(api.subscribeLivePlanes((pl) => (latest = pl)));
    api.sendLivePosition({ playerId: 'me', nickname: 'Me', agent: 'junie', t: 100, z: 5, x: 0, y: 0 });
    await new Promise((r) => setTimeout(r, 450));
    expect(latest.some((p: any) => p.playerId === 'me')).toBe(true);
    expect(latest.some((p: any) => p.playerId.startsWith('bot-'))).toBe(true);
    api.sendLiveFinish('me');
    expect(latest.some((p: any) => p.playerId === 'me')).toBe(false);
  });
});
