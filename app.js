'use strict';
/* =========================================================
   نظام كافيه وبلايستيشن — تطبيق صفحة واحدة، بيانات محلية
   ========================================================= */

const KEY = 'ps-cafe-v1';
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const uid = (p = 'id') => p + '-' + Math.random().toString(36).slice(2, 9);
const now = () => Date.now();
const round2 = n => Math.round(n * 100) / 100;

/* ---------------- ربط بمنطق النظام ---------------- */
const L = window.PSCafeLogic;
if (!L) {
  document.body.innerHTML = '<div style="padding:24px;font-family:sans-serif;line-height:1.8">ملف logic.js مش موجود جنب الصفحة، فالتطبيق مش هيشتغل صح.</div>';
  throw new Error('logic.js missing');
}
const defaultState = () => L.defaultState();

const STORAGE_OK = (() => {
  try {
    const k = '__pscafe_probe__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch (e) { return false; }
})();

let storageBroken = false;
let memoryOnly = !STORAGE_OK;
let storageNotice = '';

function load() {
  if (!STORAGE_OK) { memoryOnly = true; return L.defaultState(); }
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch (e) {
    memoryOnly = true;
    return L.defaultState();
  }
  if (!raw) return L.defaultState();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    try { localStorage.setItem(KEY + '-corrupt-' + Date.now(), raw); } catch (_) {}
    storageNotice = 'البيانات المحفوظة كانت تالفة فبدأنا من جديد. النسخة القديمة سايبينها على الجهاز لو احتجتها.';
    return L.defaultState();
  }
  const res = L.normalizeState(parsed);
  if (res.warnings.length) storageNotice = res.warnings[0];
  if (res.repaired) setTimeout(() => save(), 0);
  return res.state;
}

function save() {
  if (memoryOnly) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    if (storageBroken) { storageBroken = false; renderStorageBanner(); }
  } catch (e) {
    storageBroken = true;
    renderStorageBanner();
  }
}

function renderStorageBanner() {
  const el = document.getElementById('storageBanner');
  if (!el) return;
  if (!storageBroken && !memoryOnly) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.textContent = memoryOnly
    ? 'المتصفح مانع الحفظ على الجهاز، فأي شغل هيتلغي لو قفلت الصفحة. نزّل نسخة احتياطية من الإعدادات.'
    : 'مساحة المتصفح اتملت أو الحفظ اتقفل، فآخر تغييرات مش محفوظة. نزّل نسخة احتياطية من الإعدادات.';
}

let state = load();
const ui = { tab: 'stations', sheet: null, invoice: null, draftStation: null, draftDuration: 60 };

/* ---------------- أدوات تنسيق ---------------- */
const cur = () => state.settings.currency || 'ج.م';
const fmtNum = n => {
  const v = round2(Number(n) || 0);
  return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
};
const money = n => fmtNum(n) + ' ' + cur();

function hms(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const p = v => String(v).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}
function plural(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return few;
  return many;
}
const minWord = n => plural(n, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة');
const hourWord = n => plural(n, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
const orderWord = n => plural(n, 'طلب', 'طلبين', 'طلبات', 'طلب');
const invoiceWord = n => plural(n, 'فاتورة', 'فاتورتين', 'فواتير', 'فاتورة');
const deviceWord = n => plural(n, 'جهاز', 'جهازين', 'أجهزة', 'جهاز');
function durText(ms) {
  const mins = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(mins / 60), m = mins % 60;
  const parts = [];
  if (h === 1) parts.push('ساعة');
  else if (h === 2) parts.push('ساعتين');
  else if (h > 2) parts.push(h + ' ' + hourWord(h));
  if (m === 1) parts.push('دقيقة');
  else if (m === 2) parts.push('دقيقتين');
  else if (m > 2) parts.push(m + ' ' + minWord(m));
  return parts.length ? parts.join(' و ') : 'أقل من دقيقة';
}
function clockText(ts) {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    hour: '2-digit', minute: '2-digit', hour12: true
  }).format(new Date(ts));
}
function dateText(d = new Date()) {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).format(d);
}
const dayKey = ts => L.dayKey(ts);
const todayKey = () => dayKey(now());

/* ---------------- حساب الوقت والفلوس (منطق نقي في logic.js) ---------------- */
const elapsedOf = (session, t = now()) => L.elapsedOf(session, t);
const billableMinutes = ms => L.billableMinutes(ms, state.settings);
const timeCost = (ms, rate) => L.timeCost(ms, rate, state.settings);
const ordersTotal = orders => L.ordersTotal(orders);
const statusOf = session => L.statusOf(session);
const planState = (session, t = now()) => L.planState(session, t, state.settings);

function stationById(id) { return state.stations.find(s => s.id === id); }
function sessionOf(id) { return state.sessions[id] || null; }

