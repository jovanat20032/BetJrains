# Team Status & Handoff Log — BetJrains

> Update this before pushing significant changes (or run `/sync-context`) so all 4 teammates' agents know what changed.

## 1. Team Ownership (4 Members)
<!-- Module interfaces defined in docs/00-interfejsi.md -->

| Teammate | Area / Modules Owned | Current Focus |
| :--- | :--- | :--- |
| Osoba 1 | 3D Game Engine (`src/game/index.ts`, Three.js, 60 Hz fixed-step, 3×3 grid, ghost playback) | In progress (mock fallback active in `src/mobile/mockRace.ts`) |
| Osoba 2 | Controls (`src/controls/`), HUD (`src/hud/`), Models & IDE Themes (`src/assets/`, `src/themes/`), Real Track (`shared/track.json`) | In progress (fallback adapters active in `src/app/adapters.ts`) |
| Osoba 3 (**Jovana**) | Mobile Flow (`src/mobile/`), Booth `/screen` (`src/screen/`), Routing & App Shell (`src/main.ts`, `src/app/`) | Done (Phase 1 + Phase 2 screens, live track, idle replay, Top 10 celebration, offline retry queue); ready to swap in Osoba 1 & 2 modules |
| Osoba 4 (**Dušica**) | Supabase DB & Edge Functions (`supabase/`), API Client (`src/api/`), Shared Scoring & Anti-Cheat (`shared/scoring/`, `shared/nickname.ts`) | Done (`shared/`, `src/api/` mock + real, SQL migration + RLS + RPCs, Edge Functions + anti-cheat tests); next: live Supabase deploy |

---

## 2. MVP Priority Roadmap (from `docs/PROJECT_CONTEXT.md` §11)

> **MVP Gate:** Reaching step 6 gives a complete, working, cheat-resistant game. Steps 7–11 elevate the booth experience.

### Core Playable MVP (Steps 1–6)
- [ ] **1. Core Game:** Hardcoded `shared/track.json`, 3×3 grid with diagonal moves, joystick + gas controls, timetravel mechanic, obstacles, coins, boosts, fixed 60 Hz simulation step *(Osoba 1 & 2 — `src/mobile/mockRace.ts` and `shared/track.test.json` unblock testing meanwhile)*
- [x] **2. Scoring:** Finish time, coin count, adjusted time (`time_ms - coins * 500`) — `shared/scoring/` implemented & unit-tested
- [x] **3. Mobile Flow:** Nickname (2–16 chars + SR/EN profanity filter), Agent select, Theme select, Game HUD wiring, Results screen, Play Again, `localStorage` persistence, portrait guard & offline retry queue (`src/mobile/`, `src/app/`)
- [x] **4. Backend:** Supabase schema (`app_config`, `players`, `run_tickets`, `runs`, deny-all RLS, `get_leaderboard`, `get_run_ghost`, `claim_ticket`), `register-player` / `start-run` / `submit-run` Edge Functions, and `src/api/` mock + real clients (`feat/backend-api-mock`)
- [x] **5. Booth Main Screen (`/screen`):** 1920×1080 split layout, large `>= 256 px` QR code (`qrcode`), live Top 10 leaderboard with row highlights, `F` fullscreen toggle (`src/screen/`)
- [x] **6. Anti-Cheat:** `start-run` / `submit-run` Edge Functions, atomic `claim_ticket`, wall-clock check, `validatePath` (speed, timetravel, off-center flying, obstacles, agent boosts), server-side `countCoins` — implemented & tested; pending cloud Supabase deploy

### Polish & Booth Wow-Factor (Steps 7–11)
- [ ] **7. Ghost System:** Server selection + `positionAt`/`timeAtZ`/`coinsAt` + `/screen` idle `#1` replay done; 3D ghost rendering in `src/game/` pending Osoba 1
- [x] **8. Percentile:** "Better than X% of players" (per unique player) implemented in `shared/scoring/leaderboard.ts` and rendered on Results screen
- [x] **9. Top 10 Animation:** Full-screen ~4 s celebration overlay with queue for simultaneous entries (`src/screen/index.ts`)
- [x] **10. Live Planes on `/screen`:** Realtime Broadcast @ 5 Hz (`src/api/`), smooth 2D interpolation on schematic track + `#1` best-run replay when idle (`src/screen/index.ts`)
- [ ] **11. Themes & Agent Boosts:** Fallback 4 IDE themes & 5 agent cards live in `src/app/adapters.ts`; final 3D models, custom touch controls, real HUD, and `shared/track.json` pending Osoba 2

---

## 3. Open Questions / Items to Confirm as a Team
- **Team split:** Fill in real names/handles for Osoba 1 and Osoba 2 in Section 1.
- **JetBrains AI / Junie boost:** Currently marked temporary duplicate of `claude-code` in `shared/constants.ts` and "TBD" in `docs/PROJECT_CONTEXT.md` §4.7.
- **Agent boost tuning & balance:** Confirm final boost durations/magnitudes once Osoba 1 & 2 test on real `shared/track.json`.
- **Supabase & Vercel deployment:** Create live Supabase project, run `npm run deploy:db` + `npm run deploy:functions`, and set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_PUBLIC_URL` on Vercel.

---

## 4. Recent Handoff Notes
<!-- Add newest entry at the top: Date - Name - What changed - Next steps -->
- **2026-12-05 — Jovana (`feat/screens-phase1`):** Implemented Plain TypeScript mobile flow (`src/mobile/index.ts`, `src/mobile/mockRace.ts`, `src/mobile/offlineQueue.ts`), 1920×1080 booth display (`src/screen/index.ts`), router (`src/main.ts`), global styles (`src/app/styles.css`), formatting/validation helpers (`src/app/format.ts` + tests), and dynamic `import.meta.glob` adapters (`src/app/adapters.ts`) so Osoba 1 (`src/game/index.ts`) and Osoba 2 (`src/controls`, `src/hud`, `src/assets`, `src/themes`) plug in automatically with zero merge conflicts. Installed `qrcode` + `@types/qrcode`. How to test: `npm run dev` and open `/` and `/screen` side-by-side (cross-tab live planes & leaderboard work in mock mode).
- **2026-12-05 — Dušica (`feat/backend-api-mock`):** Scaffolded Vite + TypeScript + Vitest, `shared/types.ts`, `shared/constants.ts`, `shared/nickname.ts`, `shared/track.test.json`, `shared/mocks/`, full `shared/scoring/` + anti-cheat `validatePath` (with 36 unit tests), `src/api/` (`api.mock.ts` with real scoring + cross-tab BroadcastChannel + bot planes, and `api.real.ts`), Supabase SQL migration (`supabase/migrations/20261205000000_init.sql` with deny-all RLS, `app_config`, `get_leaderboard`, `get_run_ghost`, `claim_ticket`), Edge Functions (`register-player`, `start-run`, `submit-run`), and `scripts/sync-functions.mjs`.
- **2026-12-05 — Jovan:** Added and synced per-person task guides in `docs/osobe/` and aligned `docs/00-interfejsi.md`, `docs/API_CONTRACTS.md`, `docs/ARCHITECTURE.md`, and `docs/STATUS.md`.
