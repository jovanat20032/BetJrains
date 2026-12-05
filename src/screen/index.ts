import QRCode from 'qrcode';
import type { AgentId, LeaderboardEntry, LivePlane } from '../../shared/types.ts';
import { CELL_SIZE } from '../../shared/constants.ts';
import {
  USING_MOCK_API,
  getLeaderboard,
  subscribeLeaderboard,
  subscribeLivePlanes,
} from '../api/index.ts';
import { currentTrack } from '../api/tracks.ts';
import { AGENTS } from '../app/adapters.ts';
import { formatPoints, formatSeconds } from '../app/format.ts';
import './screen.css';

interface InterpolatedPlane {
  plane: LivePlane;
  displayZ: number;
  displayX: number;
  displayY: number;
}

interface StandingsRowRefs {
  row: HTMLDivElement;
  posEl: HTMLSpanElement;
  logoEl: HTMLImageElement;
  nameEl: HTMLSpanElement;
  livePtsEl: HTMLSpanElement;
  gridCells: HTMLSpanElement[]; // 9 cells: row 0 (top y=+1) -> row 2 (bottom y=-1), col 0..2
  barFillEl: HTMLDivElement;
  barPlaneEl: HTMLSpanElement;
  pctEl: HTMLSpanElement;
  activeCellIdx: number;
}

const TOP10_DISPLAY_MS = 4000;
const HEALTH_POLL_MS = 30_000;
const STAGE_W = 1920;
const STAGE_H = 1080;
const MAX_STANDINGS_ROWS = 8;

const AGENT_COLORS: Record<AgentId, string> = {
  'claude-code': '#ff8a4c',
  chatgpt: '#10b981',
  copilot: '#38bdf8',
  gemini: '#a855f7',
  junie: '#21d789',
};

