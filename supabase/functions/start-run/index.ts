// POST { player_id, agent, theme_id } -> { ticket, track_version, ghost }
// Issues a single-use run ticket and picks the ghost (PROJECT_CONTEXT.md §5.2).
import { DEFAULT_PLANE_BY_AGENT, isPlaneId } from '../_shared/shared/constants.ts';
import { pickGhostRun } from '../_shared/shared/scoring/leaderboard.ts';
import { error, handler, isAgent, isTheme, isUuid, json, serviceClient } from '../_shared/http.ts';
import { loadBoard, syncTrackVersion, TRACK } from '../_shared/board.ts';

Deno.serve(
  handler(async (body) => {
    const { player_id, agent, theme_id } = body;
    if (!isUuid(player_id)) return error('bad_player_id');
    if (!isAgent(agent)) return error('bad_agent');
    if (!isTheme(theme_id)) return error('bad_theme');
    const planeId = body.plane_id === undefined ? DEFAULT_PLANE_BY_AGENT[agent] : body.plane_id;
    if (!isPlaneId(planeId)) return error('bad_plane_id');

    const db = serviceClient();
    await syncTrackVersion(db);
    const { data: player, error: pe } = await db.from('players').select('id, agent').eq('id', player_id).maybeSingle();
    if (pe) throw pe;
    if (!player) return error('unknown_player', 404);
    if (player.agent !== agent) await db.from('players').update({ agent }).eq('id', player_id);

    const [{ data: t, error: te }, board] = await Promise.all([
      db.from('run_tickets').insert({ player_id, agent, plane_id: planeId }).select('ticket').single(),
      loadBoard(db),
    ]);
    if (te) throw te;

    let ghost = null;
    const pick = pickGhostRun(board, player_id);
    if (pick) {
      const { data: g, error: ge } = await db.rpc('get_run_ghost', { p_run_id: pick.runId });
      if (ge) throw ge;
      ghost = (Array.isArray(g) ? g[0] : g) ?? null;
    }
    return json({ ticket: t.ticket, track_version: TRACK.track_version, plane_id: planeId, ghost });
  }),
);
