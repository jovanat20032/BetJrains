import QRCode from 'qrcode';
import type { Ghost, LeaderboardEntry, LivePlane } from '../../shared/types.ts';
import { CELL_SIZE } from '../../shared/constants.ts';
import { positionAt } from '../../shared/scoring/index.ts';
import {
  USING_MOCK_API,
  getLeaderboard,
  getRunGhost,
  subscribeLeaderboard,
  subscribeLivePlanes,
} from '../api/index.ts';
import { currentTrack } from '../api/tracks.ts';
import { AGENTS } from '../app/adapters.ts';
import { formatPoints } from '../app/format.ts';
import './screen.css';

interface InterpolatedPlane {
  plane: LivePlane;
  displayZ: number;
  displayX: number;
  displayY: number;
  el: HTMLDivElement;
}

const TOP10_DISPLAY_MS = 4000;
const STAGE_W = 1920;
const STAGE_H = 1080;
const TICK_EVERY_M = 500;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

/** 27429 -> "27 429" (narrow no-break space as thousands separator). */
function formatNumber(n: number): string {
  return String(Math.round(Number.isFinite(n) ? n : 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
}

function formatMeters(m: number): string {
  return `${formatNumber(m)} m`;
}
const HEALTH_POLL_MS = 30_000;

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

  // Idle best-run ghost replay state
  let replayGhost: Ghost | null = null;
  let replayRunId: string | null = null;
  let replayStartedAt = performance.now();
  let replayMarkerEl: HTMLDivElement | null = null;

  // Live interpolated planes map (playerId -> display state)
  const liveMap = new Map<string, InterpolatedPlane>();

  // ---- Fixed 1920x1080 stage, scaled to fit and centred ----
  root.innerHTML = '';
  const viewport = document.createElement('div');
  viewport.className = 'scr-viewport';
  const booth = document.createElement('div');
  booth.className = 'scr-stage';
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

  // ---- Left: Top 10 ----
  const board = el('section', 'scr-board');
  const boardHead = el('div', 'scr-panel-head');
  boardHead.innerHTML = `<h2 class="scr-panel-title">Top 10</h2><span class="scr-panel-meta">najbolja vožnja po igraču</span>`;
  const boardCols = el('div', 'scr-board-cols');
  boardCols.innerHTML = `<span>#</span><span></span><span>Pilot</span><span>Tokeni</span><span>Poeni</span>`;
  const lbList = el('div', 'scr-rows');
  board.append(boardHead, boardCols, lbList);

  // ---- Right: live track + call to action ----
  const right = el('div', 'scr-right');

  const trackPanel = el('section', 'scr-track');
  const trackHead = el('div', 'scr-panel-head');
  const trackTitle = el('h2', 'scr-panel-title');
  trackTitle.textContent = 'Staza uživo';
  const trackMeta = el('span', 'scr-panel-meta');
  trackMeta.textContent = 'Čekamo pilote';
  trackHead.append(trackTitle, trackMeta);

  const map = el('div', 'scr-map');
  const mapInner = el('div', 'scr-map-inner');
  for (const label of ['Levo', 'Sredina', 'Desno']) {
    const lane = el('div', 'scr-lane');
    const l = el('span', 'scr-lane-label');
    l.textContent = label;
    lane.appendChild(l);
    mapInner.appendChild(lane);
  }
  const addTick = (z: number, label: string, cls = ''): void => {
    const t = el('div', `scr-tick${cls}`);
    t.style.left = `${(z / track.length_z) * 100}%`;
    const span = el('span');
    span.textContent = label;
    t.appendChild(span);
    mapInner.appendChild(t);
  };
  addTick(0, 'START', ' is-start');
  for (let z = TICK_EVERY_M; z < track.length_z - TICK_EVERY_M / 3; z += TICK_EVERY_M) addTick(z, formatMeters(z));
  addTick(track.length_z, 'CILJ', ' is-finish');

  const planesLayer = el('div', 'scr-planes');
  mapInner.appendChild(planesLayer);

  const replayTag = el('div', 'scr-replay-tag');
  const idleBanner = el('div', 'scr-map-message');
  idleBanner.innerHTML = `<div class="scr-map-message-inner"><strong>Staza je slobodna</strong><span>Skeniraj QR kod i budi prvi u vazduhu.</span></div>`;
  map.append(mapInner, replayTag, idleBanner);
  trackPanel.append(trackHead, map);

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

  // Crisp QR (rendered at 2x, shown at 200 px)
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

    const scoreEl = el('div', 'scr-celebrate-points');
    scoreEl.textContent = `${formatPoints(entry.points)} · ${entry.coins} ${entry.coins === 1 ? 'token' : 'tokena'}`;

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
  function ensureBestRunGhost(top: LeaderboardEntry[]): void {
    const leader = top[0];
    if (!leader) {
      replayGhost = null;
      replayRunId = null;
      return;
    }
    if (leader.runId === replayRunId) return;
    replayRunId = leader.runId;
    void getRunGhost(leader.runId)
      .then((g) => {
        if (destroyed || replayRunId !== leader.runId) return;
        replayGhost = g;
        replayStartedAt = performance.now();
      })
      .catch(() => {
        // Non-fatal; idle screen falls back to message
      });
  }

  function renderLeaderboard(entries: LeaderboardEntry[]): void {
    if (destroyed) return;
    const top10 = entries.slice(0, 10);
    latestTop = top10;
    ensureBestRunGhost(top10);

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

    // Always 10 rows, so the table keeps its rhythm with an empty or short board.
    lbList.innerHTML = '';
    for (let i = 0; i < 10; i++) {
      const entry = top10[i];
      const rank = i + 1;
      const row = el('div', `scr-row${rank <= 3 ? ` rank-${rank}` : ''}${rank === 1 && entry ? ' is-first' : ''}`);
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
      if (entry.crashed) {
        const tag = el('span', 'scr-crash-tag');
        tag.textContent = 'pao';
        agent.appendChild(tag);
      }
      who.append(nick, agent);

      const tokens = el('span', 'scr-tokens');
      tokens.textContent = String(entry.coins);

      const points = el('span', 'scr-points');
      points.textContent = formatNumber(entry.points);

      row.append(rankSpan, logo, who, tokens, points);
      lbList.appendChild(row);
    }

    processCelebrationQueue();
  }

  // ---- LIVE PLANES & SMOOTH INTERPOLATION ----
  function createPlaneMarker(nickname: string, agentId: LivePlane['agent'], isReplay = false): HTMLDivElement {
    const marker = el('div', `scr-plane${isReplay ? ' is-replay' : ''}`);
    const info = AGENTS[agentId];
    const img = document.createElement('img');
    img.className = 'scr-plane-dot';
    img.src = info.logoUrl;
    img.alt = info.name;
    const label = el('span', 'scr-plane-name');
    const name = el('span', 'scr-plane-nick');
    name.textContent = nickname;
    const points = el('span', 'scr-plane-points');
    label.append(name, points);
    marker.append(img, label);
    return marker;
  }

  function setMarkerScore(marker: HTMLDivElement, score: number | undefined): void {
    const pts = marker.querySelector('.scr-plane-points') as HTMLSpanElement | null;
    if (!pts) return;
    const text = typeof score === 'number' ? formatNumber(score) : '';
    if (pts.textContent !== text) pts.textContent = text;
  }

  /** z -> left (start..finish); column x -> lane band; level y nudges within the band. */
  function applyMarkerPos(marker: HTMLDivElement, z: number, x: number, y: number): void {
    const pctX = Math.min(100, Math.max(0, (z / track.length_z) * 100));
    const lane = Math.min(2, Math.max(0, x / CELL_SIZE + 1)); // 0 = left .. 2 = right (fractional mid-move)
    const level = Math.min(1, Math.max(-1, y / CELL_SIZE)); // -1 bottom .. +1 top
    const pctY = ((lane + 0.5) / 3) * 100 - level * (100 / 3) * 0.22;
    marker.style.left = `${pctX.toFixed(2)}%`;
    marker.style.top = `${pctY.toFixed(2)}%`;
  }

  function setMapState(state: 'live' | 'replay' | 'idle'): void {
    idleBanner.style.display = state === 'idle' ? 'grid' : 'none';
    replayTag.style.display = state === 'replay' ? 'flex' : 'none';
    if (state === 'live') {
      const n = liveMap.size;
      trackMeta.textContent = `${n} ${n === 1 ? 'pilot' : 'pilota'} u vazduhu`;
    } else if (state === 'replay' && replayGhost) {
      trackMeta.textContent = 'Ponavljanje najbolje vožnje';
      replayTag.innerHTML = '';
      const b = el('b');
      b.textContent = 'Replay #1';
      const t = el('span');
      t.textContent = `${replayGhost.nickname} · ${formatPoints(replayGhost.points)}`;
      replayTag.append(b, t);
    } else {
      trackMeta.textContent = 'Čekamo pilote';
    }
  }

  function handleLivePlanes(planes: LivePlane[]): void {
    if (destroyed) return;
    const seen = new Set<string>();

    for (const p of planes) {
      seen.add(p.playerId);
      const existing = liveMap.get(p.playerId);
      if (existing) {
        existing.plane = p;
        const nameEl = existing.el.querySelector('.scr-plane-nick');
        if (nameEl && nameEl.textContent !== p.nickname) nameEl.textContent = p.nickname;
        setMarkerScore(existing.el, p.score);
      } else {
        const marker = createPlaneMarker(p.nickname, p.agent, false);
        planesLayer.appendChild(marker);
        applyMarkerPos(marker, p.z, p.x, p.y);
        setMarkerScore(marker, p.score);
        liveMap.set(p.playerId, {
          plane: p,
          displayZ: p.z,
          displayX: p.x,
          displayY: p.y,
          el: marker,
        });
      }
    }

    for (const [id, entry] of liveMap) {
      if (!seen.has(id)) {
        entry.el.remove();
        liveMap.delete(id);
      }
    }

    if (liveMap.size > 0) {
      if (replayMarkerEl) {
        replayMarkerEl.remove();
        replayMarkerEl = null;
      }
      setMapState('live');
    } else {
      setMapState(replayGhost ? 'replay' : 'idle');
    }
  }

  let lastAnimTs = performance.now();
  function animate(now: number): void {
    if (destroyed) return;
    const dtSec = Math.min(0.1, Math.max(0.001, (now - lastAnimTs) / 1000));
    lastAnimTs = now;
    const lerp = Math.min(1, dtSec * 8);

    if (liveMap.size > 0) {
      for (const item of liveMap.values()) {
        // Snap if player restarted at z near 0
        if (item.plane.z + 100 < item.displayZ) {
          item.displayZ = item.plane.z;
          item.displayX = item.plane.x;
          item.displayY = item.plane.y;
        } else {
          item.displayZ += (item.plane.z - item.displayZ) * lerp;
          item.displayX += (item.plane.x - item.displayX) * lerp;
          item.displayY += (item.plane.y - item.displayY) * lerp;
        }
        applyMarkerPos(item.el, item.displayZ, item.displayX, item.displayY);
      }
    } else if (replayGhost && replayGhost.timeMs > 0) {
      if (!replayMarkerEl) {
        replayMarkerEl = createPlaneMarker(replayGhost.nickname, replayGhost.agent, true);
        planesLayer.appendChild(replayMarkerEl);
        setMapState('replay');
      }
      const elapsed = (now - replayStartedAt) % (replayGhost.timeMs + 1500);
      const sampleT = Math.min(replayGhost.timeMs, elapsed);
      const pos = positionAt(replayGhost.path, sampleT);
      applyMarkerPos(replayMarkerEl, pos.z, pos.x, pos.y);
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
