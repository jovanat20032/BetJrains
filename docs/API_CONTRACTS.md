# API & Interface Contracts — BetJrains

> Source of truth for shared types, `track.json`, Supabase Edge Functions, Postgres queries, and Realtime payloads. Update this file in the same commit/PR whenever any contract changes.

## 1. Shared Domain Constants & Types (`shared/`)

```ts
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

export type GridCol = 0 | 1 | 2;   // 0 = left, 1 = center, 2 = right
export type GridLevel = 0 | 1 | 2; // 0 = bottom, 1 = middle, 2 = top

export const PHYSICS = {
  FIXED_HZ: 60,
  T_MIN_MS: 120,
  T_MAX_MS: 400,
  COIN_BONUS_MS: 500,
  GHOST_SAMPLE_MS: 100,
  LIVE_BROADCAST_HZ: 5,
} as const;
```

### Shared Track File (`shared/track.json`)
Used identically by the Three.js game client and the `submit-run` Edge Function:

```ts
export type TrackObjectType = 'coin' | 'obstacle' | 'boost';

export interface TrackObject {
  id: string;
  type: TrackObjectType;
  z: number;          // distance along track
  col: GridCol;       // 0..2
  level: GridLevel;   // 0..2
}

export interface TrackData {
  track_version: number;
  length_z: number;
  min_possible_time_ms: number;
  objects: TrackObject[];
}
```

### Ghost Trajectory Format
- Flat integer array sampled every `100 ms`: `[t, z, x, y, t, z, x, y, ...]`
  - `t`: elapsed race time in `ms` (`0` = countdown end)
  - `z`: forward distance along track (scaled integer, agree on unit e.g. cm or 1/100 world unit)
  - `x`: horizontal position across columns `0..2` (scaled integer, e.g., `0..2000`)
  - `y`: vertical position across levels `0..2` (scaled integer, e.g., `0..2000`)
- Typical size for a 45s run: ~450 samples × 4 ints ≈ 8–10 KB JSON.

---

## 2. Client Local Storage (`localStorage`)

Persisted on the player's phone so replay doesn't re-ask setup:
- `betjrains_player_id`: UUID v4 generated once on first visit
- `betjrains_nickname`: validated string (2–16 chars, profanity-filtered)
- `betjrains_agent`: `AgentId`

---

## 3. Supabase Database / RPC Operations

### 3.1 Upsert Player (`players` table)
Called after Nickname + Agent selection (and whenever nickname/agent changes).
- **Fields:** `{ id: uuid, nickname: string, agent: AgentId }`
- **Validation:** `nickname.trim().length` between `2` and `16`, profanity filter applied on client and verified on server.

### 3.2 Leaderboard Query (RPC: `get_leaderboard`)
Returns the **best valid run per player** for the current `track_version` (1 player = 1 row).
- **Critical Rule:** **NEVER include the `ghost` column.**
- **Ordering:** `score_ms ASC, created_at ASC` (tie-break: earlier run wins).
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
  score_ms: number;
  created_at: string;
}
```

### 3.3 Idle Screen Best Run Ghost (for `/screen` when nobody is playing)
- Fetch the #1 run's `ghost` payload separately by `run_id` from `runs` (only when needed).

---

## 4. Supabase Edge Functions

### 4.1 `POST /functions/v1/start-run`
Issues a single-use `run_ticket` and selects the opponent ghost before the race starts.

- **Request:**
```json
{
  "player_id": "uuid",
  "agent": "claude-code",
  "theme_id": "pycharm"
}
```
- **Server logic:**
  1. Verify `player_id` exists in `players`.
  2. Insert new unused row into `run_tickets` (`issued_at = now()`).
  3. Select ghost for current `track_version` (from `docs/PROJECT_CONTEXT.md` §5.2):
     - If player has **no prior valid runs**: pick #1 on leaderboard (if any).
     - Otherwise, let `best` = player's best valid `score_ms`:
       1. Find valid runs with `score_ms ∈ [best * 0.90, best)`.
       2. If found: pick the weakest (closest to `best`), or random among the 3 closest.
       3. Else: pick the next better valid run on the leaderboard regardless of gap.
       4. Else (player is #1): pick player's own best run.
       5. Else (empty DB): `ghost: null`.
- **Response (`200 OK`):**
```json
{
  "ticket": "uuid",
  "track_version": 1,
  "ghost": {
    "run_id": "uuid",
    "nickname": "Ada",
    "agent": "gemini",
    "time_ms": 34200,
    "coins": 12,
    "score_ms": 28200,
    "samples": [0, 0, 1000, 1000, 100, 420, 1000, 1000]
  }
}
```
*(Note: `ghost` is `null` if no valid runs exist yet.)*

---

### 4.2 `POST /functions/v1/submit-run`
Validates the completed run, computes authoritative `coins` and `score_ms`, saves to `runs`, and returns rank + percentile.

- **Request:**
```json
{
  "ticket": "uuid",
  "player_id": "uuid",
  "agent": "claude-code",
  "theme_id": "pycharm",
  "track_version": 1,
  "time_ms": 36400,
  "ghost": [0, 0, 1000, 1000, 100, 410, 1000, 1000]
}
```
- **Anti-Cheat Checks (Server-Side):**
  1. `ticket` exists, belongs to `player_id`, `used === false`, and is not expired (e.g., `< 5 min` old). Mark `used = true`.
  2. Server wall-clock elapsed time (`now - issued_at`) `>= time_ms` (allowing small network/countdown tolerance if defined).
  3. Last ghost sample `t === time_ms` (within sample tolerance) and `z >= track.length_z`.
  4. Speed between consecutive samples never exceeds max physically possible speed (including gas + agent/track boosts).
  5. No grid cell transition completes faster than allowed `timetravel` for the inferred speed/gas (accounting for Gemini 5s boost).
  6. `time_ms >= track.min_possible_time_ms`.
  7. Compute `coins` server-side from `ghost` trajectory + `shared/track.json` (accounting for Copilot 5s magnet). Compute `score_ms = time_ms - coins * 500`.
  8. Save to `runs` with `valid = true` (or `valid = false` if any check fails; invalid runs never enter leaderboard).
- **Percentile Formula:**
  - Calculated **per unique player** (using each player's best valid `score_ms` for current `track_version`), not per run:
  - `percentile = percentage of other players whose best score_ms > this run's score_ms` (handle 0 other players gracefully, e.g., `100` or `0` — confirm display rule).
- **Response (`200 OK`):**
```json
{
  "run_id": "uuid",
  "valid": true,
  "time_ms": 36400,
  "coins": 10,
  "score_ms": 31400,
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
- **Rate:** 5 times per second (`200 ms`) while racing
- **Events:**
  - `pos`:
    ```json
    {
      "player_id": "uuid",
      "nickname": "Jovana",
      "agent": "claude-code",
      "t": 12400,
      "z": 4520,
      "col": 1,
      "level": 2
    }
    ```
  - `finish` (or timeout cleanup on `/screen` after e.g. 2s of no updates):
    ```json
    {
      "player_id": "uuid"
    }
    ```

### 5.2 Leaderboard Live Updates (Postgres Changes → Booth `/screen`)
- Subscribe on `/screen` to `INSERT` / `UPDATE` on `runs` (filtered by `valid = true` and current `track_version`).
- On new valid run: refresh Top 10 via `get_leaderboard`. If the new run enters Top 10, trigger the full-screen Top 10 celebration overlay (nickname, agent logo, rank) for a few seconds.
