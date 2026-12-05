import type {
  AgentId,
  Ghost,
  LeaderboardEntry,
  LivePlane,
  Player,
  RunStart,
  RunSubmit,
  RunSubmitResult,
  ThemeId,
} from '../../shared/types.ts';

/** Everything src/api exposes (docs/00-interfejsi.md §8). Mock and real implement exactly this. */
export interface Api {
  registerPlayer(nickname: string, agent: AgentId, existingId?: string): Promise<Player>;
  startRun(playerId: string, agent: AgentId, themeId: ThemeId): Promise<RunStart>;
  submitRun(run: RunSubmit): Promise<RunSubmitResult>;
  getLeaderboard(limit?: number): Promise<LeaderboardEntry[]>;
  getRunGhost(runId: string): Promise<Ghost | null>;
  subscribeLeaderboard(cb: (top: LeaderboardEntry[]) => void): () => void;
  sendLivePosition(plane: LivePlane): void;
  sendLiveFinish(playerId: string): void;
  subscribeLivePlanes(cb: (planes: LivePlane[]) => void): () => void;
}

/** Thrown by registerPlayer / submitRun etc. `code` is stable and safe to switch on in the UI. */
export class ApiError extends Error {
  constructor(
    public code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'ApiError';
  }
}
