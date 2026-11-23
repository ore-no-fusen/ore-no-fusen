'use client';

import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { flushMemberFeatureQueue } from '../utils/memberUsageQueue';
import { safeUnlisten } from '../utils/safeUnlisten';
import { ANALYTICS_CONSENT_RECONFIRMATION_VERSION } from '../utils/analyticsConsentPrompt';

type MemberView = { generalNumber: number | null; analyticsSubject: string | null; environment: string; partnerStars?: number; consentPromptState?: string };
type UsageSettings = { analytics_consent?: 'granted' | 'denied'; analytics_consent_reconfirmation_version?: number; [key: string]: unknown };
const LOCAL_FEATURES = [
  ['note_created', '付箋の作成', 'Create note'], ['note_edited', '付箋の編集', 'Edit note'],
  ['tag_add', 'タグの追加', 'Add tag'], ['alarm_set', 'アラームの設定', 'Set alarm'],
  ['iphone_send', 'iPhoneへ送信', 'Send to iPhone'], ['iphone_receive', 'iPhoneから受信', 'Receive from iPhone'],
  ['search_open', '検索画面を開く', 'Open search'], ['note_duplicate', '付箋の複製', 'Duplicate note'],
  ['note_archive', 'フォルダーへしまう', 'Move to folder'], ['launcher_store', 'ランチャーへしまう', 'Store in launcher'],
  ['outline_toggle', '付箋の折りたたみ', 'Fold note'], ['image_attach', '画像の添付', 'Attach image'],
  ['web_sync', 'Webと同期', 'Sync with Web'], ['note_read', '付箋の閲覧確認', 'Note viewing'],
  ['web_guide_open', 'Web連携の入口を開く', 'Open Web setup'],
];

type LocalCounts = Record<string, number>;

function LocalUsage({ en, registered }: { en: boolean; registered: boolean }) {
  const [counts, setCounts] = useState<LocalCounts | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'read-error' | 'send-error' | 'sent'>();
  async function load() {
    setBusy(true);
    setStatus(undefined);
    try {
      await flushMemberFeatureQueue();
      setCounts(await invoke<LocalCounts>('member_local_usage'));
    } catch {
      setStatus('read-error');
    } finally { setBusy(false); }
  }
  async function send() {
    if (!counts || !registered) return;
    setBusy(true);
    setStatus(undefined);
    try {
      await invoke('member_share_local_usage', { counts });
      setStatus('sent');
    } catch {
      setStatus('send-error');
    } finally { setBusy(false); }
  }
  return <section className="mt-5 border-t border-slate-200 pt-4">
    <h3 className="font-semibold">{en ? 'Usage on this PC' : 'このPCの利用回数'}</h3>
    <p className="mt-2 text-sm">{en
      ? 'This PC keeps cumulative feature counts from the time this version starts recording. You can send the counts shown below once, regardless of your weekly sharing setting.'
      : 'この機能が記録を始めてからの利用回数を、このPCにためます。週次報告の設定にかかわらず、表示した回数を今回だけ送信できます。'}</p>
    <button disabled={busy} onClick={() => void load()} className="mt-3 rounded border px-3 py-2 text-sm">{en ? 'Show current counts' : '現在の回数を表示する'}</button>
    {counts && <>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        {LOCAL_FEATURES.map(([id, ja, english]) => <React.Fragment key={id}>
          <dt>{en ? english : ja}</dt><dd className="text-right">{(counts[id] ?? 0).toLocaleString(en ? 'en' : 'ja')}</dd>
        </React.Fragment>)}
      </dl>
      <p className="mt-3 text-sm">{en
        ? 'The report contains feature names and counts. Your account authenticates the request, and a PC identifier prevents duplicate totals.'
        : '送る内容は機能名と回数です。会員認証を使い、PCごとの識別子で再送時の二重集計を防ぎます。'}</p>
      {!registered && <p className="mt-2 text-sm">{en ? 'Sending is available after member registration.' : '会員登録が完了すると送信できます。'}</p>}
      <button disabled={busy || !registered || !Object.keys(counts).length} onClick={() => void send()} className="mt-3 rounded border px-3 py-2 text-sm disabled:opacity-50">{en ? 'Send these counts once' : '表示した回数を今回だけ送信する'}</button>
    </>}
    {status && <p role="status" className="mt-2 text-sm">{{
      'read-error': en ? 'Could not read the counts.' : '回数を読み込めませんでした。',
      'send-error': en ? 'Could not confirm delivery. You can retry.' : '送信の完了を確認できませんでした。もう一度試せます。',
      sent: en ? 'Counts sent.' : '利用回数を送信しました。',
    }[status]}</p>}
  </section>;
}

