import { readFile } from 'node:fs/promises';
import path from 'node:path';

const usageServices = new Map([
  ['Fluid Active CPU', ['activeCpu', 'hour', 60]],
  ['Function Invocations', ['invocations', 'Invocations', 1]],
  ['Fluid Provisioned Memory', ['memory', 'gigabyte-hour', 1]],
  ['Fast Data Transfer', ['transfer', 'gigabyte', 1]],
  ['Fast Origin Transfer', ['originTransfer', 'gigabyte', 1000]],
  ['CDN Requests', ['cdnRequests', 'Requests', 1]],
  ['CDN Requests (Flat Rate CDN)', ['cdnRequests', 'Requests', 1]],
  ['CDN Requests - Additional CPU Duration', ['cdnCpu', 'hour', 3600]],
  ['CDN Requests - Additional CPU Duration (Flat Rate CDN)', ['cdnCpu', 'hour', 3600]],
  ['ISR Reads', ['isrReads', 'Reads', 1]],
  ['ISR Writes', ['isrWrites', 'Writes', 1]],
  ['Blob Storage Size', ['blobStorage', 'gigabyte', 1_000_000]],
  ['Blob Data Transfer', ['blobTransfer', 'gigabyte', 1_000_000]],
  ['Blob Simple Operations', ['blobSimple', 'Operations', 1]],
  ['Blob Advanced Operations', ['blobAdvanced', 'Operations', 1]],
  ['Build CPU Minutes', ['buildCpu', 'minute', 1]],
  ['Deployment Storage', ['deploymentStorage', 'gigabyte', 1]],
  ['Function Storage', ['functionsStorage', 'gigabyte', 1]],
]);
const capacityMetrics = new Set(['deploymentStorage', 'functionsStorage', 'blobStorage']);

export function readVercelUsage(jsonl, now = new Date()) {
  const fetchedAt = now.toISOString();
  const cutoff = now.getTime() - 30 * 86_400_000;
  const daily = new Map();
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    const [id, unit, multiplier] = usageServices.get(row.ServiceName) ?? [];
    const start = Date.parse(row.ChargePeriodStart);
    if (!id || row.ConsumedUnit !== unit || !Number.isFinite(row.ConsumedQuantity)
      || row.ConsumedQuantity < 0 || !Number.isFinite(start) || start < cutoff || start > now.getTime()) continue;
    const end = Date.parse(row.ChargePeriodEnd);
    if (capacityMetrics.has(id) && (Number.isFinite(end) ? end : start + 86_400_000) > now.getTime()) continue;
    const key = id + ':' + start;
    const bucket = daily.get(key) ?? { id, start, used: 0 };
    bucket.used += row.ConsumedQuantity * multiplier;
    daily.set(key, bucket);
  }

  const usage = {};
  for (const { id, start, used } of [...daily.values()].sort((a, b) => a.start - b.start)) {
    const recordedAt = new Date(start).toISOString();
    const capacity = capacityMetrics.has(id);
    // For deployment/function storage Vercel can emit a zero placeholder
    // for the newest interval before publishing the actual capacity.
    if (capacity && id !== 'blobStorage' && used === 0) continue;
    const existing = usage[id];
    usage[id] = {
      used: capacity ? used : (existing?.used ?? 0) + used,
      recordedAt,
      fetchedAt,
      source: 'vercel',
      ...(capacity ? {} : { periodStart: existing?.periodStart ?? recordedAt }),
    };
  }
  return usage;
}

export async function fetchVercelStorageUsage() {
  const auth = path.join(process.env.APPDATA ?? '', 'com.vercel.cli', 'Data', 'auth.json');
  const token = process.env.VERCEL_TOKEN || (process.env.APPDATA
    ? JSON.parse((await readFile(auth, 'utf8')).replace(/^\uFEFF/, '')).token : null);
  if (!token) throw new Error('Vercel login is unavailable');
  const now = new Date();
  const dayMs = 86_400_000;
  // Include the current billing interval even if its end is still ahead.
  const query = new URLSearchParams({
    slug: 'uch54s-projects',
    from: new Date(now.getTime() - 31 * dayMs).toISOString(),
    to: new Date(now.getTime() + dayMs).toISOString(),
  });
  const response = await fetch('https://api.vercel.com/v1/billing/charges?' + query, {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('Vercel billing usage returned HTTP ' + response.status);
  return readVercelUsage(await response.text(), new Date());
}