/* ---------------- تنقل ---------------- */
function setTab(tab) {
  ui.tab = tab;
  $$('#tabbar .tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.view').forEach(v => v.classList.add('hidden'));
  const el = $('#view-' + tab);
  if (el) el.classList.remove('hidden');
  if (tab === 'today') renderToday();
  if (tab === 'settings') renderSettings();
  if (tab === 'stations') renderStations();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

/* ---------------- شريط الحالة العلوي ---------------- */
function renderTopbar() {
  $('#shopName').textContent = state.settings.shopName || 'كافيه وبلايستيشن';
  $('#todayLabel').textContent = dateText();
  document.title = (state.settings.shopName || 'كافيه وبلايستيشن') + ' — نظام الأجهزة';
}

let statsSig = '';
function renderQuickStats() {
  const list = state.stations;
  const free = list.filter(s => !sessionOf(s.id)).length;
  const busy = list.length - free;
  const today = state.invoices.filter(i => dayKey(i.closedAt) === todayKey());
  const takings = round2(today.reduce((a, i) => a + i.total, 0));
  const live = round2(list.reduce((a, s) => {
    const ses = sessionOf(s.id);
    if (!ses) return a;
    return a + timeCost(elapsedOf(ses), s.rate) + ordersTotal(ses.orders);
  }, 0));
  const sig = free + '|' + busy + '|' + takings + '|' + live;
  if (sig === statsSig) return;
  statsSig = sig;
  $('#quickStats').innerHTML = `
    <div class="qs green"><span class="k">متاح</span><span class="v num">${free}</span></div>
    <div class="qs blue"><span class="k">شغال</span><span class="v num">${busy}</span></div>
    <div class="qs amber"><span class="k">دخل اليوم</span><span class="v num">${money(takings)}</span></div>
  ` + (live > 0 ? `<div class="live-strip"><span>على الأجهزة دلوقتي</span><b class="num">${money(live)}</b><span class="hint">لسه مش محصّل</span></div>` : '');
}

/* ---------------- كروت الأجهزة ---------------- */
function stationCard(st) {
  const ses = sessionOf(st.id);
  const status = statusOf(ses);
  const t = now();
  const rate = Number(st.rate) || 0;
  const nameHTML = `<div class="station-name">${esc(st.name)}${st.kind ? `<span class="kind">${esc(st.kind)}</span>` : ''}</div>`;

  if (!ses) {
    return `<article class="station" data-status="free" data-alert="none" data-card="${st.id}">
      <div class="station-head">${nameHTML}<div class="chip free" data-live="chip">متاح</div></div>
      <div class="free-body">
        <div class="free-title">جاهز للبدء</div>
        <div class="free-rate">الساعة <b class="num">${money(rate)}</b></div>
      </div>
      <div class="actions single"><button class="btn primary" data-action="start-open" data-id="${st.id}">${icon('play')} ابدأ الجلسة</button></div>
    </article>`;
  }

  const el = elapsedOf(ses, t);
  const ps = planState(ses, t);
  const cost = timeCost(el, rate);
  const oTotal = ordersTotal(ses.orders);
  const oCount = ses.orders.reduce((a, o) => a + o.qty, 0);

  let chipText = 'شغال', chipCls = 'running';
  if (status === 'paused') { chipText = 'متوقف مؤقت'; chipCls = 'paused'; }
  if (ps.alert === 'warn') { chipText = 'قرب يخلص'; chipCls = 'warn'; }
  if (ps.alert === 'over') { chipText = 'الوقت خلص'; chipCls = 'over'; }

  let planLine;
  if (!ses.plannedMinutes) planLine = `وقت مفتوح · بدأ ${clockText(ses.startedAt)}`;
  else if (ps.alert === 'over') planLine = `خلص من ${durText(-ps.remainMs)} — المحدد ${ses.plannedMinutes} دقيقة`;
  else planLine = `فاضل ${durText(ps.remainMs)} من أصل ${ses.plannedMinutes} دقيقة`;

  const toggle = status === 'running'
    ? `<button class="btn" data-action="pause" data-id="${st.id}">${icon('pause')} إيقاف مؤقت</button>`
    : `<button class="btn green" data-action="resume" data-id="${st.id}">${icon('play')} استئناف</button>`;

  return `<article class="station" data-status="${status}" data-alert="${ps.alert}" data-card="${st.id}">
    <div class="station-head">${nameHTML}<div class="chip ${chipCls}" data-live="chip">${chipText}</div></div>
    <div class="timer num" data-live="timer">${hms(el)}</div>
    <div class="meta">
      <span class="cost num" data-live="cost">${money(cost)}</span>
      <span data-live="rate">الساعة ${money(rate)}</span>
    </div>
    <div class="progress" data-live="progress" style="${ses.plannedMinutes ? '' : 'visibility:hidden'}"><div class="bar" style="width:${ses.plannedMinutes ? Math.min(100, (el / (ses.plannedMinutes * 60000)) * 100) : 0}%"></div></div>
    <div class="plan" data-live="plan">${planLine}</div>
    <div class="orders-line" data-live="orders">${oCount ? `${icon('cup')} <b>${oCount}</b> ${orderWord(oCount)} · <b>${money(oTotal)}</b>` : 'مفيش طلبات كافيه'}</div>
    <div class="actions">
      ${toggle}
      <button class="btn" data-action="set-time" data-id="${st.id}">${icon('clock')} الوقت</button>
      <button class="btn" data-action="cafe" data-id="${st.id}">${icon('cup')} كافيه</button>
      <button class="btn danger" data-action="close-open" data-id="${st.id}">${icon('receipt')} إنهاء وحساب</button>
    </div>
  </article>`;
}

function renderStations() {
  renderQuickStats();
  $('#stationsGrid').innerHTML = state.stations.map(stationCard).join('') ||
    `<div class="empty">مفيش أجهزة مضافة. ضيفها من الإعدادات.</div>`;
}

const ICONS = {
  play: '<path d="M8 5.2v13.6L19 12z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5h2.6v14H8zM13.4 5H16v14h-2.6z" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  cup: '<path d="M4.5 8.5h11v5a4.5 4.5 0 0 1-4.5 4.5H9a4.5 4.5 0 0 1-4.5-4.5z"/><path d="M15.5 9.5h1.6a2.6 2.6 0 0 1 0 5.2h-1.6"/>',
  receipt: '<path d="M6 3.5h12v17l-3-1.8-3 1.8-3-1.8-3 1.8z"/><path d="M9 8h6M9 11.5h6"/>',
  printer: '<path d="M7 8V3.5h10V8"/><rect x="3.5" y="8" width="17" height="7.5" rx="2"/><path d="M7 13.5h10v7H7z"/>',
  check: '<path d="M4.5 12.5l4.8 4.8L19.5 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.5 14.6a1.8 1.8 0 0 0 .36 1.98l.07.07a2.1 2.1 0 1 1-2.97 2.97l-.07-.07a1.8 1.8 0 0 0-1.98-.36 1.8 1.8 0 0 0-1.1 1.65V21a2.1 2.1 0 1 1-4.2 0v-.1A1.8 1.8 0 0 0 8.4 19.2a1.8 1.8 0 0 0-1.98.36l-.07.07a2.1 2.1 0 1 1-2.97-2.97l.07-.07a1.8 1.8 0 0 0 .36-1.98 1.8 1.8 0 0 0-1.65-1.1H2a2.1 2.1 0 1 1 0-4.2h.1a1.8 1.8 0 0 0 1.65-1.1 1.8 1.8 0 0 0-.36-1.98l-.07-.07a2.1 2.1 0 1 1 2.97-2.97l.07.07a1.8 1.8 0 0 0 1.98.36h.09A1.8 1.8 0 0 0 9.6 3.1V3a2.1 2.1 0 1 1 4.2 0v.1a1.8 1.8 0 0 0 1.1 1.65 1.8 1.8 0 0 0 1.98-.36l.07-.07a2.1 2.1 0 1 1 2.97 2.97l-.07.07a1.8 1.8 0 0 0-.36 1.98v.09a1.8 1.8 0 0 0 1.65 1.1H21a2.1 2.1 0 1 1 0 4.2h-.1a1.8 1.8 0 0 0-1.65 1.1z"/>',
  gamepad: '<rect x="2.6" y="7.2" width="18.8" height="9.6" rx="4.8"/><path d="M7.4 12h3.2M9 10.4v3.2"/><circle cx="16" cy="11.2" r=".9"/><circle cx="18" cy="13.4" r=".9"/>'
};
function icon(name, cls = '') {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/* تحديث حي كل ثانية */
function tick() {
  if (document.hidden) return;
  const t = now();
  const clockEl = $('#clock');
  if (clockEl) clockEl.textContent = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(t));

  if (ui.tab === 'stations') {
    state.stations.forEach(st => {
      const card = document.querySelector(`[data-card="${st.id}"]`);
      if (!card) return;
      const ses = sessionOf(st.id);
      const ps = planState(ses, t);
      const el = elapsedOf(ses, t);
      const rate = Number(st.rate) || 0;
      card.dataset.status = statusOf(ses);
      if (card.dataset.alert !== ps.alert) card.dataset.alert = ps.alert;

      const timer = $('[data-live="timer"]', card);
      if (timer) timer.textContent = ses ? hms(el) : 'متاح';
      const cost = $('[data-live="cost"]', card);
      if (cost) cost.textContent = ses ? money(timeCost(el, rate)) : '—';

      const chip = $('[data-live="chip"]', card);
      if (chip) {
        let txt = 'متاح', cls = 'free';
        const stt = statusOf(ses);
        if (stt === 'running') { txt = 'شغال'; cls = 'running'; }
        if (stt === 'paused') { txt = 'متوقف مؤقت'; cls = 'paused'; }
        if (ps.alert === 'warn') { txt = 'قرب يخلص'; cls = 'warn'; }
        if (ps.alert === 'over') { txt = 'الوقت خلص'; cls = 'over'; }
        if (chip.textContent !== txt) chip.textContent = txt;
        chip.className = 'chip ' + cls;
      }

      const prog = $('[data-live="progress"]', card);
      if (prog) {
        if (ses && ses.plannedMinutes) {
          prog.style.visibility = 'visible';
          const bar = $('.bar', prog);
          if (bar) bar.style.width = Math.min(100, (el / (ses.plannedMinutes * 60000)) * 100) + '%';
        } else {
          prog.style.visibility = 'hidden';
        }
      }

      const plan = $('[data-live="plan"]', card);
      if (plan) {
        let line;
        if (!ses) line = 'جاهز للبدء';
        else if (!ses.plannedMinutes) line = `وقت مفتوح · بدأ ${clockText(ses.startedAt)}`;
        else if (ps.alert === 'over') line = `خلص من ${durText(-ps.remainMs)} — المحدد ${ses.plannedMinutes} دقيقة`;
        else line = `فاضل ${durText(ps.remainMs)} من أصل ${ses.plannedMinutes} دقيقة`;
        if (plan.textContent !== line) plan.textContent = line;
      }
    });
    renderQuickStats();
  }

  if (ui.tab === 'today') renderTodayLive();
}

/* ---------------- الشيتات (النوافذ السفلية) ---------------- */
function openSheet({ title, sub = '', body, footer = '', footerClass = '' }) {
  const root = $('#sheetRoot');
  root.innerHTML = `<div class="sheet-backdrop" data-backdrop>
    <div class="sheet" role="dialog" aria-modal="true">
      <div class="sheet-head">
        <div><h2>${title}</h2>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
        <button class="sheet-close" data-action="sheet-close" aria-label="إغلاق">${icon('x')}</button>
      </div>
      <div class="sheet-body">${body}</div>
      ${footer ? `<div class="sheet-foot ${footerClass}">${footer}</div>` : ''}
    </div>
  </div>`;
  document.body.style.overflow = 'hidden';
}

function closeSheet() {
  $('#sheetRoot').innerHTML = '';
  document.body.style.overflow = '';
  ui.invoice = null;
}

function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  $('#toastRoot').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 2200);
  setTimeout(() => el.remove(), 2600);
}

