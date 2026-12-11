let memberPage = 0;
const container = document.querySelector('.max-w-6xl');
const nav = document.createElement('nav');
nav.className = 'flex flex-wrap gap-2 sticky top-0 z-10 bg-slate-950 py-3';
nav.setAttribute('aria-label', 'ダッシュボードの表示');
const groups = { overview: [], members: [], features: [], announcements: [], resources: [], releases: [] };
for (const section of [...container.children].slice(1)) {
  const heading = section.querySelector('h2')?.textContent ?? '';
  const group = section.dataset.dashboardGroup ?? (section.id === 'membersPanel' ? 'members' : heading.includes('お便り') ? 'announcements' : heading.includes('機能別') || heading.includes('アクション') || heading.includes('GA4の機能') ? 'features' : 'overview');
  groups[group].push(section);
}
const buttons = {};
function showTab(group) {
  for (const [key, sections] of Object.entries(groups)) {
    for (const section of sections) section.hidden = key !== group;
    buttons[key]?.setAttribute('aria-pressed', String(key === group));
    if (buttons[key]) buttons[key].style.background = key === group ? '#4338ca' : '#161b2c';
  }
}
for (const [key, label] of Object.entries({ overview: '概要', members: '会員一覧', features: '機能利用', announcements: 'お便り', resources: 'リソース確認', releases: 'リリース構成' })) {
  if (!groups[key].length) continue;
  const button = document.createElement('button');
  button.textContent = label;
  button.className = 'rounded-lg px-5 py-2 font-semibold';
  button.onclick = () => showTab(key);
  buttons[key] = button;
  nav.appendChild(button);
}
container.insertBefore(nav, container.children[1]);
const versionFilter = document.getElementById('versionFilter');
function inWeek(member) {
  const start = new Date(dashboard.day + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - 6);
  return member.lastSeenAt && member.lastSeenAt >= start.toISOString().slice(0, 10) && member.lastSeenAt <= dashboard.day;
}
const noteRows = document.getElementById('memberRows');
const noteHeaders = { 'X-CSRF-Token': noteRows.dataset.token };
let memberNotes = null;
let noteLoadFailed = false;

function memberNoteCell(number) {
  const cell = document.createElement('td');
  cell.className = 'py-2';
  if (!memberNotes) {
    cell.textContent = noteLoadFailed ? '読み込み失敗' : '読込中…';
    return cell;
  }
  const form = document.createElement('form');
  form.className = 'flex flex-wrap items-center gap-2';
  const input = document.createElement('input');
  input.className = 'w-32 rounded border border-slate-600 bg-slate-900 px-2 py-1 text-slate-100';
  input.setAttribute('aria-label', '#' + number + 'の会員メモ');
  input.placeholder = '自分の端末など';
  input.maxLength = 120;
  input.value = memberNotes[number] ?? '';
  const save = document.createElement('button');
  save.className = 'rounded border border-slate-600 px-2 py-1';
  save.textContent = '保存';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    save.disabled = input.disabled = true;
    try {
      const response = await fetchWithDeadline('/member-notes', {
        method: 'POST', headers: { ...noteHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ number, note: input.value }),
      });
      if (!response.ok) throw new Error();
      const { note } = await response.json();
      memberNotes[number] = input.value = note;
      status.textContent = '保存済み';
    } catch {
      status.textContent = '保存できませんでした';
    } finally {
      save.disabled = input.disabled = false;
    }
  });
  form.append(input, save, status);
  cell.append(form);
  return cell;
}

async function loadMemberNotes() {
  try {
    const response = await fetchWithDeadline('/member-notes', { headers: noteHeaders });
    if (!response.ok) throw new Error();
    memberNotes = await response.json();
  } catch { noteLoadFailed = true; }
  renderMembers();
}

