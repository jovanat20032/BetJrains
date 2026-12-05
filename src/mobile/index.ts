import type {
  AgentId,
  Player,
  RaceResult,
  RunStart,
  RunSubmitResult,
  ThemeId,
  TrackData,
} from '../../shared/types.ts';
import {
  ApiError,
  registerPlayer,
  sendLiveFinish,
  sendLivePosition,
  startRun,
  submitRun,
} from '../api/index.ts';
import { currentTrack } from '../api/tracks.ts';
import {
  AGENTS,
  AVAILABLE_THEMES,
  THEMES,
  createHudAdapter,
  createTouchControlsAdapter,
  startRaceAdapter,
} from '../app/adapters.ts';
import {
  formatPoints,
  formatSeconds,
  loadSavedProfile,
  nicknameErrorMessage,
  saveLastTheme,
  savePlayerProfile,
  validateNicknameInput,
} from '../app/format.ts';
import {
  enqueuePendingRun,
  onPendingRunSynced,
  startOfflineSyncLoop,
} from './offlineQueue.ts';

type MobileStep = 'mode' | 'nickname' | 'agent' | 'theme' | 'race' | 'result';

/** single = existing solo race vs ghost; vs-agent = local AI plane on the same track (DEC-012). */
type GameMode = 'single' | 'vs-agent';

const VS_AGENT_OPPONENT = { nickname: 'Junie', agent: 'junie' } as const;

interface ResultViewState {
  raceResult: RaceResult;
  ticket: string | null;
  submitResult: RunSubmitResult | null;
  submitting: boolean;
  offlineQueued: boolean;
  offlineNoTicket: boolean;
  errorMessage: string | null;
}

const AGENT_ORDER: AgentId[] = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'];

let cachedTrack: TrackData | null = null;
function getCachedTrack(): TrackData {
  if (!cachedTrack) cachedTrack = currentTrack();
  return cachedTrack;
}

function tryLockPortrait(): void {
  try {
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orient && typeof orient.lock === 'function') {
      void orient.lock('portrait').catch(() => {});
    }
  } catch {
    // Not supported on all mobile browsers (e.g. iOS Safari)
  }
}

