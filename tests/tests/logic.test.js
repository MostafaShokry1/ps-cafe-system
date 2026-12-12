'use strict';
/* اختبارات منطق النظام — تشغيل: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert');
const L = require('../logic.js');

const MIN = 60000;
const settings = (over = {}) => ({ ...L.defaultSettings(), ...over });

/* ---------------- الحساب والتقريب ---------------- */
test('الحساب بالدقيقة: 34:01 بتتحسب 35 دقيقة', () => {
  assert.equal(L.billableMinutes(34 * MIN + 1000, settings()), 35);
  assert.equal(L.billableMinutes(34 * MIN, settings()), 34);
  assert.equal(L.billableMinutes(0, settings()), 0);
});

test('التقريب لكل 15 دقيقة: أي جزء من الربع بيتحسب ربع كامل', () => {
  const s = settings({ roundStep: 15 });
  assert.equal(L.billableMinutes(1 * MIN, s), 15);
  assert.equal(L.billableMinutes(15 * MIN, s), 15);
  assert.equal(L.billableMinutes(15 * MIN + 1000, s), 30);
  assert.equal(L.billableMinutes(61 * MIN, s), 75);
});

test('التقريب لكل ساعة', () => {
  const s = settings({ roundStep: 60 });
  assert.equal(L.billableMinutes(5 * MIN, s), 60);
  assert.equal(L.billableMinutes(60 * MIN, s), 60);
  assert.equal(L.billableMinutes(61 * MIN, s), 120);
});

test('أقل مدة محسوبة بترفع الفاتورة للحد الأدنى', () => {
  const s = settings({ minMinutes: 30 });
  assert.equal(L.billableMinutes(3 * MIN, s), 30);
  assert.equal(L.billableMinutes(45 * MIN, s), 45);
  assert.equal(L.billableMinutes(0, s), 0, 'جلسة لسه ما بدأتش ملهاش حد أدنى');
});

test('تكلفة الوقت: 40 ج.م/ساعة لمدة 42 دقيقة = 28 ج.م', () => {
  assert.equal(L.timeCost(42 * MIN, 40, settings()), 28);
  assert.equal(L.timeCost(30 * MIN, 40, settings()), 20);
  assert.equal(L.timeCost(0, 40, settings()), 0);
  assert.equal(L.timeCost(42 * MIN, 40, settings({ roundStep: 15 })), 30, '45 دقيقة × 40/60');
});

test('مدخلات غلط في الحساب مابتكسرش البرنامج', () => {
  assert.equal(L.billableMinutes(NaN, settings()), 0);
  assert.equal(L.billableMinutes(-5000, settings()), 0);
  assert.equal(L.timeCost(10 * MIN, NaN, settings()), 0);
  assert.equal(L.timeCost(10 * MIN, -40, settings()), 0, 'السعر السالب بيتعامل كصفر');
  assert.equal(L.timeCost(10 * MIN, 40, {}), 6.67, 'إعدادات ناقصة بتستخدم الافتراضي');
});

/* ---------------- الوقت والجلسات ---------------- */
test('الوقت بيكمل بعد التوقف والاستئناف من غير ما يضيع', () => {
  const t0 = 1000000;
  const s = L.newSession('st1', t0, 60);
  assert.equal(L.elapsedOf(s, t0 + 10 * MIN), 10 * MIN);
  s.elapsedMs = L.elapsedOf(s, t0 + 10 * MIN);
  s.runningSince = null;                       // إيقاف مؤقت
  assert.equal(L.elapsedOf(s, t0 + 40 * MIN), 10 * MIN, 'الوقت واقف أثناء التوقف');
  s.runningSince = t0 + 40 * MIN;              // استئناف
  assert.equal(L.elapsedOf(s, t0 + 55 * MIN), 25 * MIN);
});

test('الجلسة الشغالة بعد إغلاق الجهاز بتتقرأ من التوقيت الحقيقي', () => {
  const t0 = 1000000;
  const s = L.newSession('st1', t0, null);
  const saved = JSON.parse(JSON.stringify(s));  // كأن الصفحة اتقفلت وفتحت
  assert.equal(L.elapsedOf(saved, t0 + 90 * MIN), 90 * MIN);
});

