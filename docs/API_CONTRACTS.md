# API & Interface Contracts — BetJrains

> Source of truth for shared types, `track.json`, Supabase Edge Functions, Postgres queries, and Realtime payloads. Update this file in the same commit/PR whenever any contract changes.

## 1. Shared Domain Constants & Types (`shared/`)

```ts
export type AgentId = 'claude-code' | 'chatgpt' | 'copilot' | 'gemini' | 'junie';

export type PlaneId =
  | 'claude-plane'
  | 'chatgpt-spitfire'
  | 'copilot-concord'
  | 'gemini-plane'
  | 'junie-ufo';

// Defaults are visual only; changing a plane never changes an agent boost or physics.
export const DEFAULT_PLANE_BY_AGENT: Record<AgentId, PlaneId> = {
  'claude-code': 'claude-plane',
  chatgpt: 'chatgpt-spitfire',
  copilot: 'copilot-concord',
  gemini: 'gemini-plane',
  junie: 'junie-ufo',
};

export type ThemeId =
  | 'pycharm'
  | 'intellij'
  | 'webstorm'
  | 'goland'
  | 'rider'
  | 'clion'
  | 'rustrover'
  | 'phpstorm';

export type GridCol = 0 | 1 | 2;   // 0 = left, 1 = center, 2 = right
export type GridLevel = 0 | 1 | 2; // 0 = bottom, 1 = middle, 2 = top

export const SIM_HZ = 60;
export const CELL_SIZE = 3;
export const TIMETRAVEL_MIN_MS = 120;
export const TIMETRAVEL_MAX_MS = 400;
export const COIN_VALUE_MS = 500;
export const GHOST_SAMPLE_MS = 100;
export const POS_SCALE = 100;
export const LIVE_POSITION_HZ = 5;
```

*(Full physics constants and client `camelCase` module interfaces live in `docs/00-interfejsi.md`; `src/api/` maps between client `camelCase` DTOs and the `snake_case` Supabase wire payloads below.)*

### Shared Track File (`shared/track.json`)
Used identically by the Three.js game client and the `submit-run` Edge Function:

The initial MVP layout is `track_version: 1`, with `length_z: 2300` and `min_possible_time_ms: 34800`. It contains 15 coins, 18 obstacles, and 4 boosts. Any subsequent layout change must increment `track_version` and be coordinated with the server-side importer.

```ts
export type TrackObjectType = 'coin' | 'obstacle' | 'boost';

export interface TrackObject {
  id: string;
  type: TrackObjectType;
  z: number;          // distance along track (world units)
  col: GridCol;       // 0..2
  level: GridLevel;   // 0..2
}

export interface TrackData {
  track_version: number;
  length_z: number;
  min_possible_time_ms: number;
  objects: TrackObject[]; // sorted by z
}
```

### Ghost Trajectory Format
- Flat integer array sampled every `GHOST_SAMPLE_MS` (`100 ms`) **plus keyframes at every grid transition start/end and at the finish line**: `[t, z, x, y, t, z, x, y, ...]`
  - `t`: elapsed race time in `ms` (`0` = countdown end)
  - `z`: forward distance along track in world units × `POS_SCALE` (`100`), rounded
  - `x`: horizontal world position `(col - 1) * CELL_SIZE` (`-3..+3`) × `POS_SCALE` (`100`) → `-300..+300`
  - `y`: vertical world position `(level - 1) * CELL_SIZE` (`-3..+3`) × `POS_SCALE` (`100`) → `-300..+300`
- Typical size for a 45s run: ~450–550 samples × 4 ints ≈ 8–12 KB JSON.

---

## 2. Client Local Storage (`localStorage`)

Persisted on the player's phone so replay doesn't re-ask setup and offline runs survive reloads:
- `betjrains_player_id`: UUID v4 generated once on first visit
- `betjrains_nickname`: validated string (2–16 chars, profanity-filtered)
- `betjrains_agent`: `AgentId`
- `betjrains_theme`: last selected `ThemeId`
- `betjrains_pending_runs`: offline retry queue of unsubmitted `RunSubmit` payloads

