# BetJrains: zajednički interfejsi

Ovaj fajl opisuje sve što delovi aplikacije razmenjuju međusobno. Na osnovu njega se u prvom satu pravi folder `shared/`. Posle toga se folder zaključava: izmene samo uz dogovor celog tima.

Celokupan opis igre je u [PROJECT_CONTEXT.md](./PROJECT_CONTEXT.md). Mrežni/Supabase ugovori su u [API_CONTRACTS.md](./API_CONTRACTS.md), arhitektura u [ARCHITECTURE.md](./ARCHITECTURE.md), status i podela tima u [STATUS.md](./STATUS.md), a detaljni zadaci po osobama u folderu [osobe/](./osobe/).

---

## 1. Ko šta pravi

| Interfejs | Fajl | Pravi | Koristi |
|---|---|---|---|
| Tipovi | `shared/types.ts` | ceo tim | svi |
| Konstante | `shared/constants.ts` | ceo tim | svi |
| Probna staza | `shared/track.test.json` | ceo tim | osoba 1, 4 |
| Lažni podaci | `shared/mocks/` | ceo tim | svi |
| Računanje rezultata | `shared/scoring/` | osoba 4 | osoba 1, server |
| Igra | `src/game/index.ts` | osoba 1 | osoba 3 |
| Kontrole | `src/controls/index.ts` | osoba 2 | osoba 3 (i osoba 1 na probnoj stranici) |
| HUD | `src/hud/index.ts` | osoba 2 | osoba 3 |
| Modeli i teme | `src/assets/`, `src/themes/` | osoba 2 | osoba 1, 3 |
| Prava staza | `shared/track.json` | osoba 2 | osoba 1, 4 (i Deno Edge Functions) |
| Mobilni ekrani i `/screen` | `src/mobile/`, `src/screen/` | osoba 3 | krajnji korisnici |
| Backend klijent i Edge Functions | `src/api/index.ts`, `supabase/` | osoba 4 | osoba 3 |

Važno: **igra (osoba 1) ne zna za kontrole na dodir, HUD ni backend.** Sve to povezuje osoba 3 na ekranu igre. Zato osoba 1 i osoba 2 ne zavise jedna od druge. `shared/` ne sme uvoziti DOM ni Three.js jer isti kod koriste i Vite klijent i Supabase Edge Functions (Deno).

---

## 2. `shared/types.ts`

```ts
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
export type PlaneId = 'claude-plane' | 'chatgpt-spitfire' | 'copilot-concord' | 'gemini-plane' | 'junie-ufo';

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
  planeId?: PlaneId;                   // absent on legacy runs; use the player's selected model
  timeMs: number;
  coins: number;
  scoreMs: number;
  path: GhostPath;
}

// ---------- Igra ----------
export interface RaceOpponent {        // "vs agent" mod (DEC-012)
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
  opponent?: RaceOpponent | null;     // drugi avion (lokalni bot); null/izostavljeno = single player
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
}

export interface RaceHooks {
  onState(state: RaceState): void;
  onPosition(pos: PlanePosition): void;   // pozicija u jedinicama sveta (najvise 10 Hz)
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
  scoreMs: number;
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
  scoreMs: number;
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
}
```

---

## 3. `shared/constants.ts`

Početne vrednosti. Menjaju se tokom podešavanja balansa, ali **samo u ovom fajlu**.

```ts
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

export const AGENT_BOOSTS = {
  'claude-code': { type: 'start-speed',   durationMs: 1500, speedMult: 1.3 },
  'chatgpt':     { type: 'shield',        count: 1 },
  // radius u jedinicama sveta: pokriva sva susedna polja, ukljucujuci dijagonalna (CELL_SIZE * sqrt(2) ≈ 4.24)
  'copilot':     { type: 'coin-magnet',   durationMs: 5000, radius: 4.5 },
  'gemini':      { type: 'fast-travel',   durationMs: 5000, timetravelMult: 0.6 },
  // TODO(tim): odrediti jedinstven boost za Junie u PROJECT_CONTEXT.md §4.7 i STATUS.md §3
  'junie':       { type: 'start-speed',   durationMs: 1500, speedMult: 1.3 }, // privremeno
} as const;
```

