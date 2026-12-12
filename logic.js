/* منطق النظام النقي — بدون DOM — يستخدمه التطبيق والاختبارات */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PSCafeLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 2;
  const MAX_ELAPSED = 7 * 24 * 60 * 60 * 1000;   // أسبوع: أقصى مدة جلسة معقولة
  const ROUND_STEPS = [1, 5, 10, 15, 30, 60];

  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const uid = p => p + '-' + Math.random().toString(36).slice(2, 9);

  /* ---------------- القيم الافتراضية ---------------- */
  function defaultSettings() {
    return {
      shopName: 'كافيه وبلايستيشن',
      currency: 'ج.م',
      hourlyRate: 30,
      roundStep: 1,
      minMinutes: 0,
      warnMinutes: 5,
      receiptFooter: 'شكراً لزيارتكم — نتمنى لكم وقتاً ممتعاً',
      receiptPhone: ''
    };
  }

  function defaultStations() {
    return [
      { id: 'st1', name: 'جهاز 1', kind: 'PS5', rate: 40 },
      { id: 'st2', name: 'جهاز 2', kind: 'PS5', rate: 40 },
      { id: 'st3', name: 'جهاز 3', kind: 'PS5', rate: 40 },
      { id: 'st4', name: 'جهاز 4', kind: 'PS4', rate: 30 },
      { id: 'st5', name: 'جهاز 5', kind: 'PS4', rate: 30 },
      { id: 'st6', name: 'جهاز 6', kind: 'PS4', rate: 30 }
    ];
  }

  function defaultMenu() {
    return [
      { id: 'm1', name: 'شاي', price: 10, cat: 'مشروبات', emoji: '🫖' },
      { id: 'm2', name: 'قهوة تركي', price: 20, cat: 'مشروبات', emoji: '☕' },
      { id: 'm3', name: 'نسكافيه', price: 25, cat: 'مشروبات', emoji: '☕' },
      { id: 'm4', name: 'بيبسي', price: 15, cat: 'مشروبات', emoji: '🥤' },
      { id: 'm5', name: 'كوكاكولا', price: 15, cat: 'مشروبات', emoji: '🥤' },
      { id: 'm6', name: 'مياه', price: 5, cat: 'مشروبات', emoji: '💧' },
      { id: 'm7', name: 'عصير مانجو', price: 30, cat: 'مشروبات', emoji: '🥭' },
      { id: 'm8', name: 'شيبسي', price: 10, cat: 'سناكس', emoji: '🍟' },
      { id: 'm9', name: 'بسكويت', price: 10, cat: 'سناكس', emoji: '🍪' },
      { id: 'm10', name: 'شوكولاتة', price: 20, cat: 'سناكس', emoji: '🍫' },
      { id: 'm11', name: 'اندومي', price: 25, cat: 'أكل', emoji: '🍜' },
      { id: 'm12', name: 'ساندوتش جبنة', price: 30, cat: 'أكل', emoji: '🥪' },
      { id: 'm13', name: 'توست', price: 25, cat: 'أكل', emoji: '🍞' },
      { id: 'm14', name: 'برجر', price: 55, cat: 'أكل', emoji: '🍔' }
    ];
  }

  function defaultState() {
    return {
      version: VERSION,
      settings: defaultSettings(),
      stations: defaultStations(),
      menu: defaultMenu(),
      sessions: {},
      invoices: [],
      nextInvoice: 1001
    };
  }

  /* ---------------- تحقق من الإدخال ---------------- */
  const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
  function toNumber(raw) {
    if (typeof raw === 'number') return raw;
    const s = String(raw == null ? '' : raw)
      .replace(/[٠-٩]/g, d => String(AR_DIGITS.indexOf(d)))
      .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[,\s]/g, '')
      .trim();
    if (!s) return NaN;
    return Number(s);
  }

  const NUM_LIMITS = {
    hourlyRate: [0, 10000, 'سعر الساعة'],
    minMinutes: [0, 600, 'أقل مدة محسوبة'],
    warnMinutes: [0, 120, 'دقايق التنبيه']
  };

  function coerceSetting(key, raw) {
    const base = defaultSettings()[key];
    if (typeof base === 'string') {
      const v = String(raw == null ? '' : raw).trim();
      return { ok: true, value: v.slice(0, 120) };
    }
    const n = toNumber(raw);
    if (!Number.isFinite(n)) return { ok: false, message: 'اكتب رقم صحيح' };
    if (key === 'roundStep') {
      const step = Math.round(n);
      if (!ROUND_STEPS.includes(step)) return { ok: false, message: 'خطوة الحساب لازم تكون من الاختيارات' };
      return { ok: true, value: step };
    }
    const [lo, hi, label] = NUM_LIMITS[key] || [0, 1e9, 'القيمة'];
    if (n < lo || n > hi) return { ok: false, message: `${label} لازم تكون بين ${lo} و ${hi}` };
    return { ok: true, value: key === 'minMinutes' || key === 'warnMinutes' ? Math.round(n) : round2(n) };
  }

  function coerceMoney(raw, label = 'السعر') {
    const n = toNumber(raw);
    if (!Number.isFinite(n)) return { ok: false, message: 'اكتب ' + label + ' صح' };
    if (n < 0) return { ok: false, message: label + ' مينفعش يكون بالسالب' };
    if (n > 100000) return { ok: false, message: label + ' كبير أوي، راجع الرقم' };
    return { ok: true, value: round2(n) };
  }

  function coerceMinutes(raw) {
    const n = toNumber(raw);
    if (!Number.isFinite(n)) return { ok: false, message: 'اكتب عدد دقايق صحيح' };
    if (n < 0) return { ok: false, message: 'المدة مينفعش تكون بالسالب' };
    if (n === 0) return { ok: true, value: null };
    if (n > 1440) return { ok: false, message: 'أقصى مدة 1440 دقيقة (24 ساعة)' };
    return { ok: true, value: Math.round(n) };
  }

  /* ---------------- حساب الوقت والفلوس ---------------- */
  function elapsedOf(session, now) {
    if (!session) return 0;
    const running = session.runningSince != null && isNum(session.runningSince)
      ? Math.max(0, now - session.runningSince) : 0;
    return clamp((Number(session.elapsedMs) || 0) + running, 0, MAX_ELAPSED);
  }

  function billableMinutes(ms, settings) {
    if (!isNum(ms) || ms <= 0) return 0;
    const s = settings || {};
    const step = ROUND_STEPS.includes(Number(s.roundStep)) ? Number(s.roundStep) : 1;
    const mins = ms / 60000;
    let billable = Math.ceil(mins / step) * step;
    const minM = clamp(Number(s.minMinutes) || 0, 0, 600);
    if (billable > 0 && minM > 0) billable = Math.max(billable, minM);
    return billable;
  }

  function timeCost(ms, rate, settings) {
    const r = clamp(Number(rate) || 0, 0, 10000);
    return round2(billableMinutes(ms, settings) * r / 60);
  }

  function ordersTotal(orders) {
    if (!Array.isArray(orders)) return 0;
    return round2(orders.reduce((a, o) => a + (Number(o.price) || 0) * (Number(o.qty) || 0), 0));
  }

  function planState(session, now, settings) {
    if (!session || !session.plannedMinutes) return { alert: 'none', remainMs: null };
    const remainMs = session.plannedMinutes * 60000 - elapsedOf(session, now);
    const warnMs = clamp(Number((settings || {}).warnMinutes) || 0, 0, 120) * 60000;
    if (remainMs <= 0) return { alert: 'over', remainMs };
    if (remainMs <= warnMs) return { alert: 'warn', remainMs };
    return { alert: 'none', remainMs };
  }

  function statusOf(session) {
    if (!session) return 'free';
    return session.runningSince ? 'running' : 'paused';
  }

  /* ---------------- جلسات وفواتير ---------------- */
  function newSession(stationId, now, plannedMinutes) {
    return {
      id: uid('ses'),
      stationId,
      startedAt: now,
      elapsedMs: 0,
      runningSince: now,
      plannedMinutes: plannedMinutes || null,
      orders: []
    };
  }

  function buildInvoice(station, session, now, settings, invoiceNo) {
    const ms = elapsedOf(session, now);
    const mins = billableMinutes(ms, settings);
    const rate = clamp(Number(station && station.rate) || 0, 0, 10000);
    const timeCostValue = round2(mins * rate / 60);
    const orders = (session.orders || []).map(o => ({
      id: o.id, menuId: o.menuId || null, name: String(o.name),
      price: round2(o.price), qty: Number(o.qty) || 0,
      total: round2((Number(o.price) || 0) * (Number(o.qty) || 0))
    }));
    const ordersSum = round2(orders.reduce((a, o) => a + o.total, 0));
    return {
      no: invoiceNo,
      stationId: station.id,
      stationName: station.name,
      startedAt: session.startedAt,
      closedAt: now,
      elapsedMs: ms,
      billMinutes: mins,
      rate,
      timeCost: timeCostValue,
      orders,
      ordersTotal: ordersSum,
      total: round2(timeCostValue + ordersSum)
    };
  }

  /* ---------------- قراءة البيانات القديمة/التالفة ---------------- */
  function normalizeState(raw) {
    const warnings = [];
    const base = defaultState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { state: base, warnings: ['البيانات المحفوظة كانت تالفة، بدأنا من جديد'], repaired: true };
    }
    const version = isNum(raw.version) ? raw.version : 1;
    if (version > VERSION) warnings.push('البيانات محفوظة بنسخة أحدث من البرنامج — فتحناها بأفضل شكل ممكن');

    const state = { ...base };
    state.version = VERSION;

    // الإعدادات
    const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    state.settings = { ...base.settings };
    Object.keys(base.settings).forEach(key => {
      if (!(key in rawSettings)) return;
      const res = coerceSetting(key, rawSettings[key]);
      if (res.ok) state.settings[key] = res.value;
      else { warnings.push('قيمة غير صالحة في الإعدادات (' + key + ') — رجعنا للافتراضي'); }
    });

    // الأجهزة
    const stations = Array.isArray(raw.stations) ? raw.stations : [];
    state.stations = stations
      .filter(st => st && typeof st === 'object' && (st.id || st.name))
      .map((st, i) => ({
        id: String(st.id || ('st' + (i + 1))),
        name: String(st.name || ('جهاز ' + (i + 1))).slice(0, 40),
        kind: String(st.kind || '').slice(0, 12),
        rate: clamp(Number(st.rate) || 0, 0, 10000)
      }));
    if (!state.stations.length) {
      state.stations = base.stations;
      if (stations.length) warnings.push('الأجهزة المحفوظة كانت تالفة — رجعنا الأجهزة الافتراضية');
    }

    // المنيو
    const menu = Array.isArray(raw.menu) ? raw.menu : [];
    state.menu = menu
      .filter(m => m && typeof m === 'object' && m.name)
      .map((m, i) => ({
        id: String(m.id || ('m' + (i + 1))),
        name: String(m.name).slice(0, 40),
        price: clamp(Number(m.price) || 0, 0, 100000),
        cat: String(m.cat || 'متنوع').slice(0, 20),
        emoji: String(m.emoji || '').slice(0, 4)
      }));
    if (!state.menu.length) state.menu = base.menu;

    // الجلسات
    const ids = new Set(state.stations.map(s => s.id));
    const sessions = raw.sessions && typeof raw.sessions === 'object' ? raw.sessions : {};
    let dropped = 0;
    Object.keys(sessions).forEach(sid => {
      const ses = sessions[sid];
      if (!ids.has(sid) || !ses || typeof ses !== 'object') { dropped++; return; }
      const planned = ses.plannedMinutes == null ? null : coerceMinutes(ses.plannedMinutes);
      state.sessions[sid] = {
        id: String(ses.id || uid('ses')),
        stationId: sid,
        startedAt: isNum(Number(ses.startedAt)) ? Number(ses.startedAt) : Date.now(),
        elapsedMs: clamp(Number(ses.elapsedMs) || 0, 0, MAX_ELAPSED),
        runningSince: Number(ses.runningSince) > 0 ? Number(ses.runningSince) : null,
        plannedMinutes: planned && planned.ok ? planned.value : null,
        orders: (Array.isArray(ses.orders) ? ses.orders : [])
          .filter(o => o && o.name)
          .map(o => ({
            id: String(o.id || uid('o')),
            menuId: o.menuId || null,
            name: String(o.name).slice(0, 60),
            price: clamp(Number(o.price) || 0, 0, 100000),
            qty: clamp(Math.round(Number(o.qty)) || 1, 1, 999)
          }))
      };
    });
    if (dropped) warnings.push(dropped + ' جلسة مرتبطة بأجهزة مش موجودة اتشالت');

    // الفواتير
    const invoices = Array.isArray(raw.invoices) ? raw.invoices : [];
    state.invoices = invoices
      .filter(inv => inv && typeof inv === 'object' && isNum(Number(inv.total)) && Number(inv.closedAt) > 0)
      .map(inv => ({
        ...inv,
        no: Number(inv.no) || 0,
        total: round2(inv.total),
        timeCost: round2(inv.timeCost),
        ordersTotal: round2(inv.ordersTotal),
        closedAt: Number(inv.closedAt),
        orders: Array.isArray(inv.orders) ? inv.orders : []
      }))
      .sort((a, b) => b.closedAt - a.closedAt)
      .slice(0, 800);

    const maxNo = state.invoices.reduce((m, i) => Math.max(m, i.no), 1000);
    const storedNext = Number(raw.nextInvoice) || 0;
    state.nextInvoice = Math.max(storedNext, maxNo + 1, 1001);

    return { state, warnings, repaired: warnings.length > 0 };
  }

  /* ---------------- ملخص اليوم ---------------- */
  function dayKey(ts) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function summarizeDay(invoices, key) {
    const list = (invoices || []).filter(i => dayKey(i.closedAt) === key);
    const total = round2(list.reduce((a, i) => a + i.total, 0));
    const time = round2(list.reduce((a, i) => a + i.timeCost, 0));
    const cafe = round2(list.reduce((a, i) => a + i.ordersTotal, 0));
    const items = {};
    list.forEach(inv => (inv.orders || []).forEach(o => {
      const name = o.name;
      if (!items[name]) items[name] = { qty: 0, rev: 0 };
      items[name].qty += Number(o.qty) || 0;
      items[name].rev += (Number(o.price) || 0) * (Number(o.qty) || 0);
    }));
    const top = Object.keys(items)
      .map(name => ({ name, qty: items[name].qty, rev: round2(items[name].rev) }))
      .sort((a, b) => b.qty - a.qty || b.rev - a.rev)
      .slice(0, 6);
    return { count: list.length, total, time, cafe, top };
  }

  return {
    VERSION, ROUND_STEPS, MAX_ELAPSED,
    round2, clamp, uid, toNumber,
    defaultSettings, defaultStations, defaultMenu, defaultState,
    coerceSetting, coerceMoney, coerceMinutes,
    elapsedOf, billableMinutes, timeCost, ordersTotal, planState, statusOf,
    newSession, buildInvoice, normalizeState, dayKey, summarizeDay
  };
});
