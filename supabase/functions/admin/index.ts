// Admin Edge Function for /admin dashboard.
// Uses service_role (bypasses deny-all RLS) and stateless HMAC-SHA256 session tokens.
// Required Supabase secret: ADMIN_PASSWORD (optional: ADMIN_USERNAME, defaults to 'admin').
// NEVER selects the runs.ghost JSONB column.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { AGENTS, broadcast, error, handler, isUuid, json, serviceClient } from '../_shared/http.ts';
import { loadBoard, syncTrackVersion, TRACK } from '../_shared/board.ts';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const ZERO_UUID = '00000000-0000-0000-0000-000000000000';
const TEST_PLAYER_RE = /^(Sim|Load|Int)[0-9]+$/;

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

function timingSafeStringEqual(a: string, b: string): boolean {
  return timingSafeEqual(enc.encode(a), enc.encode(b));
}

function getAdminConfig(): { username: string; password: string; signingSecret: string } | null {
  const password = Deno.env.get('ADMIN_PASSWORD')?.trim();
  if (!password) return null;
  const username = Deno.env.get('ADMIN_USERNAME')?.trim() || 'admin';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  return { username, password, signingSecret: `${password}:${serviceKey}:betjrains-admin-v1` };
}

async function hmacSign(message: string, secret: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return new Uint8Array(sig);
}

async function issueToken(username: string, signingSecret: string): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const payload = toBase64Url(enc.encode(JSON.stringify({ sub: username, exp: expiresAt })));
  const sig = toBase64Url(await hmacSign(payload, signingSecret));
  return { token: `${payload}.${sig}`, expiresAt };
}

async function verifyToken(token: unknown, signingSecret: string): Promise<{ sub: string; exp: number } | null> {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const providedSig = fromBase64Url(sigB64);
  if (!providedSig) return null;
  const expectedSig = await hmacSign(payloadB64, signingSecret);
  if (!timingSafeEqual(providedSig, expectedSig)) return null;
  const payloadBytes = fromBase64Url(payloadB64);
  if (!payloadBytes) return null;
  try {
    const parsed = JSON.parse(dec.decode(payloadBytes)) as { sub?: unknown; exp?: unknown };
    if (typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return { sub: parsed.sub, exp: parsed.exp };
  } catch {
    return null;
  }
}

interface PlayerRow {
  id: string;
  nickname: string;
  agent: string;
  hidden: boolean;
  created_at: string;
}

interface RunRow {
  id: string;
  player_id: string;
  agent: string;
  theme_id: string;
  track_version: number;
  time_ms: number;
  coins: number;
  score_ms: number;
  points: number;
  crashed: boolean;
  valid: boolean;
  invalid_reason: string | null;
  created_at: string;
}

async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => Promise<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const pageSize = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error: err } = await fetchPage(from, from + pageSize - 1);
    if (err) throw err;
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return rows;
}