/* ---------------- بدء جلسة ---------------- */
const DURATIONS = [30, 60, 90, 120, 180, 0];

function startSheet(stationId) {
  const st = stationById(stationId);
  if (!st) return;
  ui.draftStation = stationId;
  ui.draftDuration = 60;
  openSheet({
    title: 'ابدأ جلسة',
    sub: `${st.name}${st.kind ? ' · <bdi>' + esc(st.kind) + '</bdi>' : ''} · الساعة ${money(st.rate)}`,
    body: `
      <div>
        <div class="cat-title">الوقت المحدد (اختياري)</div>
        <div class="chips" id="durChips">${durChipsHTML()}</div>
      </div>
      <div class="field">
        <label>أو اكتب عدد الدقايق</label>
        <input class="input" id="durCustom" type="number" inputmode="numeric" min="0" step="5" placeholder="مثلاً 45" value="">
      </div>
      <div class="note-box" id="startNote">${startNoteHTML()}</div>
    `,
    footer: `<button class="btn primary" data-action="start-confirm" data-id="${stationId}">${icon('play')} ابدأ الجلسة</button>`
  });
}

const DUR_LABEL = { 30: 'نص ساعة', 60: 'ساعة', 90: 'ساعة ونص', 120: 'ساعتين', 180: '3 ساعات', 0: 'من غير حد' };
function durChipsHTML() {
  return DURATIONS.map(d => {
    const sel = (d === 0 && !ui.draftDuration) || d === ui.draftDuration;
    return `<button class="chip-btn ${sel ? 'sel' : ''}" data-action="dur-pick" data-min="${d}">${d === 0 ? 'مفتوح' : d}<small>${DUR_LABEL[d] || minWord(d)}</small></button>`;
  }).join('');
}

