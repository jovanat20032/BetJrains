// BetJrains Admin Panel (/admin) — lazy-loaded from src/main.ts.
import './admin.css';
import type { AgentId } from '../../shared/types.ts';
import { formatPoints, formatSeconds } from '../app/format.ts';
import { ApiError } from '../api/contract.ts';
import {
  adminApi,
  clearAdminSession,
  loadAdminSession,
  MOCK_ADMIN_PASSWORD,
  MOCK_ADMIN_USERNAME,
  saveAdminSession,
  type AdminApi,
  type AdminResetScope,
  type AdminSession,
  type AdminStats,
} from '../api/admin.ts';

type ActiveTab = 'leaderboard' | 'runs' | 'players';

const AGENT_META: Record<AgentId, { label: string; color: string }> = {
  'claude-code': { label: 'Claude Code', color: '#ff8a00' },
  chatgpt: { label: 'ChatGPT', color: '#21d789' },
  copilot: { label: 'Copilot', color: '#4cc9f0' },
  gemini: { label: 'Gemini', color: '#7b61ff' },
  junie: { label: 'Junie', color: '#fe315d' },
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNumber(n: number): string {
  const safe = Number.isFinite(n) ? Math.round(n) : 0;
  return String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'invalid_credentials':
        return 'Invalid username or password.';
      case 'unauthorized':
        return 'Session expired. Please sign in again.';
      case 'admin_not_configured':
        return 'Admin login is not configured on the server yet (set ADMIN_PASSWORD in Supabase secrets).';
      case 'confirm_required':
        return 'Type RESET in the confirmation box to proceed.';
      case 'network':
        return 'Cannot reach the server. Check your connection or ensure the admin Edge Function is deployed.';
      default:
        return `Server error: ${err.code}`;
    }
  }
  return err instanceof Error ? err.message : 'Unexpected error.';
}

