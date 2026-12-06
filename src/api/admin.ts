// Admin API client for /admin dashboard.
// In live mode, talks exclusively to the `admin` Supabase Edge Function (service_role).
// In local mock mode (USING_MOCK_API), operates against api.mock.ts's in-memory store.
import type { AgentId, LeaderboardEntry } from '../../shared/types.ts';
import { ApiError } from './contract.ts';
import { USING_MOCK_API } from './index.ts';
import { invokeEdgeFunction } from './api.real.ts';
import { mockAdminStore } from './api.mock.ts';

export type AdminResetScope = 'test_players' | 'runs_only' | 'all';

export interface AdminSession {
  token: string;
  username: string;
  expiresAt: number;
}

export interface AdminAgentStat {
  agent: AgentId;
  players: number;
  runs: number;
  validRuns: number;
  bestPoints: number;
  avgPoints: number;
}

export interface AdminThemeStat {
  themeId: string;
  runs: number;
}

export interface AdminInvalidReason {
  reason: string;
  count: number;
}

export interface AdminRecentRun {
  runId: string;
  playerId: string;
  nickname: string;
  agent: AgentId;
  themeId: string;
  trackVersion: number;
  timeMs: number;
  coins: number;
  points: number;
  crashed: boolean;
  valid: boolean;
  invalidReason: string | null;
  createdAt: string;
}

export interface AdminPlayerRow {
  id: string;
  nickname: string;
  agent: AgentId;
  hidden: boolean;
  createdAt: string;
  runCount: number;
  bestPoints: number;
}

export interface AdminStats {
  trackVersion: number;
  totalPlayers: number;
  visiblePlayers: number;
  hiddenPlayers: number;
  testPlayerCount: number;
  totalTickets: number;
  totalRuns: number;
  validRuns: number;
  invalidRuns: number;
  finishedRuns: number;
  crashedRuns: number;
  crashRatePct: number;
  bestPoints: number;
  avgPoints: number;
  avgFinishTimeMs: number;
  totalCoins: number;
  byAgent: AdminAgentStat[];
  byTheme: AdminThemeStat[];
  invalidReasons: AdminInvalidReason[];
  leaderboard: LeaderboardEntry[];
  recentRuns: AdminRecentRun[];
  players: AdminPlayerRow[];
  generatedAt: string;
}

export interface AdminApi {
  readonly isMock: boolean;
  login(username: string, password: string): Promise<AdminSession>;
  getStats(token: string): Promise<AdminStats>;
  resetDatabase(token: string, scope: AdminResetScope, confirm: string): Promise<AdminStats>;
  setPlayerHidden(token: string, playerId: string, hidden: boolean): Promise<AdminStats>;
  setRunValid(token: string, runId: string, valid: boolean, reason?: string): Promise<AdminStats>;
}

const SESSION_KEY = 'betjrains_admin_session';
const AGENTS: readonly AgentId[] = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'];
const TEST_PLAYER_RE = /^(Sim|Load|Int)[0-9]+$/;

// Mock-only credentials (never used when live Supabase is active).
export const MOCK_ADMIN_USERNAME = 'admin';
export const MOCK_ADMIN_PASSWORD = 'betjrains';
const MOCK_TOKEN_PREFIX = 'mock-admin-token:';

export function loadAdminSession(): AdminSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AdminSession>;
    if (
      typeof parsed.token !== 'string' ||
      typeof parsed.username !== 'string' ||
      typeof parsed.expiresAt !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.expiresAt) {
      clearAdminSession();
      return null;
    }
    return { token: parsed.token, username: parsed.username, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

export function saveAdminSession(session: AdminSession): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* ignore private mode quota errors */
  }
}

