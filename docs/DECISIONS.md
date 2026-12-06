# Technical & Design Decisions Log — BetJrains

> Short record of settled choices from `docs/PROJECT_CONTEXT.md` and ongoing development so teammates and AI agents stay consistent.

## Format
`### [DEC-XXX] Short Title (YYYY-MM-DD)`
- **Decision:** What we chose.
- **Why:** Brief rationale.
- **Impact:** What this means for code/teammates.

---

### [DEC-001] Git-Tracked Shared Agent Context (2026-12-05)
- **Decision:** Share JetBrains Air context across the 4-person team via `AGENTS.md`, `docs/`, and `.agents/skills/` in Git.
- **Why:** Team is not on Air Teams; Git keeps all 4 local Air agent sessions aligned.
- **Impact:** `docs/PROJECT_CONTEXT.md` is the canonical spec; run `/catch-up` after `git pull` and `/sync-context` before pushing.

### [DEC-002] Single Vite + TypeScript + Three.js SPA for Phone and Booth Screen (2026-12-05)
- **Decision:** Build both the mobile 3D game (`/`) and the booth display (`/screen`) in a single TypeScript + Vite + Three.js app deployed on Vercel/Netlify (HTTPS).
- **Why:** Oblique 3×3 airplane view is natural in low-poly 3D; one repo/deploy is fastest for a hackathon; public HTTPS is required for mobile data.
- **Impact:** Keep total client bundle under ~3 MB for unreliable fair Wi-Fi; test touch controls on iOS Safari and older Android.

### [DEC-003] Supabase Backend + Realtime Broadcast + Edge Functions (2026-12-05)
- **Decision:** Use Supabase Postgres for persistence, Edge Functions for `start-run` / `submit-run`, Realtime DB changes for leaderboard updates, and Realtime Broadcast (5 Hz) for live planes on `/screen`.
- **Why:** Eliminates building a custom WebSocket server while avoiding DB writes for 5 Hz live airplane telemetry.
- **Impact:** Shared validation/coin logic in `shared/` must be pure TypeScript compatible with both Vite and Deno Edge Functions.

### [DEC-004] Single Hardcoded Track (`track.json`) Across All IDE Visual Themes (2026-12-05)
- **Decision:** All JetBrains IDE themes (PyCharm, IntelliJ, WebStorm, etc.) share the exact same hardcoded track layout (`track.json`, versioned via `track_version`). Themes differ only visually (gradients/palette).
- **Why:** Enables one unified leaderboard, cross-theme ghost races, and single percentile calculation across all attendees.
- **Impact:** Bump `track_version` whenever `track.json` layout changes; all leaderboard/ghost queries must filter by current `track_version`.

### [DEC-005] Fixed 60 Hz Simulation Timestep & Inverse-Gas Timetravel Mechanic (2026-12-05)
- **Decision:** Run physics at a fixed simulation step (60 Hz) and compute grid transition duration as `timetravel = T_min + (T_max - T_min) * gas` (`120 ms` to `400 ms`), locked at transition start with 1 buffered input.
- **Why:** Ensures fairness between 60 Hz and 120 Hz phones and creates the core speed-vs-maneuverability tradeoff.
- **Impact:** Never tie gameplay movement directly to `requestAnimationFrame` delta time; obstacles slow the plane rather than killing the player.

### [DEC-006] Server-Authoritative Anti-Cheat via `run_ticket` & Shared Trajectory Validation (2026-12-05)
- **Decision:** Issue single-use `run_ticket` before each race; validate timing/physics and recompute `coins` and `score_ms` on the server from the submitted `[t,z,x,y]` ghost + `track.json`. Save failed runs as `valid = false`.
- **Why:** Conference attendees are developers who will try spoofing scores from DevTools/console.
- **Impact:** Client-side coin counts are for HUD display only and never trusted by the leaderboard.

### [DEC-007] Exclude `ghost` Column from Leaderboard Queries & Preload Ghosts (2026-12-05)
- **Decision:** Never select `runs.ghost` in leaderboard queries; fetch the selected ghost separately in `start-run` before the race starts.
- **Why:** Each ghost is ~8–10 KB JSON; excluding it keeps leaderboard queries tiny and fast, and preloading lets races finish even if Wi-Fi drops mid-run.
- **Impact:** Use a dedicated leaderboard RPC/view without `ghost`, and never fetch ghosts mid-race.

