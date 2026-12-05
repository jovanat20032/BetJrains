---
name: sync-context
description: Inspect recent local changes and update shared team context docs (STATUS.md, API_CONTRACTS.md, DECISIONS.md, ARCHITECTURE.md) before committing and pushing. Use when finishing a task or preparing a handoff to teammates.
---

# Sync Shared Context

Update the repository's shared context documentation so teammates' agents immediately understand your changes after `git pull`.

## Steps
1. Inspect recent changes using `git status`, `git diff`, and `git log -n 5 --oneline`.
2. Update `docs/STATUS.md`:
   - Add a concise top bullet under **Recent Handoff Notes** (who/branch, what changed, how to test, any next steps or follow-ups).
   - Update milestone checkboxes or blockers if relevant.
3. If any API routes, payloads, shared types, `track.json`, or Realtime contracts were added or modified, update `docs/API_CONTRACTS.md` (and verify `track_version` was bumped if track layout changed).
4. If any gameplay rule, flow, architecture choice, library, or environment variable changed, update `docs/PROJECT_CONTEXT.md` (single source of truth), `docs/ARCHITECTURE.md`, and append an entry to `docs/DECISIONS.md`.
5. Keep updates concise and factual. Do not rewrite unrelated sections or delete teammates' notes.
6. Report a short summary of which context files were updated.
