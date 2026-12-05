// Leaderboard math shared by the mock API and the Supabase Edge Functions, so both behave identically.
// Inputs are leaderboard rows: the BEST valid run per player for the current track_version.

export interface BestRow {
  runId: string;
  playerId: string;
  points: number; // v2 score (DEC-011): higher is better
  createdAt: string; // ISO
}

/** points DESC, then earlier created_at wins. */
export function compareRows(a: Pick<BestRow, 'points' | 'createdAt'>, b: Pick<BestRow, 'points' | 'createdAt'>): number {
  return b.points - a.points || Date.parse(a.createdAt) - Date.parse(b.createdAt);
}

/** Reduce any list of valid runs to the best one per player, sorted. */
export function bestPerPlayer<T extends BestRow>(runs: T[]): T[] {
  const best = new Map<string, T>();
  for (const r of runs) {
    const cur = best.get(r.playerId);
    if (!cur || compareRows(r, cur) < 0) best.set(r.playerId, r);
  }
  return [...best.values()].sort(compareRows);
}

/**
 * "Better than X% of players" for a run with `points` by `playerId`.
 * = 100 * (other players whose best is worse) / (number of players - 1). Alone on the board: 100.
 * `board` must already include this player's (possibly new) best.
 */
export function percentileOf(board: BestRow[], playerId: string, points: number): number {
  const others = board.filter((r) => r.playerId !== playerId);
  if (others.length === 0) return 100;
  const worse = others.filter((r) => r.points < points).length;
  return Math.round((100 * worse) / others.length);
}

/** 1-based rank of the player on the board, or null if not on it. */
export function rankOf(board: BestRow[], playerId: string): number | null {
  const i = board.findIndex((r) => r.playerId === playerId);
  return i < 0 ? null : i + 1;
}

/**
 * Ghost selection (PROJECT_CONTEXT.md §5.2). `board` is sorted best-first. Returns the run to race against.
 * - player has no valid run: #1 on the board
 * - else the weakest run in (best, best*1.10] points, random among the 3 closest
 * - else the next better run on the board
 * - else (player is #1) the player's own best
 * - empty board: null
 */
export function pickGhostRun<T extends BestRow>(board: T[], playerId: string, rng: () => number = Math.random): T | null {
  if (board.length === 0) return null;
  const mine = board.find((r) => r.playerId === playerId);
  if (!mine) return board[0];
  const best = mine.points;
  const better = board.filter((r) => r.playerId !== playerId && compareRows(r, mine) < 0);
  const inRange = better.filter((r) => r.points <= best * 1.1 && r.points > best);
  if (inRange.length > 0) {
    const closest = [...inRange].sort((a, b) => a.points - b.points).slice(0, 3);
    return closest[Math.floor(rng() * closest.length)] ?? closest[0];
  }
  if (better.length > 0) return better[better.length - 1]; // next better = the worst of the better ones
  return mine;
}
