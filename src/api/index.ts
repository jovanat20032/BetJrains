// Public backend client (docs/00-interfejsi.md §8). Pick implementation with VITE_USE_MOCK_API.
// If Supabase env vars are missing, falls back to the mock so `npm run dev` always works.
import type { Api } from './contract.ts';
import { mockApi } from './api.mock.ts';
import { realApi } from './api.real.ts';

export { ApiError } from './contract.ts';
export type { DuelCallbacks, DuelConnection, DuelFinish, DuelPeer } from './contract.ts';
export { PLAYER_ID_KEY } from './common.ts';

const env = import.meta.env;
export const USING_MOCK_API: boolean =
  env.VITE_USE_MOCK_API === 'true' || !env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY;

const api: Api = USING_MOCK_API ? mockApi : realApi;

export const registerPlayer: Api['registerPlayer'] = (...a) => api.registerPlayer(...a);
export const startRun: Api['startRun'] = (...a) => api.startRun(...a);
export const submitRun: Api['submitRun'] = (...a) => api.submitRun(...a);
export const getLeaderboard: Api['getLeaderboard'] = (...a) => api.getLeaderboard(...a);
export const getRunGhost: Api['getRunGhost'] = (...a) => api.getRunGhost(...a);
export const subscribeLeaderboard: Api['subscribeLeaderboard'] = (...a) => api.subscribeLeaderboard(...a);
export const sendLivePosition: Api['sendLivePosition'] = (...a) => api.sendLivePosition(...a);
export const sendLiveFinish: Api['sendLiveFinish'] = (...a) => api.sendLiveFinish(...a);
export const subscribeLivePlanes: Api['subscribeLivePlanes'] = (...a) => api.subscribeLivePlanes(...a);
export const joinDuel: Api['joinDuel'] = (...a) => api.joinDuel(...a);
