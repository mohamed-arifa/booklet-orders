#!/usr/bin/env python3
"""تعديلات محمد الجديدة على صفحة التطبيق:
   ١) الإجمالي المستلم يبقى تراكمي على كل الطلبات (مع توضيح الإجمالي والمتبقي).
   ٢) حالة تسليم لكل طلب (تم التسليم / لم يسلم) + بادج + زرار + فلتر.
   الاستخدام: python3 patch-features.py <in.html> <out.html>
"""
import io, sys

src, dst = sys.argv[1:3]
html = io.open(src, encoding='utf-8').read()


def rep(old, new, count=1):
    global html
    if old not in html:
        print('ERROR: anchor not found ->', old[:90].replace('\n', '\\n'))
        sys.exit(2)
    html = html.replace(old, new, count)


# ---------- ١) الإجمالي المستلم ----------

rep('''    <div class="v2-lbl">دخل النهاردة</div>
    <div class="v2-amt"><b id="v2Today">٠</b><span>ج.م</span></div>''',
    '''    <div class="v2-lbl">الإجمالي المستلم</div>
    <div class="v2-amt"><b id="v2Today">٠</b><span>ج.م</span></div>
    <div id="v2RecvSub" style="font-size:10.5px; font-weight:700; color:var(--muted); margin-top:2px; opacity:0.9;"></div>''')

rep('''    return { list:list, today:today, paid:paid, partial:partial, unpaid:unpaid, due:due, late:late, lateCount:lateCount, count:list.length };''',
    '''    var totalPaid = 0, totalAll = 0, delivered = 0, undelivered = 0;
    list.forEach(function(o){
      totalPaid += orderPaid(o);
      totalAll += orderTotal(o);
      if (o.Delivered) delivered++; else undelivered++;
    });
    return { list:list, today:today, totalPaid:totalPaid, totalAll:totalAll, delivered:delivered, undelivered:undelivered, paid:paid, partial:partial, unpaid:unpaid, due:due, late:late, lateCount:lateCount, count:list.length };''')

rep('''    el = document.getElementById('v2Today'); if (el) el.textContent = money(st.today);''',
    '''    el = document.getElementById('v2Today'); if (el) el.textContent = money(st.totalPaid != null ? st.totalPaid : st.today);
    el = document.getElementById('v2RecvSub');
    if (el) el.textContent = 'إجمالي الطلبات ' + money(st.totalAll || 0) + ' ج · المتبقي ' + money(st.due || 0) + ' ج';''')

# ---------- ٢) حالة التسليم ----------

# فلترين جداد
rep('''        <button data-filter="paid" style="--btn-color: #10b981;">دفع</button>''',
    '''        <button data-filter="paid" style="--btn-color: #10b981;">دفع</button>
        <button data-filter="undelivered" style="--btn-color: #f59e0b;">لم يسلم</button>
        <button data-filter="delivered" style="--btn-color: #0ea5e9;">تم التسليم</button>''')

# عدّادات
rep('''  let partialCount = 0;''',
    '''  let partialCount = 0;
  let deliveredCount = 0;
  let undeliveredCount = 0;''')

rep('''      totalCount++;''',
    '''      totalCount++;
      if (o.Delivered) deliveredCount++; else undeliveredCount++;''')

rep('''  if (btnPaid) btnPaid.innerHTML = `دفع <span class="chip-count">${paidCount}</span>`;''',
    '''  if (btnPaid) btnPaid.innerHTML = `دفع <span class="chip-count">${paidCount}</span>`;
  const btnDelivered = document.querySelector('.filters button[data-filter="delivered"]');
  const btnUndelivered = document.querySelector('.filters button[data-filter="undelivered"]');
  if (btnDelivered) btnDelivered.innerHTML = `تم التسليم <span class="chip-count">${deliveredCount}</span>`;
  if (btnUndelivered) btnUndelivered.innerHTML = `لم يسلم <span class="chip-count">${undeliveredCount}</span>`;''')

# مطابقة الفلتر
rep('''      || (currentFilter==='unpaid' && statusLabel==='لم يدفع');''',
    '''      || (currentFilter==='unpaid' && statusLabel==='لم يدفع')
      || (currentFilter==='delivered' && !!o.Delivered)
      || (currentFilter==='undelivered' && !o.Delivered);''')

# بادج على الكارت
rep('''          <span class="status-pill-revolut ${statusClass}">${statusLabel}</span>''',
    '''          <span class="status-pill-revolut ${statusClass}">${statusLabel}</span>
          <span class="status-pill-revolut" style="background:${o.Delivered?'rgba(16,185,129,0.12)':'rgba(244,63,94,0.10)'}; color:${o.Delivered?'#0f766e':'#be123c'}; border:1px solid ${o.Delivered?'rgba(16,185,129,0.35)':'rgba(244,63,94,0.30)'}; font-size:9.5px; padding:2px 7px; border-radius:999px; font-weight:800;">${o.Delivered?'تم التسليم':'لم يسلم'}</span>''')

# زرار التسليم في الكارت
rep('''          <button class="action-btn edit" onclick="event.stopPropagation(); editOrder('${o.ID}')">''',
    '''          <button class="action-btn" onclick="event.stopPropagation(); toggleDelivered('${o.ID}')" style="flex:1.5; background:${o.Delivered?'rgba(16,185,129,0.10)':'rgba(245,158,11,0.12)'}; color:${o.Delivered?'#0f766e':'#b45309'}; border-color:${o.Delivered?'rgba(16,185,129,0.3)':'rgba(245,158,11,0.3)'};">
            ${o.Delivered ? 'تم التسليم ✓' : 'تسليم الطلب'}
          </button>
          <button class="action-btn edit" onclick="event.stopPropagation(); editOrder('${o.ID}')">''')

# بادج التسليم في قايمة «آخر الطلبات» في الرئيسية
rep('''            + '<span class="v2-pill '+pillCls+'">'+label+'</span></div>' ''' .strip(),
    '''            + '<span class="v2-pill '+pillCls+'">'+label+'</span>'
            + '<span class="v2-pill" style="background:'+(o.Delivered?'rgba(16,185,129,0.12)':'rgba(244,63,94,0.10)')+';color:'+(o.Delivered?'#0f766e':'#be123c')+';">'+(o.Delivered?'تم التسليم':'لم يسلم')+'</span></div>' ''' .strip())

# زرار التسليم: كلمة واحدة قصيرة
rep('''            ${o.Delivered ? 'تم التسليم ✓' : 'تسليم الطلب'}''',
    '''            ${o.Delivered ? 'مُسلَّم ✓' : 'تسليم'}''')

# أزرار الكارت متساوية + مسافة تحت عشان زرار + ما يغطيش الأزرار
rep('''  .action-btn-group {
    display: flex;
    gap: 8px;
    margin-top: 14px;
    align-items: center;
  }''',
    '''  .action-btn-group {
    display: flex;
    gap: 8px;
    margin-top: 14px;
    align-items: center;
  }

  /* الأزرار النصية في الكارت متساوية، وأزرار الأيقونات بعرض ثابت */
  .action-btn-group .action-btn { flex: 1 1 0; min-width: 0; padding: 0 6px; justify-content: center; }
  .action-btn-group .action-btn.edit,
  .action-btn-group .action-btn.del { flex: 0 0 44px; }
  #list { padding-bottom: 118px; }''')

# قايمة الخيارات: «استعادة» بس بدل الكلمتين
rep('''        استعادة من نسخة احتياطية''',
    '''        استعادة''')