const PARTNER_RANKS = [
  { min: 1, stars: 1, ja: '改善パートナー', en: 'Improvement Partner' },
  { min: 4, stars: 2, ja: '継続パートナー', en: 'Continuing Partner' },
  { min: 12, stars: 3, ja: '改善アンバサダー', en: 'Improvement Ambassador' },
  { min: 26, stars: 4, ja: '特別改善パートナー', en: 'Special Improvement Partner' },
  { min: 52, stars: 5, ja: '永続改善パートナー', en: 'Lifetime Improvement Partner' },
];
export default function MemberSettings({ language }: { language: string }) {
  const en = language === 'en';
  const [view,setView] = useState<MemberView | null>(null);
  const [choice,setChoice] = useState<UsageSettings['analytics_consent']>();
  const [error,setError] = useState(false);
  const [busy,setBusy] = useState(false);
  useEffect(() => {
    let stopped = false; let dispose: (() => void) | undefined; let disposeSettings: (() => void) | undefined;
    void invoke<MemberView>('member_get').then(async v => {
      const settings=await invoke<UsageSettings>('get_settings');
      if (!stopped) { setView(v); setChoice(settings.analytics_consent); }
    }).catch(() => { if (!stopped) setError(true); });
    void listen<MemberView>('member_updated', e => { if (!stopped) setView(e.payload); }).then(fn => { if (stopped) fn(); else dispose=fn; }).catch(() => { if (!stopped) setError(true); });
    void listen<UsageSettings>('settings_updated', event => {
      if (!stopped) setChoice(event.payload.analytics_consent);
    }).then(fn => { if (stopped) fn(); else disposeSettings=fn; }).catch(() => { if (!stopped) setError(true); });
    return () => { stopped=true; safeUnlisten(dispose); safeUnlisten(disposeSettings); };
  },[]);
  async function consent(granted: boolean) {
    setBusy(true); setError(false);
    try {
      const settings=await invoke<UsageSettings>('get_settings');
      const analytics_consent=granted ? 'granted' : 'denied';
      await invoke('save_settings',{settings:{...settings,analytics_consent,analytics_consent_reconfirmation_version:ANALYTICS_CONSENT_RECONFIRMATION_VERSION}});
      setChoice(analytics_consent);
      void invoke('member_sync_usage').catch(()=>undefined);
    } catch { setError(true); } finally { setBusy(false); }
  }
  const partnerStars = Number.isSafeInteger(view?.partnerStars) && (view?.partnerStars ?? -1) >= 0 ? view!.partnerStars! : 0;
  const currentRank = [...PARTNER_RANKS].reverse().find(rank => partnerStars >= rank.min);
  const nextRank = PARTNER_RANKS.find(rank => partnerStars < rank.min);
  return <section className="mb-6 rounded-xl border border-slate-200 p-5">
    <p className="font-semibold">{en ? 'Ore-no-Fusen grows with the people who use it.' : '俺の付箋は、使う人と一緒に育っていきます。'}</p>
    <p className="mt-1 text-sm text-slate-600">{en ? 'Your suggestions and consented usage reports can guide improvements. A more useful app can make everyday life a little easier. Usage sharing is optional.' : '届いた助言や、同意を選んだ方の利用報告を改善に活かします。俺の付箋が使いやすくなれば、あなたの毎日も少しよくなる。利用情報の送信は任意です。'}</p>
    <h3 className="font-semibold">{en ? 'Member number' : '会員番号'}：{view?.generalNumber ?? (en ? 'Registration pending' : '登録待ち')}　<span className="text-amber-700" aria-label={en ? `${partnerStars} stars` : `星ポイント ${partnerStars} 個`}>★ × {partnerStars}</span></h3>
    <p className="mt-1 text-sm font-semibold text-amber-800" aria-label={en ? 'Improvement partner rank' : '改善パートナー称号'}>{en ? 'Rank: ' : '称号：'}{currentRank ? `${en ? currentRank.en : currentRank.ja} ${'★'.repeat(currentRank.stars)}` : (en ? 'Not earned yet' : 'これから獲得')}</p>
    <p className="mt-1 text-sm text-slate-600">{nextRank ? (en ? `${nextRank.min - partnerStars} more weekly report${nextRank.min - partnerStars === 1 ? '' : 's'} to ${nextRank.en}.` : `次の「${nextRank.ja}」まであと${nextRank.min - partnerStars}★です。`) : (en ? 'Highest rank reached.' : '最高ランクです。')}</p>
    <p className="mt-2 text-sm text-slate-600">{en ? 'You earn one star for each week a consented usage report reaches the server, up to one per week. Feature usage counts do not affect your stars. Earned stars remain if you stop sharing.' : '同意した利用報告がサーバーに届いた週に、★を1つ（週1つまで）ためられます。機能を使った回数では増減しません。送信を停止しても、獲得済みの★は残ります。'}</p>
    <p className="mt-1 text-sm text-slate-600">{en ? 'Stars are a small seed of thanks for using Ore-no-Fusen. Your suggestions help us make it better, so it can become an app that brings a little more ease to everyday life. We are grateful to everyone who helps it grow.' : '★は、俺の付箋を使ってくれることへの、小さな「ありがとう」のたねです。いただいた助言を改善に活かし、毎日が少し便利になるアプリに育てていきます。一緒に育ててくれる皆さんに感謝しています。'}</p>
    {view?.generalNumber && <button className="mt-2 text-sm underline" onClick={() => void navigator.clipboard.writeText(String(view.generalNumber)).catch(() => setError(true))}>{en ? 'Copy number' : '番号をコピー'}</button>}
    <h3 className="mt-4 font-semibold">{en ? 'Usage information' : '改善のための利用情報の送信'}</h3>
    <p className="mt-4 text-sm leading-6">{en ? 'We use consented usage information to find what to improve together. Weekly feature and active-day counts go to Google Analytics with a random analysis ID linked to this member number. This week’s feature names and approximate app-open time are stored in Firestore under your member number. Note content, tag names, search terms and images are not sent.' : '同意いただいた利用情報を、使う人と一緒に改善点を見つけるために使います。機能ごとの週間使用回数と使用日数は、この会員番号と対応するランダムな分析IDでGoogle Analyticsへ送ります。今週使った機能名と累計起動時間は会員番号とともにFirestoreへ保存します。付箋本文・タグ名・検索語・画像は送りません。'}</p>
    <p className="mt-2 text-sm">{en ? 'You can choose or change whether to share usage information here. All features remain available if you decline.' : '利用情報を送信するかどうかを、ここで選択・変更できます。送信しなくても全機能を使えます。'}</p>
    <p className="mt-2 text-sm">{en ? 'Current choice: ' : '現在の設定：'}{choice === 'granted' ? (en ? 'Enabled' : '協力する') : choice === 'denied' ? (en ? 'Disabled' : '送信しない') : view?.consentPromptState === 'postponed' ? (en ? 'Decide later' : '保留（今は決めない）') : view?.consentPromptState === 'not_presented' ? (en ? 'Not asked yet' : '協力の案内前') : (en ? 'Not selected' : '未回答')}</p>
    <div className="mt-3 flex gap-4">
      <button disabled={busy || !view} onClick={() => void consent(true)} className="rounded border px-3 py-2">{en ? 'Help improve' : '改善に協力する'}</button>
      <button disabled={busy || !view} onClick={() => void consent(false)} className="rounded border px-3 py-2">{en ? 'Do not send / stop' : '送信しない・停止する'}</button>
    </div>
    <LocalUsage en={en} registered={Boolean(view?.generalNumber)} />
    {error && <p role="status" className="mt-3 text-sm text-amber-800">{en ? 'Member data could not be read or synchronized. Please retry when online.' : '会員情報の読み込み、またはサーバーとの同期ができませんでした。通信可能な状態で再確認してください。'}</p>}
  </section>;
}
