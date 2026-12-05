import type { RunSubmit, RunSubmitResult } from '../../shared/types.ts';
import { ApiError, submitRun } from '../api/index.ts';
import { STORAGE_KEYS } from '../app/format.ts';

export interface PendingRun {
  id: string;
  payload: RunSubmit;
  queuedAt: number;
}

const RETRY_INTERVAL_MS = 5000;
const MAX_QUEUE_AGE_MS = 10 * 60_000;

function readQueue(): PendingRun[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PENDING_RUNS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter(
      (item): item is PendingRun =>
        item &&
        typeof item.id === 'string' &&
        typeof item.queuedAt === 'number' &&
        now - item.queuedAt < MAX_QUEUE_AGE_MS &&
        item.payload &&
        typeof item.payload.ticket === 'string',
    );
  } catch {
    return [];
  }
}

function writeQueue(items: PendingRun[]): void {
  try {
    if (items.length === 0) localStorage.removeItem(STORAGE_KEYS.PENDING_RUNS);
    else localStorage.setItem(STORAGE_KEYS.PENDING_RUNS, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

export function enqueuePendingRun(payload: RunSubmit): PendingRun {
  const entry: PendingRun = {
    id: `${payload.ticket}-${Date.now()}`,
    payload,
    queuedAt: Date.now(),
  };
  const queue = readQueue().filter((item) => item.payload.ticket !== payload.ticket);
  queue.push(entry);
  writeQueue(queue);
  return entry;
}

export function getPendingCount(): number {
  return readQueue().length;
}

type SyncListener = (ticket: string, result: RunSubmitResult) => void;
const listeners = new Set<SyncListener>();
let flushing = false;
let retryTimer: number | null = null;

export function onPendingRunSynced(cb: SyncListener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Attempt to submit all queued runs; keeps network errors for next retry, drops permanent rejections. */
export async function flushPendingRuns(): Promise<void> {
  if (flushing) return;
  const queue = readQueue();
  if (queue.length === 0) return;

  flushing = true;
  const remaining: PendingRun[] = [];

  try {
    for (const item of queue) {
      try {
        const res = await submitRun(item.payload);
        for (const cb of listeners) cb(item.payload.ticket, res);
      } catch (err) {
        const isPermanent =
          err instanceof ApiError &&
          ['ticket_used', 'ticket_not_found', 'ticket_wrong_player', 'track_version_mismatch'].includes(err.code);
        if (!isPermanent) {
          remaining.push(item);
        }
      }
    }
    writeQueue(remaining);
  } finally {
    flushing = false;
  }
}

export function startOfflineSyncLoop(): () => void {
  void flushPendingRuns();
  const onOnline = () => void flushPendingRuns();
  window.addEventListener('online', onOnline);
  retryTimer = window.setInterval(() => void flushPendingRuns(), RETRY_INTERVAL_MS);

  return () => {
    window.removeEventListener('online', onOnline);
    if (retryTimer !== null) {
      window.clearInterval(retryTimer);
      retryTimer = null;
    }
  };
}