# دالة التبديل
rep('''function toggleStatus(id, forceTo){''',
    '''function toggleDelivered(id){
  const o = allOrders.find(x => x.ID === id);
  if (!o) return;
  o.Delivered = !o.Delivered;
  o.DeliveredAt = o.Delivered ? new Date().toISOString() : null;
  localStorage.setItem('all_orders', JSON.stringify(allOrders));
  renderList();
  try { renderV2(); } catch(e) {}
  try { renderHomeSafe(); } catch(e) {}
  showToast(o.Delivered ? '✅ اتسجل إن الطلب اتسلم' : '↩️ رجعناه «لم يسلم»');
}

function renderHomeSafe(){ try { if (typeof renderV2 === 'function') renderV2(); } catch(e) {} }

function toggleStatus(id, forceTo){''')


# ===== ٣) القايمة الافتراضية للملازم: «سنة ...» و«تدريبات ...» =====
# بتتزرع أول تشغيل، وبعد كده تتعدّل من «الإعدادات العامة» جوه التطبيق.
# لو المستخدم عدّلها بنفسه (علامة predefined_binders_custom) منلمسهاش.
rep('''const DEFAULT_PREDEFINED_BINDERS = [
  { name: 'سنة رابعة', price: 40 },
  { name: 'سنة خامسة', price: 45 },
  { name: 'سنة سادسة', price: 50 }
];''',
'''const DEFAULT_PREDEFINED_BINDERS = [
  { name: 'ثالثة', price: 150 },
  { name: 'رابعة', price: 150 },
  { name: 'خامسة', price: 150 },
  { name: 'سادسة', price: 150 },
  { name: 'تدريبات ثالثة', price: 75 },
  { name: 'تدريبات رابعة', price: 75 },
  { name: 'تدريبات خامسة', price: 75 },
  { name: 'تدريبات سادسة', price: 75 },
  { name: 'تدريبات أولى إعدادي', price: 75 },
  { name: 'تدريبات تانية إعدادي', price: 75 },
  { name: 'تدريبات تالتة إعدادي', price: 75 }
];''')

rep('''  const saved = localStorage.getItem('predefined_binders');
  if (saved) {
    try {
      predefinedBinders = JSON.parse(saved);
    } catch(e) {
      predefinedBinders = [...DEFAULT_PREDEFINED_BINDERS];
    }
  } else {
    predefinedBinders = [...DEFAULT_PREDEFINED_BINDERS];
    localStorage.setItem('predefined_binders', JSON.stringify(predefinedBinders));
  }''',
'''  const saved = localStorage.getItem('predefined_binders');
  const customized = localStorage.getItem('predefined_binders_custom') === '1';
  if (saved && customized) {
    try {
      predefinedBinders = JSON.parse(saved);
    } catch(e) {
      predefinedBinders = [...DEFAULT_PREDEFINED_BINDERS];
    }
  } else {
    // لسه ما عدّلهاش بنفسه: نستخدم القايمة الافتراضية الجديدة (تتحدّث مع كل نسخة)
    predefinedBinders = [...DEFAULT_PREDEFINED_BINDERS];
    localStorage.setItem('predefined_binders', JSON.stringify(predefinedBinders));
  }''')

rep('''  predefinedBinders = newList;
  localStorage.setItem('predefined_binders', JSON.stringify(predefinedBinders));''',
'''  predefinedBinders = newList;
  localStorage.setItem('predefined_binders', JSON.stringify(predefinedBinders));
  localStorage.setItem('predefined_binders_custom', '1');
  localStorage.setItem('predefined_binders_u', String(Date.now()));
  try { if (window.__boScheduleSync) window.__boScheduleSync(); } catch(e) {}''')


# ===== ٤) تنسيق صف الأزرار + سطر لينك الدرايف + النقر على الشيب + تصحيح الإجمالي =====

def replace_span(start_marker, end_marker, new_text):
    global html
    i = html.find(start_marker)
    if i < 0:
        print('ERROR: span start not found ->', start_marker[:80]); sys.exit(2)
    j = html.find(end_marker, i)
    if j < 0:
        print('ERROR: span end not found ->', end_marker[:80]); sys.exit(2)
    j += len(end_marker)
    html = html[:i] + new_text + html[j:]

# --- تنسيق صف الأزرار: شبكة متساوية، أيقونة على جنب النص، نفس مقاس الخط ---
rep('''  .action-btn-group {
    display: flex;
    gap: 8px;
    margin-top: 14px;
    align-items: center;
  }''',
'''  .action-btn-group {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) 32px 32px;
    gap: 3px;
    margin: 14px -6px 0;
    align-items: stretch;
    direction: rtl;
  }
  .action-btn-group .action-btn {
    width: 100%; min-width: 0; height: 40px; padding: 0 2px;
    display: flex; flex-direction: row; align-items: center; justify-content: center;
    gap: 2px; font-size: 10.5px; font-weight: 800; line-height: 1; letter-spacing: -0.2px;
    white-space: nowrap; overflow: hidden;
  }
  .action-btn-group .action-btn .ab-ic { display: inline-flex; align-items: center; justify-content: center; width: 11px; height: 11px; flex: 0 0 11px; }
  .action-btn-group .action-btn .ab-ic svg { width: 11px; height: 11px; display: block; flex: 0 0 11px; }
  .action-btn-group .action-btn .ab-tx { display: inline-block; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  /* قواعد .action-btn.wa و.toggle بتحط padding 10px وبعدنا في الملف — بنلغيها هنا */
  .action-btn-group .action-btn.wa,
  .action-btn-group .action-btn.toggle { padding: 0 2px; font-size: 10.5px; gap: 2px; }
  /* صف الفلاتر والشيب: يلف بدل ما يتقص (كان سكرول أفقي والشيب الأخير بيتقطع) */
  .filters { flex-wrap: wrap; overflow-x: visible; row-gap: 6px; padding-bottom: 2px; }
  .v2-chips { flex-wrap: wrap; overflow-x: visible; row-gap: 6px; }
  @media (max-width: 380px) {
    .action-btn-group { gap: 2px; }
    .action-btn-group .action-btn { font-size: 9.5px; letter-spacing: -0.4px; padding: 0; gap: 1px; }
    .action-btn-group .action-btn.wa, .action-btn-group .action-btn.toggle { font-size: 9.5px; padding: 0; gap: 1px; }
    .action-btn-group .action-btn .ab-ic, .action-btn-group .action-btn .ab-ic svg { width: 9px; height: 9px; flex: 0 0 9px; }
  }
  @media (max-width: 340px) {
    .action-btn-group .action-btn .ab-ic { display: none; }
    .action-btn-group .action-btn { font-size: 10px; letter-spacing: -0.2px; }
  }
  .pill-btn { padding: 2px 8px; border: 1px solid transparent; font-family: inherit; cursor: pointer; appearance: none; -webkit-appearance: none; }
  .v2-pill.pill-btn { font-family: inherit; cursor: pointer; }''')

# --- صف الأزرار في الكارت: أيقونة صغيرة على جنب النص + عرض متساوي ---
replace_span('<div class="action-btn-group">',
'''deleteOrderConfirm('${o.ID}')">
            ${ICONS.trash}
          </button>
        </div>''',
'''<div class="action-btn-group">
          <button class="action-btn wa" onclick="event.stopPropagation(); sendWhatsapp('${o.ID}')" title="واتساب">
            <span class="ab-ic">${ICONS.wa}</span><span class="ab-tx">واتساب</span>
          </button>
          <button class="action-btn toggle status-btn-${statusClass}" onclick="event.stopPropagation(); tapPayPill('${o.ID}')" title="اضغط لتغيير حالة الدفع">
            <span class="ab-ic">${statusIcon}</span><span class="ab-tx">${statusLabel === 'دفع جزئي' ? 'جزئي' : statusLabel}</span>
          </button>
          <button class="action-btn toggle" onclick="event.stopPropagation(); toggleDelivered('${o.ID}')" title="اضغط لتغيير حالة التسليم" style="background:${o.Delivered?'rgba(16,185,129,0.10)':'rgba(245,158,11,0.12)'}; color:${o.Delivered?'#0f766e':'#b45309'}; border-color:${o.Delivered?'rgba(16,185,129,0.3)':'rgba(245,158,11,0.3)'};">
            <span class="ab-ic">${o.Delivered ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M1 3h13v13H1z"/><path d="M14 8h4l3 3v5h-7z"/><circle cx="5.5" cy="18.5" r="1.8"/><circle cx="17.5" cy="18.5" r="1.8"/></svg>'}</span><span class="ab-tx">${o.Delivered ? 'مُسلَّم' : 'تسليم'}</span>
          </button>
          <button class="action-btn edit" onclick="event.stopPropagation(); editOrder('${o.ID}')" title="تعديل">
            ${ICONS.edit}
          </button>
          <button class="action-btn del" onclick="event.stopPropagation(); deleteOrderConfirm('${o.ID}')" title="حذف">
            ${ICONS.trash}
          </button>
        </div>''')

