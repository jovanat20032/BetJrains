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
  points: number;
  crashed: boolean;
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
    points: r.points as number,
    crashed: r.crashed as boolean,
    createdAt: r.created_at as string,
  }));
}

/**
 * The deployed track.json is the source of truth: make app_config.track_version (used by get_leaderboard /
 * get_run_ghost) match it. Checked once per function instance, so a new track_version needs only a
 * functions deploy, no manual SQL.
 */
let trackSynced = false;
export async function syncTrackVersion(db: SupabaseClient): Promise<void> {
  if (trackSynced) return;
  const { data, error } = await db.from('app_config').select('track_version').eq('id', true).single();
  if (error) throw error;
  if (data.track_version !== TRACK.track_version) {
    const { error: ue } = await db.from('app_config').update({ track_version: TRACK.track_version }).eq('id', true);
    if (ue) throw ue;
    console.log(`app_config.track_version ${data.track_version} -> ${TRACK.track_version}`);
  }
  trackSynced = true;
}
