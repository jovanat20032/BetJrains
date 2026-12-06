// In-browser fake backend (VITE_USE_MOCK_API=true). Same shapes as api.real.ts, 200–500 ms latency.
// It really scores runs with shared/scoring (validatePath + countCoins), keeps an in-memory
// leaderboard seeded from shared/mocks/, and relays live planes between tabs via BroadcastChannel
// (open / and /screen in two tabs). /screen also gets a few bot planes replaying the mock ghost.
import type {
  AgentId,
  Ghost,
  GhostPath,
  LeaderboardEntry,
  LivePlane,
  PlaneId,
  PlanePosition,
  Player,
  RunStart,
  RunSubmit,
  RunSubmitResult,
  ThemeId,
  TrackData,
} from '../../shared/types.ts';
import { DEFAULT_PLANE_BY_AGENT, RUN_TICKET_TTL_MS } from '../../shared/constants.ts';
import { checkNickname } from '../../shared/nickname.ts';
import {
  bestPerPlayer,
  countCoins,
  percentileOf,
  pickGhostRun,
  positionAt,
  rankOf,
  scoreMs,
  scoreRun,
  validatePath,
} from '../../shared/scoring/index.ts';
import ghostFixture from '../../shared/mocks/ghost.json';
import leaderboardFixture from '../../shared/mocks/leaderboard.json';
import { ApiError, type Api, type DuelCallbacks, type DuelFinish, type DuelPeer } from './contract.ts';
import { createLivePlanesTracker, createLiveThrottle, resolvePlayerId, uuidv4 } from './common.ts';
import { currentTrack, trackByVersion } from './tracks.ts';
import {
  areDuelInvitesReciprocal,
  duelPairKey,
  DUEL_START_DELAY_MS,
  normalizeDuelNickname,
  type DuelInvite,
} from './duel.ts';

const delay = <T>(value: T): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(value), 200 + Math.random() * 300));
const fail = (code: string, message?: string): Promise<never> =>
  new Promise((_, reject) => setTimeout(() => reject(new ApiError(code, message)), 200 + Math.random() * 300));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

// ---------------- in-memory "database" ----------------
interface MockPlayer extends Player {
  hidden: boolean;
  createdAt: string;
}

interface MockRun {
  runId: string;
  playerId: string;
  agent: AgentId;
  planeId: PlaneId;
  themeId: ThemeId;
  trackVersion: number;
  timeMs: number;
  coins: number;
  scoreMs: number;
  points: number;
  crashed: boolean;
  path: GhostPath;
  valid: boolean;
  invalidReason: string | null;
  createdAt: string;
}

const players = new Map<string, MockPlayer>();
const tickets = new Map<string, { playerId: string; agent: AgentId; planeId: PlaneId; issuedAt: number; used: boolean }>();
const runs: MockRun[] = [];

const fixtureGhost = ghostFixture as Ghost;
// Seed: every fixture entry gets its own ghost = the fixture path slowed down to that entry's time,
// with coins/score recomputed from it, so ghost and leaderboard numbers always agree.
function seedMockDb(): void {
  players.clear();
  tickets.clear();
  runs.length = 0;
  for (const e of leaderboardFixture as LeaderboardEntry[]) {
    const k = e.timeMs / fixtureGhost.timeMs;
    const path = fixtureGhost.path.map((v, i) => (i % 4 === 0 ? Math.round(v * k) : v));
    const timeMs = path[path.length - 4];
    const coins = countCoins(path, currentTrack(), e.agent);
    players.set(e.playerId, {
      id: e.playerId,
      nickname: e.nickname,
      agent: e.agent,
      hidden: false,
      createdAt: e.createdAt,
    });
    runs.push({
      runId: e.runId,
      playerId: e.playerId,
      agent: e.agent,
      planeId: DEFAULT_PLANE_BY_AGENT[e.agent],
      themeId: 'pycharm',
      trackVersion: currentTrack().track_version,
      timeMs,
      coins,
      scoreMs: scoreMs(timeMs, coins),
      points: scoreRun(path, currentTrack(), e.agent, timeMs, false).points,
      crashed: false,
      path,
      valid: true,
      invalidReason: null,
      createdAt: e.createdAt,
    });
  }
}
seedMockDb();