# --- لينك الدرايف في سطر لوحده بعيد عن الأزرار ---
replace_span('<input type="text" readonly value="${o.DriveLink}"',
'''فتح</button>
            </div>''',
'''<div style="display:flex; flex-direction:column; gap:6px; width:100%;">
              <input type="text" readonly value="${o.DriveLink}" onclick="event.stopPropagation(); this.select();" style="width:100%; padding:0 10px; height:32px; border-radius:8px; border:1px solid var(--border); font-size:11px; background:var(--bg); color:var(--text); outline:none; direction:ltr; text-align:left; box-sizing:border-box;">
              <div style="display:flex; gap:6px;">
                <button class="action-btn" onclick="event.stopPropagation(); copyToClipboard('${o.DriveLink}')" style="flex:1; background:#eff6ff; color:#2563eb; border-color:#dbeafe; height:32px; border-radius:8px; min-width:0; font-size:11.5px;">نسخ</button>
                <button class="action-btn" onclick="event.stopPropagation(); openExternal('${o.DriveLink}')" style="flex:1; background:#f0fdf4; color:#16a34a; border-color:#dcfce7; height:32px; border-radius:8px; min-width:0; font-size:11.5px;">فتح</button>
              </div>
            </div>
            </div>''')

# --- شيب الدفع والتسليم في كارت القايمة: بيتدوسوا ---
rep('<span class="status-pill-revolut ${statusClass}">${statusLabel}</span>',
    '<button type="button" class="status-pill-revolut ${statusClass} pill-btn" onclick="event.stopPropagation(); tapPayPill(\'${o.ID}\')" title="اضغط لتغيير حالة الدفع">${statusLabel}</button>')

rep('''<span class="status-pill-revolut" style="background:${o.Delivered?'rgba(16,185,129,0.12)':'rgba(244,63,94,0.10)'}; color:${o.Delivered?'#0f766e':'#be123c'}; border:1px solid ${o.Delivered?'rgba(16,185,129,0.35)':'rgba(244,63,94,0.30)'}; font-size:9.5px; padding:2px 7px; border-radius:999px; font-weight:800;">${o.Delivered?'تم التسليم':'لم يسلم'}</span>''',
'''<button type="button" class="status-pill-revolut pill-btn" onclick="event.stopPropagation(); toggleDelivered('${o.ID}')" title="اضغط لتغيير حالة التسليم" style="background:${o.Delivered?'rgba(16,185,129,0.12)':'rgba(244,63,94,0.10)'}; color:${o.Delivered?'#0f766e':'#be123c'}; border:1px solid ${o.Delivered?'rgba(16,185,129,0.35)':'rgba(244,63,94,0.30)'}; font-size:9.5px; padding:2px 7px; border-radius:999px; font-weight:800;">${o.Delivered?'تم التسليم':'لم يسلم'}</button>''')

# --- نفس الشيب في الشاشة الرئيسية (آخر الطلبات) ---
rep("""'<span class="v2-pill '+pillCls+'">'+label+'</span>'""",
    """'<button type="button" class="v2-pill '+pillCls+' pill-btn" data-oid="'+esc(String(o.ID||''))+'" onclick="event.stopPropagation(); tapPayPill(this.dataset.oid)" title="اضغط لتغيير حالة الدفع">'+label+'</button>'""")

rep("""'<span class="v2-pill" style="background:'+(o.Delivered?'rgba(16,185,129,0.12)':'rgba(244,63,94,0.10)')+';color:'+(o.Delivered?'#0f766e':'#be123c')+';">'+(o.Delivered?'تم التسليم':'لم يسلم')+'</span></div>'""",
    """'<button type="button" class="v2-pill pill-btn" data-oid="'+esc(String(o.ID||''))+'" onclick="event.stopPropagation(); toggleDelivered(this.dataset.oid)" title="اضغط لتغيير حالة التسليم" style="background:'+(o.Delivered?'rgba(16,185,129,0.12)':'rgba(244,63,94,0.10)')+';color:'+(o.Delivered?'#0f766e':'#be123c')+';">'+(o.Delivered?'تم التسليم':'لم يسلم')+'</button></div>'""")

# --- دوال النقر على الشيب + التراجع + تصحيح الإجمالي ---
rep('function renderHomeSafe(){ try { if (typeof renderV2 === \'function\') renderV2(); } catch(e) {} }',
'''function renderHomeSafe(){ try { if (typeof renderV2 === 'function') renderV2(); } catch(e) {} }

/* ===== أرقام عربية → لاتينية قبل أي حساب ===== */
function toLatinDigits(s){ return String(s == null ? '' : s).replace(/[\\u0660-\\u0669]/g, function(d){ return String('\\u0660\\u0661\\u0662\\u0663\\u0664\\u0665\\u0666\\u0667\\u0668\\u0669'.indexOf(d)); }); }
function numPrice(v){ var n = Number(String(toLatinDigits(v)).replace(/[^0-9.\\-]/g, '')); return isFinite(n) ? n : 0; }
window.toLatinDigits = toLatinDigits;
window.numPrice = numPrice;

function persistOrders(){
  try { localStorage.setItem('all_orders', JSON.stringify(allOrders)); } catch(e) {}
  try { renderList(); } catch(e) {}
  try { renderHomeSafe(); } catch(e) {}
}

/* الإجمالي دايمًا = مجموع البنود، والمتبقي بيتظبط لو الإجمالي اتغيّر */
function normalizeOrderTotals(list){
  if (!Array.isArray(list)) return list;
  list.forEach(function(o){
    if (!o || typeof o !== 'object') return;
    var items = Array.isArray(o.Items) ? o.Items : null;
    if (items && items.length){
      var sum = 0, any = false;
      items.forEach(function(it){
        if (!it) return;
        var raw = it.price;
        if (String(raw == null ? '' : raw).trim() === '') return;
        sum += numPrice(raw);
        any = true;
      });
      if (any && Math.abs((Number(o.TotalPrice) || 0) - sum) > 0.009){ o.TotalPrice = sum; }
    }
    var t = Number(o.TotalPrice) || 0;
    var p = Number(o.PaidAmount);
    if (!isFinite(p) || p < 0) p = 0;
    if (p > t) p = t;
    if (Number(o.PaidAmount) !== p) o.PaidAmount = p;
    if (items && items.length){
      var st = payStatusLabel(o);
      if (o.PaymentStatus !== st) o.PaymentStatus = st;
    }
  });
  return list;
}
window.normalizeOrderTotals = normalizeOrderTotals;

function applyPaid(id, amount){
  var o = allOrders.find(function(x){ return x.ID === id; });
  if (!o) return null;
  var total = orderTotal(o);
  var prevPaid = orderPaid(o);
  var prevStatus = o.PaymentStatus;
  var prevLog = Array.isArray(o.PayLog) ? o.PayLog.slice() : [];
  var amt = clampPaid(total, amount);
  o.PaidAmount = amt;
  o.PaymentStatus = payStatusLabel({ TotalPrice: total, PaidAmount: amt });
  if (!Array.isArray(o.PayLog)) o.PayLog = [];
  var delta = amt - prevPaid;
  if (delta !== 0){
    var dk = (typeof dayKey === 'function') ? dayKey(new Date()) : null;
    if (dk) o.PayLog.push({ d: dk, a: delta });
  }
  persistOrders();
  return { paid: prevPaid, status: prevStatus, log: prevLog };
}

function toastUndo(msg, undo){
  var bid = '__undoBtn';
  showToast(String(msg) + ' <button id="' + bid + '" style="margin-inline-start:10px; background:rgba(255,255,255,.18); border:1px solid rgba(255,255,255,.35); color:inherit; border-radius:8px; padding:3px 10px; font-family:inherit; font-weight:800; font-size:11.5px; cursor:pointer;">تراجع</button>', true, 6000);
  var b = document.getElementById(bid);
  if (b) b.onclick = function(){
    var t = document.getElementById('toast');
    if (t){ t.classList.remove('show'); t.style.pointerEvents = 'none'; }
    undo();
  };
}

/* دوسة على شيب الدفع: لم يدفع ← دفع كامل، دفع كامل ← صفر، جزئي ← تعديل المبلغ */
function tapPayPill(id){
  var o = allOrders.find(function(x){ return x.ID === id; });
  if (!o) return;
  var label = payStatusLabel(o);
  if (label === 'دفع جزئي'){
    editOrder(id);
    showToast('عدّل المبلغ المدفوع هنا');
    setTimeout(function(){
      var p = document.getElementById('fPaid');
      if (p){ try { p.focus(); p.select(); } catch(e) {} try { p.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch(e) {} }
    }, 400);
    return;
  }
  var total = orderTotal(o);
  if (total <= 0){ showToast('الإجمالي صفر — عدّل الطلب الأول'); return; }
  var goingToFull = (label !== 'دفع');
  var before = applyPaid(id, goingToFull ? total : 0);
  toastUndo(goingToFull ? '✅ اتسجل دفع كامل' : '↩️ رجعناه «لم يدفع»', function(){
    var o2 = allOrders.find(function(x){ return x.ID === id; });
    if (!o2 || !before) return;
    o2.PaidAmount = before.paid;
    o2.PaymentStatus = before.status;
    o2.PayLog = before.log;
    persistOrders();
  });
}
window.tapPayPill = tapPayPill;''')

