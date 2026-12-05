# Team Status & Handoff Log — BetJrains

> Update this before pushing significant changes (or run `/sync-context`) so all 4 teammates' agents know what changed.

## 1. Team Ownership (4 Members)
<!-- Fill in names/GitHub handles once you split tasks; module interfaces defined in docs/00-interfejsi.md -->

| Teammate | Area / Modules Owned | Current Focus |
| :--- | :--- | :--- |
| Osoba 1 | 3D Game Engine (`src/game/index.ts`, Three.js, 60 Hz fixed-step, 3×3 grid, ghost playback) | Phase 1 complete (`feat/game-core`); Phase 2 (ghost + agent boosts) next |
| Osoba 2 | Controls (`src/controls/`), HUD (`src/hud/`), Models & IDE Themes (`src/assets/`, `src/themes/`), Real Track (`shared/track.json`) | _TBD_ |
| Osoba 3 | Mobile Flow (`src/mobile/`), Booth `/screen` (`src/screen/`), Wiring Game + Controls + HUD + API | _TBD_ |
| Osoba 4 | Supabase DB & Edge Functions (`supabase/`), API Client (`src/api/`), Shared Scoring & Anti-Cheat (`shared/scoring/`) | Phases 1–2 done, Supabase live; phase 3: Vercel deploy |

---

## 2. MVP Priority Roadmap (from `docs/PROJECT_CONTEXT.md` §11)

> **MVP Gate:** Reaching step 6 gives a complete, working, cheat-resistant game. Steps 7–11 elevate the booth experience.

### Core Playable MVP (Steps 1–6)
- [ ] **1. Core Game:** Hardcoded `shared/track.json`, 3×3 grid with diagonal moves, joystick + gas controls, timetravel mechanic, obstacles, coins, boosts, fixed 60 Hz simulation step
- [ ] **2. Scoring:** Finish time, coin count, adjusted time (`time_ms - coins * 500`)
- [ ] **3. Mobile Flow:** Nickname (2–16 chars + profanity filter), Agent select, Theme select, Game HUD, Results screen, Play Again (`localStorage` persistence)
- [x] **4. Backend:** Supabase schema (`players`, `run_tickets`, `runs`), player upsert, leaderboard query (no `ghost` column)
- [ ] **5. Booth Main Screen (`/screen`):** Large scannable QR code + live Top 10 leaderboard
- [x] **6. Anti-Cheat:** `start-run` / `submit-run` Edge Functions, `run_ticket` checks, trajectory physics validation, server-side coin calculation from shared `track.json`

### Polish & Booth Wow-Factor (Steps 7–11)
- [ ] **7. Ghost System:** 100 ms + transition-keyframe recording `[t,z,x,y]`, preloaded playback with linear interpolation (~40% opacity), `[best * 0.90, best)` selection algorithm, adjusted-time HUD delta
- [x] **8. Percentile:** "Better than X% of players" (per unique player)
- [ ] **9. Top 10 Animation:** Full-screen celebration overlay on `/screen` (name, agent logo, rank)
- [ ] **10. Live Planes on `/screen`:** Supabase Realtime Broadcast @ 5 Hz showing active players on schematic track + best-run replay when idle
- [ ] **11. Themes & Agent Boosts:** Remaining JetBrains IDE gradient themes (3–4 for MVP) + balanced agent starting boosts

---

## 3. Open Questions / Items to Confirm as a Team
- **Team split:** Assign real names/GitHub handles to Osoba 1–4 in Section 1.
- **JetBrains AI / Junie boost:** Currently marked temporary duplicate of `claude-code` in `docs/00-interfejsi.md` and "TBD" in `docs/PROJECT_CONTEXT.md` §4.7.
- **Agent boost tuning & balance:** Confirm final list of agents and exact boost durations/magnitudes so all agents have equal net advantage.
- **IDE themes for MVP:** Confirm initial 4 themes (`pycharm`, `intellij`, `webstorm`, `goland`) and grab official JetBrains brand gradient hex colors.
- **Score format:** Confirm adjusted time (`time_ms - coins * 500`, lower is better) as final vs. points alternative.

---

