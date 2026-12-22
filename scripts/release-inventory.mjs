import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function readInstalledStoreVersion() {
  if (process.platform !== 'win32') return null;
  try {
    const { stdout } = await run('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference = 'Stop'; Get-AppxPackage -Name 'ONFStudios.FUSEN' | ForEach-Object { $_.Version.ToString() }",
    ], { timeout: 8000, windowsHide: true });
    const version = stdout.trim();
    return /^\d+\.\d+\.\d+\.\d+$/.test(version) ? version : null;
  } catch {
    return null;
  }
}

const escapeText = value => String(value).replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

const localInventory = () => JSON.parse(fs.readFileSync(new URL('./release-inventory.json', import.meta.url), 'utf8'));

export async function readSharedReleaseInventory() {
  const local = localInventory();
  try {
    const response = await fetch('https://raw.githubusercontent.com/ore-no-fusen/ore-no-fusen/release-inventory/scripts/release-inventory.json', {
      cache: 'no-store', signal: AbortSignal.timeout(3500), redirect: 'error',
    });
    if (!response.ok) return local;
    const shared = await response.json();
    if (!Array.isArray(shared.snapshots) || shared.snapshots.length === 0
      || shared.snapshots[0].recordedAt < local.snapshots[0].recordedAt
      || !shared.snapshots.every(snapshot => /^\d+\.\d+\.\d+$/.test(snapshot.windows)
        && /^\d{4}-\d{2}-\d{2}$/.test(snapshot.recordedAt)
        && Array.isArray(snapshot.components) && Array.isArray(snapshot.changes)
        && Array.isArray(snapshot.apiRoutes) && snapshot.apiRoutes.every(group => Array.isArray(group.paths)))) return local;
    return shared;
  } catch {
    return local;
  }
}

// 過去版は保全済みの日本語Store原稿から要約。
const legacy = {
  '6.4.2': ['保存失敗時の本文コピーと再試行、同期競合時の上書き防止', '検索前・0件・失敗の表示を区別。Enterで次へ、Shift＋Enterで前へ', 'ランチャーに最近使った付箋を最大5件表示。格納一覧の読み込みを再試行', '通知領域から直前の削除を1件取り消し', 'タスクバーの右クリックで版を確認'],
  '6.4.1': ['開発者からのお便りで宛先の除外と複数条件の指定に対応'],
};

export function comparison(snapshots) {
  const versions = [...new Set(snapshots.map(s => s.windows))].slice(0, 2);
  return versions.map((version, index) => {
    const rows = snapshots.filter(s => s.windows === version);
    const first = rows.at(-1);
    const confirmed = rows.findLast(s => s.storeDecision === false);
    const notes = rows.find(s => typeof s.windowsNotes === 'string' && s.windowsNotes.trim())?.windowsNotes;
    const lines = notes ? notes.split(/\r?\n/).filter(line => line.trim()) : legacy[version] ?? ['変更内容は未記録です'];
    const dates = first.storeDecision
      ? '公開決定 ' + first.recordedAt + ' · ' + (confirmed ? 'Store公開確認 ' + confirmed.recordedAt : 'Store公開未確認')
      : (confirmed ? 'Store公開確認 ' : '台帳初回記録 ') + first.recordedAt;
    return `<article class="rounded-xl border border-slate-700 p-4">
      <h3 class="font-bold text-cyan-300">${index ? '前回' : '今回'} · Windows ${escapeText(version)}</h3>
      <p class="my-2 text-sm text-slate-300">${escapeText(dates)}</p>
      <ul class="list-disc pl-5 space-y-1 text-sm">${lines.map(line => '<li>' + escapeText(line.replace(/^・/, '')) + '</li>').join('')}</ul>
    </article>`;
  }).join('');
}