# --- حساب الإجمالي: أرقام عربية أو نصوص تتقرا صح ---
rep('if(priceInput) total += Number(priceInput.value || 0);',
    'if(priceInput) total += numPrice(priceInput.value);')
rep('items.push({ product, price: Number(price||0), fileLink: link });',
    'items.push({ product, price: numPrice(price), fileLink: link });')
rep('if (p) t += Number(p.value || 0) || 0;',
    'if (p) t += numPrice(p.value);')

# --- تنظيف الإجماليات وقت التحميل (بيصلّح الطلبات المستعادة) ---
rep('      allOrders = Array.isArray(parsed) ? parsed.filter(o => o && typeof o === \'object\' && o.ID) : [];',
    '''      allOrders = Array.isArray(parsed) ? parsed.filter(o => o && typeof o === 'object' && o.ID) : [];
      allOrders = normalizeOrderTotals(allOrders);''')


# ===== ٥) الزر العائم ميتغطاش على أزرار الكارت المفتوح =====
rep('''  .pill-btn { padding: 2px 8px;''',
'''  body.card-open .fab { opacity: 0; pointer-events: none; transform: scale(.85); }
  .pill-btn { padding: 2px 8px;''')

rep('''    card.classList.add('expanded');
    details.style.display = 'block';
  }
}''',
'''    card.classList.add('expanded');
    details.style.display = 'block';
  }
  syncFab();
}

function syncFab(){
  try {
    var anyOpen = !!document.querySelector('#list .order-card.expanded');
    document.body.classList.toggle('card-open', anyOpen);
  } catch(e) {}
}
window.syncFab = syncFab;''')

rep('''function collapseAllOrderCards(){
  document.querySelectorAll('#list .order-card.expanded').forEach(function(c){
    c.classList.remove('expanded');
    var d = document.getElementById('details_exp_' + c.id.replace('card_',''));
    if (d) d.style.display = 'none';
  });
}''',
'''function collapseAllOrderCards(){
  document.querySelectorAll('#list .order-card.expanded').forEach(function(c){
    c.classList.remove('expanded');
    var d = document.getElementById('details_exp_' + c.id.replace('card_',''));
    if (d) d.style.display = 'none';
  });
  try { if (typeof syncFab === 'function') syncFab(); } catch(e) {}
}''')

rep('''  __expanded.forEach(function(id){
    const c = document.getElementById('card_' + id);
    const d = document.getElementById('details_exp_' + id);
    if (c && d){ c.classList.add('expanded'); d.style.display = 'block'; }
  });''',
'''  __expanded.forEach(function(id){
    const c = document.getElementById('card_' + id);
    const d = document.getElementById('details_exp_' + id);
    if (c && d){ c.classList.add('expanded'); d.style.display = 'block'; }
  });
  try { if (typeof syncFab === 'function') syncFab(); } catch(e) {}''')


# ===== ٦) الزر العائم يختفي شوية وهو بينزل بالصفحة عشان ميتغطاش على الشيب =====
rep('''  body.card-open .fab { opacity: 0; pointer-events: none; transform: scale(.85); }''',
'''  body.card-open .fab { opacity: 0; pointer-events: none; transform: scale(.85); }
  body.fab-min .fab { opacity: 0; pointer-events: none; transform: translateY(26px) scale(.9); }''')

rep('''window.syncFab = syncFab;''',
'''window.syncFab = syncFab;

/* الزر العائم يختفي وهو نازل، ويرجع أول ما يطلع لفوق أو يرجع لأول الصفحة */
(function(){
  try {
    var last = 0;
    function pos(){
      var se = document.scrollingElement || document.body;
      return Math.max((se && se.scrollTop) || 0, window.scrollY || 0, document.body.scrollTop || 0, document.documentElement.scrollTop || 0);
    }
    last = pos();
    function onScroll(){
      var y = pos();
      if (y > last + 6 && y > 120) document.body.classList.add('fab-min');
      else if (y < last - 6 || y <= 120) document.body.classList.remove('fab-min');
      last = y;
    }
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('touchmove', function(){ setTimeout(onScroll, 60); }, { passive: true });
  } catch (e) {}
})();''')


# ===== ٧) فلتر بالصنف/الملزمة في شاشة العملاء =====

# --- زر «الصنف» + سطر الفلتر تحت صف الفلاتر ---
rep('''        <button data-filter="delivered" style="--btn-color: #0ea5e9;">تم التسليم</button>
      </div>''',
'''        <button data-filter="delivered" style="--btn-color: #0ea5e9;">تم التسليم</button>
      </div>

      <div id="itemFilterBar" style="display:flex; align-items:center; gap:6px; margin-top:8px; min-width:0;">
        <button type="button" id="itemFilterBtn" onclick="openItemFilter()" style="display:inline-flex; align-items:center; gap:5px; padding:6px 11px; border-radius:14px; border:1px solid var(--border); background:var(--card); color:var(--text); font-family:inherit; font-size:11.5px; font-weight:800; cursor:pointer; flex:0 0 auto;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="width:13px;height:13px;flex:0 0 13px;"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>
          الصنف<span id="itemFilterCount" style="font-size:10.5px; color:var(--primary);"></span>
        </button>
        <div id="itemFilterSummary" style="display:none; flex:1 1 auto; min-width:0; align-items:center; gap:6px; padding:5px 8px; border-radius:12px; border:1px solid var(--primary-light); background:rgba(95,90,246,0.07);">
          <span id="itemFilterText" style="flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:11px; font-weight:800; color:var(--text);"></span>
          <button type="button" id="itemFilterClear" onclick="clearItemFilter()" style="flex:0 0 auto; padding:3px 9px; border-radius:9px; border:1px solid var(--border); background:var(--card); color:var(--red); font-family:inherit; font-size:10.5px; font-weight:800; cursor:pointer;">مسح</button>
        </div>
      </div>''')

