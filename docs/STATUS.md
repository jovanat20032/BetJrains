# Team Status & Handoff Log — BetJrains

> Update this before pushing significant changes (or run `/sync-context`) so all 4 teammates' agents know what changed.

## 1. Team Ownership (4 Members)
<!-- Fill in names/GitHub handles once you split tasks; module interfaces defined in docs/00-interfejsi.md -->

| Teammate | Area / Modules Owned | Current Focus |
| :--- | :--- | :--- |
| Osoba 1 | 3D Game Engine (`src/game/index.ts`, Three.js, 60 Hz fixed-step, 3×3 grid, ghost playback) | Phase 2 complete (`feat/game-core`); waiting on Osoba 2 for Phase 3 (`loadModel`, `THEMES`, `shared/track.json`) |
| Osoba 2 | Controls (`src/controls/`), HUD (`src/hud/`), Models & IDE Themes (`src/assets/`, `src/themes/`), Real Track (`shared/track.json`) | _TBD_ |
| Osoba 3 | Mobile Flow (`src/mobile/`), Booth `/screen` (`src/screen/`), Wiring Game + Controls + HUD + API | _TBD_ |
| Osoba 4 | Supabase DB & Edge Functions (`supabase/`), API Client (`src/api/`), Shared Scoring & Anti-Cheat (`shared/scoring/`) | _TBD_ |

---

## 2. MVP Priority Roadmap (from `docs/PROJECT_CONTEXT.md` §11)

> **MVP Gate:** Reaching step 6 gives a complete, working, cheat-resistant game. Steps 7–11 elevate the booth experience.

### Core Playable MVP (Steps 1–6)
- [ ] **1. Core Game:** Hardcoded `shared/track.json`, 3×3 grid with diagonal moves, joystick + gas controls, timetravel mechanic, obstacles, coins, boosts, fixed 60 Hz simulation step
- [ ] **2. Scoring:** Finish time, coin count, adjusted time (`time_ms - coins * 500`)
- [ ] **3. Mobile Flow:** Nickname (2–16 chars + profanity filter), Agent select, Theme select, Game HUD, Results screen, Play Again (`localStorage` persistence)
- [ ] **4. Backend:** Supabase schema (`players`, `run_tickets`, `runs`), player upsert, leaderboard query (no `ghost` column)
- [ ] **5. Booth Main Screen (`/screen`):** Large scannable QR code + live Top 10 leaderboard
- [ ] **6. Anti-Cheat:** `start-run` / `submit-run` Edge Functions, `run_ticket` checks, trajectory physics validation, server-side coin calculation from shared `track.json`

