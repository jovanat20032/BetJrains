// POST RunSubmit (snake_case) -> RunSubmitResult (snake_case).
// Server-authoritative: validates ticket, wall clock and trajectory, recomputes coins & v2 points (DEC-011).
// A run that ended in a crash (`crashed: true`) is stored with the points earned up to the crash.
// Idempotent per ticket: a client retry after a lost response gets the stored result back.
import { RUN_TICKET_TTL_MS } from '../_shared/shared/constants.ts';
import { scoreMs, scoreRun, validatePath } from '../_shared/shared/scoring/index.ts';
import { bestPerPlayer, percentileOf, rankOf, type BestRow } from '../_shared/shared/scoring/leaderboard.ts';
import { broadcast, error, handler, isAgent, isTheme, isUuid, json, serviceClient } from '../_shared/http.ts';
import { loadBoard, syncTrackVersion, TRACK } from '../_shared/board.ts';

/** Wall clock may lag the reported time by this much (server-side clock only, so small). */
const WALL_CLOCK_TOL_MS = 1000;
/** Hard cap on samples: 10 min at 10 Hz + keyframes. Guards the DB against huge payloads. */
const MAX_PATH_LEN = 4 * 8000;

Deno.serve(
  handler(async (body) => {
    const { ticket, player_id, agent, theme_id, track_version, time_ms, ghost } = body;
    if (body.crashed !== undefined && typeof body.crashed !== 'boolean') return error('bad_crashed');
    const crashed = body.crashed === true;
    if (!isUuid(ticket)) return error('bad_ticket');
    if (!isUuid(player_id)) return error('bad_player_id');
    if (!isAgent(agent)) return error('bad_agent');
    if (!isTheme(theme_id)) return error('bad_theme');
    if (typeof track_version !== 'number') return error('bad_track_version');
    if (typeof time_ms !== 'number' || !Number.isFinite(time_ms) || time_ms <= 0 || time_ms > 600_000) {
      return error('bad_time');
    }
    if (!Array.isArray(ghost) || ghost.length > MAX_PATH_LEN || !ghost.every((v) => Number.isInteger(v))) {
      return error('bad_ghost');
    }
    const path = ghost as number[];
    const timeMs = Math.round(time_ms);
    const db = serviceClient();
    await syncTrackVersion(db);

    // Idempotent retry.
    const { data: existing, error: ee } = await db
      .from('runs')
      .select('id, player_id, valid, time_ms, coins, score_ms, points, crashed, created_at')
      .eq('ticket', ticket)
      .maybeSingle();
    if (ee) throw ee;
    if (existing) {
      if (existing.player_id !== player_id) return error('ticket_wrong_player', 409);
      const board = await loadBoard(db);
      const rank = rankOf(board, player_id);
      return json({
        run_id: existing.id,
        valid: existing.valid,
        time_ms: existing.time_ms,
        coins: existing.coins,
        score_ms: existing.score_ms,
        points: existing.points,
        crashed: existing.crashed,
        rank,
        percentile: existing.valid ? percentileOf(board, player_id, existing.points) : 0,
        is_top_10: existing.valid && rank !== null && rank <= 10,
        is_personal_best: existing.valid && board.find((r) => r.playerId === player_id)?.runId === existing.id,
      });
    }

    // Claim the ticket atomically (exists, belongs to player, unused).
    const { data: claimed, error: ce } = await db.rpc('claim_ticket', { p_ticket: ticket, p_player_id: player_id });
    if (ce) throw ce;
    const claim = Array.isArray(claimed) ? claimed[0] : claimed;
    if (!claim) {
      const { data: t } = await db.from('run_tickets').select('player_id, used').eq('ticket', ticket).maybeSingle();
      if (!t) return error('ticket_not_found', 404);
      if (t.player_id !== player_id) return error('ticket_wrong_player', 409);
      return error('ticket_used', 409);
    }

    // Checks, in order. First failure wins; the run is still stored with valid = false.
    let reason: string | null = null;
    const elapsed = Date.now() - Date.parse(claim.issued_at);
    if (elapsed > RUN_TICKET_TTL_MS) reason = 'ticket_expired';
    else if (claim.agent !== agent) reason = 'agent_mismatch';
    else if (track_version !== TRACK.track_version) reason = 'track_version_mismatch';
    else if (elapsed + WALL_CLOCK_TOL_MS < timeMs) reason = 'faster_than_wall_clock';
    else {
      const v = validatePath(path, TRACK, timeMs, agent, crashed);
      if (!v.ok) reason = v.reason ?? 'invalid_path';
    }

    const scored = reason ? { coins: 0, points: 0 } : scoreRun(path, TRACK, agent, timeMs, crashed);
    const coins = scored.coins;
    const points = scored.points;
    const score = scoreMs(timeMs, coins); // legacy v1 column, kept for reference
    const boardBefore = await loadBoard(db);

    const { data: run, error: ie } = await db
      .from('runs')
      .insert({
        ticket,
        player_id,
        agent,
        plane_id: claim.plane_id,
        theme_id,
        track_version,
        time_ms: timeMs,
        coins,
        score_ms: score,
        points,
        crashed,
        ghost: path,
        valid: !reason,
        invalid_reason: reason,
      })
      .select('id, created_at')
      .single();
    if (ie) throw ie;
    if (reason) console.warn(`run ${run.id} rejected: ${reason}`);

    const prevBest = boardBefore.find((r) => r.playerId === player_id);
    const board = reason
      ? boardBefore
      : bestPerPlayer<BestRow>([...boardBefore, { runId: run.id, playerId: player_id, points, createdAt: run.created_at }]);
    const rank = rankOf(board, player_id);
    const isTop10 = !reason && rank !== null && rank <= 10;
    if (!reason) await broadcast('leaderboard', 'changed', { run_id: run.id, rank, is_top_10: isTop10 });

    return json({
      run_id: run.id,
      valid: !reason,
      time_ms: timeMs,
      coins,
      score_ms: score,
      points,
      crashed,
      rank,
      percentile: reason ? 0 : percentileOf(board, player_id, points),
      is_top_10: isTop10,
      is_personal_best: !reason && (!prevBest || points > prevBest.points),
    });
  }),
);
