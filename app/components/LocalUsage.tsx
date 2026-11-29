'use client';

import React, { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { flushMemberFeatureQueue } from '../utils/memberUsageQueue';
import MonthlyUsageChart from './MonthlyUsageChart';
import UsageFeatureProgress, { type ConnectionStates } from './UsageFeatureProgress';
import { isLocalOnlyUsageFeature, trackLocalUsageOnce } from '../utils/localUsageFeatures';
import { usageConcepts } from './usageConcepts';

type Counts = Record<string, number>;
type Report = { months: Record<string, Counts>; legacy: Counts };

export default function LocalUsage({ en, registered }: {
  en: boolean;
  registered: boolean;
}) {
  const [report, setReport] = useState<Report>();
  const [expanded, setExpanded] = useState(false);
  const [connections, setConnections] = useState<ConnectionStates>({});
  const [month, setMonth] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const locale = en ? 'en' : 'ja';
  const months = Object.keys(report?.months ?? {}).sort();
  const legacy = report?.legacy ?? {};
  const hasLegacy = Object.keys(legacy).length > 0;
  const counts = month === 'legacy' ? legacy : report?.months?.[month];
  const monthLabel = (key: string) => new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'long', timeZone: 'UTC',
  }).format(new Date(key + '-01T00:00:00Z'));
  async function load() {
    setBusy(true);
    setStatus('');
    try {
      await flushMemberFeatureQueue();
      const [next, accountResult, devicesResult] = await Promise.all([
        invoke<Report>('member_local_usage'),
        invoke<{ emailAddress?: string } | null>('fusen_get_google_account').then(
          value => ({ ok: true as const, connected: Boolean(value?.emailAddress) }),
          () => ({ ok: false as const, connected: false }),
        ),
        invoke<unknown[]>('fusen_list_push_devices').then(
          value => ({ ok: true as const, connected: Array.isArray(value) && value.length > 0 }),
          () => ({ ok: false as const, connected: false }),
        ),
      ]);
      const google = accountResult.ok ? (accountResult.connected ? 'available' : 'unavailable') : 'unknown';
      const iphone = accountResult.ok && devicesResult.ok
        ? (accountResult.connected && devicesResult.connected ? 'available' : 'unavailable')
        : (accountResult.ok && !accountResult.connected ? 'unavailable' : 'unknown');
      setConnections({ web: google, pwa: google, iphone, siri: iphone });
      setReport(next);
      setExpanded(true);
      trackLocalUsageOnce('usage_analytics_view');
      const nextMonths = next?.months ?? {};
      const nextLegacy = next?.legacy ?? {};
      setMonth(previous => {
        if (Object.hasOwn(nextMonths, previous) || (previous === 'legacy' && Object.keys(nextLegacy).length)) return previous;
        return Object.keys(nextMonths).sort().at(-1) ?? (Object.keys(nextLegacy).length ? 'legacy' : '');
      });
    } catch {
      setStatus(en ? 'Could not read the counts.' : '回数を読み込めませんでした。');
    } finally { setBusy(false); }
  }

  async function send(all: boolean) {
    if (!report || !registered || !counts) return;
    setBusy(true);
    setStatus('');
    try {
      await invoke('member_share_local_usage', {
        months: all ? report.months : { [month]: counts },
        legacy: all ? report.legacy : {},
      });
      setStatus(en ? 'Counts sent.' : '利用回数を送信しました。');
    } catch {
      setStatus(en ? 'Could not confirm delivery. You can retry.' : '送信の完了を確認できませんでした。もう一度試せます。');
    } finally { setBusy(false); }
  }

  return <section className="mt-5 border-t border-slate-200 pt-4">
    <h3 className="font-semibold">{en ? 'Usage on this PC' : 'このPCの利用回数'}</h3>
    <p className="mt-2 text-sm">{en
      ? 'This PC records feature counts by calendar month in local time. Sharing is optional.'
      : 'このPCの時刻に合わせて、機能ごとの回数を月別に記録します。開発者への送信は任意です。'}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <button disabled={busy} onClick={() => (expanded ? setExpanded(false) : void load())} className="rounded border px-3 py-2 text-sm">
        {expanded ? (en ? 'Hide current counts' : '現在の回数をたたむ') : (en ? 'Show current counts' : '現在の回数を表示する')}
      </button>
      {expanded && (
        <button disabled={busy} onClick={() => void load()} className="rounded border px-3 py-2 text-sm">
          {en ? 'Refresh' : '最新の回数を再読み込み'}
        </button>
      )}
    </div>
    {expanded && report && !counts && <p className="mt-3 text-sm">{en ? 'No usage recorded yet.' : '利用回数はまだ記録されていません。'}</p>}
    {expanded && report && months.length > 0 && <MonthlyUsageChart en={en} counts={report.months} />}
    {expanded && report && <UsageFeatureProgress en={en} months={report.months} legacy={legacy} selected={counts} connections={connections} />}
    {expanded && counts && <div className="mt-4">
      <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
        {en ? 'Period shown in table' : '明細に表示する月'}
        <select disabled={busy} className="rounded border bg-white p-1" value={month} onChange={event => { setMonth(event.target.value); setStatus(''); }}>
          {[...months].reverse().map(key => <option key={key} value={key}>{monthLabel(key)}</option>)}
          {hasLegacy && <option value="legacy">{en ? 'Before monthly tracking' : '月別記録開始前'}</option>}
        </select>
      </label>
      <table className="mt-3 w-full text-sm">
        {usageConcepts.map((group, index) => <tbody key={group.ja}>
          <tr><th colSpan={2} scope="rowgroup" className="border-b border-slate-200 py-2 text-left">{index + 1}　{en ? group.en : group.ja}</th></tr>
          {group.features.map(([number, id, ja, english]) => <tr key={id}>
            <th scope="row" className="py-0.5 text-left font-normal"><span className="mr-2 tabular-nums text-slate-500">{number}</span>{en ? english : ja}</th>
            <td className="text-right tabular-nums">{isLocalOnlyUsageFeature(id) && counts[id] === undefined
              ? (en ? 'No record' : '記録なし')
              : (counts[id] ?? 0).toLocaleString(locale)}</td>
          </tr>)}
        </tbody>)}
      </table>
      <p className="mt-3 text-sm">{en
        ? 'Sharing sends the month, feature names and counts. This does not change your weekly sharing setting.'
        : '送る内容は月・機能名・回数です。週次報告の設定はそのままです。'}</p>
      <p className="mt-2 text-sm">{en
        ? `All history includes ${months.length} recorded months${hasLegacy ? ' and counts from before monthly tracking' : ''}.`
        : `全期間には、記録済みの${months.length}か月分${hasLegacy ? 'と月別記録開始前の回数' : ''}が含まれます。`}</p>
      {!registered && <p className="mt-2 text-sm">{en ? 'Sending is available after member registration.' : '会員登録が完了すると送信できます。'}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {month !== 'legacy' && <button disabled={busy || !registered} onClick={() => void send(false)} className="rounded border px-3 py-2 text-sm disabled:opacity-50">{en ? 'Send this month only' : 'この月だけ送信する'}</button>}
        <button disabled={busy || !registered} onClick={() => void send(true)} className="rounded border px-3 py-2 text-sm disabled:opacity-50">{en ? 'Send all recorded history' : '記録済みの全期間を送信する'}</button>
      </div>
    </div>}
    {status && <p role="status" className="mt-2 text-sm">{status}</p>}
  </section>;
}
