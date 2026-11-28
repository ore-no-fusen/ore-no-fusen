import React from 'react';
import catalog from './usageFeatureCatalog.json';
import { getUsageAchievement, type FeatureAvailability } from './usageAchievement';
import { usageConcepts } from './usageConcepts';

type Counts = Record<string, number>;
export type ConnectionStates = Partial<Record<'siri' | 'pwa' | 'iphone' | 'web', FeatureAvailability>>;

export default function UsageFeatureProgress({ en, months, legacy, selected, connections = {} }: {
  en: boolean;
  months: Record<string, Counts>;
  legacy: Counts;
  selected?: Counts;
  connections?: ConnectionStates;
}) {
  const records = [...Object.values(months), legacy];
  const availability = new Map<string, FeatureAvailability>(catalog.map(feature => {
    const key = feature.connection as keyof ConnectionStates | null;
    return [feature.number, key ? (connections[key] ?? 'unknown') : 'available'];
  }));
  const used = new Set(catalog.filter(feature =>
    feature.event && records.some(counts => (counts[feature.event!] ?? 0) > 0))
    .map(feature => feature.number));
  const progress = getUsageAchievement(catalog, availability, used);
  const availableLabels = en ? [
    'BASIC · Use one feature', 'STANDARD · 50%', 'EXPERT · 80%', 'Master · 100%',
  ] : [
    'BASIC（初心者）・1機能', 'STANDARD・50%', 'EXPERT・80%', '俺の付箋マスター・100%',
  ];

  return <section className="mt-4 rounded-lg border border-slate-200 p-4">
    <h4 className="font-semibold">{en ? 'Feature guide and achievements' : '機能紹介と使いこなし実績'}</h4>
    <p className="mt-2 text-sm">
      {en ? `Confirmed: ${progress.used} of ${progress.total} available features` : `利用確認済み ${progress.used} / ${progress.total} 機能`}
      {progress.pending > 0 && (en ? ` · ${progress.pending} to check` : `（連携の確認待ち ${progress.pending}件）`)}
    </p>
    <p className="mt-1 text-sm">{progress.title
      ? (en ? progress.title.en : progress.title.ja)
      : (en ? 'Title pending' : '称号は判定待ち')}</p>
    <ul className="mt-2 flex flex-wrap gap-2 text-xs">
      {availableLabels.map(label => <li key={label} className="rounded-full border border-slate-200 px-2 py-1">{label}</li>)}
    </ul>
    <p className="mt-2 text-xs text-slate-600">{en ? 'Your progress is computed on this PC. Sharing and donating are optional.' : '実績はこのPC内で判定します。利用情報の送信や寄付は必要ありません。'}</p>
    {usageConcepts.map((concept, index) => {
      const list = catalog.filter(item => item.concept === index + 1);
      const group = getUsageAchievement(list, availability, used);
      return <details key={concept.ja} className="mt-3 rounded border border-slate-200 p-3">
        <summary className="cursor-pointer text-sm font-semibold">
          {index + 1}　{en ? concept.en : concept.ja}　{group.used} / {group.total}
        </summary>
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {list.map(item => <li key={item.number} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
            <span><span className="mr-2 tabular-nums text-slate-500">{item.number}</span>{item.name}</span>
            <span className="text-xs text-slate-600">
              {item.event ? (
                selected && Object.hasOwn(selected, item.event)
                  ? `${selected[item.event].toLocaleString(en ? 'en' : 'ja')}${en ? ' uses' : '回'}`
                  : (en ? 'No recorded use for this period' : '表示期間の記録なし')
              ) : item.connection ? (
                availability.get(item.number) === 'available'
                  ? (en ? 'Connected (runs on external device)' : '連携済み（外部端末で動作）')
                  : availability.get(item.number) === 'unavailable'
                    ? (en ? 'Not connected yet' : '未連携（設定で有効化）')
                    : (en ? 'Connection check pending' : '連携の確認待ち')
              ) : (en ? 'Tracking not available yet' : '計測準備中')}
            </span>
          </li>)}
        </ul>
      </details>;
    })}
  </section>;
}
