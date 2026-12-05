// Leaderboard math shared by the mock API and the Supabase Edge Functions, so both behave identically.
// Inputs are leaderboard rows: the BEST valid run per player for the current track_version.

export interface BestRow {
  runId: string;
  playerId: string;
  scoreMs: number;
  createdAt: string; // ISO
}

/** score ASC, then earlier created_at wins. */
export function compareRows(a: Pick<BestRow, 'scoreMs' | 'createdAt'>, b: Pick<BestRow, 'scoreMs' | 'createdAt'>): number {
  return a.scoreMs - b.scoreMs || Date.parse(a.createdAt) - Date.parse(b.createdAt);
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
 * "Better than X% of players" for a run with `scoreMs` by `playerId`.
 * = 100 * (other players whose best is worse) / (number of players - 1). Alone on the board: 100.
 * `board` must already include this player's (possibly new) best.
 */
export function percentileOf(board: BestRow[], playerId: string, scoreMs: number): number {
  const others = board.filter((r) => r.playerId !== playerId);
  if (others.length === 0) return 100;
  const worse = others.filter((r) => r.scoreMs > scoreMs).length;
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
 * - else the weakest run in [best*0.90, best), random among the 3 closest
 * - else the next better run on the board
 * - else (player is #1) the player's own best
 * - empty board: null
 */
export function pickGhostRun<T extends BestRow>(board: T[], playerId: string, rng: () => number = Math.random): T | null {
  if (board.length === 0) return null;
  const mine = board.find((r) => r.playerId === playerId);
  if (!mine) return board[0];
  const best = mine.scoreMs;
  const better = board.filter((r) => r.playerId !== playerId && compareRows(r, mine) < 0);
  const inRange = better.filter((r) => r.scoreMs >= best * 0.9 && r.scoreMs < best);
  if (inRange.length > 0) {
    const closest = [...inRange].sort((a, b) => b.scoreMs - a.scoreMs).slice(0, 3);
    return closest[Math.floor(rng() * closest.length)] ?? closest[0];
  }
  if (better.length > 0) return better[better.length - 1]; // next better = the worst of the better ones
  return mine;
}
