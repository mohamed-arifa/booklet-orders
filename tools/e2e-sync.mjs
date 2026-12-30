// اختبار تكامل: التطبيق الحقيقي + مزامنة على «درايف» وهمي
// node tools/e2e-sync.mjs <app.html> [seed]
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const file = process.argv[2];
const seedArg = process.argv[3] || '';
if (!file) { console.error('usage: node e2e-sync.mjs app.html [seedJson]'); process.exit(2); }

const rootDir = path.dirname(path.resolve(file));
const server = http.createServer((req, res) => {
  const p = decodeURIComponent((req.url || '/').split('?')[0]);
  const f = path.join(rootDir, p === '/' ? path.basename(file) : p);
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); res.end('nf'); return; }
    const ext = path.extname(f).toLowerCase();
    const mime = ext === '.html' ? 'text/html; charset=utf-8' : ext === '.js' ? 'application/javascript' : ext === '.woff2' ? 'font/woff2' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;

const MOCK = `
(function(){
  var files = {};         // id -> {id, name, body, etag, version}
  var seq = 1;
  var seeded = ${seedArg ? JSON.stringify(seedArg) : 'null'};
  if (seeded) {
    var d = JSON.parse(seeded);
    files['f1'] = { id:'f1', name:'booklet-orders-sync.json', body: JSON.stringify(d), etag:'e1', version:1 };
    seq = 2;
  }
  window.__mockDrive = { files: files, get: function(){ return Object.values(files)[0]; } };

  window.__badFields = [];
  function route(method, url, headers, body){
    var u = new URL(url);
    var p = u.pathname;
    var fields = u.searchParams.get('fields') || '';
    // نفس قيد Drive v3: etag مش حقل صالح في files
    if (fields.indexOf('etag') >= 0) {
      window.__badFields.push(fields);
      return { status:400, body: JSON.stringify({ error: { code:400, message:'Invalid field selection ' + fields } }), headers:{} };
    }
    if (p === '/drive/v3/files' && method === 'GET') {
      var list = Object.values(files).map(function(f){ return {id:f.id, name:f.name, modifiedTime:'2026-12-30T00:00:00Z', version:f.version, md5Checksum:'md5-' + f.version}; });
      return { status:200, body: JSON.stringify({ files: list }), headers:{} };
    }
    if (p === '/drive/v3/files' && method === 'POST') {
      var meta = JSON.parse(body || '{}');
      var id = 'f' + (seq++);
      files[id] = { id:id, name: meta.name, body:'', etag:'e' + (seq++), version:1 };
      return { status:200, body: JSON.stringify({ id:id }), headers:{} };
    }
    var m = p.match(/^\\/drive\\/v3\\/files\\/([^/]+)$/);
    if (m && method === 'GET') {
      var f = files[m[1]];
      if (!f) return { status:404, body:'', headers:{} };
      return { status:200, body: f.body, headers:{ etag: f.etag } };
    }
    m = p.match(/^\\/upload\\/drive\\/v3\\/files\\/([^/]+)$/);
    if (m && method === 'PATCH') {
      var f2 = files[m[1]];
      if (!f2) return { status:404, body:'', headers:{} };
      var want = (headers || {})['If-Match'];
      if (want && want !== f2.etag) return { status:412, body:'etag', headers:{} };
      f2.body = body; f2.etag = 'e' + (seq++); f2.version++;
      return { status:200, body: JSON.stringify({ id:f2.id, version:f2.version }), headers:{ etag: f2.etag } };
    }
    return { status:404, body:'no route ' + method + ' ' + p, headers:{} };
  }

  // اعتراض fetch عشان نجرّب مسار الـPATCH اللي الموبايل بيستخدمه
  var realFetch = window.fetch.bind(window);
  window.__fetchCalls = 0;
  window.__fetchMethods = {};
  window.fetch = function(url, opts){
    opts = opts || {};
    var u = String(url);
    if (u.indexOf('https://www.googleapis.com') === 0) {
      window.__fetchCalls++;
      window.__fetchMethods[(opts.method||'GET').toUpperCase()] = (window.__fetchMethods[(opts.method||'GET').toUpperCase()]||0) + 1;
      var r = route((opts.method || 'GET').toUpperCase(), u, opts.headers || {}, opts.body);
      return Promise.resolve(new Response(r.body, { status: r.status, headers: r.headers }));
    }
    return realFetch(url, opts);
  };

  window.AndroidNative = {
    readMirror: function(){ return ''; },
    mirrorData: function(){},
    driveStatus: function(){ return JSON.stringify({ configured:true, connected:true, email:'test@example.com' }); },
    getAccessToken: function(id){ window.__driveCallback(id, JSON.stringify({ ok:true, token:'mock-token', expires: Math.floor(Date.now()/1000)+3600 })); },
    driveConnect: function(id){ window.__driveCallback(id, JSON.stringify({ok:true, connected:true, email:'test@example.com'})); },
    driveDisconnect: function(id){ window.__driveCallback(id, JSON.stringify({ok:true})); },
    createDriveFolder: function(name, id){ window.__driveCallback(id, JSON.stringify({ok:true, link:'https://drive.google.com/x'})); },
    driveRequest: function(id, method, url, headersJson, body){
      var headers = {}; try { headers = JSON.parse(headersJson || '{}'); } catch(e){}
      var r = route(method, url, headers, body);
      setTimeout(function(){ window.__driveCallback(id, JSON.stringify({ ok:true, status:r.status, body:r.body, headers:r.headers })); }, 30);
    },
    shareFileBase64: function(){}, shareText: function(){}, shareCsv: function(){},
    printHtml: function(){}, openExternal: function(){}, openWhatsapp: function(){},
    copyText: function(){}, clearHistory: function(){}, exitApp: function(){},
    contentTopInset: function(){ return 0; }, setChromeColor: function(){}
  };
})();
`;

