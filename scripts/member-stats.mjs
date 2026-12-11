import { fetchWithDeadline, withNetworkBudget } from '../lib/node-fetch-with-deadline.mjs';
import { audiencePrefix, isIndividualAudience, maxAudienceConditions, parseAudienceConditions, serverAudienceMatch, validAudienceSegment } from '../lib/announcement-audience.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { exec } from 'node:child_process';
import { createServer } from 'node:http';
import { readInstalledStoreVersion, readSharedReleaseInventory, renderReleaseInventory } from './release-inventory.mjs';
import { fetchVercelStorageUsage } from './vercel-storage-usage.mjs';
import { fetchVercelUsageScreens } from './vercel-cpu-screen.mjs';
import { fileURLToPath } from 'node:url';
import { buildUsageComparison, ANALYSIS_FEATURES } from './member-usage-analysis.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const propertyId = '524376317';
const GA_START_DATE = '2026-09-08';
const USAGE_STATES = {
  recorded: { label: '使った機能が分かる', description: '今週使った機能名が届いています。', color: 'text-emerald-300' },
  empty: { label: '機能名の記録なし（実利用は不明）', description: '今週の通信は届きましたが機能名はありません。閲覧のみ・未使用・記録漏れを区別できません。', color: 'text-amber-300' },
  stale: { label: '今週分はまだ届いていない', description: '以前の情報はありますが、今週の使い方はまだ分かりません。', color: 'text-sky-300' },
  disabled: { label: '利用情報の送信がオフ', description: '最後に届いた情報では、利用記録を送らない設定でした。現在の設定は未確認です。', color: 'text-slate-300' },
  postponed: { label: '保留（今は決めない）', description: '「今は決めない」が届いています。週次の機能利用情報は受信しません。', color: 'text-amber-300' },
  not_presented: { label: '協力の案内前', description: '最後に届いた設定では、まだ協力の案内を表示していません。', color: 'text-sky-300' },
  unanswered: { label: '案内済み・未回答', description: '案内したことは確認できましたが、選択は届いていません。閉じた理由や現在の状態は分かりません。', color: 'text-amber-300' },
  unknown: { label: '情報がなく、まだ分からない', description: '分析情報を確認できません。設定・未起動・通信失敗などの理由は不明です。', color: 'text-slate-300' },
};
function memberUsageState(member, week) {
  if (member.usageConsent === false) return 'disabled';
  if (member.usageConsent === null && ['postponed', 'not_presented', 'unanswered'].includes(member.usageConsentStatus)) return member.usageConsentStatus;
  if (member.usageConsent !== true || typeof member.usageWeek !== 'string' || !/^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(member.usageWeek) || !Array.isArray(member.usageFeatures)) return 'unknown';
  if (member.usageWeek < week) return 'stale';
  if (member.usageWeek !== week || member.usageFeatures.some(name => !Object.hasOwn(FEATURE_LABELS, name))) return 'unknown';
  return member.usageFeatures.length ? 'recorded' : 'empty';
}
const FEATURE_LABELS = {
  note_created: '付箋の作成', note_edited: '付箋の編集', tag_add: 'タグの追加',
  alarm_set: 'アラームの設定', iphone_send: 'iPhoneへ送信', iphone_receive: 'iPhoneから受信',
  search_open: '検索画面を開く', note_duplicate: '付箋の複製', note_archive: 'フォルダーへしまう', launcher_store: 'クイックランチャーへしまう',
  outline_toggle: '付箋の折りたたみ', image_attach: '画像の添付', web_sync: 'Webと同期（PC）', note_read: '付箋の閲覧確認（操作後5秒表示）', web_guide_open: 'Webを開く・QRを表示（PC）',
};

const LOCAL_FEATURE_LABELS = {
  ...FEATURE_LABELS,
  note_pin: '最前面に固定（ピン留め）',
  window_fold: '付箋全体の折りたたみ',
  notes_import: 'インポート',
  manual_backup: '手動バックアップ',
  note_opacity: '透明度を変更',
  markdown_save: 'Markdownファイル保存',
  filename_follow: 'ファイル名の本文連動',
  monthly_backup: '月次安全バックアップ',
  settings_open: '設定画面を開く',
};

function isoWeek(date = new Date()) {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
  return `${day.getUTCFullYear()}-W${String(Math.ceil(((day - yearStart) / 86400000 + 1) / 7)).padStart(2, '0')}`;
}

function japanDay(date = new Date()) {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
function communicationDay(member) {
  const timestamp = member.lastSeenTimestamp;
  if (typeof timestamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(timestamp)) return null;
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? japanDay(date) : null;
}
function featureUsageStats(members, week = isoWeek(), historyRows = []) {
  const reporting = members.filter(member => ['recorded', 'empty'].includes(memberUsageState(member, week)));
  const supportedBySubject = new Map();
  const recordedBySubject = new Map();
  for (const row of historyRows) {
    if (row?.consent !== true || typeof row.analyticsSubject !== 'string' || row.week !== week) continue;
    const supported = supportedBySubject.get(row.analyticsSubject) ?? new Set();
    const recorded = recordedBySubject.get(row.analyticsSubject) ?? new Set();
    const reports = row.reports && typeof row.reports === 'object' ? Object.values(row.reports) : [];
    for (const report of reports) {
      if (report?.schema !== 3 || report.week !== week) continue;
      for (const name of Array.isArray(report.supportedFeatures) ? report.supportedFeatures : []) supported.add(name);
      for (const name of Object.keys(report.features ?? {})) recorded.add(name);
      for (const day of Object.values(report.days ?? {})) {
        for (const name of Array.isArray(day?.supportedFeatures) ? day.supportedFeatures : []) supported.add(name);
        for (const name of Object.keys(day?.features ?? {})) recorded.add(name);
      }
    }
    supportedBySubject.set(row.analyticsSubject, supported);
    recordedBySubject.set(row.analyticsSubject, recorded);
  }
  const consentVersions = new Map();
  for (const member of members) {
    const version = typeof member.appVersion === 'string' && /^\d+\.\d+\.\d+$/.test(member.appVersion) ? member.appVersion : '不明';
    const item = consentVersions.get(version) ?? { version, members: 0, granted: 0, denied: 0, unknown: 0 };
    item.members++;
    if (member.usageConsent === true) item.granted++;
    else if (member.usageConsent === false) item.denied++;
    else item.unknown++;
    consentVersions.set(version, item);
  }
  const consentByVersion = [...consentVersions.values()]
    .map(item => ({ ...item, cooperationRate: item.members ? Math.round(item.granted / item.members * 1000) / 10 : null }))
    .sort((a, b) => {
      if (a.version === b.version) return 0;
      if (a.version === '不明') return 1;
      if (b.version === '不明') return -1;
      const left = a.version.split('.').map(Number), right = b.version.split('.').map(Number);
      return right[0] - left[0] || right[1] - left[1] || right[2] - left[2];
    });
  const statuses = members.map(member => ({ number: member.generalNumber, state: memberUsageState(member, week) }));
  return {
    week, reporting: reporting.length,
    consentCounts: {
      granted: members.filter(member => member.usageConsent === true).length,
      denied: members.filter(member => member.usageConsent === false).length,
      unknown: members.filter(member => typeof member.usageConsent !== 'boolean').length,
    },
    consentByVersion,
    usageStates: Object.entries(USAGE_STATES).map(([key, state]) => ({ key, ...state, count: statuses.filter(member => member.state === key).length })),
    memberUsageStates: statuses.filter(member => Number.isSafeInteger(member.number)).map(member => ({ ...member, label: USAGE_STATES[member.state].label })),
    memberVersions: members.filter(member => Number.isSafeInteger(member.generalNumber))
      .map(member => ({
        number: member.generalNumber,
        partnerStars: Number.isSafeInteger(member.partnerStars) && member.partnerStars >= 0 && member.partnerStars <= 999999 ? member.partnerStars : 0,
        version: typeof member.appVersion === 'string' && /^\d+\.\d+\.\d+$/.test(member.appVersion) ? member.appVersion : null,
        lastSeenAt: communicationDay(member),
      }))
      .sort((a, b) => a.number - b.number),
    memberOpenTimes: members.filter(member => member.usageConsent === true && Number.isSafeInteger(member.usageOpenMinutes) && member.usageOpenMinutes >= 0)
      .map(member => ({ number: member.generalNumber, minutes: member.usageOpenMinutes }))
      .filter(member => Number.isSafeInteger(member.number))
      .sort((a, b) => a.number - b.number),
    rows: Object.entries(FEATURE_LABELS).map(([name, label]) => {
      const measured = reporting.filter(member => {
        const recorded = Array.isArray(member.usageFeatures) && member.usageFeatures.includes(name);
        const historySupports = supportedBySubject.get(member.analyticsSubject)?.has(name) ?? false;
        const historyRecorded = recordedBySubject.get(member.analyticsSubject)?.has(name) === true;
        const versionSupports = name === 'launcher_store' ? member.usageSchema >= 2 || historySupports : historySupports;
        // A historical/current positive record is evidence of use; proving non-use
        // still requires a current-week report and explicit instrumentation support.
        return recorded || historyRecorded || versionSupports;
      });
      const users = measured.filter(member => Array.isArray(member.usageFeatures) && member.usageFeatures.includes(name)
        || recordedBySubject.get(member.analyticsSubject)?.has(name) === true).length;
      return { name, label, users, reporting: measured.length, percent: members.length ? Math.round(users / members.length * 1000) / 10 : 0 };
    }),
  };
}

function analysisKey() {
  const directory=path.resolve(rootDir,'my'); fs.mkdirSync(directory,{recursive:true});
  const keyPath=path.join(directory,'member-analysis-hmac.key');
  try { const key=fs.readFileSync(keyPath); if(key.length!==32)throw new Error('分析用仮名鍵の長さが不正です'); return key; }
  catch(error) { if(error.code!=='ENOENT')throw error; const key=crypto.randomBytes(32); fs.writeFileSync(keyPath,key,{flag:'wx'}); return key; }
}

function writeUsageAnalysis(comparison,environment,supplement={}) {
  const outDir=path.resolve(rootDir,'my','analysis-exports'); fs.mkdirSync(outDir,{recursive:true});
  const outputPath=path.join(outDir,`member-usage-analysis-${environment}.json`);
  fs.writeFileSync(outputPath,JSON.stringify({schema:1,environment,scope:'all_members',...supplement,historicalLimitations:[
    '計測スキーマ3の導入前にFirestore/端末へ保存されていない日別履歴は復元できません。',
    '旧会員の初回7日間は、計測開始後に新たな実利用が観測されるまで比較対象になりません。',
    '週次報告は同意済みの会員から受信し、同意撤回時は週次履歴を削除します。',
  ],...comparison},null,2),'utf8');
  return outputPath;
}

function weeklyGaFeatureRows(data) {
  const grouped=new Map();
  for(const row of data?.rows??[]) {
    const rawDate=row.dimensionValues?.[0]?.value,feature=row.dimensionValues?.[1]?.value;
    if(!/^\d{8}$/.test(rawDate??'')||!feature||feature==='(not set)')continue;
    const parsed=new Date(`${rawDate.slice(0,4)}-${rawDate.slice(4,6)}-${rawDate.slice(6,8)}T00:00:00Z`);
    const monday=new Date(Date.UTC(parsed.getUTCFullYear(),parsed.getUTCMonth(),parsed.getUTCDate()));monday.setUTCDate(monday.getUTCDate()-((monday.getUTCDay()+6)%7));
    const thursday=new Date(monday);thursday.setUTCDate(thursday.getUTCDate()+3);const year=thursday.getUTCFullYear();
    const first=new Date(Date.UTC(year,0,4));first.setUTCDate(first.getUTCDate()-((first.getUTCDay()+6)%7));
    const week=`${year}-W${String(1+Math.round((monday-first)/604800000)).padStart(2,'0')}`;
    const key=`${week}\0${feature}`,value=grouped.get(key)??{week,feature,eventCount:0};value.eventCount+=Number(row.metricValues?.[0]?.value??0);grouped.set(key,value);
  }
  return [...grouped.values()].map(row=>({...row,timezone:'GA4 property reporting timezone',weeklyUniqueUsers:null,weeklyUniqueUsersNote:'not available from daily totals without double-counting'})).sort((a,b)=>a.week.localeCompare(b.week)||a.feature.localeCompare(b.feature));
}

function pseudonymizedMemberRecords(members,comparison) {
  return comparison.records.map((record,index)=>{const member=members[index],lastCommunicationAt=member.lastSeenTimestamp??member.lastSeenAt??null,hasConsent=member.usageConsent===true;return {...record,registeredAt:member.registeredAt??null,registrationMissingReason:member.registeredAt?null:'registration date not present in Firestore member record',lastCommunicationAt,communicationMissingReason:lastCommunicationAt?null:'no heartbeat timestamp available (no report or legacy record)',appVersion:member.appVersion??null,latestWeeklySnapshot:{week:hasConsent?member.usageWeek??null:null,schema:hasConsent?member.usageSchema??null:null,features:hasConsent&&Array.isArray(member.usageFeatures)?member.usageFeatures:[],status:member.usageConsent===false?'denied':hasConsent?(member.usageWeek?'reported':'granted_no_weekly_snapshot'):'unknown',missingReason:member.usageConsent===false?'usage sharing declined':hasConsent?(member.usageWeek?null:'no weekly snapshot saved'):'consent status unavailable'}};});
}

async function collectUsageAnalysis(environment='production') {
  firestoreRoot(environment);
  let members=[],history=[],dbStatus={status:'unavailable',reason:'Firestore credentials, permissions, or network unavailable'};
  try {const token=await getAccessToken('https://www.googleapis.com/auth/datastore');[members,history]=await Promise.all([fetchFirestoreMembers(token,environment),fetchFirestoreUsageHistory(token,environment)]);members.sort((a,b)=>(a.generalNumber??0)-(b.generalNumber??0));dbStatus={status:'read',memberCount:members.length,historyReportCount:history.length};}catch{/* Do not serialize credential or API details. */}
  let gaData={weeklyFeatureData:null,weeklyFeatureError:environment==='development'?'GA4 is not queried for the development environment':'GA4 credentials, permissions, or network unavailable'};
  if(environment==='production')try{const token=await getAccessToken('https://www.googleapis.com/auth/analytics.readonly');gaData=await fetchGa4Data(token);}catch{gaData={weeklyFeatureData:null,weeklyFeatureError:'GA4 credentials, permissions, or network unavailable'};}
  const comparison=buildUsageComparison(members,history,new Date(),analysisKey()),exported={...comparison,records:pseudonymizedMemberRecords(members,comparison)};
  return writeUsageAnalysis(exported,environment,{dataSources:{firestore:dbStatus,ga4:{status:gaData.weeklyFeatureData?'read':'unavailable',propertyId,timezone:'GA4 uses its configured property reporting timezone; member event periods use UTC',weeklyFeatureError:gaData.weeklyFeatureError??null,joinToMemberRecords:false}},ga4WeeklyFeatures:weeklyGaFeatureRows(gaData.weeklyFeatureData)});
}

function comparisonMarkup(data) {
  const counts=data.classificationCounts;
  const labels={active:'アクティブ',churn_candidate:'離脱候補',new:'新規・初回7日未満',legacy_unmeasured:'旧版・初回未計測',unmeasured:'未計測',observation_insufficient:'観測不足',consent_denied:'同意拒否',consent_unknown:'同意不明'};
  const chart=data.features.map(f=>`<tr class="border-b border-slate-800"><td class="py-2 pr-3">${f.label}</td><td class="py-2">${f.active.users} / ${f.active.denominator}<small class="ml-1 text-slate-400">${f.active.rate===null?'—':f.active.rate+'%'}</small><div class="h-2 rounded bg-slate-700"><div class="h-2 rounded bg-emerald-400" style="width:${f.active.rate??0}%"></div></div></td><td class="py-2">${f.churn_candidate.users} / ${f.churn_candidate.denominator}<small class="ml-1 text-slate-400">${f.churn_candidate.rate===null?'—':f.churn_candidate.rate+'%'}</small><div class="h-2 rounded bg-slate-700"><div class="h-2 rounded bg-amber-400" style="width:${f.churn_candidate.rate??0}%"></div></div></td><td class="py-2 text-right">${f.differencePp===null?'—':(f.differencePp>0?'+':'')+f.differencePp+' pp'}</td></tr>`).join('');
  const candidates=data.candidates.map((f,i)=>`<li>${i+1}. ${f.label} <strong>+${f.differencePp} pp</strong>（${f.active.users}/${f.active.denominator} 対 ${f.churn_candidate.users}/${f.churn_candidate.denominator}）</li>`).join('')||'<li>比較可能な両群の分母と利用記録が必要です。差を確認できないことは、離脱がない・案内改善が不要という意味ではありません。</li>';
  return `<div class="grid grid-cols-2 md:grid-cols-4 gap-2">${Object.entries(labels).map(([key,label])=>`<div class="rounded bg-slate-900 p-2 text-sm">${label}: <b>${counts[key]??0}</b></div>`).join('')}</div><p class="text-xs text-amber-300">比較対象：初回実利用から7日経過し、その間の日別観測と機能対応がそろった会員。各群20人未満は参考値。最近の通信だけでアクティブとは判定しません。</p><h3 class="font-semibold">案内強化候補（利用率差が大きい順）</h3><ol class="list-none space-y-1">${candidates}</ol><div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr><th class="text-left">機能</th><th class="text-left">アクティブの初回7日</th><th class="text-left">離脱候補の初回7日</th><th class="text-right">差</th></tr></thead><tbody>${chart}</tbody></table></div>`;
}
function firestoreRoot(environment = 'production') {
  if (environment !== 'production' && environment !== 'development') throw new Error('環境は production または development を指定してください');
  return `projects/${serviceAccount.project_id}/databases/(default)/documents/member_environments/${environment}`;
}

function parseOptions(args) {
  let environment = 'production';
  let open = false;
  let analysisOnly = false;
  let environmentSpecified = false;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--open' && !open) open = true;
    else if (args[index] === '--analysis-only' && !analysisOnly) analysisOnly = true;
    else if (args[index] === '--environment' && args[index + 1] && !environmentSpecified) {
      environment = args[++index];
      environmentSpecified = true;
    }
    else throw new Error(`不明または重複したオプション: ${args[index]}`);
  }
  firestoreRoot(environment);
  return analysisOnly ? { environment, open, analysisOnly } : { environment, open };
}