function startNoteHTML() {
  const st = stationById(ui.draftStation);
  const rate = st ? Number(st.rate) : state.settings.hourlyRate;
  const mins = ui.draftDuration || 0;
  const s = state.settings;
  const bits = [`سعر الساعة <b>${money(rate)}</b>`];
  if (mins) bits.push(`لو قفلت في الميعاد: <b>${money(round2(mins * rate / 60))}</b>`);
  if (Number(s.roundStep) > 1) bits.push(`الحساب بيتقرب لكل <b>${s.roundStep} دقيقة</b>`);
  if (Number(s.minMinutes) > 0) bits.push(`أقل مدة محسوبة <b>${s.minMinutes} دقيقة</b>`);
  if (mins) bits.push(`تنبيه قبل النهاية بـ <b>${s.warnMinutes} ${minWord(Number(s.warnMinutes))}</b>`);
  return bits.map(b => `<div>${b}</div>`).join('');
}

function startSession(stationId) {
  state.sessions[stationId] = L.newSession(stationId, now(), ui.draftDuration ? Number(ui.draftDuration) : null);
  save();
  closeSheet();
  renderStations();
  const st = stationById(stationId);
  toast(`بدأت جلسة ${st ? st.name : ''}`, 'ok');
}

/* ---------------- تغيير الوقت المحدد ---------------- */
function timeSheet(stationId) {
  const st = stationById(stationId);
  const ses = sessionOf(stationId);
  if (!st || !ses) return;
  ui.draftStation = stationId;
  ui.draftDuration = ses.plannedMinutes || 0;
  openSheet({
    title: 'الوقت المحدد',
    sub: `${st.name} · عدّى ${durText(elapsedOf(ses))}`,
    body: `
      <div>
        <div class="cat-title">حدد المدة من أول ما بدأ</div>
        <div class="chips" id="durChips">${durChipsHTML()}</div>
      </div>
      <div class="field">
        <label>أو اكتب عدد الدقايق</label>
        <input class="input" id="durCustom" type="number" inputmode="numeric" min="0" step="5" placeholder="مثلاً 45" value="${ses.plannedMinutes || ''}">
      </div>
      <div class="note-box">لو خليته «مفتوح» مفيش عدّاد تنازلي ومفيش تنبيه، بس الحساب بيكمل عادي.</div>
    `,
    footer: `<button class="btn primary" data-action="time-save" data-id="${stationId}">حفظ</button>`
  });
}

function refreshDurChips() {
  const box = $('#durChips');
  if (box) box.innerHTML = durChipsHTML();
  const note = $('#startNote');
  if (note) note.innerHTML = startNoteHTML();
}

/* ---------------- الكافيه ---------------- */
function cafeSheet(stationId) {
  const st = stationById(stationId);
  const ses = sessionOf(stationId);
  if (!st || !ses) return;
  openSheet({
    title: 'كافيه · ' + st.name,
    sub: 'دوس على الصنف عشان تضيفه على الجهاز',
    body: `
      <div>
        <div class="cat-title">الطلبات على الجهاز</div>
        <div id="cafeCart">${cartHTML(ses)}</div>
      </div>
      <div class="total-line"><span>إجمالي الكافيه</span><span class="big num" id="cafeTotal">${money(ordersTotal(ses.orders))}</span></div>
      <div>
        <div class="cat-title">المنيو</div>
        <div id="cafeMenu">${menuHTML()}</div>
      </div>
      <details class="note-box" style="padding:0">
        <summary style="padding:11px 12px;cursor:pointer;font-weight:700">إضافة صنف مش في المنيو</summary>
        <div style="padding:0 12px 12px;display:grid;gap:8px">
          <input class="input" id="customName" placeholder="اسم الصنف">
          <div class="two">
            <input class="input" id="customPrice" type="number" inputmode="decimal" min="0" step="1" placeholder="السعر">
            <button class="btn" data-action="custom-add" data-id="${stationId}">أضف</button>
          </div>
        </div>
      </details>
    `,
    footer: `<button class="btn primary" data-action="sheet-close">تم</button>`
  });
}

function cartHTML(ses) {
  if (!ses.orders.length) return `<div class="empty" style="padding:12px 0">مفيش طلبات لسه</div>`;
  return ses.orders.map(o => `
    <div class="cart-item">
      <div class="grow">
        <div class="t">${esc(o.name)}</div>
        <div class="s">${money(o.price)} × ${o.qty} = ${money(round2(o.price * o.qty))}</div>
      </div>
      <div class="qty">
        <button data-action="cart-inc" data-oid="${o.id}">+</button>
        <span>${o.qty}</span>
        <button data-action="cart-dec" data-oid="${o.id}">−</button>
      </div>
    </div>`).join('');
}

function menuHTML() {
  const cats = [...new Set(state.menu.map(m => m.cat || 'متنوع'))];
  return cats.map(cat => `
    <div style="margin-bottom:10px">
      <div class="cat-title">${esc(cat)}</div>
      <div class="menu-grid">
        ${state.menu.filter(m => (m.cat || 'متنوع') === cat).map(m => `
          <button class="menu-item" data-action="menu-add" data-mid="${m.id}">
            <span>
              <span class="mi-name">${m.emoji ? esc(m.emoji) + ' ' : ''}${esc(m.name)}</span>
              <span class="mi-price">${money(m.price)}</span>
            </span>
            <span class="mi-add">+</span>
          </button>`).join('')}
      </div>
    </div>`).join('');
}

function refreshCafe(ses) {
  const cart = $('#cafeCart');
  if (cart) cart.innerHTML = cartHTML(ses);
  const total = $('#cafeTotal');
  if (total) total.textContent = money(ordersTotal(ses.orders));
}

function addMenuToSession(stationId, menuId) {
  const ses = sessionOf(stationId);
  const item = state.menu.find(m => m.id === menuId);
  if (!ses || !item) return;
  const existing = ses.orders.find(o => o.menuId === menuId);
  if (existing) existing.qty += 1;
  else ses.orders.push({ id: uid('o'), menuId, name: item.name, price: Number(item.price) || 0, qty: 1 });
  save();
  refreshCafe(ses);
  renderStations();
}

function changeQty(stationId, orderId, delta) {
  const ses = sessionOf(stationId);
  if (!ses) return;
  const o = ses.orders.find(x => x.id === orderId);
  if (!o) return;
  o.qty += delta;
  if (o.qty <= 0) ses.orders = ses.orders.filter(x => x.id !== orderId);
  save();
  refreshCafe(ses);
  renderStations();
}