test('ساعة الجهاز رجعت لورا: مفيش وقت سالب', () => {
  const t0 = 5000000;
  const s = { startedAt: t0, elapsedMs: 5 * MIN, runningSince: t0 + 60000 };
  assert.equal(L.elapsedOf(s, t0), 5 * MIN);
  assert.equal(L.elapsedOf(s, t0 - 999999), 5 * MIN);
});

test('حالة الخطة: تحذير قبل النهاية و«الوقت خلص» بعدها', () => {
  const t0 = 0;
  const s = L.newSession('st1', t0, 60);
  const st = settings({ warnMinutes: 5 });
  assert.equal(L.planState(s, 10 * MIN, st).alert, 'none');
  assert.equal(L.planState(s, 54 * MIN, st).alert, 'none');
  assert.equal(L.planState(s, 56 * MIN, st).alert, 'warn');
  assert.equal(L.planState(s, 61 * MIN, st).alert, 'over');
  assert.equal(L.planState(s, 61 * MIN, st).remainMs, -1 * MIN);
  assert.equal(L.planState({ ...s, plannedMinutes: null }, 61 * MIN, st).alert, 'none', 'الوقت المفتوح مالوش عدّاد');
});

test('حالة الجهاز', () => {
  assert.equal(L.statusOf(null), 'free');
  assert.equal(L.statusOf({ runningSince: 123 }), 'running');
  assert.equal(L.statusOf({ runningSince: null }), 'paused');
});

/* ---------------- الكافيه ---------------- */
test('حساب طلبات الكافيه', () => {
  assert.equal(L.ordersTotal([]), 0);
  assert.equal(L.ordersTotal([{ price: 15, qty: 2 }, { price: 10, qty: 1 }]), 40);
  assert.equal(L.ordersTotal([{ price: 15, qty: 0 }]), 0);
  assert.equal(L.ordersTotal([{ price: '15', qty: '2' }]), 30, 'نصوص بتتحول لأرقام');
  assert.equal(L.ordersTotal(null), 0);
});

test('فاتورة كاملة: وقت + كافيه', () => {
  const t0 = 1000000;
  const st = { id: 'st1', name: 'جهاز 1', rate: 40 };
  const ses = L.newSession('st1', t0, 90);
  ses.orders = [
    { id: 'o1', name: 'بيبسي', price: 15, qty: 2 },
    { id: 'o2', name: 'شيبسي', price: 10, qty: 1 }
  ];
  const inv = L.buildInvoice(st, ses, t0 + 42 * MIN, settings(), 1001);
  assert.equal(inv.billMinutes, 42);
  assert.equal(inv.timeCost, 28);
  assert.equal(inv.ordersTotal, 40);
  assert.equal(inv.total, 68);
  assert.equal(inv.no, 1001);
  assert.equal(inv.orders[0].total, 30);
});

/* ---------------- التحقق من الإدخال ---------------- */
test('الأسعار: أرقام صحيحة، سالب، نصوص، أرقام عربية', () => {
  assert.deepEqual(L.coerceMoney('40'), { ok: true, value: 40 });
  assert.equal(L.coerceMoney('٤٠').value, 40, 'أرقام عربية');
  assert.equal(L.coerceMoney('15.5').value, 15.5);
  assert.equal(L.coerceMoney('').ok, false);
  assert.equal(L.coerceMoney('abc').ok, false);
  assert.equal(L.coerceMoney(-5).ok, false);
  assert.equal(L.coerceMoney(999999).ok, false);
});

test('المدد: صفر = مفتوح، وحد أقصى 24 ساعة', () => {
  assert.deepEqual(L.coerceMinutes('0'), { ok: true, value: null });
  assert.equal(L.coerceMinutes('45').value, 45);
  assert.equal(L.coerceMinutes('').ok, false);
  assert.equal(L.coerceMinutes('-10').ok, false);
  assert.equal(L.coerceMinutes('5000').ok, false);
  assert.equal(L.coerceMinutes('90.7').value, 91);
});