function board(): MockRun[] {
  const v = currentTrack().track_version;
  return bestPerPlayer(runs.filter((r) => r.valid && r.trackVersion === v && !players.get(r.playerId)?.hidden));
}

function toEntry(r: MockRun, i: number): LeaderboardEntry {
  const p = players.get(r.playerId)!;
  return {
    rank: i + 1,
    runId: r.runId,
    playerId: r.playerId,
    nickname: p.nickname,
    agent: r.agent, // agent the run was flown with, not the player's current pick
    timeMs: r.timeMs,
    coins: r.coins,
    scoreMs: r.scoreMs,
    points: r.points,
    crashed: r.crashed,
    createdAt: r.createdAt,
  };
}

function toGhost(r: MockRun): Ghost {
  const p = players.get(r.playerId)!;
  return {
    runId: r.runId,
    nickname: p.nickname,
    agent: r.agent,
    planeId: r.planeId,
    timeMs: r.timeMs,
    coins: r.coins,
    scoreMs: r.scoreMs,
    points: r.points,
    crashed: r.crashed,
    path: r.path.slice(),
  };
}

const leaderboardSubs = new Set<(top: LeaderboardEntry[]) => void>();
function notifyLeaderboard() {
  const top = board().slice(0, 10).map(toEntry);
  for (const cb of leaderboardSubs) cb(clone(top));
}

// ---------------- live planes (cross-tab) ----------------
type LiveMsg = { type: 'pos'; plane: LivePlane } | { type: 'finish'; playerId: string };
const liveChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('betjrains-live') : null;
const localLiveSubs = new Set<(m: LiveMsg) => void>();
const throttle = createLiveThrottle();

function publishLive(m: LiveMsg) {
  liveChannel?.postMessage(m);
  for (const s of localLiveSubs) s(m); // same tab
}

// ---------------- 1v1 duels ----------------
interface MockDuelParticipant extends DuelInvite {
  agent: AgentId;
  planeId: PlaneId;
  sessionId: string;
}

type MockDuelMessage =
  | { type: 'join'; room: string; participant: MockDuelParticipant }
  | {
      type: 'start';
      room: string;
      playerIds: [string, string];
      startAtMs: number;
      participants: [MockDuelParticipant, MockDuelParticipant];
    }
  | { type: 'position'; room: string; playerId: string; position: PlanePosition }
  | { type: 'finish'; room: string; playerId: string; result?: DuelFinish }
  | { type: 'leave'; room: string; playerId: string };

interface MockDuelSession {
  room: string;
  participant: MockDuelParticipant;
  callbacks: DuelCallbacks;
  peer: DuelPeer | null;
  matched: boolean;
  startSent: boolean;
  finishSent: boolean;
  closed: boolean;
}

const duelChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('betjrains-duel') : null;
const localDuelSessions = new Set<MockDuelSession>();

function duelPeerFromParticipant(participant: MockDuelParticipant): DuelPeer {
  return {
    id: participant.playerId,
    nickname: participant.nickname,
    agent: participant.agent,
    planeId: participant.planeId,
  };
}

function validDuelPosition(position: PlanePosition): boolean {
  return (
    Number.isFinite(position.t) &&
    Number.isFinite(position.z) &&
    Number.isFinite(position.x) &&
    Number.isFinite(position.y) &&
    position.t >= 0 &&
    position.z >= 0
  );
}

