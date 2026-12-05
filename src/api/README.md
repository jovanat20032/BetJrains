# src/api — backend client (osoba 4)

```ts
import { registerPlayer, startRun, submitRun, getLeaderboard, getRunGhost,
         subscribeLeaderboard, sendLivePosition, sendLiveFinish, subscribeLivePlanes,
         ApiError, USING_MOCK_API } from '../api';
```

- Signatures: `docs/00-interfejsi.md` §8. Errors are `ApiError` with a stable `code`
  (`nickname_too_short`, `nickname_too_long`, `nickname_profanity`, `unknown_player`,
  `ticket_used`, `ticket_not_found`, `network`, ...).
- `VITE_USE_MOCK_API=true` (or no Supabase env vars) → `api.mock.ts`: in-memory backend seeded from
  `shared/mocks/`, 200–500 ms latency, **really validates & scores runs** with `shared/scoring`.
- Mock live planes go between tabs via `BroadcastChannel`: open `/` and `/screen` side by side.
  `/screen` also shows 3 bot planes replaying the mock ghost.
- `subscribeLeaderboard(cb)` calls `cb` once right away with the current top 10, then on every change.
- `submitRun` retries network errors 3× (same ticket; the server is idempotent per ticket).
