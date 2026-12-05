// Regenerates shared/mocks/*.json from the test track so mock data is physically consistent.
// Run: npx tsx scripts/gen-mocks.ts
import { writeFileSync } from 'node:fs';
import type { Ghost, LeaderboardEntry, RunSubmitResult, TrackData } from '../shared/types.ts';
import { countCoins, scoreMs } from '../shared/scoring/index.ts';
import { generatePath } from './lib/pathgen.ts';
import trackJson from '../shared/track.test.json' with { type: 'json' };

const track = trackJson as TrackData;
const out = (name: string, data: unknown) =>
  writeFileSync(new URL(`../shared/mocks/${name}`, import.meta.url), JSON.stringify(data, null, 2) + '\n');

const route = [
  { atZ: 100, col: 0, level: 1 },
  { atZ: 240, col: 2, level: 1 },
  { atZ: 290, col: 2, level: 2 },
  { atZ: 470, col: 0, level: 0 },
  { atZ: 550, col: 1, level: 0 },
  { atZ: 990, col: 1, level: 1 },
  { atZ: 1070, col: 0, level: 2 },
  { atZ: 1230, col: 1, level: 0 },
  { atZ: 1390, col: 0, level: 1 },
  { atZ: 1450, col: 1, level: 1 },
] as const;

const g = generatePath({ track, agent: 'gemini', gas: (t) => (t % 4000 < 3000 ? 1 : 0.3), moves: [...route] });
const coins = countCoins(g.path, track, 'gemini');
const ghost: Ghost = {
  runId: '00000000-0000-4000-8000-000000000001',
  nickname: 'Ada',
  agent: 'gemini',
  timeMs: g.timeMs,
  coins,
  scoreMs: scoreMs(g.timeMs, coins),
  path: g.path,
};
out('ghost.json', ghost);

const names = ['Ada', 'Linus', 'Grace', 'Ken', 'Margaret', 'Dennis', 'Barbara', 'Guido', 'Anders', 'Brendan', 'Yukihiro', 'Rasmus'];
const agents = ['gemini', 'claude-code', 'copilot', 'chatgpt', 'junie'] as const;
const base = Date.parse('2026-12-05T10:00:00Z');
const leaderboard: LeaderboardEntry[] = names.map((nickname, i) => {
  const timeMs = ghost.timeMs + i * 650 + (i % 3) * 120;
  const c = ghost.coins; // api.mock recomputes coins from each entry's (slowed) ghost anyway
  return {
    rank: i + 1,
    runId: i === 0 ? ghost.runId : `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    playerId: `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    nickname,
    agent: i === 0 ? 'gemini' : agents[i % agents.length],
    timeMs,
    coins: c,
    scoreMs: scoreMs(timeMs, c),
    createdAt: new Date(base + i * 97_000).toISOString(),
  };
});
leaderboard.sort((a, b) => a.scoreMs - b.scoreMs || a.createdAt.localeCompare(b.createdAt));
leaderboard.forEach((e, i) => (e.rank = i + 1));
// Keep the ghost consistent with #1.
leaderboard[0] = { ...leaderboard[0], runId: ghost.runId, nickname: ghost.nickname, agent: ghost.agent, timeMs: ghost.timeMs, coins: ghost.coins, scoreMs: ghost.scoreMs };
out('leaderboard.json', leaderboard);

const submit: RunSubmitResult = {
  runId: '00000000-0000-4000-8000-0000000000ff',
  valid: true,
  timeMs: ghost.timeMs + 2400,
  coins: ghost.coins - 1,
  scoreMs: scoreMs(ghost.timeMs + 2400, ghost.coins - 1),
  rank: 5,
  percentile: 67,
  isPersonalBest: true,
  isTop10: true,
};
out('submitResult.json', submit);
console.log('mocks written', { ghostSamples: g.path.length / 4, timeMs: g.timeMs, coins });
