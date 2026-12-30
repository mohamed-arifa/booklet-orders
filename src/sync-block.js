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
      try { localStorage.setItem('all_orders', JSON.stringify(recs)); } catch (e) {}
      applying = false;
      try { allOrders = recs; } catch (e) {}
      try { if (typeof renderList === 'function') renderList(); } catch (e) {}
      try { if (typeof renderStats === 'function') renderStats(); } catch (e) {}
      try { if (typeof renderV2 === 'function') renderV2(); } catch (e) {}
    },
    meta: meta,
    setMeta: setMeta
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

  function ready() {
    return !!(window.SyncEngine && window.SyncCore && window.AndroidNative && window.AndroidNative.driveRequest);
  }

  function init() {
    if (engine) return;
    if (!ready()) { setStatusText('المزامنة مش متاحة في النسخة دي'); return; }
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

  function renderStatus() {
    var el = document.getElementById('syncStatusText');
    if (!el) return;
    var bits = [];
    if (lastResult && lastResult.error) {
      bits.push('ما قدرتش أزامن: ' + lastResult.error);
    } else if (lastResult && lastResult.conflicts && lastResult.conflicts.length) {
      bits.push('طلب اتعدل من الجهازين — النسخة التانية محفوظة جوه الطلب');
    }
    var st = engine ? engine.status() : {};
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

  function schedulePush() {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { pushTimer = null; runSync(); }, 5000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(init, 800); });
  } else {
    setTimeout(init, 800);
  }
})();
