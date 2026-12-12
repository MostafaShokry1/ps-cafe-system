'use strict';
/* اختبار شامل في متصفح حقيقي — تشغيل: node tests/e2e.mjs  (محتاج Chrome مثبّت) */
import { startServer, findChrome, launchChrome, connect, openPage, sleep, errorsFrom } from './lib/browser.mjs';

const results = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  → ' + detail : ''));
}

const chromeBin = findChrome();
if (!chromeBin) {
  console.log('SKIP: مفيش Chrome على الجهاز. حدد المسار بـ CHROME_BIN=... وأعد المحاولة.');
  process.exit(0);
}

const server = await startServer();
const chrome = await launchChrome(chromeBin);
const cdp = await connect(chrome.wsUrl);
let page;

try {
  page = await openPage(cdp, server.url + '/index.html');
  await sleep(600);

  /* 1) التحميل الأساسي */
  check('الصفحة بتفتح وفيها 6 أجهزة', (await page.evaluate(`document.querySelectorAll('.station').length`)) === 6);
  check('عنوان المحل ظاهر', !!(await page.evaluate(`document.querySelector('#shopName').textContent.trim()`)));
  check('مفيش أخطاء JS وقت التحميل', errorsFrom(cdp).length === 0, JSON.stringify(errorsFrom(cdp)).slice(0, 160));

  /* 2) بدء جلسة بوقت محدد */
  await page.evaluate(`document.querySelector('[data-card="st1"] [data-action="start-open"]').click()`);
  await page.waitFor(`!!document.querySelector('.sheet')`);
  await page.evaluate(`document.querySelector('[data-action="dur-pick"][data-min="90"]').click()`);
  await page.evaluate(`document.querySelector('[data-action="start-confirm"]').click()`);
  await page.waitFor(`document.querySelector('[data-card="st1"]').dataset.status === 'running'`);
  const planned = await page.evaluate(`state.sessions.st1.plannedMinutes`);
  check('الجلسة بدأت والوقت المحدد اتسجل', planned === 90, 'planned=' + planned);

  /* 3) طلبات الكافيه */
  await page.evaluate(`document.querySelector('[data-card="st1"] [data-action="cafe"]').click()`);
  await page.waitFor(`!!document.querySelector('#cafeMenu')`);
  await page.evaluate(`
    document.querySelector('[data-action="menu-add"][data-mid="m4"]').click();
    document.querySelector('[data-action="menu-add"][data-mid="m4"]').click();
    document.querySelector('[data-action="menu-add"][data-mid="m11"]').click();
  `);
  await sleep(250);
  const orders = await page.evaluate(`state.sessions.st1.orders.map(o => o.name + ':' + o.qty).join(',')`);
  const cafeTotal = await page.evaluate(`document.querySelector('#cafeTotal').textContent.trim()`);
  check('الطلبات اتضافت على الجهاز', orders === 'بيبسي:2,اندومي:1', orders);
  check('إجمالي الكافيه صح', cafeTotal.includes('55'), cafeTotal);

  /* 4) إدخال غلط مرفوض */
  await page.evaluate(`document.querySelector('[data-action="sheet-close"]').click()`);
  await sleep(200);
  await page.evaluate(`document.querySelector('#tabbar [data-tab="settings"]').click()`);
  await page.waitFor(`!!document.querySelector('[data-set="hourlyRate"]')`);
  const before = await page.evaluate(`state.settings.hourlyRate`);
  await page.evaluate(`document.getElementById('toastRoot').innerHTML = ''`);
  await page.evaluate(`
    const el = document.querySelector('[data-set="hourlyRate"]');
    el.value = '-5';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  `);
  await sleep(250);
  const after = await page.evaluate(`state.settings.hourlyRate`);
  const toastText = await page.evaluate(`document.querySelector('.toast')?.textContent || ''`);
  check('سعر سالب اترفض والرسالة عربية', after === before && /بين|رقم|صح/.test(toastText), 'toast=' + toastText);

  /* 5) الحفظ والرجوع بعد تحديث الصفحة */
  await page.evaluate(`document.querySelector('#tabbar [data-tab="stations"]').click()`);
  await sleep(200);
  const elapsedBefore = await page.evaluate(`Math.round(elapsedOf(state.sessions.st1) / 1000)`);
  await page.reload();
  await sleep(500);
  const stillRunning = await page.evaluate(`document.querySelector('[data-card="st1"]').dataset.status`);
  const elapsedAfter = await page.evaluate(`Math.round(elapsedOf(state.sessions.st1) / 1000)`);
  check('الجلسة فضلت شغالة بعد الريفريش', stillRunning === 'running');
  check('الوقت كمّل صح بعد الريفريش', elapsedAfter >= elapsedBefore && elapsedAfter - elapsedBefore <= 5,
    elapsedBefore + 's → ' + elapsedAfter + 's');

  /* 6) قفل الجهاز وإصدار الفاتورة */
  await page.evaluate(`document.querySelector('[data-card="st1"] [data-action="close-open"]').click()`);
  await page.waitFor(`!!document.querySelector('.inv')`);
  const grand = await page.evaluate(`parseFloat(document.querySelector('.inv .grand').textContent.replace(/[^0-9.]/g, ''))`);
  await page.evaluate(`document.querySelector('[data-action="invoice-confirm"]').click()`);
  await sleep(400);
  const afterClose = await page.evaluate(`({
    free: document.querySelector('[data-card="st1"]').dataset.status,
    invoices: state.invoices.length,
    total: state.invoices[0].total,
    orders: state.invoices[0].ordersTotal
  })`);
  check('الجهاز رجع متاح بعد القفل', afterClose.free === 'free');
  check('الفاتورة اتسجلت بالإجمالي الصح', afterClose.invoices === 1 && Math.abs(afterClose.total - Number(grand)) < 0.01,
    'invoice=' + afterClose.total + ' preview=' + grand);
  check('طلبات الكافيه دخلت الفاتورة', afterClose.orders === 55, String(afterClose.orders));

  await page.evaluate(`document.querySelector('#tabbar [data-tab="today"]').click()`);
  await sleep(400);
  const todayTotal = await page.evaluate(`document.querySelector('#todayStats .big .v').textContent`);
  check('ملخص اليوم بيعرض الفاتورة', /\d/.test(todayTotal || ''), todayTotal);

  /* 7) بيانات تالفة في التخزين */
  await page.evaluate(`localStorage.setItem('ps-cafe-v1', '{تالف')`);
  await page.reload();
  await sleep(700);
  const recovered = await page.evaluate(`document.querySelectorAll('.station').length`);
  const bannerText = await page.evaluate(`document.querySelector('.toast')?.textContent || document.querySelector('#storageBanner')?.textContent || ''`);
  check('بيانات تالفة: البرنامج فتح من جديد بدل ما يقع', recovered === 6);
  check('بيانات تالفة: فيه رسالة للمستخدم', bannerText.length > 5, bannerText.slice(0, 80));

  /* 8) التخزين مقفول (مساحة/صلاحيات) */
  await page.evaluate(`
    window.__origSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function () { throw new DOMException('QuotaExceededError'); };
  `);
  await page.evaluate(`document.querySelector('[data-card="st2"] [data-action="start-open"]').click()`);
  await page.waitFor(`!!document.querySelector('.sheet')`);
  await page.evaluate(`document.querySelector('[data-action="start-confirm"]').click()`);
  await sleep(500);
  const storageWarn = await page.evaluate(`!document.querySelector('#storageBanner').classList.contains('hidden')`);
  check('لما الحفظ يفشل بيظهر تنبيه للمستخدم', storageWarn === true);
  check('البرنامج لسه شغال بعد فشل الحفظ', (await page.evaluate(`document.querySelector('[data-card="st2"]').dataset.status`)) === 'running');

  /* 9) أخطاء عامة */
  const errs = errorsFrom(cdp);
  check('مفيش أخطاء JS غير متوقعة في كل السيناريو', errs.length === 0, JSON.stringify(errs).slice(0, 200));

} catch (e) {
  failed++;
  console.log('FAIL  الاختبار وقع: ' + e.message);
} finally {
  try { cdp.close(); } catch (_) {}
  await chrome.close();
  await server.close();
}

console.log('\n' + (failed ? '❌ ' + failed + ' اختبار فشل' : '✅ كل الاختبارات نجحت') + ' — ' + results.filter(r => r.ok).length + '/' + results.length);
process.exit(failed ? 1 : 0);
