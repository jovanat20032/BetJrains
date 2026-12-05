import type { DuelFinish } from './contract.ts';

export interface DuelInvite {
  playerId: string;
  nickname: string;
  opponentNickname: string;
}

export const DUEL_START_DELAY_MS = 9_000;
export const DUEL_COUNTDOWN_MS = 3_000;

export function normalizeDuelNickname(nickname: string): string {
  return nickname.trim().normalize('NFC').toLowerCase();
}

export function duelPairKey(firstNickname: string, secondNickname: string): string {
  return [normalizeDuelNickname(firstNickname), normalizeDuelNickname(secondNickname)]
    .sort()
    .map(encodeURIComponent)
    .join(':');
}

export function areDuelInvitesReciprocal(first: DuelInvite, second: DuelInvite): boolean {
  return (
    first.playerId !== second.playerId &&
    normalizeDuelNickname(first.nickname).length > 0 &&
    normalizeDuelNickname(second.nickname).length > 0 &&
    normalizeDuelNickname(first.opponentNickname) === normalizeDuelNickname(second.nickname) &&
    normalizeDuelNickname(second.opponentNickname) === normalizeDuelNickname(first.nickname)
  );
}
/** Reads a peer's finish payload (`points`, `crashed`, `time_ms`); undefined if absent or malformed. */
export function parseDuelFinish(payload: unknown): DuelFinish | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const raw = payload as Record<string, unknown>;
  if (
    typeof raw.points !== 'number' ||
    !Number.isFinite(raw.points) ||
    typeof raw.crashed !== 'boolean' ||
    typeof raw.time_ms !== 'number' ||
    !Number.isFinite(raw.time_ms)
  ) {
    return undefined;
  }
  return { points: raw.points, crashed: raw.crashed, timeMs: raw.time_ms };
}

export function duelFinishToWire(result: DuelFinish | undefined): Record<string, unknown> {
  return result
    ? { points: Math.round(result.points), crashed: result.crashed, time_ms: Math.round(result.timeMs) }
    : {};
}
