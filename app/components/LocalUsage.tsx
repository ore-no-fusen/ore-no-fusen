'use client';

import React, { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { flushMemberFeatureQueue } from '../utils/memberUsageQueue';

type Counts = Record<string, number>;
type Report = { months: Record<string, Counts>; legacy: Counts };

export default function LocalUsage({ en, registered, features }: {
  en: boolean;
  registered: boolean;
  features: string[][];
}) {
  const [report, setReport] = useState<Report>();
  const [month, setMonth] = useState('');
  const [feature, setFeature] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const locale = en ? 'en' : 'ja';
  const months = Object.keys(report?.months ?? {}).sort();
  const legacy = report?.legacy ?? {};
  const hasLegacy = Object.keys(legacy).length > 0;
  const counts = month === 'legacy' ? legacy : report?.months[month];
  const monthLabel = (key: string) => new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'long', timeZone: 'UTC',
  }).format(new Date(key + '-01T00:00:00Z'));
  const graph = months.slice(-12).map(key => {
    const values = report?.months[key] ?? {};
    return { key, count: feature ? values[feature] ?? 0 : Object.values(values).reduce((sum, count) => sum + count, 0) };
  });
  const max = Math.max(1, ...graph.map(row => row.count));

  async function load() {
    setBusy(true);
    setStatus('');
    try {
      await flushMemberFeatureQueue();
      const next = await invoke<Report>('member_local_usage');
      setReport(next);
      setMonth(previous => {
        if (Object.hasOwn(next.months, previous) || (previous === 'legacy' && Object.keys(next.legacy).length)) return previous;
        return Object.keys(next.months).sort().at(-1) ?? (Object.keys(next.legacy).length ? 'legacy' : '');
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
    <button disabled={busy} onClick={() => void load()} className="mt-3 rounded border px-3 py-2 text-sm">{en ? 'Show current counts' : '現在の回数を表示する'}</button>
    {report && !counts && <p className="mt-3 text-sm">{en ? 'No usage recorded yet.' : '利用回数はまだ記録されていません。'}</p>}
    {graph.length > 0 && <section className="mt-4 rounded-lg border border-slate-200 p-4">
      <h4 className="font-semibold">{en ? 'Monthly trend' : '月ごとの利用推移'}</h4>
      <p className="mt-1 text-xs text-slate-600">{en ? 'Up to 12 recorded months' : '記録のある直近12か月分'}</p>
      <label className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        {en ? 'Feature shown in chart' : 'グラフに表示する機能'}
        <select className="rounded border bg-white p-1" value={feature} onChange={event => setFeature(event.target.value)}>
          <option value="">{en ? 'All features' : '全機能'}</option>
          {features.map(([id, ja, english]) => <option key={id} value={id}>{en ? english : ja}</option>)}
        </select>
      </label>
      <ul className="mt-3 space-y-2">
        {graph.map(({ key, count }) => <li key={key} className="grid grid-cols-[7rem_1fr_auto] items-center gap-2 text-sm">
          <span>{monthLabel(key)}</span>
          <span className="h-2 rounded bg-slate-100" aria-hidden="true"><span className="block h-full rounded bg-sky-600" style={{ width: `${count / max * 100}%` }} /></span>
          <span className="tabular-nums">{count.toLocaleString(locale)}</span>
        </li>)}
      </ul>
    </section>}
    {counts && <div className="mt-4">
      <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
        {en ? 'Period shown in table' : '明細に表示する月'}
        <select disabled={busy} className="rounded border bg-white p-1" value={month} onChange={event => { setMonth(event.target.value); setStatus(''); }}>
          {[...months].reverse().map(key => <option key={key} value={key}>{monthLabel(key)}</option>)}
          {hasLegacy && <option value="legacy">{en ? 'Before monthly tracking' : '月別記録開始前'}</option>}
        </select>
      </label>
      <table className="mt-3 w-full text-sm"><tbody>
        {features.map(([id, ja, english]) => <tr key={id}>
          <th scope="row" className="py-0.5 text-left font-normal">{en ? english : ja}</th>
          <td className="text-right tabular-nums">{(counts[id] ?? 0).toLocaleString(locale)}</td>
        </tr>)}
      </tbody></table>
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