test('إعدادات المحل: حدود واضحة ورسالة عربية', () => {
  assert.equal(L.coerceSetting('hourlyRate', '35').value, 35);
  assert.equal(L.coerceSetting('hourlyRate', '-1').ok, false);
  assert.equal(L.coerceSetting('roundStep', '15').value, 15);
  assert.equal(L.coerceSetting('roundStep', '7').ok, false);
  assert.equal(L.coerceSetting('minMinutes', '30').value, 30);
  assert.equal(L.coerceSetting('warnMinutes', '999').ok, false);
  assert.equal(L.coerceSetting('shopName', '  كافيه النور  ').value, 'كافيه النور');
  const bad = L.coerceSetting('hourlyRate', 'abc');
  assert.equal(bad.ok, false);
  assert.ok(bad.message.length > 3 && !/[a-zA-Z]{4}/.test(bad.message), 'رسالة عربية مش إنجليزي');
});

/* ---------------- التخزين والبيانات القديمة ---------------- */
test('بيانات تالفة أو فاضية بترجع حالة سليمة', () => {
  for (const bad of [null, undefined, 'x', 42, [], {}]) {
    const { state } = L.normalizeState(bad);
    assert.equal(state.version, L.VERSION);
    assert.ok(state.stations.length >= 1);
    assert.ok(state.menu.length >= 1);
    assert.equal(typeof state.settings.hourlyRate, 'number');
  }
});

test('ترحيل بيانات نسخة 1 من غير version', () => {
  const legacy = {
    settings: { shopName: 'كافيه الأصدقاء', hourlyRate: 40, roundStep: 1, minMinutes: 0, warnMinutes: 5, currency: 'ج.م', receiptFooter: 'شكراً', receiptPhone: '' },
    stations: [{ id: 'st1', name: 'جهاز 1', kind: 'PS5', rate: 40 }],
    menu: [{ id: 'm1', name: 'شاي', price: 10, cat: 'مشروبات', emoji: '🫖' }],
    sessions: { st1: { id: 's1', stationId: 'st1', startedAt: Date.now() - 60000, elapsedMs: 0, runningSince: Date.now() - 60000, plannedMinutes: 60, orders: [] } },
    invoices: [{ no: 1001, stationName: 'جهاز 1', closedAt: Date.now() - 1000, total: 20, timeCost: 10, ordersTotal: 10, orders: [] }],
    nextInvoice: 1002
  };
  const { state, warnings } = L.normalizeState(legacy);
  assert.equal(state.version, L.VERSION, 'النسخة اتحدثت');
  assert.equal(state.settings.shopName, 'كافيه الأصدقاء', 'البيانات القديمة محفوظة');
  assert.ok(state.sessions.st1, 'الجلسة الشغالة فضلت');
  assert.equal(state.nextInvoice, 1002);
  assert.deepEqual(warnings, []);
});

test('جلسة لجهاز مش موجود بتتشال، وإعدادات غلط بترجع للافتراضي', () => {
  const raw = {
    settings: { hourlyRate: 'غالي', roundStep: 7 },
    stations: [{ id: 'st1', name: 'جهاز 1', rate: 40 }],
    sessions: { stX: { startedAt: 1, elapsedMs: 0, runningSince: 1, orders: [] } },
    invoices: [],
    menu: []
  };
  const { state, warnings } = L.normalizeState(raw);
  assert.equal(state.sessions.stX, undefined);
  assert.equal(state.settings.hourlyRate, L.defaultSettings().hourlyRate);
  assert.equal(state.settings.roundStep, 1);
  assert.ok(warnings.length >= 2, 'فيه تحذيرات للمستخدم');
});

test('الفواتير بتترتب، والرقم الجديد بيكمل من آخر فاتورة', () => {
  const now = Date.now();
  const raw = {
    ...L.defaultState(),
    invoices: [
      { no: 1005, closedAt: now - 5000, total: 10, timeCost: 10, ordersTotal: 0, orders: [] },
      { no: 1009, closedAt: now - 1000, total: 20, timeCost: 20, ordersTotal: 0, orders: [] },
      { no: 1007, closedAt: now - 3000, total: 30, timeCost: 30, ordersTotal: 0, orders: [] },
      { broken: true }
    ],
    nextInvoice: 1006
  };
  const { state } = L.normalizeState(raw);
  assert.equal(state.invoices.length, 3, 'الفاتورة التالفة اتشالت');
  assert.deepEqual(state.invoices.map(i => i.no), [1009, 1007, 1005], 'الأحدث الأول');
  assert.equal(state.nextInvoice, 1010, 'الترقيم بيكمل من آخر فاتورة');
});

