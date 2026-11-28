'use client';
import { invoke } from '@tauri-apps/api/core';

const pending = new Map<string, number>();
const localPending = new Map<string, number>();
const weeklyPending = new Map<string, number>();
let retryBatch: { batchId: string; counts: Record<string, number>; localOnly?: true; weeklyOnly?: true } | undefined;
let retryTimer: number | undefined;
let generation = 0;
let flushing: Promise<void> | undefined;
const SAVE_INTERVAL_MS = 3_000;
let saveTimer: number | undefined;

async function flush() {
  if (flushing) return flushing;
  flushing = (async () => {
    do {
      await flushOnce();
    } while (!retryBatch && (pending.size > 0 || localPending.size > 0 || weeklyPending.size > 0));
  })().finally(() => { flushing = undefined; });
  return flushing;
}

async function flushOnce() {
  if (!retryBatch) {
    const source = pending.size > 0 ? pending : localPending.size > 0 ? localPending : weeklyPending;
    if (source.size === 0) return;
    retryBatch = {
      batchId: crypto.randomUUID(),
      counts: Object.fromEntries(source),
      ...(source === localPending ? { localOnly: true as const } : {}),
      ...(source === weeklyPending ? { weeklyOnly: true as const } : {}),
    };
    source.clear();
  }
  const batch = retryBatch;
  const startedAt = generation;
  try {
    await invoke('member_record_batch', batch);
    if (generation === startedAt && retryBatch === batch) retryBatch = undefined;
  } catch {
    // Keep the same batch id and payload: Rust persists it atomically and deduplicates retries.
    if (generation === startedAt && retryBatch === batch && retryTimer === undefined) {
      retryTimer = window.setTimeout(() => { retryTimer = undefined; void flush(); }, 60_000);
    }
  }
}

export function countMemberFeature(feature: string, mode: 'both' | 'local' | 'weekly' = 'both') {
  const target = mode === 'local' ? localPending : mode === 'weekly' ? weeklyPending : pending;
  target.set(feature, (target.get(feature) ?? 0) + 1);
  if (saveTimer === undefined && retryTimer === undefined) {
    saveTimer = window.setTimeout(() => {
      saveTimer = undefined;
      void flush();
    }, SAVE_INTERVAL_MS);
  }
}

export async function flushMemberFeatureQueue() {
  if (saveTimer !== undefined) {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  await flush();
}

export function stopSharingMemberFeatures() {
  for (const [feature, count] of pending) {
    localPending.set(feature, (localPending.get(feature) ?? 0) + count);
  }
  pending.clear();
  weeklyPending.clear();
  if (retryBatch?.weeklyOnly) retryBatch = undefined;
  else if (retryBatch) retryBatch.localOnly = true;
}

export function clearMemberFeatureQueue() {
  generation++;
  localPending.clear();
  weeklyPending.clear();
  pending.clear();
  retryBatch = undefined;
  if (retryTimer !== undefined) window.clearTimeout(retryTimer);
  retryTimer = undefined;
  if (saveTimer !== undefined) window.clearTimeout(saveTimer);
  saveTimer = undefined;
}
