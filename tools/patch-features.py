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

io.open(dst, 'w', encoding='utf-8').write(html)
print('features applied ->', dst, len(html), 'bytes')
