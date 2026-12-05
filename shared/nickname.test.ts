import { describe, expect, it } from 'vitest';
import { checkNickname } from './nickname.ts';

describe('checkNickname', () => {
  it.each(['Yoshitaka', 'Scunthorpe', 'Grape', 'Ignazio', 'Pedersen', 'Dickens', 'Hitchcock', 'Jovana', 'Ada L.'])(
    'accepts real name %s',
    (n) => expect(checkNickname(n).ok).toBe(true),
  );
  it.each(['xXkurac99Xx', 'Big Shit', 'sh1t', 'FUCKER', 'j3bem'])('rejects %s', (n) =>
    expect(checkNickname(n)).toEqual({ ok: false, reason: 'profanity' }),
  );
  it('length limits after trim', () => {
    expect(checkNickname(' a ')).toEqual({ ok: false, reason: 'too_short' });
    expect(checkNickname('a'.repeat(17))).toEqual({ ok: false, reason: 'too_long' });
    expect(checkNickname('  Ana  ')).toEqual({ ok: true, nickname: 'Ana' });
  });
});
