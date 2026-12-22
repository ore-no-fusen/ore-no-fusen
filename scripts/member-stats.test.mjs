import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { readVercelUsage } from './vercel-storage-usage.mjs';
import { comparison } from './release-inventory.mjs';
import { validatedWeb, publicStoreRecord, readPublishedStoreVersion, updateInventory } from './sync-release-inventory.mjs';
import { readCpuScreenTotal, readGraphTransfer } from './vercel-cpu-screen.mjs';
import { estimateAudience, webUsageRows, featureUsageStats, fetchFirestoreAnnouncements, fetchFirestoreMembers, fetchFirestoreUsageHistory, generateHtml, isoWeek, parseOptions, publishAnnouncement, stopAnnouncement, pruneAnnouncementReads, serveDashboard, survivalStats, weeklyGaFeatureRows } from './member-stats.mjs';

test('期限切れ既読だけを更新時刻付きで削除し、期限前と対象外を保護する', async t => {
  const oldId = '803a338d-8714-461f-8237-ed14b7bfe0af';
  const recentId = 'a03a338d-8714-461f-8237-ed14b7bfe0af';
  const now = new Date('2026-12-07T00:00:00Z');
  const expiry = '2026-12-06T00:00:00Z';
  let parent;
  let name;
  const updateTime = '2026-09-07T00:00:00Z';
  let invalidResult = false;
  let commits = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.includes('/announcements?pageSize=')) {
      const root = new URL(url).pathname.slice('/v1/'.length).replace(/\/announcements$/, '');
      assert.match(root, /^projects\/[^/]+\/databases\/\(default\)\/documents\/member_environments\/production$/);
      parent = `${root}/announcements/${oldId}`;
      name = `${parent}/announcement_reads/10000`;
      const letter = (id, createdAt) => ({ name: `${root}/announcements/${id}`, fields: { payload: { stringValue: JSON.stringify({ createdAt }) } } });
      return Response.json({ documents: [letter(oldId, '2026-08-01'), letter(recentId, '2026-11-27')] });
    }
    if (url.endsWith(':runQuery')) {
      assert.ok(url.endsWith(`${parent}:runQuery`));
      const query = JSON.parse(init.body).structuredQuery;
      assert.deepEqual(query.from, [{ collectionId: 'announcement_reads' }]);
      assert.deepEqual(query.where.fieldFilter, { field: { fieldPath: 'expires_at' }, op: 'LESS_THAN_OR_EQUAL', value: { timestampValue: now.toISOString() } });
      assert.equal(query.limit, 500);
      return Response.json([{ document: { name, updateTime, fields: { expires_at: { timestampValue: invalidResult ? '2027-01-01' : expiry } } } }]);
    }
    assert.ok(url.endsWith('/documents:commit'));
    assert.deepEqual(JSON.parse(init.body).writes, [{ delete: name, currentDocument: { updateTime } }]);
    commits++;
    return Response.json({});
  });
  assert.equal(await pruneAnnouncementReads('test', now), 1);
  invalidResult = true;
  await assert.rejects(pruneAnnouncementReads('test', now), /期限、更新時刻/);
  assert.equal(commits, 1);
});

test('Vercel保存容量は同じ集計日のプロジェクトを合算し、最新日の0だけの集計を飛ばす', () => {
  const row = (used, day) => JSON.stringify({
    ServiceName: 'Deployment Storage', ConsumedUnit: 'gigabyte',
    ConsumedQuantity: used, ChargePeriodStart: day,
  });
  const previous = '2026-11-30T08:00:00.000Z';
  const latest = '2026-12-01T08:00:00.000Z';
  const fetchedAt = '2026-12-02T00:00:00.000Z';
  const cpu = day => JSON.stringify({ ServiceName: 'Fluid Active CPU', ConsumedUnit: 'hour', ConsumedQuantity: 0.25, ChargePeriodStart: day });
  const invocations = JSON.stringify({ ServiceName: 'Function Invocations', ConsumedUnit: 'Invocations', ConsumedQuantity: 0, ChargePeriodStart: latest });
  const data = [row(6, previous), row(0, latest), row(0.2, previous), cpu(previous), cpu(latest), cpu('2026-10-01T08:00:00.000Z'), invocations];
  const result = readVercelUsage(data.join('\n'), new Date(fetchedAt));
  assert.deepEqual(result.deploymentStorage, { used: 6.2, recordedAt: previous, fetchedAt, source: 'vercel' });
  assert.equal(result.activeCpu.used, 30);
  assert.equal(result.activeCpu.coverageComplete, false);
  assert.equal(result.activeCpu.dataStart, previous);
  assert.equal(result.activeCpu.periodStart, "2026-11-02T08:00:00.000Z");
  assert.equal(result.activeCpu.periodEnd, "2026-12-02T08:00:00.000Z");
  assert.equal(result.invocations.used, 0);
  assert.equal(result.invocations.dataStart, latest);
  const completedDays = Array.from({ length: 29 }, (_, i) => new Date(Date.parse(result.activeCpu.periodStart) + i * 86400000).toISOString());
  const complete = readVercelUsage(completedDays.map(cpu).join('\n'), new Date(fetchedAt));
  assert.equal(complete.activeCpu.coverageComplete, true);
  assert.equal(complete.activeCpu.used, 435);
  assert.deepEqual(readVercelUsage(row(0, latest), new Date(fetchedAt)), {});
});


test('任意提供の累計は台数と回数を表示し、取得不能と未提供を区別する', () => {
  const html = localReports => generateHtml([], 0, 0, 0, 0, [], [], '', { today: 0, week: 0, unknown: 0 }, false, 'development', { ...featureUsageStats([]), localReports });
  assert.match(html([{ counts: { note_edited: 7 } }, { counts: { note_edited: 3 } }]), /提供元 2 台/);
  assert.match(html([{ counts: { note_edited: 7 } }, { counts: { note_edited: 3 } }]), /付箋の編集<\/td><td class="text-right">2<\/td><td class="text-right">10<\/td>/);
  assert.match(html([{ months: { '2026-11': { note_edited: 3 } } }, { months: { '2026-11': { note_edited: 7 } } }]), /2026-11 ／ 2台 ／ 10回/);
  assert.match(html([]), /提供はまだ届いていません/);
  assert.match(html(null), /取得できませんでした/);
});

test('保留は明示報告だけで判定し、未到着・未案内・未回答・拒否と混同しない',()=>{
  const states=featureUsageStats([
    {generalNumber:1},
    {generalNumber:2,usageConsent:null,usageConsentStatus:'not_presented'},
    {generalNumber:3,usageConsent:null,usageConsentStatus:'unanswered'},
    {generalNumber:4,usageConsent:null,usageConsentStatus:'postponed'},
    {generalNumber:5,usageConsent:false,usageConsentStatus:'postponed'},
    {generalNumber:6,usageConsent:true,usageConsentStatus:'postponed',usageWeek:'2026-W43',usageFeatures:[]},
  ],'2026-W43').memberUsageStates;
  assert.deepEqual(states.map(s=>s.state),['unknown','not_presented','unanswered','postponed','disabled','empty']);
});

test('送信の許可人数と今週届いた人数を区別し、未確認を停止扱いしない', () => {
  const stats = featureUsageStats([
    { usageConsent: true, usageWeek: '2026-W41', usageFeatures: [] },
    { usageConsent: true, usageWeek: '2026-W40', usageFeatures: [] },
    { usageConsent: false }, {}, { usageConsent: null }, { usageConsent: 'false' },
  ], '2026-W41');
  assert.deepEqual(stats.consentCounts, { granted: 2, denied: 1, unknown: 3 });
  assert.equal(stats.reporting, 1);
  assert.deepEqual(featureUsageStats([]).consentCounts, { granted: 0, denied: 0, unknown: 0 });
});

test('本番と検証で送信設定と到着人数を表示し、最新取得後も別々に更新する', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const environment of ['production', 'development']) {
      const page = await browser.newPage();
      const initial = featureUsageStats([{}, {}, {}]);
      const latest = featureUsageStats([
        { generalNumber: 10000, partnerStars: 3, usageConsent: true, usageWeek: initial.week, usageFeatures: [] },
        { usageConsent: true, usageWeek: '2025-W01', usageFeatures: [] },
        { usageConsent: false },
      ]);
      await page.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
      await page.route('https://cdn.jsdelivr.net/**', route => route.fulfill({ body: 'window.Chart = class {}' }));
      await page.route('http://consent.test/**', route => route.request().url().endsWith('/feature-usage')
        ? route.fulfill({ json: { ...latest, totalMembers: 3 } })
        : route.fulfill({ body: generateHtml([], 3, 10002, 0, 0, [], [], '2026/10/08', { today: 0, week: 0, unknown: 3 }, true, environment, initial), contentType: 'text/html' }));
      await page.goto('http://consent.test/');
      await page.getByRole('button', { name: '機能利用', exact: true }).click();
      await page.locator('#consentGranted').filter({ hasText: '2' }).waitFor();
      assert.equal(await page.locator('#consentDenied').innerText(), '1');
      assert.equal(await page.locator('#consentUnknown').innerText(), '0');
      assert.equal(await page.locator('#consentReporting').innerText(), '1');
      assert.match(await page.locator('#usageStatePanel').innerText(), /最後に届いた設定/);
      await page.locator('[data-usage-state="empty"]').click();
      assert.match(await page.locator('#memberRows').innerText(), /#10000　★ × 3/);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('利用情報の五つの状態は重複せず、不明・古い記録を未使用と断定しない', () => {
  const week = '2026-W41';
  const stats = featureUsageStats([
    { generalNumber: 10000, usageConsent: true, usageWeek: week, usageFeatures: ['note_created'] },
    { generalNumber: 10001, usageConsent: true, usageWeek: week, usageFeatures: [] },
    { generalNumber: 10002, usageConsent: true, usageWeek: '2026-W40', usageFeatures: ['note_created'] },
    { generalNumber: 10003, usageConsent: false },
    { generalNumber: 10004 },
    { generalNumber: 10005, usageConsent: true, usageWeek: '2026-W42', usageFeatures: [] },
    { generalNumber: 10006, usageConsent: true, usageWeek: week },
  ], week);
  assert.deepEqual(stats.usageStates.map(s => [s.key, s.count]), [['recorded', 1], ['empty', 1], ['stale', 1], ['disabled', 1], ['postponed', 0], ['not_presented', 0], ['unanswered', 0], ['unknown', 3]]);
  assert.equal(stats.usageStates.reduce((n,s) => n+s.count, 0), 7);
  assert.equal(stats.rows.find(row => row.name === 'note_created').users, 1);
});

