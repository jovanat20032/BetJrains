import type { AgentId, GhostPath, TrackData, TrackObject } from '../types.ts';
import { AGENT_BOOSTS, CELL_SIZE, COIN_VALUE_MS, HIT_RADIUS } from '../constants.ts';
import { crossingAtZ, type Crossing } from './path.ts';

export function scoreMs(timeMs: number, coins: number): number {
  return timeMs - coins * COIN_VALUE_MS;
}

/** World-space center of a grid cell. */
export function cellCenter(obj: Pick<TrackObject, 'col' | 'level'>): { x: number; y: number } {
  return { x: (obj.col - 1) * CELL_SIZE, y: (obj.level - 1) * CELL_SIZE };
}

/** Pickup radius for an object at race time t (Copilot magnet only affects coins). */
export function hitRadius(type: TrackObject['type'], agent: AgentId, t: number): number {
  if (type === 'coin' && agent === 'copilot' && t <= AGENT_BOOSTS.copilot.durationMs) {
    return AGENT_BOOSTS.copilot.radius;
  }
  return HIT_RADIUS;
}

export interface ObjectHit {
  obj: TrackObject;
  at: Crossing;
}

/** Every track object of `type` that the path touched, in z order. */
export function objectHits(
  path: GhostPath,
  track: TrackData,
  agent: AgentId,
  type: TrackObject['type'],
  radiusSlack = 0,
): ObjectHit[] {
  const hits: ObjectHit[] = [];
  for (const obj of track.objects) {
    if (obj.type !== type) continue;
    const at = crossingAtZ(path, obj.z);
    if (!at) continue;
    const c = cellCenter(obj);
    const d = Math.hypot(at.x - c.x, at.y - c.y);
    if (d <= hitRadius(type, agent, at.t) + radiusSlack) hits.push({ obj, at });
  }
  return hits;
}

/** Coins collected over the whole run. The server uses ONLY this number. */
export function countCoins(path: GhostPath, track: TrackData, agent: AgentId): number {
  return objectHits(path, track, agent, 'coin').length;
}

/** Coins collected up to race time tMs (for ghost delta on HUD). */
export function coinsAt(path: GhostPath, track: TrackData, agent: AgentId, tMs: number): number {
  let n = 0;
  for (const h of objectHits(path, track, agent, 'coin')) if (h.at.t <= tMs) n++;
  return n;
}
