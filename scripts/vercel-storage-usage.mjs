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

const DAY_MS = 86_400_000;
const teamSlug = 'uch54s-projects';

function hobbyUsagePeriod(now) {
  // Vercel's usage buckets start at midnight in Los Angeles. Use that
  // calendar to request 30 consecutive billing days, including today.
  const midnight = date => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date);
    const field = type => Number(parts.find(part => part.type === type).value);
    return Date.UTC(field('year'), field('month') - 1, field('day'));
  };
  const asPacificMidnight = day => {
    const offset = new Intl.DateTimeFormat('en', {
      timeZone: 'America/Los_Angeles', timeZoneName: 'shortOffset',
    }).formatToParts(new Date(day + 8 * 3_600_000)).find(part => part.type === 'timeZoneName').value;
    const hours = Number(offset.replace('GMT', ''));
    return day - hours * 3_600_000;
  };
  const today = midnight(now);
  const days = Array.from({ length: 30 }, (_, index) => asPacificMidnight(today - (29 - index) * DAY_MS));
  return { from: days[0], to: asPacificMidnight(today + DAY_MS), completedDays: days.slice(0, -1) };
}

export function readVercelUsage(jsonl, now = new Date(), period = hobbyUsagePeriod(now)) {
  const fetchedAt = now.toISOString();

  const daily = new Map();
  const cpuDays = new Set();
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    const [id, unit, multiplier] = usageServices.get(row.ServiceName) ?? [];
    const start = Date.parse(row.ChargePeriodStart);
    if (!Number.isFinite(start) || start < period.from || start >= period.to || start > now.getTime()) continue;
    if (row.ServiceName === 'Fluid Active CPU' && Number.isFinite(row.ConsumedQuantity)) {
      cpuDays.add(start);
    }
    if (!id || row.ConsumedUnit !== unit || !Number.isFinite(row.ConsumedQuantity)
      || row.ConsumedQuantity < 0) continue;
    const end = Date.parse(row.ChargePeriodEnd);
    if (capacityMetrics.has(id) && (Number.isFinite(end) ? end : start + DAY_MS) > now.getTime()) continue;
    const key = id + ':' + start;
    const bucket = daily.get(key) ?? { id, start, end, used: 0 };
    bucket.used += row.ConsumedQuantity * multiplier;
    daily.set(key, bucket);
  }

  const earliest = Math.min(...cpuDays);
  const usage = {};
  for (const { id, start, end, used } of [...daily.values()].sort((a, b) => a.start - b.start)) {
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
      ...(capacity ? {} : {
        periodStart: new Date(period.from).toISOString(),
        periodEnd: new Date(period.to).toISOString(),
        coverageComplete: period.completedDays.every(day => cpuDays.has(day)),
        ...(Number.isFinite(earliest) ? { dataStart: new Date(earliest).toISOString() } : {}),
        ...(Number.isFinite(end) ? { latestBucketEnd: new Date(end).toISOString() } : {}),
      }),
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
  const headers = { Authorization: 'Bearer ' + token };
  const period = hobbyUsagePeriod(now);
  const query = new URLSearchParams({
    slug: teamSlug,
    from: new Date(period.from).toISOString(),
    to: new Date(period.to).toISOString(),
  });
  const response = await fetch('https://api.vercel.com/v1/billing/charges?' + query, {
    headers, signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('Vercel billing usage returned HTTP ' + response.status);
  return readVercelUsage(await response.text(), new Date(), period);
}