---

## 3. Supabase Database / RPC Operations

> **RLS Security Model:** All tables (`app_config`, `players`, `run_tickets`, `runs`) have deny-all RLS for `anon`/`authenticated`. All writes go exclusively through Edge Functions (`service_role`); `anon` may only invoke the read-only `security definer` RPCs below.

### 3.1 Register / Upsert Player (`POST /functions/v1/register-player`)
Called after Nickname + Agent selection (and whenever nickname/agent changes).
- **Request:** `{ id: uuid, nickname: string, agent: AgentId }`
- **Validation:** `checkNickname()` in `shared/nickname.ts` (2–16 chars, SR/EN profanity + leetspeak filter) enforced on both client and server.

### 3.2 Leaderboard Query (RPC: `get_leaderboard(p_limit int default 10)`)
Returns the **best valid run per visible player** (`not players.hidden`) for the current `app_config.track_version` (1 player = 1 row).
- **Critical Rule:** **NEVER include the `ghost` column.**
- **Ordering (v2, DEC-011):** `points DESC, created_at ASC` (higher points win; tie-break: earlier run wins). `score_ms` is kept as a legacy v1 column only.
- **Response item:**
```ts
export interface LeaderboardEntry {
  rank: number;
  run_id: string;
  player_id: string;
  nickname: string;
  agent: AgentId;
  time_ms: number;
  coins: number;
  score_ms: number;   // legacy v1 (corrected time), not used for ranking
  points: number;     // v2 points, ranking key (higher is better)
  crashed: boolean;   // run ended in a crash (2nd unshielded obstacle hit)
  created_at: string;
}
```

### 3.3 Idle Screen Best Run Ghost (RPC: `get_run_ghost(p_run_id uuid)`)
- Fetches a single valid run's `ghost` (`samples`) payload by `run_id` for the current `track_version` (used by `/screen` idle replay of #1).
- Also returns that run's `plane_id`; older runs without the field use a client-side visual fallback.

---

### 3.4 Implementation notes (osoba 4)
- Migrations: `supabase/migrations/20261205000000_init.sql`, `20261206000000_v2_points.sql` (v2: `runs.points`, `runs.crashed`, leaderboard by points; deleted all v1 runs and tickets), `20261207000000_plane_selection.sql` (persist the agent-mapped model with tickets and runs).
- Extra columns: `players.hidden` (admin hides abusive nickname), `players.updated_at`, `run_tickets.agent` and `run_tickets.plane_id` (locked at `start-run`), `run_tickets.used_at`, `runs.ticket` (unique; makes `submit-run` idempotent per ticket), nullable `runs.plane_id` (copied from the claimed ticket; `NULL` on legacy runs), `runs.invalid_reason`.
- `app_config.track_version` (single row) must equal `shared/track.json` `track_version`; bump both together.
- RLS: anon has **no** table access. Reads go only through `SECURITY DEFINER` RPCs:
  - `get_leaderboard(p_limit int default 10)` → rows of §3.2 (`agent` = agent of that run; hidden players excluded).
  - `get_run_ghost(p_run_id uuid)` → `{ run_id, nickname, agent, plane_id, time_ms, coins, score_ms, points, crashed, samples }` (valid, current track, not hidden).
- `claim_ticket(p_ticket, p_player_id)` is service-role only (atomic "mark used") and returns the locked `plane_id` for storage on the run.
- Error responses from all Edge Functions: HTTP 4xx/5xx with `{ "error": "<code>" }` (e.g. `nickname_profanity`, `unknown_player`, `ticket_used`, `ticket_not_found`, `ticket_wrong_player`). The client surfaces them as `ApiError.code`.

## 4. Supabase Edge Functions

### 4.0 `POST /functions/v1/register-player`
- **Request:** `{ "id": "uuid", "nickname": "Jovana", "agent": "copilot" }`
- Validates nickname with `shared/nickname.ts` (2–16 chars after trim, profanity filter) and upserts `players`.
- **Response (`200 OK`):** `{ "id": "uuid", "nickname": "Jovana", "agent": "copilot" }`

