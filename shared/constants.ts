// Shared physics, scoring, and agent constants for BetJrains.
// Must stay runtime-agnostic: no DOM or Three.js imports.

export const SIM_HZ = 60;                       // fiksni korak simulacije
export const CELL_SIZE = 3;                     // razmak izmedju centara polja (jedinice sveta)

export const SPEED_MIN = 20;                    // brzina pri gasu 0 (avion ne staje)
export const SPEED_MAX = 60;                    // brzina pri gasu 1
export const THROTTLE_RESPONSE = 3;             // koliko brzo brzina prati gas (1/s)

export const TIMETRAVEL_MIN_MS = 120;           // prelazak pri gasu 0
export const TIMETRAVEL_MAX_MS = 400;           // prelazak pri gasu 1

export const HIT_RADIUS = 1.2;                  // rastojanje za pokupljen token / udarac
export const OBSTACLE_SPEED_MULT = 0.5;         // brzina posle udarca
export const OBSTACLE_PENALTY_MS = 700;         // koliko traje usporenje
export const BOOST_SPEED_MULT = 1.5;
export const BOOST_DURATION_MS = 1500;

export const COIN_VALUE_MS = 500;               // korigovano vreme = timeMs - coins * COIN_VALUE_MS

export const GHOST_SAMPLE_MS = 100;
export const POS_SCALE = 100;                   // pozicije u snimku: vrednost * 100, zaokruzeno

export const RUN_TICKET_TTL_MS = 5 * 60_000;
export const LIVE_POSITION_HZ = 5;
export const LIVE_PLANE_TIMEOUT_MS = 2000;      // /screen uklanja avion ako nema paketa 2 s (lokalni tajmer)

export const AGENT_BOOSTS = {
  'claude-code': { type: 'start-speed',   durationMs: 1500, speedMult: 1.3 },
  'chatgpt':     { type: 'shield',        count: 1 },
  // radius u jedinicama sveta: pokriva sva susedna polja, ukljucujuci dijagonalna (CELL_SIZE * sqrt(2) ≈ 4.24)
  'copilot':     { type: 'coin-magnet',   durationMs: 5000, radius: 4.5 },
  'gemini':      { type: 'fast-travel',   durationMs: 5000, timetravelMult: 0.6 },
  // TODO(tim): odrediti jedinstven boost za Junie u PROJECT_CONTEXT.md §4.7 i STATUS.md §3
  'junie':       { type: 'start-speed',   durationMs: 1500, speedMult: 1.3 }, // privremeno
} as const;