### [DEC-008] Plain TypeScript DOM for Mobile & Booth Screens (2026-12-05)
- **Decision:** Build `src/mobile/`, `src/screen/`, and `src/app/` in Plain TypeScript (zero UI framework) with dynamic `import.meta.glob` adapters for Osoba 1 & 2 modules.
- **Why:** Adds 0 KB framework overhead toward the `< 3 MB` budget, avoids JSX/config churn in `vite.config.ts`/`tsconfig.json`, and integrates cleanly with imperative `HTMLElement` mounts (`startRace`, `createTouchControls`, `createHud`).
- **Impact:** Teammates can commit `src/game/index.ts`, `src/controls/index.ts`, `src/hud/index.ts`, `src/assets/index.ts`, and `src/themes/index.ts` without modifying Osoba 3's files.

### [DEC-009] Deny-All RLS with Edge-Function-Only Writes & Idempotent Tickets (2026-12-05)
- **Decision:** Lock all Supabase tables (`app_config`, `players`, `run_tickets`, `runs`) with deny-all RLS for `anon`, route all writes (`register-player`, `start-run`, `submit-run`) through Edge Functions using `service_role`, claim tickets atomically via `claim_ticket`, and enforce `runs.ticket` uniqueness for idempotent retries.
- **Why:** Prevents direct client tampering from DevTools against a developer audience while safely allowing automatic retries on flaky conference Wi-Fi.
- **Impact:** Clients read via `get_leaderboard` / `get_run_ghost` RPCs and never query Postgres tables directly.

### [DEC-010] Anti-cheat: no gas-dependent timetravel bound (2026-12-05, osoba 4)
- **Decision:** `validatePath` enforces only the hard floor `TIMETRAVEL_MIN_MS * agentMult` per transition, not a bound derived from estimated gas.
- **Why:** The game locks transition time from the throttle of the exact frame the move starts; speed lags throttle (`THROTTLE_RESPONSE`), and `GhostPath` has no throttle, so the estimate falsely rejected real runs from `RaceSimulation`. Tested on 1000 simulated real-game runs.
- **Impact:** Boost detection uses +0.4 radius slack and obstacle penalties are enforced only for clear hits (−0.4), because a speed change inside a 100 ms sample window shifts interpolated crossings. Ask to osoba 1: record a keyframe whenever the speed multiplier changes (boost start/end, obstacle penalty start/end) so the slack can shrink and coin parity becomes exact.

