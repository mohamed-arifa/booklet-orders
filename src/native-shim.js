/* =======================================================================
   جسر الكمبيوتر: بيقدّم نفس واجهة الأندرويد (AndroidNative) فوق Tauri
   =======================================================================
   كده نفس صفحة التطبيق بتشتغل على الموبايل والكمبيوتر من غير أي تغيير.
   ======================================================================= */
(function () {
  'use strict';

  function tauriReady() {
    return !!(window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke);
  }

  // لو واجهة Tauri لسه ما اتحمّلتش، نستنى لحد ٣ ثواني
  if (!tauriReady()) {
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (tauriReady()) {
        clearInterval(timer);
        install();
      } else if (tries > 60) {
        clearInterval(timer);
      }
    }, 50);
  }

  function install() {
  var invoke = window.__TAURI__.core.invoke;

  var statusCache = { configured: true, connected: false, email: '', lastError: '' };

  function reply(id, obj) {
    try {
      if (typeof window.__driveCallback === 'function') {
        window.__driveCallback(String(id), JSON.stringify(obj));
      }
    } catch (e) {}
  }

  function toast(msg) {
    try { if (typeof showToast === 'function') showToast(msg); } catch (e) {}
  }

  function refreshDrive() {
    invoke('drive_status').then(function (s) {
      statusCache.connected = !!s.connected;
      statusCache.email = s.email || '';
      try { if (typeof refreshDriveUI === 'function') refreshDriveUI(); } catch (e) {}
    }).catch(function () {});
  }

  async function authHeaders() {
    var t = await invoke('drive_token');
    return { Authorization: 'Bearer ' + (t && t.access_token || '') };
  }

  async function api(method, url, headers, body) {
    var h = Object.assign({}, headers || {});
    var extra = await authHeaders();
    Object.assign(h, extra);
    var r = await invoke('http_request', { req: { method: method, url: url, headers: h, body: body || null } });
    if (r.status === 401) {
      Object.assign(h, await authHeaders());
      r = await invoke('http_request', { req: { method: method, url: url, headers: h, body: body || null } });
    }
    return r;
  }

  async function createFolder(name) {
    var r = await api('POST', 'https://www.googleapis.com/drive/v3/files?fields=id,webViewLink',
      { 'Content-Type': 'application/json' },
      JSON.stringify({ name: String(name || 'عميل'), mimeType: 'application/vnd.google-apps.folder' }));
    if (r.status !== 200) throw new Error('drive ' + r.status + ' ' + String(r.body || '').slice(0, 120));
    var f = JSON.parse(r.body || '{}');
    return f.webViewLink || ('https://drive.google.com/drive/folders/' + f.id);
  }

  function b64ToText(b64) {
    try { return decodeURIComponent(escape(atob(b64))); } catch (e) { return ''; }
  }

  window.AndroidNative = {
    /* نسخة أمان من البيانات */
    readMirror: function () {
      try { return localStorage.getItem('native_mirror') || ''; } catch (e) { return ''; }
    },
    mirrorData: function (s) {
      try { localStorage.setItem('native_mirror', String(s || '')); } catch (e) {}
    },

    /* الدرايف */
    driveStatus: function () {
      refreshDrive();
      return JSON.stringify(statusCache);
    },
    driveConnect: function (id) {
      invoke('drive_connect').then(function (r) {
        statusCache.connected = !!r.connected;
        statusCache.email = r.email || '';
        statusCache.lastError = '';
        reply(id, { ok: !!r.connected, connected: !!r.connected, email: r.email || '' });
        try { if (typeof refreshDriveUI === 'function') refreshDriveUI(); } catch (e) {}
      }).catch(function (e) {
        statusCache.lastError = String(e && e.message || e);
        reply(id, { ok: false, error: 'الربط ما كملش: ' + statusCache.lastError });
        try { if (typeof refreshDriveUI === 'function') refreshDriveUI(); } catch (e2) {}
      });
    },
    driveDisconnect: function (id) {
      invoke('drive_disconnect').then(function () {
        statusCache.connected = false;
        statusCache.email = '';
        reply(id, { ok: true });
        try { if (typeof refreshDriveUI === 'function') refreshDriveUI(); } catch (e) {}
      }).catch(function (e) { reply(id, { ok: false, error: String(e) }); });
    },
    createDriveFolder: function (name, id) {
      createFolder(name).then(function (link) {
        reply(id, { ok: true, link: link });
      }).catch(function (e) {
        reply(id, { ok: false, error: String(e && e.message || e) });
      });
    },
    driveRequest: function (id, method, url, headersJson, body) {
      var headers = {};
      try { headers = JSON.parse(headersJson || '{}'); } catch (e) {}
      api(method, url, headers, body).then(function (r) {
        reply(id, { ok: true, status: r.status, body: r.body, headers: r.headers || {} });
      }).catch(function (e) {
        reply(id, { ok: false, error: String(e && e.message || e) });
      });
    },

    /* الملفات */
    shareFileBase64: function (base64, name, mime) {
      invoke('save_file', { name: name, dataBase64: base64 }).then(function (p) {
        toast('اتحفظ في: ' + p);
        invoke('reveal_file', { path: p }).catch(function () {});
      }).catch(function (e) { toast('مش قادر أحفظ الملف: ' + e); });
    },
    shareText: function (text, name, mime) {
      invoke('save_text_file', { name: name, text: String(text) }).then(function (p) {
        toast('اتحفظ في: ' + p);
        invoke('reveal_file', { path: p }).catch(function () {});
      }).catch(function (e) { toast('مش قادر أحفظ الملف: ' + e); });
    },
    shareCsv: function (csv, name) {
      window.AndroidNative.shareText(csv, name || 'export.csv', 'text/csv');
    },

    /* الطباعة */
    printHtml: function (html) {
      var f = document.createElement('iframe');
      f.style.position = 'fixed';
      f.style.left = '-10000px';
      f.style.width = '800px';
      f.style.height = '600px';
      f.style.border = '0';
      document.body.appendChild(f);
      try {
        var d = f.contentWindow.document;
        d.open(); d.write(html); d.close();
        setTimeout(function () {
          try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {}
        }, 500);
      } catch (e) { toast('مش قادر أطبع'); }
    },

    /* روابط ونصوص */
    openExternal: function (url) { invoke('open_url', { url: String(url) }); },
    openWhatsapp: function (url) { invoke('open_url', { url: String(url) }); },
    copyText: function (text) {
      try { navigator.clipboard.writeText(String(text)); } catch (e) {}
    },

    /* سلوك النافذة */
    clearHistory: function () {},
    exitApp: function () { try { window.close(); } catch (e) {} },
    contentTopInset: function () { return 0; },
    setChromeColor: function () {}
  };
  }

  if (tauriReady()) install();
})();
