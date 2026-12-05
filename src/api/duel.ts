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