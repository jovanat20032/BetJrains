# Team Status & Handoff Log — BetJrains

> Update this before pushing significant changes (or run `/sync-context`) so all 4 teammates' agents know what changed.

## 1. Team Ownership (4 Members)
<!-- Fill in names/GitHub handles once you split tasks; module interfaces defined in docs/00-interfejsi.md -->

| Teammate | Area / Modules Owned | Current Focus |
| :--- | :--- | :--- |
| Osoba 1 | 3D Game Engine (`src/game/index.ts`, Three.js, 60 Hz fixed-step, 3×3 grid, ghost playback) | Phase 3 complete (`feat/game-core`); ready for Osoba 3 mobile integration, Osoba 2 `.glb` drop-in & joint phone tuning, and Osoba 4 mock regeneration |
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
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Implemented team-approved **v2 Gameplay Upgrade** (`DEC-008`): synced `docs/PROJECT_CONTEXT.md`, `docs/DECISIONS.md`, `docs/00-interfejsi.md`, `shared/types.ts`, and `shared/constants.ts` (additive/backward-compatible fields; kept `SPEED_MAX = 60`, updated `OBSTACLE_SPEED_MULT = 0.6`). In `src/game/`: added **live points score** from `t = 0` (`+10/m`, mild speed bonus, `+100` coin / `+200` with `double-score`, finish time bonus), **2 HP + smoke + crash explosion** (1st hit slows to 60% & smokes; 2nd hit crashes while still saving earned score; ChatGPT shield absorbs HP loss while still applying 60% slowdown; 350 ms invuln prevents multi-cell double-hits), **grouped `1×1`/`2×1`/`1×2`/`2×2` dev roadblocks** (`MERGE CONFLICT`, `SYNTAX ERROR`, `INDEXING...`, `SEGFAULT`), and **3 s powerups** (`magnet`, `double-score`, `repair-kit`). Added local 2000 m 4-segment preview track (`src/dev/game/v2PreviewTrack.ts`) + live Score/HP/Powerup banner in `/dev/game`. Minimal 1-line type-compat fix in `src/dev/track/index.ts` for new `TrackObjectType` keys. **Handoffs:** (1) **Osoba 2:** build `shared/track.json` v2 (2000 m, 4 segments `2/9 → 5/9`, `groupId` + `variant`, 3 s powerups) and update `src/hud/` to display `state.score`, `state.hp`/`maxHp`, `state.activePowerup`/`activePowerupMs`. (2) **Osoba 3:** display live score & crashed-but-saved result (`result.scoreClient`, `result.crashed`, `result.distanceZ`) in `src/mobile/` and update `/screen` leaderboard display for points. (3) **Osoba 4:** update `shared/scoring/` + `submit-run` + DB for v2 points formula (from `shared/constants.ts`), crashed runs (`crashed: true` accepted without finish-line check), ChatGPT shield slowdown, and 3 s powerups (`magnet`, `double-score`, `repair-kit`), plus regenerate mocks against v2 track.
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Completed Milestone 3 (Phase 3 — polish & integration with Osoba 2): merged `feat/person-2-controls-hud-track`, connected `src/game/scene.ts` to Osoba 2's `THEMES` (`src/themes/index.ts`) and async `loadModel` (`src/assets/index.ts`, non-blocking `.glb` drop-in over primitive fallback), added zero-alloc dual wingtip contrails, pooled VFX sparks/shockwaves/coin pulse, damped obstacle camera shake, and smooth boost FOV kick wired via `src/game/index.ts`. Upgraded `/dev/game` (`src/dev/game/index.ts`) to run real `shared/track.json` v1 (2300u) + `track.test.json`, Osoba 2's `AVAILABLE_THEMES`, `AGENTS`, `createKeyboardInput`/`createTouchControls`, and `createHud`. Verified **15/15** Osoba 1 tests (including 30–45s real-track pacing + 5-agent server parity, 60 Hz vs 120 Hz determinism, and 20× `startRace -> destroy()` cleanup) and `npm run build` (~558 KB / ~146 KB gzip, well under 3 MB). **Handoffs:** (1) **Osoba 4:** after merging Osoba 2's `shared/track.json` (2300u), `scripts/gen-mocks.ts` still references `track.test.json` (1600u), causing 1 failure in `src/api/api.mock.test.ts` (`finish_not_reached`); update `gen-mocks.ts` to `shared/track.json` and regenerate mocks. (2) **Osoba 2:** `loadModel('plane'|'coin'|'obstacle'|'boost')` is already hooked up with safe fallback—dropping `.glb` models in `src/assets/` works automatically; let's test touch + HUD + track feel together on phone via `/dev/game`. (3) **Osoba 3:** `startRace(container, config, hooks)` is fully Phase 3 ready to wire into `src/mobile/` once your mobile screens merge.
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Completed Milestone 2 (Phase 2) + Osoba 4 handoff request: added speed-multiplier start/end keyframes (boost start/end, unshielded obstacle penalty start/end, agent `start-speed` end) in `src/game/simulation.ts`, already wired `hitRadius`, `positionAt`, `timeAtZ`, `coinsAt`, `scoreMs`, `countCoins`, and `validatePath` directly from `shared/scoring/`. Added ~40% translucent ghost plane + floating nickname/agent label in `src/game/scene.ts`, all 5 `AGENT_BOOSTS` with visual auras, and `/dev/game` Ghost toggle + live `validatePath` & `countCoins` readout. All **50/50 Vitest tests** pass; bundle ~528 KB (~138 KB gzip). **Handoff note for Osoba 4:** Found a subtle false-positive edge case in `shared/scoring/validate.ts` (lines 220–227): if a player releases throttle (`1 -> 0`) at the exact frame they start a turn, `vBefore` (`[tStart-150, tStart]`) hasn't decelerated yet so centered `dv/dt` is halved and can trigger `timetravel_too_fast_for_gas`; recommend checking post-start deceleration too (or relaxing `GAS_SLACK`).
- **2026-12-05 — Osoba 2 (`feat/person-2-controls-hud-track`):** Added touch/keyboard controls with `/dev/controls`, HUD, four IDE palettes (`src/themes/`), agent metadata/model fallback (`src/assets/`), and `shared/track.json` v1 with `/dev/track`. `npm test` (26 tests) and `npm run build` pass. Next: Osoba 4 should review v1 and the 34.8 s minimum before server integration; validate two-thumb controls on iOS Safari and older Android.
- **2026-12-05 — Osoba 1 (`feat/game-core`):** Completed Milestone 1 (Phase 1 — core playable 3D game) and Milestone 0 scaffold.
- **2026-12-05 (osoba 4):** Scaffolded Vite + TS + Vitest (`npm run dev|build|test`), created `shared/types.ts` + `shared/constants.ts` verbatim from `00-interfejsi.md`, `shared/track.test.json` (v0, 1600 units, 22 objects), `shared/mocks/` (generated by `scripts/gen-mocks.ts`), `shared/nickname.ts`, and `shared/scoring/` (score, coins, positionAt/timeAtZ, validatePath, leaderboard/percentile/ghost pick) with 36 tests. `src/api` mock is complete (osoba 3 can start); `api.real.ts` written, pending Supabase project. Next: migrations + Edge Functions.
- **2026-12-05:** Added and synced per-person task guides in `docs/osobe/` (`osoba-1-igra.md`, `osoba-2-izgled-kontrole-staza.md`, `osoba-3-ekrani.md`, `osoba-4-backend.md`) with the updated `docs/00-interfejsi.md` and `docs/API_CONTRACTS.md`. Next: assign real names to Osoba 1–4 and start first-hour scaffolding (`shared/` + Vite + stubs).
- **2026-12-05:** Fixed internal bugs and inconsistencies in `docs/00-interfejsi.md` and synced `docs/API_CONTRACTS.md`, `docs/ARCHITECTURE.md`, and `docs/STATUS.md` (added `agent` to `countCoins`/`validatePath`, fixed Copilot magnet radius to `4.5`, added transition keyframes for 60 Hz vs 100 ms parity, documented `THROTTLE_RESPONSE` inertia handling in anti-cheat, aligned `TrackData` & `shared/track.json`, added `trackVersion`/`runId`/`createdAt`/`getRunGhost`/`sendLiveFinish`, clarified world units vs `POS_SCALE`, removed phone-clock `sentAt` dependency). Next: assign names to Osoba 1–4 and scaffold Vite + `shared/` + stubs.
- **2026-12-05:** Imported canonical `docs/PROJECT_CONTEXT.md` and adapted `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACTS.md`, `docs/STATUS.md`, and `docs/DECISIONS.md` to match the BetJrains spec. Next: commit & push shared context, assign 4-person module ownership, and scaffold Vite + TypeScript + `shared/` + Supabase.
