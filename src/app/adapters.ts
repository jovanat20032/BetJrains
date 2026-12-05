/**
 * Dynamic adapters for modules owned by Osoba 1 (src/game) and Osoba 2 (src/controls, src/hud,
 * src/assets, src/themes). Uses import.meta.glob so real implementations are picked up
 * automatically as soon as teammates commit them, with lightweight fallbacks in the meantime.
 */
import type {
  AgentId,
  AgentInfo,
  Dir,
  InputSource,
  RaceConfig,
  RaceHandle,
  RaceHooks,
  RaceInput,
  RaceState,
  Theme,
  ThemeId,
} from '../../shared/types.ts';
import { formatDelta, formatSeconds } from './format.ts';
import { startMockRace } from '../mobile/mockRace.ts';

interface GameModule {
  startRace: (container: HTMLElement, config: RaceConfig, hooks: RaceHooks) => RaceHandle;
}
interface ControlsModule {
  createTouchControls: (container: HTMLElement) => InputSource;
  createKeyboardInput?: () => InputSource;
  createTiltControls?: (container: HTMLElement) => InputSource;
  isMotionControlSupported?: () => boolean;
  requestMotionPermissions?: () => Promise<'granted' | 'denied' | 'unsupported'>;
  createGamepadInput?: () => InputSource;
}
interface HudModule {
  createHud: (container: HTMLElement) => { update(state: RaceState): void; destroy(): void };
}
interface AssetsModule {
  AGENTS: Record<AgentId, AgentInfo>;
}
interface ThemesModule {
  THEMES: Partial<Record<ThemeId, Theme>>;
  AVAILABLE_THEMES: Theme[];
}

const gameMods = import.meta.glob<GameModule>('../game/index.ts', { eager: true });
const controlMods = import.meta.glob<ControlsModule>('../controls/index.ts', { eager: true });
const hudMods = import.meta.glob<HudModule>('../hud/index.ts', { eager: true });
const assetMods = import.meta.glob<AssetsModule>('../assets/index.ts', { eager: true });
const themeMods = import.meta.glob<ThemesModule>('../themes/index.ts', { eager: true });

const realGame = gameMods['../game/index.ts'];
const realControls = controlMods['../controls/index.ts'];
const realHud = hudMods['../hud/index.ts'];
const realAssets = assetMods['../assets/index.ts'];
const realThemes = themeMods['../themes/index.ts'];

function makeBadgeSvg(label: string, bg1: string, bg2: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-weight="800" font-size="24">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const FALLBACK_AGENTS: Record<AgentId, AgentInfo> = {
  'claude-code': {
    id: 'claude-code',
    name: 'Claude Code',
    logoUrl: makeBadgeSvg('CC', '#d97757', '#a84a2c'),
    boostDescription: 'Kratko ubrzanje na startu (+30% prvih 1.5 s)',
  },
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    logoUrl: makeBadgeSvg('GP', '#10a37f', '#0a6d55'),
    boostDescription: 'Štit: prva prepreka te ne usporava',
  },
  copilot: {
    id: 'copilot',
    name: 'GitHub Copilot',
    logoUrl: makeBadgeSvg('CP', '#6e40c9', '#2563eb'),
    boostDescription: 'Magnet: privlači tokene iz susednih polja prvih 5 s',
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini',
    logoUrl: makeBadgeSvg('GM', '#4285f4', '#9b72cb'),
    boostDescription: 'Brži prelasci između polja prvih 5 s',
  },
  junie: {
    id: 'junie',
    name: 'JetBrains Junie',
    logoUrl: makeBadgeSvg('JN', '#21d789', '#087cfa'),
    boostDescription: 'Startno ubrzanje (+30% prvih 1.5 s)',
  },
};

const FALLBACK_THEMES: Partial<Record<ThemeId, Theme>> = {
  pycharm: {
    id: 'pycharm',
    name: 'PyCharm',
    gradient: ['#21d789', '#fcf84a'],
    background: '#0d1a14',
    accent: '#21d789',
  },
  intellij: {
    id: 'intellij',
    name: 'IntelliJ IDEA',
    gradient: ['#fe315d', '#087cfa'],
    background: '#160d18',
    accent: '#fe315d',
  },
  webstorm: {
    id: 'webstorm',
    name: 'WebStorm',
    gradient: ['#00cdd7', '#087cfa'],
    background: '#0a1620',
    accent: '#00cdd7',
  },
  goland: {
    id: 'goland',
    name: 'GoLand',
    gradient: ['#00d2ff', '#a15cff'],
    background: '#111024',
    accent: '#00d2ff',
  },
};