## 4. Recent Handoff Notes
<!-- Add newest entry at the top: Date - Name - What changed - Next steps -->
- **2026-12-05 (osoba 4) — re: `timetravel_too_fast_for_gas` false positive (reported by osoba 1/2):** already resolved in `408e154`: the gas-dependent timetravel bound was **removed entirely** (not just relaxed), since gas at the move's start frame can't be recovered from position samples; only the hard floor `TIMETRAVEL_MIN_MS * agentMult` remains (see `docs/DECISIONS.md`). Re-checked against osoba 1's Phase 2 `feat/game-core` (speed-change keyframes + all agent boosts): 500/500 random real-game runs validate; server coins match the game in 498/500 (the 2 differ by 0.007 units at the 1.2 radius edge, below sample rounding). Results screen and leaderboard always use the server's `coins`.
- **2026-12-05 (osoba 4):** Phase 3 load test (`npx tsx scripts/load.ts 50`): 50 concurrent players, 5 Hz live positions → 92% positions reach `/screen`, all 50 planes visible, Edge Functions 0 errors (submit p95 < 1 s). **Fix found by the test:** phones must NOT subscribe to `live-race` (N² fan-out blew the Free plan limit of 100 Realtime msg/s); `src/api` now sends via REST `httpSend` only, `/screen` alone subscribes. Under peak load some `finish` events drop; `/screen` still clears planes via the 2 s local timeout. Admin guide: `docs/ADMIN.md`. **Before the event:** reset test data (`docs/ADMIN.md` → Reset). Next: Vercel deploy (needs Vercel account).
- **2026-12-05 (osoba 4):** Supabase live (`hdhzbuyuxeejminkvhor`): migration applied, Edge Functions deployed, RLS verified (anon cannot read/write tables). `npm run simulate` (50 players × 2 rounds) passes; console cheat rejected. Phase 2: `npm run test:int` runs the real `src/api` against Supabase: idempotent submit retry, mock/real shape parity, live planes, leaderboard broadcast ~0.9 s after submit. Next: load test (50 concurrent), admin guide, Vercel deploy.
- **2026-12-05 (osoba 4):** Merged osoba 1's scaffold from `main` (kept its `shared/` contracts, track and mocks). Added `shared/nickname.ts`, and `shared/scoring/` (score, coins, positionAt/timeAtZ, validatePath, leaderboard/percentile/ghost pick) with 36 tests. `src/api` mock is complete (osoba 3 can start); `api.real.ts` written, pending Supabase project. Next: migrations + Edge Functions.
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Completed Milestone 1 (Phase 1 — core playable 3D game): `src/game/simulation.ts` (fixed 60 Hz step, throttle inertia, 3×3 grid + locked timetravel + 1-input buffer + edge clamping, interpolated coin/obstacle/boost crossings, 3-2-1 countdown & finish), `src/game/scene.ts` (portrait-adaptive oblique Three.js camera, gradient sky, 3×3 grid tunnel, pooled track objects, primitive plane, clean WebGL disposal), `src/game/index.ts` (`startRace` with accumulator, `visibilitychange` pause, ≤10 Hz `onState`/`onPosition` hooks), `src/dev/game/index.ts` (keyboard `/dev/game` harness with `RaceState` overlay, Restart, and `RaceResult` + path KB readout), and `src/game/simulation.test.ts` (6 Vitest tests passing). Bundle: ~504 KB (~129 KB gzip). **Handoff:** Osoba 3 can already test against real `startRace` once merged; Osoba 1 does not need to wait for teammates to start Phase 2 (ghost playback, `ghostDeltaMs`, agent boosts).
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Completed Milestone 0 ("Prvi sat") scaffold: Vite + TypeScript + Three.js + Vitest (`package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.env.example`), locked shared contracts (`shared/types.ts`, `shared/constants.ts`, `shared/track.test.json`, `shared/mocks/{leaderboard,ghost,submitResult}.json`), SPA router (`src/main.ts` for `/`, `/screen`, `/dev/game`, `/dev/controls`, `/dev/track`), and Osoba 1 stubs (`src/game/index.ts`, `src/dev/game/index.ts`). Verified with `npm run build` (`tsc --noEmit && vite build`). **Handoff:** Merge to `main` so Osoba 2, 3, and 4 can branch off the shared scaffold and add their own stubs (`src/controls`, `src/hud`, `src/assets`, `src/themes`, `src/mobile`, `src/screen`, `src/api`, `shared/scoring`). Osoba 1 can immediately proceed to Phase 1 game engine without waiting once scaffold is handed off.
- **2026-12-05:** Added and synced per-person task guides in `docs/osobe/` (`osoba-1-igra.md`, `osoba-2-izgled-kontrole-staza.md`, `osoba-3-ekrani.md`, `osoba-4-backend.md`) with the updated `docs/00-interfejsi.md` and `docs/API_CONTRACTS.md`. Next: assign real names to Osoba 1–4 and start first-hour scaffolding (`shared/` + Vite + stubs).
- **2026-12-05:** Fixed internal bugs and inconsistencies in `docs/00-interfejsi.md` and synced `docs/API_CONTRACTS.md`, `docs/ARCHITECTURE.md`, and `docs/STATUS.md` (added `agent` to `countCoins`/`validatePath`, fixed Copilot magnet radius to `4.5`, added transition keyframes for 60 Hz vs 100 ms parity, documented `THROTTLE_RESPONSE` inertia handling in anti-cheat, aligned `TrackData` & `shared/track.json`, added `trackVersion`/`runId`/`createdAt`/`getRunGhost`/`sendLiveFinish`, clarified world units vs `POS_SCALE`, removed phone-clock `sentAt` dependency). Next: assign names to Osoba 1–4 and scaffold Vite + `shared/` + stubs.
- **2026-12-05:** Imported canonical `docs/PROJECT_CONTEXT.md` and adapted `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACTS.md`, `docs/STATUS.md`, and `docs/DECISIONS.md` to match the BetJrains spec. Next: commit & push shared context, assign 4-person module ownership, and scaffold Vite + TypeScript + `shared/` + Supabase.