// Load service account
const keyPath = path.resolve(rootDir, 'my', 'serviceAccountKey.json');
const serviceAccount = fs.existsSync(keyPath) ? JSON.parse(fs.readFileSync(keyPath, 'utf8')) : { project_id: 'test-project' };

function base64Url(input) {
  return Buffer.from(input).toString('base64url');
}

function survivalStats(members, today = new Date()) {
  const currentDay = japanDay(today);
  const weekStart = new Date(today);
  weekStart.setUTCDate(weekStart.getUTCDate() - 6);
  const firstDay = japanDay(weekStart);
  const seen = members.map(communicationDay).filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= currentDay);
  return { today: seen.filter(d => d === currentDay).length, week: seen.filter(d => d >= firstDay).length, unknown: members.length - seen.length };
}

function estimateAudience(members, item, now = new Date()) {
  const cutoff = Date.parse(item.createdAt);
  if (!members || !Number.isFinite(cutoff)) return null;
  const segment = item.segment;
  if (segment.startsWith('and:')) {
    const conditions = parseAudienceConditions(segment);
    if (!conditions || conditions.some(({ segment }) => serverAudienceMatch(segment, 10000) === null)) return null;
    return {
      count: members.filter(member => Date.parse(member.registeredAt) <= cutoff
        && conditions.every(({ segment, exclude }) => serverAudienceMatch(segment, member.generalNumber) !== exclude)).length,
      checkedAt: now.toISOString(),
    };
  }
  const feature = segment.startsWith('feature_week_used:') ? segment.split(':')[1] : null;
  const reported = segment === 'feature_active' || Object.hasOwn(FEATURE_LABELS, feature);
  const week = isoWeek(now);
  if (reported && isoWeek(new Date(cutoff)) !== week) return null;
  const rules = {
    all: () => true,
    veteran: m => m.generalNumber >= 10000 && m.generalNumber <= 10049,
    newcomer: m => m.generalNumber >= 10100,
  };
  const matches = reported
    ? m => m.usageConsent === true && m.usageWeek === week && Array.isArray(m.usageFeatures)
      && (feature ? m.usageFeatures.includes(feature) : m.usageFeatures.some(name => Object.hasOwn(FEATURE_LABELS, name)))
    : segment.startsWith('member:') ? m => 'member:' + m.generalNumber === segment
    : Object.hasOwn(rules, segment) ? rules[segment] : null;
  return matches ? { count: members.filter(m => Date.parse(m.registeredAt) <= cutoff && matches(m)).length, reported, checkedAt: now.toISOString() } : null;
}

function loadNotes(file) {
  try {
    const notes = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!notes || Array.isArray(notes) || typeof notes !== 'object') throw new Error();
    return notes;
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Error('会員メモを読み込めませんでした');
  }
}

function audienceSegment(audience, memberNumber, featureName, memberNumbers) {
  if (audience === 'member') {
    const number = Number(memberNumber);
    if (!Number.isSafeInteger(number) || number < 10000 || String(number) !== String(memberNumber) || !memberNumbers.has(number)) {
      throw new Error('登録済みの会員番号を指定してください');
    }
    return `member:${number}`;
  }
  if (audience === 'feature_week_used' || audience === 'feature_week_unused') {
    if (!Object.hasOwn(FEATURE_LABELS, featureName)) throw new Error('対象の機能を選択してください');
    return `${audience}:${featureName}`;
  }
  if (typeof audience !== 'string' || audience.includes(':') || !validAudienceSegment(audience)) throw new Error('宛先を選択してください');
  return audience;
}

async function publishAnnouncement(token, title, body, audience = 'all', memberNumber = null, memberNumbers = new Set(), environment = 'production', featureName = null, members = null, snapshotAt = new Date(), conditions) {
  const root = firestoreRoot(environment);
  if (typeof title !== 'string' || !title.trim() || title.length > 120 || typeof body !== 'string' || !body.trim() || body.length > 10000) {
    throw new Error('タイトル（120文字以内）と本文（10000文字以内）を入力してください');
  }
  let segment;
  if (conditions === undefined) {
    segment = audienceSegment(audience, memberNumber, featureName, memberNumbers);
  } else {
    if (!Array.isArray(conditions) || !conditions.length || conditions.length > maxAudienceConditions) throw new Error('宛先条件を1〜8件指定してください');
    const terms = conditions.map(condition => {
      if (!condition || typeof condition.exclude !== 'boolean') throw new Error('宛先条件の指定が不正です');
      const key = audienceSegment(condition.audience, condition.memberNumber, condition.featureName, memberNumbers);
      return (condition.exclude ? '-' : '+') + key;
    });
    const expression = audiencePrefix + terms.join(',');
    if (!parseAudienceConditions(expression)) throw new Error('宛先条件の指定が不正です');
    segment = terms.length === 1 && terms[0].startsWith('+') ? terms[0].slice(1) : expression;
  }
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + 30 * 86400000);
  const id = crypto.randomUUID();
  const name = `${root}/announcements/${id}`;
  const value = { title: title.trim(), body: body.trim(), segment, active: true, createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString() };
  const estimate = estimateAudience(members, value, snapshotAt);
  if (estimate) value.audienceEstimate = estimate;
  const response = await fetchWithDeadline(`https://firestore.googleapis.com/v1/projects/${serviceAccount.project_id}/databases/(default)/documents:commit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{ update: { name, fields: { payload: { stringValue: JSON.stringify(value) } } }, currentDocument: { exists: false } }] }),
  });
  if (!response.ok) throw new Error(`Firestoreへの保存に失敗しました (${response.status})`);
  return id;
}

async function fetchAnnouncementReads(token, environment, id, cursor) {
  const parent = firestoreRoot(environment) + '/announcements/' + id;
  const pageSize = 25;
  const query = {
    from: [{ collectionId: 'announcement_reads' }],
    where: { fieldFilter: { field: { fieldPath: 'expires_at' }, op: 'GREATER_THAN', value: { timestampValue: new Date().toISOString() } } },
    orderBy: [{ field: { fieldPath: 'expires_at' }, direction: 'ASCENDING' }, { field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
  };
  const request = async (operation, data) => {
    const response = await fetchWithDeadline('https://firestore.googleapis.com/v1/' + parent + ':' + operation, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error('既読情報を取得できません');
    return response.json();
  };
  if (cursor === null) {
    const rows = await request('runAggregationQuery', { structuredAggregationQuery: {
      structuredQuery: query, aggregations: [{ alias: 'total', count: {} }],
    } });
    return { count: Number(rows.find(row => row.result)?.result.aggregateFields.total.integerValue ?? 0) };
  }
  if (cursor) {
    const [expires, member] = cursor.split(',');
    if (!Number.isFinite(Date.parse(expires)) || !/^\d{5,10}$/.test(member)) throw new Error('既読情報のページ指定が無効です');
    query.startAt = { before: false, values: [{ timestampValue: expires }, { referenceValue: parent + '/announcement_reads/' + member }] };
  }
  const rows = await request('runQuery', { structuredQuery: { ...query, limit: pageSize + 1 } });
  const docs = rows.flatMap(row => row.document ? [row.document] : []);
  const page = docs.slice(0, pageSize);
  const last = page.at(-1);
  return {
    entries: page.map(doc => JSON.parse(doc.fields.payload.stringValue)),
    next: docs.length > pageSize ? last.fields.expires_at.timestampValue + ',' + last.name.split('/').at(-1) : null,
  };
}

async function fetchFirestoreAnnouncements(token, environment = 'production') {
  const prefix = `${firestoreRoot(environment)}/announcements`;
  const results = [];
  let pageToken = '';
  do {
    const url = `https://firestore.googleapis.com/v1/${prefix}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const res = await fetchWithDeadline(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`お便りの取得に失敗しました (${res.status})`);
    const data = await res.json();
    for (const doc of data.documents || []) {
      const value = JSON.parse(doc.fields.payload.stringValue);
      results.push({ ...value, id: doc.name.split('/').at(-1) });
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function pruneAnnouncementReads(token, now = new Date()) {
  const root = firestoreRoot('production');
  const endpoint = 'https://firestore.googleapis.com/v1/';
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const cutoff = now.toISOString();
  const oldestPossibleDisplay = now.getTime() - 90 * 24 * 60 * 60 * 1000;
  const maxDeletes = 500;
  const writes = [];
  for (const letter of (await fetchFirestoreAnnouncements(token)).reverse()) {
    if (writes.length >= maxDeletes) break;
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(letter.id)
        || !(Date.parse(letter.createdAt) <= oldestPossibleDisplay)) continue;

    const parent = `${root}/announcements/${letter.id}`;
    const response = await fetchWithDeadline(`${endpoint}${parent}:runQuery`, {
      method: 'POST', headers,
      body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: 'announcement_reads' }],
        select: { fields: [{ fieldPath: 'expires_at' }] },
        where: { fieldFilter: { field: { fieldPath: 'expires_at' }, op: 'LESS_THAN_OR_EQUAL', value: { timestampValue: cutoff } } },
        limit: maxDeletes - writes.length,
      } }),
    });
    if (!response.ok) throw new Error(`期限切れの既読を確認できません (${response.status})`);
    for (const { document } of await response.json()) {
      if (!document) continue;
      const pathPrefix = `${parent}/announcement_reads/`;
      if (!document.name.startsWith(pathPrefix) || !/^\d{5,10}$/.test(document.name.slice(pathPrefix.length))
          || !document.updateTime || !(Date.parse(document.fields?.expires_at?.timestampValue) <= now.getTime())) {
        throw new Error('既読記録のパス、期限、更新時刻が一致しません');
      }
      writes.push({ delete: document.name, currentDocument: { updateTime: document.updateTime } });
    }
  }
  if (writes.length === 0) return 0;
  const response = await fetchWithDeadline(`${endpoint}${root.split('/documents/')[0]}/documents:commit`, {
    method: 'POST', headers, body: JSON.stringify({ writes }),
  });
  if (!response.ok) throw new Error(`期限切れの既読を削除できません (${response.status})`);
  return writes.length;
}