async function computeStats(db: SupabaseClient) {
  await syncTrackVersion(db);

  const [players, runs, ticketsRes, board] = await Promise.all([
    fetchAllRows<PlayerRow>((from, to) =>
      db
        .from('players')
        .select('id, nickname, agent, hidden, created_at')
        .order('created_at', { ascending: false })
        .range(from, to),
    ),
    fetchAllRows<RunRow>((from, to) =>
      db
        .from('runs')
        .select('id, player_id, agent, theme_id, track_version, time_ms, coins, score_ms, points, crashed, valid, invalid_reason, created_at')
        .order('created_at', { ascending: false })
        .range(from, to),
    ),
    db.from('run_tickets').select('ticket', { count: 'exact', head: true }),
    loadBoard(db),
  ]);

  if (ticketsRes.error) throw ticketsRes.error;

  const playerMap = new Map<string, PlayerRow>();
  let hiddenPlayers = 0;
  const agentPlayerCounts = new Map<string, number>();
  for (const a of AGENTS) agentPlayerCounts.set(a, 0);

  for (const p of players) {
    playerMap.set(p.id, p);
    if (p.hidden) hiddenPlayers++;
    agentPlayerCounts.set(p.agent, (agentPlayerCounts.get(p.agent) ?? 0) + 1);
  }

  let validRuns = 0;
  let invalidRuns = 0;
  let crashedRuns = 0;
  let finishedRuns = 0;
  let bestPoints = 0;
  let pointsSum = 0;
  let finishTimeSum = 0;
  let totalCoins = 0;

  const invalidReasonCounts = new Map<string, number>();
  const themeCounts = new Map<string, number>();
  const playerRunStats = new Map<string, { runs: number; bestPoints: number }>();
  const agentStats = new Map<string, { runs: number; validRuns: number; bestPoints: number; pointsSum: number }>();
  for (const a of AGENTS) {
    agentStats.set(a, { runs: 0, validRuns: 0, bestPoints: 0, pointsSum: 0 });
  }

  for (const r of runs) {
    const ps = playerRunStats.get(r.player_id) ?? { runs: 0, bestPoints: 0 };
    ps.runs++;
    if (r.valid && r.points > ps.bestPoints) ps.bestPoints = r.points;
    playerRunStats.set(r.player_id, ps);

    themeCounts.set(r.theme_id, (themeCounts.get(r.theme_id) ?? 0) + 1);

    const ag = agentStats.get(r.agent) ?? { runs: 0, validRuns: 0, bestPoints: 0, pointsSum: 0 };
    ag.runs++;

    if (r.valid) {
      validRuns++;
      pointsSum += r.points;
      totalCoins += r.coins;
      if (r.points > bestPoints) bestPoints = r.points;
      if (r.crashed) {
        crashedRuns++;
      } else {
        finishedRuns++;
        finishTimeSum += r.time_ms;
      }
      ag.validRuns++;
      ag.pointsSum += r.points;
      if (r.points > ag.bestPoints) ag.bestPoints = r.points;
    } else {
      invalidRuns++;
      const reason = r.invalid_reason || 'unknown';
      invalidReasonCounts.set(reason, (invalidReasonCounts.get(reason) ?? 0) + 1);
    }
    agentStats.set(r.agent, ag);
  }

  const byAgent = AGENTS.map((agent) => {
    const s = agentStats.get(agent) ?? { runs: 0, validRuns: 0, bestPoints: 0, pointsSum: 0 };
    return {
      agent,
      players: agentPlayerCounts.get(agent) ?? 0,
      runs: s.runs,
      validRuns: s.validRuns,
      bestPoints: s.bestPoints,
      avgPoints: s.validRuns > 0 ? Math.round(s.pointsSum / s.validRuns) : 0,
    };
  });

  const byTheme = [...themeCounts.entries()]
    .map(([themeId, count]) => ({ themeId, runs: count }))
    .sort((a, b) => b.runs - a.runs);

  const invalidReasons = [...invalidReasonCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);

  const recentRuns = runs.slice(0, 30).map((r) => ({
    runId: r.id,
    playerId: r.player_id,
    nickname: playerMap.get(r.player_id)?.nickname ?? 'Unknown',
    agent: r.agent,
    themeId: r.theme_id,
    trackVersion: r.track_version,
    timeMs: r.time_ms,
    coins: r.coins,
    points: r.points,
    crashed: r.crashed,
    valid: r.valid,
    invalidReason: r.invalid_reason,
    createdAt: r.created_at,
  }));

  const playerList = players.slice(0, 150).map((p) => {
    const ps = playerRunStats.get(p.id) ?? { runs: 0, bestPoints: 0 };
    return {
      id: p.id,
      nickname: p.nickname,
      agent: p.agent,
      hidden: p.hidden,
      createdAt: p.created_at,
      runCount: ps.runs,
      bestPoints: ps.bestPoints,
    };
  });

  const testPlayerCount = players.filter((p) => TEST_PLAYER_RE.test(p.nickname)).length;

  return {
    trackVersion: TRACK.track_version,
    totalPlayers: players.length,
    visiblePlayers: players.length - hiddenPlayers,
    hiddenPlayers,
    testPlayerCount,
    totalTickets: ticketsRes.count ?? 0,
    totalRuns: runs.length,
    validRuns,
    invalidRuns,
    finishedRuns,
    crashedRuns,
    crashRatePct: validRuns > 0 ? Math.round((crashedRuns / validRuns) * 1000) / 10 : 0,
    bestPoints,
    avgPoints: validRuns > 0 ? Math.round(pointsSum / validRuns) : 0,
    avgFinishTimeMs: finishedRuns > 0 ? Math.round(finishTimeSum / finishedRuns) : 0,
    totalCoins,
    byAgent,
    byTheme,
    invalidReasons,
    leaderboard: board.slice(0, 50),
    recentRuns,
    players: playerList,
    generatedAt: new Date().toISOString(),
  };
}

