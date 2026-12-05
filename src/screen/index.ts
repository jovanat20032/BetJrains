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
import { formatSeconds } from '../app/format.ts';

interface InterpolatedPlane {
  plane: LivePlane;
  displayZ: number;
  displayX: number;
  displayY: number;
  el: HTMLDivElement;
}

const TOP10_DISPLAY_MS = 4000;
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

  // Build 1920x1080 booth layout
  root.innerHTML = '';
  const booth = document.createElement('div');
  booth.className = 'booth-root';

  // ---- LEFT: TOP 10 LEADERBOARD (~40%) ----
  const left = document.createElement('section');
  left.className = 'booth-left';

  const header = document.createElement('div');
  header.className = 'booth-header';
  header.innerHTML = `
    <h1 class="booth-title"><span class="brand-dot" style="width:18px;height:18px"></span>BetJrains Top 10</h1>
    <span class="booth-status-pill">${USING_MOCK_API ? 'MOCK LIVE' : 'UŽIVO'}</span>
  `;

  const lbHead = document.createElement('div');
  lbHead.className = 'booth-lb-head';
  lbHead.innerHTML = `
    <span>#</span>
    <span>Pilot</span>
    <span>Nadimak</span>
    <span style="text-align:right">Tokeni</span>
    <span style="text-align:right">Rezultat</span>
  `;

  const lbList = document.createElement('div');
  lbList.className = 'booth-lb-list';

  left.append(header, lbHead, lbList);

  // ---- RIGHT: LIVE TRACK (~60%) + QR CODE ----
  const right = document.createElement('section');
  right.className = 'booth-right';

  const trackHeader = document.createElement('div');
  trackHeader.className = 'booth-track-header';
  const trackTitle = document.createElement('h2');
  trackTitle.className = 'booth-track-title';
  trackTitle.textContent = 'Staza uživo';
  const trackMeta = document.createElement('span');
  trackMeta.className = 'booth-track-meta';
  trackMeta.textContent = '0 aktivnih pilota';
  trackHeader.append(trackTitle, trackMeta);

  const trackStage = document.createElement('div');
  trackStage.className = 'booth-track-stage';
  trackStage.innerHTML = `
    <div class="track-lanes">
      <div class="track-lane-line"></div>
      <div class="track-lane-line"></div>
      <div class="track-lane-line"></div>
      <div class="track-lane-line"></div>
    </div>
    <div class="track-endpoint start"></div>
    <div class="track-endpoint finish"></div>
    <span class="track-endpoint-label start">START</span>
    <span class="track-endpoint-label finish">CILJ</span>
  `;

  const idleBanner = document.createElement('div');
  idleBanner.className = 'track-idle-banner';
  idleBanner.textContent = 'Budi prvi na stazi!';

  const planesLayer = document.createElement('div');
  planesLayer.className = 'live-planes-layer';
  trackStage.append(idleBanner, planesLayer);

  const footer = document.createElement('div');
  footer.className = 'booth-footer';

  const footerInfo = document.createElement('div');
  footerInfo.className = 'booth-footer-info';
  footerInfo.innerHTML = `
    <strong>Trkaj se protiv najboljih na sajmu</strong>
    <span>Skeniraj QR kod telefonom, izaberi AI agenta i JetBrains stazu, skupi tokene i uđi u Top 10!</span>
    <span style="font-size:13px;color:var(--text-muted)">Pritisni <kbd>F</kbd> za pun ekran</span>
  `;

  const qrCard = document.createElement('div');
  qrCard.className = 'booth-qr-card';
  const qrCanvas = document.createElement('canvas');
  qrCanvas.className = 'booth-qr-canvas';
  const qrText = document.createElement('div');
  qrText.className = 'booth-qr-text';
  const qrCta = document.createElement('div');
  qrCta.className = 'booth-qr-cta';
  qrCta.textContent = 'Skeniraj i leti';
  const qrUrlEl = document.createElement('div');
  qrUrlEl.className = 'booth-qr-sub';
  qrUrlEl.textContent = publicUrl.replace(/^https?:\/\//, '');
  qrText.append(qrCta, qrUrlEl);
  qrCard.append(qrCanvas, qrText);

  footer.append(footerInfo, qrCard);
  right.append(trackHeader, trackStage, footer);

  // ---- TOP 10 CELEBRATION OVERLAY ----
  const overlay = document.createElement('div');
  overlay.className = 'top10-overlay';

  booth.append(left, right, overlay);
  root.appendChild(booth);

  // Render crisp >= 256px QR code
  void QRCode.toCanvas(qrCanvas, publicUrl, {
    width: 256,
    margin: 1,
    color: { dark: '#0b0d14', light: '#ffffff' },
  }).catch((err) => console.warn('[screen] QR render failed:', err));

  // ---- CELEBRATION QUEUE ----
  function processCelebrationQueue(): void {
    if (destroyed || showingCelebration || celebrationQueue.length === 0) return;
    const entry = celebrationQueue.shift()!;
    showingCelebration = true;

    const agentInfo = AGENTS[entry.agent];
    overlay.innerHTML = '';

    const kicker = document.createElement('div');
    kicker.className = 'top10-kicker';
    kicker.textContent = 'Novi ulazak u TOP 10!';

    const rankEl = document.createElement('div');
    rankEl.className = 'top10-rank';
    rankEl.textContent = `#${entry.rank}`;

    const playerEl = document.createElement('div');
    playerEl.className = 'top10-player';
    const img = document.createElement('img');
    img.src = agentInfo.logoUrl;
    img.alt = agentInfo.name;
    const nickEl = document.createElement('span');
    nickEl.textContent = entry.nickname;
    playerEl.append(img, nickEl);

    const scoreEl = document.createElement('div');
    scoreEl.className = 'top10-score';
    scoreEl.textContent = `${formatSeconds(entry.scoreMs)} · 🪙 ${entry.coins}`;

    overlay.append(kicker, rankEl, playerEl, scoreEl);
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

    lbList.innerHTML = '';
    if (top10.length === 0) {
      const empty = document.createElement('div');
      empty.style.padding = '32px 14px';
      empty.style.color = 'var(--text-secondary)';
      empty.style.fontSize = '20px';
      empty.textContent = 'Još nema rezultata — skeniraj QR kod i budi prvi!';
      lbList.appendChild(empty);
      return;
    }

    for (const entry of top10) {
      const row = document.createElement('div');
      const rankClass = entry.rank <= 3 ? ` rank-${entry.rank}` : '';
      const hlClass = changedPlayers.has(entry.playerId) ? ' row-highlight' : '';
      row.className = `booth-lb-row${rankClass}${hlClass}`;

      const rankSpan = document.createElement('span');
      rankSpan.className = 'lb-rank';
      rankSpan.textContent = `#${entry.rank}`;

      const agentInfo = AGENTS[entry.agent];
      const logo = document.createElement('img');
      logo.className = 'agent-logo-sm';
      logo.src = agentInfo.logoUrl;
      logo.alt = agentInfo.name;

      const nickSpan = document.createElement('span');
      nickSpan.className = 'lb-nick';
      nickSpan.textContent = entry.nickname;

      const coinsSpan = document.createElement('span');
      coinsSpan.className = 'lb-coins';
      coinsSpan.textContent = `🪙 ${entry.coins}`;

      const scoreSpan = document.createElement('span');
      scoreSpan.className = 'lb-score';
      scoreSpan.textContent = formatSeconds(entry.scoreMs);

      row.append(rankSpan, logo, nickSpan, coinsSpan, scoreSpan);
      lbList.appendChild(row);
    }

    processCelebrationQueue();
  }

  // ---- LIVE PLANES & SMOOTH INTERPOLATION ----
  function createPlaneMarker(nickname: string, agentId: LivePlane['agent'], isReplay = false): HTMLDivElement {
    const el = document.createElement('div');
    el.className = `live-plane-marker${isReplay ? ' replay' : ''}`;
    const info = AGENTS[agentId];
    const img = document.createElement('img');
    img.className = 'agent-logo-sm';
    img.src = info.logoUrl;
    img.alt = info.name;
    const label = document.createElement('span');
    label.className = 'live-plane-name';
    label.textContent = nickname;
    el.append(img, label);
    return el;
  }

  function applyMarkerPos(el: HTMLDivElement, z: number, x: number, y: number): void {
    const pctX = Math.min(100, Math.max(0, (z / track.length_z) * 100));
    // Map lateral x (-CELL_SIZE..+CELL_SIZE) & vertical y (-CELL_SIZE..+CELL_SIZE) nicely into track height
    const normLane = (x / (CELL_SIZE * 2) + 0.5) * 0.72 + (0.5 - y / (CELL_SIZE * 2)) * 0.28;
    const pctY = Math.min(90, Math.max(10, normLane * 100));
    el.style.left = `${pctX.toFixed(2)}%`;
    el.style.top = `${pctY.toFixed(2)}%`;
  }

  function handleLivePlanes(planes: LivePlane[]): void {
    if (destroyed) return;
    const seen = new Set<string>();

    for (const p of planes) {
      seen.add(p.playerId);
      const existing = liveMap.get(p.playerId);
      if (existing) {
        existing.plane = p;
        const nameEl = existing.el.querySelector('.live-plane-name');
        if (nameEl && nameEl.textContent !== p.nickname) nameEl.textContent = p.nickname;
      } else {
        const el = createPlaneMarker(p.nickname, p.agent, false);
        planesLayer.appendChild(el);
        applyMarkerPos(el, p.z, p.x, p.y);
        liveMap.set(p.playerId, {
          plane: p,
          displayZ: p.z,
          displayX: p.x,
          displayY: p.y,
          el,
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
      trackMeta.textContent = `${liveMap.size} ${liveMap.size === 1 ? 'aktivan pilot' : 'aktivnih pilota'}`;
      idleBanner.style.display = 'none';
      if (replayMarkerEl) {
        replayMarkerEl.remove();
        replayMarkerEl = null;
      }
    } else {
      trackMeta.textContent = replayGhost
        ? `Ponavljanje #1 vožnje (${replayGhost.nickname})`
        : 'Čekanje pilota';
      idleBanner.style.display = 'block';
      idleBanner.textContent = replayGhost
        ? `Ponavljanje najbolje vožnje: ${replayGhost.nickname} (${formatSeconds(replayGhost.scoreMs)})`
        : 'Budi prvi na stazi!';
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
        replayMarkerEl = createPlaneMarker(`★ ${replayGhost.nickname}`, replayGhost.agent, true);
        planesLayer.appendChild(replayMarkerEl);
        idleBanner.style.display = 'block';
        idleBanner.textContent = `Ponavljanje najbolje vožnje: ${replayGhost.nickname} (${formatSeconds(replayGhost.scoreMs)})`;
        trackMeta.textContent = `Ponavljanje #1 vožnje (${replayGhost.nickname})`;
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
    liveMap.clear();
    root.innerHTML = '';
  };
}