Pozicija polja u svetu: `x = (col - 1) * CELL_SIZE`, `y = (level - 1) * CELL_SIZE` (tj. `-3`, `0`, `+3`).

---

## 4. Igra: `src/game/index.ts` (osoba 1)

```ts
export function startRace(
  container: HTMLElement,
  config: RaceConfig,
  hooks: RaceHooks
): RaceHandle;
```

- Igra crta u `container`, sama pravi canvas i prilagođava se veličini.
- Ne poziva backend, ne crta HUD, ne pravi kontrole.
- `result` se razrešava kad avion pređe cilj.
- `destroy()` oslobađa sve resurse (WebGL, osluškivače događaja).

## 5. Kontrole: `src/controls/index.ts` (osoba 2)

```ts
export function createTouchControls(container: HTMLElement): InputSource;
export function createKeyboardInput(): InputSource;   // strelice + razmak/Shift za gas
```

## 6. HUD: `src/hud/index.ts` (osoba 2)

```ts
export function createHud(container: HTMLElement): {
  update(state: RaceState): void;
  destroy(): void;
};
```

## 7. Modeli i teme (osoba 2)

```ts
// src/assets/index.ts
export type ModelName = 'plane' | 'coin' | 'obstacle' | 'boost';
export function loadModel(name: ModelName): Promise<THREE.Object3D | null>;  // null = koristi primitiv
export const AGENTS: Record<AgentId, AgentInfo>;

// src/themes/index.ts
export const THEMES: Partial<Record<ThemeId, Theme>>;  // za MVP popunjene 4 teme (pycharm, intellij, webstorm, goland)
export const AVAILABLE_THEMES: Theme[];                // lista tema koje se prikazuju na ekranu izbora
```

## 8. Backend klijent: `src/api/index.ts` (osoba 4)

```ts
// Upsert igraca u players (validacija 2-16 karaktera + filter psovki).
// Ako existingId nije prosledjen, cita ili generise UUID v4 iz localStorage ('betjrains_player_id').
export function registerPlayer(nickname: string, agent: AgentId, existingId?: string): Promise<Player>;
export function startRun(playerId: string, agent: AgentId, themeId: ThemeId, planeId?: PlaneId): Promise<RunStart>;
export function submitRun(run: RunSubmit): Promise<RunSubmitResult>;
export function getLeaderboard(limit?: number): Promise<LeaderboardEntry[]>;
export function getRunGhost(runId: string): Promise<Ghost | null>; // za /screen idle ponavljanje #1 voznje
export function subscribeLeaderboard(cb: (top: LeaderboardEntry[]) => void): () => void;
export function sendLivePosition(plane: LivePlane): void;          // sam ogranicava na LIVE_POSITION_HZ
export function sendLiveFinish(playerId: string): void;            // salje 'finish' dogadjaj na live-race kanal
export function subscribeLivePlanes(cb: (planes: LivePlane[]) => void): () => void; // lokalno cisti neaktivne posle LIVE_PLANE_TIMEOUT_MS

export interface DuelPeer extends Player { planeId: PlaneId; }
export interface DuelCallbacks {
  onMatch(peer: DuelPeer, startAtMs: number): void;
  onPosition(position: PlanePosition): void;
  onPeerFinished(): void;
  onPeerLeft(): void;
  onError(code: string): void;
}
export interface DuelConnection {
  sendPosition(position: PlanePosition): void;
  finish(): void;
  leave(): void;
}
export function joinDuel(
  player: Player, planeId: PlaneId, opponentNickname: string, callbacks: DuelCallbacks
): DuelConnection;
```