# --- الدوال + تعديل الحساب والفلاتر ---
rep('''function updatePremiumCard() {''',
'''/* ===== فلتر بالصنف (بيتحفظ في التخزين ويفضل بعد التنقل) ===== */
let itemFilter = [];
try {
  const __if = JSON.parse(localStorage.getItem('item_filter') || '[]');
  if (Array.isArray(__if)) itemFilter = __if.filter(function(x){ return typeof x === 'string' && x.trim(); });
} catch (e) { itemFilter = []; }

function orderGrades(o){
  const out = [];
  const items = (o && Array.isArray(o.Items)) ? o.Items : [];
  items.forEach(function(it){
    if (!it) return;
    const p = String(it.product || '').trim();
    if (!p) return;
    if (out.indexOf(p) < 0) out.push(p);
    const g = p.split(' - ')[0].trim();
    if (g && out.indexOf(g) < 0) out.push(g);
  });
  return out;
}

function matchesItemFilter(o){
  if (!itemFilter.length) return true;
  const gs = orderGrades(o);
  for (let i = 0; i < itemFilter.length; i++) { if (gs.indexOf(itemFilter[i]) >= 0) return true; }
  return false;
}

function allItemNames(){
  const out = [];
  function add(n){
    n = String(n || '').trim();
    if (n && out.indexOf(n) < 0) out.push(n);
  }
  try { (predefinedBinders || []).forEach(function(b){ add(b && b.name); }); } catch (e) {}
  (Array.isArray(allOrders) ? allOrders : []).forEach(function(o){ orderGrades(o).forEach(add); });
  return out;
}

function itemOrderCount(name){
  return (Array.isArray(allOrders) ? allOrders : []).filter(function(o){ return orderGrades(o).indexOf(name) >= 0; }).length;
}

function saveItemFilter(){
  try { localStorage.setItem('item_filter', JSON.stringify(itemFilter)); } catch (e) {}
}

function renderItemFilterBar(){
  const txt = document.getElementById('itemFilterText');
  const cnt = document.getElementById('itemFilterCount');
  const sum = document.getElementById('itemFilterSummary');
  const btn = document.getElementById('itemFilterBtn');
  const on = itemFilter.length > 0;
  if (txt) txt.textContent = on ? ('مفلتر: ' + itemFilter.join(' + ')) : '';
  if (cnt) cnt.textContent = on ? (' (' + itemFilter.length + ')') : '';
  if (sum) sum.style.display = on ? 'flex' : 'none';
  if (btn) {
    btn.style.borderColor = on ? 'var(--primary)' : 'var(--border)';
    btn.style.background = on ? 'rgba(95,90,246,0.08)' : 'var(--card)';
    btn.style.color = on ? 'var(--primary)' : 'var(--text)';
  }
}

function closeItemFilter(){
  const el = document.getElementById('itemFilterOverlay');
  if (el) el.remove();
}

function toggleItemFilter(name, on){
  const i = itemFilter.indexOf(name);
  if (on && i < 0) itemFilter.push(name);
  if (!on && i >= 0) itemFilter.splice(i, 1);
  saveItemFilter();
  renderList();
}

function clearItemFilter(){
  itemFilter = [];
  saveItemFilter();
  closeItemFilter();
  renderList();
  showToast('اتشال فلتر الصنف');
}

function openItemFilter(){
  closeItemFilter();
  const names = allItemNames();
  const wrap = document.createElement('div');
  wrap.id = 'itemFilterOverlay';
  wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2147482000;display:flex;align-items:flex-end;justify-content:center;';
  const box = document.createElement('div');
  box.style.cssText = 'background:var(--card,#fff);color:var(--text,#111);width:100%;max-width:520px;max-height:80vh;overflow:auto;border-radius:18px 18px 0 0;padding:16px;direction:rtl;text-align:right;box-shadow:0 -10px 30px rgba(0,0,0,.25);font-family:inherit;';
  const h = document.createElement('div');
  h.textContent = 'فلتر بالصنف';
  h.style.cssText = 'font-size:14.5px;font-weight:900;margin-bottom:3px;';
  const sub = document.createElement('div');
  sub.textContent = 'اختار صنف أو أكتر — القايمة والإجماليات هتتغير';
  sub.style.cssText = 'font-size:11px;color:var(--muted);margin-bottom:10px;';
  box.appendChild(h); box.appendChild(sub);
  const list = document.createElement('div');
  list.style.cssText = 'display:flex;flex-direction:column;gap:6px;';
  if (!names.length){
    const e = document.createElement('div');
    e.textContent = 'لسه مفيش أصناف';
    e.style.cssText = 'font-size:12px;color:var(--muted);padding:8px 0;';
    list.appendChild(e);
  }
  names.forEach(function(n){
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:9px 10px;border:1px solid var(--border);border-radius:10px;font-size:12.5px;font-weight:700;cursor:pointer;';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = itemFilter.indexOf(n) >= 0;
    cb.style.cssText = 'width:18px;height:18px;accent-color:var(--primary);flex:0 0 18px;';
    cb.onchange = function(){ toggleItemFilter(n, cb.checked); };
    const sp = document.createElement('span');
    sp.textContent = n;
    sp.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;';
    const c = document.createElement('span');
    c.textContent = itemOrderCount(n) + ' طلب';
    c.style.cssText = 'font-size:10.5px;color:var(--muted);font-weight:700;flex:0 0 auto;';
    row.appendChild(cb); row.appendChild(sp); row.appendChild(c);
    list.appendChild(row);
  });
  box.appendChild(list);
  const foot = document.createElement('div');
  foot.style.cssText = 'display:flex;gap:8px;margin-top:12px;';
  const clearB = document.createElement('button');
  clearB.type = 'button';
  clearB.textContent = 'مسح الفلتر';
  clearB.style.cssText = 'flex:1;height:42px;border-radius:12px;border:1px solid var(--border);background:var(--card);color:var(--red);font-family:inherit;font-weight:800;font-size:12.5px;cursor:pointer;';
  clearB.onclick = clearItemFilter;
  const doneB = document.createElement('button');
  doneB.type = 'button';
  doneB.textContent = 'تم';
  doneB.style.cssText = 'flex:1;height:42px;border-radius:12px;border:0;background:var(--primary);color:#fff;font-family:inherit;font-weight:800;font-size:12.5px;cursor:pointer;';
  doneB.onclick = closeItemFilter;
  foot.appendChild(clearB); foot.appendChild(doneB);
  box.appendChild(foot);
  wrap.appendChild(box);
  wrap.addEventListener('click', function(e){ if (e.target === wrap) closeItemFilter(); });
  document.body.appendChild(wrap);
}
window.openItemFilter = openItemFilter;
window.clearItemFilter = clearItemFilter;
window.matchesItemFilter = matchesItemFilter;
window.allItemNames = allItemNames;

function updatePremiumCard() {''')