function receiveDuelMessage(session: MockDuelSession, message: MockDuelMessage): void {
  if (session.closed || session.room !== message.room) return;

  if (message.type === 'join') {
    if (!areDuelInvitesReciprocal(session.participant, message.participant)) return;
    session.peer = duelPeerFromParticipant(message.participant);
    if (!session.startSent && session.participant.playerId.localeCompare(message.participant.playerId) < 0) {
      session.startSent = true;
      const participants: [MockDuelParticipant, MockDuelParticipant] = [session.participant, message.participant];
      const playerIds = participants.map((participant) => participant.playerId).sort() as [string, string];
      publishDuelMessage({
        type: 'start',
        room: session.room,
        playerIds,
        startAtMs: Date.now() + DUEL_START_DELAY_MS,
        participants,
      });
    }
    return;
  }

  if (message.type === 'start') {
    if (session.matched || !message.playerIds.includes(session.participant.playerId)) return;
    const self = message.participants.find((participant) => participant.playerId === session.participant.playerId);
    const peer = message.participants.find((participant) => participant.playerId !== session.participant.playerId);
    if (
      !self ||
      !peer ||
      !message.playerIds.includes(peer.playerId) ||
      !areDuelInvitesReciprocal(self, peer) ||
      !Number.isFinite(message.startAtMs)
    ) {
      return;
    }
    session.peer = duelPeerFromParticipant(peer);
    session.matched = true;
    session.callbacks.onMatch(session.peer, message.startAtMs);
    return;
  }

  if (message.playerId === session.participant.playerId || message.playerId !== session.peer?.id) return;
  if (message.type === 'position') {
    if (session.matched && validDuelPosition(message.position)) {
      session.callbacks.onPosition({ ...message.position });
    }
  } else if (message.type === 'finish') {
    if (session.matched) session.callbacks.onPeerFinished(message.result);
  } else if (session.matched) {
    session.callbacks.onPeerLeft();
  }
}

function publishDuelMessage(message: MockDuelMessage): void {
  duelChannel?.postMessage(message);
  for (const session of localDuelSessions) receiveDuelMessage(session, message);
}

duelChannel?.addEventListener('message', (event: MessageEvent<MockDuelMessage>) => {
  for (const session of localDuelSessions) receiveDuelMessage(session, event.data);
});

