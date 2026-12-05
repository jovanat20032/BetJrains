// Regenerates shared/mocks/*.json from the CURRENT track (shared/track.json, else track.test.json) so mock
// data is physically consistent with what the game plays.
// Run: npx tsx scripts/gen-mocks.ts

import type { Ghost, LeaderboardEntry, RunSubmitResult, TrackData } from '../shared/types.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { countCoins, scoreMs, scoreRun, validatePath } from '../shared/scoring/index.ts';
import { generatePath, type Move } from './lib/pathgen.ts';
const trackFile = new URL(
  existsSync(new URL('../shared/track.json', import.meta.url)) ? '../shared/track.json' : '../shared/track.test.json',
  import.meta.url,
);
const track: TrackData = JSON.parse(readFileSync(trackFile, 'utf8'));
const out = (name: string, data: unknown) =>
  writeFileSync(new URL(`../shared/mocks/${name}`, import.meta.url), JSON.stringify(data, null, 2) + '\n');

// Ghost route: steer toward coins (one target every >= 60 units), so the mock ghost collects some.
const route: Move[] = [];
for (const o of [...track.objects].sort((a, b) => a.z - b.z)) {
  if (o.type !== 'coin' || o.z < 100) continue;
  if (route.length && o.z - route[route.length - 1].atZ < 100) continue;
  route.push({ atZ: o.z - 40, col: o.col as Move['col'], level: o.level as Move['level'] });
}

const g = generatePath({ track, agent: 'gemini', gas: (t) => (t % 4000 < 3000 ? 1 : 0.3), moves: [...route] });
const coins = countCoins(g.path, track, 'gemini');
if (g.crashed) throw new Error('mock ghost crashed: adjust the route');
const check = validatePath(g.path, track, g.timeMs, 'gemini');
if (!check.ok) throw new Error(`mock ghost does not validate: ${JSON.stringify(check)}`);
const points = scoreRun(g.path, track, 'gemini', g.timeMs, false).points;
console.log(`track v${track.track_version}: ghost ${g.timeMs} ms, ${coins} coins, valid`);
const ghost: Ghost = {
  runId: '00000000-0000-4000-8000-000000000001',
  nickname: 'Ada',
  agent: 'gemini',
  timeMs: g.timeMs,
  coins,
  scoreMs: scoreMs(g.timeMs, coins),
  points,
  crashed: false,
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
    points: points - i * 650 - (i % 3) * 120, // api.mock recomputes from each entry's (slowed) ghost anyway
    crashed: false,
    createdAt: new Date(base + i * 97_000).toISOString(),
  };
});
leaderboard.sort((a, b) => b.points - a.points || a.createdAt.localeCompare(b.createdAt));
leaderboard.forEach((e, i) => (e.rank = i + 1));
// Keep the ghost consistent with #1.
leaderboard[0] = { ...leaderboard[0], runId: ghost.runId, nickname: ghost.nickname, agent: ghost.agent, timeMs: ghost.timeMs, coins: ghost.coins, scoreMs: ghost.scoreMs, points: ghost.points };
out('leaderboard.json', leaderboard);

const submit: RunSubmitResult = {
  runId: '00000000-0000-4000-8000-0000000000ff',
  valid: true,
  timeMs: ghost.timeMs + 2400,
  coins: ghost.coins - 1,
  scoreMs: scoreMs(ghost.timeMs + 2400, ghost.coins - 1),
  points: ghost.points - 2900,
  crashed: false,
  rank: 5,
  percentile: 67,
  isPersonalBest: true,
  isTop10: true,
};
out('submitResult.json', submit);
console.log('mocks written', { ghostSamples: g.path.length / 4, timeMs: g.timeMs, coins });
