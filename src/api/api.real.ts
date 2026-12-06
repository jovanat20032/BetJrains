// Real Supabase client. Maps camelCase (shared/types.ts) <-> snake_case wire format (docs/API_CONTRACTS.md).
import {
  createClient,
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
  type RealtimeChannel,
  type SupabaseClient,
} from '@supabase/supabase-js';
import type {
  AgentId,
  Ghost,
  LeaderboardEntry,
  LivePlane,
  PlaneId,
  PlanePosition,
  RunSubmitResult,
} from '../../shared/types.ts';
import { DEFAULT_PLANE_BY_AGENT, isPlaneId } from '../../shared/constants.ts';
import { checkNickname } from '../../shared/nickname.ts';
import { ApiError, type Api, type DuelPeer } from './contract.ts';
import { createLivePlanesTracker, createLiveThrottle, resolvePlayerId, uuidv4 } from './common.ts';
import {
  areDuelInvitesReciprocal,
  duelFinishToWire,
  duelPairKey,
  parseDuelFinish,
  DUEL_START_DELAY_MS,
  normalizeDuelNickname,
  type DuelInvite,
} from './duel.ts';

let client: SupabaseClient | null = null;
function sb(): SupabaseClient {
  if (!client) {
    const url = import.meta.env.VITE_SUPABASE_URL;
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) throw new ApiError('not_configured', 'VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY missing');
    client = createClient(url, key, {
      auth: { persistSession: false },
      realtime: { params: { eventsPerSecond: 20 } },
    });
  }
  return client;
}

// ---------------- wire types ----------------
interface WireGhost {
  run_id: string;
  nickname: string;
  agent: AgentId;
  plane_id?: string | null;
  time_ms: number;
  coins: number;
  score_ms: number;
  points: number;
  crashed: boolean;
  samples: number[];
}
interface WireLeaderboardRow {
  rank: number;
  run_id: string;
  player_id: string;
  nickname: string;
  agent: AgentId;
  time_ms: number;
  coins: number;
  score_ms: number;
  points: number;
  crashed: boolean;
  created_at: string;
}
interface WireSubmitResult {
  run_id: string;
  valid: boolean;
  time_ms: number;
  coins: number;
  score_ms: number;
  points: number;
  crashed: boolean;
  rank: number | null;
  percentile: number;
  is_top_10: boolean;
  is_personal_best: boolean;
}
interface WirePos {
  player_id: string;
  nickname: string;
  agent: AgentId;
  t: number;
  z: number;
  x: number;
  y: number;
  score?: number;
}
interface DuelParticipant extends DuelInvite {
  agent: AgentId;
  planeId: PlaneId;
  sessionId: string;
}

interface WireDuelParticipant {
  player_id: string;
  nickname: string;
  agent: AgentId;
  plane_id: PlaneId;
  opponent_nickname: string;
  session_id: string;
}

const VALID_AGENT_IDS = new Set<AgentId>(['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie']);

function parseDuelParticipant(value: unknown): DuelParticipant | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.player_id !== 'string' ||
    typeof raw.nickname !== 'string' ||
    typeof raw.opponent_nickname !== 'string' ||
    typeof raw.session_id !== 'string' ||
    typeof raw.agent !== 'string' ||
    !VALID_AGENT_IDS.has(raw.agent as AgentId) ||
    !isPlaneId(raw.plane_id)
  ) {
    return null;
  }
  return {
    playerId: raw.player_id,
    nickname: raw.nickname,
    opponentNickname: raw.opponent_nickname,
    sessionId: raw.session_id,
    agent: raw.agent as AgentId,
    planeId: raw.plane_id,
  };
}

function duelParticipantToWire(participant: DuelParticipant): WireDuelParticipant {
  return {
    player_id: participant.playerId,
    nickname: participant.nickname,
    agent: participant.agent,
    plane_id: participant.planeId,
    opponent_nickname: participant.opponentNickname,
    session_id: participant.sessionId,
  };
}

