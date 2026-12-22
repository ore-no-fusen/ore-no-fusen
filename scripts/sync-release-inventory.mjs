import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readVercelToken } from './vercel-storage-usage.mjs';

const production = 'ore-no-fusen.vercel.app';
const preview = 'ore-no-fusen-git-develop-uch54s-projects.vercel.app';
const storeApp = 'https://manage.devcenter.microsoft.com/v1.0/my/applications/9N4MW0V2MVVG';
const packageVersion = /^\d+\.\d+\.\d+\.\d+$/;

async function request(url, options) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000), redirect: 'error', ...options });
  if (!response.ok) throw new Error(new URL(url).hostname + ' HTTP ' + response.status);
  return response;
}

export function readPublishedStoreVersion(submission) {
  const rollout = submission.packageDeliveryOptions?.packageRollout;
  const versions = new Set(submission.applicationPackages?.filter(pkg =>
    /^(x64|neutral)$/i.test(pkg.architecture) && pkg.fileStatus === 'Uploaded'
    && pkg.targetDeviceFamilies?.some(family => /^Windows\.(Desktop|Universal)\b/i.test(family))
    && packageVersion.test(pkg.version)).map(pkg => pkg.version));
  if (submission.status !== 'Published' || versions.size !== 1
    || (rollout?.isPackageRollout && rollout.packageRolloutStatus !== 'PackageRolloutComplete')) {
    throw new Error('Storeの一般公開済みx64版を確認できません');
  }
  return [...versions][0];
}

const productId = '9N4MW0V2MVVG';

export function publicStoreRecord(product, listing) {
  if (product?.ProductId !== productId || listing?.ProductId !== productId ||
      listing.IsPrivatePreview !== false || !listing.IsDownloadable || listing.Language?.toLowerCase() !== 'ja-jp') {
    throw new Error('日本の公開Store商品を確認できません');
  }
  const versions = new Set(product.DisplaySkuAvailabilities.flatMap(item => item.Sku.Properties.Packages ?? [])
    .map(pkg => /^ONFStudios\.FUSEN_(\d+\.\d+\.\d+\.\d+)_x64__bjrn10gahtsj2$/.exec(pkg.PackageFullName)?.[1]).filter(Boolean));
  const [version] = versions;
  const notes = listing.Notes?.[0]?.trim();
  const heading = /^(?:バージョン\s*|[vV]?)?(\d+\.\d+\.\d+)(?:\r?\n|$)/.exec(notes);
  if (versions.size !== 1 || !heading || heading[1] !== version.split('.').slice(0, 3).join('.') || !notes.slice(heading[0].length).trim()) {
    throw new Error('公開x64版と日本語更新情報の版が一致しません');
  }
  return { version, notes };
}

async function getPublicStore() {
  const [catalog, listing] = await Promise.all([
    request('https://displaycatalog.mp.microsoft.com/v7.0/products/' + productId + '?market=JP&languages=ja-jp'),
    request('https://storeedgefd.dsx.mp.microsoft.com/v9.0/products/' + productId + '?market=JP&locale=ja-JP&deviceFamily=Windows.Desktop'),
  ]);
  return publicStoreRecord((await catalog.json()).Product, (await listing.json()).Payload);
}

async function getStoreVersion() {
  const decided = process.env.DECIDED_STORE_MSIX_VERSION?.trim();
  if (decided) {
    if (!packageVersion.test(decided)) throw new Error('Store版は4桁構成で指定してください');
    return { version: decided, releaseDecided: true };
  }
  const { STORE_TENANT_ID: tenant, STORE_CLIENT_ID: client, STORE_CLIENT_SECRET: secret } = process.env;
  if (!tenant || !client || !secret) return getPublicStore();
  const token = await (await request('https://login.microsoftonline.com/' + encodeURIComponent(tenant) + '/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: client, client_secret: secret, resource: 'https://manage.devcenter.microsoft.com' }),
  })).json();
  if (!token.access_token) throw new Error('Partner Centerの認証に失敗');
  const headers = { Authorization: 'Bearer ' + token.access_token };
  const app = await (await request(storeApp, { headers })).json();
  const submissionId = app.lastPublishedApplicationSubmission?.id;
  if (!/^\d+$/.test(submissionId ?? '')) throw new Error('Store公開申請を確認できません');
  const submission = await (await request(storeApp + '/submissions/' + submissionId, { headers })).json();
  const japanese = Object.entries(submission.listings ?? {}).find(([locale]) => locale.toLowerCase() === 'ja-jp')?.[1];
  return { notes: japanese?.baseListing?.releaseNotes, version: readPublishedStoreVersion(submission), pending: Boolean(app.pendingApplicationSubmission?.id) };
}

