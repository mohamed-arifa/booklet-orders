// لقطة/فحص لأي HTML بنفس أدوات المتصفح: node shot.mjs <file.html> <out.png> [script.js] [width] [height]
// بيشغّل Chrome هيدلس على ملف محلي، وبينفّذ سكربت اختياري جوه الصفحة قبل اللقطة.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const [file, out, scriptFile, w = '1200', h = '860'] = process.argv.slice(2);
if (!file || !out) { console.error('usage: node shot.mjs file.html out.png [script.js] [w] [h]'); process.exit(2); }

// سيرفر محلي: التطبيق محتاج أصل حقيقي (file:// بيمنع localStorage)
const rootDir = path.dirname(path.resolve(file));
const server = http.createServer((req, res) => {
  const p = decodeURIComponent((req.url || '/').split('?')[0]);
  const f = path.join(rootDir, p === '/' ? path.basename(file) : p);
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); res.end('nf'); return; }
    const ext = path.extname(f).toLowerCase();
    const mime = ext === '.html' ? 'text/html; charset=utf-8' : ext === '.js' ? 'application/javascript' : ext === '.css' ? 'text/css' : ext === '.woff2' ? 'font/woff2' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const startUrl = `http://127.0.0.1:${PORT}/${encodeURIComponent(path.basename(file))}`;

const CHROME = '/opt/google/chrome/chrome';
const port = 9333 + Math.floor(Math.random() * 300);
const userDir = fs.mkdtempSync('/tmp/chrome-prof-');

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
  `--window-size=${w},${h}`, 'about:blank'
], { stdio: 'ignore' });

async function getWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await r.json();
      const page = list.find(t => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error('chrome did not start');
}

let id = 0;
function cdp(ws, method, params = {}) {
  return new Promise((resolve, reject) => {
    const msgId = ++id;
    const onMsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === msgId) {
        ws.removeEventListener('message', onMsg);
        m.error ? reject(new Error(method + ': ' + JSON.stringify(m.error))) : resolve(m.result);
      }
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });
}

(async () => {
  const wsUrl = await getWsUrl();
  const ws = new WebSocket(wsUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  await cdp(ws, 'Page.enable');
  await cdp(ws, 'Runtime.enable');
  await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false });
  const logs = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Log.entryAdded') logs.push('LOG ' + m.params.entry.level + ' ' + m.params.entry.text);
  });

  await cdp(ws, 'Log.enable');
  await cdp(ws, 'Page.navigate', { url: startUrl });
  await sleep(2000);

  if (scriptFile) {
    const src = fs.readFileSync(scriptFile, 'utf8');
    const r = await cdp(ws, 'Runtime.evaluate', { expression: src, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) console.error('script error:', JSON.stringify(r.exceptionDetails).slice(0, 600));
    else console.log('script result:', JSON.stringify(r.result.value).slice(0, 1500));
    await sleep(800);
  }

  const shot = await cdp(ws, 'Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  const dom = await cdp(ws, 'Runtime.evaluate', { expression: 'document.title + " | body chars=" + document.body.innerText.length', returnByValue: true });
  console.log('dom:', dom.result.value);
  if (logs.length) console.log('console:\n' + logs.slice(-30).join('\n'));
  console.log('saved', out, fs.statSync(out).size, 'bytes');
  ws.close();
  server.close();
  chrome.kill('SIGKILL');
  process.exit(0);
})().catch(e => { console.error('FAILED', e.message); chrome.kill('SIGKILL'); process.exit(1); });
