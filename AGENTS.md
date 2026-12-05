# BetJrains — Shared Agent Instructions

> Automatically read by coding agents in JetBrains Air (Junie, Claude, Codex, and other ACP agents). Keep this concise and in sync via Git so all 4 teammates share the same context.

## 1. Project Overview
- **Project:** **BetJrains** — Hackathon booth game for a tech conference (~500 developer attendees).
- **Concept:** Visitors see a live leaderboard and live airplanes on a big booth screen (`/screen`), scan a QR code on their phone, pick an AI agent pilot + JetBrains IDE color theme, and race a 3D airplane through a 3×3 grid (30–45s run), collecting coins against a slightly faster player's ghost.
- **Single Source of Truth:** `docs/PROJECT_CONTEXT.md` (in Serbian) is the canonical product & gameplay spec. **If a game rule, flow, or tech choice changes, update `docs/PROJECT_CONTEXT.md` first, then code.**

## 2. Required Reading Before Making Changes
Before planning or implementing non-trivial changes, read:
- `docs/PROJECT_CONTEXT.md` — Canonical spec: UX flows, gameplay formulas, ghost algorithm, anti-cheat rules, DB schema, and MVP priority order.
- `docs/ARCHITECTURE.md` — TypeScript + Vite + Three.js + Supabase stack, target folder layout, shared client/server code rules, and constraints.
- `docs/API_CONTRACTS.md` — Shared types, `track.json` schema, Supabase Edge Function contracts, leaderboard query rules, and Realtime Broadcast payload.
- `docs/STATUS.md` — 4-person module ownership, 11-step MVP priority checklist, blockers, and recent handoff notes.
- `docs/DECISIONS.md` — Settled architectural & gameplay decisions (do not reverse without team agreement).

## 3. Tech Stack & Constraints
- **Language:** TypeScript (end-to-end)
- **Frontend / Mobile Game:** Vite + Three.js (portrait 3D low-poly airplane race) + `nipplejs` (or custom touch joystick) + `qrcode`
- **Booth Display:** Same Vite SPA on route `/screen`
- **Backend & Realtime:** Supabase (Postgres, Realtime Broadcast @ 5 Hz for live planes, Realtime DB changes for leaderboard, Edge Functions for `start-run` & `submit-run`)
- **Hosting:** Vercel or Netlify (public HTTPS required for venue mobile data)
- **Hard Constraints:**
  - Total client bundle must stay **under ~3 MB** (unreliable conference Wi-Fi).
  - Game simulation **must use a fixed timestep** (e.g., 60 Hz) independent of screen refresh rate (60 Hz vs 120 Hz phones).
  - Must work smoothly with **two-thumb portrait touch controls** on iOS Safari and older Android browsers.
- **Commands:**
  - Install: `npm install`
  - Dev: `npm run dev`
  - Build: `npm run build`
  - Test: `npm test` (Vitest); against real Supabase: `npm run test:int`, `npm run simulate`
  - Regenerate mock fixtures: `npx tsx scripts/gen-mocks.ts`

## 4. Non-Negotiable Gameplay & Security Invariants
- **Terminology:** Always distinguish **coins/tokens** (in-game collectibles) from **`run_ticket` (`dozvola vožnje`)** (single-use server-issued anti-cheat permit).
- **3×3 Grid + Timetravel:**
  - 3 columns (left/center/right) × 3 levels (bottom/middle/top), diagonal transitions allowed.
  - `timetravel = T_min + (T_max - T_min) * gas` (`T_min = 120 ms`, `T_max = 400 ms`, `gas ∈ [0, 1]`). Higher gas = **slower** lane switching.
  - Locked at transition start; diagonal takes same duration; buffer at most 1 queued input during a transition.
- **Shared Track & Server-Authoritative Scoring:**
  - Single hardcoded `track.json` (versioned by `track_version`) shared between client and Supabase Edge Functions. Visual IDE themes never change layout or physics.
  - `score_ms = time_ms - (coins * 500)` (lower is better; tie-break by earlier `created_at`).
  - **Never trust client coin count:** Edge Function validates `run_ticket`, elapsed wall-clock time, physics bounds, and recomputes `coins` & `score_ms` from the submitted ghost trajectory + `track.json`. Invalid runs are saved with `valid = false`.
- **Leaderboard Performance Rule:**
  - **Never select the `ghost` JSONB column in leaderboard queries.** Fetch `ghost` separately only for the chosen ghost run.
- **Ghost Playback:** Preload ghost before race start so races complete even if venue internet drops mid-run.

## 5. Repository Structure
```text
.
├── AGENTS.md                 # Shared agent instructions (this file)
├── CLAUDE.md                 # Pointer to AGENTS.md for Claude Agent
├── .agents/skills/           # Shared JetBrains Air skills (use via /)
│   ├── catch-up/SKILL.md     # Summarize teammates' recent changes after git pull
│   └── sync-context/SKILL.md # Update shared docs before committing/pushing
├── docs/                     # Specs (PROJECT_CONTEXT.md), interfaces (00-interfejsi.md), per-person guides (osobe/)
├── shared/                   # Runtime-agnostic TS: types, constants, nickname, track*.json, mocks/, scoring/
├── scripts/                  # Mock generator (gen-mocks.ts) & Supabase sync (sync-functions.mjs)
├── src/
│   ├── main.ts               # Router: /, /screen, /dev/*
│   ├── app/                  # Global CSS, format/storage helpers, adapters for osoba 1 & 2 modules
│   ├── api/                  # Mock (BroadcastChannel + real scoring) & real Supabase client
│   ├── mobile/               # [osoba 3] Mobile flow (Nickname -> Agent -> Theme -> Race -> Result), mockRace, offlineQueue
│   └── screen/               # [osoba 3] Booth 1920x1080 display (Top 10, live 2D track, idle replay, QR, Top 10 overlay)
└── supabase/                 # SQL migrations (RLS + RPCs) & Edge Functions (register-player, start-run, submit-run)
```

## 6. Team Rules (4-Person GitHub Workflow)
- **Check ownership first:** Read `docs/STATUS.md` before editing files owned by another teammate.
- **Protect shared contracts:** Changes to `track.json`, shared physics/coin calculation, DB schema, or Edge Function payloads must update `docs/API_CONTRACTS.md` (and bump `track_version` if track layout changes).
- **Work on feature branches:** Use `feat/<area>-<short-desc>` or `fix/<short-desc>`, pull `main` often, and keep `main` runnable.
- **Never commit secrets:** Keep Supabase URL/anon/service keys in `.env` (gitignored); document only variable names in `docs/ARCHITECTURE.md`.
- **Keep context in sync:** Run `/catch-up` after `git pull`, and `/sync-context` before pushing.
