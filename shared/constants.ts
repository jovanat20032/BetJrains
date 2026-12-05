export const SIM_HZ = 60;
export const CELL_SIZE = 3;

export const SPEED_MIN = 20;
export const SPEED_MAX = 60;
export const THROTTLE_RESPONSE = 3;

export const TIMETRAVEL_MIN_MS = 120;
export const TIMETRAVEL_MAX_MS = 400;

export const HIT_RADIUS = 1.2;
export const OBSTACLE_SPEED_MULT = 0.5;
export const OBSTACLE_PENALTY_MS = 700;
export const BOOST_SPEED_MULT = 1.5;
export const BOOST_DURATION_MS = 1500;

export const COIN_VALUE_MS = 500;

export const GHOST_SAMPLE_MS = 100;
export const POS_SCALE = 100;

export const RUN_TICKET_TTL_MS = 5 * 60_000;
export const LIVE_POSITION_HZ = 5;
export const LIVE_PLANE_TIMEOUT_MS = 2000;

export const AGENT_BOOSTS = {
  'claude-code': { type: 'start-speed', durationMs: 1500, speedMult: 1.3 },
  chatgpt: { type: 'shield', count: 1 },
  copilot: { type: 'coin-magnet', durationMs: 5000, radius: 4.5 },
  gemini: { type: 'fast-travel', durationMs: 5000, timetravelMult: 0.6 },
  junie: { type: 'start-speed', durationMs: 1500, speedMult: 1.3 },
} as const;