async function stopAnnouncement(token, id, environment = 'production') {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('お便りIDが不正です');
  }
  const name = `${firestoreRoot(environment)}/announcements/${id}`;
  const docResponse = await fetchWithDeadline(`https://firestore.googleapis.com/v1/${name}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!docResponse.ok) throw new Error(`お便りを確認できませんでした (${docResponse.status})`);
  const doc = await docResponse.json();
  const value = JSON.parse(doc.fields.payload.stringValue);
  if (value.active === false) return;
  if (value.active !== true || !doc.updateTime) throw new Error('お便りの状態を確認できませんでした');
  const response = await fetchWithDeadline(`https://firestore.googleapis.com/v1/projects/${serviceAccount.project_id}/databases/(default)/documents:commit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{
      update: { name, fields: { payload: { stringValue: JSON.stringify({ ...value, active: false }) } } },
      currentDocument: { updateTime: doc.updateTime },
    }] }),
  });
  if (!response.ok) throw new Error(`配信停止に失敗しました (${response.status})`);
}

async function checkVercelAvailability() {
  const origin = 'https://ore-no-fusen.vercel.app';
  const targets = [
    { label: 'トップページ', path: '/' },
    { label: 'iPhoneビューア', path: '/viewer' },
  ];
  return Promise.all(targets.map(async ({ label, path }) => {
    try {
      const response = await fetch(origin + path, { signal: AbortSignal.timeout(5000), redirect: 'manual' });
      await response.body?.cancel();
      return { label, status: response.status, paused: response.headers.get('x-vercel-error') === 'DEPLOYMENT_DISABLED' };
    } catch {
      return { label, status: null, paused: false };
    }
  }));
}

async function serveDashboard(html, dbToken, openBrowser = true, memberNumbers = new Set(), environment = 'production', refreshFn = null, port = undefined, members = null, notesFile = path.join(rootDir, 'my', 'member-dashboard-notes-' + environment + '.json'), refreshStorage = openBrowser ? fetchVercelStorageUsage : async () => null, refreshUsageScreens = openBrowser ? fetchVercelUsageScreens : async () => null) {
  let usageRequest;
  const refreshUsage = () => {
    usageRequest ??= Promise.allSettled([
      Promise.resolve().then(refreshStorage),
      Promise.resolve().then(refreshUsageScreens),
    ]).then(([billing, screens]) => {
      const { activeCpu: cpu = null, ...graphUsage } = screens.status === 'fulfilled' ? screens.value ?? {} : {};
      const billingUsage = billing.status === 'fulfilled' ? billing.value : null;
      const storage = Object.keys(graphUsage).length ? { ...billingUsage, ...graphUsage } : billingUsage;
      return { storage, cpu };
    }).finally(() => { usageRequest = undefined; });
    return usageRequest;
  };
  firestoreRoot(environment);
  const csrfToken = crypto.randomBytes(32).toString('hex');
  let currentToken = dbToken;
  let currentHtml = html;
  let currentMemberNumbers = memberNumbers;
  let snapshotAt = new Date();
  let tokenAt = Date.now();
  const effectiveRefreshFn = refreshFn || (() => collectStats(environment, true));
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(currentHtml.replaceAll('__CSRF_TOKEN__', csrfToken));
      return;
    }
    if (request.method === 'GET' && request.url === '/vercel-availability' && request.headers['x-csrf-token'] === csrfToken) {
      const checks = await checkVercelAvailability();
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ checkedAt: new Date().toISOString(), checks }));
      return;
    }
    if (request.method === 'GET' && request.url === '/feature-usage' && request.headers['x-csrf-token'] === csrfToken) {
      try {
        if (Date.now() - tokenAt > 50 * 60 * 1000) {
          currentToken = await getAccessToken('https://www.googleapis.com/auth/datastore');
          tokenAt = Date.now();
        }
        const [members,history] = await Promise.all([fetchFirestoreMembers(currentToken, environment),fetchFirestoreUsageHistory(currentToken,environment)]);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ ...featureUsageStats(members, isoWeek(), history), comparison:buildUsageComparison(members,history), totalMembers: members.length }));
      } catch {
        response.writeHead(503); response.end();
      }
      return;
    }
    if (request.method === 'GET' && request.url === '/usage-analysis.json' && request.headers['x-csrf-token'] === csrfToken) {
      try {
        const outputPath=path.resolve(rootDir,'my','analysis-exports',`member-usage-analysis-${environment}.json`);
        const data=fs.readFileSync(outputPath);
        response.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="member-usage-analysis-${environment}.json"`}); response.end(data);
      } catch { response.writeHead(503); response.end(); }
      return;
    }
    if (request.method === 'GET' && request.url === '/member-notes' && request.headers['x-csrf-token'] === csrfToken) {
      try {
        const notes = loadNotes(notesFile);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(notes));
      } catch { response.writeHead(503); response.end(); }
      return;
    }
    if (request.method === 'GET' && request.url.startsWith('/announcement-reads?') && request.headers['x-csrf-token'] === csrfToken) {
      const query = new URL(request.url, 'http://localhost').searchParams;
      const id = query.get('id');
      if (!id || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id)) {
        response.writeHead(400); response.end(); return;
      }
      try {
        if (Date.now() - tokenAt > 50 * 60 * 1000) {
          currentToken = await getAccessToken('https://www.googleapis.com/auth/datastore');
          tokenAt = Date.now();
        }
        const data = await fetchAnnouncementReads(currentToken, environment, id, query.get('cursor'));
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(data));
      } catch { response.writeHead(503); response.end(); }
      return;
    }
    if (request.method === 'GET' && request.url === '/announcement-history' && request.headers['x-csrf-token'] === csrfToken) {
      try {
        if (Date.now() - tokenAt > 50 * 60 * 1000) {
          currentToken = await getAccessToken('https://www.googleapis.com/auth/datastore');
          tokenAt = Date.now();
        }
        const announcements = await fetchFirestoreAnnouncements(currentToken, environment);
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify(announcements.map(item => ({
          ...item,
          individualAudience: isIndividualAudience(item.segment),
          ...(item.audienceEstimate || !members ? {} : { currentAudience: estimateAudience(members, item, snapshotAt) }),
        }))));
      } catch {
        response.writeHead(503); response.end();
      }
      return;
    }
    const origin = `http://127.0.0.1:${server.address().port}`;
    if (request.method === 'POST' && request.url === '/refresh-vercel-usage' && request.headers.origin === origin && request.headers['x-csrf-token'] === csrfToken) {
      const usage = await refreshUsage();
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(usage));
      return;
    }
    if (request.method === 'POST' && request.url === '/refresh-data' && request.headers.origin === origin && request.headers['x-csrf-token'] === csrfToken) {
      try {
        const [refreshed, usage] = await Promise.all([
          effectiveRefreshFn(),
          refreshUsage(),
        ]);
        currentHtml = refreshed.html;
        if (refreshed.members) {
          members = refreshed.members;
          snapshotAt = new Date();
          currentMemberNumbers = new Set(refreshed.members.map(m => m.generalNumber));
        }
        if (refreshed.dbToken) {
          currentToken = refreshed.dbToken;
          tokenAt = Date.now();
        }
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ ok: true, nowJst: refreshed.nowJst, ...usage }));
      } catch (error) {
        console.error('Refresh error:', error);
        response.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (request.method !== 'POST' || !['/announcements', '/announcement-stop', '/member-notes'].includes(request.url) || request.headers.origin !== origin || request.headers['x-csrf-token'] !== csrfToken || request.headers['content-type'] !== 'application/json') {
      response.writeHead(403); response.end(); return;
    }
    try {
      let input = '';
      for await (const chunk of request) {
        input += chunk;
        if (input.length > 25000) throw new Error('入力が長すぎます');
      }
      const data = JSON.parse(input);
      if (request.url === '/member-notes') {
        if (!currentMemberNumbers.has(data.number) || typeof data.note !== 'string' || data.note.length > 120) {
          throw new Error('登録済みの会員番号と120文字以内のメモを指定してください');
        }
        fs.mkdirSync(path.dirname(notesFile), { recursive: true });
        const lock = notesFile + '.lock';
        const fd = fs.openSync(lock, 'wx');
        const temp = notesFile + '.' + crypto.randomUUID() + '.tmp';
        try {
          const notes = loadNotes(notesFile);
          const note = data.note.trim();
          if (note) notes[data.number] = note;
          else delete notes[data.number];
          fs.writeFileSync(temp, JSON.stringify(notes, null, 2) + '\n', { flag: 'wx' });
          fs.renameSync(temp, notesFile);
          response.writeHead(200, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ note }));
        } finally {
          fs.closeSync(fd);
          fs.rmSync(lock, { force: true });
          fs.rmSync(temp, { force: true });
        }
        return;
      }
      if (Date.now() - tokenAt > 50 * 60 * 1000) {
        currentToken = await getAccessToken('https://www.googleapis.com/auth/datastore');
        tokenAt = Date.now();
      }
      if (request.url === '/announcement-stop') {
        await stopAnnouncement(currentToken, data.id, environment);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ stopped: true }));
      } else {
        const { title, body, audience, memberNumber, featureName, conditions } = data;
        const id = await publishAnnouncement(currentToken, title, body, audience, memberNumber, currentMemberNumbers, environment, featureName, members, snapshotAt, conditions);
        response.writeHead(201, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ id }));
      }
    } catch (error) {
      response.writeHead(400, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: error.message }));
    }
  });
  const targetPort = port !== undefined ? port : (openBrowser ? 3005 : 0);
  await new Promise((resolve, reject) => {
    server.once('error', err => {
      if (err.code === 'EADDRINUSE' && targetPort !== 0) {
        console.warn(`ポート ${targetPort} が使用中のため、別のポートで起動します...`);
        server.listen(0, '127.0.0.1', resolve);
      } else {
        reject(err);
      }
    });
    server.listen(targetPort, '127.0.0.1', resolve);
  });
  const url = `http://127.0.0.1:${server.address().port}/`;
  console.log(`ダッシュボード: ${url} （終了は Ctrl+C）`);
  if (openBrowser) exec(`start "" "${url}"`);
  return { server, url };
}

async function getAccessToken(scope) {
  if (!serviceAccount.client_email || !serviceAccount.private_key) throw new Error('my/serviceAccountKey.json is required for Google API access');
  const nowSeconds = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: scope,
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  }));
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign(serviceAccount.private_key).toString('base64url');
  const assertion = `${unsigned}.${signature}`;

  const response = await fetchWithDeadline('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) throw new Error(`Auth failed: ${response.status} ${await response.text()}`);
  const data = await response.json();
  return data.access_token;
}

async function fetchFirestoreMembers(token, environment = 'production') {
  const prefix = `${firestoreRoot(environment)}/members`;

  const results = [];
  let pageToken = '';
  do {
    const url = `https://firestore.googleapis.com/v1/${prefix}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const res = await fetchWithDeadline(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
    const data = await res.json();
    for (const doc of data.documents || []) {
      results.push(JSON.parse(doc.fields.payload.stringValue));
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return results;
}

async function fetchFirestoreUsageHistory(token, environment = 'production', collection = 'usage_history') {
  const prefix = `${firestoreRoot(environment)}/${collection}`;
  const results=[]; let pageToken='';
  do {
    const url=`https://firestore.googleapis.com/v1/${prefix}?pageSize=300${pageToken?`&pageToken=${encodeURIComponent(pageToken)}`:''}`;
    const res=await fetchWithDeadline(url,{headers:{Authorization:`Bearer ${token}`}});
    if(!res.ok)throw new Error(`利用履歴取得失敗: ${res.status}`);
    const data=await res.json();
    for(const doc of data.documents||[])results.push(JSON.parse(doc.fields.payload.stringValue));
    pageToken=data.nextPageToken||'';
  } while(pageToken);
  return results;
}

