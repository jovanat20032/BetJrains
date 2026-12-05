// Shared physics, scoring, and agent constants for BetJrains.
// Must stay runtime-agnostic: no DOM or Three.js imports.
import type { AgentId, PlaneId } from './types';

export const SIM_HZ = 60;                       // fiksni korak simulacije
export const CELL_SIZE = 3;                     // razmak izmedju centara polja (jedinice sveta)

export const SPEED_MIN = 20;                    // brzina pri gasu 0 (avion ne staje)
export const SPEED_MAX = 60;                    // brzina pri gasu 1
export const THROTTLE_RESPONSE = 3;             // koliko brzo brzina prati gas (1/s)

export const TIMETRAVEL_MIN_MS = 120;           // prelazak pri gasu 0
export const TIMETRAVEL_MAX_MS = 400;           // prelazak pri gasu 1

export const HIT_RADIUS = 1.2;                  // rastojanje za pokupljen token / udarac
export const OBSTACLE_SPEED_MULT = 0.6;         // brzina posle udarca (60%)
export const OBSTACLE_PENALTY_MS = 2000;        // koliko traje privremeno usporenje (2 s)
export const OBSTACLE_INVULN_MS = 350;          // kratka zastita da 2x1/2x2 blok ne udari 2x u istom frejmu
export const MAX_HP = 2;                        // 2 HP: 1. hit uspori + dim, 2. hit obara avion

export const BOOST_SPEED_MULT = 1.5;
export const BOOST_DURATION_MS = 1500;

export const POWERUP_DURATION_MS = 3000;        // magnet i x2 multiplier traju 3 s
export const TRACK_MAGNET_RADIUS = 10;          // pokriva ceo 3x3 grid (maks. dijagonala ugla do ugla ≈ 8.49)
export const TRACK_MAGNET_Z_AHEAD = 1;          // magnet privlaci tokene u liniji aviona i do ~1m ispred

export const COIN_VALUE_MS = 500;               // legacy korigovano vreme (do prelaska backenda na poene)
export const SCORE_PER_METER = 10;              // +10 poena po predjenom metru
export const SCORE_SPEED_BONUS_RATE = 1.5;      // blagi bonus za brzinu iznad SPEED_MIN
export const COIN_SCORE = 100;                  // +100 poena po tokenu (+200 uz double-score)
export const DOUBLE_SCORE_MULT = 2;             // mnozilac dok traje double-score powerup
export const FINISH_TIME_REF_MS = 60_000;       // referentno vreme za bonus na cilju
export const FINISH_BONUS_PER_MS = 0.1;         // 100 poena po sekundi ispod 60 s (samo ako prodje cilj)

export const GHOST_SAMPLE_MS = 100;
export const POS_SCALE = 100;                   // pozicije u snimku: vrednost * 100, zaokruzeno

export const RUN_TICKET_TTL_MS = 5 * 60_000;
export const LIVE_POSITION_HZ = 5;
export const LIVE_PLANE_TIMEOUT_MS = 2000;      // /screen uklanja avion ako nema paketa 2 s (lokalni tajmer)

export const DEFAULT_PLANE_ID: PlaneId = 'claude-plane';
export const DEFAULT_PLANE_BY_AGENT: Record<AgentId, PlaneId> = {
  'claude-code': 'claude-plane',
  chatgpt: 'chatgpt-spitfire',
  copilot: 'copilot-concord',
  gemini: 'gemini-plane',
  junie: 'junie-ufo',
};
export const PLANE_IDS: readonly PlaneId[] = [
  'claude-plane',
  'chatgpt-spitfire',
  'copilot-concord',
  'gemini-plane',
  'junie-ufo',
];

export function isPlaneId(value: unknown): value is PlaneId {
  return typeof value === 'string' && (PLANE_IDS as readonly string[]).includes(value);
}

export const AGENT_BOOSTS = {
  'claude-code': { type: 'start-speed',   durationMs: 1500, speedMult: 1.3 },
  'chatgpt':     { type: 'shield',        count: 1 },
  // radius u jedinicama sveta: pokriva sva susedna polja, ukljucujuci dijagonalna (CELL_SIZE * sqrt(2) ≈ 4.24)
  'copilot':     { type: 'coin-magnet',   durationMs: 5000, radius: 4.5 },
  'gemini':      { type: 'fast-travel',   durationMs: 5000, timetravelMult: 0.6 },
  // TODO(tim): odrediti jedinstven boost za Junie u PROJECT_CONTEXT.md §4.7 i STATUS.md §3
  'junie':       { type: 'start-speed',   durationMs: 1500, speedMult: 1.3 }, // privremeno
} as const;