# الإجماليات تتحسب على نفس الفلتر الظاهر
rep('''  const orders = Array.isArray(allOrders) ? allOrders.filter(o => o && typeof o === 'object' && o.ID) : [];
  let totalOrdersCount = orders.length;

  orders.forEach(o => {
    totalCollected += orderPaid(o);
    totalUnpaid += orderDue(o);
  });''',
'''  const orders = (Array.isArray(allOrders) ? allOrders.filter(o => o && typeof o === 'object' && o.ID) : []).filter(function(o){
    if (!matchesItemFilter(o)) return false;
    const st = payStatusLabel(o);
    return currentFilter === 'all'
      || (currentFilter === 'paid' && st === 'دفع')
      || (currentFilter === 'partial' && st === 'دفع جزئي')
      || (currentFilter === 'unpaid' && st === 'لم يدفع')
      || (currentFilter === 'delivered' && !!o.Delivered)
      || (currentFilter === 'undelivered' && !o.Delivered);
  });
  let totalOrdersCount = orders.length;

  orders.forEach(o => {
    totalCollected += orderPaid(o);
    totalUnpaid += orderDue(o);
  });''')

# عدادات الشيب + القايمة يحترموا فلتر الصنف
rep('''    if (matchSearch) {
      totalCount++;''',
'''    if (matchSearch && matchesItemFilter(o)) {
      totalCount++;''')

rep('''    return matchSearch && matchFilter;
  });''',
'''    return matchSearch && matchFilter && matchesItemFilter(o);
  });''')

# تحديث سطر الفلتر مع كل رندر
rep('''  const searchInput = document.getElementById('searchInput');
  const search = searchInput ? searchInput.value.trim().toLowerCase() : '';
  const orders = Array.isArray(allOrders) ? allOrders.filter(o => o && typeof o === 'object' && o.ID) : [];''',
'''  try { renderItemFilterBar(); } catch (e) {}
  const searchInput = document.getElementById('searchInput');
  const search = searchInput ? searchInput.value.trim().toLowerCase() : '';
  const orders = Array.isArray(allOrders) ? allOrders.filter(o => o && typeof o === 'object' && o.ID) : [];''')


# ===== ٨) فولدر العميل يبقى مفتوح لأي حد عنده اللينك (anyone/reader) =====

rep('''function createDriveFolderFor(id) {''',
'''/* ===== صلاحية الفولدر: مفتوح لأي حد عنده اللينك ===== */
function folderIdFromLink(link){
  const s = String(link || '');
  let m = s.match(/\\/folders\\/([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  m = s.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  return m ? m[1] : '';
}

async function folderSetPublic(fileId){
  if (!fileId) return { ok:false, error:'معرف المجلد مش موجود في اللينك' };
  if (typeof window.__boDriveHttp !== 'function') return { ok:false, error:'خدمة الدرايف مش جاهزة' };
  try {
    const url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '/permissions?fields=id,type,role';
    const r = await window.__boDriveHttp('POST', url, { 'Content-Type': 'application/json' }, JSON.stringify({ role: 'reader', type: 'anyone' }));
    if (r && (r.status === 200 || r.status === 201)) {
      const confirmed = await folderIsPublic(fileId);
      return confirmed ? { ok: true } : { ok:false, error:'الصلاحية اتبعتت بس مش ظاهرة على المجلد' };
    }
    const code = r && r.status ? ('كود ' + r.status) : 'مفيش اتصال';
    let why = '';
    try { why = JSON.parse(r.body).error.message; } catch(e) { why = String((r && r.body) || '').slice(0, 120); }
    if (/insufficient|scope|permission/i.test(why)) why = 'الحساب محتاج ربط تاني من الإعدادات';
    return { ok:false, error: code + (why ? (' — ' + why) : '') };
  } catch (e) {
    return { ok:false, error: String((e && e.message) || e) };
  }
}

async function folderIsPublic(fileId){
  if (!fileId || typeof window.__boDriveHttp !== 'function') return false;
  try {
    const url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '/permissions?fields=permissions(id,type,role)';
    const r = await window.__boDriveHttp('GET', url, {}, null);
    if (!r || r.status !== 200) return false;
    const j = JSON.parse(r.body || '{}');
    return (j.permissions || []).some(function(p){ return p && p.type === 'anyone'; });
  } catch (e) { return false; }
}

/* إصلاح كل المجلدات القديمة المخزنة في الطلبات */
async function fixOldFoldersPublic(manual){
  const list = (Array.isArray(allOrders) ? allOrders : []).filter(function(o){ return o && o.DriveLink && folderIdFromLink(o.DriveLink); });
  if (!list.length){
    if (manual) showToast('مفيش مجلدات محفوظة في الطلبات');
    try { localStorage.setItem('folders_public_v1', '1'); } catch(e) {}
    return { fixed:0, failed:0, total:0 };
  }
  let fixed = 0, failed = 0;
  const fails = [];
  for (let i = 0; i < list.length; i++){
    const o = list[i];
    const res = await folderSetPublic(folderIdFromLink(o.DriveLink));
    if (res.ok){ fixed++; o.FolderPublic = true; }
    else { failed++; o.FolderPublic = false; fails.push(String(o.CustomerName || '') + ': ' + res.error); }
  }
  try { localStorage.setItem('all_orders', JSON.stringify(allOrders)); } catch(e) {}
  try { localStorage.setItem('folders_public_v1', '1'); } catch(e) {}
  try { renderList(); } catch(e) {}
  const title = 'صلاحيات المجلدات';
  let msg = 'اتفتح ' + fixed + ' مجلد لأي حد عنده اللينك';
  if (failed) msg += '\\nفشل ' + failed + ' مجلد';
  if (fails.length) msg += '\\n\\n' + fails.slice(0, 6).join('\\n');
  if (manual || failed) { try { if (window.__boDialog) window.__boDialog(msg, title); else showToast(msg, true, 6000); } catch(e) {} }
  return { fixed: fixed, failed: failed, total: list.length };
}
window.fixOldFoldersPublic = fixOldFoldersPublic;

function createDriveFolderFor(id) {''')

# بعد إنشاء المجلد: نفتحه للناس ونتأكد
rep('''  if (res.ok && res.link) {
    const o = allOrders.find(x => x.ID === id);
    if (o) {
      o.DriveLink = res.link;
      localStorage.setItem('all_orders', JSON.stringify(allOrders));
      renderList();
    }
    showToast('تم إنشاء المجلد بنجاح');
  } else {''',
'''  if (res.ok && res.link) {
    const o = allOrders.find(x => x.ID === id);
    const fid = folderIdFromLink(res.link);
    const pub = await folderSetPublic(fid);
    if (o) {
      o.DriveLink = res.link;
      o.FolderPublic = !!pub.ok;
      localStorage.setItem('all_orders', JSON.stringify(allOrders));
      renderList();
    }
    if (pub.ok) {
      showToast('تم إنشاء المجلد ومفتوح لأي حد عنده اللينك');
    } else {
      showToast('⚠️ المجلد اتعمل بس مش مفتوح للناس: ' + pub.error, true, 8000);
    }
  } else {''')

# زر في الإعدادات تحت كارت المزامنة
rep('''          <button id="syncConnectBtn" type="button" style="display:none; padding:8px 12px; border-radius:10px; border:1px solid var(--primary); background:var(--primary); color:#ffffff; font-size:11.5px; font-weight:800; cursor:pointer; font-family:inherit;">ربط الحساب</button>
        </div>
      </div>
    </div>''',
'''          <button id="syncConnectBtn" type="button" style="display:none; padding:8px 12px; border-radius:10px; border:1px solid var(--primary); background:var(--primary); color:#ffffff; font-size:11.5px; font-weight:800; cursor:pointer; font-family:inherit;">ربط الحساب</button>
        </div>
      </div>
      <button type="button" onclick="fixOldFoldersPublic(true)" style="width:100%; margin-top:10px; padding:9px 10px; border-radius:10px; border:1px dashed var(--primary-light); background:rgba(0,179,134,0.05); color:var(--primary); font-family:inherit; font-size:11.5px; font-weight:800; cursor:pointer;">فتح كل مجلدات العملاء لأي حد عنده اللينك</button>
    </div>''')