const WEB_FEATURE_LABELS = { web_login_start: 'WebでGoogle接続を開始', web_list_loaded: 'Webで一覧の取得に成功（空を含む）', web_page_open: 'Web画面へアクセス（ログイン前を含む）', web_view: 'Webで付箋を閲覧', web_edit: 'Webで編集・チェックを保存', web_create: 'Webで新規付箋を保存' };
function webUsageRows(data) {
  if (!data || data.rowCount > 1000) return null;
  return (data.rows ?? []).flatMap(row => {
    const week = row.dimensionValues?.[0]?.value, feature = row.dimensionValues?.[1]?.value;
    const count = Number(row.metricValues?.[0]?.value), users = Number(row.metricValues?.[1]?.value);
    if (!/^\d{4}(0[1-9]|[1-4]\d|5[0-3])$/.test(week ?? '') || !Object.hasOwn(WEB_FEATURE_LABELS, feature) || !Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(users) || users < 0) return [];
    return [{ week: `${week.slice(0,4)}-W${week.slice(4)}`, label: WEB_FEATURE_LABELS[feature], count, users }];
  }).sort((a,b) => b.week.localeCompare(a.week) || a.label.localeCompare(b.label));
}

async function fetchGa4Data(token) {
  // 1. Daily active users & sessions
  const dauRes = await fetchWithDeadline(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      dateRanges: [{ startDate: GA_START_DATE, endDate: 'today' }],
      dimensions: [{ name: 'date' }],
      metrics: [{ name: 'activeUsers' }, { name: 'sessions' }],
      orderBys: [{ dimension: { dimensionName: 'date' } }]
    })
  });
  const dauData = dauRes.ok ? await dauRes.json() : null;

  // 2. Events breakdown
  const eventRes = await fetchWithDeadline(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      dateRanges: [{ startDate: GA_START_DATE, endDate: 'today' }],
      dimensions: [{ name: 'eventName' }],
      metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }],
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }]
    })
  });
  const eventData = eventRes.ok ? await eventRes.json() : null;

  // 3. Feature usage breakdown
  const featRes = await fetchWithDeadline(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      dateRanges: [{ startDate: GA_START_DATE, endDate: 'today' }],
      dimensions: [{ name: 'customEvent:feature_name' }],
      metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }],
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }]
    })
  });
  const featData = featRes.ok ? await featRes.json() : null;

  const weeklyFeatureRes = await fetchWithDeadline(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ dateRanges: [{ startDate: GA_START_DATE, endDate: 'today' }], dimensions: [{ name: 'date' }, { name: 'customEvent:feature_name' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], limit: 25000 })
  });
  const weeklyFeatureData = weeklyFeatureRes.ok ? await weeklyFeatureRes.json() : null;
  let webUsage = null;
  try {
    const response = await fetchWithDeadline(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateRanges: [{ startDate: '27daysAgo', endDate: 'today' }], dimensions: [{ name: 'isoYearIsoWeek' }, { name: 'customEvent:feature_name' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: 'web_feature_used' } } }, limit: 1000 })
    });
    if (response.ok) webUsage = webUsageRows(await response.json());
  } catch { /* Keep the other reports when Web analytics is unavailable. */ }
  let webAccess = null;
  try {
    const response = await fetchWithDeadline(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateRanges: [{ startDate: '27daysAgo', endDate: 'today' }], dimensions: [{ name: 'isoYearIsoWeek' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }], dimensionFilter: { andGroup: { expressions: ['eventName', 'pagePath', 'hostName'].map((fieldName, index) => ({ filter: { fieldName, stringFilter: { matchType: 'EXACT', value: ['page_view', '/shared', 'ore-no-fusen.vercel.app'][index] } } })) } }, limit: 1000 })
    });
    if (response.ok) {
      const data = await response.json();
      webAccess = webUsageRows({ ...data, rows: (data.rows ?? []).map(row => ({ ...row, dimensionValues: [row.dimensionValues?.[0], { value: 'web_page_open' }] })) });
    }
  } catch { /* Page access and successful operations have separate availability. */ }
  return { webUsage, webAccess, dauData, eventData, featData, weeklyFeatureData, weeklyFeatureError: weeklyFeatureRes.ok ? null : `GA4 weekly feature report unavailable (HTTP ${weeklyFeatureRes.status})` };
}

