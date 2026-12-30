#!/usr/bin/env python3
"""يبني صفحة التطبيق النهائية من صفحة الـAPK الأصلية + طبقة المزامنة.
   الاستخدام: python3 patch.py <original.html> <out.html> <android|desktop> <repo_dir>
"""
import io, sys, os

orig_path, out_path, target, repo = sys.argv[1:5]

html = io.open(orig_path, encoding='utf-8').read()

def read(p):
    return io.open(os.path.join(repo, p), encoding='utf-8').read()

sync_js = read('src/sync-core.js') + '\n' + read('src/sync.js') + '\n' + read('src/sync-block.js')

SYNC_CARD = '''
    <!-- مزامنة الكمبيوتر والموبايل -->
    <div style="border:1px solid var(--border); background:var(--bg); border-radius:14px; padding:12px; margin-bottom:14px; text-align:right;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
        <div style="flex:1; min-width:0;">
          <div style="font-size:12.5px; font-weight:800; color:var(--text); display:flex; align-items:center; gap:6px;">
            <span style="display:flex; align-items:center; justify-content:center; width:26px; height:26px; border-radius:8px; background:rgba(95,90,246,0.1); color:var(--primary); flex-shrink:0;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:14px; height:14px;"><path d="M21 12a9 9 0 0 1-9 9m9-9a9 9 0 0 0-9-9m9 9H3m9 9a9 9 0 0 1-9-9m9 9c1.7-2.2 2.7-5.2 2.7-9S13.7 4.2 12 2"/></svg>
            </span>
            مزامنة الكمبيوتر والموبايل
          </div>
          <div id="syncStatusText" style="font-size:11px; color:var(--muted); margin-top:4px; line-height:1.45;">جارٍ الفحص...</div>
        </div>
        <button id="syncNowBtn" type="button" onclick="syncNow()" style="flex-shrink:0; padding:8px 12px; border-radius:10px; border:1px solid var(--primary-light); background:rgba(95,90,246,0.08); color:var(--primary); font-size:11.5px; font-weight:800; cursor:pointer; font-family:inherit;">مزامنة الآن</button>
      </div>
    </div>
'''

ANCHOR_CARD = '<div style="max-height: 40vh; overflow-y: auto; margin-bottom: 14px;" id="settingsBindersList">'
if ANCHOR_CARD not in html:
    print('ERROR: settings anchor not found'); sys.exit(2)
html = html.replace(ANCHOR_CARD, SYNC_CARD + '    ' + ANCHOR_CARD, 1)

SYNC_SCRIPT = '\n<script>\n' + sync_js + '\n</script>\n'
i = html.rfind('</body>')
if i < 0:
    print('ERROR: </body> not found'); sys.exit(2)
html = html[:i] + SYNC_SCRIPT + html[i:]

if target == 'desktop':
    shim = read('src/native-shim.js')
    block = '<script>\n' + shim + '\n</script>\n'
    j = html.find('<head>')
    if j < 0:
        print('ERROR: <head> not found'); sys.exit(2)
    j += len('<head>')
    html = html[:j] + '\n' + block + html[j:]

io.open(out_path, 'w', encoding='utf-8').write(html)
print('wrote', out_path, len(html), 'bytes; target=', target)