# --- تشغيل تلقائي مرة واحدة لصلاحيات المجلدات القديمة ---
rep('''window.fixOldFoldersPublic = fixOldFoldersPublic;''',
'''window.fixOldFoldersPublic = fixOldFoldersPublic;

/* مرة واحدة بعد التحديث: نظبط صلاحيات المجلدات القديمة (لو الحساب متوصل) */
(function(){
  try {
    document.addEventListener('DOMContentLoaded', function(){
      setTimeout(function(){
        try {
          if (localStorage.getItem('folders_public_v1') === '1') return;
          if (typeof window.__boDriveHttp !== 'function') return;
          if (typeof driveReady !== 'function' || !driveReady()) return;
          var any = (Array.isArray(allOrders) ? allOrders : []).some(function(o){ return o && o.DriveLink; });
          if (!any) { localStorage.setItem('folders_public_v1', '1'); return; }
          fixOldFoldersPublic(false);
        } catch (e) {}
      }, 7000);
    });
  } catch (e) {}
})();''')


# ===== ٩) نسخ احتياطية محلية تلقائية + شاشة النسخ =====

rep('''function triggerRestore() {''',
'''/* ================= النسخ الاحتياطية المحلية ================= */
function bk2(n){ return (n < 10 ? '0' : '') + n; }
function bkStamp(d){
  d = d || new Date();
  return d.getFullYear() + '-' + bk2(d.getMonth()+1) + '-' + bk2(d.getDate()) + '_' + bk2(d.getHours()) + bk2(d.getMinutes()) + bk2(d.getSeconds());
}
function bkDayKey(d){ d = d || new Date(); return d.getFullYear() + '-' + bk2(d.getMonth()+1) + '-' + bk2(d.getDate()); }
function bkNativeReady(){ return !!(window.AndroidNative && AndroidNative.writeBackup && AndroidNative.listBackups && AndroidNative.readBackup && AndroidNative.deleteBackup); }

/* تخزين بديل (متصفح/اختبار) لو مفيش طبقة أصلية */
function bkLocalMap(){ try { return JSON.parse(localStorage.getItem('bo_backups_v1') || '{}') || {}; } catch(e){ return {}; } }
function bkLocalSet(m){ try { localStorage.setItem('bo_backups_v1', JSON.stringify(m)); } catch(e){} }

async function bkListFiles(){
  if (bkNativeReady()){
    const r = await nativeDrive('listBackups');
    return (r && r.files) ? r.files.map(function(f){ return { name: f.name, at: Number(f.at) || 0, bytes: Number(f.bytes) || 0 }; }) : [];
  }
  const m = bkLocalMap();
  return Object.keys(m).map(function(k){ return { name: k, at: Number(m[k].at) || 0, bytes: (m[k].json || '').length }; });
}

async function bkWrite(name, json){
  if (bkNativeReady()){
    const r = await nativeDrive('writeBackup', JSON.stringify({ name: name, json: json }));
    return !!(r && r.ok);
  }
  const m = bkLocalMap();
  m[name] = { at: Date.now(), json: json };
  bkLocalSet(m);
  return true;
}

async function bkRead(name){
  if (bkNativeReady()){
    const r = await nativeDrive('readBackup', name);
    return (r && r.ok) ? String(r.json || '') : '';
  }
  const m = bkLocalMap();
  return (m[name] && m[name].json) || '';
}

async function bkDelete(name){
  if (bkNativeReady()){
    await nativeDrive('deleteBackup', name);
    return;
  }
  const m = bkLocalMap();
  delete m[name];
  bkLocalSet(m);
}

/* نسخة واحدة: kind = daily | pre-restore | pre-delete | manual */
async function makeBackup(kind){
  kind = kind || 'manual';
  const payload = { app: 'booklet-orders', kind: kind, at: Date.now(), orders: Array.isArray(allOrders) ? allOrders : [] };
  const name = kind + '_' + bkStamp() + '.json';
  const ok = await bkWrite(name, JSON.stringify(payload));
  if (ok) await pruneBackups();
  return ok ? name : '';
}

/* آخر ٧ يومية + آخر ٣ قبل العمليات الخطرة */
async function pruneBackups(){
  try {
    const files = await bkListFiles();
    const groups = { daily: [], pre: [], manual: [] };
    files.forEach(function(f){
      const n = String(f.name || '');
      if (n.indexOf('daily_') === 0) groups.daily.push(f);
      else if (n.indexOf('pre-') === 0) groups.pre.push(f);
      else groups.manual.push(f);
    });
    const byNewest = function(a, b){ return (b.at || 0) - (a.at || 0); };
    groups.daily.sort(byNewest);
    groups.pre.sort(byNewest);
    groups.manual.sort(byNewest);
    const kill = groups.daily.slice(7).concat(groups.pre.slice(3)).concat(groups.manual.slice(3));
    for (let i = 0; i < kill.length; i++) await bkDelete(kill[i].name);
  } catch (e) {}
}

/* نسخة يومية واحدة في اليوم */
async function autoDailyBackup(){
  try {
    if (typeof localStorage === 'undefined') return;
    const today = bkDayKey();
    if (localStorage.getItem('bo_daily_done') === today) return;
    const files = await bkListFiles();
    const has = files.some(function(f){ return String(f.name).indexOf('daily_' + today) === 0; });
    if (!has) await makeBackup('daily');
    try { localStorage.setItem('bo_daily_done', today); } catch(e) {}
  } catch (e) {}
}

/* نسخة قبل أي عملية خطرة (استعادة/استيراد/حذف) */
async function backupBeforeDanger(kind){
  try { return await makeBackup(kind || 'pre-delete'); } catch (e) { return ''; }
}
window.makeBackup = makeBackup;
window.autoDailyBackup = autoDailyBackup;
window.backupBeforeDanger = backupBeforeDanger;

function bkFmt(at){
  try {
    const d = new Date(at || Date.now());
    return bk2(d.getDate()) + '/' + bk2(d.getMonth()+1) + '/' + d.getFullYear() + ' — ' + bk2(d.getHours()) + ':' + bk2(d.getMinutes());
  } catch (e) { return ''; }
}

async function openBackupsScreen(){
  const old = document.getElementById('bkOverlay');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.id = 'bkOverlay';
  wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2147482100;display:flex;align-items:flex-end;justify-content:center;';
  const box = document.createElement('div');
  box.style.cssText = 'background:var(--card,#fff);color:var(--text,#111);width:100%;max-width:560px;max-height:86vh;overflow:auto;border-radius:18px 18px 0 0;padding:16px;direction:rtl;text-align:right;box-shadow:0 -10px 30px rgba(0,0,0,.25);font-family:inherit;';
  const h = document.createElement('div');
  h.textContent = 'النسخ الاحتياطية';
  h.style.cssText = 'font-size:14.5px;font-weight:900;margin-bottom:3px;';
  const sub = document.createElement('div');
  sub.id = 'bkSub';
  sub.textContent = 'نسخة تلقائية كل يوم + نسخة قبل أي استعادة أو حذف جماعي';
  sub.style.cssText = 'font-size:11px;color:var(--muted);margin-bottom:10px;line-height:1.6;';
  box.appendChild(h); box.appendChild(sub);

  const tools = document.createElement('div');
  tools.style.cssText = 'display:flex;gap:8px;margin-bottom:10px;';
  const nowBtn = document.createElement('button');
  nowBtn.type = 'button';
  nowBtn.textContent = 'نسخة الآن';
  nowBtn.style.cssText = 'flex:1;height:38px;border-radius:11px;border:1px solid var(--primary);background:rgba(95,90,246,.08);color:var(--primary);font-family:inherit;font-weight:800;font-size:12px;cursor:pointer;';
  nowBtn.onclick = async function(){
    nowBtn.disabled = true; nowBtn.textContent = 'بياخد نسخة…';
    const n = await makeBackup('manual');
    nowBtn.disabled = false; nowBtn.textContent = 'نسخة الآن';
    showToast(n ? '✅ اتاخدت نسخة' : '❌ مش قادر ياخد نسخة');
    openBackupsScreen();
  };
  tools.appendChild(nowBtn);
  box.appendChild(tools);

  const list = document.createElement('div');
  list.id = 'bkList';
  list.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
  list.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:10px 0;">بيقرأ النسخ…</div>';
  box.appendChild(list);

  const closeB = document.createElement('button');
  closeB.type = 'button';
  closeB.textContent = 'إغلاق';
  closeB.style.cssText = 'width:100%;height:42px;margin-top:12px;border-radius:12px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-family:inherit;font-weight:800;font-size:12.5px;cursor:pointer;';
  closeB.onclick = function(){ wrap.remove(); };
  box.appendChild(closeB);

  wrap.appendChild(box);
  wrap.addEventListener('click', function(e){ if (e.target === wrap) wrap.remove(); });
  document.body.appendChild(wrap);

  const files = await bkListFiles();
  const rows = [];
  for (let i = 0; i < files.length; i++){
    const f = files[i];
    let count = 0, paid = 0, kind = 'manual';
    try {
      const j = JSON.parse(await bkRead(f.name) || '{}');
      kind = j.kind || (String(f.name).indexOf('daily_') === 0 ? 'daily' : 'manual');
      const arr = Array.isArray(j.orders) ? j.orders : [];
      count = arr.length;
      arr.forEach(function(o){ paid += orderPaid(o); });
    } catch (e) {}
    rows.push({ f: f, count: count, paid: paid, kind: kind });
  }
  const label = { daily: 'يومية', manual: 'يدوية' };
  list.innerHTML = '';
  if (!rows.length){
    list.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:10px 0;">مفيش نسخ لسه</div>';
    return;
  }
  rows.forEach(function(r){
    const row = document.createElement('div');
    row.style.cssText = 'border:1px solid var(--border);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:6px;';
    const top = document.createElement('div');
    top.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;';
    const t = document.createElement('div');
    t.textContent = bkFmt(r.f.at);
    t.style.cssText = 'font-size:12.5px;font-weight:800;';
    const tag = document.createElement('span');
    const isPre = String(r.f.name).indexOf('pre-') === 0;
    tag.textContent = isPre ? 'قبل عملية' : (label[r.kind] || 'يدوية');
    tag.style.cssText = 'font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;background:rgba(95,90,246,.09);color:var(--primary);';
    top.appendChild(t); top.appendChild(tag);
    const meta = document.createElement('div');
    meta.textContent = r.count + ' طلب · المستلم ' + r.paid + ' ج';
    meta.style.cssText = 'font-size:11px;color:var(--muted);font-weight:700;';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'استرجاع';
    btn.style.cssText = 'align-self:flex-start;padding:6px 14px;border-radius:10px;border:1px solid var(--primary);background:rgba(95,90,246,.08);color:var(--primary);font-family:inherit;font-weight:800;font-size:11.5px;cursor:pointer;';
    btn.onclick = function(){ restoreBackupFile(r.f.name); };
    row.appendChild(top); row.appendChild(meta); row.appendChild(btn);
    list.appendChild(row);
  });
}
window.openBackupsScreen = openBackupsScreen;

async function restoreBackupFile(name){
  const ok = await showConfirm('استرجاع نسخة', 'هيتم استبدال الطلبات الحالية بالنسخة دي. هيتاخد نسخة من الوضع الحالي الأول عشان تقدر ترجع.', 'نعم، استرجع', 'إلغاء', 'confirm-btn-danger');
  if (!ok) return;
  await makeBackup('pre-restore');
  let data;
  try { data = JSON.parse(await bkRead(name) || '{}'); } catch (e) { showToast('❌ النسخة تالفة'); return; }
  const arr = Array.isArray(data.orders) ? data.orders : (Array.isArray(data) ? data : []);
  if (!arr.length){ showToast('❌ النسخة مفيهاش طلبات'); return; }
  allOrders = normalizeOrderTotals(arr.filter(function(o){ return o && typeof o === 'object' && o.ID; }));
  try { localStorage.setItem('all_orders', JSON.stringify(allOrders)); } catch(e) {}
  try { renderList(); } catch(e) {}
  try { renderHomeSafe(); } catch(e) {}
  const ov = document.getElementById('bkOverlay'); if (ov) ov.remove();
  if (window.__boDialog) window.__boDialog('تم استرجاع ' + allOrders.length + ' طلب من نسخة ' + bkFmt(data.at), 'النسخ الاحتياطية');
}
window.restoreBackupFile = restoreBackupFile;

function triggerRestore() {''')