### 4.1 `POST /functions/v1/start-run`
Issues a single-use `run_ticket` and selects the opponent ghost before the race starts.

- **Request:**
```json
{
  "player_id": "uuid",
  "agent": "claude-code",
  "theme_id": "pycharm",
  "plane_id": "claude-plane"
}
```
- **Server logic:**
  1. Verify `player_id` exists in `players`.
  2. The client derives `plane_id` from the selected agent using `DEFAULT_PLANE_BY_AGENT`; there is no separate plane picker. Validate the ID against the stable `PlaneId` allowlist (default to the agent's paired plane when omitted), then insert it with the unused `run_tickets` row (`issued_at = now()`).
  3. Select ghost for current `track_version` (from `docs/PROJECT_CONTEXT.md` §5.2):
     - If player has **no prior valid runs**: pick #1 on leaderboard (if any).
     - Otherwise, let `best` = player's best valid `points`:
       1. Find valid runs with `points ∈ (best, best * 1.10]`.
       2. If found: pick the weakest (closest to `best`), or random among the 3 closest.
       3. Else: pick the next better valid run on the leaderboard regardless of gap.
       4. Else (player is #1): pick player's own best run.
       5. Else (empty DB): `ghost: null`.
- **Response (`200 OK`):**
```json
{
  "ticket": "uuid",
  "track_version": 1,
  "plane_id": "chatgpt-spitfire",
  "ghost": {
    "run_id": "uuid",
    "nickname": "Ada",
    "agent": "gemini",
    "plane_id": "gemini-plane",
    "time_ms": 34200,
    "coins": 12,
    "score_ms": 28200,
    "points": 24310,
    "crashed": false,
    "samples": [0, 0, 0, 0, 100, 420, 0, 0]
  }
}
```
*(Note: `ghost` is `null` if no valid runs exist yet.)*
The ticket locks the agent-mapped model; `submit-run` does not accept a client-controlled `plane_id` and stores the ID returned by `claim_ticket`.

---

### 4.2 `POST /functions/v1/submit-run`
Validates the completed (or crashed) run, computes authoritative `coins` and v2 `points`, saves to `runs`, and returns rank + percentile.

- **Request:**
```json
{
  "ticket": "uuid",
  "player_id": "uuid",
  "agent": "claude-code",
  "theme_id": "pycharm",
  "track_version": 1,
  "time_ms": 36400,
  "ghost": [0, 0, 0, 0, 100, 410, 0, 0],
  "crashed": false
}
```
- **Anti-Cheat Checks (Server-Side):**
  1. `ticket` exists, belongs to `player_id`, `used === false`, and is not expired (e.g., `< 5 min` old). Mark `used = true`.
  2. Server wall-clock elapsed time (`now - issued_at`) `>= time_ms` (allowing small network/countdown tolerance if defined).
  3. Last ghost sample `t === time_ms` (within sample tolerance) and `z >= track.length_z * POS_SCALE`. If `crashed: true`, instead the last sample must sit on an obstacle (its `z`, within hit radius + slack). The server replays HP (2 HP, ChatGPT shield, repair kits, 350 ms invulnerability) on clear hits: a run that must have crashed earlier than it ended is rejected (`should_have_crashed`). Every obstacle hit, shielded too, must slow the plane (60% for 2 s).
  4. Speed between consecutive samples never exceeds max physically possible speed (including gas + agent/track boosts).
  5. No grid cell transition completes faster than allowed `timetravel` for the inferred gas/speed (accounting for Gemini 5s boost and `THROTTLE_RESPONSE` inertia so sudden gas release never causes false positives).
  6. `time_ms >= track.min_possible_time_ms` (finished runs only).
  7. Compute `coins` and `points` server-side with `scoreRun()` (`shared/scoring/replay.ts`) from `ghost` + `shared/track.json` + `agent` (Copilot 5 s magnet, track `magnet`, `double-score`): `points = z·10 (+10/m during double-score) + max(0, z − SPEED_MIN·t)·1.5 + coins·100 (200 during double-score) + finish bonus max(0, (60000 − time_ms)·0.1)` (no finish bonus when crashed). Legacy `score_ms = time_ms - coins * 500` is still stored.
  8. Save to `runs` with `valid = true` (or `valid = false` if any check fails; invalid runs never enter leaderboard).
- **Percentile Formula:**
  - Calculated **per unique player** (using each player's best valid `points` for current `track_version`), not per run:
  - `percentile = percentage of other players whose best points < this run's points` (handle 0 other players gracefully, e.g., `100` or `0` — confirm display rule).
- **Response (`200 OK`):**
```json
{
  "run_id": "uuid",
  "valid": true,
  "time_ms": 36400,
  "coins": 10,
  "score_ms": 31400,
  "points": 22840,
  "crashed": false,
  "rank": 7,
  "percentile": 84,
  "is_top_10": true,
  "is_personal_best": true
}
```

---

## 5. Supabase Realtime Contracts

### 5.1 Live Planes Broadcast (Phone → Booth `/screen`)
- **Channel:** `live-race` (Supabase Realtime Broadcast — **no DB writes**)
- **Rate:** 5 times per second (`200 ms`) while racing (`LIVE_POSITION_HZ`)
- **Coordinates:** World units (`z`, `x`, `y` — NOT multiplied by `POS_SCALE`)
- **Events:**
  - `pos`:
    ```json
    {
      "player_id": "uuid",
      "nickname": "Jovana",
      "agent": "claude-code",
      "t": 12400,
      "z": 452.0,
      "x": 0.0,
      "y": 3.0
    }
    ```
  - `finish` (plus local `receivedAt` timeout cleanup on `/screen` after `LIVE_PLANE_TIMEOUT_MS` = `2000 ms` of no updates — never trust phone clock for timeout):
    ```json
    {
      "player_id": "uuid"
    }
    ```

### 5.2 Leaderboard Live Updates (Broadcast + Postgres Changes → Booth `/screen`)
- **Primary:** after every valid run `submit-run` broadcasts event `changed` on channel `leaderboard` (`{ run_id, rank, is_top_10 }`). Needed because anon has no RLS read access to `runs`, so Postgres Changes are not delivered to anon clients.
- The client also polls `get_leaderboard` every 15 s as a safety net for flaky venue Wi-Fi.
- Subscribe on `/screen` to `INSERT` / `UPDATE` on `runs` (filtered by `valid = true` and current `track_version`).
- On new valid run: refresh Top 10 via `get_leaderboard`. If the new run enters Top 10, trigger the full-screen Top 10 celebration overlay (nickname, agent logo, rank) for a few seconds.

### 5.3 Player-vs-player duel (phone ↔ phone)
- **Channel:** `duel:<pair-key>` (one public Realtime channel per normalized, URI-encoded nickname pair; no database writes). It is separate from `live-race`, which remains a 5 Hz phone-to-booth feed.
- **Presence:** each client tracks `{ session_id, player_id, nickname, agent, plane_id, opponent_nickname }`. Pair only two different players when each `opponent_nickname` matches the other `nickname` after trim, Unicode NFC normalization, and case-insensitive comparison. A player cannot match themself.
- **Start event:** `start` carries `{ player_ids: [uuid, uuid], start_at_ms, players: [{ session_id, player_id, nickname, agent, plane_id, opponent_nickname }, ...] }`. The lower sorted player UUID schedules and broadcasts one shared start time; clients begin the built-in three-second countdown at `start_at_ms - 3000`.
- **Position event:** up to 10 times per second while racing, `{ player_id, t, z, x, y }`, with `t` as elapsed race milliseconds and coordinates in world units (not multiplied by `POS_SCALE`). The receiving client appends valid samples in ghost-path format and renders them with the existing transparent ghost plane.
- **Finish event:** `{ player_id }`; leaving the channel / losing presence also signals that the peer departed. The receiving race may continue with the ghost at its last position.
- Duel positions and the `start` event are visual/synchronization data only. They are never used as scoring inputs: each player still obtains their own `run_ticket`, submits their own trajectory, and is independently validated by `submit-run`.
