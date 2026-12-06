import type {
  AgentId,
  Ghost,
  PlaneId,
  Player,
  RaceResult,
  RunStart,
  RunSubmitResult,
  ThemeId,
  TrackData,
} from '../../shared/types.ts';
import {
  ApiError,
  joinDuel,
  registerPlayer,
  sendLiveFinish,
  sendLivePosition,
  startRun,
  submitRun,
  type DuelConnection,
  type DuelPeer,
} from '../api/index.ts';
import { DUEL_COUNTDOWN_MS, normalizeDuelNickname } from '../api/duel.ts';
import { currentTrack } from '../api/tracks.ts';
import { getPlanePreviewUrl, PLANES } from '../assets/planeCatalog.ts';
import {
  AGENTS,
  AVAILABLE_THEMES,
  THEMES,
  createHudAdapter,
  createTiltControlsAdapter,
  createTouchControlsAdapter,
  isMotionControlSupportedAdapter,
  requestMotionPermissionsAdapter,
  startRaceAdapter,
} from '../app/adapters.ts';
import {
  type ControlMode,
  formatPoints,
  formatSeconds,
  loadControlMode,
  loadSavedProfile,
  nicknameErrorMessage,
  defaultPlaneForAgent,
  saveControlMode,
  saveLastTheme,
  savePlayerProfile,
  validateNicknameInput,
} from '../app/format.ts';
import {
  enqueuePendingRun,
  onPendingRunSynced,
  startOfflineSyncLoop,
} from './offlineQueue.ts';
import { appendDuelGhostPosition, createDuelGhost } from './duelGhost.ts';
import { duelOutcome } from './duelOutcome.ts';
import type { DuelFinish } from '../api/contract.ts';

type MobileStep = 'mode' | 'nickname' | 'agent' | 'theme' | 'duel' | 'race' | 'result';

/** single = solo ghost, vs-agent = local AI, duel = reciprocal live player ghost. */
type GameMode = 'single' | 'vs-agent' | 'duel';

const VS_AGENT_OPPONENT = { nickname: 'Junie', agent: 'junie' } as const;

interface ResultViewState {
  raceResult: RaceResult;
  planeId: PlaneId;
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

function tryLockOrientation(orientation: 'portrait' | 'landscape'): void {
  try {
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orient && typeof orient.lock === 'function') {
      void orient.lock(orientation).catch(() => {});
    }
  } catch {
    // Not supported on all mobile browsers (e.g. iOS Safari)
  }
}