# زر «النسخ الاحتياطية» في قائمة الخيارات
rep('''      <button onclick="closeMoreMenu(); openSettings();"''',
'''      <button onclick="closeMoreMenu(); openBackupsScreen();" style="display:flex; align-items:center; gap:10px; width:100%; text-align:right; padding:12px; border-radius:12px; border:1px solid var(--border); background:var(--card); color:var(--text); font-size:13px; font-weight:800; cursor:pointer;">
        <span style="display:flex; align-items:center; justify-content:center; width:32px; height:32px; border-radius:9px; background:rgba(16,185,129,0.1); color:#10b981; flex-shrink:0;"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:15px; height:15px;"><path d="M21 12a9 9 0 1 1-3-6.7"/><polyline points="21 3 21 9 15 9"/><path d="M12 8v4l3 2"/></svg></span>
        النسخ الاحتياطية
      </button>
      <button onclick="closeMoreMenu(); openSettings();"''')

# نسخة قبل الاستيراد/الاستعادة من ملف
rep('''  let added = 0, updated = 0;
  const map = new Map(allOrders.map(o => [o.ID, o]));''',
'''  try { await backupBeforeDanger('pre-restore'); } catch(e) {}
  let added = 0, updated = 0;
  const map = new Map(allOrders.map(o => [o.ID, o]));''')

# نسخة قبل الحذف الفردي والجماعي
rep('''  const confirmed = await showConfirm('تأكيد الحذف', 'متأكد إنك عايز تمسح الطلب ده؟', 'نعم، امسح', 'تراجع', 'confirm-btn-danger');
  if(!confirmed) return;''',
'''  const confirmed = await showConfirm('تأكيد الحذف', 'متأكد إنك عايز تمسح الطلب ده؟', 'نعم، امسح', 'تراجع', 'confirm-btn-danger');
  if(!confirmed) return;
  try { await backupBeforeDanger('pre-delete'); } catch(e) {}''')

# تشغيل النسخة اليومية بعد التحميل
rep('''function renderHomeSafe(){ try { if (typeof renderV2 === 'function') renderV2(); } catch(e) {} }''',
'''function renderHomeSafe(){ try { if (typeof renderV2 === 'function') renderV2(); } catch(e) {} }

try {
  document.addEventListener('DOMContentLoaded', function(){
    setTimeout(function(){ try { autoDailyBackup(); } catch(e) {} }, 4000);
  });
} catch(e) {}''')


# نسخة قبل الحذف الجماعي
rep('''  const ids = Array.from(selectedOrderIds);
  const originalOrders = [...allOrders];''',
'''  const ids = Array.from(selectedOrderIds);
  try { await backupBeforeDanger('pre-delete'); } catch(e) {}
  const originalOrders = [...allOrders];''')

io.open(dst, 'w', encoding='utf-8').write(html)
print('features applied ->', dst, len(html), 'bytes')
