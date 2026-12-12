'use strict';
/* أدوات مساعدة لاختبارات المتصفح: سيرفر ملفات + تشغيل Chrome + عميل CDP بسيط */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8'
};

export function startServer(port = 0) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    let file = path.join(ROOT, urlPath === '/' ? '/index.html' : urlPath);
    if (!file.startsWith(ROOT)) { res.writeHead(403).end('forbidden'); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise(resolve => {
    server.listen(port, '127.0.0.1', () => {
      const { port: p } = server.address();
      resolve({ url: `http://127.0.0.1:${p}`, close: () => new Promise(r => server.close(r)) });
    });
  });
}

export function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean);
  for (const c of candidates) {
    if (c.includes('/') || c.includes('\\')) { if (fs.existsSync(c)) return c; }
    else if (which(c)) return c;
  }
  return null;
}

function which(bin) {
  const paths = (process.env.PATH || '').split(path.delimiter);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  for (const p of paths) for (const e of exts) {
    const full = path.join(p, bin + e);
    try { if (fs.existsSync(full)) return full; } catch (_) {}
  }
  return null;
}

export async function launchChrome(bin, { port = 0 } = {}) {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pscafe-chrome-'));
  const args = [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${userDir}`, '--remote-debugging-port=0', 'about:blank'
  ];
  const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start in 20s')), 20000);
    proc.stderr.on('data', d => {
      buf += String(d);
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.on('exit', code => { clearTimeout(timer); reject(new Error('Chrome exited: ' + code)); });
  });
  return {
    proc,
    wsUrl,
    close: async () => {
      try { proc.kill('SIGKILL'); } catch (_) {}
      await new Promise(r => setTimeout(r, 150));
      try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (_) {}
    }
  };
}

export async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
    } else if (msg.method) events.push(msg);
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params, sessionId }));
  });
  return { ws, send, events, close: () => ws.close() };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function openPage(cdp, url, { width = 390, height = 844, scale = 2 } = {}) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => cdp.send(m, p, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: true, screenWidth: width, screenHeight: height });
  await send('Page.navigate', { url });
  await sleep(1200);

  const evaluate = async (expr, awaitPromise = false) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise, userGesture: true });
    if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  const waitFor = async (expr, timeoutMs = 5000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if (await evaluate(expr)) return true;
      await sleep(120);
    }
    throw new Error('timeout waiting for: ' + expr);
  };
  const reload = async () => { await send('Page.reload'); await sleep(1200); };
  const shot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  };
  return { sessionId, send, evaluate, waitFor, reload, shot };
}

export function errorsFrom(cdp) {
  return cdp.events
    .filter(e => e.method === 'Runtime.exceptionThrown' ||
      (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/fonts\.googleapis|fonts\.gstatic|ERR_NAME|ERR_INTERNET/.test(JSON.stringify(e.params.entry))))
    .map(e => e.method === 'Runtime.exceptionThrown'
      ? (e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text)
      : e.params.entry.text);
}
