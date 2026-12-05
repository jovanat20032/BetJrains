import { describe, expect, it } from 'vitest';
import { areDuelInvitesReciprocal, duelPairKey, normalizeDuelNickname } from './duel.ts';

describe('duel pairing helpers', () => {
  it('matches reciprocal nicknames case-insensitively after trimming and Unicode normalization', () => {
    expect(
      areDuelInvitesReciprocal(
        { playerId: 'player-a', nickname: 'Jošua', opponentNickname: '  MILOŠ ' },
        { playerId: 'player-b', nickname: 'Miloš', opponentNickname: 'JOŠUA' },
      ),
    ).toBe(true);
  });

  it('does not match one-way invites or a player against themself', () => {
    const first = { playerId: 'player-a', nickname: 'Ada', opponentNickname: 'Linus' };
    expect(areDuelInvitesReciprocal(first, { playerId: 'player-b', nickname: 'Linus', opponentNickname: 'Grace' })).toBe(false);
    expect(areDuelInvitesReciprocal(first, { ...first })).toBe(false);
  });

  it('uses the same room key regardless of nickname order or case', () => {
    expect(duelPairKey('Ada', 'Linus')).toBe(duelPairKey('LINUS', 'ada'));
    expect(normalizeDuelNickname('Jose\u0301')).toBe(normalizeDuelNickname('José'));
  });
});