test('ملخص اليوم: الدخل والوقت والكافيه والأكثر طلباً', () => {
  const now = Date.now();
  const key = L.dayKey(now);
  const inv = (no, total, time, cafe, orders, ago = 1000) => ({ no, closedAt: now - ago, total, timeCost: time, ordersTotal: cafe, orders });
  const invoices = [
    inv(1001, 68, 28, 40, [{ name: 'بيبسي', price: 15, qty: 2 }, { name: 'شيبسي', price: 10, qty: 1 }]),
    inv(1002, 40, 40, 0, []),
    { ...inv(1003, 999, 999, 0, []), closedAt: now - 3 * 24 * 3600 * 1000 }  // يوم تاني
  ];
  const day = L.summarizeDay(invoices, key);
  assert.equal(day.count, 2, 'فواتير النهاردة بس');
  assert.equal(day.total, 108);
  assert.equal(day.time, 68);
  assert.equal(day.cafe, 40);
  assert.equal(day.top[0].name, 'بيبسي');
  assert.equal(day.top[0].qty, 2);
});

/* ---------------- سيناريو كامل ---------------- */
test('سيناريو كامل: فتح جهاز، طلبات، إيقاف، استئناف، قفل ودفع', () => {
  const st = { id: 'st1', name: 'جهاز 1', rate: 40 };
  const t0 = 1000000;
  let state = L.defaultState();
  state.stations = [st];

  // 1) بدء جلسة 60 دقيقة
  state.sessions.st1 = L.newSession('st1', t0, 60);
  assert.equal(L.statusOf(state.sessions.st1), 'running');

  // 2) بعد 20 دقيقة: طلبين
  let ses = state.sessions.st1;
  ses.orders.push({ id: 'o1', menuId: 'm4', name: 'بيبسي', price: 15, qty: 2 });
  ses.orders.push({ id: 'o2', menuId: 'm11', name: 'اندومي', price: 25, qty: 1 });
  assert.equal(L.ordersTotal(ses.orders), 55);

  // 3) إيقاف مؤقت بعد 25 دقيقة ثم استئناف بعد 10 دقايق
  ses.elapsedMs = L.elapsedOf(ses, t0 + 25 * MIN);
  ses.runningSince = null;
  assert.equal(L.statusOf(ses), 'paused');
  ses.runningSince = t0 + 35 * MIN;

  // 4) قفل بعد 75 دقيقة من البداية (50 دقيقة وقت فعلي)
  const closedAt = t0 + 75 * MIN;
  const inv = L.buildInvoice(st, ses, closedAt, state.settings, state.nextInvoice);
  // 75 دقيقة من البداية ناقص 10 دقايق إيقاف = 65 دقيقة وقت فعلي
  assert.equal(inv.billMinutes, 65);
  assert.equal(inv.timeCost, 43.33);
  assert.equal(inv.ordersTotal, 55);
  assert.equal(inv.total, 98.33);

  // 5) الفاتورة اتسجلت والجهاز رجع فاضي
  state.invoices.unshift(inv);
  state.nextInvoice = state.nextInvoice + 1;
  delete state.sessions.st1;
  assert.equal(L.statusOf(state.sessions.st1), 'free');
  assert.equal(state.invoices.length, 1);
  assert.equal(state.nextInvoice, 1002);

  // 6) البيانات المحفوظة بترجع زي ما هي
  const { state: reloaded } = L.normalizeState(JSON.parse(JSON.stringify(state)));
  assert.equal(reloaded.invoices[0].total, 98.33);
  assert.equal(reloaded.nextInvoice, 1002);
  assert.equal(Object.keys(reloaded.sessions).length, 0);
});