export function mountMobile(root: HTMLElement): () => void {
  document.body.classList.add('mobile-active');
  tryLockPortrait();

  const saved = loadSavedProfile();
  let player: Player | null =
    saved.id && saved.nickname && saved.agent
      ? { id: saved.id, nickname: saved.nickname, agent: saved.agent }
      : null;

  let draftNickname = saved.nickname ?? '';
  let selectedAgent: AgentId = saved.agent ?? 'claude-code';
  let selectedTheme: ThemeId =
    saved.theme && THEMES[saved.theme] ? saved.theme : (AVAILABLE_THEMES[0]?.id ?? 'pycharm');

  let step: MobileStep = 'mode';
  let gameMode: GameMode = 'single';
  let multiplayerOpen = false;
  let resultState: ResultViewState | null = null;
  let activeRaceCleanup: (() => void) | null = null;
  let destroyed = false;

  // Persistent landscape orientation guard
  const orientationOverlay = document.createElement('div');
  orientationOverlay.className = 'orientation-overlay';
  orientationOverlay.innerHTML = `
    <div class="rotate-icon">📱</div>
    <h2>Okreni telefon uspravno</h2>
    <p>BetJrains se igra u uspravnom položaju sa oba palca.</p>
  `;

  const container = document.createElement('div');
  container.style.width = '100%';
  container.style.minHeight = '100dvh';

  root.innerHTML = '';
  root.append(container, orientationOverlay);

  // Sync offline queued results back into active Result screen if matching ticket finishes
  const stopSyncLoop = startOfflineSyncLoop();
  const unsubSync = onPendingRunSynced((ticket, res) => {
    if (step === 'result' && resultState && resultState.ticket === ticket) {
      resultState = {
        ...resultState,
        submitResult: res,
        submitting: false,
        offlineQueued: false,
        errorMessage: null,
      };
      render();
    }
  });

  function cleanupRace(): void {
    if (activeRaceCleanup) {
      const fn = activeRaceCleanup;
      activeRaceCleanup = null;
      fn();
    }
  }

  function go(next: MobileStep): void {
    if (destroyed) return;
    if (step === 'race' && next !== 'race') cleanupRace();
    step = next;
    render();
  }

  function renderHeader(activeIdx: number): HTMLElement {
    const header = document.createElement('header');
    header.className = 'mobile-header';

    const brand = document.createElement('div');
    brand.className = 'brand-mark';
    brand.innerHTML = '<span class="brand-dot"></span><span>BetJrains</span>';

    const pills = document.createElement('div');
    pills.className = 'step-pills';
    for (let i = 0; i < 3; i++) {
      const pill = document.createElement('span');
      pill.className = `step-pill${i === activeIdx ? ' active' : i < activeIdx ? ' done' : ''}`;
      pills.appendChild(pill);
    }

    header.append(brand, pills);
    return header;
  }

  function renderPlayerChip(showChangeAgent: boolean): HTMLElement | null {
    if (!player) return null;
    const bar = document.createElement('div');
    bar.className = 'player-chip-bar';

    const info = document.createElement('div');
    info.className = 'player-chip-info';
    const agentInfo = AGENTS[player.agent];
    const img = document.createElement('img');
    img.className = 'agent-logo-sm';
    img.src = agentInfo.logoUrl;
    img.alt = agentInfo.name;
    const name = document.createElement('span');
    name.className = 'player-chip-name';
    name.textContent = player.nickname;
    info.append(img, name);

    const actions = document.createElement('div');
    actions.className = 'player-chip-actions';

    const editNickBtn = document.createElement('button');
    editNickBtn.type = 'button';
    editNickBtn.className = 'link-btn';
    editNickBtn.textContent = 'Nadimak';
    editNickBtn.addEventListener('click', () => {
      draftNickname = player?.nickname ?? draftNickname;
      go('nickname');
    });
    actions.appendChild(editNickBtn);

    if (showChangeAgent) {
      const editAgentBtn = document.createElement('button');
      editAgentBtn.type = 'button';
      editAgentBtn.className = 'link-btn';
      editAgentBtn.textContent = 'Agent';
      editAgentBtn.addEventListener('click', () => go('agent'));
      actions.appendChild(editAgentBtn);
    }

    bar.append(info, actions);
    return bar;
  }

  // ---------------- 0. GAME MODE SCREEN ----------------
  function renderModeScreen(): HTMLElement {
    const shell = document.createElement('div');
    shell.className = 'mobile-shell';
    const header = document.createElement('header');
    header.className = 'mobile-header';
    header.innerHTML = `<div class="brand-mark"><span class="brand-dot"></span><span>BetJrains</span></div>`;
    shell.appendChild(header);

    const chip = renderPlayerChip(true);
    if (chip) shell.appendChild(chip);

    const screen = document.createElement('section');
    screen.className = 'mobile-screen';

    const heading = document.createElement('div');
    heading.innerHTML = multiplayerOpen
      ? `<h1 class="screen-title">Multiplayer</h1>
         <p class="screen-subtitle">Dva aviona na istoj stazi. U polje u kom je jedan, drugi ne može da uleti.</p>`
      : `<h1 class="screen-title">Izaberi mod</h1>
         <p class="screen-subtitle">Leti sam protiv duha ili se trkaj sa protivnikom.</p>`;

    const list = document.createElement('div');
    list.className = 'mode-list';

    const addCard = (
      icon: string,
      title: string,
      desc: string,
      onPick: (() => void) | null,
      badge?: string,
    ): void => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `mode-card${onPick ? '' : ' disabled'}`;
      card.disabled = !onPick;
      card.innerHTML = `
        <span class="mode-card-icon">${icon}</span>
        <span class="mode-card-text">
          <span class="mode-card-title">${title}${badge ? ` <span class="mode-card-badge">${badge}</span>` : ''}</span>
          <span class="mode-card-desc">${desc}</span>
        </span>
      `;
      if (onPick) card.addEventListener('click', onPick);
      list.appendChild(card);
    };

    const startWith = (mode: GameMode): void => {
      gameMode = mode;
      multiplayerOpen = false;
      go(player ? 'theme' : 'nickname');
    };

    if (!multiplayerOpen) {
      addCard('✈️', 'Single player', 'Klasična trka protiv duha najboljeg igrača.', () => startWith('single'));
      addCard('⚔️', 'Multiplayer', 'Protiv AI agenta ili drugog igrača.', () => {
        multiplayerOpen = true;
        render();
      });
    } else {
      addCard(
        '🤖',
        'Protiv agenta',
        `${VS_AGENT_OPPONENT.nickname} leti pored tebe. Na tabelu ide samo tvoj rezultat.`,
        () => startWith('vs-agent'),
      );
      addCard('👥', 'Protiv igrača', 'Trka sa drugim igračem u sobi.', null, 'uskoro');
    }

    screen.append(heading, list);

    if (multiplayerOpen) {
      const spacer = document.createElement('div');
      spacer.className = 'spacer';
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'btn-secondary';
      backBtn.textContent = '← Nazad';
      backBtn.addEventListener('click', () => {
        multiplayerOpen = false;
        render();
      });
      screen.append(spacer, backBtn);
    }

    shell.appendChild(screen);
    return shell;
  }

  // ---------------- 1. NICKNAME SCREEN ----------------
  function renderNicknameScreen(): HTMLElement {
    const shell = document.createElement('div');
    shell.className = 'mobile-shell';
    shell.appendChild(renderHeader(0));

    const screen = document.createElement('section');
    screen.className = 'mobile-screen';

    const heading = document.createElement('div');
    heading.innerHTML = `
      <h1 class="screen-title">Unesi nadimak</h1>
      <p class="screen-subtitle">Prikazuje se na velikom ekranu i tabeli rezultata.</p>
    `;

    const group = document.createElement('div');
    group.className = 'input-group';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'text-input';
    input.placeholder = 'npr. Pilot99';
    input.maxLength = 16;
    input.setAttribute('autocomplete', 'nickname');
    input.value = draftNickname;

    const hintRow = document.createElement('div');
    hintRow.className = 'input-hint-row';
    const msgEl = document.createElement('span');
    const countEl = document.createElement('span');
    countEl.className = 'char-count';
    hintRow.append(msgEl, countEl);
    group.append(input, hintRow);

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'btn-primary';
    nextBtn.textContent = 'Dalje';

    const updateValidation = (showEmptyError = false) => {
      const trimmed = input.value.trim();
      countEl.textContent = `${[...trimmed].length}/16`;
      const check = validateNicknameInput(input.value);
      if (check.ok) {
        input.classList.remove('invalid');
        msgEl.className = 'input-ok';
        msgEl.textContent = 'Nadimak je slobodan za poletanje';
        nextBtn.disabled = false;
      } else {
        const shouldShow = showEmptyError || input.value.length > 0;
        input.classList.toggle('invalid', shouldShow);
        msgEl.className = 'input-error';
        msgEl.textContent = shouldShow ? nicknameErrorMessage(check.reason) : '';
        nextBtn.disabled = true;
      }
    };

    const submitNick = async () => {
      const check = validateNicknameInput(input.value);
      if (!check.ok) {
        updateValidation(true);
        return;
      }
      draftNickname = check.nickname;
      // If returning player just edited nickname, sync immediately and return to theme screen
      if (player) {
        nextBtn.disabled = true;
        nextBtn.textContent = 'Čuvanje...';
        try {
          player = await registerPlayer(draftNickname, player.agent, player.id);
          savePlayerProfile(player);
          go('theme');
          return;
        } catch (err) {
          msgEl.className = 'input-error';
          msgEl.textContent =
            err instanceof ApiError && err.code === 'nickname_profanity'
              ? nicknameErrorMessage('profanity')
              : 'Greška pri čuvanju nadimka. Pokušaj ponovo.';
          nextBtn.disabled = false;
          nextBtn.textContent = 'Dalje';
          return;
        }
      }
      go('agent');
    };

    input.addEventListener('input', () => updateValidation(false));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !nextBtn.disabled) void submitNick();
    });
    nextBtn.addEventListener('click', () => void submitNick());

    updateValidation(false);

    const spacer = document.createElement('div');
    spacer.className = 'spacer';

    screen.append(heading, group, spacer, nextBtn);
    shell.appendChild(screen);

    queueMicrotask(() => input.focus());
    return shell;
  }

  // ---------------- 2. AGENT SCREEN ----------------
  function renderAgentScreen(): HTMLElement {
    const shell = document.createElement('div');
    shell.className = 'mobile-shell';
    shell.appendChild(renderHeader(1));

    const screen = document.createElement('section');
    screen.className = 'mobile-screen';

    const heading = document.createElement('div');
    heading.innerHTML = `
      <h1 class="screen-title">Izaberi pilota</h1>
      <p class="screen-subtitle">Svaki AI agent daje različitu početnu prednost.</p>
    `;

    const errorEl = document.createElement('div');
    errorEl.className = 'input-error';
    errorEl.style.minHeight = '18px';

    const grid = document.createElement('div');
    grid.className = 'agent-grid';

    let busy = false;
    for (const id of AGENT_ORDER) {
      const info = AGENTS[id];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `agent-card${selectedAgent === id ? ' selected' : ''}`;

      const logo = document.createElement('img');
      logo.className = 'agent-logo';
      logo.src = info.logoUrl;
      logo.alt = info.name;

      const textWrap = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'agent-name';
      name.textContent = info.name;
      const boost = document.createElement('div');
      boost.className = 'agent-boost';
      boost.textContent = info.boostDescription;
      textWrap.append(name, boost);

      card.append(logo, textWrap);
      card.addEventListener('click', async () => {
        if (busy) return;
        busy = true;
        selectedAgent = id;
        errorEl.textContent = '';
        card.classList.add('selected');
        try {
          const nick = draftNickname || player?.nickname || 'Pilot';
          player = await registerPlayer(nick, id, player?.id);
          savePlayerProfile(player);
          go('theme');
        } catch (err) {
          busy = false;
          if (err instanceof ApiError && err.code.startsWith('nickname_')) {
            go('nickname');
            return;
          }
          // Offline fallback so player can still fly locally
          const fallbackId = player?.id ?? saved.id ?? crypto.randomUUID();
          player = { id: fallbackId, nickname: draftNickname || 'Pilot', agent: id };
          savePlayerProfile(player);
          go('theme');
        }
      });
      grid.appendChild(card);
    }

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'btn-secondary';
    backBtn.textContent = '← Promeni nadimak';
    backBtn.addEventListener('click', () => go('nickname'));

    const spacer = document.createElement('div');
    spacer.className = 'spacer';

    screen.append(heading, grid, errorEl, spacer, backBtn);
    shell.appendChild(screen);
    return shell;
  }

  // ---------------- 3. THEME / TRACK SCREEN ----------------
  function renderThemeScreen(): HTMLElement {
    const shell = document.createElement('div');
    shell.className = 'mobile-shell';
    shell.appendChild(renderHeader(2));

    const chip = renderPlayerChip(true);
    if (chip) shell.appendChild(chip);

    const screen = document.createElement('section');
    screen.className = 'mobile-screen';

    const heading = document.createElement('div');
    heading.innerHTML = `
      <h1 class="screen-title">Izaberi stazu</h1>
      <p class="screen-subtitle">Klikni na temu da odmah poletiš.</p>
    `;

    const list = document.createElement('div');
    list.className = 'theme-list';

    for (const theme of AVAILABLE_THEMES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `theme-card${selectedTheme === theme.id ? ' selected' : ''}`;
      card.style.background = `linear-gradient(135deg, ${theme.gradient.join(', ')})`;

      const title = document.createElement('span');
      title.className = 'theme-card-name';
      title.textContent = theme.name;

      const cta = document.createElement('span');
      cta.className = 'theme-card-cta';
      cta.textContent = 'Poleti →';

      card.append(title, cta);
      card.addEventListener('click', () => {
        selectedTheme = theme.id;
        saveLastTheme(theme.id);
        go('race');
      });
      list.appendChild(card);
    }

    const note = document.createElement('div');
    note.className = 'theme-note';
    note.textContent = 'Sve staze su iste težine — razlikuju se samo po bojama JetBrains IDE-a.';

    const modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = 'btn-secondary';
    modeBtn.textContent =
      gameMode === 'vs-agent'
        ? `← Mod: protiv agenta (${VS_AGENT_OPPONENT.nickname})`
        : '← Mod: single player';
    modeBtn.addEventListener('click', () => go('mode'));

    screen.append(heading, list, note, modeBtn);
    shell.appendChild(screen);
    return shell;
  }

  // ---------------- 4. RACE SCREEN ----------------
  function renderRaceScreen(): HTMLElement {
    const currentPlayer = player;
    if (!currentPlayer) {
      go('nickname');
      return document.createElement('div');
    }

    const viewport = document.createElement('div');
    viewport.className = 'race-viewport';

    const themeObj = THEMES[selectedTheme];
    if (themeObj) {
      viewport.style.background = `radial-gradient(circle at 50% 20%, ${themeObj.gradient[0]}33, transparent 55%), ${themeObj.background}`;
    }

    const gameEl = document.createElement('div');
    gameEl.className = 'race-layer-game';
    const hudEl = document.createElement('div');
    hudEl.className = 'race-layer-hud';
    const controlsEl = document.createElement('div');
    controlsEl.className = 'race-layer-controls';

    const exitBtn = document.createElement('button');
    exitBtn.type = 'button';
    exitBtn.className = 'race-exit-btn';
    exitBtn.title = 'Prekini trku';
    exitBtn.textContent = '✕';

    const loading = document.createElement('div');
    loading.className = 'race-loading-overlay';
    const vsAgent = gameMode === 'vs-agent';
    loading.innerHTML = `<div class="spinner"></div><div>${
      vsAgent ? `Priprema staze, ${VS_AGENT_OPPONENT.nickname} se zagreva...` : 'Priprema staze i duha...'
    }</div>`;

    viewport.append(gameEl, hudEl, controlsEl, exitBtn, loading);

    let aborted = false;
    let controlsDestroy: (() => void) | null = null;
    let hudDestroy: (() => void) | null = null;
    let raceDestroy: (() => void) | null = null;

    const cleanup = () => {
      if (aborted) return;
      aborted = true;
      window.removeEventListener('pagehide', onPageHide);
      sendLiveFinish(currentPlayer.id);
      raceDestroy?.();
      controlsDestroy?.();
      hudDestroy?.();
      raceDestroy = null;
      controlsDestroy = null;
      hudDestroy = null;
    };

    const onPageHide = () => sendLiveFinish(currentPlayer.id);
    window.addEventListener('pagehide', onPageHide);
    activeRaceCleanup = cleanup;

    exitBtn.addEventListener('click', () => {
      cleanup();
      go('theme');
    });

    void (async () => {
      const track = getCachedTrack();
      let run: RunStart | null = null;

      try {
        run = await startRun(currentPlayer.id, currentPlayer.agent, selectedTheme);
      } catch (err) {
        // If player isn't known yet on server (e.g. fresh reload in mock/real), re-register once
        if (err instanceof ApiError && err.code === 'unknown_player') {
          try {
            const refreshed = await registerPlayer(
              currentPlayer.nickname,
              currentPlayer.agent,
              currentPlayer.id,
            );
            player = refreshed;
            savePlayerProfile(refreshed);
            run = await startRun(refreshed.id, refreshed.agent, selectedTheme);
          } catch {
            run = null;
          }
        } else {
          run = null;
        }
      }

      if (aborted || destroyed) return;
      loading.remove();

      if (!run && !vsAgent) {
        const offlineNote = document.createElement('div');
        offlineNote.className = 'offline-banner';
        offlineNote.textContent = 'Offline režim — trka bez duha';
        viewport.appendChild(offlineNote);
      }

      const input = createTouchControlsAdapter(controlsEl);
      controlsDestroy = () => input.destroy();

      const hud = createHudAdapter(hudEl);
      hudDestroy = () => hud.destroy();

      let liveScore = 0;
      const race = startRaceAdapter(
        gameEl,
        {
          track,
          // Vs-agent: two planes are enough, no ghost. The run is still submitted as usual.
          ghost: vsAgent ? null : (run?.ghost ?? null),
          agent: currentPlayer.agent,
          theme: selectedTheme,
          input,
          opponent: vsAgent ? VS_AGENT_OPPONENT : null,
        },
        {
          onState: (s) => {
            liveScore = s.score ?? liveScore;
            if (!aborted) hud.update(s);
          },
          onPosition: (p) => {
            if (!aborted) {
              sendLivePosition({
                playerId: currentPlayer.id,
                nickname: currentPlayer.nickname,
                agent: currentPlayer.agent,
                ...p,
                score: liveScore,
              });
            }
          },
        },
      );
      raceDestroy = () => race.destroy();

      const raceResult = await race.result;
      if (aborted || destroyed) return;

      // Cleanly finish live telemetry & teardown race layers before showing results
      cleanup();

      resultState = {
        raceResult,
        ticket: run?.ticket ?? null,
        submitResult: null,
        submitting: Boolean(run),
        offlineQueued: false,
        offlineNoTicket: !run,
        errorMessage: null,
      };
      go('result');

      if (!run) return;

      const payload = {
        ticket: run.ticket,
        playerId: currentPlayer.id,
        agent: currentPlayer.agent,
        themeId: selectedTheme,
        trackVersion: track.track_version,
        timeMs: raceResult.timeMs,
        path: raceResult.path,
        crashed: raceResult.crashed === true,
      };

      try {
        const submitted = await submitRun(payload);
        if (destroyed) return;
        resultState = {
          ...resultState,
          submitResult: submitted,
          submitting: false,
          offlineQueued: false,
          errorMessage: null,
        };
        if (step === 'result') render();
      } catch (err) {
        if (destroyed) return;
        const isPermanent =
          err instanceof ApiError &&
          ['ticket_used', 'ticket_not_found', 'ticket_wrong_player', 'track_version_mismatch'].includes(
            err.code,
          );

        if (!isPermanent) {
          enqueuePendingRun(payload);
        }
        resultState = {
          ...resultState,
          submitting: false,
          offlineQueued: !isPermanent,
          errorMessage: isPermanent ? 'Vožnja nije mogla biti upisana (istekla dozvola).' : null,
        };
        if (step === 'result') render();
      }
    })();

    return viewport;
  }

  // ---------------- 5. RESULT SCREEN ----------------
  function renderResultScreen(): HTMLElement {
    const shell = document.createElement('div');
    shell.className = 'mobile-shell';

    const header = document.createElement('header');
    header.className = 'mobile-header';
    header.innerHTML = `<div class="brand-mark"><span class="brand-dot"></span><span>BetJrains</span></div>`;
    shell.appendChild(header);

    const screen = document.createElement('section');
    screen.className = 'mobile-screen';

    if (!resultState) {
      go('theme');
      return shell;
    }

    const { raceResult, submitResult, submitting, offlineQueued, offlineNoTicket, errorMessage } =
      resultState;

    const displayedCoins = submitResult ? submitResult.coins : raceResult.coinsClient;
    const displayedTimeMs = submitResult ? submitResult.timeMs : raceResult.timeMs;
    // v2 (DEC-011): points, higher is better. The server's number wins once it arrives.
    const displayedPoints = submitResult?.valid ? submitResult.points : (raceResult.scoreClient ?? 0);
    const crashed = submitResult ? submitResult.crashed : raceResult.crashed === true;

    const hero = document.createElement('div');
    hero.className = 'result-hero';
    hero.innerHTML = `
      <span class="result-label">${crashed ? '💥 Avion je pao, ali poeni se računaju' : 'Ukupan rezultat'}</span>
      <div class="result-score">${formatPoints(displayedPoints)}</div>
    `;

    const badges = document.createElement('div');
    badges.className = 'result-badges';
    if (submitResult && !submitResult.valid) {
      const invalid = document.createElement('div');
      invalid.className = 'badge-invalid';
      invalid.textContent = 'Vožnja nije prošla proveru i nije upisana na tabelu.';
      badges.appendChild(invalid);
    } else if (submitResult) {
      if (submitResult.isPersonalBest) {
        const pb = document.createElement('div');
        pb.className = 'badge-pb';
        pb.textContent = '★ Novi lični rekord';
        badges.appendChild(pb);
      }
      if (submitResult.isTop10) {
        const top10 = document.createElement('div');
        top10.className = 'badge-top10';
        top10.textContent = '🏆 Ušao si u TOP 10! Pogledaj veliki ekran na štandu!';
        badges.appendChild(top10);
      }
    }
    if (badges.childElementCount > 0) hero.appendChild(badges);

    const stats = document.createElement('div');
    stats.className = 'result-stats-grid';
    const rankText = submitResult?.rank ? `#${submitResult.rank}` : submitting ? '...' : '—';
    stats.innerHTML = `
      <div class="stat-card">
        <span class="stat-card-label">${crashed ? 'Vreme do pada' : 'Vreme do cilja'}</span>
        <span class="stat-card-value">${formatSeconds(displayedTimeMs)}</span>
      </div>
      <div class="stat-card">
        <span class="stat-card-label">Tokeni</span>
        <span class="stat-card-value" style="color: var(--accent-gold)">🪙 ${displayedCoins}</span>
      </div>
      <div class="stat-card">
        <span class="stat-card-label">Mesto na tabeli</span>
        <span class="stat-card-value">${rankText}</span>
      </div>
      <div class="stat-card">
        <span class="stat-card-label">Pilot</span>
        <span class="stat-card-value" style="font-size:16px;font-family:var(--font-sans)">${
          player ? AGENTS[player.agent].name : ''
        }</span>
      </div>
    `;

    screen.append(hero, stats);

    if (submitting) {
      const wait = document.createElement('div');
      wait.className = 'sync-notice';
      wait.innerHTML = '<div class="spinner" style="width:18px;height:18px;border-width:2px"></div><span>Proveravamo vožnju i računamo plasman...</span>';
      screen.appendChild(wait);
    } else if (submitResult && submitResult.valid) {
      const pct = document.createElement('div');
      pct.className = 'percentile-banner';
      pct.innerHTML = `Bolji si od <strong>${Math.round(submitResult.percentile)}%</strong> igrača!`;
      screen.appendChild(pct);
    } else if (offlineQueued) {
      const queued = document.createElement('div');
      queued.className = 'sync-notice';
      queued.textContent = 'Nema mreže — rezultat je sačuvan i šalje se automatski čim se veza vrati.';
      screen.appendChild(queued);
    } else if (offlineNoTicket) {
      const note = document.createElement('div');
      note.className = 'sync-notice';
      note.textContent = 'Vožnja je odigrana bez mreže (lokalni rezultat, nije na tabeli).';
      screen.appendChild(note);
    } else if (errorMessage) {
      const err = document.createElement('div');
      err.className = 'badge-invalid';
      err.textContent = errorMessage;
      screen.appendChild(err);
    }

    const spacer = document.createElement('div');
    spacer.className = 'spacer';

    const playAgainBtn = document.createElement('button');
    playAgainBtn.type = 'button';
    playAgainBtn.className = 'btn-primary';
    playAgainBtn.textContent = 'Igraj ponovo';
    playAgainBtn.addEventListener('click', () => go('race'));

    const secondaryRow = document.createElement('div');
    secondaryRow.className = 'result-secondary-actions';

    const changeAgentBtn = document.createElement('button');
    changeAgentBtn.type = 'button';
    changeAgentBtn.className = 'btn-secondary';
    changeAgentBtn.textContent = 'Promeni agenta';
    changeAgentBtn.addEventListener('click', () => go('agent'));

    const changeThemeBtn = document.createElement('button');
    changeThemeBtn.type = 'button';
    changeThemeBtn.className = 'btn-secondary';
    changeThemeBtn.textContent = 'Promeni stazu';
    changeThemeBtn.addEventListener('click', () => go('theme'));

    secondaryRow.append(changeAgentBtn, changeThemeBtn);

    const changeModeBtn = document.createElement('button');
    changeModeBtn.type = 'button';
    changeModeBtn.className = 'link-btn';
    changeModeBtn.textContent = 'Promeni mod igre';
    changeModeBtn.addEventListener('click', () => go('mode'));

    screen.append(spacer, playAgainBtn, secondaryRow, changeModeBtn);
    shell.appendChild(screen);
    return shell;
  }

  function render(): void {
    if (destroyed) return;
    container.innerHTML = '';
    let view: HTMLElement;
    switch (step) {
      case 'mode':
        view = renderModeScreen();
        break;
      case 'nickname':
        view = renderNicknameScreen();
        break;
      case 'agent':
        view = renderAgentScreen();
        break;
      case 'theme':
        view = renderThemeScreen();
        break;
      case 'race':
        view = renderRaceScreen();
        break;
      case 'result':
        view = renderResultScreen();
        break;
    }
    container.appendChild(view);
  }

  render();

  return () => {
    destroyed = true;
    cleanupRace();
    stopSyncLoop();
    unsubSync();
    document.body.classList.remove('mobile-active');
    root.innerHTML = '';
  };
}