Deno.serve(
  handler(async (body) => {
    const cfg = getAdminConfig();
    if (!cfg) return error('admin_not_configured', 503);

    const action = body.action;
    if (typeof action !== 'string') return error('bad_action');

    if (action === 'login') {
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const userOk = timingSafeStringEqual(username, cfg.username);
      const passOk = timingSafeStringEqual(password, cfg.password);
      if (!userOk || !passOk) return error('invalid_credentials', 401);
      const { token, expiresAt } = await issueToken(cfg.username, cfg.signingSecret);
      return json({ token, expires_at: expiresAt, username: cfg.username });
    }

    const session = await verifyToken(body.token, cfg.signingSecret);
    if (!session) return error('unauthorized', 401);

    const db = serviceClient();

    if (action === 'stats') {
      const stats = await computeStats(db);
      return json({ stats });
    }

    if (action === 'reset_db') {
      const scope = body.scope;
      if (scope !== 'test_players' && scope !== 'runs_only' && scope !== 'all') {
        return error('bad_scope');
      }
      if (body.confirm !== 'RESET') return error('confirm_required');

      let deletedPlayers = 0;

      if (scope === 'test_players') {
        const players = await fetchAllRows<{ id: string; nickname: string }>((from, to) =>
          db.from('players').select('id, nickname').range(from, to),
        );
        const testIds = players.filter((p) => TEST_PLAYER_RE.test(p.nickname)).map((p) => p.id);
        deletedPlayers = testIds.length;
        for (let i = 0; i < testIds.length; i += 100) {
          const batch = testIds.slice(i, i + 100);
          const { error: de } = await db.from('players').delete().in('id', batch);
          if (de) throw de;
        }
      } else if (scope === 'runs_only') {
        const { error: rErr } = await db.from('runs').delete().neq('id', ZERO_UUID);
        if (rErr) throw rErr;
        const { error: tErr } = await db.from('run_tickets').delete().neq('ticket', ZERO_UUID);
        if (tErr) throw tErr;
      } else {
        const { error: rErr } = await db.from('runs').delete().neq('id', ZERO_UUID);
        if (rErr) throw rErr;
        const { error: tErr } = await db.from('run_tickets').delete().neq('ticket', ZERO_UUID);
        if (tErr) throw tErr;
        const { error: pErr } = await db.from('players').delete().neq('id', ZERO_UUID);
        if (pErr) throw pErr;
      }

      await broadcast('leaderboard', 'changed', { reason: 'admin_reset', scope });
      const stats = await computeStats(db);
      return json({ ok: true, scope, deleted_players: deletedPlayers, stats });
    }

    if (action === 'set_player_hidden') {
      const playerId = body.player_id;
      const hidden = body.hidden;
      if (!isUuid(playerId) || typeof hidden !== 'boolean') return error('bad_params');
      const { error: ue } = await db
        .from('players')
        .update({ hidden, updated_at: new Date().toISOString() })
        .eq('id', playerId);
      if (ue) throw ue;
      await broadcast('leaderboard', 'changed', { reason: 'admin_player_hidden', player_id: playerId });
      const stats = await computeStats(db);
      return json({ ok: true, stats });
    }

    if (action === 'set_run_valid') {
      const runId = body.run_id;
      const valid = body.valid;
      const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 64) : 'admin_rejected';
      if (!isUuid(runId) || typeof valid !== 'boolean') return error('bad_params');
      const { error: ue } = await db
        .from('runs')
        .update({ valid, invalid_reason: valid ? null : reason })
        .eq('id', runId);
      if (ue) throw ue;
      await broadcast('leaderboard', 'changed', { reason: 'admin_run_valid', run_id: runId });
      const stats = await computeStats(db);
      return json({ ok: true, stats });
    }

    return error('bad_action');
  }),
);