/* ---------------- الفاتورة والإغلاق ---------------- */
function buildInvoice(st, ses, t) {
  return L.buildInvoice(st, ses, t, state.settings, state.nextInvoice);
}

function closeSheetOpen(stationId) {
  const st = stationById(stationId);
  const ses = sessionOf(stationId);
  if (!st || !ses) return;
  ui.invoice = buildInvoice(st, ses, now());
  ui.draftStation = stationId;
  renderInvoiceSheet();
}

function invoiceLinesHTML(inv) {
  const rows = inv.orders.length ? `
    <table class="inv-table">
      <thead><tr><th>الصنف</th><th>كمية</th><th class="n">السعر</th></tr></thead>
      <tbody>${inv.orders.map(o => `<tr><td>${esc(o.name)}</td><td>${o.qty}</td><td class="n">${money(o.total)}</td></tr>`).join('')}</tbody>
    </table>` : `<div class="empty" style="padding:8px 0">مفيش طلبات كافيه</div>`;
  return `
    <div class="inv">
      <div class="line"><span>الجهاز</span><span>${esc(inv.stationName)}</span></div>
      <div class="line muted"><span>بدأ</span><span class="num">${clockText(inv.startedAt)}</span></div>
      <div class="line muted"><span>قفل</span><span class="num">${clockText(inv.closedAt)}</span></div>
      <div class="line"><span>المدة</span><span class="num">${durText(inv.elapsedMs)}</span></div>
      <div class="line muted"><span>محسوب عليه</span><span class="num">${inv.billMinutes} دقيقة</span></div>
      <div class="line muted"><span>سعر الساعة</span><span class="num">${money(inv.rate)}</span></div>
      <div class="line"><span>وقت الجهاز</span><span class="num">${money(inv.timeCost)}</span></div>
      <div class="sep"></div>
      <div class="cat-title" style="margin:0">طلبات الكافيه</div>
      ${rows}
      <div class="sep"></div>
      <div class="line muted"><span>إجمالي الوقت</span><span class="num">${money(inv.timeCost)}</span></div>
      <div class="line muted"><span>إجمالي الكافيه</span><span class="num">${money(inv.ordersTotal)}</span></div>
      <div class="line grand"><span>الإجمالي المطلوب</span><span class="num">${money(inv.total)}</span></div>
    </div>`;
}

function renderInvoiceSheet() {
  const inv = ui.invoice;
  if (!inv) return;
  openSheet({
    title: 'فاتورة رقم ' + inv.no,
    sub: inv.stationName + ' · ' + dateText(new Date(inv.closedAt)),
    body: invoiceLinesHTML(inv),
    footer: `<div class="two" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button class="btn" data-action="invoice-print">${icon('printer')} طباعة</button>
        <button class="btn green" data-action="invoice-confirm">${icon('check')} تأكيد الإغلاق</button>
      </div>`
  });
}

function confirmClose() {
  const inv = ui.invoice;
  if (!inv) return;
  state.invoices.unshift(inv);
  state.nextInvoice = (Number(state.nextInvoice) || 1001) + 1;
  delete state.sessions[inv.stationId];
  if (state.invoices.length > 800) state.invoices.length = 800;
  save();
  closeSheet();
  renderStations();
  toast(`تم إغلاق ${inv.stationName} — فاتورة ${inv.no} بـ ${money(inv.total)}`, 'ok');
}

function receiptHTML(inv) {
  const s = state.settings;
  const rows = inv.orders.length ? `
    <table>
      <thead><tr><th>الصنف</th><th>كمية</th><th class="n">إجمالي</th></tr></thead>
      <tbody>${inv.orders.map(o => `<tr><td>${esc(o.name)}</td><td>${o.qty}</td><td class="n">${fmtNum(o.total)}</td></tr>`).join('')}</tbody>
    </table>` : '';
  return `<div class="receipt">
    <div class="r-head">
      <h3>${esc(s.shopName || 'كافيه وبلايستيشن')}</h3>
      ${s.receiptPhone ? `<div dir="ltr">${esc(s.receiptPhone)}</div>` : ''}
      <div>فاتورة رقم ${inv.no}</div>
      <div>${dateText(new Date(inv.closedAt))}</div>
    </div>
    <div class="r-row"><span>الجهاز</span><span>${esc(inv.stationName)}</span></div>
    <div class="r-row"><span>من <bdi>${clockText(inv.startedAt)}</bdi></span><span>لـ <bdi>${clockText(inv.closedAt)}</bdi></span></div>
    <div class="r-row"><span>المدة</span><span class="r-mono">${durText(inv.elapsedMs)}</span></div>
    <div class="r-row"><span>سعر الساعة</span><span class="r-mono">${fmtNum(inv.rate)}</span></div>
    <div class="r-row"><span>وقت الجهاز</span><span class="r-mono">${fmtNum(inv.timeCost)}</span></div>
    ${rows}
    <div class="r-row b"><span>الكافيه</span><span class="r-mono">${fmtNum(inv.ordersTotal)}</span></div>
    <div class="r-total"><span>الإجمالي</span><span class="r-mono">${fmtNum(inv.total)} ${esc(cur())}</span></div>
    <div class="r-foot">${esc(s.receiptFooter || '')}</div>
  </div>`;
}

function printInvoice() {
  const inv = ui.invoice;
  if (!inv) return;
  $('#printArea').innerHTML = receiptHTML(inv);
  window.print();
}

/* ---------------- ملخص اليوم ---------------- */
function todayInvoices() {
  return state.invoices.filter(i => dayKey(i.closedAt) === todayKey());
}

