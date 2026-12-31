const Debts=(()=>{
  let accounts=new Map(),linked=new Map(),ready=false,sequence=0,mode='due',selected='',saving=false;
  const price=cents=>'₪'+(cents/100).toLocaleString('en-US',{maximumFractionDigits:2});
  const amount=v=>Math.round(Number(v)*100);
  const displayDate=v=>new Date(v).toLocaleString('ar',{timeZone:'Asia/Jerusalem',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const person=id=>customers.find(c=>c.id===id)||accounts.get(id);
  const accountKey=a=>a.customer?._id||a.customer||'guest-'+a._id;
  const servicePrice=a=>amount(a.price??services.find(s=>s.name===a.service)?.price??NaN);
  function index(){
    linked=new Map();
    for(const a of accounts.values())for(const e of a.entries)if(e.appointment)linked.set(e.appointment,a.id);
  }
  async function load(){
    const generation=++sequence;
    try{
      const rows=await api('/debts',{cache:'no-store'});
      if(generation!==sequence)return;
      accounts=new Map(rows.map(row=>[row.id,row]));
      index();ready=true;
    }catch(e){if(generation!==sequence)return;ready=false}
    render();
  }
  function matches(p,q){
    const normalize=v=>String(v||'').normalize('NFKD').replace(/[\p{M}ـ]/gu,'').trim().toLowerCase();
    const digits=q.replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632)).replace(/[\s+-]/g,'').replace(/^972/,'0');
    return normalize(p.name).includes(normalize(q))||Boolean(digits&&p.phone?.includes(digits));
  }
  const action=(label,op,id='',css='secondary')=>`<button type="button" class="${css} compact" data-debt-op="${op}" data-key="${safe(id)}">${label}</button>`;
  function badge(id){
    const balance=ready&&accounts.get(id)?.balance;
    return balance?`<b class="debt-alert">عليه دين سابق: <bdi>${price(balance)}</bdi></b>`:'';
  }
  function actions(a){
    if(!ready)return '';
    const key=linked.get(a._id);
    if(key)return action(accounts.get(key).balance?'عرض الحساب':'تم السداد ✓','open',key);
    if(!['confirmed','completed'].includes(a.status)||!(servicePrice(a)>0))return '';
    return (a.status==='completed'?action('تسجيل دفعة','sale',a._id,'debt-green'):'')+action('لم يدفع','unpaid',a._id,'debt-red')+action('دفع جزئي','partial',a._id,'debt-orange');
  }
  function profile(id){
    if(!ready)return '';
    return `<div class="debt-actions">${badge(id)}${action('＋ إضافة مبلغ يدوي','add',id)}${accounts.has(id)?action('سجل الدفعات','open',id):''}</div>`;
  }
  function render(){
    const due=[...accounts.values()].filter(a=>a.balance>0);
    const total=due.reduce((sum,a)=>sum+a.balance,0);
    $('debtOverview').textContent=ready?price(total):'—';
    $('debtOverviewCount').textContent=ready?'عدد العملاء: '+due.length:'تعذّر تحميل الديون';
    $('debtTotal').textContent=ready?price(total):'—';
    $('debtCount').textContent=ready?'عدد العملاء المدينين: '+due.length:'تعذّر تحميل السجل. حدّث الصفحة.';
    $('addDebt').disabled=!ready;
    for(const b of document.querySelectorAll('[data-debt-op="choose"]'))b.disabled=!ready;
    const q=$('debtSearch').value.trim();
    const rows=(mode==='due'?due:[...accounts.values()]).filter(a=>matches(person(a.id),q))
      .sort((a,b)=>b.balance-a.balance||new Date(b.entries.at(-1).at)-new Date(a.entries.at(-1).at));
    $('debtRows').innerHTML=ready?rows.map(a=>{
      const p=person(a.id);
      return `<button type="button" class="debt-row" data-debt-op="open" data-key="${safe(a.id)}">
        <span>${safe(p.name)}<small dir="ltr">${safe(p.phone)}</small></span>
        <bdi class="${a.balance?'debt-due':'debt-paid'}">${a.balance?price(a.balance):'مسدّد ✓'}</bdi><span aria-hidden="true">‹</span></button>`;
    }).join('')||`<p class="muted">${q?'لا توجد نتائج':mode==='due'?'لا توجد ديون مستحقة':'لا توجد عمليات بعد'}</p>`:'';
    for(const b of document.querySelectorAll('[data-debt-mode]'))b.setAttribute('aria-pressed',String(mode===b.dataset.debtMode));
  }
  function modal(title,html){
    const dialog=$('debtDialog');
    $('debtTitle').textContent=title;
    $('debtBody').innerHTML=html;
    $('debtError').textContent='';
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  function identity(p){return `<div class="debt-person"><strong>${safe(p.name)}</strong><bdi dir="ltr">${safe(p.phone)}</bdi></div>`}
  function detail(id){
    const a=accounts.get(id),p=person(id);
    if(!a||!p)return;
    selected=id;
    const history=kind=>a.entries.filter(e=>e.kind===kind).reverse().map(e=>`
      <div class="debt-entry"><div><strong>${safe(e.note||(kind==='payment'?'تسديد':'دين'))}</strong>
      <small>${displayDate(e.at)}</small>${e.reversedAt?`<small class="debt-due">ألغيت في ${displayDate(e.reversedAt)}</small>`:''}</div>
      <div><bdi class="${e.reversedAt?'debt-void':kind==='payment'?'debt-paid':'debt-due'}">${price(e.cents)}</bdi>
      ${kind==='payment'&&!e.reversedAt?action('إلغاء الدفعة','reverse',e.id,'debt-cancel'):''}</div></div>`).join('')||'<p class="muted">لا توجد دفعات.</p>';
    modal('حساب العميل',identity(p)+`
      <div class="debt-sum"><span>المتبقي للدفع</span><bdi>${price(a.balance)}</bdi></div>
      <div class="debt-actions">${a.balance?action('تسديد كامل','full',id,'debt-green')+action('تسديد جزئي','pay',id,'debt-orange'):''}
      ${action('＋ إضافة مبلغ يدوي','add',id)}${a.balance&&p.phone?action('تذكير واتساب','wa',id):''}</div>
      <details ${a.balance?'open':''}><summary>تفاصيل الديون</summary>${history('charge')}</details>
      <details ${a.balance?'':'open'}><summary>سجل الدفعات</summary>${history('payment')}</details>`);
  }
  function choose(){
    selected='';
    modal('إضافة مبلغ يدوي','<label>البحث بالاسم أو الهاتف<input type="search" autocomplete="off" id="debtLookup" placeholder="اسم العميل أو رقم الهاتف"></label><div id="debtOptions"></div>');
    if(!customers.length){$('debtOptions').textContent='لا يوجد زبائن. أضف زبوناً من القائمة أو حدّث البيانات.';return}
    const filter=()=>{$('debtOptions').innerHTML=customers.filter(c=>matches(c,$('debtLookup').value)).map(c=>action(safe(c.name)+' · <bdi>'+safe(c.phone)+'</bdi>','add',c.id)).join('')||'لا توجد نتائج'};
    $('debtLookup').oninput=filter;filter();$('debtLookup').focus();
  }
  function moneyField(id,label,value='',required=true){
    return `<label>${label} (₪)<input id="${id}" inputmode="decimal" type="number" min="${required?'0.01':'0'}" max="999999.99" step="0.01" dir="ltr" value="${value}" ${required?'required':''}></label>`;
  }
  function form(op,id){
    const a=['sale','partial','unpaid'].includes(op)?appointments.find(item=>item._id===id):null;
    const key=a?accountKey(a):id;
    const p=person(key)||(a&&{name:a.customerName,phone:a.customerPhone});
    const canArrive=a?.status==='confirmed'&&(op==='partial'||op==='unpaid');
    if(!p)return;
    selected=key;
    const acc=accounts.get(key),balance=acc?.balance||0,isPay=op==='pay',partial=op==='partial';
    const expectedPrice=a?servicePrice(a):undefined;
    const sale=op==='sale',manual=op==='add';
    const title={sale:'تسجيل الدفعة الفعلية',add:'إضافة مبلغ يدوي',unpaid:'لم يدفع',partial:'دفع جزئي',pay:'تسديد جزئي'}[op];
    modal(title,identity(p)+`<form id="debtForm">
      ${a?`<p>${safe(a.service)} · ${appointmentDateString(a)+' '+safe(a.time)}<br>السعر بعد الخصم: <bdi>${price(expectedPrice)}</bdi></p>`:''}
      ${moneyField('debtAmount',isPay||sale?'المبلغ المدفوع':'المبلغ الإجمالي',a?expectedPrice/100:'')}
      ${manual?'<label>حالة الدفع<select id="manualState"><option value="due">لم يدفع</option><option value="part">دفع جزئي</option><option value="all">دفع كامل</option></select></label>':''}
      ${partial||manual?moneyField('debtPaid','المبلغ المدفوع الآن'):''}
      ${sale||partial||isPay||manual?'<label>طريقة الدفع<select id="paymentMethod" required><option value="">اختر طريقة الدفع</option><option value="0">نقدًا</option><option value="1">بطاقة</option><option value="2">تحويل بنكي</option><option value="3">Bit</option><option value="4">PayBox</option></select></label>':''}
      <label>التفاصيل أو الملاحظة (اختياري)<input id="debtNote" maxlength="250" placeholder="${isPay?'تفاصيل الدفعة':'مثلاً: شامبو أو واكس'}"></label>
      <output class="debt-sum" id="debtRemaining" aria-live="polite"></output>
      ${canArrive?'<button type="submit" value="arrive">تأكيد الحضور وحفظ الدين</button>':''}
      <button type="submit">${isPay||sale?'تسجيل الدفعة':canArrive?'حفظ الدين فقط دون تأكيد الحضور':manual?'حفظ المبلغ':'حفظ الدين'}</button>
    </form>`);
    const state=()=>manual?$('manualState').value:'';
    function values(){
      const cents=amount($('debtAmount').value);
      const paid=sale||state()==='all'?cents:partial||state()==='part'?amount($('debtPaid').value):0;
      return {cents,paid};
    }
    const preview=()=>{
      if(manual){
        for(const [field,show] of [['debtPaid',state()==='part'],['paymentMethod',state()!=='due']]){
          $(field).disabled=!show;
          $(field).closest('label').hidden=!show;
        }
      }
      const {cents,paid}=values();
      const next=balance+(isPay?-cents:cents-paid);
      $('debtRemaining').textContent=next<0||paid>cents?'تحقق من المبلغ':
        (manual?'دخل الآن '+price(paid)+' · دين جديد '+price(cents-paid)+' · ':'')+'الرصيد بعد الحفظ: '+price(next);
    };
    const f=$('debtForm');f.oninput=preview;f.onchange=preview;preview();
    f.onsubmit=async e=>{
      e.preventDefault();
      const {cents,paid}=values();
      if(isPay&&cents>balance)return $('debtError').textContent='المبلغ أكبر من الرصيد';
      if((partial||state()==='part')&&(!Number.isSafeInteger(paid)||paid<=0||paid>=cents))return $('debtError').textContent='يجب أن تكون الدفعة أكبر من صفر وأقل من المبلغ الإجمالي';
      if(saving)return;
      if(canArrive&&e.submitter?.value==='arrive'){
        if(cents!==expectedPrice)return $('debtError').textContent='استخدم سعر الخدمة بعد الخصم لتأكيد الحضور';
        saving=true;
        const buttons=Array.from($('debtDialog').querySelectorAll('button')).filter(b=>b!==e.submitter);
        buttons.forEach(b=>b.disabled=true);
        try {
          await markCustomerArrived(a._id,e.submitter,{mode:op,expectedPrice,paid,method:partial?Number($('paymentMethod').value):null,note:$('debtNote').value});
        } finally {
          saving=false;
          buttons.forEach(b=>b.disabled=false);
        }
        return;
      }
      if((isPay||sale)&&!confirm('تأكيد تسديد '+price(cents)+'؟'))return;
      if(manual&&!confirm('تسجيل '+price(cents)+' باسم '+p.name+'؟\nالمدفوع الآن '+price(paid)+' · المتبقي '+price(cents-paid)))return;
      submit({manual,sale:sale||state()==='all',method:$('paymentMethod')&&!$('paymentMethod').disabled?Number($('paymentMethod').value):null,account:key,version:acc?.version??0,action:isPay?'pay':'charge',cents,paid,note:$('debtNote').value,appointment:a?._id,expectedPrice});
    };
  }
  async function submit(body){
    if(saving)return;
    saving=true;
    const dlg=$('debtDialog');dlg.querySelectorAll('button').forEach(b=>b.disabled=true);
    $('debtError').textContent='جارٍ الحفظ…';
    try{
      const row=await api('/debts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,requestId:crypto.randomUUID()})});
      ++sequence;
      accounts.set(row.id,row);index();render();detail(row.id);
      renderAppointments();decorateAllAppointmentDates();renderCustomersManagement();renderOwnerOverview();renderBusinessSummary();
    }catch(e){$('debtError').textContent=e.message+' · أغلق النافذة وحدّث السجل قبل إعادة المحاولة.'}
    finally{saving=false;dlg.querySelectorAll('button').forEach(b=>b.disabled=false)}
  }
  function handle(event){
    const button=event.target.closest('[data-debt-op]');
    if(!button||saving||!ready)return;
    const {debtOp:op,key:id}=button.dataset;
    if(op==='choose')return choose();
    if(op==='open')return detail(id);
    if(['sale','partial','unpaid','pay','add'].includes(op))return form(op,id);
    const a=accounts.get(selected),p=person(selected);
    if(!a)return;
    if(op==='wa'){
      const text='مرحباً '+p.name+'، تذكير من Fadila Barber بالمبلغ المتبقي: '+price(a.balance)+'. شكراً لك.';
      if(confirm('فتح واتساب لمراجعة الرسالة قبل إرسالها؟\n'+p.phone+'\n'+text))
        window.open('https://wa.me/'+p.phone.replace(/\D/g,'').replace(/^0/,'972')+'?text='+encodeURIComponent(text),'_blank','noopener,noreferrer');
    }
    if(op==='full'&&a.balance>0){form('pay',id);$('debtAmount').value=a.balance/100;$('debtForm').oninput();return}
    if(op==='reverse'){
      const payment=a.entries.find(e=>e.id===id&&e.kind==='payment'&&!e.reversedAt);
      if(payment&&confirm('إلغاء دفعة '+price(payment.cents)+' بتاريخ '+displayDate(payment.at)+'؟ سيعود المبلغ إلى الدين ويُخصم من إيرادات يوم الدفع.'))
        submit({account:a.id,version:a.version,action:'reverse',paymentId:id});
    }
  }
  function revenue(dailyByDate){
    let total=0;
    for(const a of accounts.values())for(const e of a.entries){
      const day=dailyByDate.get(e.day);
      if(day&&e.kind==='payment'&&!e.reversedAt){day.revenue+=e.cents;day.paid+=e.cents;total+=e.cents}
    }
    return total;
  }
  function bridgePanel(){
    const parent=$('ownerPanel-revenue');
    if(!parent)return;
    const box=document.createElement('details');
    box.innerHTML='<summary>💈 LifeSync · مزامنة الإيرادات</summary><p>إجمالي المقبوضات اليومية من 01/12/2026 في مساحة العائلة، بدون تفاصيل العملاء. يتحقّق الخادم كل دقيقة ويرسل التغييرات تلقائيًا، حتى لو كان التطبيق مغلقًا. تُحتسب الدفعات حسب توقيت القدس. لإلغاء الربط افتح إدارة LifeSync.</p><p id="lsState" role="status"></p><label>رمز الربط من إدارة LifeSync<input id="lsCode" dir="ltr" autocomplete="off" maxlength="32"></label><button type="button" id="lsPair">ربط الحساب</button> <button type="button" id="lsSync">مزامنة الآن</button>';
    parent.querySelector('h2,h3')?.after(box);
    if(!box.isConnected)parent.prepend(box);
    let running=false;
    async function run(op){
      if(running)return;
      if(op==='pair'&&!confirm('مشاركة إجمالي المقبوضات منذ 01/12/2026 مع أفراد العائلة المخوّلين في LifeSync؟'))return;
      running=true;
      const state=$('lsState');
      state.textContent='جارٍ التحقق…';
      try{
        const d=await api('/debts/lifesync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,code:op==='pair'?$('lsCode').value.trim():undefined})});
        if(op==='sync'||op==='pair')await load();
        if(ready)renderBusinessSummary();
        state.textContent=d.connected?'متصل · المزامنة تلقائية · '+(d.last?'آخر مزامنة '+displayDate(d.last):'بانتظار دفعات جديدة'):'غير متصل';
        if(d.connected&&d.importedVisits)state.textContent+=' · أُضيفت مواعيد حضور سابقة من 17/12 مرة واحدة: '+d.importedVisits+' بمجموع '+price(d.importedCents);
        if(op==='pair')$('lsCode').value='';
      }catch(e){state.textContent=e.message}
      finally{running=false}
    }
    run('status');
    box.ontoggle=()=>{if(box.open)run('status')};
    $('lsPair').onclick=()=>run('pair');
    $('lsSync').onclick=()=>run('sync');
  }
  document.addEventListener('DOMContentLoaded',()=>{
    bridgePanel();
    $('debtSearch').oninput=render;
    document.querySelectorAll('[data-debt-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.debtMode;render()});
    $('debtClose').onclick=()=>$('debtDialog').close();
    $('debtDialog').oncancel=e=>{if(saving)e.preventDefault()};
    document.addEventListener('click',handle);
  });
  return {servicePrice,load,render,profile,badge,actions,accountKey,price,revenue,linked:id=>linked.has(id),ready:()=>ready};
})();