- `src/api/index.ts` mapira TypeScript `camelCase` interfejse iz ovog fajla na Supabase `snake_case` formate iz [API_CONTRACTS.md](./API_CONTRACTS.md).
- `subscribeLivePlanes` meri timeout lokalnim satom na `/screen` (`receivedAt`), nikad satom telefona pošiljaoca.
- `joinDuel` koristi Realtime Presence za uzajamno uparivanje nadimaka i Broadcast za zajednički start i putanje; mock prenosi iste događaje kroz `BroadcastChannel`.
- Izbor između lažne i prave implementacije: promenljiva okruženja `VITE_USE_MOCK_API=true`.

## 9. Računanje rezultata: `shared/scoring/` (osoba 4)

```ts
export function scoreMs(timeMs: number, coins: number): number;
export function countCoins(path: GhostPath, track: TrackData, agent: AgentId): number;
export function coinsAt(path: GhostPath, track: TrackData, agent: AgentId, tMs: number): number;
export function validatePath(
  path: GhostPath,
  track: TrackData,
  timeMs: number,
  agent: AgentId
): { ok: boolean; reason?: string };
export function positionAt(path: GhostPath, tMs: number): PlanePosition;   // interpolacija, vraca jedinice sveta
export function timeAtZ(path: GhostPath, z: number): number | null;        // za ghostDeltaMs na istom z
```

Pravila koja moraju biti identična u igri i na serveru:
- **Pokupljen token / udarac:** kada avion pređe `z` objekta, uzima se interpolirana pozicija `(x, y)` u tom trenutku (`t`). Za tokene se koristi radijus `AGENT_BOOSTS['copilot'].radius` ako je `agent === 'copilot'` i `t <= AGENT_BOOSTS['copilot'].durationMs`, inače `HIT_RADIUS`; za prepreke i boostove uvek `HIT_RADIUS`.
- **Snimanje putanje bez raskoraka (60 Hz vs 100 ms):** pored redovnog uzorka na svakih `GHOST_SAMPLE_MS` (`100 ms`), igra upisuje ključni uzorak i na početku/kraju svakog prelaska polja kao i na samom cilju (`z = track.length_z`). Time linearna interpolacija verno prati putanju čak i kod Gemini boosta (`72 ms`), pa klijent i server dobijaju isti broj tokena.
- **Anti-cheat validacija `timetravel` i brzine (`validatePath`):**
  - Uzima u obzir aktivni boost iz `AGENT_BOOSTS[agent]` (`claude-code`/`junie` startna brzina, `gemini` kraći `timetravel`, `chatgpt` štit).
  - Provera `timetravel` zahteva da svaki prelazak traje `>= TIMETRAVEL_MIN_MS * agentMult` (uz toleranciju). **Gornja granica po gasu se ne proverava:** igra uzima gas iz istog frejma u kome prelazak počinje, a igrač legalno može kratko da pusti gas pri potezu; to se iz snimka pozicije ne vidi (brzina kasni za gasom zbog `THROTTLE_RESPONSE`), pa je takva provera odbijala prave vožnje iz igre (`shared/scoring/game-parity.test.ts`).

---

## 10. Prvi sat: lista

- [ ] Repozitorijum, Vite + TypeScript, struktura foldera
- [ ] `shared/types.ts` i `shared/constants.ts` iz ovog fajla
- [ ] `shared/track.test.json`: oko 20 objekata, dužina oko `1600` za brzo dev testiranje (prava staza `shared/track.json` treba da bude oko `2200–2400` jedinica da bi vožnja trajala ciljanih 30–45 s pri `SPEED_MAX = 60`)
- [ ] `shared/mocks/`: `leaderboard.json`, `ghost.json`, `submitResult.json`
- [ ] Svaki vlasnik pravi prazan fajl svog interfejsa sa ispravnim potpisom (stub)
- [ ] Prazan deploy na Vercel
- [ ] Rute: `/` (aplikacija), `/screen` (glavni ekran), `/dev/game`, `/dev/controls`, `/dev/track`