// ---------------- API ----------------
export const mockApi: Api = {
  registerPlayer(nickname, agent, existingId) {
    const check = checkNickname(nickname);
    if (!check.ok) return fail(`nickname_${check.reason}`);
    const id = resolvePlayerId(existingId);
    const prev = players.get(id);
    const player: Player = { id, nickname: check.nickname, agent };
    players.set(id, {
      ...player,
      hidden: prev?.hidden ?? false,
      createdAt: prev?.createdAt ?? new Date().toISOString(),
    });
    notifyLeaderboard(); // nickname change shows everywhere
    return delay(clone(player));
  },

  startRun(playerId, agent, _themeId, planeId = DEFAULT_PLANE_BY_AGENT[agent]): Promise<RunStart> {
    if (!players.has(playerId)) return fail('unknown_player');
    const p = players.get(playerId)!;
    players.set(playerId, { ...p, agent });
    const ticket = uuidv4();
    tickets.set(ticket, { playerId, agent, planeId, issuedAt: Date.now(), used: false });
    const pick = pickGhostRun(board(), playerId);
    return delay({
      ticket,
      trackVersion: currentTrack().track_version,
      planeId,
      ghost: pick ? toGhost(pick) : null,
    });
  },

  submitRun(run: RunSubmit): Promise<RunSubmitResult> {
    const t = tickets.get(run.ticket);
    let reason: string | null = null;
    if (!t) return fail('ticket_not_found');
    if (t.playerId !== run.playerId) return fail('ticket_wrong_player');
    if (t.used) return fail('ticket_used');
    t.used = true;
    const elapsed = Date.now() - t.issuedAt;
    if (elapsed > RUN_TICKET_TTL_MS) reason = 'ticket_expired';
    else if (t.agent !== run.agent) reason = 'agent_mismatch';

    const track: TrackData | undefined = trackByVersion(run.trackVersion);
    if (!reason && (!track || run.trackVersion !== currentTrack().track_version)) reason = 'track_version_mismatch';
    // Mock is lenient on wall clock (dev pages may submit instantly); the real server is not.
    if (!reason) {
      const v = validatePath(run.path, track!, run.timeMs, run.agent, run.crashed === true);
      if (!v.ok) reason = v.reason ?? 'invalid_path';
    }
    const crashed = run.crashed === true;
    const scored = !reason ? scoreRun(run.path, track!, run.agent, Math.round(run.timeMs), crashed) : null;
    const coins = scored?.coins ?? 0;
    const before = board().find((r) => r.playerId === run.playerId);
    const stored: MockRun = {
      runId: uuidv4(),
      playerId: run.playerId,
      agent: run.agent,
      planeId: t.planeId,
      themeId: run.themeId,
      trackVersion: run.trackVersion,
      timeMs: Math.round(run.timeMs),
      coins,
      scoreMs: scoreMs(Math.round(run.timeMs), coins),
      points: scored?.points ?? 0,
      crashed,
      path: run.path,
      valid: !reason,
      invalidReason: reason,
      createdAt: new Date().toISOString(),
    };
    runs.push(stored);
    if (reason) console.warn('[api.mock] run rejected:', reason);

    const b = board();
    const rank = rankOf(b, run.playerId);
    const result: RunSubmitResult = {
      runId: stored.runId,
      valid: stored.valid,
      timeMs: stored.timeMs,
      coins: stored.coins,
      scoreMs: stored.scoreMs,
      points: stored.points,
      crashed: stored.crashed,
      rank,
      percentile: stored.valid ? percentileOf(b, run.playerId, stored.points) : 0,
      isPersonalBest: stored.valid && (!before || stored.points > before.points),
      isTop10: stored.valid && rank !== null && rank <= 10,
    };
    if (stored.valid) notifyLeaderboard();
    return delay(result);
  },

  getLeaderboard(limit = 10) {
    return delay(board().slice(0, limit).map(toEntry));
  },

  getRunGhost(runId) {
    const r = runs.find((x) => x.runId === runId);
    return delay(r ? toGhost(r) : null);
  },

  subscribeLeaderboard(cb) {
    leaderboardSubs.add(cb);
    // Initial snapshot so the screen has data without a separate call.
    setTimeout(() => leaderboardSubs.has(cb) && cb(board().slice(0, 10).map(toEntry)), 250);
    return () => leaderboardSubs.delete(cb);
  },

  sendLivePosition(plane) {
    if (!throttle(plane.playerId)) return;
    publishLive({ type: 'pos', plane: { ...plane } });
  },

  sendLiveFinish(playerId) {
    publishLive({ type: 'finish', playerId });
  },

  subscribeLivePlanes(cb) {
    const tracker = createLivePlanesTracker(cb);
    const onMsg = (m: LiveMsg) => (m.type === 'pos' ? tracker.pos(m.plane) : tracker.finish(m.playerId));
    const onChannel = (e: MessageEvent<LiveMsg>) => onMsg(e.data);
    liveChannel?.addEventListener('message', onChannel);
    localLiveSubs.add(onMsg);
    const stopBots = startBots(onMsg);
    return () => {
      stopBots();
      tracker.stop();
      localLiveSubs.delete(onMsg);
      liveChannel?.removeEventListener('message', onChannel);
    };
  },

  joinDuel(player, planeId, opponentNickname, callbacks) {
    const target = normalizeDuelNickname(opponentNickname);
    if (!target || target === normalizeDuelNickname(player.nickname)) {
      queueMicrotask(() => callbacks.onError(target ? 'self_match' : 'invalid_opponent'));
      return { sendPosition() {}, finish() {}, leave() {} };
    }

    const participant: MockDuelParticipant = {
      playerId: player.id,
      nickname: player.nickname,
      agent: player.agent,
      planeId,
      opponentNickname,
      sessionId: uuidv4(),
    };
    const session: MockDuelSession = {
      room: duelPairKey(player.nickname, opponentNickname),
      participant,
      callbacks,
      peer: null,
      matched: false,
      startSent: false,
      finishSent: false,
      closed: false,
    };
    localDuelSessions.add(session);
    publishDuelMessage({ type: 'join', room: session.room, participant });

    return {
      sendPosition(position) {
        if (session.matched && !session.closed && validDuelPosition(position)) {
          publishDuelMessage({ type: 'position', room: session.room, playerId: player.id, position: { ...position } });
        }
      },
      finish(result) {
        if (!session.matched || session.closed || session.finishSent) return;
        session.finishSent = true;
        publishDuelMessage({ type: 'finish', room: session.room, playerId: player.id, result });
      },
      leave() {
        if (session.closed) return;
        if (session.matched) publishDuelMessage({ type: 'leave', room: session.room, playerId: player.id });
        session.closed = true;
        localDuelSessions.delete(session);
      },
    };
  },
};