function renderToday() {
  const invs = todayInvoices();
  const total = round2(invs.reduce((a, i) => a + i.total, 0));
  const timeSum = round2(invs.reduce((a, i) => a + i.timeCost, 0));
  const cafeSum = round2(invs.reduce((a, i) => a + i.ordersTotal, 0));
  const open = state.stations.filter(s => sessionOf(s.id));
  const liveTotal = round2(open.reduce((a, st) => {
    const ses = sessionOf(st.id);
    return a + timeCost(elapsedOf(ses), st.rate) + ordersTotal(ses.orders);
  }, 0));

  $('#todayStats').innerHTML = `
    <div class="stat big"><span class="k">دخل اليوم المحصّل</span><span class="v num">${money(total)}</span>
      <span class="note">${invs.length} ${invoiceWord(invs.length)} · وقت ${money(timeSum)} · كافيه ${money(cafeSum)}</span></div>
    <div class="stat"><span class="k">أجهزة مفتوحة</span><span class="v num">${open.length}</span><span class="note">من ${state.stations.length} ${deviceWord(state.stations.length)}</span></div>
    <div class="stat"><span class="k">متوقع من المفتوح</span><span class="v num" style="color:#9db4ff">${money(liveTotal)}</span><span class="note">لسه مش محصّل</span></div>
  `;

  $('#openStations').innerHTML = open.length ? open.map(st => {
    const ses = sessionOf(st.id);
    return `<div class="row" data-open-row="${st.id}">
      <span class="pill live">${statusOf(ses) === 'running' ? 'شغال' : 'متوقف'}</span>
      <div class="grow"><div class="t">${esc(st.name)}</div><div class="s">بدأ ${clockText(ses.startedAt)} · <span data-open-time="${st.id}">${hms(elapsedOf(ses))}</span></div></div>
      <div class="amount" data-open-amount="${st.id}">${money(timeCost(elapsedOf(ses), st.rate) + ordersTotal(ses.orders))}</div>
    </div>`;
  }).join('') : `<div class="empty">مفيش أجهزة مفتوحة دلوقتي</div>`;

  // الأكثر طلباً
  const counts = {};
  invs.forEach(i => i.orders.forEach(o => {
    if (!counts[o.name]) counts[o.name] = { qty: 0, rev: 0 };
    counts[o.name].qty += o.qty;
    counts[o.name].rev += o.price * o.qty;
  }));
  const top = Object.entries(counts).sort((a, b) => b[1].qty - a[1].qty).slice(0, 6);
  const maxQty = top.length ? top[0][1].qty : 1;
  $('#topItems').innerHTML = top.length ? top.map(([name, v]) => `
    <div class="row">
      <div class="grow"><div class="t">${esc(name)}</div><div class="s">${money(v.rev)}</div></div>
      <div class="bar-mini"><i style="width:${Math.max(8, (v.qty / maxQty) * 100)}%"></i></div>
      <div class="amount">${v.qty}</div>
    </div>`).join('') : `<div class="empty">لسه مفيش فواتير النهاردة</div>`;

  const recent = invs.slice(0, 10);
  $('#recentInvoices').innerHTML = recent.length ? recent.map(i => `
    <div class="row">
      <div class="grow"><div class="t">فاتورة ${i.no} · ${esc(i.stationName)}</div><div class="s">${clockText(i.closedAt)} · ${durText(i.elapsedMs)}${i.orders.length ? ' · ' + i.orders.length + ' ' + orderWord(i.orders.length) : ''}</div></div>
      <div class="amount">${money(i.total)}</div>
      <button class="icon-btn" data-action="invoice-reprint" data-no="${i.no}" title="طباعة">${icon('printer')}</button>
    </div>`).join('') : `<div class="empty">مفيش فواتير النهاردة لسه</div>`;
}

function renderTodayLive() {
  state.stations.forEach(st => {
    const ses = sessionOf(st.id);
    const timeEl = document.querySelector(`[data-open-time="${st.id}"]`);
    if (!ses || !timeEl) return;
    timeEl.textContent = hms(elapsedOf(ses));
    const amt = document.querySelector(`[data-open-amount="${st.id}"]`);
    if (amt) amt.textContent = money(timeCost(elapsedOf(ses), st.rate) + ordersTotal(ses.orders));
  });
}

/* ---------------- الإعدادات ---------------- */
function renderSettings() {
  const s = state.settings;
  const steps = [1, 5, 10, 15, 30, 60];
  $('#shopSettings').innerHTML = `
    <div class="field"><label>اسم المحل</label>
      <input class="input" data-set="shopName" data-kind="text" value="${esc(s.shopName)}"></div>
    <div class="two">
      <div class="field"><label>العملة</label>
        <input class="input" data-set="currency" data-kind="text" value="${esc(s.currency)}"></div>
      <div class="field"><label>سعر الساعة الافتراضي</label>
        <input class="input" type="number" inputmode="decimal" min="0" step="1" data-set="hourlyRate" data-kind="num" value="${s.hourlyRate}"></div>
    </div>
    <div class="two">
      <div class="field"><label>خطوة الحساب</label>
        <select class="input" data-set="roundStep" data-kind="num">
          ${steps.map(v => `<option value="${v}" ${Number(s.roundStep) === v ? 'selected' : ''}>${v === 1 ? 'بالدقيقة' : 'كل ' + v + ' دقيقة'}</option>`).join('')}
        </select></div>
      <div class="field"><label>أقل مدة محسوبة (دقيقة)</label>
        <input class="input" type="number" inputmode="numeric" min="0" step="5" data-set="minMinutes" data-kind="num" value="${s.minMinutes}"></div>
    </div>
    <div class="two">
      <div class="field"><label>تنبيه قبل النهاية (دقيقة)</label>
        <input class="input" type="number" inputmode="numeric" min="0" step="1" data-set="warnMinutes" data-kind="num" value="${s.warnMinutes}"></div>
      <div class="field"><label>تليفون المحل (اختياري)</label>
        <input class="input" dir="ltr" style="text-align:right" data-set="receiptPhone" data-kind="text" value="${esc(s.receiptPhone || '')}" placeholder="01xxxxxxxxx"></div>
    </div>
    <div class="field"><label>تذييل الفاتورة</label>
      <input class="input" data-set="receiptFooter" data-kind="text" value="${esc(s.receiptFooter || '')}"></div>
    <div class="note-box">أي تعديل بيتحفظ لوحده على الجهاز.</div>
  `;

  $('#stationsSettings').innerHTML = state.stations.map(st => `
    <div class="station-edit">
      <input class="input st-name" data-st-name="${st.id}" value="${esc(st.name)}" placeholder="اسم الجهاز">
      <button class="icon-btn danger" data-action="station-del" data-id="${st.id}" title="حذف">${icon('trash')}</button>
      <div class="station-edit-sub">
        <input class="input st-kind" data-st-kind="${st.id}" value="${esc(st.kind || '')}" placeholder="PS5">
        <input class="input st-rate" type="number" inputmode="decimal" min="0" step="1" data-st-rate="${st.id}" value="${st.rate}">
        <span class="st-unit">ج.م للساعة</span>
      </div>
    </div>`).join('') + `
    <button class="btn ghost" style="margin-top:12px;width:100%" data-action="station-add">+ ضيف جهاز</button>`;

  $('#menuSettings').innerHTML = state.menu.map(m => `
    <div class="menu-edit">
      <input class="input me-emoji" data-m-emoji="${m.id}" value="${esc(m.emoji || '')}">
      <input class="input me-name" data-m-name="${m.id}" value="${esc(m.name)}">
      <button class="icon-btn danger" data-action="menu-del" data-id="${m.id}" title="حذف">${icon('trash')}</button>
      <div class="menu-edit-sub">
        <input class="input me-price" type="number" inputmode="decimal" min="0" step="1" data-m-price="${m.id}" value="${m.price}">
        <span class="st-unit">ج.م</span>
        <input class="input me-cat" data-m-cat="${m.id}" value="${esc(m.cat || '')}" placeholder="التصنيف">
      </div>
    </div>`).join('') + `
    <div style="margin-top:12px;display:grid;gap:8px">
      <div class="two">
        <input class="input" id="newMenuName" placeholder="اسم الصنف الجديد">
        <input class="input" type="number" inputmode="decimal" min="0" id="newMenuPrice" placeholder="السعر">
      </div>
      <div class="two">
        <input class="input" id="newMenuCat" placeholder="التصنيف (مشروبات/أكل/سناكس)">
        <button class="btn primary" data-action="menu-create">+ ضيف صنف</button>
      </div>
    </div>`;

  $('#dataSettings').innerHTML = `
    <div class="setting-row">
      <div class="grow"><div class="t">نسخة احتياطية</div><div class="s">نزّل ملف فيه كل الأجهزة والمنيو والفواتير</div></div>
      <button class="btn small" data-action="export">تنزيل</button>
    </div>
    <div class="setting-row">
      <div class="grow"><div class="t">استرجاع نسخة</div><div class="s">هيستبدل البيانات الحالية بالملف اللي تختاره</div></div>
      <button class="btn small" data-action="import">اختيار ملف</button>
      <input type="file" id="importFile" accept="application/json,.json" class="hidden">
    </div>
    <div class="setting-row">
      <div class="grow"><div class="t">مسح كل البيانات</div><div class="s">بيرجع النظام زي أول مرة</div></div>
      <button class="btn small danger" data-action="reset" id="resetBtn">مسح</button>
    </div>
    <div class="note-box" style="margin-top:10px">البيانات محفوظة على الجهاز نفسه (localStorage). لو غيّرت المتصفح أو مسحت بياناته هتحتاج نسخة احتياطية.</div>`;
}

