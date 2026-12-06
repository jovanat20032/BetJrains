// Shared domain types for BetJrains (used by both Vite client and Deno Edge Functions).
// Must stay runtime-agnostic: no DOM or Three.js imports.

// ---------- Mreza i staza ----------
export type GridCol = 0 | 1 | 2;      // 0 = levo, 1 = centar, 2 = desno
export type GridLevel = 0 | 1 | 2;    // 0 = dole, 1 = sredina, 2 = gore

export type TrackObjectType =
  | 'coin'
  | 'obstacle'
  | 'boost'
  | 'magnet'
  | 'double-score'
  | 'repair-kit';

export type ObstacleVariant = 'merge-conflict' | 'syntax-error' | 'indexing' | 'segfault';
export type ActivePowerupType = 'magnet' | 'double-score';

export interface TrackObject {
  id: string;
  type: TrackObjectType;
  z: number;                          // pozicija duz staze, u jedinicama sveta
  col: GridCol;
  level: GridLevel;
  variant?: ObstacleVariant;          // samo za obstacle (vizuelna dev etiketa)
  groupId?: string;                   // opcioni ID za spajanje 2x1 / 1x2 / 2x2 roadblock celija u 3D
}

export interface TrackData {
  track_version: number;              // povecava se pri svakoj izmeni staze
  length_z: number;                   // duzina staze (z cilja), jedinice sveta
  min_possible_time_ms: number;       // fizicki moguc minimum vremena za stazu
  objects: TrackObject[];             // sortirano po z
}

// ---------- Agenti i teme ----------
export type AgentId = 'claude-code' | 'chatgpt' | 'copilot' | 'gemini' | 'junie';
export type PlaneId =
  | 'claude-plane'
  | 'chatgpt-spitfire'
  | 'copilot-concord'
  | 'gemini-plane'
  | 'junie-ufo';

// MVP implementira prve 4 teme; unija podrzava sve IDE teme iz API_CONTRACTS.md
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
  name: string;                       // naziv za prikaz
  gradient: string[];                 // 2-3 boje, hex
  background: string;                 // hex
  accent: string;                     // hex, za tokene i isticanje
}

export interface AgentInfo {
  id: AgentId;
  name: string;                       // naziv za prikaz
  logoUrl: string;
  boostDescription: string;           // kratak opis za ekran izbora
}

// ---------- Kontrole ----------
export type Dir = -1 | 0 | 1;

export interface RaceInput {
  dx: Dir;                            // -1 levo, 0, 1 desno
  dy: Dir;                            // -1 dole, 0, 1 gore
  throttle: number;                   // 0..1
}

export interface InputSource {
  read(): RaceInput;                  // igra poziva u svakom koraku simulacije
  destroy(): void;
}

// ---------- Duh ----------
// Ravan niz celih brojeva [t, z, x, y, t, z, x, y, ...]:
// - t u ms (0 = kraj odbrojavanja)
// - z/x/y u jedinicama sveta pomnozenim sa POS_SCALE (100) i zaokruzenim
//   (x i y za centre polja su -300, 0, +300)
// Snima se na svakih GHOST_SAMPLE_MS + kljucni frejm na pocetku/kraju prelaska i na cilju.
export type GhostPath = number[];

export interface Ghost {
  runId: string;
  nickname: string;
  agent: AgentId;
  planeId?: PlaneId;                   // absent on legacy runs; use the current selection visually
  timeMs: number;
  coins: number;
  scoreMs: number;                    // legacy korigovano vreme (v1); rangira se po `points`
  points: number;                     // v2 poeni (DEC-011), veci je bolji
  crashed: boolean;
  path: GhostPath;
  live?: boolean;                     // 1v1 duel: path se puni uzivo preko mreze (scena ekstrapolira kraj)
}

// ---------- Igra ----------
export interface RaceOpponent {        // "vs agent" mod: lokalni AI avion na istoj stazi (DEC-012)
  nickname: string;
  agent: AgentId;
}

export interface RaceConfig {
  track: TrackData;
  ghost: Ghost | null;
  agent: AgentId;
  planeId: PlaneId;
  theme: ThemeId;
  input: InputSource;
  opponent?: RaceOpponent | null;     // ako postoji: drugi avion, polje u kom je jedan avion drugi ne moze da zauzme
}