// A few fake players replaying the fixture ghost at staggered offsets, at LIVE_POSITION_HZ.
function startBots(onMsg: (m: LiveMsg) => void): () => void {
  const bots = [
    { playerId: 'bot-1', nickname: 'Bot Ada', agent: 'gemini' as AgentId, offset: 0, speed: 1 },
    { playerId: 'bot-2', nickname: 'Bot Linus', agent: 'claude-code' as AgentId, offset: 9000, speed: 0.93 },
    { playerId: 'bot-3', nickname: 'Bot Grace', agent: 'copilot' as AgentId, offset: 19000, speed: 0.87 },
  ];
  const t0 = performance.now();
  const dur = fixtureGhost.timeMs;
  const pause = 4000; // between laps, so finish/cleanup is visible
  const timer = setInterval(() => {
    const now = performance.now() - t0;
    for (const b of bots) {
      const lap = dur / b.speed + pause;
      const local = (now + b.offset) % lap;
      if (local > dur / b.speed) {
        if (local - dur / b.speed < 250) onMsg({ type: 'finish', playerId: b.playerId });
        continue;
      }
      const tRace = local * b.speed;
      const p = positionAt(fixtureGhost.path, tRace);
      // Rough live score for the demo bots: distance points only.
      const score = Math.round(p.z * 10);
      onMsg({ type: 'pos', plane: { playerId: b.playerId, nickname: b.nickname, agent: b.agent, t: Math.round(tRace), z: p.z, x: p.x, y: p.y, score } });
    }
  }, 200);
  return () => clearInterval(timer);
}

// ---------------- Mock Admin Store (used by src/api/admin.ts in mock mode) ----------------
const TEST_PLAYER_RE = /^(Sim|Load|Int)[0-9]+$/;

export const mockAdminStore = {
  getSnapshot() {
    return {
      trackVersion: currentTrack().track_version,
      players: [...players.values()].map((p) => ({ ...p })),
      runs: runs.map((r) => ({
        runId: r.runId,
        playerId: r.playerId,
        agent: r.agent,
        themeId: r.themeId,
        trackVersion: r.trackVersion,
        timeMs: r.timeMs,
        coins: r.coins,
        scoreMs: r.scoreMs,
        points: r.points,
        crashed: r.crashed,
        valid: r.valid,
        invalidReason: r.invalidReason,
        createdAt: r.createdAt,
      })),
      totalTickets: tickets.size,
      leaderboard: board().slice(0, 50).map(toEntry),
    };
  },

  reset(scope: 'test_players' | 'runs_only' | 'all'): { deletedPlayers: number } {
    let deletedPlayers = 0;
    if (scope === 'test_players') {
      const testIds = new Set<string>();
      for (const p of players.values()) {
        if (TEST_PLAYER_RE.test(p.nickname)) testIds.add(p.id);
      }
      deletedPlayers = testIds.size;
      for (const id of testIds) players.delete(id);
      for (let i = runs.length - 1; i >= 0; i--) {
        if (testIds.has(runs[i].playerId)) runs.splice(i, 1);
      }
      for (const [k, t] of tickets.entries()) {
        if (testIds.has(t.playerId)) tickets.delete(k);
      }
    } else if (scope === 'runs_only') {
      runs.length = 0;
      tickets.clear();
    } else {
      deletedPlayers = players.size;
      runs.length = 0;
      tickets.clear();
      players.clear();
    }
    notifyLeaderboard();
    return { deletedPlayers };
  },

  setPlayerHidden(playerId: string, hidden: boolean): boolean {
    const p = players.get(playerId);
    if (!p) return false;
    p.hidden = hidden;
    notifyLeaderboard();
    return true;
  },

  setRunValid(runId: string, valid: boolean, reason = 'admin_rejected'): boolean {
    const r = runs.find((x) => x.runId === runId);
    if (!r) return false;
    r.valid = valid;
    r.invalidReason = valid ? null : reason;
    notifyLeaderboard();
    return true;
  },

  reseed(): void {
    seedMockDb();
    notifyLeaderboard();
  },
};