/* ---------------- عمليات ---------------- */
function pauseSession(id) {
  const s = sessionOf(id);
  if (!s || !s.runningSince) return;
  s.elapsedMs = elapsedOf(s);
  s.runningSince = null;
  save();
  renderStations();
  toast('تم الإيقاف المؤقت');
}

function resumeSession(id) {
  const s = sessionOf(id);
  if (!s || s.runningSince) return;
  s.runningSince = now();
  save();
  renderStations();
  toast('كمّلنا الوقت');
}

function saveTime(id) {
  const s = sessionOf(id);
  if (!s) return;
  s.plannedMinutes = ui.draftDuration ? Number(ui.draftDuration) : null;
  save();
  closeSheet();
  renderStations();
  toast(s.plannedMinutes ? `الوقت المحدد ${s.plannedMinutes} دقيقة` : 'الوقت مفتوح');
}

function addCustom(stationId) {
  const ses = sessionOf(stationId);
  const nameEl = $('#customName'), priceEl = $('#customPrice');
  if (!ses || !nameEl || !priceEl) return;
  const name = nameEl.value.trim();
  if (!name) { toast('اكتب اسم الصنف الأول', 'err'); nameEl.focus(); return; }
  const priceRes = L.coerceMoney(priceEl.value, 'السعر');
  if (!priceRes.ok) { toast(priceRes.message, 'err'); priceEl.focus(); return; }
  ses.orders.push({ id: uid('o'), menuId: null, name: name.slice(0, 60), price: priceRes.value, qty: 1 });
  save();
  nameEl.value = ''; priceEl.value = '';
  refreshCafe(ses);
  renderStations();
}

function reprint(no) {
  const inv = state.invoices.find(i => String(i.no) === String(no));
  if (!inv) return;
  $('#printArea').innerHTML = receiptHTML(inv);
  window.print();
}

function addStation() {
  const n = state.stations.length + 1;
  state.stations.push({ id: uid('st'), name: 'جهاز ' + n, kind: '', rate: Number(state.settings.hourlyRate) || 0 });
  save();
  renderSettings();
  renderStations();
}

function delStation(id) {
  if (sessionOf(id)) { toast('لازم تقفل الجلسة الأول', 'err'); return; }
  state.stations = state.stations.filter(s => s.id !== id);
  save();
  renderSettings();
  renderStations();
  toast('اتشال الجهاز');
}

function createMenuItem() {
  const name = ($('#newMenuName').value || '').trim();
  const cat = ($('#newMenuCat').value || '').trim() || 'متنوع';
  if (!name) { toast('اكتب اسم الصنف الأول', 'err'); return; }
  const priceRes = L.coerceMoney($('#newMenuPrice').value, 'السعر');
  if (!priceRes.ok) { toast(priceRes.message, 'err'); return; }
  state.menu.push({ id: uid('m'), name: name.slice(0, 40), price: priceRes.value, cat: cat.slice(0, 20), emoji: '' });
  save();
  renderSettings();
  toast('اتضاف الصنف');
}

function delMenuItem(id) {
  state.menu = state.menu.filter(m => m.id !== id);
  save();
  renderSettings();
}

function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ps-cafe-backup-${todayKey()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  toast('نزلت النسخة الاحتياطية');
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (!parsed || !parsed.settings || !Array.isArray(parsed.stations)) throw new Error('bad');
      const base = defaultState();
      state = {
        ...base, ...parsed,
        settings: { ...base.settings, ...(parsed.settings || {}) },
        sessions: parsed.sessions || {},
        invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
        menu: Array.isArray(parsed.menu) ? parsed.menu : base.menu
      };
      save();
      renderTopbar(); renderStations(); renderSettings();
      toast('تم استرجاع البيانات');
    } catch (e) {
      toast('الملف مش صالح', 'err');
    }
  };
  reader.readAsText(file);
}

