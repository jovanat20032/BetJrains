# Architecture — BetJrains

> Technical architecture derived from `docs/PROJECT_CONTEXT.md`. Update both files if the architecture changes.

## 1. Tech Stack

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| Language | **TypeScript** | Shared across frontend, shared logic, and Supabase Edge Functions |
| Build tool | **Vite** | Fast iteration, small bundle (**target < 3 MB** total for fair Wi-Fi) |
| Mobile 3D Game (`/`) | **Three.js** | Oblique behind-and-above 3D camera, 3×3 grid, low-poly models, shader/texture IDE gradients |
| Controls | Custom touch joystick, keyboard & Gamepad API | Portrait two-thumb layout; optional gamepad input in supported desktop browsers and iOS Safari |
| Booth Screen (`/screen`) | Same Vite SPA | Top 10 leaderboard, schematic live track, QR code (`qrcode`), Top 10 celebration overlay, replay of best run when idle |
| Backend & Database | **Supabase** (Postgres, Realtime, Edge Functions) | Postgres for `players`, `run_tickets`, `runs`; Realtime Broadcast for live planes; Edge Functions for anti-cheat & scoring |
| Hosting | **Vercel** or **Netlify** | Automatic public HTTPS (must work over cellular data) |

*(Backup stack noted in spec if needed: Node Fastify + `socket.io` + SQLite.)*

---

## 2. System Design & Data Flow

```text
[Phone SPA: /]                                 [Supabase]                              [Booth Screen: /screen]
  1. Upsert player (localStorage UUID)  ---->  Postgres: players
  2. POST start-run                     ---->  Edge Function: start-run
     <---- { ticket, track_version, ghost }      - inserts run_tickets
                                                 - picks ghost (Section 5.2)
  3. Race (60 Hz fixed timestep)
     - records [t,z,x,y] every 100 ms
     - replays preloaded ghost locally
     - broadcasts pos @ 5 Hz            ---->  Realtime Broadcast ("live-race")  ---->  Live schematic planes
  4. POST submit-run                    ---->  Edge Function: submit-run
     { ticket, time_ms, ghost, ... }             - validates ticket & physics
                                                 - computes coins via shared/track.json
                                                 - inserts into runs (valid=true/false)
     <---- { score_ms, coins, rank,              - Realtime DB change on runs    ---->  Updates Top 10 + triggers
             percentile, is_top_10 }                                                    Top 10 celebration
```

---

## 3. Repository Layout

```text
.
├── docs/                        # Shared team context, specs & module interfaces (00-interfejsi.md)
├── scripts/                     # Mock fixture generator (gen-mocks.ts) & Edge Function sync (sync-functions.mjs)
├── shared/                      # Pure TypeScript code shared by client & Edge Functions
│   ├── track.json               # Hardcoded real track layout (osoba 2; falls back to track.test.json until committed)
│   ├── track.test.json          # Small test track for early dev (track_version: 0)
│   ├── constants.ts             # Physics bounds, T_min/T_max, COIN_VALUE_MS (500), POS_SCALE, AGENT_BOOSTS
│   ├── types.ts                 # Shared DTOs & domain types
│   ├── nickname.ts              # Shared 2–16 char + SR/EN profanity/leetspeak checkNickname()
│   ├── mocks/                   # Generated mock JSON fixtures for VITE_USE_MOCK_API=true
│   └── scoring/                 # Deterministic coin counting, validatePath anti-cheat, ghost interpolation & leaderboard
├── src/                         # Vite frontend SPA (Plain TypeScript, zero UI framework)
│   ├── main.ts                  # Router: / (mobile), /screen (booth), /dev/* (auto-discovers src/dev/*.ts)
│   ├── app/                     # Global styles, format/storage helpers, dynamic adapters for osoba 1 & 2 modules
│   ├── api/                     # Supabase client (api.real.ts), in-browser mock backend (api.mock.ts), track resolver
│   ├── game/                    # [osoba 1] Three.js scene, 60 Hz fixed-step engine, 3×3 grid, timetravel, ghost playback
│   ├── controls/                # [osoba 2] Touch joystick/throttle + keyboard InputSource
│   ├── hud/                     # [osoba 2] In-race HUD overlay
│   ├── assets/                  # [osoba 2] 3D models loader & agent metadata
│   ├── themes/                  # [osoba 2] JetBrains IDE color palettes & gradients
│   ├── mobile/                  # [osoba 3] Mobile flow (Nickname -> Agent -> Theme -> Race -> Result), mockRace, offlineQueue
│   └── screen/                  # [osoba 3] Booth /screen: Top 10 table, 2D live track, idle #1 replay, QR, Top 10 celebration
└── supabase/
    ├── config.toml              # Supabase Edge Function config
    ├── migrations/              # SQL schema (app_config, players, run_tickets, runs), deny-all RLS & RPCs
    └── functions/
        ├── _shared/             # Shared HTTP/CORS and board helpers (synced with shared/ via scripts/sync-functions.mjs)
        ├── register-player/     # Validates nickname & upserts player
        ├── start-run/           # Issues run_ticket & selects ghost
        └── submit-run/          # Atomic ticket claim, anti-cheat verification, server coin counting, rank/percentile
```