function renderMembers() {
  const usageStates = new Map((dashboard.usageStates ?? []).map(m => [m.number, m]));
  const selectedState = document.getElementById('usageStateFilter').value;
  const times = new Map(dashboard.times.map(m => [m.number, m.minutes]));
  const search = document.getElementById('memberSearch').value.trim().replace(/^#/, '');
  const activity = document.getElementById('activityFilter').value;
  const sort = document.getElementById('memberSort').value;
  const members = dashboard.versions.filter(m => String(m.number).includes(search) && (selectedState === 'all' || usageStates.get(m.number)?.state === selectedState) && (versionFilter.value === 'all' || (m.version ?? 'unknown') === versionFilter.value) && (activity === 'all' || (activity === 'week' ? inWeek(m) : activity === 'unknown' ? !m.lastSeenAt || m.lastSeenAt > dashboard.day : m.lastSeenAt && m.lastSeenAt <= dashboard.day && !inWeek(m))));
  members.sort((a,b) => sort === 'recent' ? (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? '') || a.number-b.number : sort === 'minutes' ? (times.get(b.number) ?? -1)-(times.get(a.number) ?? -1) || a.number-b.number : a.number-b.number);
  memberPage = Math.min(memberPage, Math.max(0, Math.ceil(members.length / 25)-1));
  const rows = document.getElementById('memberRows');
  rows.replaceChildren();
  for (const member of members.slice(memberPage*25, memberPage*25+25)) {
    const row = document.createElement('tr');
    row.className = 'border-b border-slate-800';
    const minutes = times.get(member.number);
    for (const value of ['#'+member.number+'　★ × '+(Number.isSafeInteger(member.partnerStars)&&member.partnerStars>=0?member.partnerStars:0), member.version ?? '5.5.0以前と推定', member.lastSeenAt ?? '日本日付未確認', minutes === undefined ? '未集計' : Math.floor(minutes/60)+'時間'+minutes%60+'分', usageStates.get(member.number)?.label ?? '情報がなく、まだ分からない']) {
      const cell = document.createElement('td'); cell.className = 'py-3 pr-4'; cell.textContent = value; row.appendChild(cell);
    }
    row.appendChild(memberNoteCell(member.number));
    rows.appendChild(row);
  }
  if (!members.length) { const row = rows.insertRow(); const cell = row.insertCell(); cell.colSpan = 6; cell.textContent = '該当する会員はいません'; }
  document.getElementById('memberPageStatus').textContent = members.length ? (memberPage*25+1)+'〜'+Math.min(members.length,memberPage*25+25)+'件 / '+members.length+'人' : '0人';
  document.getElementById('memberPrev').disabled = memberPage === 0;
  document.getElementById('memberNext').disabled = (memberPage+1)*25 >= members.length;
}
function renderDashboard() {
  const counts = new Map();
  for (const member of dashboard.versions) { const version = member.version ?? 'unknown'; counts.set(version, (counts.get(version) ?? 0)+1); }
  const selection = versionFilter.value;
  versionFilter.replaceChildren(new Option('すべての版','all'));
  const cards = document.getElementById('versionCards'); cards.replaceChildren();
  const versions = [...counts.keys()].sort((a,b) => a === 'unknown' ? 1 : b === 'unknown' ? -1 : b.localeCompare(a, undefined, { numeric: true }));
  for (const version of versions) {
    const label = version === 'unknown' ? '5.5.0以前と推定' : version;
    versionFilter.add(new Option(label,version));
    const card = document.createElement('button');
    card.className = 'text-left rounded-xl border border-slate-600 bg-slate-900 p-4';
    const title = document.createElement('div'); title.textContent = label; title.className = 'text-sm text-slate-300';
    const count = document.createElement('div'); count.textContent = counts.get(version)+'人'; count.className = 'text-2xl font-bold text-emerald-300';
    card.append(title,count); card.onclick = () => { versionFilter.value = version; document.getElementById('memberSearch').value = ''; document.getElementById('activityFilter').value = 'all'; document.getElementById('usageStateFilter').value = 'all'; memberPage = 0; renderMembers(); showTab('members'); }; cards.appendChild(card);
  }
  if (!versions.length) cards.textContent = '会員データはありません';
  if (counts.has(selection)) versionFilter.value = selection;
  const active = dashboard.versions.filter(inWeek);
  const updated = dashboard.target ? active.filter(m => m.version === dashboard.target).length : 0;
  const totalUpdated = dashboard.target ? counts.get(dashboard.target) ?? 0 : 0;
  document.getElementById('updateRate').textContent = '最大報告版 '+(dashboard.target ?? '未報告')+'：全会員 '+totalUpdated+' / '+dashboard.total+'人（'+(dashboard.total ? Math.round(totalUpdated/dashboard.total*100) : 0)+'%）・過去7日の通信会員 '+updated+' / '+active.length+'人'+(active.length ? '（'+Math.round(updated/active.length*100)+'%）' : '（集計対象なし）');
  renderMembers();
}
for (const id of ['memberSearch','versionFilter','activityFilter','memberSort','usageStateFilter']) document.getElementById(id).addEventListener(id === 'memberSearch' ? 'input' : 'change', () => { memberPage = 0; renderMembers(); });
document.getElementById('memberPrev').onclick = () => { memberPage--; renderMembers(); };
document.getElementById('memberNext').onclick = () => { memberPage++; renderMembers(); };
renderDashboard(); showTab('overview');

function renderUsageStates(stats) {
  const cards = document.getElementById('usageStateCards');
  cards.replaceChildren();
  for (const state of stats.usageStates) {
    const card = document.createElement('button');
    card.type = 'button'; card.dataset.usageState = state.key;
    card.className = 'text-left rounded-xl border border-slate-600 bg-slate-900 p-4';
    const label = document.createElement('div'); label.className = 'text-sm '+state.color; label.textContent = state.label;
    const count = document.createElement('div'); count.className = 'text-2xl font-bold mt-1 '+state.color; count.textContent = state.count+'人';
    const description = document.createElement('p'); description.className = 'text-xs text-slate-400 mt-2'; description.textContent = state.description;
    card.append(label,count,description); cards.appendChild(card);
  }
  document.getElementById('featureEvidence').textContent = stats.reporting ? '届いた会員の情報について、機能ごとの使用・未使用を集計しています。全会員の使用状況を確定する値ではありません。' : '今週の利用情報はまだ届いていません。全会員が利用ゼロという意味ではありません。';
  document.getElementById('usageStateUpdated').textContent = '確認日時: '+new Date().toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' (JST)・人数を押すと会員一覧へ移動します。';
  document.getElementById('featureRefreshStatus').textContent = '';
}
document.getElementById('usageStateCards').addEventListener('click', event => {
  const button = event.target.closest('button[data-usage-state]');
  if (!button) return;
  document.getElementById('usageStateFilter').value = button.dataset.usageState;
  document.getElementById('memberSearch').value = '';
  document.getElementById('activityFilter').value = 'all'; versionFilter.value = 'all';
  memberPage = 0; renderMembers(); showTab('members');
});

const vercelUsageKey = 'member-dashboard.vercel-usage';
const formatVercelDate = date => new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short',
}).format(date);
const vercelMetrics = [
  { id: 'activeCpu', label: 'Fluid Active CPU', used: 310, limit: 240, unit: '分' },
  { id: 'deploymentStorage', label: 'Deployment Storage', used: 9.32, limit: 10, unit: 'GB' },
  { id: 'functionsStorage', label: 'Functions Storage', used: 4.98, limit: null, unit: 'GB' },
  { id: 'invocations', label: 'Functions 呼び出し', used: 196695, limit: 1000000, unit: '回' },
  { id: 'memory', label: 'Fluid Provisioned Memory', used: 34.4, limit: 360, unit: 'GB-時間' },
  { id: 'transfer', label: 'Fast Data Transfer', used: 5.32, limit: 100, unit: 'GB' },
  { id: 'originTransfer', label: 'Fast Origin Transfer', used: 190.75, limit: 10000, unit: 'MB' },
  { id: 'cdnRequests', label: 'CDN Requests', used: 249518, limit: 1000000, unit: '回' },
  { id: 'cdnCpu', label: 'CDN Request CPU Duration', used: 146, limit: null, unit: '秒' },
  { id: 'isrReads', label: 'ISR Reads', used: 4161, limit: null, unit: '単位' },
  { id: 'isrWrites', label: 'ISR Writes', used: 0, limit: null, unit: '単位' },
  { id: 'blobStorage', label: 'Blob Data Storage（月平均）', used: 132.99, limit: 1000000, unit: 'kB', requireComplete: true },
  { id: 'blobTransfer', label: 'Blob Data Transfer', used: 145.1, limit: 10000000, unit: 'kB' },
  { id: 'blobSimple', label: 'Blob Simple Operations', used: 10, limit: 10000, unit: '回' },
  { id: 'blobAdvanced', label: 'Blob Advanced Operations', used: 28, limit: 2000, unit: '回' },
  { id: 'runtimeReads', label: 'Runtime Cache Reads', limit: 1000000, unit: '単位' },
  { id: 'runtimeWrites', label: 'Runtime Cache Writes', limit: 200000, unit: '単位' },
  { id: 'imageTransforms', label: 'Image Transformations', limit: 5000, unit: '回' },
  { id: 'imageReads', label: 'Image Cache Reads', limit: 300000, unit: '単位' },
  { id: 'imageWrites', label: 'Image Cache Writes', limit: 100000, unit: '単位' },
  { id: 'globalReads', label: 'Global Config Reads', limit: 100000, unit: '回' },
  { id: 'globalWrites', label: 'Global Config Writes', limit: 100, unit: '回' },
  { id: 'speedInsights', label: 'Speed Insights Events', limit: 10000, unit: '件' },
  { id: 'webAnalytics', label: 'Web Analytics Events', limit: 50000, unit: '件' },
  { id: 'workflowEvents', label: 'Workflow Events', limit: 50000, unit: '件' },
  { id: 'workflowData', label: 'Workflow Data Written', limit: 1, unit: 'GB' },
  { id: 'connectTokens', label: 'Connect Token Requests', limit: 500, unit: '回' },
  { id: 'connectTriggers', label: 'Connect Triggers', limit: 1000, unit: '回' },
  { id: 'microfrontendRouting', label: 'Microfrontends Routing', limit: 50000, unit: '回' },
  { id: 'microfrontendProjects', label: 'Microfrontends Projects', limit: 2, unit: '件' },
  { id: 'ciCpu', label: 'Vercel CI CPU Minutes', limit: 200, unit: '分' },
  { id: 'flagOverrides', label: 'Flags Explorer Overrides', limit: 150, unit: '回' },
  { id: 'flagRequests', label: 'Flag Requests', limit: 10000, unit: '回' },
  { id: 'tracingSpans', label: 'Tracing Spans', limit: 1000000, unit: '単位' },
  { id: 'wafRateLimit', label: 'WAF Rate Limit Requests', limit: 1000000, unit: '回' },
  { id: 'aiGateway', label: 'AI Gateway 無料クレジット', limit: 5, unit: 'USD' },
  { id: 'serviceRequests', label: 'Functions Service Requests', limit: 1000000, unit: '回' },
  { id: 'sandboxCpu', label: 'Sandbox Active CPU', limit: 300, unit: '分' },
  { id: 'sandboxMemory', label: 'Sandbox Provisioned Memory', limit: 420, unit: 'GB-時間' },
  { id: 'sandboxCreations', label: 'Sandbox Creations', limit: 5000, unit: '回' },
  { id: 'sandboxTransfer', label: 'Sandbox Data Transfer', limit: 20, unit: 'GB' },
  { id: 'sandboxConcurrent', label: 'Concurrent Sandboxes（同時）', limit: 10, unit: '件' },
  { id: 'sandboxSnapshotStorage', label: 'Sandbox Snapshot Storage', limit: 15, unit: 'GB' },
  { id: 'driveStorage', label: 'Vercel Drive Storage（累計）', limit: 15, unit: 'GB' },
  { id: 'driveReads', label: 'Vercel Drive Reads', limit: 30, unit: 'GB' },
  { id: 'driveWrites', label: 'Vercel Drive Writes', limit: 30, unit: 'GB' },
  { id: 'daemonCpu', label: 'Daemons Active CPU', limit: 300, unit: '分' },
  { id: 'daemonMemory', label: 'Daemons Provisioned Memory', limit: 420, unit: 'GB-時間' },
  { id: 'registryStorage', label: 'Container Registry Image Storage', limit: 10, unit: 'GB' },
  { id: 'queueOperations', label: 'Queues API Operations', limit: 1000000, unit: '回' },
  { id: 'buildCpu', label: 'Build CPU Minutes', used: 1242, limit: null, unit: '分' },
];
const vercelUsageRows = document.getElementById('vercelUsageRows');
const numberFormat = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 });
const validUsage = value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
let savedVercelUsage = {};
let currentUsageIds = null;
try {
  const stored = JSON.parse(localStorage.getItem(vercelUsageKey));
  if (stored && typeof stored === 'object') savedVercelUsage = stored;
} catch { /* Show the dated initial values. */ }
function formatUsage(metric, value) {
  if (metric.unit === '分') return Math.floor(value / 60) + '時間' + numberFormat.format(value % 60) + '分';
  if (metric.unit === '秒') return Math.floor(value / 60) + '分' + numberFormat.format(value % 60) + '秒';
  if (metric.unit === 'MB' && value >= 1000) return numberFormat.format(value / 1000) + ' GB';
  if (metric.unit === 'kB' && value >= 1000000) return numberFormat.format(value / 1000000) + ' GB';
  if (metric.unit === 'kB' && value >= 1000) return numberFormat.format(value / 1000) + ' MB';
  return numberFormat.format(value) + ' ' + metric.unit;
}
const initialUsageDate = '2026-11-26';
const surgeThreshold = 0.25;
function getUsageChange(used, previous) {
  if (!validUsage(previous?.used)) return { text: '比較なし', surge: false };
  if (previous.used === 0) return { text: used === 0 ? '増減なし' : '0から増加', surge: false };
  const difference = (used - previous.used) / previous.used;
  const surge = difference >= surgeThreshold;
  return {
    text: (difference > 0 ? '+' : '') + numberFormat.format(difference * 100) + '%' + (surge ? ' 急増' : ''),
    surge,
  };
}
function renderVercelUsage() {
  vercelUsageRows.replaceChildren();
  for (const metric of vercelMetrics) {
    const saved = savedVercelUsage[metric.id];
    const recorded = new Date(saved?.recordedAt);
    const hasSavedValue = validUsage(saved?.used) && Number.isFinite(recorded.getTime());
    const previousReading = hasSavedValue && currentUsageIds && !currentUsageIds.has(metric.id);
    const used = hasSavedValue ? saved.used : metric.used;
    const officialGraph = ['vercel-cpu-screen', 'vercel-cpu-live', 'vercel-usage-live'].includes(saved?.source);
    const partial = (saved?.source === 'vercel' && Boolean(saved.periodStart) && saved.coverageComplete !== true)
      || ((metric.id === 'activeCpu' || metric.requireComplete) && hasSavedValue && saved.coverageComplete !== true);
    const ratio = !hasSavedValue || previousReading || metric.limit === null || partial ? null : used / metric.limit;
    const warning = ratio !== null && ratio > 0.75;
    const condition = ratio > 1 ? ' 上限超過' : ratio === 1 ? ' 上限到達' : warning ? ' 注意' : '';
    const previous = hasSavedValue && !partial && saved.previous?.coverageComplete !== false ? saved.previous : null;
    const change = getUsageChange(used, previous);
    const row = vercelUsageRows.insertRow();
    row.className = 'border-b border-slate-800';
    const name = document.createElement('th');
    name.scope = 'row';
    name.className = 'text-left py-2 pr-4 font-medium';
    name.textContent = metric.label;
    row.appendChild(name);
    for (const value of [
      hasSavedValue ? formatUsage(metric, used) + (previousReading ? '（前回値）' : partial ? '（参考値）' : '') : '未確認',
      metric.limit === null ? 'Hobby枠未確認／対象外' : formatUsage(metric, metric.limit),
      ratio === null ? (metric.limit === null ? '—' : partial && !previousReading ? '30日分が未確認' : '未確認') : (ratio > 0 && ratio < 0.0001 ? '0.01%未満' : numberFormat.format(ratio * 100) + '%') + condition + (saved?.roundedGraphTotal ? '（概算）' : ''),
      change.text,
      hasSavedValue
        ? officialGraph
          ? (saved.displayedPeriod || formatVercelDate(new Date(saved.periodStart)) + '〜' + formatVercelDate(new Date(saved.periodEnd)))
            + '（公式画面・直近30日）／' + (saved.source === 'vercel-cpu-screen' ? '転記 ' : '取得 ') + formatVercelDate(recorded)
          : saved.source === 'vercel'
          ? (saved.periodEnd
            ? formatVercelDate(new Date(saved.periodStart)) + '〜' + formatVercelDate(new Date(saved.periodEnd))
            : formatVercelDate(recorded) + ' 集計枠の開始') + (partial && saved.periodEnd ? '（公式Usageの照会範囲）' : '（公式Usage）')
          : formatVercelDate(recorded) + ' 手入力'
        : '使用量を確認できませんでした',
    ]) {
      const cell = row.insertCell();
      cell.className = 'py-2 pr-4 whitespace-nowrap';
      cell.textContent = value;
    }
    row.cells[5].classList.remove('whitespace-nowrap');
    row.cells[3].classList.remove('whitespace-nowrap');
    if (saved?.source === 'vercel' && Number.isFinite(Date.parse(saved.fetchedAt))) {
      const fetched = document.createElement('small');
      fetched.className = 'block text-slate-400';
      const latestBucket = saved.latestBucketEnd && Number.isFinite(Date.parse(saved.latestBucketEnd))
        ? '最新データの枠 ' + formatVercelDate(recorded) + '〜'
          + formatVercelDate(new Date(saved.latestBucketEnd))
          + (Date.parse(saved.latestBucketEnd) > Date.parse(saved.fetchedAt) ? '（集計中）' : '')
        : '';
      fetched.textContent = [
        partial && (saved.dataStart ? '取得できたデータは ' + formatVercelDate(new Date(saved.dataStart)) + ' 以降' : '30日分のデータを確認できません'),
        latestBucket,
        '取得 ' + formatVercelDate(new Date(saved.fetchedAt)),
      ].filter(Boolean).join(' ／ ');
      row.cells[5].appendChild(fetched);
    }
    if (warning) {
      row.cells[3].style.color = '#fca5a5';
      row.cells[3].style.fontWeight = '700';
    }
    if (validUsage(previous?.used)) {
      const baseline = document.createElement('small');
      baseline.className = 'block text-slate-400';
      const previousDate = new Date(previous.recordedAt);
      baseline.textContent = (Number.isFinite(previousDate.getTime()) ? formatVercelDate(previousDate) : initialUsageDate)
        + 'の ' + formatUsage(metric, previous.used);
      row.cells[4].appendChild(baseline);
    }
    if (change.surge) {
      row.cells[4].style.color = '#fca5a5';
      row.cells[4].style.fontWeight = '700';
    }
  }
}
const storageRefreshStatus = document.getElementById('vercelUsageFeedback');
const storageRefreshKey = 'member-dashboard.vercel-storage-refresh';
let usageRequested = false;
try {
  const message = sessionStorage.getItem(storageRefreshKey);
  if (message && storageRefreshStatus) {
    const lastRefresh = JSON.parse(message);
    storageRefreshStatus.textContent = lastRefresh.message;
    currentUsageIds = new Set(lastRefresh.ids);
    sessionStorage.removeItem(storageRefreshKey);
    usageRequested = true;
  }
} catch { /* Storage can be disabled or contain an older format. */ }
if (vercelUsageRows) renderVercelUsage();