function resetData(btn) {
  if (!btn.dataset.armed) {
    btn.dataset.armed = '1';
    btn.textContent = 'متأكد؟ اضغط تاني';
    setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.textContent = 'مسح'; } }, 4000);
    return;
  }
  state = defaultState();
  save();
  renderTopbar(); renderStations(); renderSettings();
  toast('تم مسح كل البيانات');
}

/* ---------------- الأحداث ---------------- */
document.addEventListener('click', e => {
  const back = e.target.closest('[data-backdrop]');
  if (back && e.target === back) { closeSheet(); return; }

  const tabBtn = e.target.closest('#tabbar .tab');
  if (tabBtn) { setTab(tabBtn.dataset.tab); return; }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id;

  switch (action) {
    case 'sheet-close': closeSheet(); break;
    case 'start-open': startSheet(id); break;
    case 'dur-pick': {
      ui.draftDuration = Number(el.dataset.min) || 0;
      const c = $('#durCustom'); if (c) c.value = '';
      refreshDurChips();
      break;
    }
    case 'start-confirm': startSession(id); break;
    case 'pause': pauseSession(id); break;
    case 'resume': resumeSession(id); break;
    case 'set-time': timeSheet(id); break;
    case 'time-save': saveTime(id); break;
    case 'cafe': cafeSheet(id); break;
    case 'menu-add': addMenuToSession(ui.draftStation, el.dataset.mid); break;
    case 'cart-inc': changeQty(ui.draftStation, el.dataset.oid, 1); break;
    case 'cart-dec': changeQty(ui.draftStation, el.dataset.oid, -1); break;
    case 'custom-add': addCustom(id); break;
    case 'close-open': closeSheetOpen(id); break;
    case 'invoice-print': printInvoice(); break;
    case 'invoice-confirm': confirmClose(); break;
    case 'invoice-reprint': reprint(el.dataset.no); break;
    case 'station-add': addStation(); break;
    case 'station-del': delStation(id); break;
    case 'menu-create': createMenuItem(); break;
    case 'menu-del': delMenuItem(id); break;
    case 'export': exportData(); break;
    case 'import': { const f = $('#importFile'); if (f) f.click(); break; }
    case 'reset': resetData(el); break;
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'durCustom') {
    const res = L.coerceMinutes(e.target.value);
    ui.draftDuration = res.ok ? (res.value || 0) : ui.draftDuration;
    refreshDurChips();
  }
});

document.addEventListener('blur', e => {
  if (e.target.id === 'durCustom') {
    const res = L.coerceMinutes(e.target.value);
    if (!res.ok) { toast(res.message, 'err'); e.target.value = ''; }
  }
}, true);

document.addEventListener('change', e => {
  const t = e.target;

  if (t.id === 'importFile' && t.files && t.files[0]) { importData(t.files[0]); return; }

  const set = t.dataset.set;
  if (set) {
    const res = L.coerceSetting(set, t.value);
    if (!res.ok) {
      toast(res.message, 'err');
      t.value = state.settings[set];
      return;
    }
    state.settings[set] = res.value;
    t.value = res.value;
    save();
    renderTopbar();
    renderStations();
    return;
  }

  if (t.dataset.stName !== undefined) {
    const st = stationById(t.dataset.stName);
    if (st) { st.name = t.value.trim() || st.name; save(); renderStations(); }
    return;
  }
  if (t.dataset.stKind !== undefined) {
    const st = stationById(t.dataset.stKind);
    if (st) { st.kind = t.value.trim(); save(); renderStations(); }
    return;
  }
  if (t.dataset.stRate !== undefined) {
    const st = stationById(t.dataset.stRate);
    if (st) {
      const res = L.coerceMoney(t.value, 'سعر الساعة');
      if (!res.ok) { toast(res.message, 'err'); t.value = st.rate; return; }
      st.rate = res.value;
      t.value = res.value;
      save(); renderStations();
    }
    return;
  }
  if (t.dataset.mName !== undefined) {
    const m = state.menu.find(x => x.id === t.dataset.mName);
    if (m) { m.name = t.value.trim() || m.name; save(); }
    return;
  }
  if (t.dataset.mPrice !== undefined) {
    const m = state.menu.find(x => x.id === t.dataset.mPrice);
    if (m) {
      const res = L.coerceMoney(t.value, 'السعر');
      if (!res.ok) { toast(res.message, 'err'); t.value = m.price; return; }
      m.price = res.value;
      t.value = res.value;
      save();
    }
    return;
  }
  if (t.dataset.mCat !== undefined) {
    const m = state.menu.find(x => x.id === t.dataset.mCat);
    if (m) { m.cat = t.value.trim() || 'متنوع'; save(); }
    return;
  }
  if (t.dataset.mEmoji !== undefined) {
    const m = state.menu.find(x => x.id === t.dataset.mEmoji);
    if (m) { m.emoji = t.value.trim(); save(); }
    return;
  }
});



/* ---------------- تشغيل ---------------- */
let timerId = null;
function startTimer() {
  if (timerId) return;
  timerId = setInterval(tick, 1000);
}
function stopTimer() {
  if (timerId) { clearInterval(timerId); timerId = null; }
}

function showFatal(message) {
  const el = document.getElementById('appError');
  if (!el) return;
  el.classList.remove('hidden');
  el.querySelector('span').textContent = message;
}

window.addEventListener('error', e => {
  console.error(e.error || e.message);
  showFatal('حصل خطأ غير متوقع. الشغل اللي عملته قبل كده محفوظ. جرّب تعمل تحديث للصفحة.');
});
window.addEventListener('unhandledrejection', e => {
  console.error(e.reason);
  showFatal('حصل خطأ غير متوقع. جرّب تعمل تحديث للصفحة.');
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopTimer();
  else { startTimer(); tick(); }
});

function init() {
  try {
    renderTopbar();
    setTab('stations');
    renderStorageBanner();
    if (storageNotice) setTimeout(() => toast(storageNotice, 'err'), 700);
    tick();
    startTimer();
  } catch (e) {
    console.error(e);
    showFatal('الصفحة مش قادرة تفتح البيانات. جرّب تحديث الصفحة، ولو المشكلة كملت فيه زرار مسح البيانات في الإعدادات.');
  }
}

try { init(); } catch (e) { console.error(e); }
