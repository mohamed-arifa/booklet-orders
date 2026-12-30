#!/usr/bin/env python3
"""يبني صفحة التطبيق النهائية من صفحة الـAPK الأصلية + طبقة المزامنة.
   الاستخدام: python3 patch.py <original.html> <out.html> <android|desktop> <repo_dir>
"""
import io, sys, os, datetime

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
        <div style="display:flex; flex-direction:column; gap:6px; flex-shrink:0;">
          <button id="syncNowBtn" type="button" onclick="syncNow()" style="padding:8px 12px; border-radius:10px; border:1px solid var(--primary-light); background:rgba(95,90,246,0.08); color:var(--primary); font-size:11.5px; font-weight:800; cursor:pointer; font-family:inherit;">مزامنة الآن</button>
          <button id="syncConnectBtn" type="button" style="display:none; padding:8px 12px; border-radius:10px; border:1px solid var(--primary); background:var(--primary); color:#ffffff; font-size:11.5px; font-weight:800; cursor:pointer; font-family:inherit;">ربط الحساب</button>
        </div>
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

# ١) الترميز لازم يتعلن قبل أي سكريبت فيه عربي (الصفحة الأصلية كان فيها ميتا الترميز بعد سكريبت طويل)
CHAR_META = '<meta charset="utf-8">'
if CHAR_META not in html[:400].lower():
    j = html.find('<head>')
    j += len('<head>')
    html = html[:j] + '\n' + CHAR_META + html[j:]

# ٢) بصمة إصدار ظاهرة في «خيارات إضافية» عشان نعرف النسخة اللي شغالة فعلاً
STAMP_ANCHOR = '<button onclick="closeMoreMenu()" style="width:100%; text-align:center; padding:12px;'
if STAMP_ANCHOR not in html:
    print('ERROR: stamp anchor not found'); sys.exit(2)
stamp_label = 'نسخة الكمبيوتر' if target == 'desktop' else 'نسخة الأندرويد'
stamp_ver = os.environ.get('BO_VERSION', '3.0')
stamp_time = os.environ.get('BO_BUILD_TIME') or datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
STAMP = (
    '<div style="text-align:center; font-size:11px; font-weight:700; color:var(--muted); '
    'padding:6px 0 2px; line-height:1.6; direction:rtl;">'
    + stamp_label + ' ' + stamp_ver + ' &middot; بناء ' + stamp_time + '</div>\n      '
)
html = html.replace(STAMP_ANCHOR, STAMP + STAMP_ANCHOR, 1)

io.open(out_path, 'w', encoding='utf-8').write(html)
print('wrote', out_path, len(html), 'bytes; target=', target)