> **Important:** `shared/` must stay runtime-agnostic (no DOM/Three.js imports) so both Vite (browser) and Supabase Edge Functions (Deno) can import `track.json`, constants, nickname validation, and coin-counting/validation logic identically.

---

## 4. Core Simulation & Physics Design

- **Fixed Timestep:** 60 Hz (`dt = 1 / 60` s) accumulator loop in `game/` so 60 Hz and 120 Hz phones produce identical physics and fair scores.
- **3×3 Grid:** Columns `0..2` (left, center, right) × Levels `0..2` (bottom, middle, top). All 8 neighbor directions (including diagonals) allowed.
- **Timetravel Transition:**
  - `timetravel_ms = T_min + (T_max - T_min) * gas` (`T_min = 120 ms`, `T_max = 400 ms`, `gas ∈ [0, 1]`).
  - Evaluated when a move begins; changing gas mid-transition does not alter the in-progress move.
  - Diagonal transitions take the same duration as cardinal transitions (simultaneous X/Y interpolation).
  - Queue up to 1 next directional input during an active transition; execute immediately on arrival.
  - Bank/roll visual animation scales inversely with transition time (stronger tilt on faster transitions).
- **Obstacles, Coins, Boosts:**
  - Obstacles slow the plane down (never kill/reset the run) to keep run time predictable (30–45s).
  - Coins reduce adjusted time (`score_ms = time_ms - coins * 500`).
- **Ghost Recording & Playback:**
  - Recorded every `100 ms` as flat integer array `[t, z, x, y, ...]` (~8–10 KB JSON for 45s).
  - Played back with linear interpolation by elapsed race time `t`, rendered at ~40% opacity with pilot logo & nickname.
  - Preloaded before race start so mid-race disconnects never interrupt gameplay.

---

## 5. Database Schema (Supabase Postgres)

```sql
create table players (
  id         uuid primary key,         -- generated on phone, persisted in localStorage
  nickname   text not null,
  agent      text not null,            -- 'claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'
  created_at timestamptz default now()
);

create table run_tickets (
  ticket     uuid primary key default gen_random_uuid(),
  player_id  uuid not null references players(id),
  issued_at  timestamptz default now(),
  used       boolean default false
);

create table runs (
  id            uuid primary key default gen_random_uuid(),
  player_id     uuid not null references players(id),
  agent         text not null,
  theme_id      text not null,         -- 'pycharm', 'intellij', 'webstorm', etc. (visual only)
  track_version int  not null,         -- bump when track.json layout changes
  time_ms       int  not null,         -- finish time in ms
  coins         int  not null,         -- server-computed coin count
  score_ms      int  not null,         -- adjusted time: time_ms - coins * 500
  ghost         jsonb not null,        -- flat int array [t, z, x, y, ...]
  valid         boolean default true,
  created_at    timestamptz default now()
);

create index runs_leaderboard_idx on runs (track_version, score_ms) where valid;
```

### Query & Data Rules
- **Never select `runs.ghost` in leaderboard queries.** Fetch `ghost` by `run.id` only when needed for ghost race or idle best-run replay.
- **Nickname source of truth:** Always join `players.nickname` so nickname updates reflect everywhere.
- **Versioning:** Increment `track_version` whenever `track.json` changes; leaderboard & ghosts filter strictly by current `track_version`.
- **Moderation:** Admin can manually remove/invalidate a run (`valid = false`) or rename/remove an abusive player nickname.

---

## 6. Environment Variables

Never commit `.env`. Document required keys here:

| Variable | Used By | Description |
| :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | Frontend (Vite) | Public Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Frontend (Vite) | Public Supabase anon key (RLS protected) |
| `VITE_APP_PUBLIC_URL` | Booth `/screen` | Public HTTPS URL encoded in the booth QR code |
| `VITE_USE_MOCK_API` | Frontend (Vite, dev) | Set to `true` to use `shared/mocks/` instead of live Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Functions (server only) | Privileged key for validating tickets & writing `runs` |

---

## 7. Performance & QA Checklist
- [ ] Total production bundle `< 3 MB` (`npm run build` check)
- [ ] Tested over HTTPS on iOS Safari and older Android Chrome (two-thumb multi-touch and paired gamepad where available)
- [ ] Verified identical run physics at 60 Hz and 120 Hz refresh rates
- [ ] QR code scannable from 2–3 meters on the booth monitor
