import { describe, expect, it } from 'vitest';
import { bestPerPlayer, percentileOf, pickGhostRun, rankOf, type BestRow } from './leaderboard.ts';

// Points: higher is better (v2, DEC-011).
const row = (playerId: string, points: number, min = 0): BestRow => ({
  runId: `${playerId}-${points}`,
  playerId,
  points,
  createdAt: new Date(Date.UTC(2026, 11, 5, 10, min)).toISOString(),
});

describe('bestPerPlayer', () => {
  it('keeps one best row per player, ties broken by earlier created_at', () => {
    const b = bestPerPlayer([row('a', 30000), row('a', 32000), row('b', 32000, 5), row('c', 32000, 1)]);
    expect(b.map((r) => r.playerId)).toEqual(['a', 'c', 'b']);
  });
});

describe('percentile / rank', () => {
  const board = bestPerPlayer([row('a', 40000), row('b', 35000), row('c', 30000), row('d', 25000), row('e', 20000)]);
  it('counts other players with a worse best', () => {
    expect(percentileOf(board, 'c', 30000)).toBe(50);
    expect(percentileOf(board, 'a', 40000)).toBe(100);
    expect(percentileOf(board, 'e', 20000)).toBe(0);
    expect(rankOf(board, 'c')).toBe(3);
    expect(rankOf(board, 'zzz')).toBeNull();
  });
  it('alone on the board is 100%', () => {
    expect(percentileOf([row('a', 1)], 'a', 1)).toBe(100);
  });
});

describe('pickGhostRun', () => {
  const board = bestPerPlayer([
    row('top', 40000),
    row('p1', 32500),
    row('p2', 32000),
    row('p3', 31500),
    row('p4', 31000),
    row('me', 30000),
    row('slow', 20000),
  ]);
  it('empty board => null', () => expect(pickGhostRun([], 'me')).toBeNull());
  it('new player => #1', () => expect(pickGhostRun(board, 'new')!.playerId).toBe('top'));
  it('random among the 3 closest within 10%', () => {
    const picks = new Set([0, 0.4, 0.99].map((r) => pickGhostRun(board, 'me', () => r)!.playerId));
    expect(picks).toEqual(new Set(['p4', 'p3', 'p2']));
  });
  it('nothing within 10% => next better', () => {
    expect(pickGhostRun(board, 'slow')!.playerId).toBe('me');
  });
  it('#1 races own best', () => expect(pickGhostRun(board, 'top')!.playerId).toBe('top'));
});
