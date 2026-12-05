export type GridCol = 0 | 1 | 2;
export type GridLevel = 0 | 1 | 2;

export type TrackObjectType = 'coin' | 'obstacle' | 'boost';

export interface TrackObject {
  id: string;
  type: TrackObjectType;
  z: number;
  col: GridCol;
  level: GridLevel;
}

export interface TrackData {
  track_version: number;
  length_z: number;
  min_possible_time_ms: number;
  objects: TrackObject[];
}

export type AgentId = 'claude-code' | 'chatgpt' | 'copilot' | 'gemini' | 'junie';

export type ThemeId =
  | 'pycharm'
  | 'intellij'
  | 'webstorm'
  | 'goland'
  | 'rider'
  | 'clion'
  | 'rustrover'
  | 'phpstorm';

export interface Theme {
  id: ThemeId;
  name: string;
  gradient: string[];
  background: string;
  accent: string;
}

export interface AgentInfo {
  id: AgentId;
  name: string;
  logoUrl: string;
  boostDescription: string;
}

export type Dir = -1 | 0 | 1;

export interface RaceInput {
  dx: Dir;
  dy: Dir;
  throttle: number;
}

export interface InputSource {
  read(): RaceInput;
  destroy(): void;
}

export type GhostPath = number[];

export interface Ghost {
  runId: string;
  nickname: string;
  agent: AgentId;
  timeMs: number;
  coins: number;
  scoreMs: number;
  path: GhostPath;
}

export interface RaceConfig {
  track: TrackData;
  ghost: Ghost | null;
  agent: AgentId;
  theme: ThemeId;
  input: InputSource;
}

export interface RaceState {
  timeMs: number;
  coins: number;
  throttle: number;
  ghostDeltaMs: number | null;
  phase: 'countdown' | 'racing' | 'finished';
  countdown: number;
}

export interface PlanePosition {
  t: number;
  z: number;
  x: number;
  y: number;
}

export interface RaceResult {
  timeMs: number;
  coinsClient: number;
  path: GhostPath;
}

export interface RaceHooks {
  onState(state: RaceState): void;
  onPosition(pos: PlanePosition): void;
}

export interface RaceHandle {
  result: Promise<RaceResult>;
  destroy(): void;
}

export interface Player {
  id: string;
  nickname: string;
  agent: AgentId;
}

export interface RunStart {
  ticket: string;
  trackVersion: number;
  ghost: Ghost | null;
}

export interface RunSubmit {
  ticket: string;
  playerId: string;
  agent: AgentId;
  themeId: ThemeId;
  trackVersion: number;
  timeMs: number;
  path: GhostPath;
}

export interface RunSubmitResult {
  runId: string;
  valid: boolean;
  timeMs: number;
  coins: number;
  scoreMs: number;
  rank: number | null;
  percentile: number;
  isPersonalBest: boolean;
  isTop10: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  runId: string;
  playerId: string;
  nickname: string;
  agent: AgentId;
  timeMs: number;
  coins: number;
  scoreMs: number;
  createdAt: string;
}

export interface LivePlane {
  playerId: string;
  nickname: string;
  agent: AgentId;
  t: number;
  z: number;
  x: number;
  y: number;
}