export function clearAdminSession(): void {
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

function buildMockStats(): AdminStats {
  const snap = mockAdminStore.getSnapshot();
  const players = snap.players.slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const runs = snap.runs.slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const playerMap = new Map(players.map((p) => [p.id, p]));
  let hiddenPlayers = 0;
  const agentPlayerCounts = new Map<AgentId, number>();
  for (const a of AGENTS) agentPlayerCounts.set(a, 0);
  for (const p of players) {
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
  const agentStats = new Map<AgentId, { runs: number; validRuns: number; bestPoints: number; pointsSum: number }>();
  for (const a of AGENTS) agentStats.set(a, { runs: 0, validRuns: 0, bestPoints: 0, pointsSum: 0 });

  for (const r of runs) {
    const ps = playerRunStats.get(r.playerId) ?? { runs: 0, bestPoints: 0 };
    ps.runs++;
    if (r.valid && r.points > ps.bestPoints) ps.bestPoints = r.points;
    playerRunStats.set(r.playerId, ps);

    themeCounts.set(r.themeId, (themeCounts.get(r.themeId) ?? 0) + 1);

    const ag = agentStats.get(r.agent)!;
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
        finishTimeSum += r.timeMs;
      }
      ag.validRuns++;
      ag.pointsSum += r.points;
      if (r.points > ag.bestPoints) ag.bestPoints = r.points;
    } else {
      invalidRuns++;
      const reason = r.invalidReason || 'unknown';
      invalidReasonCounts.set(reason, (invalidReasonCounts.get(reason) ?? 0) + 1);
    }
  }

  return {
    trackVersion: snap.trackVersion,
    totalPlayers: players.length,
    visiblePlayers: players.length - hiddenPlayers,
    hiddenPlayers,
    testPlayerCount: players.filter((p) => TEST_PLAYER_RE.test(p.nickname)).length,
    totalTickets: snap.totalTickets,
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
    byAgent: AGENTS.map((agent) => {
      const s = agentStats.get(agent)!;
      return {
        agent,
        players: agentPlayerCounts.get(agent) ?? 0,
        runs: s.runs,
        validRuns: s.validRuns,
        bestPoints: s.bestPoints,
        avgPoints: s.validRuns > 0 ? Math.round(s.pointsSum / s.validRuns) : 0,
      };
    }),
    byTheme: [...themeCounts.entries()]
      .map(([themeId, count]) => ({ themeId, runs: count }))
      .sort((a, b) => b.runs - a.runs),
    invalidReasons: [...invalidReasonCounts.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count),
    leaderboard: snap.leaderboard,
    recentRuns: runs.slice(0, 30).map((r) => ({
      runId: r.runId,
      playerId: r.playerId,
      nickname: playerMap.get(r.playerId)?.nickname ?? 'Unknown',
      agent: r.agent,
      themeId: r.themeId,
      trackVersion: r.trackVersion,
      timeMs: r.timeMs,
      coins: r.coins,
      points: r.points,
      crashed: r.crashed,
      valid: r.valid,
      invalidReason: r.invalidReason,
      createdAt: r.createdAt,
    })),
    players: players.slice(0, 150).map((p) => {
      const ps = playerRunStats.get(p.id) ?? { runs: 0, bestPoints: 0 };
      return {
        id: p.id,
        nickname: p.nickname,
        agent: p.agent,
        hidden: p.hidden,
        createdAt: p.createdAt,
        runCount: ps.runs,
        bestPoints: ps.bestPoints,
      };
    }),
    generatedAt: new Date().toISOString(),
  };
}

function assertMockToken(token: string): void {
  if (!token.startsWith(MOCK_TOKEN_PREFIX)) {
    throw new ApiError('unauthorized');
  }
}

export function createMockAdminApi(): AdminApi {
  return {
    isMock: true,

    async login(username: string, password: string): Promise<AdminSession> {
      if (username.trim() !== MOCK_ADMIN_USERNAME || password !== MOCK_ADMIN_PASSWORD) {
        throw new ApiError('invalid_credentials');
      }
      const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
      return {
        token: `${MOCK_TOKEN_PREFIX}${expiresAt}`,
        username: MOCK_ADMIN_USERNAME,
        expiresAt,
      };
    },

    async getStats(token: string): Promise<AdminStats> {
      assertMockToken(token);
      return buildMockStats();
    },

    async resetDatabase(token: string, scope: AdminResetScope, confirm: string): Promise<AdminStats> {
      assertMockToken(token);
      if (confirm !== 'RESET') throw new ApiError('confirm_required');
      mockAdminStore.reset(scope);
      return buildMockStats();
    },

    async setPlayerHidden(token: string, playerId: string, hidden: boolean): Promise<AdminStats> {
      assertMockToken(token);
      mockAdminStore.setPlayerHidden(playerId, hidden);
      return buildMockStats();
    },

    async setRunValid(token: string, runId: string, valid: boolean, reason?: string): Promise<AdminStats> {
      assertMockToken(token);
      mockAdminStore.setRunValid(runId, valid, reason);
      return buildMockStats();
    },
  };
}

export function createRealAdminApi(): AdminApi {
  return {
    isMock: false,

    async login(username: string, password: string): Promise<AdminSession> {
      const res = await invokeEdgeFunction<{ token: string; expires_at: number; username: string }>('admin', {
        action: 'login',
        username,
        password,
      });
      return {
        token: res.token,
        username: res.username,
        expiresAt: res.expires_at,
      };
    },

    async getStats(token: string): Promise<AdminStats> {
      const res = await invokeEdgeFunction<{ stats: AdminStats }>('admin', {
        action: 'stats',
        token,
      });
      return res.stats;
    },

    async resetDatabase(token: string, scope: AdminResetScope, confirm: string): Promise<AdminStats> {
      const res = await invokeEdgeFunction<{ stats: AdminStats }>('admin', {
        action: 'reset_db',
        token,
        scope,
        confirm,
      });
      return res.stats;
    },

    async setPlayerHidden(token: string, playerId: string, hidden: boolean): Promise<AdminStats> {
      const res = await invokeEdgeFunction<{ stats: AdminStats }>('admin', {
        action: 'set_player_hidden',
        token,
        player_id: playerId,
        hidden,
      });
      return res.stats;
    },

    async setRunValid(token: string, runId: string, valid: boolean, reason?: string): Promise<AdminStats> {
      const res = await invokeEdgeFunction<{ stats: AdminStats }>('admin', {
        action: 'set_run_valid',
        token,
        run_id: runId,
        valid,
        reason,
      });
      return res.stats;
    },
  };
}

export const adminApi: AdminApi = USING_MOCK_API ? createMockAdminApi() : createRealAdminApi();