const PLANE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M22 12l-7.5-2.6L9.5 3H7.2l2.3 6.2-4.8-.9L3 6H1.5l1.3 4.5L1.5 15H3l1.7-2.3 4.8-.9-2.3 6.2h2.3l5-6.4L22 12z"/></svg>`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** 27429 -> "27 429" (narrow no-break space as thousands separator). */
function formatNumber(n: number): string {
  return String(Math.round(Number.isFinite(n) ? n : 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
}

function formatMeters(m: number): string {
  return `${formatNumber(m)} m`;
}

function isEntryDnf(entry: LeaderboardEntry): boolean {
  return entry.crashed === true || !Number.isFinite(entry.timeMs) || entry.timeMs <= 0;
}

/** Converts world (x, y) into 3x3 cell index (0..8), where row 0 = top (y > 0) and col 0 = left (x < 0). */
function worldToGridCellIndex(x: number, y: number): number {
  const col = clamp(Math.round(x / CELL_SIZE) + 1, 0, 2);
  const level = clamp(Math.round(y / CELL_SIZE) + 1, 0, 2);
  const visualRow = 2 - level; // top level (2) -> visual row 0
  return visualRow * 3 + col;
}

export function mountScreen(root: HTMLElement): () => void {
  const track = currentTrack();
  const publicUrl =
    (import.meta.env.VITE_APP_PUBLIC_URL as string | undefined)?.trim() || window.location.origin;

  let destroyed = false;
  let rafId = 0;

  // Leaderboard & Top 10 celebration queue state
  let initializedBoard = false;
  let prevRanks = new Map<string, number>();
  let latestTop: LeaderboardEntry[] = [];
  const celebrationQueue: LeaderboardEntry[] = [];
  let showingCelebration = false;
  let celebrationTimer: number | null = null;

  // Live interpolated planes map (playerId -> display state) — ONLY currently active pilots
  const liveMap = new Map<string, InterpolatedPlane>();

  // ---- Fixed 1920x1080 stage, scaled to fit and centred ----
  root.innerHTML = '';
  const viewport = el('div', 'scr-viewport');
  const booth = el('div', 'scr-stage');
  viewport.appendChild(booth);

  const fit = (): void => {
    const s = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
    booth.style.transform = `translate(-50%, -50%) scale(${s})`;
  };
  fit();
  window.addEventListener('resize', fit);

  // ---- Header ----
  const header = el('header', 'scr-header');
  header.innerHTML = `
    <div class="scr-brand">
      <div class="scr-brand-mark">BJ</div>
      <div class="scr-brand-name">BetJrains</div>
      <div class="scr-brand-sep"></div>
      <div class="scr-brand-sub">Trka aviona · ${formatMeters(track.length_z)} staza</div>
    </div>
    <div class="scr-header-right">
      <span class="scr-live${USING_MOCK_API ? ' is-mock' : ''}">${USING_MOCK_API ? 'DEMO' : 'UŽIVO'}</span>
      <span class="scr-clock"></span>
    </div>
  `;
  const clockEl = header.querySelector('.scr-clock') as HTMLSpanElement;
  const tickClock = (): void => {
    clockEl.textContent = new Date().toLocaleTimeString('sr-Latn-RS', { hour: '2-digit', minute: '2-digit' });
  };
  tickClock();
  const clockTimer = window.setInterval(tickClock, 10_000);

  // ---- Left: Top 10 (Vreme / DNF + real v2 Skor in points) ----
  const board = el('section', 'scr-board');
  const boardHead = el('div', 'scr-panel-head');
  boardHead.innerHTML = `<h2 class="scr-panel-title">Top 10</h2><span class="scr-panel-meta">najbolja vožnja po igraču</span>`;
  const boardCols = el('div', 'scr-board-cols');
  boardCols.innerHTML = `<span>#</span><span></span><span>Pilot</span><span>Vreme</span><span>Skor</span>`;
  const lbList = el('div', 'scr-rows');
  board.append(boardHead, boardCols, lbList);

  // ---- Right: Live active pilots ONLY (up to 8 concurrent rows) + QR CTA ----
  const right = el('div', 'scr-right');

  const trackPanel = el('section', 'scr-track');
  const trackHead = el('div', 'scr-panel-head');
  const trackTitle = el('h2', 'scr-panel-title');
  trackTitle.textContent = 'Poredak na stazi';
  const trackModePill = el('span', 'scr-feed-mode idle');
  trackModePill.textContent = 'ČEKANJE PILOTA';
  trackHead.append(trackTitle, trackModePill);

  const feedPanel = el('div', 'scr-feed-panel');

  const feedColsHead = el('div', 'scr-feed-cols');
  feedColsHead.innerHTML = `
    <span>POZ</span>
    <span>PILOT</span>
    <span style="text-align:center">3×3</span>
    <span>NAPREDAK KA CILJU</span>
    <span style="text-align:right">CILJ</span>
  `;

  const feedRowsWrap = el('div', 'scr-feed-rows');

  // Pre-allocate 8 reusable live pilot rows (zero per-frame DOM allocations)
  const standingsRows: StandingsRowRefs[] = [];
  for (let i = 0; i < MAX_STANDINGS_ROWS; i++) {
    const row = el('div', 'scr-feed-row');
    row.style.display = 'none';

    const posEl = el('span', 'scr-feed-pos');

    const pilotCell = el('div', 'scr-feed-pilot');
    const logoEl = document.createElement('img');
    logoEl.className = 'scr-feed-logo';
    const pilotText = el('div', 'scr-feed-pilot-text');
    const nameEl = el('span', 'scr-feed-nick');
    const livePtsEl = el('span', 'scr-feed-live-pts');
    pilotText.append(nameEl, livePtsEl);
    pilotCell.append(logoEl, pilotText);

    const miniGrid = el('div', 'scr-mini-grid');
    const gridCells: HTMLSpanElement[] = [];
    for (let c = 0; c < 9; c++) {
      const cell = el('span', 'scr-mini-cell');
      miniGrid.appendChild(cell);
      gridCells.push(cell);
    }

    const barTrack = el('div', 'scr-bar-track');
    barTrack.innerHTML = `
      <span class="scr-bar-tick" style="left:25%"></span>
      <span class="scr-bar-tick" style="left:50%"></span>
      <span class="scr-bar-tick" style="left:75%"></span>
    `;
    const barFillEl = el('div', 'scr-bar-fill');
    const barPlaneEl = el('span', 'scr-bar-plane');
    barPlaneEl.innerHTML = PLANE_SVG;
    barTrack.append(barFillEl, barPlaneEl);

    const pctEl = el('span', 'scr-feed-pct');

    row.append(posEl, pilotCell, miniGrid, barTrack, pctEl);
    feedRowsWrap.appendChild(row);
    standingsRows.push({
      row,
      posEl,
      logoEl,
      nameEl,
      livePtsEl,
      gridCells,
      barFillEl,
      barPlaneEl,
      pctEl,
      activeCellIdx: -1,
    });
  }

  const feedEmptyCallout = el('div', 'scr-feed-empty');
  feedEmptyCallout.innerHTML = `
    <strong>Staza je slobodna</strong>
    <span>Skeniraj QR kod i budi prvi u vazduhu.</span>
  `;

  const feedOverflowEl = el('div', 'scr-feed-overflow');
  feedOverflowEl.style.display = 'none';

  feedPanel.append(feedColsHead, feedRowsWrap, feedEmptyCallout, feedOverflowEl);
  trackPanel.append(trackHead, feedPanel);

  // ---- QR CTA ----
  const cta = el('section', 'scr-cta');
  cta.innerHTML = `
    <div class="scr-cta-text">
      <div class="scr-cta-kicker">Igraj odmah</div>
      <h2 class="scr-cta-title">Skeniraj i poleti.</h2>
      <ol class="scr-steps">
        <li><span>1</span>Izaberi AI pilota</li>
        <li><span>2</span>Skupljaj tokene</li>
        <li><span>3</span>Uđi u Top 10</li>
      </ol>
    </div>
  `;
  const qrBox = el('div', 'scr-qr');
  const qrCanvas = document.createElement('canvas');
  const qrUrlEl = el('div', 'scr-qr-url');
  qrUrlEl.textContent = publicUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  qrBox.append(qrCanvas, qrUrlEl);
  cta.appendChild(qrBox);

  right.append(trackPanel, cta);

  const body = el('main', 'scr-body');
  body.append(board, right);

  // ---- New Top 10 entry overlay ----
  const overlay = el('div', 'scr-celebrate');

  booth.append(header, body, overlay);
  root.appendChild(viewport);

  // Crisp QR (rendered at 2x, shown cleanly in .scr-qr)
  void QRCode.toCanvas(qrCanvas, publicUrl, {
    width: 400,
    margin: 0,
    color: { dark: '#0b0d12', light: '#ffffff' },
  }).catch((err) => console.warn('[screen] QR render failed:', err));

  // ---- CELEBRATION QUEUE ----
  function processCelebrationQueue(): void {
    if (destroyed || showingCelebration || celebrationQueue.length === 0) return;
    const entry = celebrationQueue.shift()!;
    showingCelebration = true;

    const agentInfo = AGENTS[entry.agent];
    overlay.innerHTML = '';
    const card = el('div', 'scr-celebrate-card');

    const kicker = el('div', 'scr-celebrate-kicker');
    kicker.textContent = 'Novi ulazak u Top 10';

    const rankEl = el('div', `scr-celebrate-rank${entry.rank === 1 ? ' rank-1' : ''}`);
    rankEl.textContent = `#${entry.rank}`;

    const playerEl = el('div', 'scr-celebrate-player');
    const img = document.createElement('img');
    img.src = agentInfo.logoUrl;
    img.alt = agentInfo.name;
    const nickEl = el('span');
    nickEl.textContent = entry.nickname;
    playerEl.append(img, nickEl);

    const timeLabel = isEntryDnf(entry) ? 'DNF' : formatSeconds(entry.timeMs);
    const scoreEl = el('div', 'scr-celebrate-points');
    scoreEl.textContent = `${formatPoints(entry.points)} · ${timeLabel}`;

    card.append(kicker, rankEl, playerEl, scoreEl);
    overlay.appendChild(card);
    overlay.classList.add('visible');

    celebrationTimer = window.setTimeout(() => {
      overlay.classList.remove('visible');
      showingCelebration = false;
      celebrationTimer = null;
      processCelebrationQueue();
    }, TOP10_DISPLAY_MS);
  }

  // ---- LEADERBOARD RENDER ----
  function renderLeaderboard(entries: LeaderboardEntry[]): void {
    if (destroyed) return;
    const top10 = entries.slice(0, 10);
    latestTop = top10;

    const nextRanks = new Map<string, number>();
    const changedPlayers = new Set<string>();

    for (const e of top10) {
      nextRanks.set(e.playerId, e.rank);
      if (initializedBoard) {
        const oldRank = prevRanks.get(e.playerId);
        if (oldRank === undefined || e.rank < oldRank) {
          changedPlayers.add(e.playerId);
          celebrationQueue.push(e);
        } else if (oldRank !== e.rank) {
          changedPlayers.add(e.playerId);
        }
      }
    }

    prevRanks = nextRanks;
    initializedBoard = true;

    lbList.innerHTML = '';
    for (let i = 0; i < 10; i++) {
      const entry = top10[i];
      const rank = i + 1;
      const row = el(
        'div',
        `scr-row${rank <= 3 ? ` rank-${rank}` : ''}${rank === 1 && entry ? ' is-first' : ''}`,
      );
      const rankSpan = el('span', 'scr-rank');
      rankSpan.textContent = String(rank);

      if (!entry) {
        row.classList.add('is-empty');
        const who = el('div', 'scr-who');
        const nick = el('span', 'scr-nick');
        nick.textContent = 'Slobodno mesto';
        who.appendChild(nick);
        row.append(rankSpan, el('span', 'scr-avatar-empty'), who, el('span'), el('span'));
        lbList.appendChild(row);
        continue;
      }
      if (changedPlayers.has(entry.playerId)) row.classList.add('is-new');

      const agentInfo = AGENTS[entry.agent];
      const logo = document.createElement('img');
      logo.className = 'scr-avatar';
      logo.src = agentInfo.logoUrl;
      logo.alt = agentInfo.name;

      const who = el('div', 'scr-who');
      const nick = el('span', 'scr-nick');
      nick.textContent = entry.nickname;
      const agent = el('span', 'scr-agent');
      agent.textContent = agentInfo.name;
      who.append(nick, agent);

      const dnf = isEntryDnf(entry);
      const timeEl = el('span', dnf ? 'scr-time is-dnf' : 'scr-time');
      timeEl.textContent = dnf ? 'DNF' : formatSeconds(entry.timeMs);

      const pointsEl = el('span', 'scr-points');
      pointsEl.textContent = formatNumber(entry.points);

      row.append(rankSpan, logo, who, timeEl, pointsEl);
      lbList.appendChild(row);
    }

    processCelebrationQueue();
  }

  // ---- LIVE ACTIVE PILOTS TELEMETRY (ONLY CURRENTLY PLAYING, UP TO 8) ----
  function updateStandingsRow(
    ref: StandingsRowRefs,
    opts: {
      posLabel: string;
      posClass: string;
      nickname: string;
      agent: AgentId;
      score?: number;
      z: number;
      x: number;
      y: number;
    },
  ): void {
    ref.row.style.display = 'grid';
    ref.row.className = `scr-feed-row ${opts.posClass}`;

    const color = AGENT_COLORS[opts.agent] ?? '#21d789';
    ref.row.style.setProperty('--row-accent', color);

    if (ref.posEl.textContent !== opts.posLabel) ref.posEl.textContent = opts.posLabel;

    const info = AGENTS[opts.agent];
    if (ref.logoEl.getAttribute('src') !== info.logoUrl) {
      ref.logoEl.src = info.logoUrl;
      ref.logoEl.alt = info.name;
    }
    if (ref.nameEl.textContent !== opts.nickname) ref.nameEl.textContent = opts.nickname;

    const ptsLabel =
      typeof opts.score === 'number' && Number.isFinite(opts.score)
        ? `${formatNumber(opts.score)} pts`
        : '';
    if (ref.livePtsEl.textContent !== ptsLabel) ref.livePtsEl.textContent = ptsLabel;

    const cellIdx = worldToGridCellIndex(opts.x, opts.y);
    if (ref.activeCellIdx !== cellIdx) {
      if (ref.activeCellIdx >= 0) {
        ref.gridCells[ref.activeCellIdx].classList.remove('active');
      }
      ref.gridCells[cellIdx].classList.add('active');
      ref.activeCellIdx = cellIdx;
    }

    const pct = clamp((opts.z / track.length_z) * 100, 0, 100);
    const pctStr = `${pct.toFixed(1)}%`;
    ref.barFillEl.style.width = pctStr;
    ref.barPlaneEl.style.left = pctStr;

    const label = `${Math.round(pct)}%`;
    if (ref.pctEl.textContent !== label) ref.pctEl.textContent = label;
  }

  function handleLivePlanes(planes: LivePlane[]): void {
    if (destroyed) return;
    const seen = new Set<string>();

    for (const p of planes) {
      seen.add(p.playerId);
      const existing = liveMap.get(p.playerId);
      if (existing) {
        existing.plane = p;
      } else {
        liveMap.set(p.playerId, {
          plane: p,
          displayZ: p.z,
          displayX: p.x,
          displayY: p.y,
        });
      }
    }

    for (const id of liveMap.keys()) {
      if (!seen.has(id)) {
        liveMap.delete(id);
      }
    }

    if (liveMap.size > 0) {
      const countText =
        liveMap.size === 1 ? '1 aktivan pilot' : `${liveMap.size} aktivnih pilota`;
      trackModePill.className = 'scr-feed-mode live';
      trackModePill.textContent = `● UŽIVO · ${countText.toUpperCase()}`;
      feedEmptyCallout.style.display = 'none';
    } else {
      trackModePill.className = 'scr-feed-mode idle';
      trackModePill.textContent = 'ČEKANJE PILOTA';
      feedEmptyCallout.style.display = 'flex';
      feedOverflowEl.style.display = 'none';
    }
  }

  let lastAnimTs = performance.now();
  const sortedBuffer: InterpolatedPlane[] = [];

  function animate(now: number): void {
    if (destroyed) return;
    const dtSec = Math.min(0.1, Math.max(0.001, (now - lastAnimTs) / 1000));
    lastAnimTs = now;
    const lerp = Math.min(1, dtSec * 8);

    if (liveMap.size > 0) {
      sortedBuffer.length = 0;

      for (const item of liveMap.values()) {
        // Snap immediately if player restarted near z = 0
        if (item.plane.z + 100 < item.displayZ) {
          item.displayZ = item.plane.z;
          item.displayX = item.plane.x;
          item.displayY = item.plane.y;
        } else {
          item.displayZ += (item.plane.z - item.displayZ) * lerp;
          item.displayX += (item.plane.x - item.displayX) * lerp;
          item.displayY += (item.plane.y - item.displayY) * lerp;
        }
        sortedBuffer.push(item);
      }

      // Sort live racers by progress descending (closest to CILJ is P1)
      sortedBuffer.sort((a, b) => b.displayZ - a.displayZ);

      const visibleCount = Math.min(MAX_STANDINGS_ROWS, sortedBuffer.length);
      for (let i = 0; i < MAX_STANDINGS_ROWS; i++) {
        const ref = standingsRows[i];
        if (i < visibleCount) {
          const item = sortedBuffer[i];
          const posClass = i === 0 ? 'pos-1' : i === 1 ? 'pos-2' : i === 2 ? 'pos-3' : '';
          updateStandingsRow(ref, {
            posLabel: `P${i + 1}`,
            posClass,
            nickname: item.plane.nickname,
            agent: item.plane.agent,
            score: item.plane.score,
            z: item.displayZ,
            x: item.displayX,
            y: item.displayY,
          });
        } else {
          ref.row.style.display = 'none';
        }
      }

      const hiddenCount = sortedBuffer.length - visibleCount;
      if (hiddenCount > 0) {
        feedOverflowEl.style.display = 'block';
        feedOverflowEl.textContent = `+${hiddenCount} ${hiddenCount === 1 ? 'pilot' : 'pilota'} još leti na stazi`;
      } else {
        feedOverflowEl.style.display = 'none';
      }
    } else {
      for (let i = 0; i < MAX_STANDINGS_ROWS; i++) {
        standingsRows[i].row.style.display = 'none';
      }
      feedOverflowEl.style.display = 'none';
    }

    rafId = requestAnimationFrame(animate);
  }
  rafId = requestAnimationFrame(animate);

  // ---- SUBSCRIPTIONS + LONG-RUN STABILITY ----
  void getLeaderboard(10)
    .then((top) => {
      if (!destroyed && !initializedBoard) renderLeaderboard(top);
    })
    .catch(() => {});

  const unsubBoard = subscribeLeaderboard((top) => renderLeaderboard(top));
  const unsubPlanes = subscribeLivePlanes((planes) => handleLivePlanes(planes));

  // Periodic safety refresh in case realtime drops over multi-hour booth sessions
  const pollTimer = window.setInterval(() => {
    void getLeaderboard(10)
      .then((top) => {
        if (!destroyed && JSON.stringify(top) !== JSON.stringify(latestTop)) {
          renderLeaderboard(top);
        }
      })
      .catch(() => {});
  }, HEALTH_POLL_MS);

  // Fullscreen shortcut on 'F'
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'f' || e.key === 'F') {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen().catch(() => {});
      } else {
        void document.exitFullscreen().catch(() => {});
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);

  return () => {
    destroyed = true;
    cancelAnimationFrame(rafId);
    unsubBoard();
    unsubPlanes();
    window.clearInterval(pollTimer);
    if (celebrationTimer !== null) window.clearTimeout(celebrationTimer);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', fit);
    window.clearInterval(clockTimer);
    liveMap.clear();
    root.innerHTML = '';
  };
}