test('本番・検証とも状態から会員を確認し、機能記録なしと取得失敗を区別する', async () => {
  const browser = await chromium.launch({ headless: true });
  const week = isoWeek(new Date());
  const stats = featureUsageStats([
    { generalNumber: 10000, appVersion: '5.5.1', usageConsent: true, usageWeek: week, usageFeatures: [] },
    { generalNumber: 10001, appVersion: '5.5.1', usageConsent: false },
    { generalNumber: 10002, appVersion: '5.5.1' },
    { generalNumber: 10003, appVersion: '5.5.1', usageConsent: null, usageConsentStatus: 'not_presented' },
    { generalNumber: 10004, appVersion: '5.5.1', usageConsent: null, usageConsentStatus: 'unanswered' },
    { generalNumber: 10005, appVersion: '5.5.1', usageConsent: null, usageConsentStatus: 'postponed' },
  ], week);
  try {
    for (const environment of ['production', 'development']) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
      await page.route('https://cdn.jsdelivr.net/npm/chart.js', route => route.fulfill({ body: 'window.Chart = class {}' }));
      await page.route('http://dashboard.test/**', route => route.request().url().endsWith('/feature-usage') ? route.fulfill({ status: 503, body: '' }) : route.fulfill({ body: generateHtml([], 6, 10005, 0, 0, [], [], '2026/10/07', { today: 0, week: 0, unknown: 3 }, true, environment, stats), contentType: 'text/html' }));
      await page.goto('http://dashboard.test/');
      await page.getByRole('button', { name: '機能利用', exact: true }).click();
      assert.equal(await page.locator('#usageStateCards button').count(), 8);
      await page.locator('#featureRefreshStatus').filter({ hasText: '取得できませんでした' }).waitFor();
      assert.match(await page.locator('#featureEvidence').innerText(), /未計測は未使用ではありません/);
      assert.match(await page.locator('#featureUsageRows').innerText(), /0人/);
      assert.match(await page.locator('#featureUsageRows').innerText(), /不明/);
      assert.doesNotMatch(await page.locator('#featureUsageRows').innerText(), /0%/);
      await page.locator('[data-usage-state="empty"]').click();
      assert.match(await page.locator('#memberRows').innerText(), /#10000.*機能名の記録なし（実利用は不明）/s);
      assert.doesNotMatch(await page.locator('#memberRows').innerText(), /#10001/);
      for (const [state, number, label] of [['not_presented', 10003, '協力の案内前'], ['unanswered', 10004, '案内済み・未回答'], ['postponed', 10005, '保留（今は決めない）']]) {
        await page.getByRole('button', { name: '機能利用', exact: true }).click();
        await page.locator(`[data-usage-state="${state}"]`).click();
        const text = await page.locator('#memberRows').innerText();
        assert.ok(text.includes('#' + number) && text.includes(label));
        assert.equal(await page.locator('#memberRows tr').count(), 1);
      }
      await page.getByRole('button', { name: '概要', exact: true }).click();
      await page.locator('#versionCards button').filter({ hasText: '5.5.1' }).click();
      assert.match(await page.locator('#memberPageStatus').innerText(), /6人/);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('開発環境を明示したときだけ切り替え、不正な指定は拒否する', () => {
  assert.deepEqual(parseOptions([]), { environment: 'production', open: false });
  assert.deepEqual(parseOptions(['--environment', 'development', '--open']), { environment: 'development', open: true });
  assert.throws(() => parseOptions(['--environment', 'staging']), /環境/);
  assert.throws(() => parseOptions(['--environment']), /オプション/);
  assert.throws(() => parseOptions(['--environment', 'production', '--environment', 'development']), /重複/);
  assert.equal(parseOptions(['--analysis-only']).analysisOnly, true);
});

test('GA4の日別機能実績をISO週ごとに集計し、日別利用者を週人数と誤認しない',()=>{
  const rows=weeklyGaFeatureRows({rows:[
    {dimensionValues:[{value:'20260104'},{value:'note_created'}],metricValues:[{value:'2'},{value:'2'}]},
    {dimensionValues:[{value:'20260104'},{value:'note_created'}],metricValues:[{value:'3'},{value:'2'}]},
    {dimensionValues:[{value:'20260105'},{value:'note_created'}],metricValues:[{value:'7'},{value:'6'}]},
    {dimensionValues:[{value:'20260105'},{value:'(not set)'}],metricValues:[{value:'99'},{value:'99'}]},
  ]});
  assert.deepEqual(rows.map(({week,feature,eventCount,weeklyUniqueUsers})=>({week,feature,eventCount,weeklyUniqueUsers})),[
    {week:'2026-W01',feature:'note_created',eventCount:5,weeklyUniqueUsers:null},
    {week:'2026-W02',feature:'note_created',eventCount:7,weeklyUniqueUsers:null},
  ]);
});

test('開発環境では開発会員だけを読み取る', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl;
  globalThis.fetch = async url => {
    requestedUrl = String(url);
    return { ok: true, json: async () => ({ documents: [{ fields: { payload: { stringValue: JSON.stringify({ generalNumber: 10123 }) } } }] }) };
  };
  try {
    assert.deepEqual(await fetchFirestoreMembers('token', 'development'), [{ generalNumber: 10123 }]);
    assert.match(requestedUrl, /\/member_environments\/development\/members\?/);
    assert.doesNotMatch(requestedUrl, /\/production\//);
  } finally { globalThis.fetch = originalFetch; }
});

test('週別利用履歴は全ページを指定環境からだけ読み取る',async()=>{
  const originalFetch=globalThis.fetch,urls=[];
  globalThis.fetch=async url=>{
    urls.push(String(url));
    if(urls.length===1)return {ok:true,json:async()=>({documents:[{fields:{payload:{stringValue:'{"week":"2026-W41"}'}}}],nextPageToken:'next-page'})};
    return {ok:true,json:async()=>({documents:[{fields:{payload:{stringValue:'{"week":"2026-W42"}'}}}]})};
  };
  try{
    assert.deepEqual(await fetchFirestoreUsageHistory('token','development'),[{week:'2026-W41'},{week:'2026-W42'}]);
    assert.equal(urls.length,2);assert.match(urls[0],/member_environments\/development\/usage_history/);assert.match(urls[1],/pageToken=next-page/);assert.doesNotMatch(urls.join(''),/member_environments\/production/);
  }finally{globalThis.fetch=originalFetch;}
});

test('送信履歴は開発環境の全ページを読み、期限切れも含めて新しい順に返す', async () => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async url => {
    urls.push(String(url));
    return { ok: true, json: async () => urls.length === 1 ? {
      documents: [{ name: 'projects/test/documents/announcements/old', fields: { payload: { stringValue: JSON.stringify({ title: '古いお便り', body: '本文', segment: 'all', createdAt: '2026-08-01T00:00:00Z', expiresAt: '2026-08-31T00:00:00Z' }) } } }],
      nextPageToken: 'next page',
    } : {
      documents: [{ name: 'projects/test/documents/announcements/new', fields: { payload: { stringValue: JSON.stringify({ title: '新しいお便り', body: '本文2', segment: 'member:10001', createdAt: '2026-09-27T00:00:00Z', expiresAt: '2026-10-27T00:00:00Z' }) } } }],
    } };
  };
  try {
    const letters = await fetchFirestoreAnnouncements('token', 'development');
    assert.deepEqual(letters.map(letter => letter.id), ['new', 'old']);
    assert.equal(letters[1].body, '本文');
    assert.match(urls[0], /member_environments\/development\/announcements/);
    assert.match(urls[1], /pageToken=next%20page/);
  } finally { globalThis.fetch = originalFetch; }
});

test('配信停止は対象のお便りだけを更新時刻付きで無効にし、本文と宛先を残す', async () => {
  const originalFetch = globalThis.fetch;
  const id = '11111111-1111-4111-8111-111111111111';
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith(`/announcements/${id}`)) return { ok: true, json: async () => ({
      updateTime: '2026-09-27T00:00:00Z',
      fields: { payload: { stringValue: JSON.stringify({ title: '確認用', body: '本文', segment: 'member:10001', active: true }) } },
    }) };
    return { ok: true };
  };
  try {
    await assert.rejects(stopAnnouncement('token', '../members/10001', 'development'), /IDが不正/);
    assert.equal(calls.length, 0);
    await stopAnnouncement('token', id, 'development');
    assert.match(calls[0].url, /member_environments\/development\/announcements\/11111111/);
    const write = JSON.parse(calls[1].init.body).writes[0];
    assert.equal(write.currentDocument.updateTime, '2026-09-27T00:00:00Z');
    assert.deepEqual(JSON.parse(write.update.fields.payload.stringValue), { title: '確認用', body: '本文', segment: 'member:10001', active: false });
  } finally { globalThis.fetch = originalFetch; }
});

test('投稿後の一覧更新でタイトル・宛先・本文を表示し、HTMLは実行しない', async () => {
  const originalFetch = globalThis.fetch;
  const letters = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('documents:commit')) {
      const write = JSON.parse(init.body).writes[0];
      const value = { id: write.update.name.split('/').at(-1), ...JSON.parse(write.update.fields.payload.stringValue) };
      const existing = letters.findIndex(letter => letter.id === value.id);
      if (existing === -1) letters.push(value); else letters[existing] = value;
      return { ok: true };
    }
    const id = String(url).split('/announcements/')[1];
    if (id && !id.includes('?')) return { ok: true, json: async () => ({ updateTime: '2026-09-27T00:00:00Z', fields: { payload: { stringValue: JSON.stringify(letters.find(letter => letter.id === id)) } } }) };
    return { ok: true, json: async () => ({ documents: letters.map(letter => ({ name: `projects/test/documents/announcements/${letter.id}`, fields: { payload: { stringValue: JSON.stringify(letter) } } })) }) };
  };
  const html = generateHtml([], 1, 10001, 0, 0, [], [], '2026/09/27', { today: 0, week: 0, unknown: 1 }, true, 'development');
  const { server, url } = await serveDashboard(html, 'test-token', false, new Set([10001]), 'development');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
    await page.route('https://cdn.jsdelivr.net/npm/chart.js', route => route.fulfill({ body: 'window.Chart = class { constructor() {} };' }));
    await page.goto(url);
    if (await page.getByRole('button', { name: 'お便り', exact: true }).count()) await page.getByRole('button', { name: 'お便り', exact: true }).click();
    await page.getByRole('heading', { name: '送信したお便り' }).waitFor();
    assert.equal(await page.getByRole('button', { name: '返信を送る' }).count(), 0);
    assert.equal(await page.locator('#conversationReplyForm').count(), 0);
    await page.locator('#audience').selectOption('member');
    await page.locator('#memberNumber').fill('10001');
    await page.getByPlaceholder('タイトル').fill('確認用');
    await page.getByPlaceholder('Markdown本文').fill('<img src=x onerror=alert(1)> 本文');
    await page.getByRole('button', { name: '投稿する' }).click();
    await page.locator('#announcementHistory summary').filter({ hasText: '確認用' }).waitFor();
    await page.locator('#announcementHistory summary').click();
    assert.match(await page.locator('#announcementHistory').innerText(), /会員番号 10001/);
    assert.match(await page.locator('#announcementHistory').innerText(), /<img src=x onerror=alert\(1\)> 本文/);
    assert.equal(await page.locator('#announcementHistory img').count(), 0);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '配信を停止' }).click();
    await page.locator('#announcementHistory').getByText('配信停止中').waitFor({ state: 'attached' });
    assert.equal(letters[0].active, false);
    assert.equal(await page.getByRole('button', { name: '配信を停止' }).count(), 0);
    await page.reload();
    await page.getByRole('button', { name: 'お便り', exact: true }).click();
    await page.locator('#announcementHistory summary').filter({ hasText: '確認用' }).waitFor();
    await page.locator('#announcementHistory').getByText('配信停止中').waitFor({ state: 'attached' });
    await page.getByRole('button', { name: '条件を追加' }).click();
    const second = page.locator('[data-audience-condition]').nth(1);
    await second.getByRole('combobox', { name: '宛先の条件' }).selectOption('feature_active');
    await second.getByRole('combobox', { name: '条件に合う人／それ以外' }).selectOption('exclude');
    await page.getByPlaceholder('タイトル').fill('複数条件のお便り');
    await page.getByPlaceholder('Markdown本文').fill('本文');
    await page.getByRole('button', { name: '投稿する' }).click();
    await page.locator('#announcementHistory summary').filter({ hasText: '複数条件のお便り' }).click();
    assert.equal(letters[1].segment, 'and:v1:+all,-feature_active');
    assert.match(await page.locator('#announcementHistory').innerText(), /全会員 かつ 使った機能が分かる.*を除く/);
    assert.equal(await page.locator('[data-audience-condition]').count(), 1);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    globalThis.fetch = originalFetch;
  }
});

