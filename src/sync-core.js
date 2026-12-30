/* =======================================================================
   مزامنة «طلبات الملازم» — نواة الدمج (مشتركة بين الموبايل والكمبيوتر)
   =======================================================================
   الشكل:
     Doc = { v:1, ts:<ms>, recs: { <id>: { u:<ms>, d:<deviceId>, x:0|1, r:{...} } } }

   - u = وقت آخر تعديل للسجل، d = الجهاز اللي عدّله، x = 1 يعني محذوف (علامة حذف).
   - r = بيانات السجل نفسها (نفس شكل الطلب في التطبيق).

   قاعدة الدمج (three-way):
     - لو الجهاز المحلي ما عدّلش السجل (l == base) → ناخد نسخة السيرفر.
     - لو السيرفر ما عدّلش (r == base) → ناخد نسخة الجهاز.
     - لو الاتنين عدّلوا → الأحدث (u) يكسب، والخسران بيتحفظ نسخة منفصلة
       (مفيش شغل بيضيع)، وبيظهر في conflicts عشان الواجهة تنبّه.
   ======================================================================= */

(function (root) {
  'use strict';

  function nowMs() {
    return Date.now();
  }

  function stableStringify(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
    var keys = Object.keys(v).sort();
    return '{' + keys.map(function (k) {
      return JSON.stringify(k) + ':' + stableStringify(v[k]);
    }).join(',') + '}';
  }

  function sameEntry(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    return a.u === b.u && a.d === b.d && a.x === b.x && stableStringify(a.r || null) === stableStringify(b.r || null);
  }

  /* بصمة قصيرة ثابتة للمحتوى (FNV-1a) — نفس المحتوى = نفس البصمة على كل الأجهزة */
  function shortHash(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  function S_unlikely(entry, lose) {
    return stableStringify(entry.r || null) !== stableStringify(lose.r || null);
  }

  function emptyDoc() {
    return { v: 1, ts: 0, recs: {} };
  }

  /* ترتيب حاسم ومتساوي على كل الأجهزة */
  function newer(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (a.u !== b.u) return a.u > b.u ? a : b;
    return String(a.d || '') > String(b.d || '') ? a : b;
  }

  function maxTs(doc) {
    var m = doc && doc.ts ? doc.ts : 0;
    if (!doc || !doc.recs) return m;
    for (var id in doc.recs) {
      if (!Object.prototype.hasOwnProperty.call(doc.recs, id)) continue;
      var e = doc.recs[id];
      if (e && e.u > m) m = e.u;
    }
    return m;
  }

  /* ---------- تاريخ السجل: بيحفظ النسخ اللي خسرت عشان مفيش شغل يضيع ---------- */

  function stripHistory(rec) {
    if (!rec || typeof rec !== 'object') return rec;
    var c = Object.assign({}, rec);
    delete c._h;
    return c;
  }

  function historyKey(entry) {
    return stableStringify({ u: entry.u, d: entry.d, r: entry.r });
  }

  function unionHistory(listA, entryB) {
    var all = [];
    (listA || []).forEach(function (e) { if (e && e.r) all.push({ u: e.u, d: e.d, r: stripHistory(e.r) }); });
    if (entryB && entryB.r) all.push({ u: entryB.u, d: entryB.d, r: stripHistory(entryB.r) });

    var seen = {};
    var uniq = [];
    all.forEach(function (e) {
      var k = historyKey(e);
      if (seen[k]) return;
      seen[k] = 1;
      uniq.push(e);
    });
    uniq.sort(function (a, b) {
      if (a.u !== b.u) return a.u - b.u;
      return String(a.d || '') < String(b.d || '') ? -1 : 1;
    });
    while (uniq.length > 20) uniq.shift();
    return uniq;
  }

  function mergeEntry(be, le, re) {
    var localChanged = !sameEntry(le, be);
    var remoteChanged = !sameEntry(re, be);

    if (!localChanged && !remoteChanged) return le || re;
    // سجل موجود على جهاز وناقص من التاني من غير حجر شاهد (x)؟
    // يبقى الملف ناقص/أقدم — منمسحوش. الحذف الحقيقي دايمًا بييجي بـtombstone.
    if (localChanged && !remoteChanged) {
      if (!le && re && !re.x) return re;
      return le;
    }
    if (!localChanged && remoteChanged) {
      if (!re && le && !le.x) return le;
      return re;
    }
    if (sameEntry(le, re)) return le;

    // أول مزامنة (مفيش نسخة أساس): السجل موجود على الجهازين من غير تاريخ مشترك
    // → الأحدث يكسب من غير ما نعتبره تعارض
    if (!be) return newer(le, re);

    var win = newer(le, re);
    var lose = win === le ? re : le;
    if (!win) return lose;
    if (win.x) return win; // حذف أحدث: الحذف بيكسب

    var out = { u: win.u, d: win.d, x: 0, r: Object.assign({}, win.r) };
    if (lose && !lose.x) {
      out.r._h = unionHistory((win.r && win.r._h) || [], lose);
    }
    return out;
  }

  /**
   * دمج نسختين — عملية تجميعية: النتيجة واحدة مهما كان ترتيب الدمج
   * أو مين دمج مين (كل جهاز بيوصل لنفس المستند).
   */
  function mergeDocs(base, local, remote, opts) {
    opts = opts || {};
    var b = (base && base.recs) || {};
    var l = (local && local.recs) || {};
    var r = (remote && remote.recs) || {};
    var out = {};
    var conflicts = [];

    var ids = {};
    Object.keys(b).forEach(function (id) { ids[id] = 1; });
    Object.keys(l).forEach(function (id) { ids[id] = 1; });
    Object.keys(r).forEach(function (id) { ids[id] = 1; });

    Object.keys(ids).forEach(function (id) {
      var be = b[id] || null;
      var le = l[id] || null;
      var re = r[id] || null;

      var localChanged = !sameEntry(le, be);
      var remoteChanged = !sameEntry(re, be);

      var merged = mergeEntry(be, le, re);
      if (!merged) return;
      out[id] = merged;

      if (localChanged && remoteChanged && !sameEntry(le, re) && !(merged.x)) {
        conflicts.push({ id: id });
      }
    });

    return {
      doc: { v: 1, ts: Math.max(Date.now(), maxTs(local), maxTs(remote)), recs: out },
      conflicts: conflicts
    };
  }

  /* ---------- تحويل حالة التطبيق <-> مستند المزامنة ---------- */

  /**
   * @param {Array} records   قائمة السجلات من التطبيق (كل سجل فيه id)
   * @param {object} prevDoc  المستند السابق (لسجل اللي اتغير)
   * @param {object} opts     { deviceId, now }
   */
  function docFromRecords(records, prevDoc, opts) {
    opts = opts || {};
    var idField = opts.idField || 'id';
    var deviceId = opts.deviceId || 'device';
    var now = opts.now || nowMs();
    var prev = (prevDoc && prevDoc.recs) || {};
    var recs = {};
    var stamp = Math.max(now, maxTs(prevDoc) + 1);

    (records || []).forEach(function (rec) {
      if (!rec) return;
      var rid = rec[idField];
      if (!rid) return;
      var old = prev[rid];
      if (old && !old.x && stableStringify(old.r) === stableStringify(rec)) {
        recs[rid] = old; // ما اتغيرش
      } else {
        recs[rid] = { u: stamp, d: deviceId, x: 0, r: rec };
      }
    });

    // اللي كان موجود وبقى مش موجود = محذوف
    Object.keys(prev).forEach(function (id) {
      if (recs[id]) return;
      var old = prev[id];
      if (old.x) { recs[id] = old; return; }
      recs[id] = { u: stamp, d: deviceId, x: 1, r: null };
    });

    return { v: 1, ts: stamp, recs: recs };
  }

  /** السجلات الحية من مستند (بدون المحذوف) */
  function recordsFromDoc(doc, idField) {
    idField = idField || 'id';
    var out = [];
    if (!doc || !doc.recs) return out;
    Object.keys(doc.recs).forEach(function (id) {
      var e = doc.recs[id];
      if (!e || e.x) return;
      var rec = Object.assign({}, e.r || {});
      if (!rec[idField]) rec[idField] = id;
      out.push(rec);
    });
    return out;
  }

  function countConflicts(doc) {
    var n = 0;
    if (!doc || !doc.recs) return 0;
    Object.keys(doc.recs).forEach(function (id) {
      var e = doc.recs[id];
      if (e && !e.x && e.r && e.r._h && e.r._h.length) n++;
    });
    return n;
  }

  /* ---------- الإعدادات المشتركة (قايمة الملازم/الصفوف وأسعارها) ---------- */

  /**
   * دمج قايمة الملازم بين الجهازين: الأحدث تعديلًا بيكسب، واللي بيخسر محفوظ في h.
   * @returns {{doc: object|null, apply: Array|null}}
   *   doc   = الجزء اللي يتكتب في مستند المزامنة (null يعني مفيش إعدادات)
   *   apply = قايمة لازم تتطبق على الجهاز الحالي (null يعني مفيش جديد)
   */
  function mergeCfg(localCfg, remoteCfg) {
    var lb = (localCfg && localCfg.binders) || null;
    var rb = (remoteCfg && remoteCfg.binders) || null;
    if (!lb && !rb) return { doc: null, apply: null };
    if (!rb) return { doc: { binders: { u: lb.u || 0, d: lb.d || [] } }, apply: null };
    if (!lb) return { doc: { binders: rb }, apply: rb.d || [] };

    var lu = lb.u || 0, ru = rb.u || 0;
    var ls = stableStringify(lb.d || []), rs = stableStringify(rb.d || []);
    if (ls === rs) return { doc: { binders: { u: Math.max(lu, ru), d: lb.d || [] } }, apply: null };

    var localWins;
    if (lu !== ru) localWins = lu > ru;
    else localWins = ls > rs; /* نفس الوقت: نفس الاختيار على الجهازين عشان يتفقوا */

    if (localWins) {
      return { doc: { binders: { u: lu, d: lb.d || [], h: { u: ru, d: rb.d || [] } } }, apply: null };
    }
    return { doc: { binders: rb }, apply: rb.d || [] };
  }

  var api = {
    emptyDoc: emptyDoc,
    mergeDocs: mergeDocs,
    mergeCfg: mergeCfg,
    docFromRecords: docFromRecords,
    recordsFromDoc: recordsFromDoc,
    countConflicts: countConflicts,
    stableStringify: stableStringify,
    maxTs: maxTs
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SyncCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
