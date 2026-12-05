import type { AgentId, PlaneId, Player, ThemeId } from '../../shared/types.ts';
import { checkNickname, type NicknameCheck } from '../../shared/nickname.ts';
import { PLAYER_ID_KEY } from '../api/index.ts';
import { getDefaultPlaneId } from '../assets/planeCatalog.ts';

export const STORAGE_KEYS = {
  PLAYER_ID: PLAYER_ID_KEY,
  NICKNAME: 'betjrains_nickname',
  AGENT: 'betjrains_agent',
  THEME: 'betjrains_theme',
  CONTROL_MODE: 'betjrains_control_mode',
  PENDING_RUNS: 'betjrains_pending_runs',
} as const;

export type ControlMode = 'touch' | 'tilt';

const VALID_AGENTS = new Set<AgentId>(['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie']);
const VALID_THEMES = new Set<ThemeId>([
  'pycharm',
  'intellij',
  'webstorm',
  'goland',
  'rider',
  'clion',
  'rustrover',
  'phpstorm',
]);

/** Format milliseconds as seconds with 2 decimals, e.g. "31.42 s". */
export function formatSeconds(ms: number): string {
  const safe = Number.isFinite(ms) ? ms : 0;
  return `${(safe / 1000).toFixed(2)} s`;
}

/** Format v2 points with thin thousands separators, e.g. "24 310 pts". */
export function formatPoints(points: number): string {
  const safe = Number.isFinite(points) ? Math.round(points) : 0;
  return `${String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} pts`;
}

/** Format ghost adjusted-time delta: negative = ahead of ghost. */
export function formatDelta(deltaMs: number | null): string {
  if (deltaMs === null || !Number.isFinite(deltaMs)) return '--';
  const sign = deltaMs <= 0 ? '-' : '+';
  return `${sign}${(Math.abs(deltaMs) / 1000).toFixed(2)} s`;
}

/**
 * Strip Serbian/Latin diacritics before running shared checkNickname,
 * so variants like "šupak"/"supak" or "pička"/"picka" are both caught cleanly.
 */
function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

const EXTRA_ASCII_BLOCKLIST = ['supak', 'picka'];

export function validateNicknameInput(raw: string): NicknameCheck {
  const direct = checkNickname(raw);
  if (!direct.ok) return direct;
  const ascii = stripDiacritics(direct.nickname);
  const asciiCheck = checkNickname(ascii);
  if (!asciiCheck.ok) return { ok: false, reason: asciiCheck.reason };
  const compact = ascii.toLowerCase().replace(/[^a-z]/g, '');
  if (EXTRA_ASCII_BLOCKLIST.some((w) => compact.includes(w))) {
    return { ok: false, reason: 'profanity' };
  }
  return direct;
}

export function nicknameErrorMessage(reason: 'too_short' | 'too_long' | 'profanity'): string {
  switch (reason) {
    case 'too_short':
      return 'Nadimak mora imati bar 2 karaktera.';
    case 'too_long':
      return 'Nadimak može imati najviše 16 karaktera.';
    case 'profanity':
      return 'Izaberi drugi nadimak.';
  }
}

export interface SavedProfile {
  id: string | null;
  nickname: string | null;
  agent: AgentId | null;
  theme: ThemeId | null;
}

export function loadSavedProfile(): SavedProfile {
  try {
    const id = localStorage.getItem(STORAGE_KEYS.PLAYER_ID);
    const nickname = localStorage.getItem(STORAGE_KEYS.NICKNAME);
    const rawAgent = localStorage.getItem(STORAGE_KEYS.AGENT) as AgentId | null;
    const rawTheme = localStorage.getItem(STORAGE_KEYS.THEME) as ThemeId | null;
    return {
      id: id && id.trim() ? id : null,
      nickname: nickname && nickname.trim() ? nickname : null,
      agent: rawAgent && VALID_AGENTS.has(rawAgent) ? rawAgent : null,
      theme: rawTheme && VALID_THEMES.has(rawTheme) ? rawTheme : null,
    };
  } catch {
    return { id: null, nickname: null, agent: null, theme: null };
  }
}

export function savePlayerProfile(player: Player): void {
  try {
    localStorage.setItem(STORAGE_KEYS.PLAYER_ID, player.id);
    localStorage.setItem(STORAGE_KEYS.NICKNAME, player.nickname);
    localStorage.setItem(STORAGE_KEYS.AGENT, player.agent);
  } catch {
    // Ignore private-browsing storage quota errors
  }
}

export function saveLastTheme(theme: ThemeId): void {
  try {
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
  } catch {
    // Ignore storage errors
  }
}

export function defaultPlaneForAgent(agent: AgentId): PlaneId {
  return getDefaultPlaneId(agent);
}

export function loadControlMode(): ControlMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CONTROL_MODE);
    return raw === 'tilt' ? 'tilt' : 'touch';
  } catch {
    return 'touch';
  }
}

export function saveControlMode(mode: ControlMode): void {
  try {
    localStorage.setItem(STORAGE_KEYS.CONTROL_MODE, mode);
  } catch {
    // Ignore storage errors
  }
}