test('生存メーターは日付が不明な会員や未来の日付を活動人数に含めない', () => {
  const members = [
    { lastSeenTimestamp: '2026-09-24T00:00:00Z' },
    { lastSeenTimestamp: '2026-09-18T00:00:00Z' },
    { lastSeenTimestamp: '2026-09-17T00:00:00Z' },
    { lastSeenTimestamp: '2026-09-25T00:00:00Z' },
    {},
  ];
  assert.deepEqual(survivalStats(members, new Date('2026-09-24T12:00:00Z')), { today: 1, week: 2, unknown: 2 });
});

test('お便りはAPIの読み取り形式で新規作成される', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url, init };
    return { ok: true };
  };
  try {
    const id = await publishAnnouncement('test-token', ' お知らせ ', '# 本文', 'veteran');
    const write = JSON.parse(request.init.body).writes[0];
    const value = JSON.parse(write.update.fields.payload.stringValue);
    assert.match(request.url, /\/documents:commit$/);
    assert.match(write.update.name, /\/member_environments\/production\/announcements\//);
    assert.match(write.update.name, new RegExp(`/announcements/${id}$`));
    assert.deepEqual(write.currentDocument, { exists: false });
    assert.equal(value.title, 'お知らせ');
    assert.equal(value.body, '# 本文');
    assert.equal(value.segment, 'veteran');
    assert.equal(value.active, true);
    assert.ok(new Date(value.expiresAt) > new Date(value.createdAt));
  } finally { globalThis.fetch = originalFetch; }
});

test('個別宛ては登録済みの会員番号だけを保存し、不正な宛先は書き込まない', async () => {
  const originalFetch = globalThis.fetch;
  const writes = [];
  globalThis.fetch = async (_url, init) => { writes.push(JSON.parse(init.body)); return { ok: true }; };
  try {
    const members = new Set([10123]);
    await assert.rejects(publishAnnouncement('token', '題', '文', 'member', '10124', members), /登録済み/);
    await assert.rejects(publishAnnouncement('token', '題', '文', 'unknown', null, members), /宛先/);
    assert.equal(writes.length, 0);
    await publishAnnouncement('token', '題', '文', 'member', '10123', members);
    const value = JSON.parse(writes[0].writes[0].update.fields.payload.stringValue);
    assert.equal(value.segment, 'member:10123');
  } finally { globalThis.fetch = originalFetch; }
});

test('指定した機能とiPhone送受信未使用および同意状態を宛先として保存できる', async () => {
  const originalFetch = globalThis.fetch;
  const writes = [];
  globalThis.fetch = async (_url, init) => { writes.push(JSON.parse(init.body)); return { ok: true }; };
  try {
    await publishAnnouncement('token', '題', '本文', 'feature_week_unused', null, new Set(), 'development', 'iphone_send');
    await publishAnnouncement('token', '題', '本文', 'iphone_week_unused', null, new Set(), 'development');
    await publishAnnouncement('token', '題', '本文', 'postponed', null, new Set(), 'development');
    await publishAnnouncement('token', '題', '本文', 'not_presented', null, new Set(), 'development');
    await publishAnnouncement('token', '題', '本文', 'unanswered', null, new Set(), 'development');
    await publishAnnouncement('token', '題', '本文', 'disabled', null, new Set(), 'development');
    assert.equal(JSON.parse(writes[0].writes[0].update.fields.payload.stringValue).segment, 'feature_week_unused:iphone_send');
    assert.equal(JSON.parse(writes[1].writes[0].update.fields.payload.stringValue).segment, 'iphone_week_unused');
    assert.equal(JSON.parse(writes[2].writes[0].update.fields.payload.stringValue).segment, 'postponed');
    assert.equal(JSON.parse(writes[3].writes[0].update.fields.payload.stringValue).segment, 'not_presented');
    assert.equal(JSON.parse(writes[4].writes[0].update.fields.payload.stringValue).segment, 'unanswered');
    assert.equal(JSON.parse(writes[5].writes[0].update.fields.payload.stringValue).segment, 'disabled');
    await assert.rejects(publishAnnouncement('token', '題', '本文', 'feature_week_unused', null, new Set(), 'development', 'unknown'), /対象の機能/);
    assert.equal(writes.length, 6);
  } finally { globalThis.fetch = originalFetch; }
});

