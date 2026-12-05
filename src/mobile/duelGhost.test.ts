import { describe, expect, it } from 'vitest';
import { sampleCount } from '../../shared/scoring/path.ts';
import type { DuelPeer } from '../api/contract.ts';
import { appendDuelGhostPosition, createDuelGhost } from './duelGhost.ts';

const opponent: DuelPeer = {
  id: 'opponent-id',
  nickname: 'Ada',
  agent: 'claude-code',
  planeId: 'claude-plane',
};

describe('duel ghost path', () => {
  it('starts with a sample so the 3D ghost is created before live telemetry arrives', () => {
    const ghost = createDuelGhost(opponent);

    expect(ghost.path).toEqual([0, 0, 0, 0]);
    expect(sampleCount(ghost.path)).toBe(1);
    expect(ghost.planeId).toBe(opponent.planeId);
  });

  it('appends ordered positions, replaces duplicate timestamps, and clamps to track bounds', () => {
    const ghost = createDuelGhost(opponent);

    appendDuelGhostPosition(ghost, { t: 100, z: 12, x: 4, y: -4 }, 100);
    appendDuelGhostPosition(ghost, { t: 100, z: 12, x: 2, y: -2 }, 100);
    appendDuelGhostPosition(ghost, { t: 90, z: 11, x: 0, y: 0 }, 100);
    appendDuelGhostPosition(ghost, { t: 200, z: 101, x: 4, y: -4 }, 100);

    expect(sampleCount(ghost.path)).toBe(3);
    expect(ghost.path).toEqual([0, 0, 0, 0, 100, 1200, 200, -200, 200, 10000, 300, -300]);
    expect(ghost.timeMs).toBe(200);
  });

  it('ignores malformed positions and backward movement', () => {
    const ghost = createDuelGhost(opponent);

    appendDuelGhostPosition(ghost, { t: 100, z: 12, x: 0, y: 0 }, 100);
    appendDuelGhostPosition(ghost, { t: 200, z: 11, x: 0, y: 0 }, 100);
    appendDuelGhostPosition(ghost, { t: 300, z: Number.NaN, x: 0, y: 0 }, 100);

    expect(sampleCount(ghost.path)).toBe(2);
    expect(ghost.timeMs).toBe(100);
  });
});