### Polish & Booth Wow-Factor (Steps 7–11)
- [ ] **7. Ghost System:** 100 ms + transition-keyframe recording `[t,z,x,y]`, preloaded playback with linear interpolation (~40% opacity), `[best * 0.90, best)` selection algorithm, adjusted-time HUD delta
- [ ] **8. Percentile:** "Better than X% of players" (per unique player)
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
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Completed Milestone 2 (Phase 2 — ghost playback, `ghostDeltaMs`, all 5 agent boosts, and server-scoring parity): integrated Osoba 4's `shared/scoring/` (`positionAt`, `timeAtZ`, `coinsAt`, `scoreMs`, `hitRadius`, `countCoins`, `validatePath`), added ~40% translucent ghost plane + floating nickname/agent label in `src/game/scene.ts`, implemented all 5 `AGENT_BOOSTS` (`claude-code`/`junie` start-speed, `chatgpt` 1-hit shield, `copilot` 5s 4.5-unit coin magnet, `gemini` 5s 0.6× fast-travel) with visual auras, enhanced `/dev/game` with Ghost toggle and live `validatePath` + `countCoins` readout. All **50/50 Vitest tests** pass across all 5 agents; bundle ~528 KB (~138 KB gzip). **Handoff note for Osoba 4:** Found a subtle false-positive edge case in `shared/scoring/validate.ts` (lines 220–227): if a player releases throttle (`1 -> 0`) at the exact frame they start a turn, `vBefore` (`[tStart-150, tStart]`) hasn't decelerated yet so centered `dv/dt` is halved and can trigger `timetravel_too_fast_for_gas`; recommend checking post-start deceleration too (or relaxing `GAS_SLACK`). **Next (Phase 3):** Waiting on Osoba 2's `loadModel`, `THEMES`, and `shared/track.json` (plus `src/controls` for real phone feel tuning).
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Completed Milestone 1 (Phase 1 — core playable 3D game): `src/game/simulation.ts` (fixed 60 Hz step, throttle inertia, 3×3 grid + locked timetravel + 1-input buffer + edge clamping, interpolated coin/obstacle/boost crossings, 3-2-1 countdown & finish), `src/game/scene.ts` (portrait-adaptive oblique Three.js camera, gradient sky, 3×3 grid tunnel, pooled track objects, primitive plane, clean WebGL disposal), `src/game/index.ts` (`startRace` with accumulator, `visibilitychange` pause, ≤10 Hz `onState`/`onPosition` hooks), `src/dev/game/index.ts` (keyboard `/dev/game` harness with `RaceState` overlay, Restart, and `RaceResult` + path KB readout), and `src/game/simulation.test.ts` (6 Vitest tests passing). Bundle: ~504 KB (~129 KB gzip). **Handoff:** Merged `origin/feat/backend-api-mock` to pull Osoba 4's `shared/scoring/` + `src/api/` + `supabase/`; ready for Milestone 2 (Phase 2: ghost playback, `ghostDeltaMs`, agent boosts, and cross-validation against Osoba 4's `validatePath` & `countCoins`).
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Completed Milestone 0 ("Prvi sat") scaffold: Vite + TypeScript + Three.js + Vitest, locked shared contracts, SPA router (`src/main.ts`), and Osoba 1 stubs.
- **2026-12-05 (osoba 4):** Scaffolded Vite + TS + Vitest (`npm run dev|build|test`), created `shared/types.ts` + `shared/constants.ts` verbatim from `00-interfejsi.md`, `shared/track.test.json` (v0, 1600 units, 22 objects), `shared/mocks/` (generated by `scripts/gen-mocks.ts`), `shared/nickname.ts`, and `shared/scoring/` (score, coins, positionAt/timeAtZ, validatePath, leaderboard/percentile/ghost pick) with 36 tests. `src/api` mock is complete (osoba 3 can start); `api.real.ts` written, pending Supabase project. Next: migrations + Edge Functions.
- **2026-12-05:** Added and synced per-person task guides in `docs/osobe/` (`osoba-1-igra.md`, `osoba-2-izgled-kontrole-staza.md`, `osoba-3-ekrani.md`, `osoba-4-backend.md`) with the updated `docs/00-interfejsi.md` and `docs/API_CONTRACTS.md`. Next: assign real names to Osoba 1–4 and start first-hour scaffolding (`shared/` + Vite + stubs).
- **2026-12-05:** Fixed internal bugs and inconsistencies in `docs/00-interfejsi.md` and synced `docs/API_CONTRACTS.md`, `docs/ARCHITECTURE.md`, and `docs/STATUS.md` (added `agent` to `countCoins`/`validatePath`, fixed Copilot magnet radius to `4.5`, added transition keyframes for 60 Hz vs 100 ms parity, documented `THROTTLE_RESPONSE` inertia handling in anti-cheat, aligned `TrackData` & `shared/track.json`, added `trackVersion`/`runId`/`createdAt`/`getRunGhost`/`sendLiveFinish`, clarified world units vs `POS_SCALE`, removed phone-clock `sentAt` dependency). Next: assign names to Osoba 1–4 and scaffold Vite + `shared/` + stubs.
- **2026-12-05:** Imported canonical `docs/PROJECT_CONTEXT.md` and adapted `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACTS.md`, `docs/STATUS.md`, and `docs/DECISIONS.md` to match the BetJrains spec. Next: commit & push shared context, assign 4-person module ownership, and scaffold Vite + TypeScript + `shared/` + Supabase.
