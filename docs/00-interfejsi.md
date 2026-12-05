# BetJrains: zajednički interfejsi

Ovaj fajl opisuje sve što delovi aplikacije razmenjuju međusobno. Na osnovu njega se u prvom satu pravi folder `shared/`. Posle toga se folder zaključava: izmene samo uz dogovor celog tima.

Celokupan opis igre je u [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md). Zadaci po osobama su u ostalim fajlovima ovog foldera.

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
| Prava staza | `tracks/track.json` | osoba 2 | osoba 1, 4 |
| Backend klijent | `src/api/index.ts` | osoba 4 | osoba 3 |

Važno: **igra (osoba 1) ne zna za kontrole na dodir, HUD ni backend.** Sve to povezuje osoba 3 na ekranu igre. Zato osoba 1 i osoba 2 ne zavise jedna od druge.

---

## 2. `shared/types.ts`

```ts
// ---------- Mreza i staza ----------
export type Col = 0 | 1 | 2;          // 0 = levo, 1 = centar, 2 = desno
export type Row = 0 | 1 | 2;          // 0 = dole, 1 = sredina, 2 = gore

export type TrackObjectType = 'coin' | 'obstacle' | 'boost';

export interface TrackObject {
  type: TrackObjectType;
  z: number;                          // pozicija duz staze, u jedinicama sveta
  col: Col;
  row: Row;
}

export interface Track {
  version: number;                    // povecava se pri svakoj izmeni staze
  length: number;                     // duzina staze (z cilja)
  objects: TrackObject[];             // sortirano po z
}

// ---------- Agenti i teme ----------
export type AgentId = 'claude-code' | 'chatgpt' | 'copilot' | 'gemini' | 'junie';
export type ThemeId = 'pycharm' | 'intellij' | 'webstorm' | 'goland';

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
export type GhostPath = number[];     // ravan niz [t, z, x, y, t, z, x, y, ...], celi brojevi
                                      // t u ms, z/x/y pomnozeni sa POS_SCALE i zaokruzeni

export interface Ghost {
  runId: string;
  nickname: string;
  agent: AgentId;
  timeMs: number;
  coins: number;
  scoreMs: number;
  path: GhostPath;
}

// ---------- Igra ----------
export interface RaceConfig {
  track: Track;
  ghost: Ghost | null;
  agent: AgentId;
  theme: ThemeId;
  input: InputSource;
}

export interface RaceState {          // za HUD, salje se vise puta u sekundi
  timeMs: number;
  coins: number;
  throttle: number;
  ghostDeltaMs: number | null;        // < 0 znaci da je igrac ispred duha
  phase: 'countdown' | 'racing' | 'finished';
  countdown: number;                  // 3, 2, 1, 0
}

export interface PlanePosition {
  t: number;                          // ms
  z: number;
  x: number;
  y: number;
}

export interface RaceResult {
  timeMs: number;
  coinsClient: number;                // broj koji je igra izbrojala; konacan broj racuna server
  path: GhostPath;
}

export interface RaceHooks {
  onState(state: RaceState): void;
  onPosition(pos: PlanePosition): void;   // najvise 10 puta u sekundi
}

export interface RaceHandle {
  result: Promise<RaceResult>;
  destroy(): void;
}

// ---------- Backend ----------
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
  theme: ThemeId;
  timeMs: number;
  path: GhostPath;
}

export interface RunSubmitResult {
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
  playerId: string;
  nickname: string;
  agent: AgentId;
  timeMs: number;
  coins: number;
  scoreMs: number;
}

export interface LivePlane {
  playerId: string;
  nickname: string;
  agent: AgentId;
  z: number;
  x: number;
  y: number;
  sentAt: number;                     // Date.now()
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
export const OBSTACLE_SPEED_MULT = 0.5;         // brzina posle udarca
export const OBSTACLE_PENALTY_MS = 700;         // koliko traje usporenje
export const BOOST_SPEED_MULT = 1.5;
export const BOOST_DURATION_MS = 1500;

export const COIN_VALUE_MS = 500;               // korigovano vreme = timeMs - coins * COIN_VALUE_MS

export const GHOST_SAMPLE_MS = 100;
export const POS_SCALE = 100;                   // pozicije u snimku: vrednost * 100, zaokruzeno

export const RUN_TICKET_TTL_MS = 5 * 60_000;
export const LIVE_POSITION_HZ = 5;

export const AGENT_BOOSTS = {
  'claude-code': { type: 'start-speed',   durationMs: 1500, value: 1.3 },
  'chatgpt':     { type: 'shield',        count: 1 },
  'copilot':     { type: 'coin-magnet',   durationMs: 5000, value: 1.5 },
  'gemini':      { type: 'fast-travel',   durationMs: 5000, value: 0.6 },
  'junie':       { type: 'start-speed',   durationMs: 1500, value: 1.3 }, // privremeno
} as const;
```

Pozicija polja u svetu: `x = (col - 1) * CELL_SIZE`, `y = (row - 1) * CELL_SIZE`.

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
export const THEMES: Record<ThemeId, Theme>;
```

## 8. Backend klijent: `src/api/index.ts` (osoba 4)

```ts
export function registerPlayer(nickname: string, agent: AgentId, existingId?: string): Promise<Player>;
export function startRun(playerId: string): Promise<RunStart>;
export function submitRun(run: RunSubmit): Promise<RunSubmitResult>;
export function getLeaderboard(limit?: number): Promise<LeaderboardEntry[]>;
export function subscribeLeaderboard(cb: (top: LeaderboardEntry[]) => void): () => void;
export function sendLivePosition(plane: LivePlane): void;          // sam ogranicava na LIVE_POSITION_HZ
export function subscribeLivePlanes(cb: (planes: LivePlane[]) => void): () => void;
```

Izbor između lažne i prave implementacije: promenljiva okruženja `VITE_USE_MOCK_API=true`.

## 9. Računanje rezultata: `shared/scoring/` (osoba 4)

```ts
export function scoreMs(timeMs: number, coins: number): number;
export function countCoins(path: GhostPath, track: Track): number;
export function validatePath(path: GhostPath, track: Track, timeMs: number): { ok: boolean; reason?: string };
export function positionAt(path: GhostPath, tMs: number): PlanePosition;   // interpolacija, koristi i duh
```

Pravilo za pokupljen token ili udarac (isto u igri i na serveru): kada avion pređe `z` objekta, uzima se njegova pozicija `x, y` u tom trenutku (interpolacija), i ako je rastojanje do centra polja objekta manje od `HIT_RADIUS`, objekat je pogođen.

---

## 10. Prvi sat: lista

- [ ] Repozitorijum, Vite + TypeScript, struktura foldera
- [ ] `shared/types.ts` i `shared/constants.ts` iz ovog fajla
- [ ] `shared/track.test.json`: oko 20 objekata, dužina oko 1600
- [ ] `shared/mocks/`: `leaderboard.json`, `ghost.json`, `submitResult.json`
- [ ] Svaki vlasnik pravi prazan fajl svog interfejsa sa ispravnim potpisom (stub)
- [ ] Prazan deploy na Vercel
- [ ] Rute: `/` (aplikacija), `/screen` (glavni ekran), `/dev/game`, `/dev/controls`, `/dev/track`