const mergedAgents: Record<AgentId, AgentInfo> = { ...FALLBACK_AGENTS };
if (realAssets?.AGENTS) {
  for (const id of Object.keys(FALLBACK_AGENTS) as AgentId[]) {
    const incoming = realAssets.AGENTS[id];
    if (incoming) {
      mergedAgents[id] = {
        ...incoming,
        logoUrl: incoming.logoUrl?.trim() ? incoming.logoUrl : FALLBACK_AGENTS[id].logoUrl,
      };
    }
  }
}

export const AGENTS: Record<AgentId, AgentInfo> = mergedAgents;

export const THEMES: Partial<Record<ThemeId, Theme>> = realThemes?.THEMES ?? FALLBACK_THEMES;

export const AVAILABLE_THEMES: Theme[] =
  realThemes?.AVAILABLE_THEMES ??
  (['pycharm', 'intellij', 'webstorm', 'goland']
    .map((id) => FALLBACK_THEMES[id as ThemeId])
    .filter(Boolean) as Theme[]);

export const USING_MOCK_RACE =
  !realGame || new URLSearchParams(window.location.search).get('mock') === '1';

export function startRaceAdapter(
  container: HTMLElement,
  config: RaceConfig,
  hooks: RaceHooks,
): RaceHandle {
  if (!USING_MOCK_RACE && realGame) {
    return realGame.startRace(container, config, hooks);
  }
  return startMockRace(container, config, hooks);
}

