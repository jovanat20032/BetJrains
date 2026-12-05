# Team Status & Handoff Log — BetJrains

> Update this before pushing significant changes (or run `/sync-context`) so all 4 teammates' agents know what changed.

## 1. Team Ownership (4 Members)
<!-- Module interfaces defined in docs/00-interfejsi.md -->

| Teammate | Area / Modules Owned | Current Focus |
| :--- | :--- | :--- |
| Osoba 1 (**Jovan**) | 3D Game Engine (`src/game/index.ts`, Three.js, 60 Hz fixed-step, 3×3 grid, ghost playback) | Phase 1 complete (`src/game/` merged); Phase 2 (ghost rendering + agent boosts) next |
| Osoba 2 (**Miloš**) | Controls (`src/controls/`), HUD (`src/hud/`), Models & IDE Themes (`src/assets/`, `src/themes/`), Real Track (`shared/track.json`) | Controls, HUD, IDE themes, agent metadata, real `shared/track.json`, `/dev/controls`, `/dev/track` built |
| Osoba 3 (**Jovana**) | Mobile Flow (`src/mobile/`), Booth `/screen` (`src/screen/`), Routing & App Shell (`src/main.ts`, `src/app/`) | Integrating all 4 teammates' modules on `feat/integrate-all` |
| Osoba 4 (**Dušica**) | Supabase DB & Edge Functions (`supabase/`), API Client (`src/api/`), Shared Scoring & Anti-Cheat (`shared/scoring/`, `shared/nickname.ts`) | Supabase live (`hdhzbuyuxeejminkvhor`), Edge Functions deployed, integration tests passing; load test done (50 players); Vercel deploy in progress |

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
- **2026-12-05 — Dušica (osoba 4), live on https://betjrains.vercel.app:** Fixed two bugs that lost real runs.
  - **Server validated on the wrong track.** Edge Functions had been deployed with `track.test.json`; both tracks were `track_version: 1`, so real runs were rejected (`speed_too_high` / `obstacle_not_slowed`). `shared/track.json` is now **v2** (osoba 2: please keep it distinct from the test track) and the functions are redeployed with it.
  - **Results lost at the finish line.** `src/controls` `destroy()` threw on `releasePointerCapture` for an inactive pointer, which aborted the results flow. Now guarded, with a regression test.
  - **Verified:** a full browser race on the site is stored valid (#1 on `/screen`). New `src/api/real-game.int.test.ts` plays the real `RaceSimulation` for all 5 agents through `src/api`: all valid, coins match. `feat/game-core` phase 3 also passes server validation on v2.
  - **Deploy:** Vercel builds from mirror `Dusica3/betjrains`. After merging to `main`, run `git push vercel origin/main:refs/heads/main`.
  - **DB:** only test players `Int900`–`Int905` remain.
- **2026-12-05 — Jovana (`feat/integrate-all`):** Integrated all 4 branches (`feat/screens-phase1` + `feat/backend-api-mock` [incl. `main` Osoba 1 3D game] + `feat/person-2-controls-hud-track`). Wired real `startRace`, `createTouchControls`, `createHud`, `AGENTS` (with SVG fallback when `logoUrl === ''`), `THEMES`/`AVAILABLE_THEMES`, `shared/track.json`, and all dev routes (`/dev/game`, `/dev/controls`, `/dev/track`).
- **2026-12-05 — Miloš (`feat/person-2-controls-hud-track`):** Built touch joystick + throttle & keyboard input (`src/controls/`), HUD (`src/hud/`), 4 JetBrains IDE themes (`src/themes/`), agent metadata (`src/assets/`), real `shared/track.json` (`track_version: 1`, `length_z: 2300`), `/dev/controls`, `/dev/track`, and unit tests.
- **2026-12-05 — Dušica (`feat/backend-api-mock`):** Supabase live (`hdhzbuyuxeejminkvhor`): migration applied, Edge Functions deployed, RLS verified. `npm run simulate` (50 players × 2 rounds) and `npm run test:int` pass against live Supabase. Validated `validatePath` against Osoba 1's real `RaceSimulation`.
- **2026-12-05 — Jovan (`feat/game-core`, merged to `main`):** Completed Phase 1 core 3D Three.js game (`src/game/simulation.ts`, `src/game/scene.ts`, `src/game/index.ts`), `/dev/game`, and 6 simulation tests. Next: Phase 2 (ghost playback, `ghostDeltaMs`, agent boosts).
- **2026-12-05 — Jovana (`feat/screens-phase1`):** Implemented Plain TypeScript mobile flow (`src/mobile/`), 1920×1080 booth display (`src/screen/`), router (`src/main.ts`), offline retry queue, and dynamic adapters (`src/app/`).
- **2026-12-05 (osoba 4) — re: `timetravel_too_fast_for_gas` false positive (reported by osoba 1/2):** already resolved in `408e154`: the gas-dependent timetravel bound was **removed entirely** (not just relaxed), since gas at the move's start frame can't be recovered from position samples; only the hard floor `TIMETRAVEL_MIN_MS * agentMult` remains (see `docs/DECISIONS.md`). Re-checked against osoba 1's Phase 2 `feat/game-core` (speed-change keyframes + all agent boosts): 500/500 random real-game runs validate; server coins match the game in 498/500 (the 2 differ by 0.007 units at the 1.2 radius edge, below sample rounding). Results screen and leaderboard always use the server's `coins`.
- **2026-12-05 (osoba 4):** Phase 3 load test (`npx tsx scripts/load.ts 50`): 50 concurrent players, 5 Hz live positions → 92% positions reach `/screen`, all 50 planes visible, Edge Functions 0 errors (submit p95 < 1 s). **Fix found by the test:** phones must NOT subscribe to `live-race` (N² fan-out blew the Free plan limit of 100 Realtime msg/s); `src/api` now sends via REST `httpSend` only, `/screen` alone subscribes. Under peak load some `finish` events drop; `/screen` still clears planes via the 2 s local timeout. Admin guide: `docs/ADMIN.md`. **Before the event:** reset test data (`docs/ADMIN.md` → Reset). Next: Vercel deploy (needs Vercel account).
- **2026-12-05 (osoba 4):** Supabase live (`hdhzbuyuxeejminkvhor`): migration applied, Edge Functions deployed, RLS verified (anon cannot read/write tables). `npm run simulate` (50 players × 2 rounds) passes; console cheat rejected. Phase 2: `npm run test:int` runs the real `src/api` against Supabase: idempotent submit retry, mock/real shape parity, live planes, leaderboard broadcast ~0.9 s after submit. Next: load test (50 concurrent), admin guide, Vercel deploy.
- **2026-12-05 (osoba 4):** Merged osoba 1's scaffold from `main` (kept its `shared/` contracts, track and mocks). Added `shared/nickname.ts`, and `shared/scoring/` (score, coins, positionAt/timeAtZ, validatePath, leaderboard/percentile/ghost pick) with 36 tests. `src/api` mock is complete (osoba 3 can start); `api.real.ts` written, pending Supabase project. Next: migrations + Edge Functions.
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Completed Milestone 1 (Phase 1 — core playable 3D game): `src/game/simulation.ts` (fixed 60 Hz step, throttle inertia, 3×3 grid + locked timetravel + 1-input buffer + edge clamping, interpolated coin/obstacle/boost crossings, 3-2-1 countdown & finish), `src/game/scene.ts` (portrait-adaptive oblique Three.js camera, gradient sky, 3×3 grid tunnel, pooled track objects, primitive plane, clean WebGL disposal), `src/game/index.ts` (`startRace` with accumulator, `visibilitychange` pause, ≤10 Hz `onState`/`onPosition` hooks), `src/dev/game/index.ts` (keyboard `/dev/game` harness with `RaceState` overlay, Restart, and `RaceResult` + path KB readout), and `src/game/simulation.test.ts` (6 Vitest tests passing). Bundle: ~504 KB (~129 KB gzip). **Handoff:** Osoba 3 can already test against real `startRace` once merged; Osoba 1 does not need to wait for teammates to start Phase 2 (ghost playback, `ghostDeltaMs`, agent boosts).
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Completed Milestone 0 ("Prvi sat") scaffold: Vite + TypeScript + Three.js + Vitest (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.env.example`), locked shared contracts (`shared/types.ts`, `shared/constants.ts`, `shared/track.test.json`, `shared/mocks/{leaderboard,ghost,submitResult}.json`), SPA router (`src/main.ts` for `/`, `/screen`, `/dev/game`, `/dev/controls`, `/dev/track`), and Osoba 1 stubs (`src/game/index.ts`, `src/dev/game/index.ts`). Verified with `npm run build` (`tsc --noEmit && vite build`). **Handoff:** Merge to `main` so Osoba 2, 3, and 4 can branch off the shared scaffold and add their own stubs (`src/controls`, `src/hud`, `src/assets`, `src/themes`, `src/mobile`, `src/screen`, `src/api`, `shared/scoring`). Osoba 1 can immediately proceed to Phase 1 game engine without waiting once scaffold is handed off.
- **2026-12-05:** Added and synced per-person task guides in `docs/osobe/` (`osoba-1-igra.md`, `osoba-2-izgled-kontrole-staza.md`, `osoba-3-ekrani.md`, `osoba-4-backend.md`) with the updated `docs/00-interfejsi.md` and `docs/API_CONTRACTS.md`. Next: assign real names to Osoba 1–4 and start first-hour scaffolding (`shared/` + Vite + stubs).
- **2026-12-05:** Fixed internal bugs and inconsistencies in `docs/00-interfejsi.md` and synced `docs/API_CONTRACTS.md`, `docs/ARCHITECTURE.md`, and `docs/STATUS.md` (added `agent` to `countCoins`/`validatePath`, fixed Copilot magnet radius to `4.5`, added transition keyframes for 60 Hz vs 100 ms parity, documented `THROTTLE_RESPONSE` inertia handling in anti-cheat, aligned `TrackData` & `shared/track.json`, added `trackVersion`/`runId`/`createdAt`/`getRunGhost`/`sendLiveFinish`, clarified world units vs `POS_SCALE`, removed phone-clock `sentAt` dependency). Next: assign names to Osoba 1–4 and scaffold Vite + `shared/` + stubs.
- **2026-12-05:** Imported canonical `docs/PROJECT_CONTEXT.md` and adapted `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACTS.md`, `docs/STATUS.md`, and `docs/DECISIONS.md` to match the BetJrains spec. Next: commit & push shared context, assign 4-person module ownership, and scaffold Vite + TypeScript + `shared/` + Supabase.
