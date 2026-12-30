const S = require('./sync-core.js');
let fails = 0;
function eq(name, a, b) {
  const ok = S.stableStringify(a) === S.stableStringify(b);
  if (!ok) { fails++; console.log('FAIL', name, '\n  got:', JSON.stringify(a), '\n  want:', JSON.stringify(b)); }
  else console.log('ok  ', name);
}
const dev = (id) => ({ deviceId: id, now: 1000 });

// 1) local untouched, remote changed -> remote wins
{
  const base = { v:1, ts:10, recs: { a: { u:10, d:'P', x:0, r:{id:'a', n:'A'} } } };
  const local = base;
  const remote = { v:1, ts:20, recs: { a: { u:20, d:'D', x:0, r:{id:'a', n:'A2'} } } };
  const m = S.mergeDocs(base, local, remote, dev('D'));
  eq('remote-only change wins', m.doc.recs.a.r.n, 'A2');
  eq('no conflicts', m.conflicts.length, 0);
}
// 2) local changed, remote untouched -> local wins
{
  const base = { v:1, ts:10, recs: { a: { u:10, d:'P', x:0, r:{id:'a', n:'A'} } } };
  const local = { v:1, ts:30, recs: { a: { u:30, d:'D', x:0, r:{id:'a', n:'A3'} } } };
  const m = S.mergeDocs(base, local, base, dev('D'));
  eq('local-only change wins', m.doc.recs.a.r.n, 'A3');
}
// 3) both changed -> newer wins, loser preserved
{
  const base = { v:1, ts:10, recs: { a: { u:10, d:'P', x:0, r:{id:'a', n:'A', price:100} } } };
  const local = { v:1, ts:20, recs: { a: { u:20, d:'D', x:0, r:{id:'a', n:'A', price:150} } } };
  const remote = { v:1, ts:25, recs: { a: { u:25, d:'P', x:0, r:{id:'a', n:'A', price:200} } } };
  const m = S.mergeDocs(base, local, remote, dev('D'));
  eq('newer (remote) wins', m.doc.recs.a.r.price, 200);
  eq('conflict reported', m.conflicts.length, 1);
  eq('loser kept in history', m.doc.recs.a.r._h.length, 1);
  eq('history holds losing value', m.doc.recs.a.r._h[0].r.price, 150);
}
// 4) delete on one side vs edit on the other (edit newer -> survives)
{
  const base = { v:1, ts:10, recs: { a: { u:10, d:'P', x:0, r:{id:'a', n:'A'} } } };
  const local = { v:1, ts:15, recs: { a: { u:15, d:'D', x:1, r:null } } };
  const remote = { v:1, ts:40, recs: { a: { u:40, d:'P', x:0, r:{id:'a', n:'A-edited'} } } };
  const m = S.mergeDocs(base, local, remote, dev('D'));
  eq('newer edit beats older delete', m.doc.recs.a.r.n, 'A-edited');
  // والعكس: حذف أحدث يكسب
  const m2 = S.mergeDocs(base, { v:1, ts:50, recs:{ a:{u:50,d:'D',x:1,r:null} } }, remote, dev('D'));
  eq('newer delete beats older edit', m2.doc.recs.a.x, 1);
}
// 5) docFromRecords: unchanged keeps stamp, missing becomes tombstone
{
  const prev = { v:1, ts:100, recs: { a:{u:50,d:'D',x:0,r:{id:'a',n:'A'}}, b:{u:60,d:'D',x:0,r:{id:'b',n:'B'}} } };
  const d = S.docFromRecords([{id:'a', n:'A'}], prev, dev('D'));
  eq('unchanged keeps old stamp', d.recs.a.u, 50);
  eq('missing becomes tombstone', d.recs.b.x, 1);
  eq('tombstone newer', d.recs.b.u > 100, true);
  const live = S.recordsFromDoc(d);
  eq('live records only', live.length, 1);
  eq('live id', live[0].id, 'a');
}
// 6) convergence: A and B end identical
{
  const base = { v:1, ts:10, recs: { a:{u:10,d:'P',x:0,r:{id:'a',v:1}}, b:{u:10,d:'P',x:0,r:{id:'b',v:1}} } };
  const A = { v:1, ts:20, recs: { a:{u:20,d:'A',x:0,r:{id:'a',v:2}}, b:base.recs.b } };
  const B = { v:1, ts:21, recs: { a:base.recs.a, b:{u:21,d:'B',x:0,r:{id:'b',v:2}} } };
  const mA = S.mergeDocs(base, A, B, {deviceId:'A', now:1000});
  const mB = S.mergeDocs(base, B, A, {deviceId:'B', now:1000});
  eq('converge a', mA.doc.recs.a.r.v, mB.doc.recs.a.r.v);
  eq('converge b', mA.doc.recs.b.r.v, mB.doc.recs.b.r.v);
}
// 7) idempotent merge
{
  const base = { v:1, ts:10, recs: { a:{u:10,d:'P',x:0,r:{id:'a',n:'A'}} } };
  const local = { v:1, ts:20, recs: { a:{u:20,d:'D',x:0,r:{id:'a',n:'A2'}} } };
  const remote = { v:1, ts:30, recs: { a:{u:30,d:'P',x:0,r:{id:'a',n:'A3'}} } };
  const m1 = S.mergeDocs(base, local, remote, {deviceId:'D', now:1000});
  const m2 = S.mergeDocs(m1.doc, m1.doc, remote, {deviceId:'D', now:2000});
  eq('idempotent main record', m2.doc.recs.a.r.n, m1.doc.recs.a.r.n);
}
// 5) قايمة الملازم: الأحدث بيكسب، واللي بيخسر محفوظ، والتطبيق صح
{
  const localCfg = { binders: { u: 100, d: [{ name: 'سنة تالتة', price: 20 }] } };
  const remoteCfg = { binders: { u: 200, d: [{ name: 'سنة رابعة', price: 40 }] } };
  const m = S.mergeCfg(localCfg, remoteCfg);
  eq('remote binders newer -> remote wins', m.doc.binders.d[0].name, 'سنة رابعة');
  eq('remote binders applied locally', m.apply[0].name, 'سنة رابعة');

  const m2 = S.mergeCfg(remoteCfg, localCfg);
  eq('local binders newer -> local wins', m2.doc.binders.d[0].name, 'سنة رابعة');
  eq('loser kept in history', m2.doc.binders.h.d[0].name, 'سنة تالتة');
  eq('nothing applied when local wins', m2.apply, null);

  eq('no cfg anywhere -> nothing', S.mergeCfg(null, null), { doc: null, apply: null });
  eq('only local -> pushed', S.mergeCfg(localCfg, null).doc.binders.d[0].name, 'سنة تالتة');
  eq('only remote -> applied', S.mergeCfg(null, remoteCfg).apply[0].name, 'سنة رابعة');

  // نفس الوقت وليستين مختلفتين: الاختيار لازم يكون واحد على الجهازين
  const a = { binders: { u: 300, d: [{ name: 'أ' }] } };
  const b = { binders: { u: 300, d: [{ name: 'ب' }] } };
  eq('tie-break agrees', S.mergeCfg(a, b).doc.binders.d[0].name, S.mergeCfg(b, a).doc.binders.d[0].name);
}

console.log(fails === 0 ? '\nALL PASS' : `\n${fails} FAILED`);
process.exit(fails ? 1 : 0);
