// Owner settings live alongside manual announcements but never send a test
// message or change any appointments when saved.
window.Rebooking = (() => {
  const box = document.getElementById('rebookingSettings');
  const url = '/push/rebooking';
  function draw(cfg, expanded = false) {
    const days = cfg.followUp ? cfg.first + ' و' + cfg.second : String(cfg.first);
    box.innerHTML = `
      <details class="reminders" ${expanded ? 'open' : ''}>
        <summary>تذكير تلقائي بحجز موعد جديد
          <span class="reminder-state ${cfg.enabled ? 'running' : ''}">${cfg.enabled ? 'مفعّل' : 'متوقف'}</span>
          <small>بعد ${days} يومًا من آخر حلاقة · <bdi>${safe(cfg.time)}</bdi></small>
        </summary>
        <form id="reminderForm">
          <p>للزبائن الذين حضروا وأتمّوا الحلاقة وليس لديهم موعد قادم. تُرسل التذكيرات بتوقيت القدس.</p>
          <label class="reminder-toggle"><input type="checkbox" name="enabled" ${cfg.enabled?'checked':''}> تشغيل التذكيرات</label>
          <div class="reminder-schedule">
            <label>الأول بعد (أيام)<input name="first" type="number" min="1" max="365" required value="${cfg.first}"></label>
            <label>وقت الإرسال<input name="time" type="time" required value="${safe(cfg.time)}"></label>
          </div>
          <label class="reminder-toggle"><input type="checkbox" name="followUp" ${cfg.followUp?'checked':''}> تذكير ثانٍ إذا لم يحجز</label>
          <label>الثاني بعد كم يومًا من آخر حلاقة؟<input name="second" type="number" min="1" max="365" required value="${cfg.second}"></label>
          <label>عنوان الإشعار<input name="title" type="text" maxlength="80" required value="${safe(cfg.title)}"></label>
          <label>نص الرسالة<textarea name="body" maxlength="400" rows="4" required>${safe(cfg.body)}</textarea></label>
          <p>اكتب <bdi>{name}</bdi> لإضافة الاسم الأول تلقائيًا. يفتح التذكير نموذج الحجز.</p>
          <fieldset><legend>خدمات الحلاقة</legend>
            <label class="reminder-toggle"><input type="checkbox" name="inherit" ${cfg.serviceIds.length?'':'checked'}> استخدام خدمات بطاقة الزيارات تلقائيًا</label>
            <div class="reminder-services">${services.map(s=>`<label class="reminder-toggle"><input type="checkbox" name="serviceIds" value="${safe(s._id)}" ${cfg.haircuts.includes(s.name)?'checked':''}>${safe(s.name)}</label>`).join('')}</div>
            <p>الخدمات المعتمدة حاليًا · ${safe(cfg.haircuts.join('، ') || 'لم تُحدَّد أي خدمة. اختر خدمات الحلاقة لبدء التذكير.')}</p>
          </fieldset>
          <button type="submit">حفظ إعدادات التذكير</button>
          <p id="reminderResult" class="message" role="status"></p>
        </form>
      </details>`;
    const form = $('reminderForm'), f = form.elements;
    const inputs = [...form.querySelectorAll('input[name="serviceIds"]')];
    function sync() {
      f.second.disabled = !f.followUp.checked;
      f.second.min = String(Number(f.first.value) + 1);
      inputs.forEach(input => {input.disabled = f.inherit.checked;});
    }
    form.oninput = sync;
    sync();
    form.onsubmit = async event => {
      event.preventDefault();
      const serviceIds = f.inherit.checked ? [] : inputs.filter(i => i.checked).map(i => i.value);
      if (!f.inherit.checked && !serviceIds.length) return msg('reminderResult','اختر خدمة حلاقة واحدة على الأقل','error');
      const settings = {
        enabled: f.enabled.checked, first: Number(f.first.value), time: f.time.value,
        followUp: f.followUp.checked, second: Number(f.second.value) || cfg.second,
        title: f.title.value, body: f.body.value, serviceIds
      };
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        const updated = await api(url, {method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(settings)});
        draw(updated, true);
        msg('reminderResult',updated.enabled && !updated.haircuts.length ? 'تم الحفظ. اختر خدمات الحلاقة لبدء التذكير.' : 'تم حفظ إعدادات التذكير', 'success');
      } catch (error) { msg('reminderResult',error.message,'error'); }
      finally { button.disabled = false; }
    };
  }
  async function load() {
    try { draw(await api(url, {cache:'no-store'})); }
    catch { box.textContent='تعذّر تحميل التذكير التلقائي. افتح القسم مجددًا للمحاولة.'; }
  }
  return {load};
})();