test('機能ごとの利用者数は会員単位で数え、全会員比は全会員を分母にする', () => {
  assert.equal(isoWeek(new Date('2027-01-01T00:00:00Z')), '2026-W53');
  const members = [
    { generalNumber: 10001, appVersion: '5.5.1', lastSeenTimestamp: '2026-09-27T00:00:00Z', usageWeek: '2026-W39', usageConsent: true, usageFeatures: ['iphone_send', 'note_edited'], usageOpenMinutes: 495 },
    { usageWeek: '2026-W39', usageConsent: true, usageFeatures: ['iphone_send'] },
    { usageWeek: '2026-W38', usageConsent: true, usageFeatures: ['iphone_send'] },
    { usageWeek: '2026-W39', usageConsent: false, usageFeatures: ['iphone_send'] },
  ];
  const stats = featureUsageStats(members, '2026-W39');
  assert.equal(stats.rows.find(row => row.name === 'iphone_send').users, 2);
  assert.equal(stats.rows.find(row => row.name === 'iphone_send').percent, 50);
  assert.equal(stats.rows.find(row => row.name === 'note_edited').users, 1);
  assert.equal(stats.rows.find(row => row.name === 'note_edited').percent, 25);
  assert.equal(stats.reporting, 2);
  assert.deepEqual(stats.memberOpenTimes, [{ number: 10001, minutes: 495 }]);
  assert.deepEqual(stats.memberVersions, [{ number: 10001, partnerStars: 0, version: '5.5.1', lastSeenAt: '2026-09-27' }]);
  const html = generateHtml([], 4, 10003, 0, 0, [], [], '2026/09/27', { today: 0, week: 0, unknown: 4 }, false, 'development', stats);
  assert.match(html, /今週の機能別利用者/);
  assert.match(html, /今週の報告者内記録率/);
  assert.match(html, /判定できた人数/);
  assert.match(html, /機能名なし・未計測・情報不足は未使用とは扱いません/);
  assert.match(html, /id="featureReporting">2<\/span> \/ <span id="featureCoverageTotal">4<\/span>人/);
  assert.match(html, /アプリ更新状況/);
});

test('旧版や不正な版番号は会員ダッシュボードで未報告とする', () => {
  const stats = featureUsageStats([
    { generalNumber: 10002, lastSeenTimestamp: '2026-09-28T00:00:00Z' },
    { generalNumber: 10001, appVersion: '<script>', lastSeenAt: 'bad' },
  ]);
  assert.deepEqual(stats.memberVersions, [
    { number: 10001, partnerStars: 0, version: null, lastSeenAt: null },
    { number: 10002, partnerStars: 0, version: null, lastSeenAt: '2026-09-28' },
  ]);
  const html = generateHtml([], 2, 10002, 0, 0, [], [], '2026/09/28', { today: 0, week: 0, unknown: 2 }, false, 'development', stats);
  assert.doesNotMatch(html, /<script><\/script>/);
});

test('更新時にFirestoreから機能別の人数を読み直す', async () => {
  const originalFetch = globalThis.fetch;
  const currentWeek = featureUsageStats([]).week;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ documents: [
    { fields: { payload: { stringValue: JSON.stringify({ generalNumber: 10001, appVersion: '5.5.0', lastSeenTimestamp: '2026-09-30T00:00:00Z', usageWeek: currentWeek, usageConsent: true, usageFeatures: ['iphone_send'] }) } } },
  ] }) });
  const { server, url } = await serveDashboard('<input value="__CSRF_TOKEN__">', 'test-token', false, new Set(), 'development');
  try {
    const html = await (await originalFetch(url)).text();
    const token = html.match(/value="([a-f0-9]{64})"/)[1];
    const response = await originalFetch(`${url}feature-usage`, { headers: { 'X-CSRF-Token': token } });
    assert.equal(response.status, 200);
    const stats = await response.json();
    assert.equal(stats.totalMembers, 1);
    assert.equal(stats.reporting, 1);
    assert.equal(stats.rows.find(row => row.name === 'iphone_send').users, 1);
    assert.deepEqual(stats.memberVersions, [{ number: 10001, partnerStars: 0, version: '5.5.0', lastSeenAt: '2026-09-30' }]);
    assert.equal((await originalFetch(`${url}feature-usage`)).status, 403);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise(resolve => server.close(resolve));
  }
});

test('投稿はローカル画面のCSRFトークンを要求する', async () => {
  const originalFetch = globalThis.fetch;
  let writes = 0;
  globalThis.fetch = async () => { writes++; return { ok: true }; };
  const { server, url } = await serveDashboard('<input value="__CSRF_TOKEN__">', 'test-token', false);
  try {
    const html = await (await originalFetch(url)).text();
    const token = html.match(/value="([a-f0-9]{64})"/)[1];
    const body = JSON.stringify({ title: '件名', body: '本文', audience: 'all' });
    const rejected = await originalFetch(`${url}announcements`, { method: 'POST', headers: { Origin: url.slice(0, -1), 'Content-Type': 'application/json' }, body });
    assert.equal(rejected.status, 403);
    assert.equal(writes, 0);
    const accepted = await originalFetch(`${url}announcements`, { method: 'POST', headers: { Origin: url.slice(0, -1), 'Content-Type': 'application/json', 'X-CSRF-Token': token }, body });
    assert.equal(accepted.status, 201);
    assert.equal(writes, 1);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise(resolve => server.close(resolve));
  }
});