export function validatedWeb(web, now = Date.now()) {
  const valid = item => /^dpl_[A-Za-z0-9]+$/.test(item?.id) && /^[a-f0-9]{40}$/.test(item?.sha);
  if (!valid(web) || !valid(web.previewDeployment) || !/^\d+\.\d+\.\d+$/.test(web.apiVersion)
    || !/^\d+\.\d+\.\d+-pwa\.\d+$/.test(web.pwaVersion) || !Number.isSafeInteger(web.checkedAt)
    || Math.abs(now - web.checkedAt) > 900000) throw new Error('Vercel照合情報が不正または15分以上経過しています');
  return web;
}

export async function getWebDeployment() {
  const headers = { Authorization: 'Bearer ' + await readVercelToken() };
  const resolveDeployment = async host => {
    const deployment = await (await request('https://api.vercel.com/v13/deployments/' + host + '?slug=uch54s-projects', { headers })).json();
    const sha = deployment.gitSource?.sha ?? deployment.meta?.githubCommitSha ?? deployment.meta?.gitCommitSha;
    if (deployment.name !== 'ore-no-fusen' || deployment.readyState !== 'READY' || !/^dpl_[A-Za-z0-9]+$/.test(deployment.id)
      || !/^[a-f0-9]{40}$/.test(sha)) throw new Error('Vercel配信IDを確認できません');
    return { id: deployment.id, sha };
  };

  const first = await resolveDeployment(production);
  const [versionResponse, sourceResponse] = await Promise.all([
    request('https://' + production + '/api/members/version', { cache: 'no-store' }),
    request('https://raw.githubusercontent.com/ore-no-fusen/ore-no-fusen/' + first.sha + '/lib/pwa-version.mjs'),
    request('https://' + production + '/viewer'),
    request('https://' + production + '/sw.js'),
  ]);
  const { version: apiVersion } = await versionResponse.json();
  const pwaVersion = (await sourceResponse.text()).match(/export const PWA_VERSION = ['"](\d+\.\d+\.\d+-pwa\.\d+)['"]/u)?.[1];
  const last = await resolveDeployment(production);
  if (last.id !== first.id || !/^\d+\.\d+\.\d+$/.test(apiVersion) || !pwaVersion) {
    throw new Error('Vercel本番の配信と版を照合できません');
  }
  const previewDeployment = await resolveDeployment(preview);
  return validatedWeb({ ...first, apiVersion, pwaVersion, previewDeployment, checkedAt: Date.now() });
}

export function updateInventory(inventory, storeVersion, web, date, releaseDecided = false, notes = '') {
  const previous = inventory.snapshots[0];
  const latest = structuredClone(previous);
  const changes = [];
  const find = name => latest.components.find(component => component.name === name);
  const store = find('Windowsアプリ');
  const version = storeVersion?.split('.').slice(0, 3).join('.');
  const currentMsix = store.version.match(/MSIX (\d+\.\d+\.\d+\.\d+)$/)?.[1];
  const versionOrder = storeVersion?.localeCompare(currentMsix ?? '', 'en', { numeric: true });
  if (version && (versionOrder > 0 || (versionOrder === 0 && latest.storeDecision && !releaseDecided))) {
    if (versionOrder > 0) delete latest.windowsNotes;
    latest.storeDecision = releaseDecided;
    latest.windows = version;
    Object.assign(store, { version: version + ' / MSIX ' + storeVersion, revision: versionOrder === 0 ? store.revision : '未確認', notes: date + (releaseDecided ? ' この版の公開を決定。Store公開は未確認。' : ' Microsoft Storeで公開済みx64版を確認。') });
    changes.push({ date, target: 'Windows', record: releaseDecided ? 'Store版 ' + storeVersion + ' の公開を決定。' : 'Store公開版 ' + storeVersion + ' を確認。' });
  }

  if (!releaseDecided && versionOrder >= 0 && typeof notes === 'string' && notes.trim() && latest.windowsNotes !== notes.trim()) {
    latest.windowsNotes = notes.trim();
    changes.push({ date, target: 'Windows', record: '日本語のStore更新情報を記録。' });
  }
  const updateWeb = (name, versionLabel, revision, notes) => {
    const component = find(name);
    Object.assign(component, { version: versionLabel, revision, notes: date + ' ' + notes });
  };
  const revision = web && web.sha.slice(0, 8) + ' / ' + web.id;
  const members = find('Vercel API');
  if (web && (members.revision !== revision || members.version !== '会員API ' + web.apiVersion
      || find('iPhoneビューア・Service Worker').version !== web.pwaVersion)) {
    updateWeb('iPhoneビューア・Service Worker', web.pwaVersion, revision, '本番応答と配信ソースの共有版を照合。');
    updateWeb('公開Web・Web共有', '個別版なし', revision, '本番ドメインの配信IDを確認。');
    updateWeb('Vercel API', '会員API ' + web.apiVersion, revision, '本番の版照会で確認。');
    changes.push({ date, target: 'Vercel 本番', record: '本番配信 ' + web.id + ' を確認。' });
  }
  const confirmedPreview = web?.previewDeployment;
  const previewRevision = confirmedPreview && confirmedPreview.sha.slice(0, 8) + ' / ' + confirmedPreview.id;
  if (previewRevision && find('Vercel検証環境').revision !== previewRevision) {
    updateWeb('Vercel検証環境', 'デプロイIDで管理', previewRevision, '固定Previewの配信IDとREADYを確認。');
    changes.push({ date, target: 'Vercel Preview', record: '固定Preview ' + confirmedPreview.id + ' を確認。' });
  }
  if (!changes.length) return inventory;
  latest.id = [latest.windows, date, inventory.snapshots.length + 1].join('-');
  latest.recordedAt = date;
  latest.changes = changes;
  return { ...inventory, snapshots: [latest, ...inventory.snapshots] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const decided = process.env.DECIDED_STORE_MSIX_VERSION?.trim();
  if (decided && !packageVersion.test(decided)) throw new Error('Store版は 6.4.1.0 のように4つの数値で指定してください');
  const file = process.argv[2] ?? fileURLToPath(new URL('./release-inventory.json', import.meta.url));
  const current = JSON.parse(await readFile(file, 'utf8'));
  const [store, web] = await Promise.allSettled([getStoreVersion(), process.env.VERIFIED_WEB ? Promise.resolve(validatedWeb(JSON.parse(process.env.VERIFIED_WEB))) : getWebDeployment()]);
  for (const [name, result] of [['Store', store], ['Vercel', web]]) {
    console.log(name + (result.status === 'fulfilled' ? (result.value?.releaseDecided ? ' 公開決定を受理' : ' 公開内容を確認') : ' 未確認 ' + result.reason.message));
  }
  if (web.status === 'rejected' || store.status === 'rejected') process.exitCode = 1;
  else {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', dateStyle: 'short' }).format(new Date());
    let next = updateInventory(current, store.value?.version, web.value, date, store.value?.releaseDecided, store.value?.notes);
    if (typeof store.value?.pending === 'boolean' && Boolean(current.storePending) !== store.value.pending) next = { ...next, storePending: store.value.pending };
    if (next !== current) {
      const temp = file + '.' + process.pid + '.tmp';
      await writeFile(temp, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
      await rename(temp, file);
    }
  }
}