/** Fallback D-pad + Gas button + keyboard arrows/WASD + Space until Osoba 2 pushes src/controls/. */
function createFallbackControls(container: HTMLElement): InputSource {
  let dx: Dir = 0;
  let dy: Dir = 0;
  let gasHeld = false;
  const pressedKeys = new Set<string>();

  const root = document.createElement('div');
  root.className = 'fallback-controls';

  const dpad = document.createElement('div');
  dpad.className = 'fallback-dpad';
  const buttons: Array<{ label: string; x: Dir; y: Dir }> = [
    { label: '↖', x: -1, y: 1 },
    { label: '↑', x: 0, y: 1 },
    { label: '↗', x: 1, y: 1 },
    { label: '←', x: -1, y: 0 },
    { label: '·', x: 0, y: 0 },
    { label: '→', x: 1, y: 0 },
    { label: '↙', x: -1, y: -1 },
    { label: '↓', x: 0, y: -1 },
    { label: '↘', x: 1, y: -1 },
  ];

  const cleanups: Array<() => void> = [];
  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dpad-btn';
    btn.textContent = b.label;
    const onDown = (e: Event) => {
      e.preventDefault();
      dx = b.x;
      dy = b.y;
    };
    const onUp = () => {
      dx = 0;
      dy = 0;
    };
    btn.addEventListener('pointerdown', onDown);
    btn.addEventListener('pointerup', onUp);
    btn.addEventListener('pointercancel', onUp);
    btn.addEventListener('pointerleave', onUp);
    cleanups.push(() => {
      btn.removeEventListener('pointerdown', onDown);
      btn.removeEventListener('pointerup', onUp);
      btn.removeEventListener('pointercancel', onUp);
      btn.removeEventListener('pointerleave', onUp);
    });
    dpad.appendChild(btn);
  }

  const gasBtn = document.createElement('button');
  gasBtn.type = 'button';
  gasBtn.className = 'fallback-gas';
  gasBtn.innerHTML = '<span>GAS</span><span style="font-size:11px;opacity:.75">drži</span>';
  const onGasDown = (e: Event) => {
    e.preventDefault();
    gasHeld = true;
    gasBtn.classList.add('pressed');
  };
  const onGasUp = () => {
    gasHeld = false;
    gasBtn.classList.remove('pressed');
  };
  gasBtn.addEventListener('pointerdown', onGasDown);
  gasBtn.addEventListener('pointerup', onGasUp);
  gasBtn.addEventListener('pointercancel', onGasUp);
  gasBtn.addEventListener('pointerleave', onGasUp);

  root.append(dpad, gasBtn);
  container.appendChild(root);

  const onKeyDown = (e: KeyboardEvent) => {
    pressedKeys.add(e.code);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    pressedKeys.delete(e.code);
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  return {
    read(): RaceInput {
      let kx: Dir = 0;
      let ky: Dir = 0;
      if (pressedKeys.has('ArrowLeft') || pressedKeys.has('KeyA')) kx = -1;
      else if (pressedKeys.has('ArrowRight') || pressedKeys.has('KeyD')) kx = 1;
      if (pressedKeys.has('ArrowUp') || pressedKeys.has('KeyW')) ky = 1;
      else if (pressedKeys.has('ArrowDown') || pressedKeys.has('KeyS')) ky = -1;
      const keyGas = pressedKeys.has('Space') || pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight');

      const outDx: Dir = dx !== 0 ? dx : kx;
      const outDy: Dir = dy !== 0 ? dy : ky;
      // Consume one-shot tap if touch button was released
      return {
        dx: outDx,
        dy: outDy,
        throttle: gasHeld || keyGas ? 1 : 0.45,
      };
    },
    destroy() {
      for (const fn of cleanups) fn();
      gasBtn.removeEventListener('pointerdown', onGasDown);
      gasBtn.removeEventListener('pointerup', onGasUp);
      gasBtn.removeEventListener('pointercancel', onGasUp);
      gasBtn.removeEventListener('pointerleave', onGasUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      root.remove();
    },
  };
}

export function createTouchControlsAdapter(container: HTMLElement): InputSource {
  if (realControls) {
    const touch = realControls.createTouchControls(container);
    const kb = realControls.createKeyboardInput ? realControls.createKeyboardInput() : null;
    const gamepad = realControls.createGamepadInput ? realControls.createGamepadInput() : null;
    if (!kb && !gamepad) return touch;
    return {
      read(): RaceInput {
        const t = touch.read();
        const k = kb?.read();
        const g = gamepad?.read();
        return {
          dx: t.dx !== 0 ? t.dx : k?.dx || g?.dx || 0,
          dy: t.dy !== 0 ? t.dy : k?.dy || g?.dy || 0,
          throttle: Math.max(t.throttle, k?.throttle ?? 0, g?.throttle ?? 0),
        };
      },
      destroy() {
        touch.destroy();
        kb?.destroy();
        gamepad?.destroy();
      },
    };
  }
  return createFallbackControls(container);
}

export function isMotionControlSupportedAdapter(): boolean {
  return realControls?.isMotionControlSupported ? realControls.isMotionControlSupported() : false;
}

export async function requestMotionPermissionsAdapter(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (realControls?.requestMotionPermissions) {
    return realControls.requestMotionPermissions();
  }
  return 'unsupported';
}

export function createTiltControlsAdapter(container: HTMLElement): InputSource {
  if (realControls?.createTiltControls) {
    const tilt = realControls.createTiltControls(container);
    const kb = realControls.createKeyboardInput ? realControls.createKeyboardInput() : null;
    if (!kb) return tilt;
    return {
      read(): RaceInput {
        const t = tilt.read();
        const k = kb.read();
        return {
          dx: t.dx !== 0 ? t.dx : k.dx,
          dy: t.dy !== 0 ? t.dy : k.dy,
          throttle: k.throttle > 0 ? k.throttle : t.throttle,
        };
      },
      destroy() {
        tilt.destroy();
        kb.destroy();
      },
    };
  }
  return createTouchControlsAdapter(container);
}

/** Fallback HUD until Osoba 2 pushes src/hud/index.ts. */
function createFallbackHud(container: HTMLElement): { update(state: RaceState): void; destroy(): void } {
  const root = document.createElement('div');
  root.className = 'fallback-hud';

  const timeEl = document.createElement('span');
  timeEl.className = 'hud-value';
  timeEl.textContent = '0.00 s';

  const coinsEl = document.createElement('span');
  coinsEl.className = 'hud-value';
  coinsEl.style.color = '#ffd166';
  coinsEl.textContent = '0';

  const deltaEl = document.createElement('span');
  deltaEl.className = 'hud-value hud-delta';
  deltaEl.textContent = '--';

  const mkStat = (label: string, valEl: HTMLElement) => {
    const box = document.createElement('div');
    box.className = 'hud-stat';
    const lbl = document.createElement('span');
    lbl.className = 'hud-label';
    lbl.textContent = label;
    box.append(lbl, valEl);
    return box;
  };

  root.append(mkStat('Vreme', timeEl), mkStat('Tokeni', coinsEl), mkStat('Duh', deltaEl));
  container.appendChild(root);

  return {
    update(state: RaceState) {
      timeEl.textContent = formatSeconds(state.timeMs);
      coinsEl.textContent = String(state.coins);
      deltaEl.textContent = formatDelta(state.ghostDeltaMs);
      deltaEl.classList.remove('ahead', 'behind');
      if (state.ghostDeltaMs !== null) {
        deltaEl.classList.add(state.ghostDeltaMs <= 0 ? 'ahead' : 'behind');
      }
    },
    destroy() {
      root.remove();
    },
  };
}

export function createHudAdapter(container: HTMLElement): {
  update(state: RaceState): void;
  destroy(): void;
} {
  if (realHud) return realHud.createHud(container);
  return createFallbackHud(container);
}
