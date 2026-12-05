// Integration test: two phones pair for a 1v1 duel over the REAL Supabase Realtime (needs .env).
// Uses only Realtime presence/broadcast: nothing is written to the database. Run: npm run test:int
import { afterAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { Player } from '../../shared/types.ts';
import type { Api, DuelPeer } from './contract.ts';

(globalThis as any).WebSocket ??= WebSocket;

// api.real keeps one Supabase client per module instance; load it twice to get two "phones".
async function loadPhone(): Promise<Api> {
  vi.resetModules();
  return (await import('./api.real.ts')).realApi;
}

describe('1v1 duel pairing against Supabase Realtime', () => {
  const cleanups: Array<() => void> = [];
  afterAll(() => cleanups.forEach((c) => c()));

  it('two players who enter each other\'s nickname get matched with the same start time', async () => {
    const [phoneA, phoneB] = [await loadPhone(), await loadPhone()];
    const tag = Math.floor(Math.random() * 1e6);
    const a: Player = { id: crypto.randomUUID(), nickname: `DuelA${tag}`, agent: 'claude-code' };
    const b: Player = { id: crypto.randomUUID(), nickname: `DuelB${tag}`, agent: 'junie' };

    const matchOf = (api: Api, me: Player, other: Player) =>
      new Promise<{ peer: DuelPeer; startAtMs: number }>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${me.nickname}: no match in 15 s`)), 15_000);
        const conn = api.joinDuel(me, me.agent === 'junie' ? 'junie-ufo' : 'claude-plane', other.nickname, {
          onMatch: (peer, startAtMs) => {
            clearTimeout(timer);
            resolve({ peer, startAtMs });
          },
          onPosition: () => {},
          onPeerFinished: () => {},
          onPeerLeft: () => {},
          onError: (code) => {
            clearTimeout(timer);
            reject(new Error(`${me.nickname}: ${code}`));
          },
        });
        cleanups.push(() => conn.leave());
      });

    const [ma, mb] = await Promise.all([matchOf(phoneA, a, b), matchOf(phoneB, b, a)]);
    expect(ma.peer.id).toBe(b.id);
    expect(mb.peer.id).toBe(a.id);
    expect(ma.peer.planeId).toBe('junie-ufo');
    expect(ma.startAtMs).toBe(mb.startAtMs);
  });
});
