# Team Status & Handoff Log — BetJrains

> Update this before pushing significant changes (or run `/sync-context`) so all 4 teammates' agents know what changed.

## 1. Team Ownership (4 Members)
<!-- Fill in names/GitHub handles once you split tasks -->

| Teammate | Area / Modules Owned | Current Focus |
| :--- | :--- | :--- |
| Teammate 1 | _TBD (e.g., Three.js 3D Engine, 3×3 Grid, Controls)_ | _TBD_ |
| Teammate 2 | _TBD (e.g., Mobile UI Flow, Agent/Theme Picker, Results)_ | _TBD_ |
| Teammate 3 | _TBD (e.g., Supabase DB, Edge Functions, Anti-Cheat, Ghost Selection)_ | _TBD_ |
| Teammate 4 | _TBD (e.g., Booth `/screen`, Live Planes Broadcast, QR, Top 10 Anim)_ | _TBD_ |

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
- [ ] **7. Ghost System:** 100 ms recording `[t,z,x,y]`, preloaded playback with linear interpolation (~40% opacity), `[best * 0.90, best)` selection algorithm, adjusted-time HUD delta
- [ ] **8. Percentile:** "Better than X% of players" (per unique player)
- [ ] **9. Top 10 Animation:** Full-screen celebration overlay on `/screen` (name, agent logo, rank)
- [ ] **10. Live Planes on `/screen`:** Supabase Realtime Broadcast @ 5 Hz showing active players on schematic track + best-run replay when idle
- [ ] **11. Themes & Agent Boosts:** Remaining JetBrains IDE gradient themes (3–4 for MVP) + balanced agent starting boosts

---

## 3. Open Questions / Items to Confirm as a Team
- **Team split:** Assign the 4 rows in Section 1.
- **JetBrains AI / Junie boost:** Currently marked "TBD" in `docs/PROJECT_CONTEXT.md` §4.7.
- **Agent boost tuning & balance:** Confirm final list of agents and exact boost durations/magnitudes so all agents have equal net advantage.
- **IDE themes for MVP:** Pick the 3–4 initial JetBrains IDE themes and grab official JetBrains brand gradient hex colors.
- **Score format:** Confirm adjusted time (`time_ms - coins * 500`, lower is better) as final vs. points alternative.
- **Coordinate encoding for `ghost`:** Finalize exact integer scaling for `z`, `x`, `y` in `shared/constants.ts`.

---

## 4. Recent Handoff Notes
<!-- Add newest entry at the top: Date - Name - What changed - Next steps -->
- **2026-12-05:** Imported canonical `docs/PROJECT_CONTEXT.md` and adapted `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACTS.md`, `docs/STATUS.md`, and `docs/DECISIONS.md` to match the BetJrains spec. Next: commit & push shared context, assign 4-person module ownership, and scaffold Vite + TypeScript + `shared/` + Supabase.