window.recordVercelStorageRefresh = (storage, cpu, reload = true) => {
  let message = 'Vercel公式Usageを取得できませんでした。各行で前回の取得日時を確認してください。';
  try {
    const updated = { ...savedVercelUsage };
    const confirmed = new Set();
    for (const { id } of vercelMetrics) {
      const incoming = id === 'activeCpu' && cpu ? cpu : storage?.[id];
      if (!validUsage(incoming?.used) || !Number.isFinite(Date.parse(incoming.recordedAt))) continue;
      const current = updated[id];
      if (['vercel-cpu-screen', 'vercel-cpu-live', 'vercel-usage-live'].includes(current?.source) && !['vercel-cpu-live', 'vercel-usage-live'].includes(incoming.source)) continue;
      if (current?.source === 'vercel' && Date.parse(current.recordedAt) > Date.parse(incoming.recordedAt)) continue;
      const samePeriod = Boolean(current?.periodEnd) === Boolean(incoming.periodEnd);
      const previous = current?.source === 'vercel' && samePeriod
        ? current.recordedAt === incoming.recordedAt ? current.previous : current
        : undefined;
      updated[id] = { ...incoming, source: incoming.source ?? 'vercel', previous };
      confirmed.add(id);
    }
    const count = confirmed.size;
    if (count > 0) {
      localStorage.setItem(vercelUsageKey, JSON.stringify(updated));
      message = 'Vercel公式Usageを' + count + '/' + vercelMetrics.length + '項目更新しました。取得時刻は各行に表示します。';
    }
    if (!cpu && ['vercel-cpu-screen', 'vercel-cpu-live'].includes(updated.activeCpu?.source)) {
      message += ' CPUの公式画面からの取得に失敗しました。CPU欄は前回の記録です。';
    } else if (!cpu) {
      message += ' CPUの公式画面を取得できませんでした。';
    }
    if (reload) {
      sessionStorage.setItem(storageRefreshKey, JSON.stringify({ message, ids: [...confirmed] }));
    } else {
      currentUsageIds = confirmed;
      savedVercelUsage = updated;
      renderVercelUsage();
      storageRefreshStatus.textContent = message;
    }
  } catch {
    if (storageRefreshStatus) storageRefreshStatus.textContent = 'Vercel公式Usageをブラウザーに記録できませんでした。';
  }
};
async function loadVercelUsageOnOpen() {
  if (usageRequested || !storageRefreshStatus?.dataset.csrf) return;
  usageRequested = true;
  storageRefreshStatus.textContent = 'Vercelの使用量を取得中…';
  try {
    const response = await fetchWithDeadline('/refresh-vercel-usage', {
      method: 'POST', headers: { 'X-CSRF-Token': storageRefreshStatus.dataset.csrf },
    }, 90_000);
    if (!response.ok) throw new Error();
    const { storage, cpu } = await response.json();
    window.recordVercelStorageRefresh(storage, cpu, false);
  } catch {
    storageRefreshStatus.textContent = 'Vercelの使用量を取得できませんでした。「最新状態に更新」で再試行できます。';
  }
}
void loadVercelUsageOnOpen();
document.getElementById('vercelCheck')?.addEventListener('click', async event => {
  const button = event.currentTarget;
  const status = document.getElementById('vercelCheckStatus');
  button.disabled = true;
  status.textContent = '確認中…';
  try {
    const response = await fetchWithDeadline('/vercel-availability', { headers: { 'X-CSRF-Token': button.dataset.csrf } });
    if (!response.ok) throw new Error();
    const result = await response.json();
    status.textContent = formatVercelDate(new Date(result.checkedAt)) + ' JST　' + result.checks.map(item => {
      const summary = item.paused ? 'Vercelで停止中（HTTP ' + item.status + '）'
        : item.status === null ? '接続できません'
        : item.status >= 200 && item.status < 300 ? '応答あり（HTTP ' + item.status + '）'
        : '要確認（HTTP ' + item.status + '）';
      return item.label + '　' + summary;
    }).join(' ／ ');
  } catch {
    status.textContent = '稼働状態を確認できませんでした。';
  } finally {
    button.disabled = false;
  }
});

void loadMemberNotes();
