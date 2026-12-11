import path from 'node:path';
import { fileURLToPath } from 'node:url';

const profile = process.env.VERCEL_CPU_BROWSER_PROFILE
  || fileURLToPath(new URL('../my/vercel-cpu-browser/', import.meta.url));
const usagePage = 'https://vercel.com/uch54s-projects/~/usage/vercel-functions-fluid-cpu-duration';
const hourMs = 3_600_000;
const windowMs = 30 * 24 * hourMs;

async function openBrowser(headless) {
  const { chromium } = await import('playwright');
  return chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless, timeout: 8_000,
  });
}

export function readCpuScreenTotal(value) {
  const match = value.trim().match(/^(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+(?:\.\d+)?)s)?$/);
  if (!match?.slice(1).some(Boolean)) throw new Error('Vercel CPUの合計を確認できません');
  return Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0) + Number(match[3] ?? 0) / 60;
}

const usageGraphs = {
  activeCpu: ['vercel-functions-fluid-cpu-duration', readCpuScreenTotal],
  invocations: ['vercel-functions-invocations', value => readGraphQuantity(value, /^([\d,]+) Invocations$/)],
  memory: ['vercel-functions-fluid-duration', value => readGraphQuantity(value, /^([\d,]+(?:\.\d+)?) GB-Hrs$/)],
  cdnRequests: ['networking-edge-requests', value => readGraphQuantity(value, /^([\d,]+) Requests$/), ['Total'], 'Count'],
  transfer: ['networking-fast-data-transfer', value => readGraphTransfer(value) / 1_000_000_000, ['Incoming', 'Outgoing'], 'Direction'],
  originTransfer: ['networking-fast-origin-transfer', value => readGraphTransfer(value) / 1_000_000, ['Incoming', 'Outgoing'], 'Direction'],
  isrReads: ['isr-reads', value => readGraphQuantity(value, /^([\d,]+) Read Units$/), ['Total'], 'Count'],
  isrWrites: ['isr-writes', value => readGraphQuantity(value, /^([\d,]+) Write Units$/), ['Total'], 'Count'],
  imageTransforms: ['image-optimization-image-transformations', value => readGraphQuantity(value, /^([\d,]+) Transformations$/), ['Total'], 'Count'],
  imageReads: ['image-optimization-image-cache-reads', value => readGraphQuantity(value, /^([\d,]+) Read Units$/), ['Total'], 'Count'],
  imageWrites: ['image-optimization-image-cache-writes', value => readGraphQuantity(value, /^([\d,]+) Write Units$/), ['Total'], 'Count'],
  blobSimple: ['blob-simple-operations', value => readGraphQuantity(value, /^([\d,]+) Operations$/), null, 'Stores'],
  blobAdvanced: ['blob-advanced-operations', value => readGraphQuantity(value, /^([\d,]+) Operations$/), null, 'Stores'],
  webAnalytics: ['observability-web-analytics', value => readGraphQuantity(value, /^([\d,]+) events$/), ['Web Analytics Events'], 'Count'],
  blobTransfer: ['blob-data-transfer', value => readGraphTransfer(value) / 1_000, null, 'Stores'],
};

function readGraphQuantity(value, pattern) {
  const match = value.match(pattern);
  if (!match) throw new Error('Vercel公式画面の合計を確認できません');
  return Number(match[1].replaceAll(',', ''));
}

const bytesPerUnit = { B: 1, kB: 1_000, KB: 1_000, MB: 1_000_000, GB: 1_000_000_000, TB: 1_000_000_000_000 };

export function readGraphTransfer(value) {
  const match = value.match(/^([\d,]+(?:\.\d+)?) (B|kB|KB|MB|GB|TB)$/);
  if (!match) throw new Error('Vercel公式画面の転送量を確認できません');
  return Number(match[1].replaceAll(',', '')) * bytesPerUnit[match[2]];
}

