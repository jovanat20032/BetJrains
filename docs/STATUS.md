# Team Status & Handoff Log — BetJrains

> Update this before pushing significant changes (or run `/sync-context`) so all 4 teammates' agents know what changed.

## 1. Team Ownership (4 Members)
<!-- Module interfaces defined in docs/00-interfejsi.md -->

| Teammate | Area / Modules Owned | Current Focus |
| :--- | :--- | :--- |
| Osoba 1 (**Jovan**) | 3D Game Engine (`src/game/index.ts`, Three.js, 60 Hz fixed-step, 3×3 grid, ghost playback) | Phase 1 complete (`src/game/` merged); Phase 2 (ghost rendering + agent boosts) next |
| Osoba 2 (**Miloš**) | Controls (`src/controls/`), HUD (`src/hud/`), Models & IDE Themes (`src/assets/`, `src/themes/`), Real Track (`shared/track.json`) | Controls, HUD, IDE themes, agent metadata, real `shared/track.json`, `/dev/controls`, `/dev/track` built |
| Osoba 3 (**Jovana**) | Mobile Flow (`src/mobile/`), Booth `/screen` (`src/screen/`), Routing & App Shell (`src/main.ts`, `src/app/`) | Integrating all 4 teammates' modules on `feat/integrate-all` |
| Osoba 4 (**Dušica**) | Supabase DB & Edge Functions (`supabase/`), API Client (`src/api/`), Shared Scoring & Anti-Cheat (`shared/scoring/`, `shared/nickname.ts`) | Supabase live (`hdhzbuyuxeejminkvhor`), Edge Functions deployed, integration tests passing; next: load test & Vercel deploy |

---

## 2. MVP Priority Roadmap (from `docs/PROJECT_CONTEXT.md` §11)

> **MVP Gate:** Reaching step 6 gives a complete, working, cheat-resistant game. Steps 7–11 elevate the booth experience.

### Core Playable MVP (Steps 1–6)
- [x] **1. Core Game:** Hardcoded `shared/track.json`, Three.js 3D engine (`src/game/`), 3×3 grid with diagonal moves, touch joystick + gas (`src/controls/`), HUD (`src/hud/`), timetravel mechanic, obstacles, coins, boosts, fixed 60 Hz simulation step
- [x] **2. Scoring:** Finish time, coin count, adjusted time (`time_ms - coins * 500`) — `shared/scoring/` implemented & unit-tested
- [x] **3. Mobile Flow:** Nickname (2–16 chars + SR/EN profanity filter), Agent select, Theme select, Game HUD wiring, Results screen, Play Again, `localStorage` persistence, portrait guard & offline retry queue (`src/mobile/`, `src/app/`)
- [x] **4. Backend:** Live Supabase (`hdhzbuyuxeejminkvhor`), SQL schema (`app_config`, `players`, `run_tickets`, `runs`, deny-all RLS, `get_leaderboard`, `get_run_ghost`, `claim_ticket`), deployed Edge Functions (`register-player`, `start-run`, `submit-run`), `src/api/` mock + real clients
- [x] **5. Booth Main Screen (`/screen`):** 1920×1080 split layout, large `>= 256 px` QR code (`qrcode`), live Top 10 leaderboard with row highlights, `F` fullscreen toggle (`src/screen/`)
- [x] **6. Anti-Cheat:** Deployed `start-run` / `submit-run` Edge Functions, atomic `claim_ticket`, wall-clock check, `validatePath` validated against real `RaceSimulation` runs, server-side `countCoins`

### Polish & Booth Wow-Factor (Steps 7–11)
- [ ] **7. Ghost System:** Server selection + `positionAt`/`timeAtZ`/`coinsAt` + `/screen` idle `#1` replay done; 3D ghost rendering in `src/game/` pending Osoba 1 Phase 2
- [x] **8. Percentile:** "Better than X% of players" (per unique player) implemented in `shared/scoring/leaderboard.ts` and rendered on Results screen
- [x] **9. Top 10 Animation:** Full-screen ~4 s celebration overlay with queue for simultaneous entries (`src/screen/index.ts`)
- [x] **10. Live Planes on `/screen`:** Realtime Broadcast @ 5 Hz (`src/api/`), smooth 2D interpolation on schematic track + `#1` best-run replay when idle (`src/screen/index.ts`)
- [ ] **11. Themes & Agent Boosts:** 4 JetBrains IDE themes (`src/themes/`) & 5 agent entries (`src/assets/`) integrated; 3D models, real SVG/PNG agent logos, and in-game agent boosts pending Osoba 1 & 2 Phase 2

---

## 3. Open Questions / Items to Confirm as a Team
- **JetBrains AI / Junie boost:** Currently marked temporary duplicate of `claude-code` in `shared/constants.ts` and "TBD" in `docs/PROJECT_CONTEXT.md` §4.7.
- **Agent logos (`src/assets/index.ts`):** Currently `logoUrl: ''` — `src/app/adapters.ts` supplies inline SVG fallback badges until Osoba 2 adds real logos.
- **Supabase `track_version` sync:** Run `npm run deploy:functions` once `shared/track.json` (`track_version: 1`) is merged so Edge Functions & `app_config.track_version` match track v1.
- **Vercel deploy:** Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_PUBLIC_URL` on Vercel.

---

## 4. Recent Handoff Notes
<!-- Add newest entry at the top: Date - Name - What changed - Next steps -->
- **2026-12-05 — Jovana (`feat/integrate-all`):** Integrated all 4 branches (`feat/screens-phase1` + `feat/backend-api-mock` [incl. `main` Osoba 1 3D game] + `feat/person-2-controls-hud-track`). Wired real `startRace`, `createTouchControls`, `createHud`, `AGENTS` (with SVG fallback when `logoUrl === ''`), `THEMES`/`AVAILABLE_THEMES`, `shared/track.json`, and all dev routes (`/dev/game`, `/dev/controls`, `/dev/track`).
- **2026-12-05 — Miloš (`feat/person-2-controls-hud-track`):** Built touch joystick + throttle & keyboard input (`src/controls/`), HUD (`src/hud/`), 4 JetBrains IDE themes (`src/themes/`), agent metadata (`src/assets/`), real `shared/track.json` (`track_version: 1`, `length_z: 2300`), `/dev/controls`, `/dev/track`, and unit tests.
- **2026-12-05 — Dušica (`feat/backend-api-mock`):** Supabase live (`hdhzbuyuxeejminkvhor`): migration applied, Edge Functions deployed, RLS verified. `npm run simulate` (50 players × 2 rounds) and `npm run test:int` pass against live Supabase. Validated `validatePath` against Osoba 1's real `RaceSimulation`.
- **2026-12-05 — Jovan (`feat/game-core`, merged to `main`):** Completed Phase 1 core 3D Three.js game (`src/game/simulation.ts`, `src/game/scene.ts`, `src/game/index.ts`), `/dev/game`, and 6 simulation tests. Next: Phase 2 (ghost playback, `ghostDeltaMs`, agent boosts).
- **2026-12-05 — Jovana (`feat/screens-phase1`):** Implemented Plain TypeScript mobile flow (`src/mobile/`), 1920×1080 booth display (`src/screen/`), router (`src/main.ts`), offline retry queue, and dynamic adapters (`src/app/`).