export function mountMobile(root: HTMLElement): () => void {
  document.body.classList.add('mobile-active');

  const saved = loadSavedProfile();
  let player: Player | null =
    saved.id && saved.nickname && saved.agent
      ? { id: saved.id, nickname: saved.nickname, agent: saved.agent }
      : null;

  let draftNickname = saved.nickname ?? '';
  let selectedAgent: AgentId = saved.agent ?? 'claude-code';
  let selectedPlaneId: PlaneId = defaultPlaneForAgent(selectedAgent);
  let selectedTheme: ThemeId =
    saved.theme && THEMES[saved.theme] ? saved.theme : (AVAILABLE_THEMES[0]?.id ?? 'pycharm');
  let controlMode: ControlMode = loadControlMode();
  let motionNotice = '';

  let step: MobileStep = 'mode';
  let gameMode: GameMode = 'single';
  let multiplayerOpen = false;
  let resultState: ResultViewState | null = null;
  let activeRaceCleanup: (() => void) | null = null;
  let destroyed = false;
  let duelConnection: DuelConnection | null = null;
  let duelOpponent: DuelPeer | null = null;
  let duelGhost: Ghost | null = null;
  let duelStartAtMs: number | null = null;
  let duelOpponentNickname = '';
  let duelWaiting = false;
  let duelMessage = '';
  let duelError = false;
  let duelOpponentFinished = false;
  let duelRaceStatus: HTMLElement | null = null;
  // End-of-duel results: kept until the player leaves the result screen, so both phones can name a winner.
  let duelMyResult: DuelFinish | null = null;
  let duelPeerResult: DuelFinish | null = null;
  let duelPeerLeft = false;

  function resetDuelResults(): void {
    duelMyResult = null;
    duelPeerResult = null;
    duelPeerLeft = false;
  }

  // Dynamic orientation guard: portrait for touch mode, horizontal (landscape) for tilt mode
  const orientationOverlay = document.createElement('div');
  orientationOverlay.className = 'orientation-overlay';

  function syncOrientationMode(): void {
    const isTilt = controlMode === 'tilt';
    document.body.classList.toggle('tilt-landscape-mode', isTilt);
    tryLockOrientation(isTilt ? 'landscape' : 'portrait');

    if (isTilt) {
      orientationOverlay.innerHTML = `
        <div class="rotate-icon">📱</div>
        <h2>Okreni telefon vodoravno</h2>
        <p>Pokret režim se igra vodoravno — nagni telefon levo/desno i gore/dole, a palcem drži GAS.</p>
      `;
      const backToTouchBtn = document.createElement('button');
      backToTouchBtn.type = 'button';
      backToTouchBtn.className = 'btn-secondary orientation-overlay-fallback';
      backToTouchBtn.textContent = '👆 Vrati na Dodir (uspravno)';
      backToTouchBtn.addEventListener('click', () => {
        controlMode = 'touch';
        motionNotice = '';
        saveControlMode('touch');
        syncOrientationMode();
        if (step !== 'race') render();
      });
      orientationOverlay.appendChild(backToTouchBtn);
    } else {
      orientationOverlay.innerHTML = `
        <div class="rotate-icon">📱</div>
        <h2>Okreni telefon uspravno</h2>
        <p>BetJrains se igra u uspravnom položaju sa oba palca.</p>
      `;
    }
  }

  syncOrientationMode();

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

  function leaveDuel(sendFinish = false): void {
    duelWaiting = false;
    const connection = duelConnection;
    duelConnection = null;
    if (!connection) return;
    if (sendFinish) connection.finish();
    connection.leave();
  }

  function clearDuel(): void {
    leaveDuel();
    duelOpponent = null;
    duelGhost = null;
    duelStartAtMs = null;
    duelOpponentNickname = '';
    duelWaiting = false;
    duelMessage = '';
    duelError = false;
    duelOpponentFinished = false;
    duelRaceStatus = null;
    resetDuelResults();
  }

  function cleanupRace(): void {
    if (activeRaceCleanup) {
      const fn = activeRaceCleanup;
      activeRaceCleanup = null;
      fn();
    }
  }

  function go(next: MobileStep): void {
    if (destroyed) return;
    if (step === 'duel' && next !== 'duel' && next !== 'race') {
      leaveDuel();
      duelMessage = '';
      duelError = false;
    }
    if (step === 'race' && next !== 'race') cleanupRace();
    // The duel channel stays open on the result screen until the peer's result arrives.
    if (step === 'result' && next !== 'result' && gameMode === 'duel') leaveDuel();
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
    const stepCount = activeIdx > 2 ? activeIdx + 1 : 3;
    for (let i = 0; i < stepCount; i++) {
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
      if (mode !== 'duel') clearDuel();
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
      addCard('👥', 'Protiv igrača', 'Unesite nadimak protivnika i trkajte se jedan protiv drugog.', () => startWith('duel'));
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
      const plane = PLANES.find((option) => option.agent === id);
      const planeImage = document.createElement('img');
      planeImage.className = 'agent-plane';
      planeImage.src = getPlanePreviewUrl(plane?.id ?? selectedPlaneId);
      planeImage.alt = `Avion ${plane?.detail ?? 'podrazumevanog modela'} za ${info.name}`;
      textWrap.append(name, boost, planeImage);

      card.append(logo, textWrap);
      card.addEventListener('click', async () => {
        if (busy) return;
        busy = true;
        selectedAgent = id;
        selectedPlaneId = defaultPlaneForAgent(id);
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

  async function ensureMotionPermission(): Promise<boolean> {
    if (controlMode !== 'tilt') return true;
    const result = await requestMotionPermissionsAdapter();
    if (result === 'granted') {
      motionNotice = '';
      return true;
    }
    controlMode = 'touch';
    saveControlMode('touch');
    syncOrientationMode();
    motionNotice =
      result === 'unsupported'
        ? 'Ovaj uređaj ne podržava senzore pokreta — vraćeno na Dodir.'
        : 'Dozvola za senzore je odbijena — vraćeno na Dodir.';
    return false;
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

    // Control mode selector: Touch (default, portrait) vs Motion / Gyroscope (horizontal)
    const controlBox = document.createElement('div');
    controlBox.className = 'control-mode-box';

    const controlHeader = document.createElement('div');
    controlHeader.className = 'control-mode-row';
    const controlLabel = document.createElement('span');
    controlLabel.className = 'control-mode-label';
    controlLabel.textContent = 'Kontrole';

    const toggleGroup = document.createElement('div');
    toggleGroup.className = 'control-mode-toggle';
    toggleGroup.setAttribute('role', 'group');
    toggleGroup.setAttribute('aria-label', 'Način upravljanja');

    const touchBtn = document.createElement('button');
    touchBtn.type = 'button';
    touchBtn.className = `control-mode-btn${controlMode === 'touch' ? ' active' : ''}`;
    touchBtn.textContent = '👆 Dodir';
    touchBtn.setAttribute('aria-pressed', String(controlMode === 'touch'));
    touchBtn.addEventListener('click', () => {
      controlMode = 'touch';
      motionNotice = '';
      saveControlMode('touch');
      syncOrientationMode();
      render();
    });

    const tiltBtn = document.createElement('button');
    tiltBtn.type = 'button';
    tiltBtn.className = `control-mode-btn${controlMode === 'tilt' ? ' active' : ''}`;
    tiltBtn.textContent = '📱 Pokret';
    tiltBtn.setAttribute('aria-pressed', String(controlMode === 'tilt'));
    tiltBtn.disabled = !isMotionControlSupportedAdapter();
    tiltBtn.addEventListener('click', async () => {
      const perm = await requestMotionPermissionsAdapter();
      if (destroyed) return;
      if (perm === 'granted') {
        controlMode = 'tilt';
        motionNotice = '';
        saveControlMode('tilt');
      } else {
        controlMode = 'touch';
        saveControlMode('touch');
        motionNotice =
          perm === 'unsupported'
            ? 'Ovaj uređaj ne podržava senzore pokreta.'
            : 'Dozvola za senzore je odbijena — ostaje Dodir.';
      }
      syncOrientationMode();
      render();
    });

    toggleGroup.append(touchBtn, tiltBtn);
    controlHeader.append(controlLabel, toggleGroup);
    controlBox.appendChild(controlHeader);

    if (controlMode === 'tilt') {
      const guide = document.createElement('div');
      guide.className = 'control-mode-hint';
      guide.textContent =
        'Vodoravni režim: nagni telefon levo/desno i gore/dole, a desnim palcem drži GAS.';
      controlBox.appendChild(guide);

      if (!window.isSecureContext) {
        const httpsWarn = document.createElement('div');
        httpsWarn.className = 'control-mode-warn';
        httpsWarn.textContent = 'Napomena: senzori pokreta na telefonu zahtevaju HTTPS vezu.';
        controlBox.appendChild(httpsWarn);
      }
    }

    if (motionNotice) {
      const notice = document.createElement('div');
      notice.className = 'control-mode-warn';
      notice.textContent = motionNotice;
      controlBox.appendChild(notice);
    }

    const list = document.createElement('div');
    list.className = 'theme-list';

    let launching = false;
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
      cta.textContent = gameMode === 'duel' ? 'Dalje →' : 'Poleti →';

      card.append(title, cta);
      card.addEventListener('click', async () => {
        if (launching) return;
        launching = true;
        selectedTheme = theme.id;
        saveLastTheme(theme.id);
        if (controlMode === 'tilt') {
          await ensureMotionPermission();
          if (destroyed) return;
        }
        go(gameMode === 'duel' ? 'duel' : 'race');
      });
      list.appendChild(card);
    }

    const note = document.createElement('div');
    note.className = 'theme-note';
    const selectedPlane = PLANES.find((plane) => plane.id === selectedPlaneId);
    note.textContent = `Avion ${selectedPlane?.name ?? 'Claude Code'} automatski je uparen sa izabranim agentom. Staze se razlikuju samo po bojama JetBrains IDE-a.`;

    const modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = 'btn-secondary';
    modeBtn.textContent =
      gameMode === 'vs-agent'
        ? `← Mod: protiv agenta (${VS_AGENT_OPPONENT.nickname})`
        : gameMode === 'duel'
          ? '← Mod: 1v1'
          : '← Mod: single player';
    modeBtn.addEventListener('click', () => go('mode'));

    screen.append(heading, controlBox, list, note, modeBtn);
    shell.appendChild(screen);
    return shell;
  }

  // ---------------- 5. 1V1 OPPONENT SCREEN ----------------
  function renderDuelScreen(): HTMLElement {
    if (!player) {
      go('nickname');
      return document.createElement('div');
    }

    const shell = document.createElement('div');
    shell.className = 'mobile-shell';
    shell.appendChild(renderHeader(3));

    const chip = renderPlayerChip(true);
    if (chip) shell.appendChild(chip);

    const screen = document.createElement('section');
    screen.className = 'mobile-screen';

    const heading = document.createElement('div');
    heading.innerHTML = `
      <h1 class="screen-title">Unesi protivnika</h1>
      <p class="screen-subtitle">Oboje morate uneti nadimak onog drugog da biste poleteli zajedno.</p>
    `;

    const group = document.createElement('div');
    group.className = 'input-group';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'text-input';
    input.placeholder = 'Nadimak protivnika';
    input.maxLength = 16;
    input.setAttribute('autocomplete', 'off');
    input.value = duelOpponentNickname;
    input.disabled = duelWaiting;
    group.appendChild(input);

    const status = document.createElement('div');
    status.className = duelError ? 'badge-invalid' : 'sync-notice';
    if (duelWaiting) {
      const spinner = document.createElement('div');
      spinner.className = 'spinner';
      spinner.style.width = '18px';
      spinner.style.height = '18px';
      spinner.style.borderWidth = '2px';
      status.append(spinner, document.createTextNode(duelMessage));
    } else {
      status.textContent = duelMessage || 'Proveri da li ste oboje uneli ispravne nadimke.';
    }

    const joinBtn = document.createElement('button');
    joinBtn.type = 'button';
    joinBtn.className = 'btn-primary';
    joinBtn.textContent = duelWaiting ? 'Čekamo protivnika...' : 'Pronađi protivnika';
    joinBtn.disabled = duelWaiting;

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn-secondary';
    cancelBtn.textContent = '← Nazad na staze';
    cancelBtn.addEventListener('click', () => {
      leaveDuel();
      duelWaiting = false;
      duelMessage = '';
      go('theme');
    });

    const findOpponent = (): void => {
      if (duelWaiting) return;
      const checked = validateNicknameInput(input.value);
      if (!checked.ok) {
        status.className = 'input-error';
        status.textContent = nicknameErrorMessage(checked.reason);
        return;
      }
      if (normalizeDuelNickname(checked.nickname) === normalizeDuelNickname(player!.nickname)) {
        status.className = 'input-error';
        status.textContent = 'Unesi nadimak drugog igrača, ne svoj.';
        return;
      }

      duelOpponentNickname = checked.nickname;
      duelWaiting = true;
      duelError = false;
      duelMessage = `Čekamo da ${checked.nickname} unese tvoj nadimak (${player!.nickname}).`;
      const currentPlayer = player!;
      const connection = joinDuel(currentPlayer, selectedPlaneId, checked.nickname, {
        onMatch: (opponent, startAtMs) => {
          if (destroyed) return;
          duelOpponent = opponent;
          duelGhost = createDuelGhost(opponent);
          duelStartAtMs = startAtMs;
          duelOpponentNickname = opponent.nickname;
          duelWaiting = false;
          duelMessage = '';
          duelError = false;
          duelOpponentFinished = false;
          resetDuelResults();
          go('race');
        },
        onPosition: (position) => appendDuelGhostPosition(duelGhost, position, getCachedTrack().length_z),
        onPeerFinished: (result) => {
          duelOpponentFinished = true;
          duelPeerResult = result ?? null;
          if (duelRaceStatus) {
            duelRaceStatus.hidden = false;
            duelRaceStatus.textContent = result?.crashed
              ? `💥 Avion igrača ${duelOpponent?.nickname ?? 'protivnik'} je pao! Samo stigni do cilja.`
              : `${duelOpponent?.nickname ?? 'Protivnik'} je stigao do cilja.`;
          }
          if (step === 'result') render();
        },
        onPeerLeft: () => {
          if (duelOpponentFinished) return;
          duelPeerLeft = true;
          if (duelRaceStatus) {
            duelRaceStatus.hidden = false;
            duelRaceStatus.textContent = `${duelOpponent?.nickname ?? 'Protivnik'} više nije u trci. Završi je i pobeda je tvoja.`;
          }
          if (step === 'result') render();
        },
        onError: (code) => {
          if (destroyed) return;
          duelWaiting = false;
          duelError = true;
          duelMessage = code === 'self_match' ? 'Unesi nadimak drugog igrača, ne svoj.' : 'Veza nije uspela. Proveri internet i pokušaj ponovo.';
          const failedConnection = duelConnection;
          duelConnection = null;
          failedConnection?.leave();
          if (step === 'duel') render();
        },
      });
      duelConnection = connection;
      if (step === 'duel') render();
    };

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !joinBtn.disabled) findOpponent();
    });
    joinBtn.addEventListener('click', findOpponent);

    screen.append(heading, group, status, joinBtn, cancelBtn);
    shell.appendChild(screen);
    return shell;
  }

  // ---------------- 6. RACE SCREEN ----------------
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
    const isDuel = gameMode === 'duel';
    loading.innerHTML = `<div class="spinner"></div><div>${
      vsAgent
        ? `Priprema staze, ${VS_AGENT_OPPONENT.nickname} se zagreva...`
        : isDuel
          ? `Priprema trke protiv ${duelOpponent?.nickname ?? duelOpponentNickname}...`
          : 'Priprema staze i duha...'
    }</div>`;

    const duelStatus = document.createElement('div');
    duelStatus.className = 'offline-banner';
    duelStatus.hidden = true;

    viewport.append(gameEl, hudEl, controlsEl, exitBtn, loading);
    if (vsAgent) viewport.appendChild(duelStatus);
    if (isDuel) {
      duelRaceStatus = duelStatus;
      viewport.appendChild(duelStatus);
    }

    let aborted = false;
    let raceFinished = false;
    let controlsDestroy: (() => void) | null = null;
    let hudDestroy: (() => void) | null = null;
    let raceDestroy: (() => void) | null = null;

    const cleanup = () => {
      if (aborted) return;
      aborted = true;
      window.removeEventListener('pagehide', onPageHide);
      sendLiveFinish(currentPlayer.id);
      // A finished duel keeps its channel open for the peer's result (left from go()).
      if (isDuel && !raceFinished) leaveDuel();
      if (duelRaceStatus === duelStatus) duelRaceStatus = null;
      raceDestroy?.();
      controlsDestroy?.();
      hudDestroy?.();
      raceDestroy = null;
      controlsDestroy = null;
      hudDestroy = null;
    };

    const onPageHide = () => {
      sendLiveFinish(currentPlayer.id);
      if (isDuel) leaveDuel();
    };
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
        run = await startRun(currentPlayer.id, currentPlayer.agent, selectedTheme, selectedPlaneId);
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
            run = await startRun(refreshed.id, refreshed.agent, selectedTheme, selectedPlaneId);
          } catch {
            run = null;
          }
        } else {
          run = null;
        }
      }

      if (aborted || destroyed) return;
      if (isDuel && duelStartAtMs !== null) {
        const untilCountdownMs = duelStartAtMs - DUEL_COUNTDOWN_MS - Date.now();
        if (untilCountdownMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, untilCountdownMs));
        }
      }
      if (aborted || destroyed) return;
      loading.remove();

      if (!run && !vsAgent) {
        const offlineNote = document.createElement('div');
        offlineNote.className = 'offline-banner';
        offlineNote.textContent = isDuel
          ? 'Trka protivnika je uživo, ali tvoj rezultat neće biti upisan bez mreže.'
          : 'Offline režim — trka bez duha';
        viewport.appendChild(offlineNote);
      }

      const input =
        controlMode === 'tilt'
          ? createTiltControlsAdapter(controlsEl)
          : createTouchControlsAdapter(controlsEl);
      controlsDestroy = () => input.destroy();

      const hud = createHudAdapter(hudEl);
      hudDestroy = () => hud.destroy();

      let liveScore = 0;
      const race = startRaceAdapter(
        gameEl,
        {
          track,
          // Vs-agent uses a local bot; duel streams the peer through the existing ghost renderer.
          ghost: vsAgent ? null : isDuel ? duelGhost : (run?.ghost ?? null),
          agent: currentPlayer.agent,
          planeId: run?.planeId ?? selectedPlaneId,
          theme: selectedTheme,
          input,
          opponent: vsAgent ? VS_AGENT_OPPONENT : null,
        },
        {
          onState: (s) => {
            liveScore = s.score ?? liveScore;
            if (!aborted) hud.update(s);
          },
          onOpponentEnd: (r) => {
            if (aborted || !vsAgent) return;
            duelStatus.hidden = false;
            duelStatus.textContent = r.crashed
              ? `💥 Avion agenta ${VS_AGENT_OPPONENT.nickname} je pao (${formatPoints(r.points)}). Samo stigni do cilja!`
              : `🏁 ${VS_AGENT_OPPONENT.nickname} je stigao do cilja: ${formatPoints(r.points)}`;
          },
          onPosition: (p) => {
            if (!aborted) {
              if (isDuel) duelConnection?.sendPosition(p);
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
      raceFinished = true;
      if (isDuel) {
        duelMyResult = {
          points: raceResult.scoreClient ?? 0,
          crashed: raceResult.crashed === true,
          timeMs: raceResult.timeMs,
        };
        duelConnection?.finish(duelMyResult);
      }
      cleanup();

      resultState = {
        raceResult,
        planeId: run?.planeId ?? selectedPlaneId,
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

  function spinnerEl(): HTMLElement {
    const spinner = document.createElement('span');
    spinner.className = 'spinner';
    spinner.style.cssText = 'display:inline-block;width:16px;height:16px;border-width:2px;margin-right:8px;vertical-align:-2px';
    return spinner;
  }

  function renderDuelResultBanner(me: DuelFinish): HTMLElement {
    const name = duelOpponent?.nickname ?? (duelOpponentNickname || 'Protivnik');
    return renderVersusBanner(me, duelPeerResult, name, `igrača ${name}`, duelPeerLeft);
  }

  /** Win/lose card for 1v1 and vs-agent. `subject` completes "Avion ..." (e.g. "igrača Ana", "agenta Junie"). */
  function renderVersusBanner(
    me: DuelFinish,
    peer: DuelFinish | null,
    name: string,
    subject: string,
    peerLeft: boolean,
  ): HTMLElement {
    const duelPeerResult = peer;
    const outcome = duelOutcome({ me, peer, peerLeft });
    const banner = document.createElement('div');
    banner.className = `duel-result duel-result-${outcome}`;

    const title = document.createElement('div');
    title.className = 'duel-result-title';
    const detail = document.createElement('div');
    detail.className = 'duel-result-detail';

    if (outcome === 'waiting') {
      title.textContent = `Čekamo da ${name} završi trku...`;
      title.prepend(spinnerEl());
      detail.textContent = 'Rezultat duela stiže čim protivnik sleti ili padne.';
    } else if (outcome === 'win') {
      title.textContent = `🏆 Pobeda protiv: ${name}!`;
      detail.textContent = duelPeerResult?.crashed
        ? `Avion ${subject} je pao pre tvog.`
        : !duelPeerResult && peerLeft
          ? `${name} više nije u trci.`
          : '';
    } else if (outcome === 'lose') {
      title.textContent = `😞 Poraz protiv: ${name}`;
      detail.textContent = me.crashed
        ? duelPeerResult
          ? `Tvoj avion je pao pre aviona ${subject}.`
          : `Tvoj avion je pao, a ${name} još leti.`
        : `${name} ima više poena.`;
    } else {
      title.textContent = `🤝 Nerešeno protiv: ${name}`;
    }
    banner.append(title);
    if (duelPeerResult) {
      const scores = document.createElement('div');
      scores.className = 'duel-result-scores';
      scores.textContent = `Ti ${formatPoints(me.points)} · ${name} ${formatPoints(duelPeerResult.points)}${
        duelPeerResult.crashed ? ' 💥' : ''
      }`;
      banner.append(scores);
    }
    if (detail.textContent) banner.append(detail);
    return banner;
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
      <div class="stat-card">
        <span class="stat-card-label">Avion</span>
        <span class="stat-card-value" style="font-size:16px;font-family:var(--font-sans)">${
          PLANES.find((plane) => plane.id === resultState?.planeId)?.name ?? ''
        }</span>
      </div>
    `;

    screen.append(hero);
    if (gameMode === 'duel' && duelMyResult) screen.appendChild(renderDuelResultBanner(duelMyResult));
    if (gameMode === 'vs-agent' && raceResult.opponent) {
      const me: DuelFinish = {
        points: raceResult.scoreClient ?? 0,
        crashed: raceResult.crashed === true,
        timeMs: raceResult.timeMs,
      };
      const agentName = VS_AGENT_OPPONENT.nickname;
      screen.appendChild(renderVersusBanner(me, raceResult.opponent, agentName, `agenta ${agentName}`, false));
    }
    screen.append(stats);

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
    playAgainBtn.addEventListener('click', async () => {
      if (controlMode === 'tilt') {
        await ensureMotionPermission();
        if (destroyed) return;
      }
      go(gameMode === 'duel' ? 'duel' : 'race');
    });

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
      case 'duel':
        view = renderDuelScreen();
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
    leaveDuel();
    stopSyncLoop();
    unsubSync();
    document.body.classList.remove('mobile-active', 'tilt-landscape-mode');
    root.innerHTML = '';
  };
}
