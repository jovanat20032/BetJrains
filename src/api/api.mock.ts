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
  Player,
  RunStart,
  RunSubmit,
  RunSubmitResult,
  ThemeId,
  TrackData,
} from '../../shared/types.ts';
import { RUN_TICKET_TTL_MS } from '../../shared/constants.ts';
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
import { ApiError, type Api } from './contract.ts';
import { createLivePlanesTracker, createLiveThrottle, resolvePlayerId, uuidv4 } from './common.ts';
import { currentTrack, trackByVersion } from './tracks.ts';

const delay = <T>(value: T): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(value), 200 + Math.random() * 300));
const fail = (code: string, message?: string): Promise<never> =>
  new Promise((_, reject) => setTimeout(() => reject(new ApiError(code, message)), 200 + Math.random() * 300));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

// ---------------- in-memory "database" ----------------
interface MockRun {
  runId: string;
  playerId: string;
  agent: AgentId;
  themeId: ThemeId;
  trackVersion: number;
  timeMs: number;
  coins: number;
  scoreMs: number;
  points: number;
  crashed: boolean;
  path: GhostPath;
  valid: boolean;
  createdAt: string;
}

const players = new Map<string, Player>();
const tickets = new Map<string, { playerId: string; agent: AgentId; issuedAt: number; used: boolean }>();
const runs: MockRun[] = [];

const fixtureGhost = ghostFixture as Ghost;
// Seed: every fixture entry gets its own ghost = the fixture path slowed down to that entry's time,
// with coins/score recomputed from it, so ghost and leaderboard numbers always agree.
for (const e of leaderboardFixture as LeaderboardEntry[]) {
  const k = e.timeMs / fixtureGhost.timeMs;
  const path = fixtureGhost.path.map((v, i) => (i % 4 === 0 ? Math.round(v * k) : v));
  const timeMs = path[path.length - 4];
  const coins = countCoins(path, currentTrack(), e.agent);
  players.set(e.playerId, { id: e.playerId, nickname: e.nickname, agent: e.agent });
  runs.push({
    runId: e.runId,
    playerId: e.playerId,
    agent: e.agent,
    themeId: 'pycharm',
    trackVersion: currentTrack().track_version,
    timeMs,
    coins,
    scoreMs: scoreMs(timeMs, coins),
    points: scoreRun(path, currentTrack(), e.agent, timeMs, false).points,
    crashed: false,
    path,
    valid: true,
    createdAt: e.createdAt,
  });
}

function board(): MockRun[] {
  const v = currentTrack().track_version;
  return bestPerPlayer(runs.filter((r) => r.valid && r.trackVersion === v));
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

// ---------------- API ----------------
export const mockApi: Api = {
  registerPlayer(nickname, agent, existingId) {
    const check = checkNickname(nickname);
    if (!check.ok) return fail(`nickname_${check.reason}`);
    const id = resolvePlayerId(existingId);
    const player: Player = { id, nickname: check.nickname, agent };
    players.set(id, player);
    notifyLeaderboard(); // nickname change shows everywhere
    return delay(clone(player));
  },

  startRun(playerId, agent, _themeId): Promise<RunStart> {
    if (!players.has(playerId)) return fail('unknown_player');
    const p = players.get(playerId)!;
    players.set(playerId, { ...p, agent });
    const ticket = uuidv4();
    tickets.set(ticket, { playerId, agent, issuedAt: Date.now(), used: false });
    const pick = pickGhostRun(board(), playerId);
    return delay({
      ticket,
      trackVersion: currentTrack().track_version,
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
      themeId: run.themeId,
      trackVersion: run.trackVersion,
      timeMs: Math.round(run.timeMs),
      coins,
      scoreMs: scoreMs(Math.round(run.timeMs), coins),
      points: scored?.points ?? 0,
      crashed,
      path: run.path,
      valid: !reason,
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