export interface RaceState {          // za HUD, salje se vise puta u sekundi
  timeMs: number;
  coins: number;
  throttle: number;
  // Razlika korigovanog vremena na trenutnom z igraca:
  // (timeMs - coins * COIN_VALUE_MS) - (ghostTimeAtZ - ghostCoinsAtZ * COIN_VALUE_MS)
  // < 0 znaci da je igrac ispred duha; null ako nema duha ili duh jos nije dostigao z
  ghostDeltaMs: number | null;
  phase: 'countdown' | 'racing' | 'finished';
  countdown: number;                  // 3, 2, 1, 0
  score?: number;                     // live poeni od pocetka trke (v2, igra uvek popunjava)
  hp?: number;                        // 0..MAX_HP (2 = ok, 1 = dimi se, 0 = pao)
  maxHp?: number;                     // MAX_HP (2)
  crashed?: boolean;                  // true ako je avion pao na 2. udarcu
  activePowerup?: ActivePowerupType | null;
  activePowerupMs?: number;           // preostalo trajanje aktivnog power-upa u ms
}

export interface PlanePosition {      // UVEK u jedinicama sveta (NE mnoziti sa POS_SCALE)
  t: number;                          // ms
  z: number;                          // jedinice sveta (0 .. track.length_z)
  x: number;                          // jedinice sveta (-CELL_SIZE .. +CELL_SIZE)
  y: number;                          // jedinice sveta (-CELL_SIZE .. +CELL_SIZE)
}

export interface RaceResult {
  timeMs: number;
  coinsClient: number;                // broj koji je igra izbrojala; konacan broj racuna server
  path: GhostPath;
  scoreClient?: number;               // live poeni izracunati na klijentu (konacan skor racuna server)
  crashed?: boolean;                  // true ako je avion pao pre cilja (score se i dalje upisuje)
  distanceZ?: number;                 // predjena distanca u jedinicama sveta (do cilja ili mesta pada)
  opponent?: OpponentResult;          // samo "vs agent": konacan rezultat agenta (ne salje se serveru)
}

export interface OpponentResult {     // "vs agent" (DEC-012): rezultat agenta, istim pravilom kao 1v1
  points: number;
  crashed: boolean;
  timeMs: number;
}

export interface RaceHooks {
  onState(state: RaceState): void;
  onPosition(pos: PlanePosition): void;   // pozicija u jedinicama sveta (najvise 10 Hz)
  onOpponentEnd?(result: OpponentResult): void; // "vs agent": agent je stigao do cilja ili pao tokom trke
}

export interface RaceHandle {
  result: Promise<RaceResult>;
  destroy(): void;
}

// ---------- Backend (src/api/ mapira camelCase <-> snake_case iz API_CONTRACTS.md) ----------
export interface Player {
  id: string;                         // UUID v4 sacuvan u localStorage (betjrains_player_id)
  nickname: string;
  agent: AgentId;
}

export interface RunStart {
  ticket: string;
  trackVersion: number;
  planeId: PlaneId;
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
  crashed?: boolean;                  // true ako je avion pao pre cilja (score se i dalje upisuje)
}

export interface RunSubmitResult {
  runId: string;
  valid: boolean;
  timeMs: number;
  coins: number;                      // izracunao server
  scoreMs: number;                    // legacy korigovano vreme (v1)
  points: number;                     // v2 poeni koje je izracunao server (veci je bolji)
  crashed: boolean;
  rank: number | null;                // mesto igraca na tabeli (po najboljem rezultatu)
  percentile: number;                 // 0..100, "bolji si od X% igraca"
  isPersonalBest: boolean;
  isTop10: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  runId: string;                      // potrebno za dohvatanje duha najbolje voznje na /screen
  playerId: string;
  nickname: string;
  agent: AgentId;
  timeMs: number;
  coins: number;
  scoreMs: number;                    // legacy korigovano vreme (v1)
  points: number;                     // v2 poeni, po njima se rangira (veci je bolji)
  crashed: boolean;
  createdAt: string;                  // ISO timestamp (tie-break: raniji rezultat je bolji)
}

export interface LivePlane {          // UVEK u jedinicama sveta (NE mnoziti sa POS_SCALE)
  playerId: string;
  nickname: string;
  agent: AgentId;
  t: number;                          // ms od starta trke
  z: number;                          // jedinice sveta
  x: number;                          // jedinice sveta
  y: number;                          // jedinice sveta
  score?: number;                     // live v2 poeni (samo prikaz na /screen; server ih ne koristi)
}
