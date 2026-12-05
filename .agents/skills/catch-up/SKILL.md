---
name: catch-up
description: Summarize recent commits and shared context docs after pulling from GitHub so you and the agent are aligned with what teammates just built. Use at the start of a session or right after git pull.
---

# Catch Up on Team Context

Bring this agent session up to date with what teammates have recently done.

## Steps
1. Run `git log -n 10 --stat` (and `git status`) to see recent commits across the repo.
2. Read `docs/STATUS.md`, `docs/DECISIONS.md`, and `docs/API_CONTRACTS.md`.
3. Provide a concise briefing covering:
   - What changed in the latest commits
   - Current team ownership & active blockers
   - Any API/contract or architecture updates to watch out for before writing code
   - Suggested next actions for the current user
