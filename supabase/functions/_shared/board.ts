// Leaderboard access for Edge Functions. Uses the same get_leaderboard RPC as the client (no ghost column)
// and the shared JS helpers, so mock and server behave the same.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { TrackData } from './shared/types.ts';
import trackJson from './shared/track.current.json' with { type: 'json' };

export const TRACK = trackJson as TrackData;

export interface BoardRow {
  rank: number;
  runId: string;
  playerId: string;
  nickname: string;
  agent: string;
  timeMs: number;
  coins: number;
  scoreMs: number;
  createdAt: string;
}

export async function loadBoard(db: SupabaseClient): Promise<BoardRow[]> {
  const { data, error } = await db.rpc('get_leaderboard', { p_limit: 1000 });
  if (error) throw error;
  return (data as Array<Record<string, unknown>>).map((r) => ({
    rank: Number(r.rank),
    runId: r.run_id as string,
    playerId: r.player_id as string,
    nickname: r.nickname as string,
    agent: r.agent as string,
    timeMs: r.time_ms as number,
    coins: r.coins as number,
    scoreMs: r.score_ms as number,
    createdAt: r.created_at as string,
  }));
}

/** Guards against a deploy where track.json and app_config.track_version disagree. */
export async function assertTrackVersion(db: SupabaseClient): Promise<void> {
  const { data, error } = await db.from('app_config').select('track_version').eq('id', true).single();
  if (error) throw error;
  if (data.track_version !== TRACK.track_version) {
    throw new Error(`track_version mismatch: db=${data.track_version} track.json=${TRACK.track_version}`);
  }
}
