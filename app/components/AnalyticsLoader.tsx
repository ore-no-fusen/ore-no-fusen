'use client';

import { useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { safeUnlisten } from '../utils/safeUnlisten';
import { stopSharingMemberFeatures, flushMemberFeatureQueue } from '../utils/memberUsageQueue';
import { flushWebFeatures, isWebUsageExcluded } from '../shared/lib/usage';

const GA_ID = 'G-MGPKF0MQH4';
type AnalyticsWindow = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void; __FUSEN_ANALYTICS_GRANTED__?: boolean; 'ga-disable-G-MGPKF0MQH4'?: boolean };
type MemberView = { analyticsSubject: string | null; };
type WeeklyUsage = { week: string; schema: number; appVersion: string; features: Record<string,{ count: number; activeDays: string[]; lastUsedDay: string }> };

function loadGa4(sendPageView: boolean) {
  const w=window as AnalyticsWindow;
  if(w.gtag)return;
  w.dataLayer=w.dataLayer??[];
  w.gtag=function gtag(..._args:unknown[]){w.dataLayer?.push(arguments);};
  w.gtag('js',new Date()); w.gtag('config',GA_ID,{send_page_view:sendPageView});
  const script=document.createElement('script');script.async=true;script.src=`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;script.dataset.fusenAnalytics='ga4';document.head.appendChild(script);
}

async function checkAnnouncements() {
  // 開発者ホットライン: 新着があれば通知窓を開く。
  try {
    type Announcement = { id: string; title: string; body: string; segment: string; createdAt: string };
    const unread = await invoke<Announcement[]>('member_heartbeat');
    if (unread.length > 0) {
      await emit('fusen:announcements_updated');
      const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      const newest = unread[unread.length - 1];
      const label = `announcement-notice-${newest.id}`;
      const existing = await WebviewWindow.getByLabel(label);
      if (existing) {
        await existing.setFocus();
      } else {
        const params = new URLSearchParams({ title: newest.title, count: String(unread.length) });
        new WebviewWindow(label, {
          url: `/announcement-notice?${params.toString()}`,
          title: '開発者からのお便り',
          width: 400, height: 240,
          resizable: false, decorations: true,
          alwaysOnTop: true,
        });
      }
    }
  } catch { /* heartbeat失敗は無視 */ }
}

async function runDesktopBackground(cancelled:()=>boolean) {
  // Loading the member applies the one-time legacy consent migration first.
  const member=await invoke<MemberView>('member_get');
  const settings=await invoke<{analytics_consent?:string}>('get_settings');
  if(cancelled())return;
  const granted=settings.analytics_consent==='granted';
  const w=window as AnalyticsWindow; w.__FUSEN_ANALYTICS_GRANTED__=granted; w['ga-disable-G-MGPKF0MQH4']=true;
  if(await invoke<boolean>('member_needs_sync')) await invoke('member_sync').catch(()=>undefined);
  if(cancelled())return;
  await flushMemberFeatureQueue();
  const usageHistoryReady=await invoke('member_sync_usage').then(()=>true).catch(()=>false);
  if(granted&&member.analyticsSubject&&usageHistoryReady){
    loadGa4(false); w['ga-disable-G-MGPKF0MQH4']=false;
    w.gtag?.('config',GA_ID,{send_page_view:false,user_id:member.analyticsSubject});
    const summaries=await invoke<WeeklyUsage[]>('member_closed_summaries');
    for(const summary of summaries){
      for(const [featureName,value] of Object.entries(summary.features)){
        w.gtag?.('event','weekly_feature_usage',{event_category:'usage',summary_week:summary.week,feature_name:featureName,usage_count:value.count,active_days:value.activeDays.length,last_used_day:value.lastUsedDay,app_version:summary.appVersion,distribution:'desktop_app'});
      }
      w.gtag?.('event','weekly_usage_complete',{event_category:'usage',summary_week:summary.week,measurement_schema:summary.schema,app_version:summary.appVersion,distribution:'desktop_app'});
      await invoke('member_mark_summary_sent',{week:summary.week}).catch(()=>undefined);
    }
  }
  await checkAnnouncements();
}

export default function AnalyticsLoader({isTauriBuild}:{isTauriBuild:boolean}){
  useEffect(()=>{
    if(!isTauriBuild){if(isWebUsageExcluded()){(window as AnalyticsWindow)['ga-disable-G-MGPKF0MQH4']=true;return;}loadGa4(true);flushWebFeatures();return;}
    let windowLabel: string;
    try {
      windowLabel=getCurrentWindow().label;
    } catch {
      // TAURI_DEV is also used by browser-based E2E. Do not require a Tauri window there.
      return;
    }
    let cancelled=false;
    let backgroundStarted=false;
    let unlisten:(()=>void)|undefined;
    // This local asynchronous read does not delay rendering or note input.
    void invoke<{analytics_consent?:string}>('get_settings').then(settings=>{
      if(!cancelled)(window as AnalyticsWindow).__FUSEN_ANALYTICS_GRANTED__=settings.analytics_consent==='granted';
    }).catch(()=>undefined);
    void listen<{analytics_consent?:string}>('settings_updated',event=>{
      const granted=event.payload.analytics_consent==='granted';
      const w=window as AnalyticsWindow;
      w.__FUSEN_ANALYTICS_GRANTED__=granted;
      if(!granted) { w['ga-disable-G-MGPKF0MQH4']=true; stopSharingMemberFeatures(); }
      if(windowLabel==='main') void invoke('member_sync_usage').catch(()=>undefined);
      if(windowLabel==='main'&&backgroundStarted&&granted) void runDesktopBackground(()=>cancelled).catch(()=>undefined);
    }).then(dispose=>{if(cancelled)dispose();else unlisten=dispose;}).catch(()=>undefined);
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') void flushMemberFeatureQueue();
    };
    document.addEventListener('visibilitychange', flushWhenHidden);
    const dispose = () => {
      cancelled = true;
      safeUnlisten(unlisten);
      document.removeEventListener('visibilitychange', flushWhenHidden);
    };
    if (windowLabel !== 'main') return dispose;
    // Initialize the local member before the first queued feature batch arrives.
    void invoke('member_get').catch(()=>undefined);
    void invoke('member_open_time_tick').catch(()=>undefined);
    const start=window.setTimeout(()=>{backgroundStarted=true;void runDesktopBackground(()=>cancelled).catch(()=>undefined);},60_000);
    const flush=window.setInterval(()=>{
      void invoke('member_open_time_tick')
        .then(async()=>{
          await flushMemberFeatureQueue();
          await invoke('member_flush');
          if(!cancelled) await checkAnnouncements();
        })
        .catch(()=>undefined);
    },300_000);
    const usage=window.setInterval(()=>{
      void flushMemberFeatureQueue()
        .then(()=>invoke('member_flush'))
        .then(()=>{if(!cancelled)return invoke('member_sync_usage');})
        .catch(()=>undefined);
    },3*60*60*1000);
    return()=>{dispose();window.clearTimeout(start);window.clearInterval(flush);window.clearInterval(usage);};
  },[isTauriBuild]);
  return null;
}