export function mountAdmin(root: HTMLElement, client: AdminApi = adminApi): () => void {
  let destroyed = false;
  let session: AdminSession | null = loadAdminSession();
  let stats: AdminStats | null = null;
  let loading = false;
  let busyAction = false;
  let loginError = '';
  let banner: { type: 'success' | 'error'; text: string } | null = null;
  let activeTab: ActiveTab = 'leaderboard';
  let playerSearch = '';
  let resetScope: AdminResetScope = 'test_players';
  let resetConfirm = '';
  let showPassword = false;
  let autoRefresh = false;
  let autoRefreshTimer: number | null = null;

  function stopAutoRefresh(): void {
    if (autoRefreshTimer !== null) {
      window.clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
  }

  function syncAutoRefresh(): void {
    stopAutoRefresh();
    if (autoRefresh && session && !destroyed) {
      autoRefreshTimer = window.setInterval(() => {
        if (!loading && !busyAction) void refreshStats(true);
      }, 15_000);
    }
  }

  function handleUnauthorized(msg = 'Session expired. Please sign in again.'): void {
    session = null;
    stats = null;
    clearAdminSession();
    stopAutoRefresh();
    loginError = msg;
    banner = null;
    render();
  }

  async function refreshStats(silent = false): Promise<void> {
    if (!session || destroyed) return;
    if (!silent) {
      loading = true;
      render();
    }
    try {
      const next = await client.getStats(session.token);
      if (destroyed) return;
      stats = next;
      if (!silent) banner = null;
    } catch (err) {
      if (destroyed) return;
      if (err instanceof ApiError && err.code === 'unauthorized') {
        handleUnauthorized();
        return;
      }
      banner = { type: 'error', text: describeError(err) };
    } finally {
      if (!destroyed) {
        loading = false;
        render();
      }
    }
  }

  async function handleLogin(username: string, password: string): Promise<void> {
    if (busyAction) return;
    loginError = '';
    busyAction = true;
    render();
    try {
      const nextSession = await client.login(username.trim(), password);
      if (destroyed) return;
      session = nextSession;
      saveAdminSession(nextSession);
      busyAction = false;
      syncAutoRefresh();
      await refreshStats();
    } catch (err) {
      if (destroyed) return;
      busyAction = false;
      loginError = describeError(err);
      render();
    }
  }

  function handleLogout(): void {
    session = null;
    stats = null;
    banner = null;
    loginError = '';
    resetConfirm = '';
    clearAdminSession();
    stopAutoRefresh();
    render();
  }

  async function handleReset(): Promise<void> {
    if (!session || busyAction || resetConfirm !== 'RESET') return;
    busyAction = true;
    banner = null;
    render();
    try {
      const updated = await client.resetDatabase(session.token, resetScope, resetConfirm);
      if (destroyed) return;
      stats = updated;
      resetConfirm = '';
      const labels: Record<AdminResetScope, string> = {
        test_players: 'Test players (Sim/Load/Int) removed.',
        runs_only: 'All runs and tickets cleared. Registered players kept.',
        all: 'Database restarted: all runs, tickets, and players cleared.',
      };
      banner = { type: 'success', text: labels[resetScope] };
    } catch (err) {
      if (destroyed) return;
      if (err instanceof ApiError && err.code === 'unauthorized') {
        handleUnauthorized();
        return;
      }
      banner = { type: 'error', text: describeError(err) };
    } finally {
      if (!destroyed) {
        busyAction = false;
        render();
      }
    }
  }

  async function handleTogglePlayerHidden(playerId: string, hidden: boolean): Promise<void> {
    if (!session || busyAction) return;
    busyAction = true;
    render();
    try {
      const updated = await client.setPlayerHidden(session.token, playerId, hidden);
      if (destroyed) return;
      stats = updated;
      banner = { type: 'success', text: hidden ? 'Player hidden from leaderboard.' : 'Player restored to leaderboard.' };
    } catch (err) {
      if (destroyed) return;
      if (err instanceof ApiError && err.code === 'unauthorized') {
        handleUnauthorized();
        return;
      }
      banner = { type: 'error', text: describeError(err) };
    } finally {
      if (!destroyed) {
        busyAction = false;
        render();
      }
    }
  }

  async function handleToggleRunValid(runId: string, valid: boolean): Promise<void> {
    if (!session || busyAction) return;
    busyAction = true;
    render();
    try {
      const updated = await client.setRunValid(session.token, runId, valid, valid ? undefined : 'admin_rejected');
      if (destroyed) return;
      stats = updated;
      banner = { type: 'success', text: valid ? 'Run restored as valid.' : 'Run marked as invalid.' };
    } catch (err) {
      if (destroyed) return;
      if (err instanceof ApiError && err.code === 'unauthorized') {
        handleUnauthorized();
        return;
      }
      banner = { type: 'error', text: describeError(err) };
    } finally {
      if (!destroyed) {
        busyAction = false;
        render();
      }
    }
  }

  function renderLogin(): void {
    const modeBadge = client.isMock
      ? '<span class="admin-badge admin-badge-mock">Mock Mode</span>'
      : '<span class="admin-badge admin-badge-live">Live Supabase</span>';

    const mockHint = client.isMock
      ? `<div class="admin-alert admin-alert-info">
          <strong>Local Mock Mode:</strong> Use <code>${MOCK_ADMIN_USERNAME}</code> / <code>${MOCK_ADMIN_PASSWORD}</code> to preview admin statistics and database resets locally.
        </div>`
      : '';

    root.innerHTML = `
      <div class="admin-page">
        <div class="admin-login-wrap">
          <div class="admin-login-card">
            <div>
              <div class="admin-brand-row">
                <h1 class="admin-title">BetJrains Admin</h1>
                ${modeBadge}
              </div>
              <p class="admin-subtitle">Sign in to inspect booth statistics, moderate players, or restart the database.</p>
            </div>

            ${mockHint}
            ${loginError ? `<div class="admin-alert admin-alert-error" role="alert">${escapeHtml(loginError)}</div>` : ''}

            <form class="admin-form" id="admin-login-form">
              <div class="admin-field">
                <label class="admin-label" for="admin-username">Username</label>
                <input
                  id="admin-username"
                  name="username"
                  class="admin-input"
                  type="text"
                  autocomplete="username"
                  value="admin"
                  required
                />
              </div>

              <div class="admin-field">
                <label class="admin-label" for="admin-password">Password</label>
                <div class="admin-input-wrap">
                  <input
                    id="admin-password"
                    name="password"
                    class="admin-input"
                    type="${showPassword ? 'text' : 'password'}"
                    autocomplete="current-password"
                    placeholder="Enter admin password"
                    required
                  />
                  <button type="button" class="admin-toggle-pw" id="admin-toggle-pw">
                    ${showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <button type="submit" class="admin-btn admin-btn-primary" id="admin-login-submit" ${busyAction ? 'disabled' : ''}>
                ${busyAction ? 'Signing in...' : 'Sign In'}
              </button>
            </form>

            <div class="admin-login-links">
              <a class="admin-link" href="/">← Mobile Game</a>
              <a class="admin-link" href="/screen">Booth Screen →</a>
            </div>
          </div>
        </div>
      </div>
    `;

    const form = root.querySelector<HTMLFormElement>('#admin-login-form');
    const userInput = root.querySelector<HTMLInputElement>('#admin-username');
    const passInput = root.querySelector<HTMLInputElement>('#admin-password');
    const toggleBtn = root.querySelector<HTMLButtonElement>('#admin-toggle-pw');

    toggleBtn?.addEventListener('click', () => {
      showPassword = !showPassword;
      if (passInput) passInput.type = showPassword ? 'text' : 'password';
      if (toggleBtn) toggleBtn.textContent = showPassword ? 'Hide' : 'Show';
    });

    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      void handleLogin(userInput?.value ?? '', passInput?.value ?? '');
    });

    passInput?.focus();
  }

  function renderAgentBars(s: AdminStats): string {
    const maxRuns = Math.max(1, ...s.byAgent.map((a) => a.runs));
    const totalRuns = Math.max(1, s.totalRuns);
    return s.byAgent
      .map((a) => {
        const meta = AGENT_META[a.agent] ?? { label: a.agent, color: '#21d789' };
        const pctWidth = s.totalRuns > 0 ? Math.round((a.runs / maxRuns) * 100) : 0;
        const sharePct = s.totalRuns > 0 ? Math.round((a.runs / totalRuns) * 100) : 0;
        return `
          <div class="admin-bar-item">
            <div class="admin-bar-row">
              <span class="admin-bar-name">
                <span class="admin-dot" style="background:${meta.color}"></span>
                ${escapeHtml(meta.label)}
              </span>
              <span class="admin-bar-stats">
                ${formatNumber(a.runs)} runs (${sharePct}%) · ${formatNumber(a.players)} players · best ${formatPoints(a.bestPoints)}
              </span>
            </div>
            <div class="admin-bar-track">
              <div class="admin-bar-fill" style="width:${pctWidth}%;background:${meta.color}"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function renderTabContent(s: AdminStats): string {
    if (activeTab === 'leaderboard') {
      if (s.leaderboard.length === 0) {
        return '<div class="admin-empty">No valid runs on the leaderboard yet.</div>';
      }
      const rows = s.leaderboard
        .map((e) => {
          const meta = AGENT_META[e.agent] ?? { label: e.agent, color: '#21d789' };
          return `
            <tr>
              <td class="admin-mono">#${e.rank}</td>
              <td><strong>${escapeHtml(e.nickname)}</strong></td>
              <td><span class="admin-dot" style="background:${meta.color};margin-right:6px"></span>${escapeHtml(meta.label)}</td>
              <td class="admin-mono"><strong>${formatPoints(e.points)}</strong></td>
              <td class="admin-mono">${formatNumber(e.coins)}</td>
              <td class="admin-mono">${formatSeconds(e.timeMs)}</td>
              <td>${e.crashed ? '<span class="admin-badge admin-badge-warn">Crashed</span>' : '<span class="admin-badge admin-badge-live">Finished</span>'}</td>
              <td class="admin-mono admin-muted">${formatTimeShort(e.createdAt)}</td>
              <td>
                <button
                  type="button"
                  class="admin-btn admin-btn-secondary admin-btn-sm"
                  data-hide-player="${escapeHtml(e.playerId)}"
                  data-next-hidden="true"
                  ${busyAction ? 'disabled' : ''}
                >Hide</button>
              </td>
            </tr>
          `;
        })
        .join('');
      return `
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Nickname</th>
                <th>Agent</th>
                <th>Points</th>
                <th>Coins</th>
                <th>Time</th>
                <th>Result</th>
                <th>Recorded</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `;
    }

    if (activeTab === 'runs') {
      if (s.recentRuns.length === 0) {
        return '<div class="admin-empty">No runs recorded yet.</div>';
      }
      const rows = s.recentRuns
        .map((r) => {
          const meta = AGENT_META[r.agent] ?? { label: r.agent, color: '#21d789' };
          const status = !r.valid
            ? `<span class="admin-badge admin-badge-danger">Rejected</span>`
            : r.crashed
              ? `<span class="admin-badge admin-badge-warn">Crashed</span>`
              : `<span class="admin-badge admin-badge-live">Valid</span>`;
          return `
            <tr>
              <td class="admin-mono admin-muted">${formatTimeShort(r.createdAt)}</td>
              <td><strong>${escapeHtml(r.nickname)}</strong></td>
              <td><span class="admin-dot" style="background:${meta.color};margin-right:6px"></span>${escapeHtml(meta.label)}</td>
              <td class="admin-mono">${escapeHtml(r.themeId)}</td>
              <td class="admin-mono">${formatPoints(r.points)}</td>
              <td class="admin-mono">${formatNumber(r.coins)}</td>
              <td class="admin-mono">${formatSeconds(r.timeMs)}</td>
              <td>${status}</td>
              <td class="admin-mono admin-muted">${r.invalidReason ? escapeHtml(r.invalidReason) : '—'}</td>
              <td>
                <button
                  type="button"
                  class="admin-btn admin-btn-secondary admin-btn-sm"
                  data-toggle-run="${escapeHtml(r.runId)}"
                  data-next-valid="${r.valid ? 'false' : 'true'}"
                  ${busyAction ? 'disabled' : ''}
                >${r.valid ? 'Reject' : 'Restore'}</button>
              </td>
            </tr>
          `;
        })
        .join('');
      return `
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Player</th>
                <th>Agent</th>
                <th>Theme</th>
                <th>Points</th>
                <th>Coins</th>
                <th>Duration</th>
                <th>Status</th>
                <th>Reason</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `;
    }

    // Players tab
    const q = playerSearch.trim().toLowerCase();
    const filtered = q ? s.players.filter((p) => p.nickname.toLowerCase().includes(q)) : s.players;
    const rows =
      filtered.length === 0
        ? `<tr><td colspan="7" class="admin-empty">No matching players.</td></tr>`
        : filtered
            .map((p) => {
              const meta = AGENT_META[p.agent] ?? { label: p.agent, color: '#21d789' };
              return `
                <tr>
                  <td><strong>${escapeHtml(p.nickname)}</strong></td>
                  <td><span class="admin-dot" style="background:${meta.color};margin-right:6px"></span>${escapeHtml(meta.label)}</td>
                  <td class="admin-mono">${formatNumber(p.runCount)}</td>
                  <td class="admin-mono">${formatPoints(p.bestPoints)}</td>
                  <td>${p.hidden ? '<span class="admin-badge admin-badge-danger">Hidden</span>' : '<span class="admin-badge admin-badge-live">Visible</span>'}</td>
                  <td class="admin-mono admin-muted">${formatTimeShort(p.createdAt)}</td>
                  <td>
                    <button
                      type="button"
                      class="admin-btn admin-btn-secondary admin-btn-sm"
                      data-hide-player="${escapeHtml(p.id)}"
                      data-next-hidden="${p.hidden ? 'false' : 'true'}"
                      ${busyAction ? 'disabled' : ''}
                    >${p.hidden ? 'Unhide' : 'Hide'}</button>
                  </td>
                </tr>
              `;
            })
            .join('');

    return `
      <div class="admin-search-row">
        <input
          id="admin-player-search"
          type="search"
          class="admin-input admin-search-input"
          placeholder="Filter players by nickname..."
          value="${escapeHtml(playerSearch)}"
        />
        <span class="admin-panel-meta">${formatNumber(filtered.length)} shown</span>
      </div>
      <div class="admin-table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th>Nickname</th>
              <th>Last Agent</th>
              <th>Runs</th>
              <th>Best Points</th>
              <th>Status</th>
              <th>Joined</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  function renderDashboard(): void {
    const modeBadge = client.isMock
      ? '<span class="admin-badge admin-badge-mock">Mock Mode</span>'
      : '<span class="admin-badge admin-badge-live">Live Supabase</span>';

    const s = stats;
    const validPct = s && s.totalRuns > 0 ? Math.round((s.validRuns / s.totalRuns) * 100) : 100;

    const resetButtonLabel: Record<AdminResetScope, string> = {
      test_players: 'Delete Test Players',
      runs_only: 'Reset All Runs & Tickets',
      all: 'Restart Entire Database',
    };

    root.innerHTML = `
      <div class="admin-page">
        <div class="admin-container">
          <header class="admin-topbar">
            <div class="admin-topbar-left">
              <h1 class="admin-title">BetJrains Admin</h1>
              ${modeBadge}
              ${s ? `<span class="admin-badge admin-badge-neutral">Track v${s.trackVersion}</span>` : ''}
              ${session ? `<span class="admin-badge admin-badge-neutral">User: ${escapeHtml(session.username)}</span>` : ''}
            </div>
            <div class="admin-topbar-right">
              <a class="admin-btn admin-btn-secondary admin-btn-sm" href="/screen" target="_blank" rel="noopener">Booth /screen</a>
              <button type="button" class="admin-btn admin-btn-secondary admin-btn-sm" id="admin-autorefresh-btn">
                Auto-refresh: ${autoRefresh ? 'ON (15s)' : 'OFF'}
              </button>
              <button type="button" class="admin-btn admin-btn-secondary admin-btn-sm" id="admin-refresh-btn" ${loading || busyAction ? 'disabled' : ''}>
                ${loading ? 'Refreshing...' : 'Refresh'}
              </button>
              <button type="button" class="admin-btn admin-btn-secondary admin-btn-sm" id="admin-logout-btn">Log out</button>
            </div>
          </header>

          ${banner ? `<div class="admin-alert admin-alert-${banner.type}" role="status">${escapeHtml(banner.text)}</div>` : ''}

          ${
            !s
              ? `<div class="admin-panel"><div class="admin-empty">${loading ? 'Loading statistics...' : 'No data loaded yet.'}</div></div>`
              : `
            <section class="admin-kpi-grid" aria-label="Key Statistics">
              <div class="admin-kpi-card">
                <span class="admin-kpi-label">Total Players</span>
                <span class="admin-kpi-value" data-kpi="players">${formatNumber(s.totalPlayers)}</span>
                <span class="admin-kpi-sub">${formatNumber(s.visiblePlayers)} visible · ${formatNumber(s.hiddenPlayers)} hidden</span>
              </div>
              <div class="admin-kpi-card">
                <span class="admin-kpi-label">Total Runs</span>
                <span class="admin-kpi-value" data-kpi="runs">${formatNumber(s.totalRuns)}</span>
                <span class="admin-kpi-sub">${formatNumber(s.totalTickets)} run tickets issued</span>
              </div>
              <div class="admin-kpi-card">
                <span class="admin-kpi-label">Valid Runs</span>
                <span class="admin-kpi-value" data-kpi="valid-runs">${formatNumber(s.validRuns)}</span>
                <span class="admin-kpi-sub">${validPct}% valid · ${formatNumber(s.invalidRuns)} rejected</span>
              </div>
              <div class="admin-kpi-card">
                <span class="admin-kpi-label">Crash Rate</span>
                <span class="admin-kpi-value">${s.crashRatePct.toFixed(1)}%</span>
                <span class="admin-kpi-sub">${formatNumber(s.crashedRuns)} crashed · ${formatNumber(s.finishedRuns)} finished</span>
              </div>
              <div class="admin-kpi-card">
                <span class="admin-kpi-label">Top Score</span>
                <span class="admin-kpi-value">${formatPoints(s.bestPoints)}</span>
                <span class="admin-kpi-sub">Avg: ${formatPoints(s.avgPoints)}</span>
              </div>
              <div class="admin-kpi-card">
                <span class="admin-kpi-label">Avg Finish Time</span>
                <span class="admin-kpi-value">${s.finishedRuns > 0 ? formatSeconds(s.avgFinishTimeMs) : '--'}</span>
                <span class="admin-kpi-sub">${formatNumber(s.totalCoins)} total coins collected</span>
              </div>
            </section>

            <section class="admin-grid-2">
              <div class="admin-panel">
                <div class="admin-panel-head">
                  <h2 class="admin-panel-title">AI Agent Breakdown</h2>
                  <span class="admin-panel-meta">Updated ${formatTimeShort(s.generatedAt)}</span>
                </div>
                <div class="admin-bar-list">
                  ${renderAgentBars(s)}
                </div>
              </div>

              <div class="admin-panel">
                <div class="admin-panel-head">
                  <h2 class="admin-panel-title">IDE Themes & Anti-Cheat Diagnostics</h2>
                  <span class="admin-panel-meta">${formatNumber(s.invalidRuns)} rejected</span>
                </div>

                <div>
                  <div class="admin-label" style="margin-bottom:8px">Most Popular IDE Themes</div>
                  ${
                    s.byTheme.length === 0
                      ? '<div class="admin-muted" style="font-size:13px">No runs recorded yet.</div>'
                      : `<div class="admin-chip-list">
                          ${s.byTheme
                            .map(
                              (t) =>
                                `<span class="admin-chip">${escapeHtml(t.themeId)} <span class="admin-chip-count">${formatNumber(t.runs)}</span></span>`,
                            )
                            .join('')}
                        </div>`
                  }
                </div>

                <div>
                  <div class="admin-label" style="margin-bottom:8px">Rejected Runs by Reason</div>
                  ${
                    s.invalidReasons.length === 0
                      ? '<div class="admin-muted" style="font-size:13px">No rejected runs — anti-cheat queue is clean.</div>'
                      : `<div class="admin-chip-list">
                          ${s.invalidReasons
                            .map(
                              (r) =>
                                `<span class="admin-chip">${escapeHtml(r.reason)} <span class="admin-chip-count">${formatNumber(r.count)}</span></span>`,
                            )
                            .join('')}
                        </div>`
                  }
                </div>
              </div>
            </section>

            <section class="admin-panel">
              <div class="admin-tabs" role="tablist">
                <button type="button" class="admin-tab ${activeTab === 'leaderboard' ? 'admin-tab-active' : ''}" data-tab="leaderboard">
                  Leaderboard (${formatNumber(s.leaderboard.length)})
                </button>
                <button type="button" class="admin-tab ${activeTab === 'runs' ? 'admin-tab-active' : ''}" data-tab="runs">
                  Recent Runs (${formatNumber(s.recentRuns.length)})
                </button>
                <button type="button" class="admin-tab ${activeTab === 'players' ? 'admin-tab-active' : ''}" data-tab="players">
                  Players (${formatNumber(s.totalPlayers)})
                </button>
              </div>
              ${renderTabContent(s)}
            </section>

            <section class="admin-danger-panel" aria-label="Database Restart">
              <div class="admin-panel-head">
                <h2 class="admin-danger-title">Danger Zone — Restart / Reset Database</h2>
                <span class="admin-panel-meta">Immediately refreshes /screen leaderboard</span>
              </div>

              <div class="admin-reset-grid">
                <button type="button" class="admin-reset-option ${resetScope === 'test_players' ? 'admin-reset-option-active' : ''}" data-reset-scope="test_players">
                  <span class="admin-reset-option-title">1. Clean Test Players (${formatNumber(s.testPlayerCount)})</span>
                  <span class="admin-reset-option-desc">Removes simulated &amp; load-test accounts matching Sim*, Load*, Int* along with their runs.</span>
                </button>
                <button type="button" class="admin-reset-option ${resetScope === 'runs_only' ? 'admin-reset-option-active' : ''}" data-reset-scope="runs_only">
                  <span class="admin-reset-option-title">2. Reset Runs &amp; Leaderboard</span>
                  <span class="admin-reset-option-desc">Deletes all runs (${formatNumber(s.totalRuns)}) and tickets (${formatNumber(s.totalTickets)}). Keeps registered player nicknames.</span>
                </button>
                <button type="button" class="admin-reset-option ${resetScope === 'all' ? 'admin-reset-option-active' : ''}" data-reset-scope="all">
                  <span class="admin-reset-option-title">3. Full Database Restart</span>
                  <span class="admin-reset-option-desc">Deletes ALL runs, run tickets, and players (${formatNumber(s.totalPlayers)}) for a completely fresh conference start.</span>
                </button>
              </div>

              <div class="admin-reset-confirm-row">
                <div class="admin-field">
                  <label class="admin-label" for="admin-reset-confirm">Type <strong>RESET</strong> to confirm</label>
                  <input
                    id="admin-reset-confirm"
                    class="admin-input admin-input-mono"
                    type="text"
                    autocomplete="off"
                    placeholder="RESET"
                    value="${escapeHtml(resetConfirm)}"
                  />
                </div>
                <button
                  type="button"
                  id="admin-reset-submit"
                  class="admin-btn admin-btn-danger"
                  ${busyAction || resetConfirm !== 'RESET' ? 'disabled' : ''}
                >
                  ${busyAction ? 'Resetting...' : resetButtonLabel[resetScope]}
                </button>
              </div>
            </section>
          `
          }
        </div>
      </div>
    `;

    root.querySelector('#admin-refresh-btn')?.addEventListener('click', () => void refreshStats());
    root.querySelector('#admin-logout-btn')?.addEventListener('click', handleLogout);
    root.querySelector('#admin-autorefresh-btn')?.addEventListener('click', () => {
      autoRefresh = !autoRefresh;
      syncAutoRefresh();
      render();
    });

    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab as ActiveTab;
        render();
      });
    });

    const searchInput = root.querySelector<HTMLInputElement>('#admin-player-search');
    searchInput?.addEventListener('input', () => {
      playerSearch = searchInput.value;
      const pos = searchInput.selectionStart ?? playerSearch.length;
      render();
      const nextInput = root.querySelector<HTMLInputElement>('#admin-player-search');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(pos, pos);
      }
    });

    root.querySelectorAll<HTMLButtonElement>('[data-hide-player]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const playerId = btn.dataset.hidePlayer!;
        const nextHidden = btn.dataset.nextHidden === 'true';
        void handleTogglePlayerHidden(playerId, nextHidden);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-toggle-run]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const runId = btn.dataset.toggleRun!;
        const nextValid = btn.dataset.nextValid === 'true';
        void handleToggleRunValid(runId, nextValid);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-reset-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        resetScope = btn.dataset.resetScope as AdminResetScope;
        render();
      });
    });

    const confirmInput = root.querySelector<HTMLInputElement>('#admin-reset-confirm');
    const resetSubmit = root.querySelector<HTMLButtonElement>('#admin-reset-submit');
    confirmInput?.addEventListener('input', () => {
      resetConfirm = confirmInput.value;
      if (resetSubmit) resetSubmit.disabled = busyAction || resetConfirm !== 'RESET';
    });
    resetSubmit?.addEventListener('click', () => void handleReset());
  }

  function render(): void {
    if (destroyed) return;
    if (!session) {
      renderLogin();
    } else {
      renderDashboard();
    }
  }

  render();
  if (session) {
    syncAutoRefresh();
    void refreshStats();
  }

  return () => {
    destroyed = true;
    stopAutoRefresh();
    root.innerHTML = '';
  };
}
