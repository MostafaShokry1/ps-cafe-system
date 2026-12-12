'use strict';
/* قياس الأداء على مقاس موبايل — تشغيل: node tests/perf.mjs */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { startServer, findChrome, launchChrome, connect, openPage, sleep } from './lib/browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kb = n => (n / 1024).toFixed(1) + ' KB';

console.log('== حجم الملفات (اللي المستخدم بينزّلها فعلاً) ==');
let totalRaw = 0, totalGz = 0;
for (const f of ['index.html', 'styles.css', 'logic.js', 'app.js', 'assets/fonts.css', 'assets/cairo-arabic-400.woff2', 'assets/cairo-latin-400.woff2']) {
  const buf = fs.readFileSync(path.join(ROOT, f));
  const gz = f.endsWith('.woff2') ? buf.length : zlib.gzipSync(buf, { level: 9 }).length;
  totalRaw += buf.length;
  totalGz += gz;
  console.log(`  ${f.padEnd(34)} ${kb(buf.length).padStart(9)}   ${f.endsWith('.woff2') ? '(مضغوط أصلاً)' : 'مضغوط ' + kb(gz)}`);
}
console.log(`  ${'الإجمالي'.padEnd(32)} ${kb(totalRaw).padStart(11)}   مضغوط ${kb(totalGz)}`);

const chromeBin = findChrome();
if (!chromeBin) { console.log('\nSKIP: مفيش Chrome على الجهاز.'); process.exit(0); }

const server = await startServer();
const chrome = await launchChrome(chromeBin);
const cdp = await connect(chrome.wsUrl);
let exitCode = 0;

try {
  const page = await openPage(cdp, server.url + '/index.html');

  /* --- تحميل شبيه بموبايل: معالج أبطأ 4 مرات + شبكة Fast 3G --- */
  await page.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150,
    downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8
  });
  await page.send('Page.navigate', { url: server.url + '/index.html?perf=1' });
  await sleep(5000);

  const perf = await page.evaluate(`(() => {
    const nav = performance.getEntriesByType('navigation')[0] || {};
    const paints = performance.getEntriesByType('paint').map(p => [p.name, p.startTime]);
    const res = performance.getEntriesByType('resource');
    const bytes = res.reduce((a, r) => a + (r.encodedBodySize || 0), 0);
    return {
      fcp: (paints.find(p => p[0] === 'first-contentful-paint') || [])[1] || null,
      dcl: nav.domContentLoadedEventEnd,
      load: nav.loadEventEnd,
      requests: res.length + 1,
      bytes,
      interactive: performance.now()
    };
  })()`);
  console.log('\n== التحميل (Fast 3G + معالج 4× أبطأ) ==');
  console.log('  أول رسم للصفحة (FCP): ' + Math.round(perf.fcp) + ' ms');
  console.log('  DOM جاهز: ' + Math.round(perf.dcl) + ' ms');
  console.log('  التحميل كامل: ' + Math.round(perf.load) + ' ms');
  console.log('  عدد الطلبات: ' + perf.requests + ' — حجم منزّل: ' + kb(perf.bytes));

  /* --- استهلاك المعالج والصفحة مفتوحة --- */
  await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await page.send('Performance.enable');
  const m0 = await page.send('Performance.getMetrics');
  const get = (m, name) => (m.metrics.find(x => x.name === name) || {}).value || 0;
  const t0 = Date.now();
  await sleep(20000);
  const m1 = await page.send('Performance.getMetrics');
  const secs = (Date.now() - t0) / 1000;
  const cpu = (get(m1, 'TaskDuration') - get(m0, 'TaskDuration')) / secs * 1000;
  console.log('\n== والساعة شغالة على الشاشة ==');
  console.log('  استهلاك المعالج: ' + cpu.toFixed(1) + ' ms لكل ثانية (يعني ' + (cpu / 10).toFixed(1) + '% من معالج موبايل)');
  console.log('  استهلاك الذاكرة (JS heap): ' + kb(get(m1, 'JSHeapUsedSize')));

  const threshold = 25;
  if (cpu > threshold) { console.log('  ⚠️ أعلى من الحد (' + threshold + ' ms/s)'); exitCode = 1; }
  else console.log('  ✅ أقل من الحد (' + threshold + ' ms/s)');
  if (perf.fcp > 2500) { console.log('  ⚠️ أول رسم أبطأ من 2.5 ثانية على شبكة بطيئة'); exitCode = 1; }
  else console.log('  ✅ أول رسم أسرع من 2.5 ثانية على شبكة بطيئة');
} catch (e) {
  console.log('FAIL: ' + e.message);
  exitCode = 1;
} finally {
  try { cdp.close(); } catch (_) {}
  await chrome.close();
  await server.close();
}
process.exit(exitCode);