const CHROME = '/opt/google/chrome/chrome';
const cdpPort = 9600 + Math.floor(Math.random() * 300);
const userDir = fs.mkdtempSync('/tmp/chrome-e2e-');
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1200,860', 'about:blank'], { stdio: 'ignore' });

async function wsUrl() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const l = await r.json();
      const p = l.find(t => t.type === 'page');
      if (p) return p.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error('no chrome');
}

let id = 0;
function cdp(ws, method, params = {}) {
  return new Promise((resolve, reject) => {
    const mid = ++id;
    const on = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === mid) { ws.removeEventListener('message', on); m.error ? reject(new Error(method + ' ' + JSON.stringify(m.error))) : resolve(m.result); }
    };
    ws.addEventListener('message', on);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
}

const fails = [];
function check(name, cond, extra) {
  if (cond) console.log('ok   ' + name);
  else { fails.push(name); console.log('FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
}

(async () => {
  const ws = new WebSocket(await wsUrl());
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  await cdp(ws, 'Page.enable');
  await cdp(ws, 'Runtime.enable');
  const errs = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  await cdp(ws, 'Page.addScriptToEvaluateOnNewDocument', { source: MOCK });
  await cdp(ws, 'Page.navigate', { url: `http://127.0.0.1:${PORT}/${encodeURIComponent(path.basename(file))}` });
  await sleep(4500); // التطبيق بيحمّل + المزامنة بتبدأ بعد ٢.٥ ثانية

  const ev = async (expr) => {
    const r = await cdp(ws, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    return r.result?.value;
  };

  const initial = await ev(`JSON.stringify({
    orders: (JSON.parse(localStorage.getItem('all_orders')||'[]')).length,
    syncStatus: (document.getElementById('syncStatusText')||{}).textContent,
    lastSync: (localStorage.getItem('sync_meta_sync:lastAt')||''),
    fetchCalls: window.__fetchCalls || 0,
    fetchMethods: window.__fetchMethods || {},
    remoteOrders: (function(){ try { var f = window.__mockDrive.get(); return f ? (JSON.parse(f.body).recs ? Object.keys(JSON.parse(f.body).recs).length : 0) : 0; } catch(e){ return -1; } })(),
    binders: (function(){ try { return JSON.parse(localStorage.getItem('predefined_binders')||'null'); } catch(e){ return 'err'; } })()
  })`);
  console.log('after load:', initial);
  const s1 = JSON.parse(initial);
  check('local orders pulled from drive', s1.orders > 0, s1);
  check('sync ran (lastAt set)', !!s1.lastSync, s1);
  check('sync used fetch (PATCH-capable path)', s1.fetchCalls > 0, s1.fetchMethods);
  if (seedArg) {
    try {
      const sd = JSON.parse(seedArg);
      if (sd.cfg && sd.cfg.binders) {
        check('binders list pulled from drive', JSON.stringify(s1.binders) === JSON.stringify(sd.cfg.binders.d), s1.binders);
      }
    } catch (e) {}
  }

  const dbg = await ev(fs.readFileSync('/tmp/dbg-sync.js','utf8'));
  console.log('DEBUG:', dbg);

  // إضافة طلب محلي → لازم يطلع للدرايف
  const pushRes = await ev(`(async function(){
    var recs = JSON.parse(localStorage.getItem('all_orders')||'[]');
    recs.push({ ID:'local-test-1', CustomerName:'عميل جديد', TotalPrice:120, PaidAmount:0, PaymentStatus:'لم يدفع', Date:'2026-12-30', Items:[], PayLog:[] });
    localStorage.setItem('all_orders', JSON.stringify(recs));
    await new Promise(function(r){ setTimeout(r, 7000); });
    var f = window.__mockDrive.get();
    var doc = JSON.parse(f.body);
    return JSON.stringify({ inRemote: !!doc.recs['local-test-1'], total: Object.keys(doc.recs).length });
  })()`);
  console.log('after local add:', pushRes);
  check('local order pushed to drive', JSON.parse(pushRes).inRemote === true, pushRes);

  // تعديل قايمة الملازم محليًا → لازم تسافر للدرايف مع نفس الملف
  const cfgRes = await ev(`(async function(){
    localStorage.setItem('predefined_binders', JSON.stringify([{name:'سنة تالتة', price:25}]));
    localStorage.setItem('predefined_binders_custom','1');
    localStorage.setItem('predefined_binders_u', String(Date.now()));
    if (window.__boScheduleSync) window.__boScheduleSync();
    await new Promise(function(r){ setTimeout(r, 7000); });
    var doc = JSON.parse(window.__mockDrive.get().body);
    return JSON.stringify({ cfg: doc.cfg && doc.cfg.binders ? doc.cfg.binders.d : null });
  })()`);
  console.log('after binders edit:', cfgRes);
  const cfgObj = JSON.parse(cfgRes);
  check('binders list pushed to drive', !!(cfgObj.cfg && cfgObj.cfg[0] && cfgObj.cfg[0].name === 'سنة تالتة'), cfgRes);

  const bad = await ev('JSON.stringify(window.__badFields || [])');
  check('no invalid Drive fields requested', bad === '[]', bad);
  check('no page exceptions', errs.length === 0, errs.slice(0, 2));

  const stepScript = process.argv[4];
  if (stepScript) {
    const src = fs.readFileSync(stepScript, 'utf8');
    const r = await cdp(ws, 'Runtime.evaluate', { expression: src, awaitPromise: true, returnByValue: true });
    console.log('step:', r.result && r.result.value);
    await sleep(600);
  }
  const shot = await cdp(ws, 'Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('/tmp/e2e-app.png', Buffer.from(shot.data, 'base64'));
  console.log('screenshot: /tmp/e2e-app.png');

  console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS');
  ws.close(); server.close(); chrome.kill('SIGKILL');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('E2E ERROR', e.message); chrome.kill('SIGKILL'); server.close(); process.exit(1); });