function generateHtml(combinedStats, totalMembers, latestNumber, todayNew, yesterdayNew, gaEvents, gaFeatures, nowJst, survival, canPublish, environment = 'production', featureStats = featureUsageStats([]), comparison = buildUsageComparison([],[]), installedStoreVersion = null, releaseInventory) {
  firestoreRoot(environment);
  const environmentLabel = environment === 'development' ? '開発環境' : '本番環境';
  const analyticsLabel = environment === 'development' ? 'GA4 集計なし' : `GA4 プロパティ: ${propertyId}`;
  const datesJson = JSON.stringify(combinedStats.map(s => s.date.slice(5)));
  const memberCountsJson = JSON.stringify(combinedStats.map(s => s.memberCount));
  const memberCumulativeJson = JSON.stringify(combinedStats.map(s => s.memberCumulative));
  const dauJson = JSON.stringify(combinedStats.map(s => s.activeUsers));
  const sessionsJson = JSON.stringify(combinedStats.map(s => s.sessions));

  // Feature labels and counts
  const featureLabels = JSON.stringify(gaFeatures.map(f => f.name));
  const featureCounts = JSON.stringify(gaFeatures.map(f => f.count));

  // Event labels and counts
  const eventLabels = JSON.stringify(gaEvents.map(e => e.name));
  const eventCounts = JSON.stringify(gaEvents.map(e => e.count));

  const tableRows = [...combinedStats].reverse().map(s => `
    <tr class="border-b border-slate-800 hover:bg-slate-800/50 transition-colors">
      <td class="py-3 px-4 text-slate-300 font-mono">${s.date} (${s.dayOfWeek})</td>
      <td class="py-3 px-4 text-right font-semibold text-indigo-400">+${s.memberCount}</td>
      <td class="py-3 px-4 text-right font-semibold text-emerald-400">${s.memberCumulative}</td>
      <td class="py-3 px-4 text-right font-semibold text-sky-400">${s.activeUsers == null ? '—' : s.activeUsers + '人'}</td>
      <td class="py-3 px-4 text-right font-mono text-slate-400">${s.sessions == null ? '—' : s.sessions + '回'}</td>
    </tr>
  `).join('');

  const localReports = featureStats.localReports;
  const monthlyReports = new Map();
  for (const report of localReports ?? []) {
    for (const [month, counts] of Object.entries(report.months ?? {})) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !counts) continue;
      if (!monthlyReports.has(month)) monthlyReports.set(month, []);
      monthlyReports.get(month).push(counts);
    }
  }
  const monthlyReportMarkup = [...monthlyReports.keys()].sort().reverse().map(month => {
    const reports = monthlyReports.get(month);
    let total = 0;
    const rows = Object.entries(LOCAL_FEATURE_LABELS).map(([name, label]) => {
      const recorded = reports.map(counts => counts[name]).filter(count => Number.isSafeInteger(count) && count > 0 && count <= 1_000_000_000);
      const count = recorded.reduce((sum, value) => sum + value, 0);
      total += count;
      return `<tr><td class="py-1">${label}</td><td class="text-right">${recorded.length}</td><td class="text-right">${count.toLocaleString('ja-JP')}</td></tr>`;
    }).join('');
    return `<details class="mt-2 rounded border border-slate-700 p-3"><summary class="cursor-pointer">${month} ／ ${reports.length}台 ／ ${total.toLocaleString('ja-JP')}回</summary>
      <table class="mt-2 w-full text-sm"><thead><tr class="text-left"><th>機能</th><th class="text-right">記録ありPC</th><th class="text-right">回数</th></tr></thead><tbody>${rows}</tbody></table></details>`;
  }).join('');
  const legacyReports = (localReports ?? []).filter(report => Object.values(report.counts ?? {}).some(count => Number.isSafeInteger(count) && count > 0));
  const localUsageRows = Object.entries(FEATURE_LABELS).map(([name, label]) => {
    const recordedCounts = legacyReports.map(report => report.counts?.[name])
      .filter(count => Number.isSafeInteger(count) && count > 0 && count <= 1_000_000_000);
    return `<tr class="border-b border-slate-800"><td class="py-2">${label}</td><td class="text-right">${recordedCounts.length}</td><td class="text-right">${recordedCounts.reduce((total, count) => total + count, 0).toLocaleString('ja-JP')}</td></tr>`;
  }).join('');
  const observation = featureStats.gaObservation;
  const hasGaObservation = observation && /^\d{4}-\d{2}-\d{2}$/.test(observation.date) && Number.isSafeInteger(observation.users) && observation.users >= 0;
  const todayDau = hasGaObservation ? observation.users : '—';
  const featureUsageRows = featureStats.rows.map(feature => `
    <tr class="border-b border-slate-800">
      <td class="py-2 pr-4">${feature.label}</td>
<td class="py-2 text-right">${feature.reporting ? feature.users + "人" : "不明"}</td>
      <td class="py-2 text-right">${feature.reporting ? feature.percent + "%" : "—"}</td>
      <td class="py-2 text-right">${feature.reporting ? (Math.round(feature.users / feature.reporting * 1000) / 10) + "%" : "—"}</td>
<td class="py-2 text-right">${feature.reporting}人</td>
    </tr>
  `).join('');
  // Compare numeric version parts; the reported maximum is not a release declaration.
  const targetVersion = (featureStats.memberVersions ?? []).map(m => m.version).filter(Boolean).sort((a, b) => {
    const left = a.split('.').map(Number), right = b.split('.').map(Number);
    return right[0] - left[0] || right[1] - left[1] || right[2] - left[2];
  })[0] ?? null;
  const dashboardData = JSON.stringify({ versions: featureStats.memberVersions ?? [], times: featureStats.memberOpenTimes, usageStates: featureStats.memberUsageStates ?? [], total: totalMembers, target: targetVersion, day: japanDay() }).replaceAll('<', '\\u003c');

  return `<!DOCTYPE html>
<html lang="ja" class="dark">
<head>
  <meta charset="UTF-8">
  <title>俺の付箋 - 会員＆利用状況ダッシュボード</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
  <style>
    body { background: #0b0f19; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif; }
    [hidden] { display: none !important; }
    button:disabled { opacity: .4; }
    .glass { background: rgba(22, 27, 44, 0.85); backdrop-filter: blur(12px); border: 1px solid rgba(255, 255, 255, 0.08); }
  </style>
</head>
<body class="text-slate-100 min-h-screen p-6 md:p-10">
  <div class="max-w-6xl mx-auto space-y-8">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div>
        <h1 class="text-3xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-400 via-sky-300 to-emerald-400 bg-clip-text text-transparent">
          俺の付箋 会員数＆利用状況ダッシュボード
        </h1>
        <p class="text-sm text-amber-300 mt-1">対象: ${environmentLabel}の会員・お便り</p>
        <p class="text-sm text-slate-400 mt-1">集計日時: ${nowJst} (JST) | ${analyticsLabel}</p>
      </div>
      <button id="refreshDashboardBtn" type="button" class="self-start sm:self-auto px-4 py-2 text-sm font-medium bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-500/40 rounded-xl transition-all shadow-lg flex items-center gap-2">
        <span id="refreshIcon">🔄</span> <span id="refreshText">最新状態に更新</span>
      </button>
    </div>

    <section class="glass p-6 rounded-2xl shadow-xl space-y-5" data-dashboard-group="resources" hidden>
      <h2 class="text-lg font-bold">Vercel リソース確認</h2>
      <div>
        <p class="text-sm text-slate-400">Vercelチーム全体。Hobbyで運用できるかを、Vercelの直近30日分とHobbyの無料枠で確認します。無料枠の75%超は赤、100%超は上限超過です。前回記録から25%以上増えると「急増」と表示します。</p>
        <p class="text-sm text-slate-400 mt-1">6.3.0対応のVercel本番デプロイ開始は11月23日23:58（JST）。CPUの日別グラフでは11月23〜25日に増加が見られました。</p>
        <div class="flex flex-wrap gap-4 mt-3 text-sm">
          <a class="text-sky-300 underline" href="https://vercel.com/uch54s-projects/~/usage" target="_blank" rel="noopener noreferrer">Vercel Usageを開く</a>
          <a class="text-sky-300 underline" href="https://vercel.com/uch54s-projects/~/usage/vercel-functions-fluid-cpu-duration?view=Type&amp;range=last-30-days" target="_blank" rel="noopener noreferrer">公式CPUの直近30日を開く</a>
          <a class="text-sky-300 underline" href="https://vercel.com/uch54s-projects/ore-no-fusen/observability/vercel-functions" target="_blank" rel="noopener noreferrer">関数別の使用状況を開く</a>
        </div>
      </div>
      <p class="text-sm text-slate-400 mb-2">ダッシュボードを開いたときにVercelの使用量を取得します。「最新状態に更新」で再取得できます。</p>
      <p class="text-sm text-slate-400 mb-2">使用率はHobbyの無料枠に対する割合です。同じ集計単位・期間を確認できた場合に使用率を表示します。取得できない項目は未確認と表示します。Hobby枠はVercel公式のプラン・料金表および個別製品の枠を掲載しています。</p>
      <p id="vercelUsageFeedback" data-csrf="__CSRF_TOKEN__" class="text-sm text-slate-400" role="status"></p>
        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead><tr class="border-b border-slate-600 text-slate-400"><th scope="col">項目</th><th scope="col">使用量</th><th scope="col">無料枠</th><th scope="col">使用率</th><th scope="col">前回比</th><th scope="col">集計期間・取得日時（日本時間）</th></tr></thead>
            <tbody id="vercelUsageRows"></tbody>
          </table>
        </div>
      <div class="border-t border-slate-700 pt-4">
        <h3 class="font-semibold">本番の応答</h3>
        <button id="vercelCheck" data-csrf="__CSRF_TOKEN__" class="rounded-lg border border-slate-600 px-4 py-2 mt-2 text-sm" type="button">稼働を確認</button>
        <p id="vercelCheckStatus" class="text-sm text-slate-300 mt-2" role="status">未確認。トップページとiPhoneビューアに各1回アクセスします。</p>
      </div>
    </section>

    ${renderReleaseInventory(installedStoreVersion, releaseInventory)}

    <!-- Metric Cards -->
    <div class="grid grid-cols-2 lg:grid-cols-5 gap-4">
      <div class="glass p-5 rounded-2xl shadow-xl">
        <div class="text-xs font-semibold text-slate-400 uppercase tracking-wider">総登録会員数</div>
        <div class="text-3xl font-extrabold text-emerald-400 mt-2">${totalMembers} <span class="text-base font-normal text-slate-400">人</span></div>
      </div>
      <div class="glass p-5 rounded-2xl shadow-xl">
        <div class="text-xs font-semibold text-slate-400 uppercase tracking-wider">最新会員番号</div>
        <div class="text-3xl font-extrabold text-amber-300 mt-2">#${latestNumber}</div>
      </div>
      <div class="glass p-5 rounded-2xl shadow-xl">
        <div class="text-xs font-semibold text-slate-400 uppercase tracking-wider">本日の新規登録</div>
        <div class="text-3xl font-extrabold text-indigo-400 mt-2">+${todayNew} <span class="text-base font-normal text-slate-400">人</span></div>
      </div>
      <div class="glass p-5 rounded-2xl shadow-xl">
        <div class="text-xs font-semibold text-slate-400 uppercase tracking-wider">昨日の新規登録</div>
        <div class="text-3xl font-extrabold text-indigo-300 mt-2">+${yesterdayNew} <span class="text-base font-normal text-slate-400">人</span></div>
      </div>
      <div class="glass p-5 rounded-2xl shadow-xl">
        <div class="text-xs font-semibold text-slate-400 uppercase tracking-wider">GA4で観測した利用者（最新の記録日）</div>
        <div class="text-3xl font-extrabold text-sky-400 mt-2">${todayDau} <span class="text-base font-normal text-slate-400">人</span></div><p class="text-xs text-slate-400 mt-2">${hasGaObservation ? "記録日: " + observation.date : "記録日・人数を確認できません。"} GA4全体の集計。Web・PWA等を含み、PCの実操作会員数とは異なります。</p>
      </div>
    </div>

    <!-- Communication dates and activity windows use Japan time. -->
    <div class="glass p-6 rounded-2xl shadow-xl space-y-3">
      <h2 class="text-lg font-bold">最近の通信状況</h2>
      <p class="text-sm text-slate-400">最終通信日（日本時間）で集計。起動・同期等の通信を含み、付箋を操作した人数ではありません。今日 ${survival.today}人 / 過去7日 ${survival.week}人 / 日付未確認 ${survival.unknown}人</p>
      <div class="h-4 rounded-full bg-slate-700 overflow-hidden"><div class="h-full bg-emerald-400" style="width:${totalMembers ? Math.min(100, survival.week / totalMembers * 100) : 0}%"></div></div>
      <p class="text-sm text-emerald-300">過去7日: ${totalMembers ? Math.round(survival.week / totalMembers * 1000) / 10 : 0}%（${survival.week} / ${totalMembers}人）</p>
    </div>

    <div class="glass p-6 rounded-2xl space-y-3" id="versionSummary">
      <h2 class="text-lg font-bold">アプリ更新状況</h2>
      <p id="updateRate" class="text-sm text-slate-300"></p>
      <div id="versionCards" class="grid grid-cols-2 md:grid-cols-3 gap-3"></div>
      <p class="text-xs text-slate-400">最後に報告された版で集計。割合の対象は報告された版の最大です（配布中の最新版を保証しません）。未報告の現行版は判定できません。人数を押すと会員一覧へ移動します。</p>
    </div>
    <div class="glass p-6 rounded-2xl space-y-4" id="membersPanel">
      <h2 class="text-lg font-bold">会員一覧</h2>
      <div class="flex flex-wrap gap-3">
        <input id="memberSearch" type="search" placeholder="会員番号で検索" aria-label="会員番号で検索" class="bg-slate-900 border border-slate-600 rounded-lg p-2">
        <select id="versionFilter" aria-label="アプリ版で絞り込み" class="bg-slate-900 border border-slate-600 rounded-lg p-2"><option value="all">すべての版</option></select>
        <select id="activityFilter" aria-label="通信日で絞り込み" class="bg-slate-900 border border-slate-600 rounded-lg p-2"><option value="all">すべての通信日</option><option value="week">過去7日に通信</option><option value="older">7日より前に通信</option><option value="unknown">通信日未確認</option></select>
        <select id="usageStateFilter" aria-label="利用情報の状態で絞り込み" class="bg-slate-900 border border-slate-600 rounded-lg p-2"><option value="all">利用情報の状態: すべて</option>${Object.entries(USAGE_STATES).map(([key,state]) => `<option value="${key}">${state.label}</option>`).join('')}</select>
        <select id="memberSort" aria-label="並べ替え" class="bg-slate-900 border border-slate-600 rounded-lg p-2"><option value="number">会員番号順</option><option value="recent">通信が新しい順</option><option value="minutes">起動時間が長い順</option></select>
      </div>
      <p class="text-xs text-slate-400">最終通信日は日本時間。時刻のない過去の記録は日本日付未確認。累計起動時間は同意済みの報告値。未集計は利用ゼロを意味しません。</p>
      <div class="overflow-x-auto"><table class="w-full text-left text-sm"><thead><tr class="border-b border-slate-600 text-slate-400"><th>会員番号・★ポイント</th><th>アプリ版</th><th>最終通信日（日本時間）</th><th>累計起動時間</th><th>利用情報の状態</th><th>会員メモ（このPC）</th></tr></thead><tbody id="memberRows" data-token="__CSRF_TOKEN__"></tbody></table></div>
      <div class="flex items-center justify-between"><span id="memberPageStatus" aria-live="polite"></span><div class="flex gap-2"><button id="memberPrev" class="border rounded-lg px-3 py-2">前へ</button><button id="memberNext" class="border rounded-lg px-3 py-2">次へ</button></div></div>
    </div>

    <div data-dashboard-group="features" class="glass p-6 rounded-2xl shadow-xl space-y-4" id="usageStatePanel">
      <h2 class="text-lg font-bold">送信の設定と、情報の到着</h2>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3" id="consentSummary">
        <div class="rounded-xl border border-slate-600 bg-slate-900 p-4"><div class="text-sm text-emerald-300">送信を許可（確認済み）</div><div class="text-2xl font-bold mt-1 text-emerald-300"><span id="consentGranted">${featureStats.consentCounts?.granted ?? 0}</span>人</div></div>
        <div class="rounded-xl border border-slate-600 bg-slate-900 p-4"><div class="text-sm text-slate-300">送信を停止（確認済み）</div><div class="text-2xl font-bold mt-1"><span id="consentDenied">${featureStats.consentCounts?.denied ?? 0}</span>人</div></div>
        <div class="rounded-xl border border-slate-600 bg-slate-900 p-4"><div class="text-sm text-amber-300">未選択・設定未確認</div><div class="text-2xl font-bold mt-1 text-amber-300"><span id="consentUnknown">${featureStats.consentCounts?.unknown ?? totalMembers}</span>人</div></div>
        <div class="rounded-xl border border-slate-600 bg-slate-900 p-4"><div class="text-sm text-sky-300">今週の情報が届いた</div><div class="text-2xl font-bold mt-1 text-sky-300"><span id="consentReporting">${featureStats.reporting}</span>人</div></div>
      </div>
      <p class="text-sm text-slate-300">許可・停止は最後に届いた設定です。未確認には案内前・保留・未回答・情報未到着を含み、許可にも停止にも数えません。内訳は下の状態別人数と会員一覧で確認できます。今週届いた人数は許可人数の内訳です。</p>
      <p class="text-sm text-slate-400">旧版から届いた設定は、以前の会員別分析の選択です。更新後の共通設定が届くまでは、初回に協力を選んだ人数や今後届く人数は確定できません。</p>
      <h3 class="text-base font-semibold">アプリバージョン別の同意状況</h3>
      <p class="text-xs text-slate-400">会員番号を表示しない集計です。協力率は各バージョンの会員数に対する、最後に届いた送信許可の割合です。端末の最新バージョンとは限りません。</p>
      <div class="overflow-x-auto"><table class="w-full text-left text-sm"><thead><tr class="border-b border-slate-600 text-slate-400"><th>バージョン</th><th class="text-right">会員数</th><th class="text-right">協力中</th><th class="text-right">送信オフ</th><th class="text-right">未確認</th><th class="text-right">協力率</th></tr></thead><tbody id="consentByVersionRows">${(featureStats.consentByVersion ?? []).map(item => `<tr class="border-b border-slate-800"><td class="py-2">${item.version}</td><td class="py-2 text-right">${item.members}人</td><td class="py-2 text-right">${item.granted}人</td><td class="py-2 text-right">${item.denied}人</td><td class="py-2 text-right">${item.unknown}人</td><td class="py-2 text-right">${item.cooperationRate === null ? '—' : item.cooperationRate + '%'}</td></tr>`).join('')}</tbody></table></div>
      <h2 class="text-lg font-bold">使い方が分かる人・まだ分からない人</h2>
      <p class="text-sm text-slate-300">最後に届いた情報をもとに、全会員を分けています。情報がない人を「使っていない人」とは数えません。</p>
      <div id="usageStateCards" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        ${(featureStats.usageStates ?? []).map(state => `<button type="button" data-usage-state="${state.key}" class="text-left rounded-xl border border-slate-600 bg-slate-900 p-4"><div class="text-sm ${state.color}">${state.label}</div><div class="text-2xl font-bold mt-1 ${state.color}">${state.count}人</div><p class="text-xs text-slate-400 mt-2">${state.description}</p></button>`).join('')}
      </div>
      <p class="text-sm text-amber-300">届いた利用記録に機能名があれば確認できます。機能名がない場合は、閲覧のみ・未使用・記録漏れを区別できません。</p>
      <p id="usageStateUpdated" class="text-xs text-slate-400">確認日時: ${nowJst} (JST)・人数を押すと会員一覧へ移動します。</p>
      <p id="featureRefreshStatus" class="text-sm text-amber-300" role="status"></p>
    </div>
    <div data-dashboard-group="features" class="glass p-6 rounded-2xl shadow-xl space-y-4" id="retentionPanel">
      <div class="flex flex-wrap items-center justify-between gap-2"><h2 class="text-lg font-bold">継続・離脱候補の初回7日間比較</h2>${canPublish?'<a id="analysisExport" data-csrf="__CSRF_TOKEN__" class="rounded-lg border border-sky-500 px-3 py-2 text-sm text-sky-300" href="/usage-analysis.json">分析JSONを保存</a>':''}</div>
      <p class="text-sm text-slate-400">${comparison.recentWindow.start} 〜 ${comparison.recentWindow.end}（UTC・直近168時間）</p>
      <div id="retentionComparison">${comparisonMarkup(comparison)}</div>
      <p class="text-xs text-slate-500">会員単位の実利用履歴は同意済みの場合のみ保存します。通信日時やheartbeatを実利用日時に使いません。</p>
    </div>

    <div data-dashboard-group="features" class="glass p-6 rounded-2xl shadow-xl space-y-3">
      <h2 class="text-lg font-bold">Web機能の利用状況（直近28日・週別）</h2>
      <p class="text-sm text-amber-300">同じ週・機能内で重複を除いたブラウザー利用者数です。会員人数ではなく、開発者の確認操作も含み得ます。端末・機能間の人数は合計できません。</p>
      <p class="text-sm text-slate-400">画面アクセスは既存のページ閲覧記録で、付箋の閲覧・保存成功とは別です。操作別の記録は計測対応版の公開後からです。作者の動作確認を含む可能性があります。機能間の人数は重複するため、合算や段階別の転換率には使えません。GA4の反映遅延・計測拒否・広告ブロックによる欠測があります。週境界はGA4の設定タイムゾーン、最古の週と今週は部分期間です。</p>
      <p class="text-sm text-amber-300">画面アクセス: ${featureStats.webAccess ? '取得済み' : '取得できませんでした'} ／ 操作別記録: ${featureStats.webUsage ? '取得済み' : '取得できませんでした'}。未取得・記録なしを利用ゼロとは判断しません。</p>
      <table class="w-full text-sm"><thead><tr class="border-b border-slate-600 text-left text-slate-400"><th class="py-2">週</th><th>機能</th><th class="text-right">利用者数</th><th class="text-right">操作記録数</th></tr></thead><tbody>${[...(featureStats.webAccess ?? []), ...(featureStats.webUsage ?? [])].sort((a,b) => b.week.localeCompare(a.week) || a.label.localeCompare(b.label)).map(row => `<tr class="border-b border-slate-800"><td class="py-2">${row.week}</td><td>${row.label}</td><td class="text-right">${row.users}人</td><td class="text-right">${row.count}件</td></tr>`).join('') || '<tr><td colspan="4">記録はまだ確認できません。</td></tr>'}</tbody></table>
    </div>
    <div data-dashboard-group="features" class="glass p-6 rounded-2xl shadow-xl space-y-3">
      <h2 class="text-lg font-bold">今週の機能別利用者</h2>
      <section id="local-usage-reports" class="my-4 rounded-xl border border-slate-700 p-4">
        <h3 class="font-semibold">PCから任意提供された利用回数</h3>
        <p class="mt-2 text-sm text-slate-400">各月の台数は、その月を提供したPCの数です。月ごとに提供元が異なります。</p>
        ${localReports == null ? '<p>取得できませんでした。</p>' : localReports.length === 0 ? '<p>提供はまだ届いていません。</p>' : `
          <p class="mt-2 text-sm">提供元 ${localReports.length} 台</p>
          ${monthlyReportMarkup || '<p class="mt-2 text-sm">月別の提供はまだ届いていません。</p>'}
          ${legacyReports.length ? `<h4 class="mt-4 font-semibold">月別記録開始前（提供元 ${legacyReports.length} 台）</h4><table class="mt-2 w-full text-sm"><thead><tr class="text-left"><th>機能</th><th class="text-right">記録ありPC</th><th class="text-right">累計回数</th></tr></thead><tbody>${localUsageRows}</tbody></table>` : ''}
        `}
      </section>
      <p class="text-sm text-slate-400"><span id="featureWeek">${featureStats.week}</span>（UTC）・利用人数は会員ごとに1回だけ数えます。全会員比の分母は全会員 <span id="featureTotal">${totalMembers}</span>人です。</p>
      <p class="text-sm text-amber-300">今週の報告者: <span id="featureReporting">${featureStats.reporting}</span> / <span id="featureCoverageTotal">${totalMembers}</span>人。機能別の今週の報告者内記録率は「記録あり人数 ÷ 判定できた人数」です。利用記録があるか、今週の対応情報で計測可能と確認できた報告者だけを分母にします。閲覧確認は本文への操作後に5秒間表示した記録で、読了や閲覧だけの利用を保証しません。旧版の閲覧は不明です。機能名なし・未計測・情報不足は未使用とは扱いません。判定できた人数が0人なら割合は不明です。</p>
      <p class="text-sm text-slate-400">クイックランチャーへしまうは計測対応版から届いた情報だけで判定します。旧版の未計測は利用ゼロではありません。タグ一括格納は成功した付箋1枚につき1回記録します。</p>
      <p id="featureEvidence" class="text-sm text-amber-300">${featureStats.reporting ? "今週の報告者のうち、機能ごとに計測可否を確認できる会員を分母にします。未計測は未使用ではありません。" : "今週の利用情報はまだ届いていません。全会員が利用ゼロという意味ではありません。"}</p>
      <p class="text-sm text-slate-400">アプリが起動していた時間は約5分単位で記録し、お便り確認と一緒に${environment === 'development' ? '開発環境では約5分ごと、本番では前回成功から24時間後' : '前回成功から24時間後'}に送信します。送信前の時間はまだ反映されません。</p>
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead><tr class="border-b border-slate-600 text-slate-400"><th class="pb-2">機能</th><th class="pb-2 text-right">記録あり人数</th><th class="pb-2 text-right">全会員比</th><th class="pb-2 text-right">今週の報告者内記録率</th><th class="pb-2 text-right">判定できた人数</th></tr></thead>
          <tbody id="featureUsageRows">${featureUsageRows}</tbody>
        </table>
      </div>
    </div>

    ${canPublish ? `<div class="glass p-6 rounded-2xl shadow-xl space-y-4">
      <h2 class="text-lg font-bold">開発者からのお便り</h2>
        <p class="text-sm text-slate-400">公開後30日間有効。対応版のPCアプリは通常約24時間ごとに受信確認します。旧版や終了中の端末では反映時間が異なります。「配信中」は受信完了を示す表示ではありません。</p>
      <form id="announcementForm" class="space-y-3">
        <fieldset class="space-y-2">
        <legend class="text-sm text-slate-300">宛先</legend>
        <p class="text-sm text-slate-300">すべての条件を満たす人に配信します（AND）。「それ以外」には、情報がなく該当するか判定できない人も含みます。</p>
        <div id="audienceConditions" class="space-y-2">
        <div class="space-y-2 rounded-lg border border-slate-600 p-3" data-audience-condition>
        <select id="audience" name="audience" required class="w-full rounded-lg bg-slate-900 border border-slate-600 p-3">
          <option value="all">全会員</option>
          <option value="veteran">古参会員（番号10000〜10049）</option>
          <option value="newcomer">新規会員（番号10100以降）</option>
          <option value="feature_active">使った機能が分かる（今週の利用あり）</option>
          <option value="feature_inactive">機能名の記録なし（実利用は不明）</option>
          <option value="feature_week_used">今週、指定した機能を使用</option>
          <option value="feature_week_unused">今週、指定した機能の利用なし（同意済み）</option>
          <option value="iphone_week_unused">今週、iPhoneへ送信・iPhoneから受信をしていない（利用分析に同意済み）</option>
          <option value="postponed">保留（今は決めない）</option>
          <option value="not_presented">協力の案内前</option>
          <option value="unanswered">案内済み・未回答</option>
          <option value="disabled">利用情報の送信がオフ</option>
          <option value="member">会員番号を指定</option>
        </select>
        <select name="audienceMatch" aria-label="条件に合う人／それ以外" class="w-full rounded-lg bg-slate-900 border border-slate-600 p-3">
          <option value="include">条件に合う人</option>
          <option value="exclude">それ以外の人</option>
        </select>
        <select id="featureName" name="featureName" hidden class="w-full rounded-lg bg-slate-900 border border-slate-600 p-3" aria-label="対象の機能">
          <option value="">機能を選択</option>
          <option value="note_created">付箋の作成</option>
          <option value="note_edited">付箋の編集</option>
          <option value="tag_add">タグの追加</option>
          <option value="alarm_set">アラームの設定</option>
          <option value="iphone_send">iPhoneへ送信</option>
          <option value="iphone_receive">iPhoneから受信</option>
          <option value="search_open">検索画面を開く</option>
          <option value="note_duplicate">付箋の複製</option>
          <option value="note_archive">フォルダーへしまう</option>
          <option value="outline_toggle">付箋の折りたたみ</option>
          <option value="image_attach">画像の添付</option>
        </select>
        <input id="memberNumber" name="memberNumber" type="number" min="10000" step="1" placeholder="会員番号" aria-label="会員番号" hidden class="w-full rounded-lg bg-slate-900 border border-slate-600 p-3">
        </div>
        </div>
        <button id="addAudienceCondition" type="button" class="rounded-lg border border-slate-500 px-3 py-2 text-sm">条件を追加</button>
        <p class="text-xs text-slate-400">「それ以外」や複数条件の配信には、対応版の会員APIとPCアプリが必要です。機能・同意条件はPC内で判定するため、機密の本文には使用しないでください。</p>
        </fieldset>
        <input name="title" required maxlength="120" placeholder="タイトル" class="w-full rounded-lg bg-slate-900 border border-slate-600 p-3">
        <textarea name="body" required maxlength="10000" rows="8" placeholder="Markdown本文" class="w-full rounded-lg bg-slate-900 border border-slate-600 p-3"></textarea>
        <button type="submit" class="rounded-lg bg-indigo-600 px-5 py-2 font-semibold">投稿する</button>
        <span id="publishStatus" role="status" class="ml-3 text-sm"></span>
      </form>
    </div>
    <div class="glass p-6 rounded-2xl shadow-xl space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-lg font-bold">送信したお便り</h2>
        <button id="refreshAnnouncementHistory" type="button" class="rounded-lg border border-slate-600 px-4 py-2 text-sm">一覧を更新</button>
      </div>
      <p id="announcementHistoryStatus" role="status" class="text-sm text-slate-400">読み込み中…</p>
      <div id="announcementHistory" class="space-y-3"></div>
    </div>
    ` : ''}

    <!-- Main Charts Grid -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <!-- Member Growth Chart -->
      <div class="glass p-6 rounded-2xl shadow-xl space-y-4">
        <h2 class="text-lg font-bold text-slate-200">会員数の推移（新規 ＆ 累計）</h2>
        <div class="h-72 w-full">
          <canvas id="memberChart"></canvas>
        </div>
      </div>

      <!-- DAU & Sessions Chart -->
      <div class="glass p-6 rounded-2xl shadow-xl space-y-4">
        <h2 class="text-lg font-bold text-slate-200">GA4の日別観測利用者数とセッション数</h2>
        <div class="h-72 w-full">
          <canvas id="dauChart"></canvas>
        </div>
      </div>
    </div>

    <!-- Secondary Charts / Event Stats -->
    <div data-dashboard-group="features" class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <!-- App Actions -->
      <div class="glass p-6 rounded-2xl shadow-xl space-y-4">
        <h2 class="text-lg font-bold text-slate-200">GA4のイベント受信件数</h2>
        <p class="text-xs text-slate-400">集計期間: ${GA_START_DATE}から今回のGA4集計まで。単位は件で、週次レポートも含みます。今週の会員人数や操作回数とは異なります。</p>
        <div class="h-64 w-full">
          <canvas id="eventChart"></canvas>
        </div>
      </div>

      <!-- Feature Usage -->
      <div class="glass p-6 rounded-2xl shadow-xl space-y-4">
        <h2 class="text-lg font-bold text-slate-200">GA4の機能別受信件数</h2>
        <p class="text-xs text-slate-400">集計期間: ${GA_START_DATE}から今回のGA4集計まで。単位は件で、週次レポートも含みます。今週の会員人数や操作回数とは異なります。</p>
        ${gaFeatures.length ? `<div class="h-64 w-full"><canvas id="featureChart"></canvas></div>` : `<p class="text-sm text-slate-400">GA4の機能別データはまだありません。上の表で今週の会員別利用人数を確認できます。</p>`}
      </div>
    </div>

    <!-- Detailed Table Section -->
    <div class="glass rounded-2xl shadow-xl overflow-hidden">
      <div class="p-6 border-b border-slate-800 flex justify-between items-center">
        <h2 class="text-lg font-bold text-slate-200">日別データ一覧（会員登録 ＆ 実利用推移）</h2>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-900/60 text-slate-400 text-xs uppercase tracking-wider border-b border-slate-800">
              <th class="py-3 px-4">日付</th>
              <th class="py-3 px-4 text-right">新規登録</th>
              <th class="py-3 px-4 text-right">累計会員</th>
              <th class="py-3 px-4 text-right">GA4観測利用者</th>
              <th class="py-3 px-4 text-right">GA4セッション</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows}
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <script>
const fetchWithDeadline = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
    const dashboard = ${dashboardData};
    ${fs.readFileSync(path.join(rootDir, "scripts/dashboard-ui.js"), "utf8")}
    function renderRetentionComparison(data) {
      const labels={active:'アクティブ',churn_candidate:'離脱候補',new:'新規・初回7日未満',legacy_unmeasured:'旧版・初回未計測',unmeasured:'未計測',observation_insufficient:'観測不足',consent_denied:'同意拒否',consent_unknown:'同意不明'};
      const counts=Object.entries(labels).map(([key,label])=>'<div class="rounded bg-slate-900 p-2 text-sm">'+label+': <b>'+(data.classificationCounts[key]||0)+'</b></div>').join('');
      const candidates=data.candidates.map((f,i)=>'<li>'+(i+1)+'. '+f.label+' <strong>+'+f.differencePp+' pp</strong>（'+f.active.users+'/'+f.active.denominator+' 対 '+f.churn_candidate.users+'/'+f.churn_candidate.denominator+'）</li>').join('')||'<li>比較可能な両群の分母と利用記録が必要です。差を確認できないことは、離脱がない・案内改善が不要という意味ではありません。</li>';
      const rows=data.features.map(f=>'<tr class="border-b border-slate-800"><td class="py-2 pr-3">'+f.label+'</td><td class="py-2">'+f.active.users+' / '+f.active.denominator+' ('+(f.active.rate===null?'—':f.active.rate+'%')+')<div class="h-2 rounded bg-slate-700"><div class="h-2 rounded bg-emerald-400" style="width:'+(f.active.rate||0)+'%"></div></div></td><td class="py-2">'+f.churn_candidate.users+' / '+f.churn_candidate.denominator+' ('+(f.churn_candidate.rate===null?'—':f.churn_candidate.rate+'%')+')<div class="h-2 rounded bg-slate-700"><div class="h-2 rounded bg-amber-400" style="width:'+(f.churn_candidate.rate||0)+'%"></div></div></td><td class="py-2 text-right">'+(f.differencePp===null?'—':(f.differencePp>0?'+':'')+f.differencePp+' pp')+'</td></tr>').join('');
      return '<div class="grid grid-cols-2 md:grid-cols-4 gap-2">'+counts+'</div><p class="text-xs text-amber-300">初回実利用から7日経過し、日別観測と機能対応がそろった会員のみ比較。各群20人未満は参考値。通信だけでアクティブとは判定しません。</p><h3 class="font-semibold">案内強化候補</h3><ol class="list-none space-y-1">'+candidates+'</ol><div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr><th class="text-left">機能</th><th class="text-left">アクティブの初回7日</th><th class="text-left">離脱候補の初回7日</th><th class="text-right">差</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
    }
    document.getElementById('analysisExport')?.addEventListener('click',async event=>{event.preventDefault();const link=event.currentTarget;try{const response=await fetchWithDeadline('/usage-analysis.json',{headers:{'X-CSRF-Token':link.dataset.csrf}});if(!response.ok)throw new Error('JSONを取得できません');const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='member-usage-analysis.json';a.click();URL.revokeObjectURL(url);}catch(error){document.getElementById('featureRefreshStatus').textContent=error.message;}});
    ${canPublish ? `fetchWithDeadline('/feature-usage', { headers: { 'X-CSRF-Token': '__CSRF_TOKEN__' } })
      .then(response => response.ok ? response.json() : Promise.reject())
      .then(stats => {
        document.getElementById('featureWeek').textContent = stats.week;
        document.getElementById('featureTotal').textContent = String(stats.totalMembers);
        document.getElementById('featureCoverageTotal').textContent = String(stats.totalMembers);
        document.getElementById('featureReporting').textContent = String(stats.reporting);
        document.getElementById('consentGranted').textContent = String(stats.consentCounts.granted);
        document.getElementById('consentDenied').textContent = String(stats.consentCounts.denied);
        document.getElementById('consentUnknown').textContent = String(stats.consentCounts.unknown);
        document.getElementById('consentReporting').textContent = String(stats.reporting);
        const consentRows = document.getElementById('consentByVersionRows');
        consentRows.replaceChildren();
        for (const item of stats.consentByVersion ?? []) {
          const row = document.createElement('tr');
          row.className = 'border-b border-slate-800';
          const values = [item.version, String(item.members) + '人', String(item.granted) + '人', String(item.denied) + '人', String(item.unknown) + '人', item.cooperationRate === null ? '—' : String(item.cooperationRate) + '%'];
          for (const value of values) {
            const cell = document.createElement('td');
            cell.className = 'py-2 text-right';
            cell.textContent = value;
            row.appendChild(cell);
          }
          consentRows.appendChild(row);
        }
        const rows = document.getElementById('featureUsageRows');
        rows.replaceChildren();
        for (const feature of stats.rows) {
          const row = document.createElement('tr');
          row.className = 'border-b border-slate-800';
          for (const value of [feature.label, feature.reporting ? String(feature.users) + '人' : '不明', feature.reporting ? String(feature.percent) + '%' : '—', feature.reporting ? (Math.round(feature.users / feature.reporting * 1000) / 10) + '%' : '—', String(feature.reporting) + '人']) {
            const cell = document.createElement('td');
            cell.className = 'py-2';
            cell.textContent = value;
            row.appendChild(cell);
          }
          rows.appendChild(row);
        }
        renderUsageStates(stats);
        dashboard.usageStates = stats.memberUsageStates;
        dashboard.times = stats.memberOpenTimes;
        dashboard.versions = stats.memberVersions;
        dashboard.total = stats.totalMembers;
        renderDashboard();
        if(stats.comparison)document.getElementById('retentionComparison').innerHTML=renderRetentionComparison(stats.comparison);
      }).catch(() => { document.getElementById('featureRefreshStatus').textContent = '最新の利用情報を取得できませんでした。表示中の人数は前回の集計です。「最新状態に更新」で再確認してください。'; });` : ''}
    const refreshDashboardBtn = document.getElementById('refreshDashboardBtn');
    if (refreshDashboardBtn) {
      refreshDashboardBtn.addEventListener('click', async () => {
        if (window.location.protocol === 'file:') {
          alert('静的ファイルを開いています。最新データを再集計するには「my/会員数推移.bat」を実行してください。');
          return;
        }
        const icon = document.getElementById('refreshIcon');
        const text = document.getElementById('refreshText');
        refreshDashboardBtn.disabled = true;
        refreshDashboardBtn.classList.add('opacity-60', 'cursor-not-allowed');
        if (icon) icon.classList.add('inline-block', 'animate-spin');
        if (text) text.textContent = 'データ再集計中…';
        try {
          const response = await fetchWithDeadline('/refresh-data', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': '__CSRF_TOKEN__' },
          }, 90_000);
          if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error || 'HTTP ' + response.status);
          }
          const result = await response.json();
          window.recordVercelStorageRefresh(result.storage, result.cpu);
          location.reload();
        } catch (error) {
          alert('最新データの取得に失敗しました。サーバーが停止している場合は「my/会員数推移.bat」を再実行してください。 (' + error.message + ')');
          refreshDashboardBtn.disabled = false;
          refreshDashboardBtn.classList.remove('opacity-60', 'cursor-not-allowed');
          if (icon) icon.classList.remove('animate-spin');
          if (text) text.textContent = '最新状態に更新';
        }
      });
    }
    const announcementForm = document.getElementById('announcementForm');
    const audienceConditions = document.getElementById('audienceConditions');
    const addAudienceCondition = document.getElementById('addAudienceCondition');
    const firstAudienceCondition = audienceConditions?.firstElementChild;
    function updateAudienceCondition(row) {
      const audienceSelect = row.querySelector('[name=audience]');
      const memberNumberInput = row.querySelector('[name=memberNumber]');
      const featureNameInput = row.querySelector('[name=featureName]');
      const isMember = audienceSelect.value === 'member';
      memberNumberInput.hidden = !isMember;
      memberNumberInput.required = isMember;
      if (!isMember) memberNumberInput.value = '';
      const isSpecificFeature = audienceSelect.value === 'feature_week_used' || audienceSelect.value === 'feature_week_unused';
      featureNameInput.hidden = !isSpecificFeature;
      featureNameInput.required = isSpecificFeature;
      if (!isSpecificFeature) featureNameInput.value = '';
    }
    function bindAudienceCondition(row) {
      const select = row.querySelector('[name=audience]');
      select.setAttribute('aria-label', '宛先の条件');
      select.addEventListener('change', () => updateAudienceCondition(row));
      updateAudienceCondition(row);
    }
    if (firstAudienceCondition) bindAudienceCondition(firstAudienceCondition);
    addAudienceCondition?.addEventListener('click', () => {
      const row = firstAudienceCondition.cloneNode(true);
      row.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
      row.querySelector('[name=audience]').value = 'all';
      row.querySelector('[name=audienceMatch]').value = 'include';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'この条件を削除';
      remove.className = 'rounded border border-slate-500 px-3 py-1 text-sm';
      remove.addEventListener('click', () => {
        row.remove();
        addAudienceCondition.disabled = false;
        addAudienceCondition.focus();
      });
      row.append(remove);
      audienceConditions.append(row);
      bindAudienceCondition(row);
      row.querySelector('[name=audience]').focus();
      addAudienceCondition.disabled = audienceConditions.childElementCount >= ${maxAudienceConditions};
    });
    const audienceLabels = {
      all: '全会員', veteran: '古参会員（番号10000〜10049）', newcomer: '新規会員（番号10100以降）',
      feature_active: '使った機能が分かる（今週の利用あり）', feature_inactive: '機能名の記録なし（実利用は不明）',
      iphone_week_unused: '今週、iPhone送受信なし（利用分析に同意済み）',
      postponed: '保留（今は決めない）', not_presented: '協力の案内前',
      unanswered: '案内済み・未回答', disabled: '利用情報の送信がオフ',
    };
    const featureLabels = ${JSON.stringify(FEATURE_LABELS)};
    function audienceText(segment) {
      if (segment.startsWith('${audiencePrefix}')) return segment.slice(${audiencePrefix.length}).split(',')
        .map(term => audienceText(term.slice(1)) + (term[0] === '-' ? ' を除く' : ''))
        .join(' かつ ');
      if (audienceLabels[segment]) return audienceLabels[segment];
      if (segment.startsWith('member:')) return '会員番号 ' + segment.slice(7);
      if (segment.startsWith('feature_week_used:')) return '今週使用: ' + (featureLabels[segment.slice(18)] || segment.slice(18));
      if (segment.startsWith('feature_week_unused:')) return '今週未使用: ' + (featureLabels[segment.slice(20)] || segment.slice(20));
      return segment;
    }
    async function loadAnnouncementReads(announcement, cursor) {
      const query = new URLSearchParams({ id: announcement.id });
      if (cursor !== null) query.set('cursor', cursor);
      const response = await fetchWithDeadline('/announcement-reads?' + query, { headers: { 'X-CSRF-Token': '__CSRF_TOKEN__' } });
      if (!response.ok) throw new Error('既読情報を取得できませんでした');
      return response.json();
    }

    function addAnnouncementReads(card, heading, announcement, loadCount) {
      if (announcement.individualAudience || announcement.segment.startsWith('member:') || !/^[\\da-f]{8}-(?:[\\da-f]{4}-){3}[\\da-f]{12}$/.test(announcement.id)) return;
      const count = document.createElement('p');
      count.className = 'mt-1 text-sm text-emerald-300';
      const rows = document.createElement('ul');
      rows.className = 'mt-2 text-sm';
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'mt-2 rounded border border-slate-600 px-2 py-1 text-sm';
      const updateCount = async () => {
        count.textContent = '既読を集計中…';
        try {
          const result = await loadAnnouncementReads(announcement, null);
          count.textContent = '既読確認 ' + result.count + '人（個人別記録は直近90日）';
        } catch (error) { count.textContent = error.message; }
      };
      let cursor = '';
      more.textContent = '既読明細を表示';
      more.addEventListener('click', async () => {
        more.disabled = true;
        try {
          const page = await loadAnnouncementReads(announcement, cursor);
          for (const item of page.entries) {
            const row = document.createElement('li');
            row.textContent = '#' + item.generalNumber + ' · ' + new Date(item.displayedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) + ' JST';
            rows.append(row);
          }
          if (!rows.children.length) rows.textContent = '確認できた既読報告はありません';
          cursor = page.next;
          more.hidden = !cursor;
          more.textContent = '次の25件';
        } catch (error) { more.textContent = error.message + '（再試行）'; }
        finally { more.disabled = false; }
      });
      heading.append(count);
      card.append(rows, more);
      if (loadCount) void updateCount();
      else card.addEventListener('toggle', () => { if (card.open && !count.textContent) void updateCount(); });
    }

    async function loadAnnouncementHistory() {
      const container = document.getElementById('announcementHistory');
      const status = document.getElementById('announcementHistoryStatus');
      if (!container) return;
      status.textContent = '読み込み中…';
      try {
        const response = await fetchWithDeadline('/announcement-history', { headers: { 'X-CSRF-Token': '__CSRF_TOKEN__' } });
        if (!response.ok) throw new Error('一覧を取得できませんでした');
        const announcements = await response.json();
        container.replaceChildren();
        for (const announcement of announcements) {
          const card = document.createElement('details');
          card.className = 'rounded-lg border border-slate-700 bg-slate-900/60 p-4';
          const heading = document.createElement('summary');
          heading.className = 'cursor-pointer font-semibold';
          heading.textContent = announcement.title;
          const meta = document.createElement('p');
          meta.className = 'mt-2 text-sm text-slate-400';
          const created = new Date(announcement.createdAt);
          meta.textContent = (Number.isNaN(created.getTime()) ? announcement.createdAt : created.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })) + ' · 宛先: ' + audienceText(announcement.segment) + (announcement.active === false ? ' · 配信停止中' : announcement.expiresAt <= new Date().toISOString() ? ' · 配信期限切れ' : ' · 配信中');
          const body = document.createElement('pre');
          body.className = 'mt-3 whitespace-pre-wrap break-words font-sans text-sm';
          body.textContent = announcement.body;
          const count = document.createElement('p');
          count.className = 'mt-1 text-sm text-slate-300';
          const estimate = announcement.audienceEstimate || announcement.currentAudience;
          const basis = announcement.audienceEstimate ? '投稿時に参照した' : 'ダッシュボード取得時の';
          count.textContent = (estimate
            ? basis + (estimate.reported ? '利用報告で該当 ' : '会員データで対象 ') + estimate.count + '人（' + new Date(estimate.checkedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) + ' JST）'
            : '対象人数は集計できません') + ' · 実受信件数は未計測';
          heading.append(meta, count);
          card.append(heading, body);
          addAnnouncementReads(card, heading, announcement, container.children.length < 10);
          if (announcement.active === true && announcement.expiresAt > new Date().toISOString()) {
            const stop = document.createElement('button');
            stop.type = 'button';
            stop.className = 'mt-3 rounded-lg border border-rose-500 px-3 py-2 text-sm text-rose-300';
            stop.textContent = '配信を停止';
            stop.addEventListener('click', async () => {
              if (!confirm('「' + announcement.title + '」の配信を停止しますか？ すでに受信した会員のお便りは残ります。')) return;
              stop.disabled = true;
              try {
                const response = await fetchWithDeadline('/announcement-stop', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': '__CSRF_TOKEN__' }, body: JSON.stringify({ id: announcement.id }) });
                if (!response.ok) {
                  const result = await response.json();
                  throw new Error(result.error || '配信停止に失敗しました');
                }
                await loadAnnouncementHistory();
              } catch (error) { status.textContent = error.message; stop.disabled = false; }
            });
            card.appendChild(stop);
          }
          container.appendChild(card);
        }
        status.textContent = announcements.length ? announcements.length + '件（新しい順。タイトルを押すと本文を表示）' : '送信したお便りはありません。';
      } catch (error) { status.textContent = error.message; }
    }
    document.getElementById('refreshAnnouncementHistory')?.addEventListener('click', loadAnnouncementHistory);
    buttons.announcements?.addEventListener('click', loadAnnouncementHistory, { once: true });
    if (announcementForm) announcementForm.addEventListener('submit', async event => {
      event.preventDefault();
      const button = announcementForm.querySelector('button');
      const status = document.getElementById('publishStatus');
      button.disabled = true;
      status.textContent = '投稿中…';
      try {
        const fields = new FormData(announcementForm);
        const conditions = [...audienceConditions.children].map(row => ({
          audience: row.querySelector('[name=audience]').value,
          exclude: row.querySelector('[name=audienceMatch]').value === 'exclude',
          memberNumber: row.querySelector('[name=memberNumber]').value,
          featureName: row.querySelector('[name=featureName]').value,
        }));
        const response = await fetchWithDeadline('/announcements', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': '__CSRF_TOKEN__' }, body: JSON.stringify({ title: fields.get('title'), body: fields.get('body'), conditions }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || '投稿に失敗しました');
        status.textContent = '投稿しました。ID: ' + result.id;
        announcementForm.reset();
        [...audienceConditions.children].slice(1).forEach(row => row.remove());
        addAudienceCondition.disabled = false;
        updateAudienceCondition(firstAudienceCondition);
        await loadAnnouncementHistory();
      } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    });
    const dates = ${datesJson};

    // 1. Member Growth Chart
    new Chart(document.getElementById('memberChart').getContext('2d'), {
      type: 'bar',
      data: {
        labels: dates,
        datasets: [
          {
            label: '累計会員数',
            type: 'line',
            data: ${memberCumulativeJson},
            borderColor: '#34d399',
            backgroundColor: 'rgba(52, 211, 153, 0.1)',
            fill: true,
            tension: 0.35,
            yAxisID: 'y1',
            pointRadius: 3,
          },
          {
            label: '新規登録数',
            data: ${memberCountsJson},
            backgroundColor: '#818cf8',
            borderRadius: 5,
            yAxisID: 'y',
          }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8' } },
          y: { type: 'linear', position: 'left', grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#818cf8' }, title: { display: true, text: '新規', color: '#818cf8' } },
          y1: { type: 'linear', position: 'right', grid: { drawOnChartArea: false }, ticks: { color: '#34d399' }, title: { display: true, text: '累計', color: '#34d399' } }
        },
        plugins: { legend: { labels: { color: '#e2e8f0' } } }
      }
    });

    // 2. DAU & Sessions Chart
    new Chart(document.getElementById('dauChart').getContext('2d'), {
      type: 'line',
      data: {
        labels: dates,
        datasets: [
          {
            label: 'GA4観測利用者数',
            data: ${dauJson},
            borderColor: '#38bdf8',
            backgroundColor: 'rgba(56, 189, 248, 0.15)',
            fill: true,
            tension: 0.35,
            pointRadius: 4,
            yAxisID: 'y',
          },
          {
            label: 'GA4セッション数',
            data: ${sessionsJson},
            borderColor: '#a78bfa',
            borderDash: [4, 4],
            fill: false,
            tension: 0.35,
            pointRadius: 3,
            yAxisID: 'y1',
          }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8' } },
          y: { type: 'linear', position: 'left', grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#38bdf8' }, title: { display: true, text: '利用者数 (人)', color: '#38bdf8' } },
          y1: { type: 'linear', position: 'right', grid: { drawOnChartArea: false }, ticks: { color: '#a78bfa' }, title: { display: true, text: 'セッション数 (回)', color: '#a78bfa' } }
        },
        plugins: { legend: { labels: { color: '#e2e8f0' } } }
      }
    });

    // 3. Events Chart
    new Chart(document.getElementById('eventChart').getContext('2d'), {
      type: 'bar',
      data: {
        labels: ${eventLabels},
        datasets: [{
          label: '受信件数',
          data: ${eventCounts},
          backgroundColor: '#f59e0b',
          borderRadius: 6
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        indexAxis: 'y',
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8' } },
          y: { grid: { display: false }, ticks: { color: '#cbd5e1' } }
        },
        plugins: { legend: { display: false } }
      }
    });

    // 4. Features Chart
    if (document.getElementById('featureChart')) new Chart(document.getElementById('featureChart').getContext('2d'), {
      type: 'bar',
      data: {
        labels: ${featureLabels},
        datasets: [{
          label: '受信件数',
          data: ${featureCounts},
          backgroundColor: '#ec4899',
          borderRadius: 6
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        indexAxis: 'y',
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8' } },
          y: { grid: { display: false }, ticks: { color: '#cbd5e1' } }
        },
        plugins: { legend: { display: false } }
      }
    });
  </script>
</body>
</html>`;
}

