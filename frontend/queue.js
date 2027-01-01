/* Shared waitlist UI. The server decides who may see and accept each offer. */
const QueueUI=(()=>{
 const by=id=>document.getElementById(id);
 const isOwner=document.body.classList.contains('owner-page');
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
 const post=(path,body,method='POST')=>api('/appointments/'+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const pretty=d=>d.split('-').reverse().join('/');
 const words={morning:'صباح',afternoon:'ظهر',evening:'مساء'};
 const norm=v=>String(v||'').normalize('NFKD').replace(/[\u064b-\u065f\u0591-\u05bd\s\-]/g,'').toLowerCase();
 const matches=(name,phone,q)=>!q||norm(name).includes(q)||norm(phone).includes(q);
 const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'});
 const day=d=>{
  const p=Object.fromEntries(dateFormat.formatToParts(new Date(d)).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
 };
 const plus=(date,n)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
 const rangePicker=prefix=>`<label>التاريخ<select id="${prefix}Range"><option value="">كل التواريخ</option><option value="today">اليوم</option><option value="tomorrow">غداً</option><option value="week">هذا الأسبوع</option><option value="single">تاريخ محدد</option><option value="range">بين تاريخين</option></select></label>`;
 const people=rows=>new Set(rows.map(e=>String(e.customer))).size;
 const tabs=active=>`<nav class="qTabs" aria-label="قوائم الزبائن">${['one-off-reminders','waitlist'].map((name,i)=>`<button type="button" data-tab-list="${name}" ${i===active?'aria-current="page"':''}>${i?'قائمة الانتظار':'لمرة واحدة'}</button>`).join('')}</nav>`;
 let entries=[],serial=0,ready=false,picking=null,busy=false,lookup=0;
 function mount(){
  const queue=by('ownerPanel-waitlist').querySelector('.section-content');
  const guests=by('ownerPanel-one-off-reminders').querySelector('.section-content');
  queue.insertAdjacentHTML('afterbegin',tabs(1));
  const filters=queue.querySelector('.wait-filters');
  filters.insertAdjacentHTML('afterbegin','<label class="wide">اسم الزبون أو الهاتف<input id="waitName" type="search" placeholder="ابحث بالاسم أو الرقم" autocomplete="off"></label>');
  by('waitDate').parentElement.insertAdjacentHTML('beforebegin',rangePicker('wait'));
  by('waitDate').parentElement.insertAdjacentHTML('afterend','<label hidden>حتى تاريخ<input type="date" id="waitTo"></label>');
  by('waitDate').parentElement.hidden=true;
  by('waitReset').insertAdjacentHTML('beforebegin','<label>الترتيب<select id="waitSort"><option value="oldest">الأقدم في الانتظار</option><option value="date">أقرب تاريخ</option></select></label>');
  by('waitCount').insertAdjacentHTML('beforebegin','<p id="queueStatus" class="qStatus" role="status"></p>');
  guests.insertAdjacentHTML('afterbegin',tabs(0)+`<form class="wait-filters" id="guestFilters">
    <label class="wide">اسم الزبون أو الهاتف<input type="search" id="guestSearch" placeholder="ابحث بالاسم أو الرقم" autocomplete="off"></label>
    ${rangePicker("guest")}
    <label>التذكير<select id="guestState"><option value="">كل الحالات</option><option value="no">لم يُرسل</option><option value="yes">تم الإرسال</option></select></label>
    <label hidden>من تاريخ<input type="date" id="guestFrom"></label>
    <label hidden>حتى تاريخ<input type="date" id="guestTo"></label>
    <button type="reset" class="secondary wide">عرض الكل</button>
   </form><p id="guestStatus" class="qStatus" role="status"></p>`);
  for(const b of document.querySelectorAll('[data-tab-list]'))b.onclick=()=>selectOwnerPanel(b.dataset.tabList);
  filters.onchange=filters.oninput=render;
  by('waitReset').onclick=()=>{
   for(const id of ['waitName','waitDate','waitRange','waitTo','waitService','waitPeriod'])by(id).value='';
   by('waitSort').value='oldest';render();
  };
  const form=by('guestFilters');
  form.onsubmit=e=>e.preventDefault();
  form.onchange=form.oninput=reminders;
  form.onreset=()=>queueMicrotask(reminders);
  by('oneOffReminders').onclick=e=>{const b=e.target.closest('[data-reminder]');if(b)mark(b)};
  by('ownerWaitlistList').onclick=e=>{const b=e.target.closest('[data-pick-slot]');if(b)pick(b)};
  document.body.insertAdjacentHTML('beforeend',`<dialog id="qDialog" dir="rtl" aria-labelledby="qTitle">
   <h2 id="qTitle"></h2><p id="qInfo"></p><p id="qExplain" class="muted"></p>
   <label>الأوقات المتاحة<select id="qSlot" dir="ltr"></select></label>
   <p id="qError" role="status"></p>
   <label id="qSendRow"><input id="qNotify" type="checkbox" checked> إرسال إشعار للزبون</label>
   <button id="qConfirm" type="button" disabled></button>
   <div class="qButtons"><button type="button" class="secondary" id="qRefresh">تحديث الأوقات</button><button type="button" class="secondary" id="qClose">إلغاء</button></div>
  </dialog>`);
  by('qSlot').onchange=()=>by('qConfirm').disabled=busy||!by('qSlot').value;
  by('qClose').onclick=()=>by('qDialog').close();
  by('qDialog').oncancel=e=>{if(busy)e.preventDefault()};
  by('qDialog').onclose=()=>{lookup++;picking=null};
  by('qConfirm').onclick=save;
  by('qRefresh').onclick=slots;
 }
 const wasSent=a=>!!a.oneOffReminderFor&&Date.parse(a.oneOffReminderFor)===Date.parse(a.date);
 function dateRange(prefix){
  const today=day(Date.now()),range=by(prefix+"Range").value;
  const start=by(prefix==="wait"?"waitDate":"guestFrom"),end=by(prefix+"To");
  let from='',to='';
  start.parentElement.hidden=!['single','range'].includes(range);
  start.parentElement.firstChild.textContent=range==='single'?'التاريخ':'من تاريخ';
  end.parentElement.hidden=range!=='range';
  switch(range){
   case 'today':from=to=today;break;
   case 'tomorrow':from=to=plus(today,1);break;
   case 'week':from=plus(today,-new Date(today).getUTCDay());to=plus(from,6);break;
   case 'single':from=to=start.value;break;
   case 'range':from=start.value;to=end.value;break;
  }
  return {from,to};
 }
 function reminders(){
  if(!by('guestFilters'))return;
  const q=norm(by('guestSearch').value),sent=by('guestState').value;
  const {from,to}=dateRange('guest'),now=Date.now();
  const rows=appointments.filter(a=>!a.customer&&a.customerPhone&&matches(a.customerName,a.customerPhone,q))
   .map(a=>({a,date:day(a.date),future:Date.parse(a.date)>now&&['pending','confirmed'].includes(a.status)}))
   .filter(({a,date})=>(!from||date>=from)&&(!to||date<=to)&&(!sent||wasSent(a)===(sent==='yes')))
   .sort((a,b)=>Number(b.future)-Number(a.future)||(Date.parse(a.a.date)-Date.parse(b.a.date))*(a.future?1:-1));
  by('oneOffReminderSummary').textContent=from&&to&&from>to?'تاريخ البداية بعد تاريخ النهاية':
    `الزبائن: ${new Set(rows.map(r=>r.a.customerPhone)).size} · المواعيد: ${rows.length} · القادمة: ${rows.filter(r=>r.future).length}`;
  by('oneOffReminders').innerHTML=rows.map(({a,date,future})=>{
   const marked=wasSent(a),url=oneOffReminderUrl(a);
   return `<article class="qRow">
    <div class="qLine"><strong>${esc(a.customerName)}</strong><bdi>${pretty(date)} · ${esc(a.time)}</bdi></div>
    <p>${esc(a.service)} · ${esc(statusLabel(a.status))}</p>
    <div class="qLine"><bdi>${esc(a.customerPhone)}</bdi>${Debts.badge(Debts.accountKey(a))}<span class="qFlag ${marked?'ready':''}">${marked?'تم الإرسال':'لم يُرسل'}</span></div>
    <div class="qButtons">
      ${url?`<a href="${esc(future?url:url.split('?')[0])}" target="_blank" rel="noopener noreferrer">${future?'فتح رسالة WhatsApp':'WhatsApp'}</a>`:''}
      ${future?`<button type="button" class="secondary" data-reminder="${esc(a._id)}">${marked?'تراجع عن التأشير':'تحديد كمرسل'}</button>`:''}
    </div></article>`;
  }).join('')||'<p class="muted">لا توجد مواعيد مطابقة.</p>';
 }
 async function mark(b){
  const a=appointments.find(a=>a._id===b.dataset.reminder);
  if(!a||b.disabled)return;
  const result=by('guestStatus');result.textContent='';b.disabled=true;
  try{
   const res=await post(a._id+'/one-off-reminder',{sent:!wasSent(a),date:a.date},'PUT');
   const row=appointments.find(i=>i._id===a._id);
   if(row)row.oneOffReminderFor=res.oneOffReminderFor;
   result.textContent='تم تحديث حالة التذكير';reminders();
  }catch(e){result.textContent=e.message}
  finally{b.disabled=false}
 }
 function render(){
  if(!ready)return;
  const phones=new Map(customers.map(c=>[String(c.id),c.phone]));
  const phone=e=>phones.get(String(e.customer))||'';
  const {from,to}=dateRange('wait');
  const [period,service,sort]=['waitPeriod','waitService','waitSort'].map(id=>by(id).value);
  const q=norm(by('waitName').value);
  by('queueCount').textContent=String(people(entries));
  const rows=entries.filter(e=>matches(e.customerName,phone(e),q)&&(!from||e.date>=from)&&(!to||e.date<=to)&&
    (!service||e.service===service)&&(!period||!e.periods?.length||e.periods.includes(period)))
   .sort((a,b)=>(sort==='date'?a.date.localeCompare(b.date):0)||Date.parse(a.createdAt)-Date.parse(b.createdAt));
  by('waitCount').textContent=from&&to&&from>to?'تاريخ البداية بعد تاريخ النهاية':`الزبائن: ${people(rows)} · الطلبات: ${rows.length} من ${entries.length} · متاح الآن: ${rows.filter(e=>e.availableSlots?.length).length}`;
  by('ownerWaitlistList').innerHTML=rows.map(e=>{
   const times=e.availableSlots||[],id=esc(e._id),offer=e.offer;
   const state={pending:'بانتظار رد الزبون',declined:'رفض الزبون الاقتراح',expired:'الاقتراح لم يعد متاحاً'};
   return `<article class="qRow ${times.length?'canBook':''}">
    <div class="qLine"><strong>${esc(e.customerName)}</strong><bdi>${esc(phone(e))}</bdi></div>
    <p>${esc(e.service)} ${e.duration?'· '+Number(e.duration)+' دقيقة':''}</p>
    <div class="qLine"><bdi>${esc(pretty(e.date))}</bdi> <span>${e.periods?.length?e.periods.map(v=>words[v]).join(' · '):'طوال اليوم'}</span></div>
    <div class="qLine"><span class="qFlag ${times.length?'ready':''}">${times.length?'متاح من '+esc(times[0]):'بانتظار موعد مناسب'}</span>${e.notifiedAt?'<small>تم إشعاره بتوفر موعد</small>':''}</div>
    ${offer?`<p>${esc(state[offer.state])} · <bdi>${esc(offer.time)}</bdi></p>`:''}
    <div class="qButtons">
     <button type="button" data-pick-slot="${id}">تعيين موعد</button>
     <button type="button" class="secondary" data-pick-slot="${id}" data-propose>اقتراح موعد</button>
     <button type="button" class="danger" data-waitlist-remove="${id}">إزالة</button>
    </div></article>`;
  }).join('')||'<p class="muted">لا توجد طلبات انتظار مطابقة.</p>';
 }
 let request=null;
 function load(reuse=false){
  if(!ownerInboxVerified)return;
  if(reuse===true&&request)return request;
  const id=++serial;
  request=api('/appointments/waitlist',{cache:'no-store'}).then(({data})=>{
   if(id!==serial||!Array.isArray(data))return false;
   entries=data;ready=true;
   const select=by('waitService'),prev=select.value;
   select.replaceChildren(new Option('كل الخدمات',''));
   for(const v of new Set(entries.map(e=>e.service)))select.add(new Option(v,v));
   if([...select.options].some(o=>o.value===prev))select.value=prev;
   if(by('queueStatus').textContent.startsWith('تعذّر'))by('queueStatus').textContent='';
   render();return true;
  }).catch(e=>{
   if(id===serial){by('queueCount').textContent='—';by('queueStatus').textContent='تعذّر تحديث القائمة. '+e.message}
   return false;
  }).finally(()=>{if(id===serial)request=null});
  return request;
 }
 function pick(button){
  if(busy)return;
  const propose=button.hasAttribute('data-propose');
  picking={id:button.dataset.pickSlot,propose};
  by('qTitle').textContent=propose?'اقتراح موعد':'تعيين موعد';
  by('qExplain').textContent=propose?'يتلقى الزبون اقتراحاً للقبول أو الرفض. لا تُحجز الساعة قبل الموافقة. يُستبدل أي اقتراح سابق لنفس الطلب.':'سيُحجز الموعد مباشرةً ويُزال هذا الطلب فقط من قائمة الانتظار.';
  by('qSendRow').hidden=propose;by('qNotify').checked=true;
  by('qConfirm').textContent=propose?'إرسال الاقتراح':'تأكيد الحجز';
  by('qInfo').textContent='';
  by('qDialog').showModal();slots();
 }
 async function slots(){
  if(busy||!picking)return;
  const id=++lookup,slot=by('qSlot');
  slot.replaceChildren(new Option('اختر الساعة',''));slot.disabled=true;by('qConfirm').disabled=true;
  by('qError').textContent='جارٍ فحص المواعيد…';
  const success=await load();
  if(id!==lookup||!picking)return;
  if(!success){by('qError').textContent='تعذّر التحديث. أعد المحاولة.';return}
  const entry=entries.find(e=>e._id===picking.id);
  if(!entry){by('qError').textContent='لم يعد الطلب متاحاً.';return}
  picking.entry=entry;
  by('qInfo').textContent=[entry.customerName,entry.service,pretty(entry.date),entry.duration?entry.duration+' دقيقة':''].filter(Boolean).join(' · ');
  const times=entry.availableSlots||[];
  times.forEach(t=>slot.add(new Option(t,t)));
  slot.disabled=!times.length;
  by('qError').textContent=times.length?'':'لا يوجد موعد يطابق اليوم والفترة المطلوبة حالياً.';
 }
 async function save(){
  const {entry,propose}=picking,time=by('qSlot').value;
  if(!time||busy||by('qSlot').disabled||!entry)return;
  busy=true;
  for(const id of ['qConfirm','qClose','qRefresh','qSlot','qNotify'])by(id).disabled=true;
  try{
   const result=await post('waitlist/'+entry._id+(propose?'/offer':'/assign'),{
    time,updatedAt:entry.updatedAt,duration:entry.duration,price:entry.price,notifyCustomer:!propose&&by('qNotify').checked
   });
   by('qDialog').close();
   by('queueStatus').textContent=(propose?'تم حفظ الاقتراح':'تم تأكيد الموعد')+' · '+entry.customerName+' · '+time+(result.noticeFailed?' · تعذّر إرسال الإشعار':'');
   if(!propose){entries=entries.filter(e=>e._id!==entry._id);render();loadAppointments().catch(()=>{by('queueStatus').textContent+=' · حدّث المواعيد'})}
   load();
  }catch(e){by('qError').textContent=e.message;by('qSlot').value='';load()}
  finally{busy=false;for(const id of ['qClose','qRefresh','qNotify'])by(id).disabled=false}
 }
 if(isOwner){
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&ownerInboxVerified)load(true)});
  return {mount,load,render,reminders};
 }
 const tr=(ar,he)=>localStorage.getItem('fadila-language')==='he'?he:ar;
 let offers=[],userId='',pending=false;
 const card=o=>`<article class="qRow canBook">
   <strong>${tr('اقتراح موعد','הצעה לתור')}</strong>
   <p>${esc(o.service)} · <bdi>${esc(pretty(o.date))} · ${esc(o.time)}</bdi></p>
   <p>${Number(o.duration)} ${tr('دقيقة','דקות')} · ₪${Number(o.price)}</p>
   <small>${tr('الموعد متاح حتى يحجزه أحد. الرفض يبقيك في قائمة الانتظار.','השעה פנויה כל עוד לא נתפסה. דחייה משאירה אותך ברשימת ההמתנה.')}</small>
   <div class="qButtons">
    <button type="button" data-answer="accept" data-offer="${esc(o.offerId)}">${tr('قبول وحجز','אישור וקביעה')}</button>
    <button type="button" class="secondary" data-answer="decline" data-offer="${esc(o.offerId)}">${tr('رفض','דחייה')}</button>
   </div></article>`;
 function show(){
  const home=by('customerOffers');
  home.hidden=!offers.length;
  home.innerHTML=offers.map(card).join('');
  for(const node of document.querySelectorAll('[data-offer-box]')){
   const offer=offers.find(o=>o.offerId===node.dataset.offerBox);
   node.innerHTML=offer?card(offer):'';
  }
 }
 function status(text){
  for(const id of ['offersHomeStatus','offersInboxStatus']){
   by(id).textContent=text;by(id).hidden=!text;
  }
 }
 async function sync(){
  const id=++serial;
  if(currentUser?.role!=='customer')return;
  if(userId!==currentUser.id){userId=currentUser.id;offers=[];status('');show()}
  try{
   const data=await api('/appointments/waitlist/offers',{cache:'no-store'});
   if(id!==serial||userId!==currentUser?.id)return;
   offers=data.data||[];show();
  }catch{if(id===serial&&document.querySelector('[data-offer-box]'))status(tr('تعذّر تحديث الاقتراحات. حدّث الصفحة.','עדכון ההצעות נכשל. רענן את הדף.'))}
 }
 document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-answer][data-offer]');
  if(!button||pending)return;
  const o=offers.find(o=>o.offerId===button.dataset.offer);
  if(!o)return;
  const decision=button.dataset.answer,accept=decision==='accept';
  const question=accept?tr('تأكيد حجز الموعد؟','לאשר את הזמנת התור?'):tr('رفض هذا الاقتراح فقط؟','לדחות את ההצעה הזאת בלבד?');
  if(!confirm(question+'\n'+o.service+' · '+o.date+' · '+o.time))return;
  pending=true;status('');
  document.querySelectorAll('[data-answer][data-offer]').forEach(b=>b.disabled=true);
  try{
   await post('waitlist/'+o._id+'/respond',{decision,offerId:o.offerId});
   serial++;offers=offers.filter(it=>it.offerId!==o.offerId);show();
   status(accept?tr('تم حجز الموعد','התור נקבע')+' · '+o.date+' · '+o.time:
    tr('تم رفض الاقتراح. بقيت في قائمة الانتظار.','ההצעה נדחתה. נשארת ברשימת ההמתנה.'));
   if(accept)loadAppointments().catch(()=>{});
  }catch(err){status(tr(err.message,'לא ניתן לעדכן את ההצעה. בדוק אם השעה עדיין זמינה.'))}
  finally{pending=false;document.querySelectorAll('[data-answer][data-offer]').forEach(b=>b.disabled=false);sync()}
 });
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&currentUser)sync()});
 return {sync,show};
})();
