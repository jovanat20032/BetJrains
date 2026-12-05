import { describe, expect, it } from 'vitest';
import { duelOutcome } from './duelOutcome.ts';

const fin = (points: number, crashed = false, timeMs = 40_000) => ({ points, crashed, timeMs });

describe('duelOutcome', () => {
  it('crashing while the peer is still flying is an immediate loss', () => {
    expect(duelOutcome({ me: fin(9000, true), peer: null, peerLeft: false })).toBe('lose');
  });
  it('finishing first waits for the peer', () => {
    expect(duelOutcome({ me: fin(27000), peer: null, peerLeft: false })).toBe('waiting');
  });
  it('both finish: more points wins, equal is a draw', () => {
    expect(duelOutcome({ me: fin(27000), peer: fin(26000), peerLeft: false })).toBe('win');
    expect(duelOutcome({ me: fin(25000), peer: fin(26000), peerLeft: false })).toBe('lose');
    expect(duelOutcome({ me: fin(26000), peer: fin(26000), peerLeft: false })).toBe('draw');
  });
  it('a peer crash beats any score of theirs', () => {
    expect(duelOutcome({ me: fin(20000), peer: fin(25000, true), peerLeft: false })).toBe('win');
  });
  it('both crash: whoever crashed first (race time) loses, same moment is a draw', () => {
    expect(duelOutcome({ me: fin(5000, true, 21_000), peer: fin(9000, true, 20_000), peerLeft: false })).toBe('win');
    expect(duelOutcome({ me: fin(9000, true, 20_000), peer: fin(5000, true, 21_000), peerLeft: false })).toBe('lose');
    expect(duelOutcome({ me: fin(4903, true, 20_850), peer: fin(4903, true, 20_850), peerLeft: false })).toBe('draw');
  });
  it('a peer leaving mid-race forfeits, unless I already crashed', () => {
    expect(duelOutcome({ me: fin(27000), peer: null, peerLeft: true })).toBe('win');
    expect(duelOutcome({ me: fin(5000, true), peer: null, peerLeft: true })).toBe('lose');
  });
});