test('投稿画面で会員番号を選び、登録済みの1人だけを宛先に保存する', async () => {
  const originalFetch = globalThis.fetch;
  const writes = [];
  globalThis.fetch = async (_url, init) => { writes.push(JSON.parse(init.body)); return { ok: true }; };
  const html = generateHtml([], 1, 10123, 0, 0, [], [], '2026/09/24', { today: 0, week: 0, unknown: 1 }, true, 'development');
  assert.match(html, /対象: 開発環境の会員・お便り/);
  const { server, url } = await serveDashboard(html, 'test-token', false, new Set([10123]), 'development');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
    await page.route('https://cdn.jsdelivr.net/npm/chart.js', route => route.fulfill({ body: 'window.Chart = class { constructor() {} };' }));
    await page.goto(url);
    if (await page.getByRole('button', { name: 'お便り', exact: true }).count()) await page.getByRole('button', { name: 'お便り', exact: true }).click();
    await page.locator('#audience').selectOption('member');
    assert.equal(await page.locator('#memberNumber').isVisible(), true);
    await page.locator('#memberNumber').fill('10124');
    await page.getByPlaceholder('タイトル').fill('個別のお便り');
    await page.getByPlaceholder('Markdown本文').fill('本文');
    await page.getByRole('button', { name: '投稿する' }).click();
    await page.getByRole('status').getByText('登録済みの会員番号を指定してください').waitFor();
    assert.equal(writes.length, 0);
    await page.locator('#memberNumber').fill('10123');
    await page.getByRole('button', { name: '投稿する' }).click();
    await page.getByRole('status').getByText(/投稿しました/).waitFor();
    const value = JSON.parse(writes[0].writes[0].update.fields.payload.stringValue);
    assert.equal(value.segment, 'member:10123');
    assert.match(writes[0].writes[0].update.name, /\/member_environments\/development\/announcements\//);
    await page.locator('#audience').selectOption('veteran');
    assert.equal(await page.locator('#memberNumber').isVisible(), false);
    await page.getByPlaceholder('タイトル').fill('古参向け');
    await page.getByPlaceholder('Markdown本文').fill('本文');
    await page.getByRole('button', { name: '投稿する' }).click();
    await page.getByRole('status').getByText(/投稿しました/).waitFor();
    assert.equal(JSON.parse(writes[1].writes[0].update.fields.payload.stringValue).segment, 'veteran');
    assert.match(writes[1].writes[0].update.name, /\/member_environments\/development\/announcements\//);
    await page.locator('#audience').selectOption('feature_week_unused');
    assert.equal(await page.locator('#featureName').isVisible(), true);
    await page.locator('#featureName').selectOption('iphone_send');
    await page.getByPlaceholder('タイトル').fill('iPhone未使用者へ');
    await page.getByPlaceholder('Markdown本文').fill('本文');
    await page.getByRole('button', { name: '投稿する' }).click();
    await page.getByRole('status').getByText(/投稿しました/).waitFor();
    assert.equal(JSON.parse(writes[2].writes[0].update.fields.payload.stringValue).segment, 'feature_week_unused:iphone_send');
    assert.equal(await page.locator('#featureName').isVisible(), false);
    await page.locator('#audience').selectOption('iphone_week_unused');
    assert.equal(await page.locator('#featureName').isVisible(), false);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    globalThis.fetch = originalFetch;
  }
});

test('公式画面のCPU表示を分に換算する', () => {
  assert.equal(readCpuScreenTotal('5h 15m'), 315);
  assert.equal(readCpuScreenTotal('45s'), 0.75);
  assert.equal(readCpuScreenTotal('0s'), 0);
  assert.throws(() => readCpuScreenTotal('Loading'));
  assert.equal(readGraphTransfer('240.83 MB') + readGraphTransfer('7.12 GB'), 7360830000);
  assert.equal(readGraphTransfer('0 B'), 0);
  assert.throws(() => readGraphTransfer('96.7%'));
});

test('ダッシュボードを開いたときにVercel使用量を自動取得し、タブ切り替えでは再取得しない', async () => {
  let calls = 0;
  const html = generateHtml([], 0, 0, 0, 0, [], [], '', { today: 0, week: 0, unknown: 0 }, false);
  const { server, url } = await serveDashboard(html, 'test-token', false, new Set(), 'production', null, 0, null, undefined, async () => {
    calls++;
    return { deploymentStorage: { used: 6.2, recordedAt: '2026-11-30T08:00:00Z' } };
  });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
    await page.route('https://cdn.jsdelivr.net/npm/chart.js', route => route.fulfill({ body: 'window.Chart = class {};' }));
    const response = page.waitForResponse(result => result.url().endsWith('/refresh-vercel-usage'));
    await page.goto(url);
    assert.equal((await response).status(), 200);
    assert.equal(calls, 1);
    const resources = page.getByRole('button', { name: 'リソース確認', exact: true });
    await resources.click();
    await page.getByRole('row').filter({ hasText: 'Deployment Storage' }).getByText('6.2 GB', { exact: true }).waitFor();
    await page.getByRole('button', { name: '概要', exact: true }).click();
    await resources.click();
    assert.equal(calls, 1);
    assert.match(await page.locator('#vercelUsageFeedback').textContent(), /CPUの公式画面を取得できません/);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('最新状態に更新ボタンを押すとサーバー側で再集計され画面が最新化される', async () => {
  const originalFetch = globalThis.fetch;
  let refreshCount = 0;
  const mockRefresh = async () => {
    refreshCount++;
    return {
      html: generateHtml([], refreshCount, 10000 + refreshCount, 0, 0, [], [], `2026/10/0${refreshCount}`, { today: 0, week: 0, unknown: refreshCount }, true, 'development'),
      nowJst: `2026/10/0${refreshCount}`,
      members: [{ generalNumber: 10000 + refreshCount }],
      dbToken: 'refreshed-token'
    };
  };

  const initialHtml = generateHtml([], 0, 10000, 0, 0, [], [], '2026/10/00', { today: 0, week: 0, unknown: 0 }, true, 'development');
  const { server, url } = await serveDashboard(initialHtml, 'test-token', false, new Set(), 'development', mockRefresh, undefined, null, undefined, async () => {
    if (refreshCount > 1) throw new Error('Vercel unavailable');
    return { deploymentStorage: { used: 6.196886569, recordedAt: '2026-11-30T08:00:00.000Z' },
      invocations: { used: 23000, recordedAt: '2026-12-01T08:00:00.000Z', source: 'vercel', periodStart: '2026-11-02T08:00:00.000Z', coverageComplete: false },
      activeCpu: { used: 49, recordedAt: '2026-12-01T08:00:00.000Z', fetchedAt: '2026-12-02T00:00:00.000Z', periodStart: '2026-11-02T08:00:00.000Z', periodEnd: '2026-12-02T08:00:00.000Z', coverageComplete: false, dataStart: '2026-11-25T08:00:00.000Z', latestBucketEnd: '2026-12-02T08:00:00.000Z' } };
  }, async () => refreshCount === 2 ? { activeCpu: {
    used: 320, source: 'vercel-cpu-live', coverageComplete: true,
    periodStart: '2026-11-02T22:00:00Z', periodEnd: '2026-12-02T22:00:00Z',
    recordedAt: '2026-12-02T22:01:00Z',
  }, invocations: { used: 121755, source: 'vercel-usage-live', coverageComplete: true, displayedPeriod: 'Nov 11 – Dec 11, 2026', recordedAt: '2026-12-02T22:01:00Z' },
    transfer: { used: 7.36083, source: 'vercel-usage-live', coverageComplete: true, displayedPeriod: 'Nov 11 – Dec 11, 2026', recordedAt: '2026-12-02T22:01:00Z', roundedGraphTotal: true },
    cdnRequests: { used: 179744, source: 'vercel-usage-live', coverageComplete: true, displayedPeriod: 'Nov 11 – Dec 11, 2026', recordedAt: '2026-12-02T22:01:00Z' },
  } : null);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
    await page.route('https://cdn.jsdelivr.net/npm/chart.js', route => route.fulfill({ body: 'window.Chart = class { constructor() {} };' }));
    await page.goto(url);
    if (await page.getByRole('button', { name: 'お便り', exact: true }).count()) await page.getByRole('button', { name: 'お便り', exact: true }).click();
    assert.match(await page.locator('body').innerText(), /2026\/10\/00/);

    await Promise.all([
      page.waitForNavigation(),
      page.locator('#refreshDashboardBtn').click()
    ]);
    assert.equal(refreshCount, 1);
    assert.match(await page.locator('body').innerText(), /2026\/10\/01/);
    await page.getByRole('button', { name: 'リソース確認', exact: true }).click();
    const storage = page.getByRole('row').filter({ hasText: 'Deployment Storage' });
    assert.match(await storage.innerText(), /6\.2 GB.*61\.97%/s);
    assert.match(await storage.innerText(), /公式Usage/);
    const cpu = page.getByRole('row').filter({ hasText: 'Fluid Active CPU' });
    assert.match(await cpu.innerText(), /49分.*参考値.*30日分が未確認.*取得.*2026\/12\/02/s);
    assert.doesNotMatch(await cpu.innerText(), /5時間10分|20\.42%|上限超過/);
    const invocations = page.getByRole('row').filter({ hasText: 'Functions 呼び出し' });
    assert.match(await invocations.innerText(), /23,000 回.*30日分が未確認/s);
    assert.doesNotMatch(await invocations.innerText(), /2\.3%/);
    assert.equal(await page.locator('#vercelUsageRows input').count(), 0);
    await Promise.all([page.waitForNavigation(), page.locator('#refreshDashboardBtn').click()]);
    await page.getByRole('button', { name: 'リソース確認', exact: true }).click();
    assert.match(await storage.innerText(), /6\.2 GB（前回値）.*未確認/s);
    assert.match(await cpu.innerText(), /5時間20分.*133\.33% 上限超過.*取得/s);
    assert.match(await invocations.innerText(), /121,755 回.*12\.18%.*公式画面・直近30日/s);
    const transfer = page.getByRole('row').filter({ hasText: 'Fast Data Transfer' });
    const cdnRequests = page.getByRole('row').filter({ hasText: 'CDN Requests' }).first();
    assert.match(await transfer.innerText(), /7\.36 GB.*7\.36%（概算）.*公式画面・直近30日/s);
    assert.match(await cdnRequests.innerText(), /179,744 回.*17\.97%.*公式画面・直近30日/s);
    await Promise.all([page.waitForNavigation(), page.locator('#refreshDashboardBtn').click()]);
    await page.getByRole('button', { name: 'リソース確認', exact: true }).click();
    assert.match(await cpu.innerText(), /5時間20分/);
    assert.match(await page.locator('#vercelUsageFeedback').innerText(), /CPU欄は前回の記録/);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    globalThis.fetch = originalFetch;
  }
});


test('再集計は正しいOriginとCSRFが必要で、失敗時は前の画面を保持する', async () => {
  let calls = 0;
  const { server, url } = await serveDashboard('<input value="__CSRF_TOKEN__">previous-data', 'test-token', false, new Set(), 'development', async () => {
    calls++;
    throw new Error('test refresh failure');
  });
  try {
    const html = await (await fetch(url)).text();
    const token = html.match(/value="([a-f0-9]{64})"/)[1];
    const origin = url.slice(0, -1);
    for (const headers of [{ Origin: origin }, { Origin: 'https://example.invalid', 'X-CSRF-Token': token }]) {
      assert.equal((await fetch(`${url}refresh-data`, { method: 'POST', headers })).status, 403);
    }
    assert.equal(calls, 0);
    const response = await fetch(`${url}refresh-data`, { method: 'POST', headers: { Origin: origin, 'X-CSRF-Token': token } });
    assert.equal(response.status, 500);
    assert.equal(calls, 1);
    assert.equal(await (await fetch(url)).text(), html);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
test('本番・検証とも概要から版別人数を確認し、会員検索・25件分割・未集計を区別する', async () => {
  const browser = await chromium.launch({ headless: true });
  const day = new Date().toISOString().slice(0, 10);
  const members = Array.from({ length: 61 }, (_, index) => ({ generalNumber: 10000 + index, appVersion: index < 30 ? '5.5.1' : index < 60 ? '5.4.0' : null, lastSeenTimestamp: index < 60 ? day + 'T00:00:00Z' : null, usageConsent: index === 0, usageOpenMinutes: 0 }));
  try {
    for (const environment of ['production', 'development']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
      await page.route('https://cdn.jsdelivr.net/npm/chart.js', route => route.fulfill({ body: 'window.Chart = class { constructor() {} };' }));
      await page.setContent(generateHtml([], 61, 10060, 0, 0, [], [], day, { today: 60, week: 60, unknown: 1 }, false, environment, featureUsageStats(members)));
      assert.equal(await page.locator('#membersPanel').isVisible(), false);
      assert.match(await page.locator('#updateRate').innerText(), /30 \/ 61人（49%）.*30 \/ 60人（50%）/);
      await page.getByRole('button', { name: '会員一覧', exact: true }).click();
      assert.equal(await page.locator('#memberRows tr').count(), 25);
      assert.match(await page.locator('#memberRows tr').first().innerText(), /0時間0分/);
      assert.match(await page.locator('#memberRows tr').nth(1).innerText(), /未集計/);
      await page.locator('#memberNext').click();
      assert.match(await page.locator('#memberPageStatus').innerText(), /26〜50件 \/ 61人/);
      await page.locator('#memberSearch').fill('#10060');
      assert.equal(await page.locator('#memberRows tr').count(), 1);
      assert.match(await page.locator('#memberRows').innerText(), /5\.5\.0以前と推定.*日本日付未確認.*未集計/s);
      await page.locator('#memberSearch').fill('99999');
      assert.match(await page.locator('#memberRows').innerText(), /該当する会員はいません/);
      await page.getByRole('button', { name: '概要', exact: true }).click();
      await page.locator('#versionCards button').filter({ hasText: '5.5.1' }).click();
      assert.equal(await page.locator('#versionFilter').inputValue(), '5.5.1');
      assert.match(await page.locator('#memberPageStatus').innerText(), /1〜25件 \/ 30人/);
      await page.locator('#activityFilter').selectOption('older');
      assert.match(await page.locator('#memberRows').innerText(), /該当する会員はいません/);
      await page.locator('#activityFilter').selectOption('all');
      await page.locator('#versionFilter').selectOption('all');
      await page.locator('#memberSort').selectOption('minutes');
      assert.match(await page.locator('#memberRows tr').first().innerText(), /#10000/);
      assert.deepEqual(errors, []);
      await page.close();
    }
    const empty = await browser.newPage();
    await empty.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
    await empty.route('https://cdn.jsdelivr.net/npm/chart.js', route => route.fulfill({ body: 'window.Chart = class { constructor() {} };' }));
    await empty.setContent(generateHtml([], 0, 0, 0, 0, [], [], day, { today: 0, week: 0, unknown: 0 }, false));
    assert.match(await empty.locator('#updateRate').innerText(), /集計対象なし/);
    assert.doesNotMatch(await empty.locator('#updateRate').innerText(), /NaN|Infinity/);
  } finally { await browser.close(); }
});

test('通信日と今日の人数は日本の午前0時で切り替わり、旧記録を推測しない', () => {
  const members = [
    { generalNumber: 10000, lastSeenTimestamp: '2026-10-10T14:59:59.000Z' },
    { generalNumber: 10001, lastSeenTimestamp: '2026-10-10T15:00:00.000Z' },
    { generalNumber: 10002, lastSeenAt: '2026-10-10' },
    { generalNumber: 10003, lastSeenTimestamp: 'invalid' },
  ];
  assert.deepEqual(featureUsageStats(members).memberVersions.map(m => m.lastSeenAt), ['2026-10-10', '2026-10-11', null, null]);
  assert.deepEqual(survivalStats(members, new Date('2026-10-10T22:00:00Z')), { today: 1, week: 2, unknown: 2 });
});

test('ランチャー格納は旧版の未計測を0人とせず、対応版の成功記録だけを集計する', async () => {
  const old = { generalNumber: 10000, usageConsent: true, usageWeek: '2026-W41', usageFeatures: [] };
  const stats = featureUsageStats([
    old,
    { ...old, generalNumber: 10001, usageSchema: 2, usageFeatures: ['launcher_store', 'launcher_store'] },
    { ...old, generalNumber: 10002, usageSchema: 2 },
    { ...old, generalNumber: 10003, usageSchema: 2, usageWeek: '2026-W40', usageFeatures: ['launcher_store'] },
    { ...old, generalNumber: 10004, usageSchema: 2, usageConsent: false },
  ], '2026-W41');
  const row = stats.rows.find(r => r.name === 'launcher_store');
  assert.deepEqual(row, { name: 'launcher_store', label: 'クイックランチャーへしまう', users: 1, reporting: 2, percent: 20 });
  assert.equal(stats.rows.find(r => r.name === 'note_archive').users, 0);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route('https://cdn.tailwindcss.com/**', r => r.fulfill({ body: '' }));
    await page.route('https://cdn.jsdelivr.net/npm/chart.js', r => r.fulfill({ body: 'window.Chart = class {};' }));
    await page.setContent(generateHtml([], 5, 10004, 0, 0, [], [], '2026/10/11', { today: 0, week: 0, unknown: 5 }, false, 'production', stats));
    assert.match(await page.locator('#featureUsageRows tr').filter({ hasText: 'クイックランチャーへしまう' }).innerText(), /1人.*20%.*50%/s);
    const legacy = featureUsageStats([old], '2026-W41');
    await page.setContent(generateHtml([], 1, 10000, 0, 0, [], [], '2026/10/11', { today: 0, week: 0, unknown: 1 }, false, 'production', legacy));
    assert.match(await page.locator('#featureUsageRows tr').filter({ hasText: 'クイックランチャーへしまう' }).innerText(), /不明.*—.*—/s);
  } finally { await browser.close(); }
});

test('機能利用分母は機能別に計測可能と確認できた会員だけにし、空記録・不同意・未到着を未使用扱いしない', () => {
  const members = [
    ...Array.from({ length: 5 }, (_, index) => ({
      generalNumber: 10001 + index, analyticsSubject: `subject-${index + 1}`, usageConsent: true,
      usageWeek: '2026-W41', usageSchema: 3, usageFeatures: index < 3 ? ['note_created'] : ['note_edited'],
    })),
    ...Array.from({ length: 11 }, (_, index) => ({
      generalNumber: 10006 + index, analyticsSubject: `subject-${index + 6}`, usageConsent: true,
      usageWeek: '2026-W41', usageSchema: 3, usageFeatures: [],
    })),
    { generalNumber: 10017, analyticsSubject: 'denied', usageConsent: false, usageWeek: '2026-W41', usageFeatures: ['note_created'] },
    { generalNumber: 10018, analyticsSubject: 'unknown', usageConsent: null, usageWeek: '2026-W41', usageFeatures: ['note_created'] },
    { generalNumber: 10019, analyticsSubject: 'stale', usageConsent: true, usageWeek: '2026-W40', usageFeatures: ['note_created'] },
  ];
  const history = [6, 7].map(index => ({
    analyticsSubject: `subject-${index}`, week: '2026-W41', consent: true,
    reports: { reporter: { week: '2026-W41', schema: 3, supportedFeatures: ['note_created'], days: {} } },
  })).concat([{ analyticsSubject: 'subject-8', week: '2026-W41', consent: true, reports: {
    reporter: { week: '2026-W41', schema: 3, supportedFeatures: ['note_edited'], days: {} },
  } }]);
  const stats = featureUsageStats(members, '2026-W41', history);
  const row = stats.rows.find(item => item.name === 'note_created');
  assert.equal(stats.reporting, 16);
  assert.equal(stats.usageStates.find(state => state.key === 'recorded').count, 5);
  assert.equal(stats.usageStates.find(state => state.key === 'empty').count, 11);
  assert.equal(row.users, 3);
  assert.equal(row.reporting, 5, '今週の利用3人と対応確認済みの報告者2人だけが分母');
  assert.equal(Math.round(row.users / row.reporting * 100), 60);
  assert.equal(stats.rows.find(item => item.name === 'note_edited').reporting, 3);
  const withoutCurrentReport = featureUsageStats([
    ...members,
    { analyticsSubject: 'not-arrived', usageConsent: true, usageWeek: '2026-W40', usageFeatures: [] },
  ], '2026-W41', history).rows.find(item => item.name === 'note_created');
  assert.equal(withoutCurrentReport.reporting, 5, '今週の報告も機能使用履歴もない会員は分母から除外');
});

test('schema3日別の対応機能は分母へ加え、対応を確認できない空記録は除外する', () => {
  const members = [
    { analyticsSubject: 'used', usageConsent: true, usageWeek: '2026-W41', usageFeatures: ['iphone_send'] },
    { analyticsSubject: 'supported', usageConsent: true, usageWeek: '2026-W41', usageFeatures: [] },
    { analyticsSubject: 'unknown', usageConsent: true, usageWeek: '2026-W41', usageFeatures: [] },
  ];
  const history = [{ analyticsSubject: 'supported', week: '2026-W41', consent: true, reports: { r: {
    week: '2026-W41', schema: 3, supportedFeatures: [],
    days: { '2026-10-12': { supportedFeatures: ['iphone_send'], features: {} } },
  } } }];
  const row = featureUsageStats(members, '2026-W41', history).rows.find(item => item.name === 'iphone_send');
  assert.deepEqual({ users: row.users, denominator: row.reporting }, { users: 1, denominator: 2 });
});

test('launcher_storeの分母にはusageSchema 2以上の報告者だけを含める', () => {
  const members = [
    { usageConsent: true, usageWeek: '2026-W41', usageFeatures: [] },
    { usageConsent: true, usageWeek: '2026-W41', usageSchema: 1, usageFeatures: [] },
    { usageConsent: true, usageWeek: '2026-W41', usageSchema: 2, usageFeatures: [] },
  ];
  const row = featureUsageStats(members, '2026-W41').rows.find(item => item.name === 'launcher_store');
  assert.deepEqual({ users: row.users, denominator: row.reporting }, { users: 0, denominator: 1 });
});

test('判定可能人数が0なら機能利用率は不明と表示する', () => {
  const stats = featureUsageStats([{ usageConsent: true, usageWeek: '2026-W41', usageSchema: 1, usageFeatures: [] }], '2026-W41');
  const html = generateHtml([], 1, 10000, 0, 0, [], [], '2026/10/12', { today: 0, week: 0, unknown: 1 }, false, 'development', stats);
  const row = stats.rows.find(item => item.name === 'note_created');
  assert.equal(row.reporting, 0);
  assert.match(html, /付箋の作成<\/td>\s*<td class="py-2 text-right">不明<\/td>\s*<td class="py-2 text-right">—<\/td>\s*<td class="py-2 text-right">—<\/td>\s*<td class="py-2 text-right">0人/);
});

test('同意状況はアプリバージョン別の匿名集計で表示する', () => {
  const stats = featureUsageStats([
    ...Array.from({ length: 6 }, () => ({ appVersion: '5.7.3', usageConsent: true })),
    ...Array.from({ length: 2 }, () => ({ appVersion: '5.7.3', usageConsent: false })),
    ...Array.from({ length: 2 }, () => ({ appVersion: '5.7.3' })),
  ], '2026-W41');
  assert.deepEqual(stats.consentByVersion[0], { version: '5.7.3', members: 10, granted: 6, denied: 2, unknown: 2, cooperationRate: 60 });
  const html = generateHtml([], 10, 10009, 0, 0, [], [], '2026/10/12', { today: 0, week: 0, unknown: 10 }, false, 'development', stats);
  assert.match(html, /consentByVersionRows/);
  assert.match(html, /5\.7\.3/);
  assert.match(html, /60%/);
});


test('Web利用はGA4週別の重複除外人数をそのまま使い、欠測をゼロにしない', () => {
  assert.equal(webUsageRows(null), null);
  assert.deepEqual(webUsageRows({rows:[]}), []);
  const row=(week,feature,count,users)=>({dimensionValues:[{value:week},{value:feature}],metricValues:[{value:String(count)},{value:String(users)}]});
  assert.deepEqual(webUsageRows({rows:[row('202644','web_view',12,3),row('202644','web_edit',4,2),row('202644','unknown',1,1),row('<script>','web_view',1,1)]}), [
    {week:'2026-W44',label:'Webで付箋を閲覧',count:12,users:3},
    {week:'2026-W44',label:'Webで編集・チェックを保存',count:4,users:2},
  ]);
});

test('Web同期の計測非対応会員を未使用に数えない', () => {
  const stats=featureUsageStats([{usageConsent:true,usageWeek:'2026-W44',usageFeatures:['web_sync']},{usageConsent:true,usageWeek:'2026-W44',usageFeatures:[]}],'2026-W44');
  assert.deepEqual(stats.rows.find(row=>row.name==='web_sync'),{name:'web_sync',label:'Webと同期（PC）',users:1,reporting:1,percent:50});
});


test('既存Web画面アクセスと新しい操作記録を別々に表示する', () => {
  const stats=featureUsageStats([]);
  stats.webAccess=webUsageRows({rows:[{dimensionValues:[{value:'202643'},{value:'web_page_open'}],metricValues:[{value:'5'},{value:'2'}]}]});
  stats.webUsage=null;
  const html=generateHtml([],0,10000,0,0,[],[],'2026/10/27',{today:0,week:0,unknown:0},false,'production',stats);
  assert.match(html,/Web画面へアクセス（ログイン前を含む）/);
  assert.match(html,/2026-W43/);
  assert.match(html,/>2人</);
  assert.match(html,/画面アクセス: 取得済み ／ 操作別記録: 取得できませんでした/);
});


test('少数の利用も小数割合で表示し、GA4人数と通信人数を実操作と呼ばない', () => {
  const week = isoWeek();
  const members = Array.from({length:250}, (_,i)=>({generalNumber:10000+i,usageConsent:true,usageWeek:week,usageFeatures:i===0?['note_created']:[]}));
  const stats=featureUsageStats(members,week);
  assert.equal(stats.rows.find(row=>row.name==='note_created').percent,0.4);
  const html=generateHtml([],250,10249,0,0,[],[],'2026/10/28',{today:77,week:145,unknown:0},false,'production',stats);
  assert.match(html,/0\.4%/);
  assert.match(html,/GA4で観測した利用者（最新の記録日）/);
  assert.match(html,/PCの実操作会員数とは異なります/);
  assert.match(html,/最近の通信状況/);
  assert.doesNotMatch(html,/本日アクティブ|実利用者 \(DAU\)|起動\/セッション数/);
});


test('GA4最新記録の日付を明示し、取得できない人数・セッションを0と表示しない',()=>{
  const stats=featureUsageStats([]);
  const rows=[{date:'2026-10-27',dayOfWeek:'火',memberCount:0,memberCumulative:0,activeUsers:null,sessions:null}];
  let html=generateHtml(rows,0,10000,0,0,[],[],'2026/10/28',{today:0,week:0,unknown:0},false,'production',stats);
  assert.match(html,/記録日・人数を確認できません/);
  assert.doesNotMatch(html,/null人|null回/);
  stats.gaObservation={date:'2026-10-26',users:5};
  html=generateHtml(rows,0,10000,0,0,[],[],'2026/10/28',{today:0,week:0,unknown:0},false,'production',stats);
  assert.match(html,/記録日: 2026-10-26/);
  assert.doesNotMatch(html,/本日アクティブ|GA4で観測した利用者（本日）/);
});

test('Vercelリソース確認の無料枠・警告・記録と停止応答を確認する', async () => {
  const originalFetch = globalThis.fetch;
  const publicRequests = [];
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith('https://ore-no-fusen.vercel.app/')) return originalFetch(url, options);
    publicRequests.push(String(url));
    return String(url).endsWith('/viewer')
      ? new Response('', { status: 402, headers: { 'x-vercel-error': 'DEPLOYMENT_DISABLED' } })
      : new Response('', { status: 200 });
  };
  const html = generateHtml([], 0, 0, 0, 0, [], [], '2026/11/26', { today: 0, week: 0, unknown: 0 }, false);
  const { server, url } = await serveDashboard(html, 'test-token', false, new Set(), 'production', null, 0);
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: process.env.MEMBER_DASHBOARD_BROWSER || undefined });
    const page = await browser.newPage({ viewport: { width: 1280, height: 1200 } });
    if (!process.env.MEMBER_DASHBOARD_CAPTURE) {
      await page.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
    }
    await page.route('https://cdn.jsdelivr.net/npm/chart.js', route => route.fulfill({ body: 'window.Chart = class {};' }));
    await page.goto(url);
    const tab = page.getByRole('button', { name: 'リソース確認', exact: true });
    await tab.click();
    const cpu = page.getByRole('row').filter({ hasText: 'Fluid Active CPU' });
    const storage = page.getByRole('row').filter({ hasText: 'Deployment Storage' });
    const build = page.getByRole('row').filter({ hasText: 'Build CPU Minutes' });
    const rate = row => row.getByRole('cell').nth(2);
    const change = row => row.getByRole('cell').nth(3);
    assert.equal(await change(cpu).textContent(), '比較なし');
    assert.equal(await rate(cpu).textContent(), '未確認');
    assert.match(await cpu.innerText(), /未確認/);
    assert.equal(await rate(storage).textContent(), '未確認');
    assert.equal(await rate(build).textContent(), '—');
    assert.equal(publicRequests.length, 0);
    assert.equal((await originalFetch(new URL('/vercel-availability', url))).status, 403);
    assert.equal(await page.getByText('公式Usageから転記').count(), 0);
    await page.getByRole('button', { name: '稼働を確認' }).click();
    await page.getByText(/トップページ.*応答あり.*iPhoneビューア.*Vercelで停止中/).waitFor();
    assert.equal(publicRequests.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('リリース構成タブにWindows・PWA・API・Workerと配信履歴を表示する', async () => {
  const html = generateHtml([], 0, 0, 0, 0, [], [], '2026/11/26', { today: 0, week: 0, unknown: 0 }, false, 'production', undefined, undefined, '6.4.2.0');
  const { server, url } = await serveDashboard(html, 'test-token', false, new Set(), 'production', null, 0);
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: process.env.MEMBER_DASHBOARD_BROWSER || undefined });
    const page = await browser.newPage({ viewport: { width: 1340, height: 1250 } });
    if (!process.env.RELEASE_INVENTORY_CAPTURE) {
      await page.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
    }
    await page.route('https://cdn.jsdelivr.net/npm/chart.js', route => route.fulfill({ body: 'window.Chart = class {};' }));
    await page.goto(url);
    const panel = page.locator('[data-dashboard-group="releases"]');
    assert.equal(await panel.isVisible(), false);
    await page.getByRole('button', { name: 'リリース構成', exact: true }).click();
    await panel.getByRole('heading', { name: 'リリース構成台帳' }).waitFor();
    assert.match(await panel.locator('#installed-store-version').textContent(), /Windows 6\.4\.2 \/ MSIX 6\.4\.2\.0/);
    assert.match(await panel.locator('#installed-store-version').textContent(), /台帳のWindows確認記録は 6\.4\.1/);
    const cards = panel.locator('#windows-comparison article');
    assert.equal(await cards.count(), 2);
    assert.match(await cards.first().textContent(), /今回 · Windows 6\.4\.1[\s\S]*宛先の除外/);
    const contents = await panel.textContent();
    assert.match(contents, /MSIX 6\.3\.0\.0/);
    assert.match(contents, /6\.2\.2-pwa\.3/);
    assert.match(contents, /会員API 1\.0\.0/);
    assert.match(contents, /毎分トリガー停止/);
    assert.match(contents, /全件読みを解消/);
    const latest = panel.locator(':scope > details').first();
    assert.match(await latest.textContent(), /台帳の最新確認記録.*Windows 6\.4\.1/s);
    assert.match(await latest.textContent(), /MSIX 6\.4\.1\.0.*会員API 1\.1\.1.*15分/s);
    await latest.getByText('Vercel APIの内訳（14ルート）', { exact: true }).click();
    await latest.getByText('/api/siri-send', { exact: true }).waitFor();
    if (process.env.RELEASE_INVENTORY_CAPTURE) {
      await page.screenshot({ path: process.env.RELEASE_INVENTORY_CAPTURE, fullPage: true });
    }
    await page.getByRole('button', { name: 'リソース確認', exact: true }).click();
    assert.equal(await panel.isVisible(), false);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('お便りの対象人数は利用報告から数え、受信人数と区別する', () => {
  const createdAt = '2026-11-26T22:34:21.484Z';
  const now = new Date('2026-11-27T07:36:00Z');
  const enrolled = { registeredAt: '2026-11-01T00:00:00Z', usageConsent: true, usageWeek: '2026-W48' };
  const members = [
    { ...enrolled, generalNumber: 10001, usageFeatures: ['note_created'] },
    { ...enrolled, generalNumber: 10002, usageFeatures: [] },
    { ...enrolled, generalNumber: 10003, usageConsent: false, usageFeatures: ['note_created'] },
    { ...enrolled, generalNumber: 10004, usageWeek: '2026-W47', usageFeatures: ['note_created'] },
    { ...enrolled, generalNumber: 10005, registeredAt: '2026-11-27T00:00:00Z', usageFeatures: ['note_created'] },
  ];
  assert.equal(estimateAudience(members, { createdAt, segment: 'feature_active' }, now).count, 1);
  assert.equal(estimateAudience(members, { createdAt, segment: 'all' }, now).count, 4);
  assert.equal(estimateAudience(members, { createdAt, segment: 'member:10002' }, now).count, 1);
  assert.equal(estimateAudience(members, { createdAt, segment: 'feature_inactive' }, now), null);
  assert.equal(estimateAudience(members, { createdAt, segment: 'feature_active' }, new Date('2026-12-01T00:00:00Z')), null);
});

test('お便りの対象人数と会員メモを画面で確認する', async () => {
  const now = new Date();
  const createdAt = now.toISOString();
  const members = [{ generalNumber: 10001, registeredAt: createdAt, usageConsent: true, usageWeek: isoWeek(now), usageFeatures: ['note_created'] }];
  const html = generateHtml([], 1, 10001, 0, 0, [], [], '2026/11/27', { today: 0, week: 0, unknown: 1 }, true, 'development', featureUsageStats(members));
  const notesDir = mkdtempSync(join(tmpdir(), 'member-notes-'));
  const notesFile = join(notesDir, 'notes.json');
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    const address = String(url);
    if (address.endsWith(':runAggregationQuery')) {
      calls.push('count');
      return Response.json([{ result: { aggregateFields: { total: { integerValue: '1' } } } }]);
    }
    if (address.endsWith(':runQuery')) {
      calls.push('detail');
      return Response.json([{ document: { fields: { payload: { stringValue: JSON.stringify({ generalNumber: 10001, displayedAt: createdAt }) } } } }]);
    }
    return address.includes('/announcements?')
    ? Response.json({ documents: [{ name: 'announcements/f0a00000-1111-4222-8333-123456789012', fields: { payload: { stringValue: JSON.stringify({
      title: '今週のお知らせ（確認用）', body: '確認用のお便りです。', segment: 'feature_active', createdAt,
      active: true, expiresAt: new Date(now.getTime() + 86400000).toISOString(),
    }) } } }] })
    : String(url).startsWith('https://firestore.googleapis.com') ? Response.json({ documents: [] }) : originalFetch(url, options);
  };
  const { server, url } = await serveDashboard(html, 'token', false, new Set([10001]), 'development', null, 0, members, notesFile);
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: process.env.MEMBER_DASHBOARD_BROWSER || undefined });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.route('https://cdn.jsdelivr.net/npm/chart.js', route => route.fulfill({ body: 'window.Chart = class {};' }));
    await page.route('**/feature-usage', route => route.fulfill({ status: 503 }));
    if (!process.env.MEMBER_NOTES_CAPTURE) await page.route('https://cdn.tailwindcss.com/**', route => route.fulfill({ body: '' }));
    await page.goto(url);
    await page.getByRole('button', { name: 'お便り', exact: true }).click();
    await page.getByText(/利用報告で該当 1人.*実受信件数は未計測/).waitFor();
    await page.getByText(/既読確認 1人/).waitFor();
    assert.deepEqual(calls, ['count']);
    await page.locator('#announcementHistory summary').click();
    await page.getByRole('button', { name: '既読明細を表示' }).click();
    await page.locator('#announcementHistory li').filter({ hasText: '#10001' }).waitFor();
    assert.deepEqual(calls, ['count', 'detail']);
    if (process.env.MEMBER_NOTES_CAPTURE) await page.locator('#announcementHistory').locator('..').screenshot({ path: join(process.env.MEMBER_NOTES_CAPTURE, 'audience.png') });
    await page.getByRole('button', { name: '会員一覧', exact: true }).click();
    const input = page.getByRole('textbox', { name: '#10001の会員メモ' });
    await input.fill('自分の端末');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.getByText('保存済み', { exact: true }).waitFor();
    await page.reload();
    await page.getByRole('button', { name: '会員一覧', exact: true }).click();
    await input.waitFor();
    assert.equal(await input.inputValue(), '自分の端末');
    if (process.env.MEMBER_NOTES_CAPTURE) await page.screenshot({ path: join(process.env.MEMBER_NOTES_CAPTURE, 'member-note.png') });
    const denied = await page.request.get(new URL('/member-notes', url).href);
    assert.equal(denied.status(), 403);
    await input.fill('');
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.getByText('保存済み', { exact: true }).waitFor();
    assert.deepEqual(JSON.parse(readFileSync(notesFile, 'utf8')), {});
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
    globalThis.fetch = originalFetch;
    rmSync(notesFile, { force: true });
    rmdirSync(notesDir);
  }
});

