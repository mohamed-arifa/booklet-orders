// اختبار المحرّك على «درايف» وهمي في الذاكرة
const S = require('./sync-core.js');
globalThis.SyncCore = S;
const SyncEngine = require('./sync.js');

function makeDrive() {
  const files = {}; // id -> {id, name, body, etag, version}
  let seq = 1;
  return {
    files,
    handle(req) {
      const url = new URL(req.url);
      const p = url.pathname;
      if (p === '/drive/v3/files' && req.method === 'GET') {
        const list = Object.values(files).map(f => ({id:f.id, name:f.name, modifiedTime:f.modifiedTime, version:f.version, etag:f.etag}));
        return { status: 200, body: JSON.stringify({ files: list }), headers: {} };
      }
      if (p === '/drive/v3/files' && req.method === 'POST') {
        const meta = JSON.parse(req.body);
        const id = 'f' + (seq++);
        files[id] = { id, name: meta.name, body: '', etag: 'e' + (seq++), version: 1 };
        return { status: 200, body: JSON.stringify({ id }), headers: {} };
      }
      let m = p.match(/^\/drive\/v3\/files\/([^/]+)$/);
      if (m && req.method === 'GET') {
        const f = files[m[1]];
        if (!f) return { status: 404, body: '', headers: {} };
        return { status: 200, body: f.body, headers: { etag: f.etag } };
      }
      m = p.match(/^\/upload\/drive\/v3\/files\/([^/]+)$/);
      if (m && req.method === 'PATCH') {
        const f = files[m[1]];
        if (!f) return { status: 404, body: '', headers: {} };
        const want = req.headers['If-Match'];
        if (want && want !== f.etag) return { status: 412, body: 'etag mismatch', headers: {} };
        f.body = req.body;
        f.etag = 'e' + (seq++);
        f.version++;
        return { status: 200, body: JSON.stringify({ id: f.id, version: f.version }), headers: { etag: f.etag } };
      }
      return { status: 404, body: 'no route ' + req.method + ' ' + p, headers: {} };
    }
  };
}

function makeStore(initial) {
  const m = { records: initial || [], meta: {} };
  return {
    m,
    readRecords() { return JSON.parse(JSON.stringify(m.records)); },
    writeRecords(r) { m.records = JSON.parse(JSON.stringify(r)); },
    meta(k) { return m.meta[k] === undefined ? null : JSON.parse(JSON.stringify(m.meta[k])); },
    setMeta(k, v) { m.meta[k] = JSON.parse(JSON.stringify(v)); }
  };
}

function makeBridge(drive) {
  return {
    driveToken: async () => ({ access_token: 'tok' }),
    http: async (req) => drive.handle({ method: req.method, url: req.url, headers: req.headers || {}, body: req.body })
  };
}

let fails = 0;
const eq = (n, a, b) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) { fails++; console.log('FAIL', n, 'got', JSON.stringify(a), 'want', JSON.stringify(b)); }
  else console.log('ok  ', n);
};

