/* =======================================================================
   طبقة المنصة: نفس الواجهة على الموبايل والكمبيوتر
   =======================================================================
   الموبايل: NativeApp (جسر أندرويد) + ردود بالـcallback
   الكمبيوتر: Tauri (invoke)
   الاستخدام:
     await P.driveStatus()          -> {connected, email}
     await P.driveConnect()         -> {connected, email}
     await P.http(method, url, headers, body) -> {status, body, headers}
     await P.saveFile(name, base64) -> {path}
     P.openUrl(url)
   ======================================================================= */

(function (root) {
  'use strict';

  var isTauri = !!(root.__TAURI__ && root.__TAURI__.core && root.__TAURI__.core.invoke);
  var isAndroid = !!(root.NativeApp && root.NativeApp.http);
  var seq = 0;
  var cbs = {};

  // الردود من أندرويد بترجع بالمعرّف
  root.__native = function (id, res) {
    var cb = cbs[id];
    if (cb) { delete cbs[id]; cb(res); }
  };

  function callNative(method, args) {
    return new Promise(function (resolve) {
      var id = 'n' + (++seq);
      cbs[id] = resolve;
      try {
        root.NativeApp[method].apply(root.NativeApp, [id].concat(args));
      } catch (e) {
        delete cbs[id];
        resolve({ ok: false, error: String(e && e.message || e) });
      }
    });
  }

  function invoke(cmd, args) {
    return root.__TAURI__.core.invoke(cmd, args || {});
  }

  var P = {
    platform: isTauri ? 'desktop' : (isAndroid ? 'android' : 'web'),

    async driveStatus() {
      if (isTauri) return invoke('drive_status');
      if (isAndroid) {
        var r = await callNative('driveStatus', []);
        return { connected: !!r.connected, email: r.email || '' };
      }
      return { connected: false, email: '' };
    },

    async driveConnect() {
      if (isTauri) return invoke('drive_connect');
      if (isAndroid) {
        var r = await callNative('driveConnect', []);
        return { connected: !!r.connected, email: r.email || '', error: r.error || '' };
      }
      return { connected: false, error: 'no_native_layer' };
    },

    async driveToken() {
      if (isTauri) return invoke('drive_token');
      // على الموبايل التوكن جوّه الطبقة الأصلية، مش بنطلعه للصفحة
      return { access_token: null, email: '' };
    },

    async http(method, url, headers, body) {
      if (isTauri) {
        var r = await invoke('http_request', {
          req: { method: method, url: url, headers: headers || {}, body: body || null }
        });
        return { status: r.status, body: r.body, headers: r.headers || {} };
      }
      if (isAndroid) {
        var res = await callNative('http', [method, url, JSON.stringify(headers || {}), body || null]);
        if (res && res.ok) return { status: res.status, body: res.body, headers: res.headers || {} };
        return { status: 0, body: '', headers: {}, error: (res && res.error) || 'native_error' };
      }
      throw new Error('no_native_layer');
    },

    async saveFile(name, base64) {
      if (isTauri) return { path: await invoke('save_file', { name: name, dataBase64: base64 }) };
      if (isAndroid) {
        var r = await callNative('saveFile', [name, base64]);
        return { path: r.path || '', error: r.error || '' };
      }
      return { path: '' };
    },

    async saveTextFile(name, text) {
      var b64 = btoa(unescape(encodeURIComponent(text)));
      return P.saveFile(name, b64);
    },

    openUrl(url) {
      if (isTauri) { invoke('open_url', { url: url }); return; }
      if (isAndroid) { root.NativeApp.openUrl(url); return; }
      root.open(url, '_blank');
    },

    async revealFile(path) {
      if (isTauri) return invoke('reveal_file', { path: path });
      return null;
    }
  };

  root.P = P;
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
})(typeof globalThis !== 'undefined' ? globalThis : this);
