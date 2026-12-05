import type { LivePlane } from '../../shared/types.ts';
import { LIVE_PLANE_TIMEOUT_MS, LIVE_POSITION_HZ } from '../../shared/constants.ts';

export const PLAYER_ID_KEY = 'betjrains_player_id';

export function uuidv4(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Fallback for older mobile browsers / non-secure contexts.
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** existingId > localStorage > new UUID (persisted). */
export function resolvePlayerId(existingId?: string): string {
  let id = existingId;
  try {
    id ??= localStorage.getItem(PLAYER_ID_KEY) ?? undefined;
  } catch {
    /* private mode */
  }
  id ??= uuidv4();
  try {
    localStorage.setItem(PLAYER_ID_KEY, id);
  } catch {
    /* private mode */
  }
  return id;
}

/** Per-player throttle to LIVE_POSITION_HZ. Returns true if this packet may be sent now. */
export function createLiveThrottle(): (playerId: string) => boolean {
  const minGap = 1000 / LIVE_POSITION_HZ;
  const last = new Map<string, number>();
  return (playerId) => {
    const now = performance.now();
    const prev = last.get(playerId) ?? -Infinity;
    if (now - prev < minGap - 5) return false;
    last.set(playerId, now);
    return true;
  };
}

/**
 * Collects the latest position per player for /screen. Timeouts use the LOCAL clock
 * (receivedAt), never the sender's clock.
 */
export function createLivePlanesTracker(cb: (planes: LivePlane[]) => void) {
  const planes = new Map<string, { plane: LivePlane; receivedAt: number }>();
  const emit = () => cb([...planes.values()].map((p) => p.plane));
  const sweep = setInterval(() => {
    const now = performance.now();
    let changed = false;
    for (const [id, p] of planes) {
      if (now - p.receivedAt > LIVE_PLANE_TIMEOUT_MS) {
        planes.delete(id);
        changed = true;
      }
    }
    if (changed) emit();
  }, 250);
  return {
    pos(plane: LivePlane) {
      planes.set(plane.playerId, { plane, receivedAt: performance.now() });
      emit();
    },
    finish(playerId: string) {
      if (planes.delete(playerId)) emit();
    },
    stop() {
      clearInterval(sweep);
    },
  };
}