export function renderReleaseInventory(installedStoreVersion = null, { snapshots, storePending } = localInventory()) {
  const windowsVersion = installedStoreVersion?.split('.').slice(0, 3).join('.');
  const installed = windowsVersion
    ? 'Windows ' + escapeText(windowsVersion) + ' / MSIX ' + escapeText(installedStoreVersion)
    : '取得できませんでした';
  const recordedVersion = snapshots[0]?.windows;
  const hasDifferentVersion = windowsVersion && recordedVersion && windowsVersion !== recordedVersion;
  return `<section data-dashboard-group="releases" class="glass p-6 rounded-2xl shadow-xl space-y-5" hidden>
    <h2 class="text-lg font-bold">リリース構成台帳</h2>
    <div class="grid gap-4 md:grid-cols-2" id="windows-comparison">${comparison(snapshots)}</div>
    <p class="text-sm text-slate-300">Windowsの公開決定と、各配信先の確認記録です。Web・PWA・APIは同じVercelデプロイに含まれます。外部APIやWorkerの設定だけを変えた日も記録します。</p>
    <div class="rounded-xl border border-slate-700 p-4 text-sm" id="installed-store-version">
      <strong>このPCのMicrosoft Store版</strong> <span class="ml-2 font-semibold">${installed}</span>
      ${hasDifferentVersion ? '<p class="mt-2 text-amber-300">台帳のWindows確認記録は ' + escapeText(recordedVersion) + ' です。</p>' : ''}
    </div>
    ${storePending ? '<p class="text-sm text-amber-300">Store申請は公開待ちです。Store公開の確認は台帳の公開決定とは別に行います。</p>' : ''}
    ${snapshots.map((snapshot, index) => `<details class="rounded-xl border border-slate-700 p-4" ${index === 0 ? 'open' : ''}>
      <summary class="cursor-pointer font-semibold">${snapshot.storeDecision ? (index === 0 ? '最新の公開決定 · ' : '公開決定 · ') : index === 0 ? '台帳の最新確認記録 · ' : ''}Windows ${escapeText(snapshot.windows)} <span class="ml-2 text-sm text-slate-400">${escapeText(snapshot.recordedAt)} ${snapshot.storeDecision ? '決定・Store公開未確認' : '確認'}</span></summary>
      <div class="overflow-x-auto mt-3">
        <table class="w-full text-left text-sm">
          <caption class="sr-only">確認した配信先と版</caption>
          <thead><tr class="text-slate-400"><th scope="col">構成</th><th scope="col">配信先</th><th scope="col">版</th><th scope="col">コミット・配信ID</th><th scope="col">状態・確認先</th></tr></thead>
          <tbody>${snapshot.components.map(component => `<tr class="border-t border-slate-700">
            <th scope="row" class="py-2 pr-4 whitespace-nowrap">${escapeText(component.name)}</th>
            <td class="py-2 pr-4">${escapeText(component.target)}</td>
            <td class="py-2 pr-4">${escapeText(component.version)}</td>
            <td class="py-2 pr-4 break-all font-mono text-xs">${escapeText(component.revision)}</td>
            <td class="py-2">${escapeText(component.notes)}${component.url?.startsWith('https://') ? ` <a class="text-sky-300 underline whitespace-nowrap" href="${escapeText(component.url)}" target="_blank" rel="noopener noreferrer">確認先</a>` : ''}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>
      <details class="mt-4 rounded border border-slate-700 p-3">
        <summary class="cursor-pointer font-semibold">Vercel APIの内訳（${snapshot.apiRoutes.reduce((count, group) => count + group.paths.length, 0)}ルート）</summary>
        <dl class="space-y-3 mt-3 text-sm">${snapshot.apiRoutes.map(group => `<div>
          <dt class="font-semibold">${escapeText(group.group)}（${group.paths.length}）</dt>
          <dd class="text-slate-300">${escapeText(group.notes)}</dd>
          <dd class="flex flex-wrap gap-x-4 font-mono text-xs text-slate-400">${group.paths.map(route => `<span>${escapeText(route)}</span>`).join('')}</dd>
        </div>`).join('')}</dl>
      </details>
      <h3 class="mt-4 font-semibold">このリリースに関連する変更</h3>
      <ul class="space-y-1 text-sm text-slate-300">${snapshot.changes.map(change => `<li>${escapeText(change.date)}　${escapeText(change.target)}　${escapeText(change.record)}</li>`).join('')}</ul>
    </details>`).join('')}
    <p class="text-xs text-slate-400">Windowsの公開を決めた時点で記録を追加し、各配信先の状態は確認できた内容を表示します。個別の修正は同じリリースの変更履歴に追記します。</p>
  </section>`;
}