async function readGraphValues(page, labels) {
  if (labels) {
    return Promise.all(labels.map(async label => {
      const row = page.getByText(label, { exact: true }).locator('..').filter({ hasText: /\d/ });
      const [, value] = (await row.innerText()).split('\n');
      return value?.trim() ?? '';
    }));
  }

  const stores = page.locator('[class~="grid-cols-[1fr_auto_auto]"] > [class~="grid-cols-subgrid"]');
  await stores.first().waitFor();
  const rows = (await stores.allInnerTexts()).map(text => text.split('\n').map(part => part.trim()));
  const shares = rows.map(([, , percent]) => /^\d+(?:\.\d+)?%$/.test(percent) ? Number.parseFloat(percent) : NaN);
  const totalShare = shares.reduce((sum, share) => sum + share, 0);
  if (!Number.isFinite(totalShare) || Math.abs(totalShare - 100) > rows.length * 0.05 + 0.01
    || new Set(rows.map(([name]) => name)).size !== rows.length) {
    throw new Error('Vercel公式画面で全Blobストアの転送量を確認できません');
  }
  return rows.map(([, value]) => value);
}

async function readUsageGraph(browser, metric, now) {
  const [route, readTotal, labels = ['function'], view = 'Type'] = usageGraphs[metric];
  const end = Math.floor(now.getTime() / hourMs) * hourMs;
  const start = end - windowMs;
  const link = new URL(route, usagePage);
  link.search = new URLSearchParams({ from: String(start), range: 'last-30-days', view });
  const page = await browser.newPage();
  try {
    page.setDefaultTimeout(15_000);
    await page.goto(link.href, { waitUntil: 'domcontentloaded', timeout: 8_000 });
    await page.getByRole('button', { name: /^Time Range\s*Last 30 Days$/ }).waitFor();
    const displayedPeriod = await page.getByText(
      /^[A-Z][a-z]{2} \d{1,2}(?:, \d{4})?\s*[–−-]\s*[A-Z][a-z]{2} \d{1,2}, \d{4}$/,
    ).innerText();
    const values = await readGraphValues(page, labels);
    await page.locator('body').filter({ hasText: 'All Projects' }).waitFor();
    const actual = new URL(page.url());
    if (actual.origin !== link.origin || actual.pathname !== link.pathname
      || actual.searchParams.get('from') !== String(start)
      || actual.searchParams.get('range') !== 'last-30-days'
      || actual.searchParams.get('view') !== view
      || actual.searchParams.has('projectId')
      || !(await page.locator('body').innerText()).split('\n').some(line => line.trim() === 'All Projects')
      || (actual.searchParams.has('to') && actual.searchParams.get('to') !== String(end))) {
      throw new Error('Vercel公式画面の表示条件を確認できません');
    }
    const used = values.reduce((total, value) => total + readTotal(value), 0);
    const fetchedAt = new Date().toISOString();
    return {
      used, fetchedAt, recordedAt: fetchedAt, coverageComplete: true, source: metric === 'activeCpu' ? 'vercel-cpu-live' : 'vercel-usage-live', displayedPeriod,
      ...(metric.endsWith('Transfer') || metric === 'transfer' ? { roundedGraphTotal: true } : {}),
      periodStart: new Date(start).toISOString(), periodEnd: new Date(end).toISOString(),
    };
  } finally {
    await page.close();
  }
}

export async function fetchVercelUsageScreens(now = new Date(), metrics = Object.keys(usageGraphs)) {
  const browser = await openBrowser(true);
  try {
    const results = [];
    for (let offset = 0; offset < metrics.length; offset += 4) {
      const batch = metrics.slice(offset, offset + 4);
      results.push(...await Promise.allSettled(batch.map(metric => readUsageGraph(browser, metric, now))));
    }
    return Object.fromEntries(results.flatMap((result, index) =>
      result.status === 'fulfilled' ? [[metrics[index], result.value]] : []));
  } finally {
    await browser.close();
  }
}

export async function fetchVercelCpuScreen(now = new Date()) {
  const { activeCpu } = await fetchVercelUsageScreens(now, ['activeCpu']);
  if (!activeCpu) throw new Error('Vercel CPUの公式画面を取得できません');
  return activeCpu;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--login')) {
    const browser = await openBrowser(false);
    const page = browser.pages()[0] ?? await browser.newPage();
    await page.goto(usagePage, { waitUntil: 'domcontentloaded' });
    console.log('専用のChromeでVercelにログインし、Usage画面が表示されたらChromeを閉じてください。');
  } else {
    console.log(await fetchVercelCpuScreen());
  }
}