function duelPeerFromParticipant(participant: DuelParticipant): DuelPeer {
  return {
    id: participant.playerId,
    nickname: participant.nickname,
    agent: participant.agent,
    planeId: participant.planeId,
  };
}

function validDuelPosition(value: unknown): PlanePosition | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.t !== 'number' ||
    typeof raw.z !== 'number' ||
    typeof raw.x !== 'number' ||
    typeof raw.y !== 'number' ||
    !Number.isFinite(raw.t) ||
    !Number.isFinite(raw.z) ||
    !Number.isFinite(raw.x) ||
    !Number.isFinite(raw.y) ||
    raw.t < 0 ||
    raw.z < 0
  ) {
    return null;
  }
  return { t: raw.t, z: raw.z, x: raw.x, y: raw.y };
}

const ghostFromWire = (g: WireGhost | null): Ghost | null =>
  g && {
    runId: g.run_id,
    nickname: g.nickname,
    agent: g.agent,
    ...(isPlaneId(g.plane_id) ? { planeId: g.plane_id } : {}),
    timeMs: g.time_ms,
    coins: g.coins,
    scoreMs: g.score_ms,
    points: g.points ?? 0,
    crashed: g.crashed ?? false,
    path: g.samples,
  };

const entryFromWire = (r: WireLeaderboardRow): LeaderboardEntry => ({
  rank: Number(r.rank),
  runId: r.run_id,
  playerId: r.player_id,
  nickname: r.nickname,
  agent: r.agent,
  timeMs: r.time_ms,
  coins: r.coins,
  scoreMs: r.score_ms,
  points: r.points ?? 0,
  crashed: r.crashed ?? false,
  createdAt: r.created_at,
});

const resultFromWire = (r: WireSubmitResult): RunSubmitResult => ({
  runId: r.run_id,
  valid: r.valid,
  timeMs: r.time_ms,
  coins: r.coins,
  scoreMs: r.score_ms,
  points: r.points ?? 0,
  crashed: r.crashed ?? false,
  rank: r.rank,
  percentile: r.percentile,
  isPersonalBest: r.is_personal_best,
  isTop10: r.is_top_10,
});

// ---------------- Edge Function calls ----------------
const isNetworkError = (e: unknown) => e instanceof FunctionsFetchError || e instanceof FunctionsRelayError;

export async function invokeEdgeFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().functions.invoke(name, { body });
  if (!error) return data as T;
  if (error instanceof FunctionsHttpError) {
    let code = `http_${error.context?.status ?? 'error'}`;
    try {
      const j = await error.context.json();
      if (j?.error) code = j.error;
    } catch {
      /* not json */
    }
    throw new ApiError(code);
  }
  throw new ApiError('network', String(error?.message ?? error));
}
const invoke = invokeEdgeFunction;

async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const retryable = (e instanceof ApiError && (e.code === 'network' || e.code.startsWith('http_5'))) || isNetworkError(e);
      if (!retryable || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw last;
}

// ---------------- Realtime ----------------
// supabase-js reuses a channel per topic, so each topic is ONE module-level channel that fans out to
// local listeners. Listeners come and go; the channel itself stays open for the page's lifetime
// (removing it would silently cut off every other subscriber in this tab).
type Listener<T> = (payload: T) => void;

// /screen LISTENS on 'live-race' over a websocket. Phones only SEND, via the REST broadcast endpoint
// (httpSend) without subscribing: a subscribed phone would also receive every other phone's positions
// (N^2 fan-out), which blew through the Realtime message limit in the load test (scripts/load.ts).
let liveChannel: RealtimeChannel | null = null;
const posListeners = new Set<Listener<WirePos>>();
const finishListeners = new Set<Listener<{ player_id: string }>>();
function liveListen(): void {
  if (liveChannel) return;
  liveChannel = sb()
    .channel('live-race', { config: { broadcast: { self: false, ack: false } } })
    .on('broadcast', { event: 'pos' }, ({ payload }) => posListeners.forEach((l) => l(payload as WirePos)))
    .on('broadcast', { event: 'finish' }, ({ payload }) =>
      finishListeners.forEach((l) => l(payload as { player_id: string })),
    );
  liveChannel.subscribe();
}