test('リリース構成台帳は公開済みStore版だけを反映し、同じ版を重複登録しない', () => {
  const submission = { status: 'Published', applicationPackages: [
    { architecture: 'X64', fileStatus: 'Uploaded', targetDeviceFamilies: ['Windows.Desktop min version 10.0.0.0'], version: '6.4.2.0' },
  ] };
  const deployment = { id: 'dpl_ab1', sha: 'a'.repeat(40) };
  const webCheck = { ...deployment, previewDeployment: deployment, apiVersion: '1.2.0', pwaVersion: '6.4.0-pwa.1', checkedAt: 1000 };
  assert.equal(validatedWeb(webCheck, 1000), webCheck);
  assert.throws(() => validatedWeb(webCheck, 902000));
  assert.throws(() => validatedWeb({ ...webCheck, previewDeployment: null }, 1000));
  const ProductId = '9N4MW0V2MVVG';
  const pkg = { PackageFullName: 'ONFStudios.FUSEN_6.4.2.0_x64__bjrn10gahtsj2' };
  const product = { ProductId, DisplaySkuAvailabilities: [{ Sku: { Properties: { Packages: [pkg] } } }] };
  const listing = { ProductId, IsPrivatePreview: false, IsDownloadable: true, Language: 'ja-jp', Notes: ['バージョン 6.4.2\n・変更'] };
  assert.deepEqual(publicStoreRecord(product, listing), { version: '6.4.2.0', notes: listing.Notes[0] });
  assert.throws(() => publicStoreRecord(product, { ...listing, Notes: ['6.4.1\n旧版'] }));
  assert.throws(() => publicStoreRecord(product, { ...listing, IsPrivatePreview: true }));
  assert.equal(readPublishedStoreVersion(submission), '6.4.2.0');
  assert.throws(() => readPublishedStoreVersion({ ...submission, status: 'Certification' }));
  assert.throws(() => readPublishedStoreVersion({ ...submission, packageDeliveryOptions: {
    packageRollout: { isPackageRollout: true, packageRolloutStatus: 'PackageRolloutInProgress' },
  } }));
  const current = { snapshots: [{ windows: '6.4.1', components: [
    { name: 'Windowsアプリ', version: '6.4.1 / MSIX 6.4.1.0' },
  ] }] };
  const updated = updateInventory(current, '6.4.2.0', null, '2026-12-12');
  assert.equal(updated.snapshots[0].windows, '6.4.2');
  assert.equal(updated.snapshots[1].windows, '6.4.1');
  assert.equal(updateInventory(updated, '6.4.2.0', null, '2026-12-12'), updated);
  const decision = updateInventory(current, '6.4.2.0', null, '2026-12-12', true);
  assert.equal(decision.snapshots[0].windows, '6.4.2');
  assert.equal(decision.snapshots[0].storeDecision, true);
  assert.match(decision.snapshots[0].components[0].notes, /Store公開は未確認/);
  assert.equal(updateInventory(decision, '6.4.1.0', null, '2026-12-12'), decision);
  const confirmed = updateInventory(decision, '6.4.2.0', null, '2026-12-12');
  assert.equal(confirmed.snapshots[0].storeDecision, false);
  const published = updateInventory(decision, '6.4.2.0', null, '2026-12-14', false, '<test>');
  assert.equal(updateInventory(published, '6.4.2.0', null, '2026-12-15', false, '<test>'), published);
  const html = comparison([{ ...published.snapshots[0], recordedAt: '2026-12-15' }, ...published.snapshots]);
  assert.match(html, /公開決定 2026-12-12 · Store公開確認 2026-12-14/);
  assert.match(html, /&lt;test&gt;/);
  assert.match(html, /前回 · Windows 6\.4\.1/);
  assert.match(comparison(decision.snapshots), /Store公開未確認[\s\S]*最大5件/);
  const next = updateInventory(published, '6.4.3.0', null, '2026-12-16', true);
  assert.equal(next.snapshots[0].windowsNotes, undefined);
  assert.match(comparison(next.snapshots), /変更内容は未記録/);
});
