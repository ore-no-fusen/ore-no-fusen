import { readFile } from 'node:fs/promises';
import path from 'node:path';

const services = new Map([
  ['Deployment Storage', 'deploymentStorage'],
  ['Function Storage', 'functionsStorage'],
]);

export function readStorageUsage(jsonl) {
  const daily = new Map();
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    const metric = services.get(row.ServiceName);
    if (!metric || row.ConsumedUnit !== 'gigabyte'
      || !Number.isFinite(row.ConsumedQuantity) || row.ConsumedQuantity < 0
      || !Number.isFinite(Date.parse(row.ChargePeriodStart))) continue;
    const key = metric + ':' + row.ChargePeriodStart;
    const used = (daily.get(key)?.used ?? 0) + row.ConsumedQuantity;
    daily.set(key, { metric, used, recordedAt: row.ChargePeriodStart });
  }
  const latest = {};
  for (const { metric, used, recordedAt } of daily.values()) {
    if (used > 0 && (!latest[metric] || Date.parse(recordedAt) > Date.parse(latest[metric].recordedAt))) {
      latest[metric] = { used, recordedAt, source: 'vercel' };
    }
  }
  return latest;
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
    from: new Date(now.getTime() - 7 * dayMs).toISOString(),
    to: new Date(now.getTime() + dayMs).toISOString(),
  });
  const response = await fetch('https://api.vercel.com/v1/billing/charges?' + query, {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('Vercel billing usage returned HTTP ' + response.status);
  return readStorageUsage(await response.text());
}
