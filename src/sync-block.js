/* =======================================================================
   مزامنة «طلبات الملازم» بين الموبايل والكمبيوتر — وصلة التطبيق
   =======================================================================
   بتحط محرّك المزامنة على تخزين التطبيق (all_orders) وعلى الدرايف،
   وبتضيف زرار «مزامنة الآن» في الإعدادات.
   ======================================================================= */
(function () {
  'use strict';

  var K = 'sync_meta_';
  var httpPending = {};
  var httpSeq = 0;
  var applying = false;
  var pushTimer = null;
  var engine = null;
  var lastResult = null;

  /* الردود جاية من الطبقة الأصلية بنفس قناة الردود بتاعة الدرايف */
  var origCb = window.__driveCallback;
  window.__driveCallback = function (id, json) {
    if (httpPending[id]) {
      var done = httpPending[id];
      delete httpPending[id];
      var obj;
      try { obj = JSON.parse(json); } catch (e) { obj = { ok: false }; }
      done(obj || {});
      return;
    }
    if (typeof origCb === 'function') return origCb(id, json);
  };

  /* نافذة رسالة جوه التطبيق (HTML) — عشان مفيش أي نافذة native تعرض العربي «؟؟؟؟» */
  function boDialog(msg, title) {
    try {
      var old = document.getElementById('__boDialog');
      if (old) old.remove();
      var wrap = document.createElement('div');
      wrap.id = '__boDialog';
      wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;';
      var box = document.createElement('div');
      box.style.cssText = 'background:var(--card,#fff);color:var(--text,#111);border:1px solid var(--border,#e5e7eb);border-radius:18px;padding:18px;max-width:420px;width:100%;box-shadow:0 18px 40px rgba(0,0,0,.25);font-family:inherit;direction:rtl;text-align:right;';
      var h = document.createElement('div');
      h.textContent = title || 'تنبيه';
      h.style.cssText = 'font-size:14px;font-weight:900;margin-bottom:8px;';
      var p2 = document.createElement('div');
      p2.textContent = String(msg == null ? '' : msg);
      p2.style.cssText = 'font-size:13px;line-height:1.7;white-space:pre-wrap;margin-bottom:14px;';
      var b = document.createElement('button');
      b.textContent = 'تمام';
      b.style.cssText = 'width:100%;height:40px;border-radius:12px;border:0;background:var(--primary,#00b386);color:#fff;font-weight:800;font-size:13px;cursor:pointer;font-family:inherit;';
      b.onclick = function () { wrap.remove(); };
      box.appendChild(h); box.appendChild(p2); box.appendChild(b);
      wrap.appendChild(box);
      document.body.appendChild(wrap);
    } catch (e) {}
  }
  window.__boDialog = boDialog;

  /* نافذة تأكيد جوه التطبيق بزرّين — بترجع true/false */
  function boConfirm(msg, title, okLabel, cancelLabel) {
    return new Promise(function (resolve) {
      try {
        var old = document.getElementById('__boConfirm');
        if (old) old.remove();
        var wrap = document.createElement('div');
        wrap.id = '__boConfirm';
        wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2147483001;display:flex;align-items:center;justify-content:center;padding:20px;';
        var box = document.createElement('div');
        box.style.cssText = 'background:var(--card,#fff);color:var(--text,#111);border:1px solid var(--border,#e5e7eb);border-radius:18px;padding:18px;max-width:420px;width:100%;box-shadow:0 18px 40px rgba(0,0,0,.25);font-family:inherit;direction:rtl;text-align:right;';
        var h = document.createElement('div');
        h.textContent = title || 'تأكيد';
        h.style.cssText = 'font-size:14px;font-weight:900;margin-bottom:8px;';
        var p2 = document.createElement('div');
        p2.textContent = String(msg == null ? '' : msg);
        p2.style.cssText = 'font-size:13px;line-height:1.7;white-space:pre-wrap;margin-bottom:14px;';
        var row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:10px;';
        var cancel = document.createElement('button');
        cancel.textContent = cancelLabel || 'إلغاء';
        cancel.style.cssText = 'flex:1;height:42px;border-radius:12px;border:1px solid var(--border,#e5e7eb);background:var(--card,#fff);color:var(--text,#111);font-weight:800;font-size:13px;cursor:pointer;font-family:inherit;';
        var ok = document.createElement('button');
        ok.textContent = okLabel || 'تمام';
        ok.style.cssText = 'flex:1;height:42px;border-radius:12px;border:0;background:var(--primary,#00b386);color:#fff;font-weight:800;font-size:13px;cursor:pointer;font-family:inherit;';
        function done(v) { try { wrap.remove(); } catch (e) {} resolve(v); }
        cancel.onclick = function () { done(false); };
        ok.onclick = function () { done(true); };
        wrap.onclick = function (ev) { if (ev.target === wrap) done(false); };
        row.appendChild(cancel); row.appendChild(ok);
        box.appendChild(h); box.appendChild(p2); box.appendChild(row);
        wrap.appendChild(box);
        document.body.appendChild(wrap);
      } catch (e) { resolve(false); }
    });
  }
  window.__boConfirm = boConfirm;

  /* زر الرجوع في أندرويد: الصفحة هي اللي بتسأل وتقرر (بدل نافذة أندرويد الأصلية) */
  window.__askExit = function () {
    boConfirm('عايز تخرج من التطبيق؟', 'خروج من التطبيق', 'خروج', 'إلغاء').then(function (ok) {
      if (!ok) return;
      try { window.AndroidNative.exitApp(); } catch (e) {}
    });
  };

  try {
    window.alert = function (m) { boDialog(m, 'تنبيه'); };
    window.confirm = function (m) { boDialog(m, 'تأكيد'); return false; };
    window.prompt = function (m) { boDialog(m, 'إدخال'); return null; };
  } catch (e) {}

  function meta(k) {
    try { var v = localStorage.getItem(K + k); return v == null ? null : JSON.parse(v); } catch (e) { return null; }
  }
  function setMeta(k, v) {
    try { localStorage.setItem(K + k, JSON.stringify(v)); } catch (e) {}
  }

  var store = {
    readRecords: function () {
      try {
        var a = JSON.parse(localStorage.getItem('all_orders') || '[]');
        return Array.isArray(a) ? a : [];
      } catch (e) { return []; }
    },
    writeRecords: function (recs) {
      applying = true;
      try {
        if (typeof normalizeOrderTotals === 'function') recs = normalizeOrderTotals(recs);
      } catch (e) {}
      try { localStorage.setItem('all_orders', JSON.stringify(recs)); } catch (e) {}
      applying = false;
      try { allOrders = recs; } catch (e) {}
      try { if (typeof renderList === 'function') renderList(); } catch (e) {}
      try { if (typeof renderStats === 'function') renderStats(); } catch (e) {}
      try { if (typeof renderV2 === 'function') renderV2(); } catch (e) {}
    },
    meta: meta,
    setMeta: setMeta,
    /* قايمة الملازم/الصفوف (بتتزامن مع الطلبات في نفس الملف) */
    getCfg: function () {
      try {
        var raw = localStorage.getItem('predefined_binders');
        if (!raw) return null;
        var list = JSON.parse(raw);
        if (!Array.isArray(list)) return null;
        var u = Number(localStorage.getItem('predefined_binders_u') || 0) || 0;
        return { binders: { u: u, d: list } };
      } catch (e) { return null; }
    },
    setCfg: function (list, u) {
      try {
        if (!Array.isArray(list)) return;
        var before = localStorage.getItem('predefined_binders') || '';
        var after = JSON.stringify(list);
        if (before === after) {
          if (u) localStorage.setItem('predefined_binders_u', String(u));
          return;
        }
        localStorage.setItem('predefined_binders', after);
        localStorage.setItem('predefined_binders_custom', '1');
        if (u) localStorage.setItem('predefined_binders_u', String(u));
        try { predefinedBinders = list; } catch (e) {}
        try { if (typeof renderQuickChips === 'function') renderQuickChips(); } catch (e) {}
      } catch (e) {}
    }
  };

  /* توكن الدرايف للصفحة (المزامنة بتحتاج PATCH، والطبقة الأصلية بتدعم GET/POST بس) */
  var tokenCache = { token: '', exp: 0 };

  function getToken(force) {
    return new Promise(function (resolve) {
      if (!force && tokenCache.token && tokenCache.exp - 60 > Date.now() / 1000) { resolve(tokenCache.token); return; }
      if (window.AndroidNative && window.AndroidNative.getAccessToken) {
        var id = 't' + (++httpSeq);
        httpPending[id] = function (r) {
          if (r && r.ok && r.token) {
            tokenCache.token = r.token;
            tokenCache.exp = r.expires || 0;
            resolve(r.token);
          } else resolve(null);
        };
        try { window.AndroidNative.getAccessToken(id); } catch (e) { delete httpPending[id]; resolve(null); }
        return;
      }
      if (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) {
        window.__TAURI__.core.invoke('drive_token').then(function (t) {
          tokenCache.token = (t && t.access_token) || '';
          tokenCache.exp = 0;
          resolve(tokenCache.token || null);
        }, function () { resolve(null); });
        return;
      }
      resolve(null);
    });
  }

  function fetchHttp(req, token) {
    var headers = Object.assign({ Authorization: 'Bearer ' + token }, req.headers || {});
    var opts = { method: req.method, headers: headers };
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.body != null) opts.body = req.body;
    return fetch(req.url, opts).then(function (res) {
      return res.text().then(function (body) {
        var hs = {};
        try { res.headers.forEach(function (v, k) { hs[k] = v; }); } catch (e) {}
        return { status: res.status, body: body, headers: hs };
      });
    });
  }

  function nativeHttp(req) {
    return new Promise(function (resolve) {
        if (!(window.AndroidNative && window.AndroidNative.driveRequest)) {
          resolve({ status: 0, body: '', headers: {}, error: 'no_bridge' });
          return;
        }
        var id = 'h' + (++httpSeq);
        httpPending[id] = resolve;
        try {
          window.AndroidNative.driveRequest(id, req.method, req.url, JSON.stringify(req.headers || {}), req.body || '');
        } catch (e) {
          delete httpPending[id];
          resolve({ status: 0, body: '', headers: {}, error: 'bridge_fail' });
          return;
        }
        setTimeout(function () {
          if (httpPending[id]) {
            delete httpPending[id];
            resolve({ status: 0, body: '', headers: {}, error: 'timeout' });
          }
        }, 60000);
    });
  }

  var bridge = {
    driveToken: function () { return getToken(false).then(function (t) { return { access_token: t }; }); },
    http: function (req) {
      return getToken(false).then(function (token) {
        if (!token) return nativeHttp(req);
        return fetchHttp(req, token).catch(function () { return nativeHttp(req); });
      }).then(function (res) {
        if (res && res.status === 401) {
          return getToken(true).then(function (token2) {
            if (!token2) return res;
            return fetchHttp(req, token2).catch(function () { return res; });
          });
        }
        return res;
      });
    }
  };

  /* للصفحة: أي طلب على Drive API بنفس التوكن والمسار اللي بيستخدمه محرك المزامنة */
  window.__boDriveHttp = function (method, url, headers, body) {
    return bridge.http({ method: method, url: url, headers: headers || {}, body: body });
  };

  function ready() {
    return !!(window.SyncEngine && window.SyncCore && window.AndroidNative && window.AndroidNative.driveRequest);
  }

  function init() {
    if (engine) return;
    if (!ready()) { setStatusText('المزامنة مش متاحة في النسخة دي'); return; }
    var cb = document.getElementById('syncConnectBtn');
    if (cb) cb.onclick = function () { try { driveToggleConnect(); } catch (e) {} };
    engine = new window.SyncEngine({ bridge: bridge, store: store, idField: 'ID' });
    engine.on(function (ev) {
      if (ev.type === 'start') setStatusText('بيزامن…');
      if (ev.type === 'error') { lastResult = { error: String(ev.error) }; renderStatus(); }
      if (ev.type === 'done') { lastResult = ev.result; renderStatus(); }
    });
    renderStatus();
    setTimeout(runSync, 2500);
    setInterval(function () {
      try { if (document.visibilityState !== 'hidden') runSync(); } catch (e) {}
    }, 120000);
  }

  function runSync() {
    if (!engine) { init(); if (!engine) return; }
    engine.sync().then(function () {}, function () {});
  }
  window.syncNow = function () { runSync(); };

  function setStatusText(t) {
    var el = document.getElementById('syncStatusText');
    if (el) el.textContent = t;
  }

  function two(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(ts) {
    try {
      var d = new Date(ts);
      return two(d.getHours()) + ':' + two(d.getMinutes());
    } catch (e) { return ''; }
  }

  function explain(err) {
    var e = String(err || '');
    if (/Invalid field|invalid/i.test(e)) return 'خطأ في طلب الدرايف — حدّث التطبيق لآخر نسخة';
    if (/not_connected/.test(e)) return 'حساب جوجل مش متصل — دوس «ربط الحساب»';
    if (/401/.test(e)) return 'الحساب محتاج ربط تاني (انتهت الصلاحية)';
    if (/timeout|Failed to fetch|NetworkError/i.test(e)) return 'النت مش سامح بالمزامنة — جرب تاني';
    if (/drive list 404|not found/i.test(e)) return 'ملف المزامنة مش موجود على الدرايف';
    return e;
  }

  function renderStatus() {
    var el = document.getElementById('syncStatusText');
    if (!el) return;
    // زرار الربط بيظهر بس لما الحساب مش متصل
    try {
      var stNow = (typeof driveStatusLocal === 'function') ? driveStatusLocal() : null;
      var btn = document.getElementById('syncConnectBtn');
      if (btn) btn.style.display = (stNow && stNow.connected) ? 'none' : 'inline-block';
    } catch (e) {}

    var bits = [];
    if (lastResult && lastResult.error) {
      bits.push('ما قدرتش أزامن: ' + explain(lastResult.error));
    } else if (lastResult && lastResult.conflicts && lastResult.conflicts.length) {
      bits.push('طلب اتعدل من الجهازين — النسخة التانية محفوظة جوه الطلب');
    }
    var st = engine ? engine.status() : {};
    if (lastResult && !lastResult.error) {
      var n = 0;
      try { n = (store.readRecords() || []).length; } catch (e) {}
      bits.push(n + ' طلب');
    }
    if (st.lastSyncAt) bits.push('آخر مزامنة ' + fmtTime(st.lastSyncAt));
    if (!bits.length) bits.push('لسه ما اتعملتش مزامنة');
    el.textContent = bits.join(' · ');
    el.style.color = (lastResult && lastResult.error) ? '#b91c1c' : 'var(--muted)';
  }

  /* أي تعديل في الطلبات → مزامنة بعد ٥ ثواني */
  (function hookWrites() {
    try {
      var current = localStorage.setItem.bind(localStorage);
      localStorage.setItem = function (k, v) {
        current(k, v);
        if (k === 'all_orders' && !applying) schedulePush();
      };
    } catch (e) {}
  })();

  /* أول ما الحساب يتوصل: مزامنة فورًا بدل ما نستنى الدقيقتين */
  (function hookDriveUi() {
    var orig = window.refreshDriveUI;
    if (typeof orig !== 'function') return;
    var wasConnected = false;
    window.refreshDriveUI = function () {
      var r = orig.apply(this, arguments);
      try {
        var st = (typeof driveStatusLocal === 'function') ? driveStatusLocal() : {};
        var nowConnected = !!(st && st.connected);
        if (nowConnected && !wasConnected) setTimeout(runSync, 500);
        wasConnected = nowConnected;
      } catch (e) {}
      return r;
    };
  })();

  function schedulePush() {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { pushTimer = null; runSync(); }, 5000);
  }
  /* الصفحة بتنادي دي بعد ما تحفظ الإعدادات عشان القايمة تطلع للدرايف فورًا */
  window.__boScheduleSync = schedulePush;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 800); });
  } else {
    setTimeout(init, 800);
  }
})();