### [DEC-011] v2 Gameplay Upgrade — Live Points Score, 2 HP with Crash, Escalating Dev Roadblocks, and 3s Powerups (2026-12-05)
- **Decision:** Agreed by all 4 teammates to evolve `DEC-005`/`DEC-006` rules:
  1. **Live Points Score (visible from start):** `+10` pts/meter (`×2` during `double-score`) + mild speed bonus `max(0, z - SPEED_MIN * t) * 1.5` + `+100` pts/token (`+200` during `double-score`) + finish-line time bonus `max(0, (60000 - timeMs) * 0.1)` if finished without crashing.
  2. **2 HP & Crash:** 1st unshielded obstacle hit slows plane to `60%` (`OBSTACLE_SPEED_MULT = 0.6`) and starts smoke (`hp = 1`); 2nd unshielded hit crashes the plane (`hp = 0`, explosion), ending the run while **still saving the earned score**. ChatGPT shield absorbs 1 HP loss **while still applying the 60% slowdown**.
  3. **Track & Roadblocks:** `length_z = 2000` (keep `SPEED_MAX = 60`), 4 escalating 500 m segments (2/9 → 3/9 → 4/9 → 5/9 blocked per ~1.5 s wave), shapes `1×1`, `2×1`, `1×2`, `2×2` via grouped cells (`groupId`), 4 dev obstacle variants (`merge-conflict`, `syntax-error`, `indexing`, `segfault`).
  4. **Track Powerups (3 types):** `repair-kit` (`+1 HP` if `hp === 1`), `magnet` (3 s, pulls ALL tokens across entire 3×3 grid on the plane's line or up to `~1 m` ahead: `TRACK_MAGNET_RADIUS = 10`, `TRACK_MAGNET_Z_AHEAD = 1`), and `double-score` (`×2 multiplier`, 3 s, doubles distance & coin points only — does NOT double speed bonus or finish time bonus).
- **Why:** Makes races more dramatic, readable, and fun for booth visitors while keeping collision cell-based and server-recomputable.
- **Impact:** Additive fields in `shared/types.ts` & `shared/constants.ts`; Osoba 1 implements engine/VFX, Osoba 2 updates `shared/track.json` v2 & HUD (score/HP/powerup), Osoba 3 updates mobile crash/score UI & `/screen`, Osoba 4 updates `shared/scoring/` & backend scoring/crash acceptance.

### [DEC-012] Game modes: single player, local agent, and live player 1v1 (2026-12-05)
- **Decision:** The phone flow starts with a mode choice. *Single player* is unchanged. *Multiplayer → vs agent* adds Junie as a local bot in its own `RaceSimulation`; *Multiplayer → vs player* pairs two phones only after each enters the other's nickname, then broadcasts one scheduled start time and live positions over a pair-specific Supabase Realtime channel.
- **Why:** Enables head-to-head play without a custom game server while keeping the venue-friendly local-agent mode and the existing server-authoritative scoring model.
- **Impact:** In 1v1, the other player's path is rendered as a visual-only ghost; the planes do not collide, and each player receives and submits their own `run_ticket` trajectory. Duel telemetry never enters score validation. The local-agent mode continues to use optional `RaceConfig.opponent`; it has no ghost.
- **Duel winner (2026-12-05, osoba 4):** each phone sends its own `{points, crashed, time_ms}` in the duel `finish` message and keeps the channel open on the result screen until the peer's result arrives. The first plane to crash (by race time) loses; if both finish, more points win; a peer leaving before finishing forfeits. Comparison uses client points on both sides (server points may differ by up to ~30).

### [DEC-015] Service worker for offline loading (2026-12-06)
- **Decision:** Production builds ship `/sw.js`, generated by the `betjrains-sw` plugin in `vite.config.ts` from `src/sw/sw.template.js`. It precaches every built file (`index.html`, hashed JS/CSS, `public/assets` models and previews, ~3.9 MB); the cache name is a hash of those files plus the template, so each deploy installs a new worker and deletes the old cache. Navigations are network-first (4 s timeout) with the cached `index.html` as fallback; `/assets/*` is cache-first; Supabase and other origins are never intercepted.
- **Why:** Judging criterion 1 gives a bonus for working without internet. Before this, a phone that lost Wi-Fi could not open or reload the game at all.
- **Impact:** After one visit, the game and `/screen` open offline. Runs still need a `run_ticket` from `start-run` to reach the leaderboard (anti-cheat, unchanged); an offline run stays local. `vercel.json` sends `Cache-Control: no-cache` for `/sw.js`. Kill switch: open any page with `?nosw` to unregister the worker and delete its caches on that device. Not active in `npm run dev`.

### [DEC-014] One track, no track picker; mode buttons renamed (2026-12-06)
- **Decision:** The phone no longer has a track/theme screen. Every run uses the default theme (`AVAILABLE_THEMES[0]`, PyCharm). The mode screen shows three buttons directly: **Igraj!** (solo vs ghost), **Igraj protiv Junie** (vs agent) and **PvP** (1v1); the Single player / Multiplayer submenu is gone. The control selector (Dodir / Pokret) moved from the track screen to the mode screen.
- **Why:** Team agreement: there is only one track, so the picker was an extra tap with no gameplay effect.
- **Impact:** Flow is mode → (nickname → agent, first time only) → race / 1v1 pairing. "Promeni stazu" on the result screen is removed; race exit and 1v1 "Nazad" return to the mode screen. Scoring, `track.json` and the `theme` field sent to `start-run` are unchanged.

### [DEC-013] Optional Gamepad API Input (2026-12-06)
- **Decision:** Add experimental Gamepad API input in supported browsers; the left stick steers and RT or A/✕ controls throttle, while touch and keyboard controls remain available.
- **Why:** Enables controller testing on desktop and compatible mobile browsers without changing the existing game simulation or required touch flow.
- **Impact:** Controller availability and button mapping vary by browser/device; validate on physical hardware, use HTTPS where required, and keep touch controls as the fallback.

### [DEC-016] Joystick Deadzone Hysteresis (2026-12-06)
- **Decision:** Activate touch and gamepad steering above a normalized stick magnitude of `0.30`, and keep steering active until magnitude drops below `0.22`.
- **Why:** Reduces accidental steering from small center movements and prevents flicker near the activation threshold.
- **Impact:** Keep both input paths aligned and cover activation, release, and the hysteresis band with control tests.
