import { afterAll, describe, expect, it, vi } from 'vitest';
import { mockApi as api } from './api.mock.ts';
import { currentTrack } from './tracks.ts';
import { generatePath } from '../../scripts/lib/pathgen.ts';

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

    const start = await api.startRun(p.id, 'copilot', 'pycharm', 'copilot-concord');
    expect(start.planeId).toBe('copilot-concord');
    expect(start.ghost?.runId).toBe(top[0].runId);
    expect(start.ghost!.path.length).toBeGreaterThan(100);

    const g = generatePath({ track: currentTrack(), agent: 'copilot', gas: 1 });
    const res = await api.submitRun({
      ticket: start.ticket, playerId: p.id, agent: 'copilot', themeId: 'pycharm',
      trackVersion: start.trackVersion, timeMs: g.timeMs, path: g.path, crashed: g.crashed,
    });
    expect(res.valid).toBe(true);
    expect(res.points).toBeGreaterThan(0);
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
    expect(after.find((e) => e.playerId === p.id)!.points).toBe(res.points);

    // Second run: ghost should now be someone better than (or equal to) me.
    const s3 = await api.startRun(p.id, 'copilot', 'pycharm');
    expect(s3.ghost!.points).toBeGreaterThanOrEqual(res.points);

    expect(updates).toHaveBeenCalled();
    expect(await api.getRunGhost(res.runId)).toMatchObject({
      runId: res.runId,
      nickname: 'Jovana',
      planeId: 'copilot-concord',
    });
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

  it('only pairs reciprocal duels and relays the opponent position and finish', () => {
    const callbacksFor = () => ({
      onMatch: vi.fn(),
      onPosition: vi.fn(),
      onPeerFinished: vi.fn(),
      onPeerLeft: vi.fn(),
      onError: vi.fn(),
    });
    const adaCallbacks = callbacksFor();
    const graceCallbacks = callbacksFor();
    const ada = api.joinDuel(
      { id: 'duel-player-a', nickname: 'Ada', agent: 'claude-code' },
      'claude-plane',
      'Grace',
      adaCallbacks,
    );
    const grace = api.joinDuel(
      { id: 'duel-player-b', nickname: 'Grace', agent: 'gemini' },
      'gemini-plane',
      'Linus',
      graceCallbacks,
    );
    expect(adaCallbacks.onMatch).not.toHaveBeenCalled();
    expect(graceCallbacks.onMatch).not.toHaveBeenCalled();
    ada.leave();
    grace.leave();

    const firstCallbacks = callbacksFor();
    const secondCallbacks = callbacksFor();
    const first = api.joinDuel(
      { id: 'duel-player-c', nickname: 'Jovana', agent: 'copilot' },
      'copilot-concord',
      '  MILOŠ ',
      firstCallbacks,
    );
    const second = api.joinDuel(
      { id: 'duel-player-d', nickname: 'Miloš', agent: 'junie' },
      'junie-ufo',
      'JOVANA',
      secondCallbacks,
    );

    expect(firstCallbacks.onMatch).toHaveBeenCalledWith(
      { id: 'duel-player-d', nickname: 'Miloš', agent: 'junie', planeId: 'junie-ufo' },
      expect.any(Number),
    );
    expect(secondCallbacks.onMatch).toHaveBeenCalledWith(
      { id: 'duel-player-c', nickname: 'Jovana', agent: 'copilot', planeId: 'copilot-concord' },
      expect.any(Number),
    );

    const position = { t: 100, z: 12, x: 3, y: 0 };
    second.sendPosition(position);
    expect(firstCallbacks.onPosition).toHaveBeenCalledWith(position);
    second.finish();
    expect(firstCallbacks.onPeerFinished).toHaveBeenCalledTimes(1);
    first.leave();
    expect(secondCallbacks.onPeerLeft).toHaveBeenCalledTimes(1);
    second.leave();
  });
});