(async () => {
  const drive = makeDrive();

  // جهازين على نفس الحساب
  const storeA = makeStore([{ id: 'o1', client: 'أحمد', total: 100 }]);
  const storeB = makeStore([]);
  const A = new SyncEngine({ bridge: makeBridge(drive), store: storeA });
  const B = new SyncEngine({ bridge: makeBridge(drive), store: storeB });

  let r = await A.sync();
  eq('A creates file', r.status, 'ok');
  eq('drive has one file', Object.keys(drive.files).length, 1);

  r = await B.sync();
  eq('B pulls A data', storeB.readRecords().length, 1);
  eq('B got client', storeB.readRecords()[0].client, 'أحمد');

  // B يضيف طلب، A ياخده
  storeB.writeRecords(storeB.readRecords().concat([{ id: 'o2', client: 'سارة', total: 50 }]));
  await B.sync();
  r = await A.sync();
  eq('A sees B new order', storeA.readRecords().length, 2);

  // تعديل متعارض: الاتنين يعدلوا نفس الطلب قبل أي مزامنة
  const aRecs = storeA.readRecords();
  aRecs.find(x => x.id === 'o1').total = 120;
  storeA.writeRecords(aRecs);
  const bRecs = storeB.readRecords();
  bRecs.find(x => x.id === 'o1').total = 999;
  storeB.writeRecords(bRecs);

  await A.sync();
  r = await B.sync();
  eq('B reported conflict', r.conflicts.length, 1);
  const totals = storeB.readRecords().flatMap(x => [x.total].concat((x._h||[]).map(h => h.r.total))).sort((x,y)=>x-y);
  eq('both edits survive (main + history)', totals, [50, 120, 999]);

  // تعديل متزامن حقيقي على نفس الطلب من الجهازين في نفس اللحظة
  const a2 = storeA.readRecords(); a2.find(x => x.id === 'o2').total = 70; storeA.writeRecords(a2);
  const b2 = storeB.readRecords(); b2.find(x => x.id === 'o2').client = 'سارة محمد'; storeB.writeRecords(b2);
  await Promise.all([A.sync(), B.sync()]);
  // دورة مزامنة كمان (زي ما بيحصل طبيعي كل شوية) → لازم يتطابقوا
  await A.sync(); await B.sync(); await A.sync();
  const norm = (arr) => arr.map(x => JSON.stringify(x)).sort();
  eq('A and B identical', norm(storeA.readRecords()), norm(storeB.readRecords()));
  const o2A = storeA.readRecords().find(x => x.id === 'o2');
  const o2vals = [o2A.total].concat((o2A._h||[]).map(h => h.r.total)).sort((x,y)=>x-y);
  eq('o2 both edits survive', o2vals, [50, 70]);

  // مزامنة تالتة بلا تغييرات: مفيش كتابة
  const before = Object.values(drive.files)[0].version;
  await A.sync();
  eq('no write when nothing changed', Object.values(drive.files)[0].version, before);

  // ===== أمان البيانات: مفيش فقدان في الحالات الحرجة =====

  // ١) فشل السحب: القراءة بترجع ٥٠٠ → الطلبات المحلية تفضل زي ما هي
  {
    const st = makeStore([{ id: 'safe1', client: 'محلي', total: 100 }, { id: 'safe2', client: 'محلي ٢', total: 50 }]);
    const badBridge = {
      driveToken: async () => ({ access_token: 'tok' }),
      http: async (req) => {
        if (req.method === 'GET') return { status: 500, body: 'boom', headers: {} };
        return { status: 500, body: 'boom', headers: {} };
      }
    };
    const E = new SyncEngine({ bridge: badBridge, store: st });
    let threw = false;
    try { await E.sync(); } catch (e) { threw = true; }
    eq('pull failure: local orders untouched', st.readRecords().length, 2);
    eq('pull failure: reported as error', threw, true);
  }

  // ٢) ملف على الدرايف أقدم وناقص طلب موجود محليًا → الطلب يفضل ويترفع
  {
    const drive2 = makeDrive();
    const local = makeStore([{ id: 'u1', client: 'موجود محليًا', total: 100 }, { id: 'u2', client: 'قديم', total: 20 }]);
    const E = new SyncEngine({ bridge: makeBridge(drive2), store: local });
    await E.sync(); // ينشئ الملف بالطلبين
    // نعدل الملف على الدرايف بحيث يبقى فيه طلب واحد بس (نسخة أقدم/ناقصة)
    const f = Object.values(drive2.files)[0];
    f.body = JSON.stringify({ v: 1, ts: 1, recs: { u2: { u: 1, d: 'other', x: 0, r: { id: 'u2', client: 'قديم', total: 20 } } } });
    f.version++;
    await E.sync();
    const ids = local.readRecords().map(x => x.id).sort();
    eq('remote missing item: local order survives', ids, ['u1', 'u2']);
    const remoteAfter = JSON.parse(Object.values(drive2.files)[0].body);
    eq('remote missing item: pushed back to drive', Object.keys(remoteAfter.recs).sort(), ['u1', 'u2']);
  }

  // ٣) حذف صريح (tombstone) هو الوحيد اللي بيشيل طلب
  {
    const drive3 = makeDrive();
    const st = makeStore([{ id: 'd1', client: 'هيتحذف', total: 10 }, { id: 'd2', client: 'هيفضل', total: 10 }]);
    const E = new SyncEngine({ bridge: makeBridge(drive3), store: st });
    await E.sync();
    st.writeRecords(st.readRecords().filter(x => x.id !== 'd1'));
    await E.sync();
    eq('explicit delete removes only that order', st.readRecords().map(x => x.id), ['d2']);
  }

  console.log(fails === 0 ? '\nALL PASS' : `\n${fails} FAILED`);
  process.exit(fails ? 1 : 0);
})();