let liveSender: RealtimeChannel | null = null; // never subscribed: REST only
let liveInFlight = false;
const throttle = createLiveThrottle();
function sendLive(event: 'pos' | 'finish', payload: unknown) {
  liveSender ??= sb().channel('live-race');
  // Positions are disposable: skip a tick rather than queue up behind a slow request on bad venue Wi-Fi.
  if (event === 'pos' && liveInFlight) return;
  if (event === 'pos') liveInFlight = true;
  liveSender
    .httpSend(event, payload, { timeout: 2000 })
    .catch(() => undefined)
    .finally(() => {
      if (event === 'pos') liveInFlight = false;
    });
}

let boardChannel: RealtimeChannel | null = null;
const boardListeners = new Set<() => void>();
function watchBoard(l: () => void): () => void {
  if (!boardChannel) {
    const fire = () => boardListeners.forEach((f) => f());
    // submit-run broadcasts 'changed' on 'leaderboard' after every valid run (works regardless of RLS);
    // Postgres Changes on runs is a secondary trigger where RLS allows it.
    boardChannel = sb()
      .channel('leaderboard')
      .on('broadcast', { event: 'changed' }, fire)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'runs', filter: 'valid=eq.true' }, fire)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'runs' }, fire);
    boardChannel.subscribe();
  }
  boardListeners.add(l);
  return () => boardListeners.delete(l);
}

