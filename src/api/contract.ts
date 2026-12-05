import type {
  AgentId,
  Ghost,
  LeaderboardEntry,
  LivePlane,
  Player,
  PlaneId,
  PlanePosition,
  RunStart,
  RunSubmit,
  RunSubmitResult,
  ThemeId,
} from '../../shared/types.ts';

export interface DuelPeer extends Player {
  planeId: PlaneId;
}

/** A duel player's own end-of-race result, sent to the peer so both phones can name a winner. */
export interface DuelFinish {
  points: number;
  crashed: boolean;
  timeMs: number;
}

export interface DuelCallbacks {
  onMatch(peer: DuelPeer, startAtMs: number): void;
  onPosition(position: PlanePosition): void;
  /** `result` is absent only if the peer runs an older client. */
  onPeerFinished(result?: DuelFinish): void;
  onPeerLeft(): void;
  onError(code: string): void;
}

export interface DuelConnection {
  sendPosition(position: PlanePosition): void;
  finish(result?: DuelFinish): void;
  leave(): void;
}

/** Everything src/api exposes (docs/00-interfejsi.md §8). Mock and real implement exactly this. */
export interface Api {
  registerPlayer(nickname: string, agent: AgentId, existingId?: string): Promise<Player>;
  startRun(playerId: string, agent: AgentId, themeId: ThemeId, planeId?: PlaneId): Promise<RunStart>;
  submitRun(run: RunSubmit): Promise<RunSubmitResult>;
  getLeaderboard(limit?: number): Promise<LeaderboardEntry[]>;
  getRunGhost(runId: string): Promise<Ghost | null>;
  subscribeLeaderboard(cb: (top: LeaderboardEntry[]) => void): () => void;
  sendLivePosition(plane: LivePlane): void;
  sendLiveFinish(playerId: string): void;
  subscribeLivePlanes(cb: (planes: LivePlane[]) => void): () => void;
  joinDuel(player: Player, planeId: PlaneId, opponentNickname: string, callbacks: DuelCallbacks): DuelConnection;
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
