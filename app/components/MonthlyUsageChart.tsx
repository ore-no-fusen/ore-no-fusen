import React, { useState } from 'react';
import { usageConcepts } from './usageConcepts';
import { isLocalOnlyUsageFeature } from '../utils/localUsageFeatures';

const COLORS = [
  '#0369a1', '#b91c1c', '#047857', '#7e22ce', '#b45309',
  '#0f766e', '#be185d', '#4338ca', '#a16207', '#4d7c0f',
  '#9f1239', '#334155', '#6d28d9', '#15803d', '#c2410c',
  '#1d4ed8', '#a21caf', '#9a3412', '#036666',
  '#0e7490', '#a21e4d', '#1f6d25', '#4a3f87', '#9b4a09',
];

function recentMonths(keys: string[]) {
  const sorted = [...keys].sort();
  const latest = new Date(sorted.at(-1) + '-01T00:00:00Z');
  return Array.from({ length: 12 }, (_, index) => {
    const date = new Date(latest);
    date.setUTCMonth(latest.getUTCMonth() - 11 + index);
    return date.toISOString().slice(0, 7);
  }).filter(month => month >= sorted[0]);
}

export default function MonthlyUsageChart({ en, counts }: {
  en: boolean;
  counts: Record<string, Record<string, number>>;
}) {
  const [enabled, setEnabled] = useState<string[]>();
  const locale = en ? 'en' : 'ja';
  const months = recentMonths(Object.keys(counts));
  const numberedFeatures = usageConcepts.flatMap((group, groupIndex) =>
    group.features.map(([number, id, ja, english]) => ({ number, id, ja, english, groupIndex })));
  const series = numberedFeatures.map(({ number, id, ja, english, groupIndex }, index) => {
    const values = months.map(month => counts[month]?.[id] ?? (counts[month] && !isLocalOnlyUsageFeature(id) ? 0 : null));
    return { number, id, groupIndex, label: en ? english : ja, color: COLORS[index], values, total: values.reduce<number>((sum, value) => sum + (value ?? 0), 0) };
  });
  const selected = enabled ?? [...series].filter(item => item.total > 0).sort((a, b) => b.total - a.total).slice(0, 4).map(item => item.id);
  const visible = series.filter(item => selected.includes(item.id));
  const peak = Math.max(1, ...visible.flatMap(item => item.values.map(value => value ?? 0)));
  const magnitude = 10 ** Math.floor(Math.log10(peak / 4));
  const step = Math.max(1, ([1, 2, 5, 10].find(value => value * magnitude >= peak / 4) ?? 10) * magnitude);
  const top = Math.ceil(peak / step) * step;
  const x = (index: number) => 98 + (months.length === 1 ? 196 : index * 392 / (months.length - 1));
  const y = (value: number) => 204 - 172 * value / top;
  const labelPoints = visible.flatMap(item => {
    let lastIndex = -1;
    for (let i = item.values.length - 1; i >= 0; i -= 1) {
      if (item.values[i] !== null) { lastIndex = i; break; }
    }
    if (lastIndex === -1) return [];
    const value = item.values[lastIndex]!;
    const anchorY = y(value);
    return [{ id: item.id, label: item.label, value, color: item.color, anchorX: x(lastIndex), anchorY, labelY: anchorY }];
  }).sort((a, b) => a.anchorY - b.anchorY);
  const minGap = 15;
  for (let i = 1; i < labelPoints.length; i += 1) {
    if (labelPoints[i].labelY < labelPoints[i - 1].labelY + minGap) {
      labelPoints[i].labelY = labelPoints[i - 1].labelY + minGap;
    }
  }
  if (labelPoints.length > 0 && labelPoints[labelPoints.length - 1].labelY > 204) {
    labelPoints[labelPoints.length - 1].labelY = 204;
    for (let i = labelPoints.length - 2; i >= 0; i -= 1) {
      if (labelPoints[i].labelY > labelPoints[i + 1].labelY - minGap) {
        labelPoints[i].labelY = Math.max(32, labelPoints[i + 1].labelY - minGap);
      }
    }
  }
  const labelX = months.length === 1 ? x(0) + 16 : 504;

  return <section className="mt-4 rounded-lg border border-slate-200 p-4">
    <h4 className="font-semibold">{en ? 'Monthly trend' : '月ごとの利用推移'}</h4>
    <p className="mt-1 text-xs text-slate-600">{en ? 'Up to 12 months. A gap means no data was recorded for that month.' : '最長12か月。記録のない月は線が途切れます。'}</p>
    {visible.length > 0 && <ul className="mt-2 flex flex-wrap gap-2 text-xs" aria-label={en ? 'Displayed features' : 'グラフに表示中の項目'}>
      {visible.map(item => <li key={item.id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 font-medium text-slate-700">
        <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
        <span>{item.number} {item.label}</span>
      </li>)}
    </ul>}
    <div className="mt-2 overflow-x-auto">
      <svg role="img" aria-label={en ? 'Monthly uses by feature' : '機能別の月間利用回数'} viewBox="0 0 660 250" className="block w-full min-w-[570px] text-slate-700">
        <text x="10" y="16" fontSize="12" fill="currentColor">{en ? 'Uses' : '利用回数'}</text>
        {Array.from({ length: Math.round(top / step) + 1 }, (_, index) => {
          const count = index * step;
          return <g key={index}>
            <line x1="85" x2="498" y1={y(count)} y2={y(count)} stroke={index ? '#e2e8f0' : '#64748b'} />
            <text x="78" y={y(count) + 4} textAnchor="end" fontSize="11" fill="currentColor">{count.toLocaleString(locale)}</text>
          </g>;
        })}
        <line x1="85" x2="85" y1="32" y2="204" stroke="#64748b" />
        {months.map((month, index) => <text key={month} x={x(index)} y="223" textAnchor="middle" fontSize="11" fill="currentColor">
          {month.replace('-', '/').replace(/^20/, '')}
        </text>)}
        <text x="498" y="245" textAnchor="end" fontSize="12" fill="currentColor">{en ? 'Month' : '月'}</text>
        {visible.map(item => {
          const path = item.values.map((value, index) => value === null ? '' :
            `${index === 0 || item.values[index - 1] === null ? 'M' : 'L'}${x(index)},${y(value)}`).join(' ');
          return <g key={item.id} data-feature={item.id}>
            <path d={path} fill="none" stroke={item.color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            {item.values.map((value, index) => value !== null && <circle key={months[index]} cx={x(index)} cy={y(value)} r="4" fill={item.color} stroke="white" strokeWidth="1">
              <title>{`${months[index]} · ${item.number} ${item.label} · ${value.toLocaleString(locale)}`}</title>
            </circle>)}
          </g>;
        })}
        {labelPoints.map(item => <g key={item.id} data-feature-label={item.id}>
          <line x1={item.anchorX + 5} y1={item.anchorY} x2={labelX - 4} y2={item.labelY} stroke={item.color} strokeOpacity="0.45" strokeWidth="1" strokeDasharray="2 2" />
          <text x={labelX} y={item.labelY + 4} fontSize="11" fontWeight="600" fill={item.color}>
            {`${item.label} (${item.value.toLocaleString(locale)})`}
          </text>
        </g>)}
      </svg>
    </div>
    <fieldset className="mt-2">
      <legend className="text-sm font-medium">{en ? 'Features on the chart' : 'グラフに表示する機能'}</legend>
      <div className="mt-2 grid gap-3 lg:grid-cols-3">
        {usageConcepts.map((group, index) => <fieldset key={group.ja} className="rounded-lg border border-slate-200 p-2.5">
          <legend className="px-1 text-sm font-semibold">{index + 1}　{en ? group.en : group.ja}</legend>
          <div className="flex flex-wrap gap-2">
            {series.filter(item => item.groupIndex === index).map(item => {
              const checked = selected.includes(item.id);
              return <label key={item.id} className={`flex cursor-pointer items-center gap-2 rounded border px-2 py-1 text-xs ${checked ? 'bg-white' : 'bg-slate-50 text-slate-600'}`}>
                <input type="checkbox" checked={checked} onChange={() => setEnabled(checked ? selected.filter(id => id !== item.id) : [...selected, item.id])} />
                <span aria-hidden="true" className="h-1 w-4 rounded" style={{ backgroundColor: item.color }} />
                <span aria-hidden="true" className="tabular-nums text-slate-500">{item.number}</span>
                {item.label}
              </label>;
            })}
          </div>
        </fieldset>)}
      </div>
    </fieldset>
  </section>;
}