async function collectStats(environment = 'production', canPublish = true) { return withNetworkBudget(45_000,()=>collectStatsData(environment,canPublish)); }
async function collectStatsData(environment, canPublish) {
  const [dbToken, gaAuth] = await Promise.all([
    getAccessToken('https://www.googleapis.com/auth/datastore'),
    environment === 'production' ? getAccessToken('https://www.googleapis.com/auth/analytics.readonly').then(token=>({token})).catch(()=>({token:null,error:'GA4 authentication or network request failed'})) : null
  ]);
  const gaToken=gaAuth?.token??null;

  const [members,history, localReports, gaData] = await Promise.all([
    fetchFirestoreMembers(dbToken, environment),
    fetchFirestoreUsageHistory(dbToken,environment),
    fetchFirestoreUsageHistory(dbToken, environment, 'local_usage_reports').catch(() => null),
    (environment === 'production' && gaToken ? fetchGa4Data(gaToken) : Promise.resolve({ dauData: null, eventData: null, featData: null, weeklyFeatureData:null, weeklyFeatureError:environment==='development'?'GA4 is not queried for the development environment':gaAuth?.error??'GA4 authentication was unavailable' })).catch(() => {
      console.warn('GA4 request failed; weekly data will be marked unavailable.');
      return { dauData: null, eventData: null, featData: null, weeklyFeatureData:null, weeklyFeatureError:'GA4 request failed due to network or API response error' };
    })
  ]);

  members.sort((a, b) => a.generalNumber - b.generalNumber);

  const daysOfWeek = ['日', '月', '火', '水', '木', '金', '土'];
  const dailyMembers = {};
  for (const m of members) {
    const d = new Date(m.registeredAt);
    const jstDate = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replace(/\//g, '-');
    if (!dailyMembers[jstDate]) {
      const jstDateObj = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Tokyo' }));
      dailyMembers[jstDate] = { count: 0, dayOfWeek: daysOfWeek[jstDateObj.getDay()] };
    }
    dailyMembers[jstDate].count++;
  }

  // Parse GA4 DAU
  const gaDauMap = {};
  if (gaData.dauData?.rows) {
    for (const r of gaData.dauData.rows) {
      const rawDate = r.dimensionValues[0].value; // YYYYMMDD
      const formattedDate = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
      gaDauMap[formattedDate] = {
        activeUsers: parseInt(r.metricValues[0].value, 10),
        sessions: parseInt(r.metricValues[1].value, 10)
      };
    }
  }

  // Merge dates
  const allDatesSet = new Set([...Object.keys(dailyMembers), ...Object.keys(gaDauMap)]);
  const sortedDates = Array.from(allDatesSet).sort();

  let cumulative = 0;
  const combinedStats = sortedDates.map(date => {
    const mCount = dailyMembers[date]?.count ?? 0;
    cumulative += mCount;
    const dateObj = new Date(`${date}T00:00:00+09:00`);
    const dayOfWeek = daysOfWeek[dateObj.getDay()];
    const ga = gaDauMap[date] ?? { activeUsers: null, sessions: null };
    return {
      date,
      memberCount: mCount,
      memberCumulative: cumulative,
      dayOfWeek,
      activeUsers: ga.activeUsers,
      sessions: ga.sessions
    };
  });

  const totalMembers = members.length;
  const survival = survivalStats(members);
  const featureStats = featureUsageStats(members, isoWeek(), history);
  const comparison=buildUsageComparison(members,history,new Date(),analysisKey());
  const latestGaDate = Object.keys(gaDauMap).sort().at(-1);
  featureStats.gaObservation = latestGaDate ? {date:latestGaDate,users:gaDauMap[latestGaDate].activeUsers} : null;
  featureStats.localReports = localReports;
  featureStats.webUsage = gaData.webUsage ?? null;
  featureStats.webAccess = gaData.webAccess ?? null;
  const ga4WeeklyFeatures=weeklyGaFeatureRows(gaData.weeklyFeatureData);
  const exportedRecords=pseudonymizedMemberRecords(members,comparison);
  const exportedComparison={...comparison,records:exportedRecords};
  const usageAnalysisPath=writeUsageAnalysis(exportedComparison,environment,{dataSources:{firestore:{status:'read',memberCount:members.length,historyReportCount:history.length},ga4:{status:gaData.weeklyFeatureData?'read':'unavailable',propertyId,timezone:'GA4 property reporting timezone; member analysis timestamps and periods are UTC',weeklyFeatureError:gaData.weeklyFeatureError??null,weeklyFeatureRows:ga4WeeklyFeatures.length,joinToMemberRecords:false}},ga4WeeklyFeatures});
  const latestNumber = members.length > 0 ? members[members.length - 1].generalNumber : 10000;

  const now = new Date();
  const todayStr = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).replace(/\//g, '-');
  const yesterday = new Date(now.getTime() - 86400000);
  const yesterdayStr = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(yesterday).replace(/\//g, '-');

  const todayNew = dailyMembers[todayStr]?.count ?? 0;
  const yesterdayNew = dailyMembers[yesterdayStr]?.count ?? 0;

  const nowJst = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).format(now);

  // Friendly event names
  const friendlyEventNames = {
    'app_started': 'アプリ起動',
    'usage_snapshot': '付箋枚数スナップショット',
    'note_created': '付箋の新規作成',
    'first_note_saved': '最初の保存完了',
    'feature_used': '機能操作 (feature_used)',
    'weekly_feature_usage': '週次機能利用レポート',
    'weekly_usage_complete': '週次利用集計完了',
    'store_click': 'ストア案内クリック',
    'donation_cta_click': '寄付CTAクリック',
    'note_create_failed': '作成エラー',
  };

  const gaEvents = (gaData.eventData?.rows || [])
    .filter(r => !['page_view', 'session_start', 'first_visit', 'user_engagement', 'scroll', 'click'].includes(r.dimensionValues[0].value))
    .slice(0, 8)
    .map(r => ({
      name: friendlyEventNames[r.dimensionValues[0].value] || r.dimensionValues[0].value,
      count: parseInt(r.metricValues[0].value, 10),
      users: parseInt(r.metricValues[1].value, 10)
    }));

  const friendlyFeatureNames = {
    'note_created': '付箋の作成',
    'tag_add': 'タグ追加',
    'alarm_set': 'アラーム設定',
    'iphone_send': 'iPhone送信',
    'iphone_receive': 'iPhone受信',
    'search_open': '検索画面オープン',
    'note_duplicate': '付箋の複製',
    'note_archive': '付箋の整理/アーカイブ',
    'launcher_store': 'クイックランチャーへしまう',
    'note_edited': '本文編集',
    'outline_toggle': '見出し折りたたみ',
    'image_attach': '画像添付',
  };

  const gaFeatures = (gaData.featData?.rows || [])
    .filter(r => r.dimensionValues[0].value && r.dimensionValues[0].value !== '(not set)')
    .map(r => ({
      name: friendlyFeatureNames[r.dimensionValues[0].value] || r.dimensionValues[0].value,
      count: parseInt(r.metricValues[0].value, 10),
      users: parseInt(r.metricValues[1].value, 10)
    }));

  const [installedStoreVersion, releaseInventory] = await Promise.all([readInstalledStoreVersion(), readSharedReleaseInventory()]);

  // Write static HTML
  const outDir = path.resolve(rootDir, 'my');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const htmlPath = path.resolve(outDir, environment === 'development' ? 'member_stats.development.html' : 'member_stats.html');
  const staticHtml = generateHtml(combinedStats, totalMembers, latestNumber, todayNew, yesterdayNew, gaEvents, gaFeatures, nowJst, survival, false, environment, featureStats,comparison, installedStoreVersion, releaseInventory);
  fs.writeFileSync(htmlPath, staticHtml, 'utf8');

  const html = canPublish ? generateHtml(combinedStats, totalMembers, latestNumber, todayNew, yesterdayNew, gaEvents, gaFeatures, nowJst, survival, true, environment, featureStats,comparison, installedStoreVersion, releaseInventory) : staticHtml;

  return {
    html,
    dbToken,
    members,
    combinedStats,
    totalMembers,
    latestNumber,
    todayNew,
    yesterdayNew,
    nowJst,
    htmlPath
    , usageAnalysisPath
  };
}

async function main() {
  if (process.argv.length === 3 && process.argv[2] === '--prune-announcement-reads') {
    const deleted = await withNetworkBudget(120_000, async () => {
      const token = await getAccessToken('https://www.googleapis.com/auth/datastore');
      return pruneAnnouncementReads(token);
    });
    console.log(`期限切れの既読を削除: ${deleted}件`);
    return;
  }
  const { environment, open, analysisOnly } = parseOptions(process.argv.slice(2));
  if (analysisOnly) { console.log(`分析JSON: ${await collectUsageAnalysis(environment)}`); return; }
  const stats = await collectStats(environment, open);

  console.log(`対象環境: ${environment}`);
  if (open) {
    console.log(`Updated: ${stats.htmlPath}`);
    await serveDashboard(stats.html, stats.dbToken, true, new Set(stats.members.map(m => m.generalNumber)), environment, () => collectStats(environment, true), undefined, stats.members);
  } else {
    console.log(`総会員数: ${stats.totalMembers}人 (最新番号: #${stats.latestNumber})`);
    console.log(`本日新規: +${stats.todayNew}人 / 昨日新規: +${stats.yesterdayNew}人`);
    console.log(`更新日時: ${stats.nowJst} JST`);
    console.table(stats.combinedStats.slice(-7));
    console.log(`詳細HTML: ${stats.htmlPath}`);
  }
}

export { estimateAudience, webUsageRows, collectStats, collectUsageAnalysis, survivalStats, featureUsageStats, isoWeek, publishAnnouncement, stopAnnouncement, pruneAnnouncementReads, serveDashboard, generateHtml, fetchFirestoreMembers, fetchFirestoreUsageHistory, fetchFirestoreAnnouncements, parseOptions, writeUsageAnalysis, weeklyGaFeatureRows };

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch(err => {
    console.error('Execution error:', err);
    process.exit(1);
  });
}