// ---------------- API ----------------
export const realApi: Api = {
  async registerPlayer(nickname, agent, existingId) {
    const check = checkNickname(nickname);
    if (!check.ok) throw new ApiError(`nickname_${check.reason}`);
    const id = resolvePlayerId(existingId);
    const p = await withRetry(() =>
      invoke<{ id: string; nickname: string; agent: AgentId }>('register-player', { id, nickname: check.nickname, agent }),
    );
    return { id: p.id, nickname: p.nickname, agent: p.agent };
  },

  async startRun(playerId, agent, themeId, planeId = DEFAULT_PLANE_BY_AGENT[agent]) {
    const r = await withRetry(() =>
      invoke<{ ticket: string; track_version: number; plane_id?: string | null; ghost: WireGhost | null }>('start-run', {
        player_id: playerId,
        agent,
        theme_id: themeId,
        plane_id: planeId,
      }),
    );
    return {
      ticket: r.ticket,
      trackVersion: r.track_version,
      planeId: isPlaneId(r.plane_id) ? r.plane_id : planeId,
      ghost: ghostFromWire(r.ghost),
    };
  },

  async submitRun(run) {
    // submit-run is idempotent per ticket: a retry after a lost response returns the stored result.
    const r = await withRetry(() =>
      invoke<WireSubmitResult>('submit-run', {
        ticket: run.ticket,
        player_id: run.playerId,
        agent: run.agent,
        theme_id: run.themeId,
        track_version: run.trackVersion,
        time_ms: Math.round(run.timeMs),
        crashed: run.crashed === true,
        ghost: run.path,
      }),
    );
    return resultFromWire(r);
  },

  async getLeaderboard(limit = 10) {
    const { data, error } = await sb().rpc('get_leaderboard', { p_limit: limit });
    if (error) throw new ApiError('leaderboard_failed', error.message);
    return (data as WireLeaderboardRow[]).map(entryFromWire);
  },

  async getRunGhost(runId) {
    const { data, error } = await sb().rpc('get_run_ghost', { p_run_id: runId });
    if (error) throw new ApiError('ghost_failed', error.message);
    const row = (Array.isArray(data) ? data[0] : data) as WireGhost | undefined;
    return ghostFromWire(row ?? null);
  },

  subscribeLeaderboard(cb) {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) return;
      timer = setTimeout(async () => {
        timer = null;
        try {
          const top = await realApi.getLeaderboard(10);
          if (!stopped) cb(top);
        } catch (e) {
          console.warn('[api] leaderboard refresh failed', e);
        }
      }, 150); // coalesce bursts
    };
    const unwatch = watchBoard(refresh);
    refresh(); // initial snapshot
    // Safety net if realtime drops on venue Wi-Fi.
    const poll = setInterval(refresh, 15_000);
    return () => {
      stopped = true;
      clearInterval(poll);
      if (timer) clearTimeout(timer);
      unwatch();
    };
  },

  sendLivePosition(plane: LivePlane) {
    if (!throttle(plane.playerId)) return;
    const payload: WirePos = {
      player_id: plane.playerId,
      nickname: plane.nickname,
      agent: plane.agent,
      t: Math.round(plane.t),
      z: Math.round(plane.z * 100) / 100,
      x: Math.round(plane.x * 100) / 100,
      y: Math.round(plane.y * 100) / 100,
    };
    if (typeof plane.score === 'number' && Number.isFinite(plane.score)) payload.score = Math.round(plane.score);
    sendLive('pos', payload);
  },

  sendLiveFinish(playerId) {
    sendLive('finish', { player_id: playerId });
  },

  subscribeLivePlanes(cb) {
    const tracker = createLivePlanesTracker(cb);
    const onPos: Listener<WirePos> = (p) =>
      tracker.pos({
        playerId: p.player_id,
        nickname: p.nickname,
        agent: p.agent,
        t: p.t,
        z: p.z,
        x: p.x,
        y: p.y,
        // Display only, sent by other phones: never trusted for anything but the label on /screen.
        score: typeof p.score === 'number' && Number.isFinite(p.score) ? Math.max(0, Math.min(10_000_000, p.score)) : undefined,
      });
    const onFinish: Listener<{ player_id: string }> = (p) => tracker.finish(p.player_id);
    posListeners.add(onPos);
    finishListeners.add(onFinish);
    liveListen();
    return () => {
      tracker.stop();
      posListeners.delete(onPos);
      finishListeners.delete(onFinish);
    };
  },

  joinDuel(player, planeId, opponentNickname, callbacks) {
    const target = normalizeDuelNickname(opponentNickname);
    if (!target || target === normalizeDuelNickname(player.nickname)) {
      queueMicrotask(() => callbacks.onError(target ? 'self_match' : 'invalid_opponent'));
      return { sendPosition() {}, finish() {}, leave() {} };
    }

    const participant: DuelParticipant = {
      playerId: player.id,
      nickname: player.nickname,
      agent: player.agent,
      planeId,
      opponentNickname,
      sessionId: uuidv4(),
    };
    let matched = false;
    let startSent = false;
    let finishSent = false;
    let finishPromise: Promise<void> | null = null;
    let closed = false;
    let peer: DuelPeer | null = null;
    let peerLeftNotified = false;

    const notifyMatch = (candidate: DuelPeer, startAtMs: number): void => {
      if (matched || closed) return;
      peer = candidate;
      matched = true;
      callbacks.onMatch(candidate, startAtMs);
    };

    const channel: RealtimeChannel = sb().channel(`duel:${duelPairKey(player.nickname, opponentNickname)}`, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: player.id },
      },
    });

    const checkPresence = (): void => {
      if (closed) return;
      const current = Object.values(channel.presenceState<WireDuelParticipant>())
        .flat()
        .map(parseDuelParticipant)
        .filter((entry): entry is DuelParticipant => entry !== null);
      const candidate = current
        .filter((other) => areDuelInvitesReciprocal(participant, other))
        .sort((a, b) => a.playerId.localeCompare(b.playerId))[0];

      if (!candidate) {
        if (matched && peer && !peerLeftNotified) {
          peerLeftNotified = true;
          callbacks.onPeerLeft();
        }
        return;
      }

      peerLeftNotified = false;
      peer = duelPeerFromParticipant(candidate);
      if (!matched && !startSent && player.id.localeCompare(candidate.playerId) < 0) {
        startSent = true;
        const startAtMs = Date.now() + DUEL_START_DELAY_MS;
        const participants = [duelParticipantToWire(participant), duelParticipantToWire(candidate)];
        const playerIds = [player.id, candidate.playerId].sort();
        void channel
          .send({
            type: 'broadcast',
            event: 'start',
            payload: { player_ids: playerIds, start_at_ms: startAtMs, players: participants },
          })
          .then((status) => {
            if (status === 'ok') notifyMatch(duelPeerFromParticipant(candidate), startAtMs);
            else {
              startSent = false;
              callbacks.onError('duel_start_failed');
            }
          })
          .catch(() => {
            startSent = false;
            callbacks.onError('duel_start_failed');
          });
      }
    };

    const receiveStart = (payload: unknown): void => {
      if (!payload || typeof payload !== 'object' || closed) return;
      const raw = payload as Record<string, unknown>;
      if (
        !Array.isArray(raw.player_ids) ||
        raw.player_ids.length !== 2 ||
        !raw.player_ids.includes(player.id) ||
        typeof raw.start_at_ms !== 'number' ||
        !Number.isFinite(raw.start_at_ms) ||
        !Array.isArray(raw.players) ||
        raw.players.length !== 2
      ) {
        return;
      }
      const participants = raw.players
        .map(parseDuelParticipant)
        .filter((entry): entry is DuelParticipant => entry !== null);
      if (participants.length !== 2) return;
      const self = participants.find((entry) => entry.playerId === player.id);
      const opponent = participants.find((entry) => entry.playerId !== player.id);
      if (
        !self ||
        !opponent ||
        !raw.player_ids.includes(opponent.playerId) ||
        !areDuelInvitesReciprocal(self, opponent)
      ) {
        return;
      }
      notifyMatch(duelPeerFromParticipant(opponent), raw.start_at_ms);
    };

    channel
      .on('presence', { event: 'sync' }, checkPresence)
      .on('broadcast', { event: 'start' }, ({ payload }) => receiveStart(payload))
      .on('broadcast', { event: 'position' }, ({ payload }) => {
        if (!matched || !peer || !payload || typeof payload !== 'object') return;
        const raw = payload as Record<string, unknown>;
        if (raw.player_id !== peer.id) return;
        const position = validDuelPosition(raw);
        if (position) callbacks.onPosition(position);
      })
      .on('broadcast', { event: 'finish' }, ({ payload }) => {
        if (matched && peer && payload?.player_id === peer.id) callbacks.onPeerFinished(parseDuelFinish(payload));
      });

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        void channel
          // Presence is read back with parseDuelParticipant, which expects the snake_case wire shape.
          .track(duelParticipantToWire(participant))
          .then((result) => {
            if (result === 'ok') checkPresence();
            else if (!closed) callbacks.onError('duel_presence_failed');
          })
          .catch(() => {
            if (!closed) callbacks.onError('duel_presence_failed');
          });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        if (!closed) callbacks.onError('duel_connection_failed');
      }
    });

    return {
      sendPosition(position: PlanePosition) {
        if (!matched || closed || !validDuelPosition(position)) return;
        void channel
          .send({
            type: 'broadcast',
            event: 'position',
            payload: {
              player_id: player.id,
              t: Math.round(position.t),
              z: Math.round(position.z * 100) / 100,
              x: Math.round(position.x * 100) / 100,
              y: Math.round(position.y * 100) / 100,
            },
          })
          .catch(() => undefined);
      },
      finish(result) {
        if (!matched || closed || finishSent) return;
        finishSent = true;
        finishPromise = channel
          .send({
            type: 'broadcast',
            event: 'finish',
            payload: { player_id: player.id, ...duelFinishToWire(result) },
          })
          .then(() => undefined)
          .catch(() => undefined);
      },
      leave() {
        if (closed) return;
        closed = true;
        const removeChannel = (): void => {
          void channel.untrack().catch(() => undefined);
          void sb().removeChannel(channel).catch(() => undefined);
        };
        if (finishPromise) void finishPromise.finally(removeChannel);
        else removeChannel();
      },
    };
  },
};
