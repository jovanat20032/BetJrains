# Team Status & Handoff Log — BetJrains

> Update this before pushing significant changes (or run `/sync-context`) so all 4 teammates' agents know what changed.

## 1. Team Ownership (4 Members)
<!-- Fill in names/GitHub handles once you split tasks; module interfaces defined in docs/00-interfejsi.md -->

| Teammate | Area / Modules Owned | Current Focus |
| :--- | :--- | :--- |
| Osoba 1 | 3D Game Engine (`src/game/index.ts`, Three.js, 60 Hz fixed-step, 3×3 grid, ghost playback) | _TBD_ |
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
- **2026-12-05:** Osoba 2 branch `feat/person-2-controls-hud-track` now contains the Vite/TypeScript scaffold, touch/keyboard controls with `/dev/controls`, HUD, four IDE palettes, agent metadata/model fallback, and `shared/track.json` v1 with `/dev/track`. `npm test` (26 tests) and `npm run build` pass. Next: Osoba 4 should review v1 and the 34.8 s minimum before server integration; validate two-thumb controls on iOS Safari and older Android, since only simulated pointer tests were run here.
- **2026-12-05:** Added and synced per-person task guides in `docs/osobe/` (`osoba-1-igra.md`, `osoba-2-izgled-kontrole-staza.md`, `osoba-3-ekrani.md`, `osoba-4-backend.md`) with the updated `docs/00-interfejsi.md` and `docs/API_CONTRACTS.md`. Next: assign real names to Osoba 1–4 and start first-hour scaffolding (`shared/` + Vite + stubs).
- **2026-12-05:** Fixed internal bugs and inconsistencies in `docs/00-interfejsi.md` and synced `docs/API_CONTRACTS.md`, `docs/ARCHITECTURE.md`, and `docs/STATUS.md` (added `agent` to `countCoins`/`validatePath`, fixed Copilot magnet radius to `4.5`, added transition keyframes for 60 Hz vs 100 ms parity, documented `THROTTLE_RESPONSE` inertia handling in anti-cheat, aligned `TrackData` & `shared/track.json`, added `trackVersion`/`runId`/`createdAt`/`getRunGhost`/`sendLiveFinish`, clarified world units vs `POS_SCALE`, removed phone-clock `sentAt` dependency). Next: assign names to Osoba 1–4 and scaffold Vite + `shared/` + stubs.
- **2026-12-05:** Imported canonical `docs/PROJECT_CONTEXT.md` and adapted `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACTS.md`, `docs/STATUS.md`, and `docs/DECISIONS.md` to match the BetJrains spec. Next: commit & push shared context, assign 4-person module ownership, and scaffold Vite + TypeScript + `shared/` + Supabase.
