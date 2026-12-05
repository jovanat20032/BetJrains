// Shared, runtime-agnostic scoring (Vite client + Deno Edge Functions). No DOM / Three.js.
export { scoreMs, countCoins, coinsAt, cellCenter, hitRadius, objectHits } from './coins.ts';
export { positionAt, timeAtZ, crossingAtZ } from './path.ts';
export { validatePath, type ValidateResult } from './validate.ts';
export { bestPerPlayer, compareRows, percentileOf, rankOf, pickGhostRun, type BestRow } from './leaderboard.ts';
