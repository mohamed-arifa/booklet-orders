/* =======================================================================
   مزامنة «طلبات الملازم» — المحرّك (درايف)
   =======================================================================
   بيستخدم SyncCore للدمج، وبيبني على جسر أصلي (bridge) بيوفّر:
     bridge.driveToken()            -> { access_token, email }
     bridge.http({method,url,headers,body}) -> { status, body, headers }
     bridge.driveConnect()          -> { connected, email }   (الكمبيوتر بس)
     bridge.driveStatus()           -> { connected, email }
   التخزين المحلي (store):
     store.readRecords()            -> [ {id, ...}, ... ]
     store.writeRecords(records)    -> void
     store.meta(key) / store.setMeta(key, value)
   ======================================================================= */

(function (root) {
  'use strict';

  var Core = root.SyncCore;
  var FILE_NAME = 'booklet-orders-sync.json';
  var K_BASE = 'sync:base';
  var K_ETAG = 'sync:etag';
  var K_FILEID = 'sync:fileId';
  var K_LAST = 'sync:lastAt';
  var K_BACKUPS = 'sync:backups';
  var K_DEVICE = 'sync:deviceId';

  function api() {
    return 'https://www.googleapis.com/drive/v3';
  }

  function q(s) { return encodeURIComponent(s); }

  function SyncEngine(opts) {
    this.bridge = opts.bridge || (root.P ? {
      driveToken: function () { return root.P.driveToken(); },
      http: function (r) { return root.P.http(r.method, r.url, r.headers, r.body); }
    } : null);
    this.store = opts.store;
    this.idField = opts.idField || 'id';
    this.deviceId = this.store.meta(K_DEVICE) || makeDeviceId(this.store);
    this.running = false;
    this.queue = [];
    this.listeners = [];
  }

  function makeDeviceId(store) {
    var id = 'dev-' + Math.random().toString(36).slice(2, 10);
    store.setMeta(K_DEVICE, id);
    return id;
  }

  SyncEngine.prototype.on = function (fn) { this.listeners.push(fn); };
  SyncEngine.prototype.emit = function (ev) {
    this.listeners.forEach(function (f) { try { f(ev); } catch (e) {} });
  };

  SyncEngine.prototype.status = function () {
    return {
      lastSyncAt: this.store.meta(K_LAST) || 0,
      deviceId: this.deviceId,
      conflicts: Core.countConflicts(this.store.meta(K_BASE))
    };
  };

  /* ---------- درايف ---------- */

  SyncEngine.prototype._http = async function (method, url, headers, body) {
    var t = await this.bridge.driveToken();
    var h = Object.assign({}, headers || {});
    if (t && t.access_token) h.Authorization = 'Bearer ' + t.access_token;
    var r = await this.bridge.http({ method: method, url: url, headers: h, body: body || null });
    if (r.status === 401) {
      // توكن قديم: الجسر بيجدّده، نجرب مرة واحدة كمان
      var t2 = await this.bridge.driveToken();
      var h2 = Object.assign({}, headers || {});
      if (t2 && t2.access_token) h2.Authorization = 'Bearer ' + t2.access_token;
      r = await this.bridge.http({ method: method, url: url, body: body || null, headers: h2 });
    }
    return r;
  };

  SyncEngine.prototype._findFile = async function () {
    // Drive v3 مفيهاش حقل etag في files.list — بنستخدم version / md5Checksum
    var url = api() + '/files?spaces=drive&pageSize=10&fields=' +
      q('files(id,name,modifiedTime,version,md5Checksum)') +
      '&q=' + q("name='" + FILE_NAME + "' and trashed=false");
    var r = await this._http('GET', url);
    if (r.status !== 200) throw new Error('drive list ' + r.status + ': ' + String(r.body).slice(0, 200));
    var data = JSON.parse(r.body || '{}');
    var files = data.files || [];
    if (!files.length) return null;
    files.sort(function (a, b) { return (b.modifiedTime || '').localeCompare(a.modifiedTime || ''); });
    return files[0];
  };

  SyncEngine.prototype._readRemote = async function () {
    var f = await this._findFile();
    if (!f) return null;

    // بيانات الملف (نسخة + بصمة) — الـETag بييجي في الهيدر مش في الحقول
    var metaRes = await this._http('GET', api() + '/files/' + f.id + '?fields=id,name,version,md5Checksum');
    var meta = {};
    if (metaRes.status === 200) { try { meta = JSON.parse(metaRes.body); } catch (e) {} }
    else if (metaRes.status === 404) return null;

    var r = await this._http('GET', api() + '/files/' + f.id + '?alt=media');
    if (r.status === 404) return null;
    if (r.status !== 200) throw new Error('drive read ' + r.status + ': ' + String(r.body).slice(0, 200));
    var doc;
    try { doc = JSON.parse(r.body); } catch (e) { throw new Error('sync file corrupted'); }
    return {
      doc: doc,
      etag: (r.headers && (r.headers.etag || r.headers.ETag)) || (metaRes.headers && (metaRes.headers.etag || metaRes.headers.ETag)) || null,
      version: meta.version || f.version || 0,
      md5: meta.md5Checksum || f.md5Checksum || '',
      fileId: f.id
    };
  };

  SyncEngine.prototype._createRemote = async function (doc) {
    var meta = JSON.stringify({ name: FILE_NAME, mimeType: 'application/json' });
    var r = await this._http('POST', api() + '/files?fields=id', { 'Content-Type': 'application/json' }, meta);
    if (r.status !== 200) throw new Error('drive create ' + r.status + ': ' + String(r.body).slice(0, 200));
    var f = JSON.parse(r.body);
    return this._writeRemote(doc, f.id, null);
  };

  SyncEngine.prototype._writeRemote = async function (doc, fileId, token) {
    token = token || {};
    var headers = { 'Content-Type': 'application/json' };

    if (token.etag) {
      headers['If-Match'] = token.etag;
    } else if (token.version) {
      // مفيش ETag: نتأكد إن الملف ما اتغيرش قبل ما نكتب
      var check = await this._http('GET', api() + '/files/' + fileId + '?fields=id,version');
      var cur = {};
      try { cur = JSON.parse(check.body); } catch (e) {}
      if (cur.version && token.version && cur.version !== token.version) return { conflict: true };
    }

    var r = await this._http(
      'PATCH',
      'https://www.googleapis.com/upload/drive/v3/files/' + fileId + '?uploadType=media&fields=id,version,md5Checksum',
      headers,
      JSON.stringify(doc)
    );
    if (r.status === 412 || r.status === 409) return { conflict: true };
    if (r.status !== 200) throw new Error('drive write ' + r.status + ': ' + String(r.body).slice(0, 200));
    var out = {};
    try { out = JSON.parse(r.body); } catch (e) {}
    return {
      conflict: false,
      etag: (r.headers && (r.headers.etag || r.headers.ETag)) || null,
      version: out.version || 0,
      fileId: fileId
    };
  };

  /* ---------- دورة المزامنة ---------- */

  SyncEngine.prototype._backup = function (doc) {
    var list = this.store.meta(K_BACKUPS) || [];
    list.push({ at: Date.now(), doc: doc });
    while (list.length > 10) list.shift();
    this.store.setMeta(K_BACKUPS, list);
  };

  SyncEngine.prototype._runOnce = async function () {
    var base = this.store.meta(K_BASE) || null;
    var records = this.store.readRecords() || [];
    var localDoc = Core.docFromRecords(records, base, { deviceId: this.deviceId, idField: this.idField });

    // قايمة الملازم/الصفوف بتسافر مع نفس المستند
    var localCfg = this.store.getCfg ? this.store.getCfg() : null;
    if (localCfg) localDoc.cfg = { binders: localCfg.binders };

    var remote = await this._readRemote();

    if (!remote) {
      // أول مرة: نرفع نسخة الجهاز زي ما هي
      var created = await this._createRemote(localDoc);
      if (created.conflict) return { status: 'retry' };
      this.store.setMeta(K_BASE, localDoc);
      this.store.setMeta(K_ETAG, created.etag);
      this.store.setMeta(K_FILEID, created.fileId);
      this.store.setMeta(K_LAST, Date.now());
      return { status: 'ok', created: true, pushed: Object.keys(localDoc.recs).length, conflicts: [] };
    }

    var merged = Core.mergeDocs(base, localDoc, remote.doc, { deviceId: this.deviceId });

    var cfgMerged = Core.mergeCfg(localCfg, (remote.doc && remote.doc.cfg) || null);
    if (cfgMerged.doc) merged.doc.cfg = cfgMerged.doc;

    var changedRemote = Core.stableStringify(merged.doc.recs) !== Core.stableStringify(remote.doc.recs)
      || Core.stableStringify(merged.doc.cfg || null) !== Core.stableStringify((remote.doc && remote.doc.cfg) || null);
    if (changedRemote) {
      var w = await this._writeRemote(merged.doc, remote.fileId, { etag: remote.etag, version: remote.version });
      if (w.conflict) return { status: 'retry' };
      this.store.setMeta(K_ETAG, w.etag);
    } else {
      this.store.setMeta(K_ETAG, remote.etag);
    }
    this.store.setMeta(K_FILEID, remote.fileId);

    // نحدّث المحلي بالنتيجة (لو مختلف)
    var localRecs = Core.recordsFromDoc(merged.doc, this.idField);
    if (Core.stableStringify(localRecs) !== Core.stableStringify(records)) {
      this.store.writeRecords(localRecs);
    }

    // تطبيق قايمة الملازم الجاية من الجهاز التاني
    if (cfgMerged.apply && this.store.setCfg) {
      try {
        this.store.setCfg(cfgMerged.apply, (cfgMerged.doc && cfgMerged.doc.binders && cfgMerged.doc.binders.u) || 0);
      } catch (e) {}
    }

    this._backup(merged.doc);
    this.store.setMeta(K_BASE, merged.doc);
    this.store.setMeta(K_LAST, Date.now());

    return {
      status: 'ok',
      pushed: changedRemote,
      pulled: true,
      conflicts: merged.conflicts || []
    };
  };

  SyncEngine.prototype.sync = function () {
    var self = this;
    if (self.running) {
      return new Promise(function (resolve) { self.queue.push(resolve); });
    }
    self.running = true;
    self.emit({ type: 'start' });

    var attempt = 0;
    function go() {
      attempt++;
      return self._runOnce().then(function (res) {
        if (res.status === 'retry' && attempt < 6) {
          return new Promise(function (r) { setTimeout(r, 300 * attempt + Math.random() * 400); }).then(go);
        }
        return res;
      });
    }

    return go()
      .then(function (res) {
        self.running = false;
        self.emit({ type: 'done', result: res });
        var waiting = self.queue.splice(0);
        waiting.forEach(function (r) { r(self.sync()); });
        return res;
      })
      .catch(function (err) {
        self.running = false;
        self.emit({ type: 'error', error: String(err && err.message || err) });
        var waiting = self.queue.splice(0);
        waiting.forEach(function (r) { r(Promise.reject(err)); });
        throw err;
      });
  };

  root.SyncEngine = SyncEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = SyncEngine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
