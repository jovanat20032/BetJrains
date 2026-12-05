import { CELL_SIZE, POS_SCALE } from '../../shared/constants.ts';
import type { Ghost, PlanePosition } from '../../shared/types.ts';
import type { DuelPeer } from '../api/contract.ts';

export function createDuelGhost(opponent: DuelPeer): Ghost {
  return {
    runId: `duel-${opponent.id}`,
    nickname: opponent.nickname,
    agent: opponent.agent,
    planeId: opponent.planeId,
    timeMs: 0,
    coins: 0,
    scoreMs: 0,
    points: 0,
    crashed: false,
    live: true,
    // RaceScene creates the ghost model only when its path has at least one sample.
    path: [0, 0, 0, 0],
  };
}

export function appendDuelGhostPosition(
  ghost: Ghost | null,
  position: PlanePosition,
  trackLengthZ: number,
): void {
  if (
    !ghost ||
    !Number.isFinite(position.t) ||
    !Number.isFinite(position.z) ||
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y) ||
    !Number.isFinite(trackLengthZ) ||
    position.t < 0 ||
    position.z < 0 ||
    trackLengthZ <= 0
  ) {
    return;
  }

  const timeMs = Math.round(position.t);
  const path = ghost.path;
  const lastSample = path.length - 4;
  if (lastSample >= 0) {
    if (timeMs < path[lastSample]) return;
    if (position.z < path[lastSample + 1] / POS_SCALE) return;
  }

  const sample = [
    timeMs,
    Math.round(Math.min(trackLengthZ, position.z) * POS_SCALE),
    Math.round(Math.max(-CELL_SIZE, Math.min(CELL_SIZE, position.x)) * POS_SCALE),
    Math.round(Math.max(-CELL_SIZE, Math.min(CELL_SIZE, position.y)) * POS_SCALE),
  ];
  if (lastSample >= 0 && timeMs === path[lastSample]) path.splice(lastSample, 4, ...sample);
  else path.push(...sample);
  ghost.timeMs = Math.max(ghost.timeMs, timeMs);
}