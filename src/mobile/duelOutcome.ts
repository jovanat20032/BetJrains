import type { DuelFinish } from '../api/contract.ts';

export type DuelOutcome = 'win' | 'lose' | 'draw' | 'waiting';

export interface DuelOutcomeInput {
  me: DuelFinish;
  /** The peer's result, if it arrived (absent while the peer is still flying). */
  peer: DuelFinish | null;
  /** The peer disconnected without sending a result. */
  peerLeft: boolean;
}

/**
 * Who won a 1v1 duel (DEC-012). The first plane to crash (by race time) loses, so a crash while the other
 * plane is still flying is a loss. If both reach the finish, more points win (equal points: draw).
 * A peer that leaves before finishing forfeits, unless I had already lost by crashing first.
 */
export function duelOutcome({ me, peer, peerLeft }: DuelOutcomeInput): DuelOutcome {
  if (!peer) {
    if (me.crashed) return 'lose';
    return peerLeft ? 'win' : 'waiting';
  }
  // Both crashed: race time (same clock on both phones, not network arrival order) decides.
  if (me.crashed && peer.crashed) {
    if (me.timeMs === peer.timeMs) return 'draw';
    return me.timeMs > peer.timeMs ? 'win' : 'lose';
  }
  if (me.crashed) return 'lose';
  if (peer.crashed) return 'win';
  if (me.points === peer.points) return 'draw';
  return me.points > peer.points ? 'win' : 'lose';
}
