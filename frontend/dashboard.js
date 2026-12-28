const API=window.FADILA_API_URL,token=localStorage.getItem('token');if(!token)location.href='admin.html'+window.FadilaNotice.suffix();const $=id=>document.getElementById(id);let customers=[],services=[],appointments=[],businessSettings={workingHours:{},dateOverrides:[]},ownerMessages=[],ownerFeedback=[],movingAppointmentId='',timelinePendingChanges={},editingServiceId='',editingDateOverrideKey='',activeOwnerConversationId='',appointmentStatusFilter='all';
let existingPushSynced=false;
async function api(path,options={}){options.headers={...(options.headers||{}),Authorization:`Bearer ${token}`};const r=await fetch(API+path,options),d=await r.json().catch(()=>({}));if(r.status===401){localStorage.removeItem('token');location.href='admin.html'+window.FadilaNotice.suffix()}if(!r.ok){const error=new Error(d.error||'حدث خطأ');error.requiresManualEdit=d.requiresManualEdit===true;throw error}return d}
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));const msg=(id,text,type='')=>{$(id).textContent=text;$(id).className=`message ${type}`};
async function loadCustomers(){const d=await api('/auth/customers');customers=d.data;renderCustomerSelectors();renderCustomersManagement()}
function customerMatches(customer,query){const value=String(query||'').trim().toLocaleLowerCase('ar');return!value||String(customer.name||'').toLocaleLowerCase('ar').includes(value)}
function renderCustomerSelectors(){const manualQuery=$('manualCustomerSearch')?.value||'',activeCustomers=customers.filter(c=>c.active!==false&&customerMatches(c,manualQuery)),previousManual=$('manualCustomer').value,manualOptions=activeCustomers.map(c=>`<option value="${c.id}">${safe(c.name)} — ${safe(c.phone)}</option>`).join(''),notificationQuery=$('notificationCustomerSearch')?.value||'',notificationCustomers=customers.filter(c=>customerMatches(c,notificationQuery)),previousNotification=$('notificationCustomer')?.value||'';$('manualCustomer').innerHTML='<option value="">اختر زبوناً</option>'+manualOptions+'<option value="__walk_in__">زبون لمرة واحدة (بدون حساب)</option>';if([...$('manualCustomer').options].some(option=>option.value===previousManual))$('manualCustomer').value=previousManual;$('notificationCustomer').innerHTML='<option value="">اختر زبوناً</option><option value="__all__">📣 جميع الزبائن، النشطون وغير النشطين</option>'+notificationCustomers.map(c=>`<option value="${c.id}">${safe(c.name)} — ${safe(c.phone)}${c.active===false?' — غير نشط':''}</option>`).join('');if([...$('notificationCustomer').options].some(option=>option.value===previousNotification))$('notificationCustomer').value=previousNotification;updateManualCustomerFields()}
function updateManualCustomerFields(){const oneOff=$('manualCustomer').value==='__walk_in__';$('manualOneOffFields').classList.toggle('hidden',!oneOff);$('manualCustomerName').required=oneOff;$('manualCustomerPhone').required=oneOff}
function renderCustomersManagement(){const query=$('manageCustomerSearch')?.value||'',filtered=customers.filter(c=>customerMatches(c,query)),select=$('manageCustomerSelect'),previous=select.value;select.innerHTML='<option value="">اختر زبوناً</option>'+filtered.map(c=>`<option value="${safe(c.id)}">${safe(c.name)}${c.active===false?' — محظور':''}</option>`).join('');if(filtered.some(c=>String(c.id)===previous))select.value=previous;const customer=customers.find(c=>String(c.id)===select.value);if(!customer){$('customersManagement').innerHTML='';return}$('customersManagement').innerHTML=`<article class="customer-management-item ${customer.active===false?'is-blocked':''}"><div class="customer-management-summary"><div><strong>${safe(customer.name)}</strong><span>${safe(customer.phone)} · ${customer.active===false?'محظور':'نشط'}</span></div></div><div class="customer-management-fields"><label>اسم المستخدم<input id="customer-username-${customer.id}" value="${safe(customer.username)}" autocomplete="off"></label><label>رقم الهاتف<input id="customer-phone-${customer.id}" type="tel" inputmode="numeric" maxlength="10" value="${safe(customer.phone)}" autocomplete="tel"></label></div><div class="customer-management-actions"><button type="button" onclick="updateCustomerDetails('${customer.id}')">حفظ</button><button type="button" class="secondary" onclick="toggleCustomerStatus('${customer.id}',${customer.active===false})">${customer.active===false?'إلغاء الحظر':'حظر'}</button><button type="button" class="danger" onclick="deleteCustomer('${customer.id}')">حذف</button></div><div class="customer-password-reset"><label>كلمة مرور جديدة<input id="customer-password-${customer.id}" type="password" minlength="6" autocomplete="new-password" placeholder="اتركها فارغة لعدم التغيير"></label><div class="customer-password-actions"><button type="button" class="secondary compact" onclick="toggleCustomerPasswordVisibility('${customer.id}',this)">إظهار</button><button type="button" onclick="resetCustomerPassword('${customer.id}')">تغيير كلمة المرور</button></div></div></article>`}
async function updateCustomerDetails(id){try{await api('/auth/customers/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:$('customer-username-'+id).value,phone:$('customer-phone-'+id).value})});await loadCustomers();$('manageCustomerSelect').value=id;renderCustomersManagement();msg('manageCustomerMessage','تم حفظ بيانات الزبون','success')}catch(e){msg('manageCustomerMessage',e.message,'error')}}
async function resetCustomerPassword(id){const input=$('customer-password-'+id),password=input.value;if(password.length<6)return msg('manageCustomerMessage','كلمة المرور الجديدة يجب أن تحتوي على 6 أحرف على الأقل','error');try{await api('/auth/customers/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});input.value='';msg('manageCustomerMessage','تم تغيير كلمة المرور','success')}catch(e){msg('manageCustomerMessage',e.message,'error')}}
function toggleCustomerPasswordVisibility(id,button){const input=$('customer-password-'+id),visible=input.type==='password';input.type=visible?'text':'password';button.textContent=visible?'إخفاء':'إظهار';button.setAttribute('aria-pressed',String(visible))}
async function toggleCustomerStatus(id,activate){const customer=customers.find(c=>String(c.id)===id),action=activate?'إلغاء حظر':'حظر';if(!confirm(`${action} حساب ${customer?.name||''}؟`))return;try{await api(`/auth/customers/${id}/status`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({active:activate})});await loadCustomers();$('manageCustomerSelect').value=id;renderCustomersManagement();msg('manageCustomerMessage',activate?'تم إلغاء حظر الحساب':'تم حظر الحساب','success')}catch(e){msg('manageCustomerMessage',e.message,'error')}}
async function deleteCustomer(id){const customer=customers.find(c=>String(c.id)===id);if(!confirm(`حذف حساب ${customer?.name||''} نهائياً؟ سيتم الاحتفاظ بالمواعيد السابقة كسجل، لكن لا يمكن التراجع عن حذف الحساب.`))return;try{await api('/auth/customers/'+id,{method:'DELETE'});$('manageCustomerSelect').value='';await loadCustomers();msg('manageCustomerMessage','تم حذف الحساب','success')}catch(e){msg('manageCustomerMessage',e.message,'error')}}
async function createCustomer(){try{await api('/auth/customers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({birthDate:$('customerBirth').value,name:$('customerName').value,phone:$('customerPhone').value,username:$('customerUsername').value,password:$('customerPassword').value})});msg('customerMessage','تم إنشاء الحساب بنجاح','success');['customerBirth','customerName','customerPhone','customerUsername','customerPassword'].forEach(id=>$(id).value='');await loadCustomers()}catch(e){msg('customerMessage',e.message,'error')}}
async function loadServices(){services=await api('/services');const options='<option value="">اختر خدمة</option>'+services.map(s=>`<option value="${safe(s.name)}">${safe(s.name)} — ${s.duration} دقيقة</option>`).join('');$('manualService').innerHTML=options;$('services').innerHTML=services.map(s=>`<div class="appointment row-between service-management-item"><span>${safe(s.name)} — ₪${s.price}، ${s.duration} دقيقة</span><div class="service-management-actions"><button type="button" class="secondary compact" onclick="editService('${s._id}')">تعديل</button><button type="button" class="danger compact" onclick="deleteService('${s._id}')">حذف</button></div></div>`).join('');if(appointments.length){renderAppointments();decorateAllAppointmentDates()}}
async function addService(){const payload={name:$('serviceName').value.trim(),price:Number($('servicePrice').value),duration:Number($('serviceDuration').value)};try{if(editingServiceId){await api('/services/'+editingServiceId,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});msg('serviceMessage','تم تحديث الخدمة','success')}else{await api('/services',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});msg('serviceMessage','تمت إضافة الخدمة','success')}cancelServiceEdit();await loadServices()}catch(e){msg('serviceMessage',e.message,'error')}}
function editService(id){const service=services.find(item=>item._id===id);if(!service)return;editingServiceId=id;$('serviceName').value=service.name;$('servicePrice').value=service.price;$('serviceDuration').value=service.duration;$('addService').textContent='حفظ التعديل';$('cancelServiceEdit').classList.remove('hidden');$('serviceName').scrollIntoView({behavior:'smooth',block:'center'});$('serviceName').focus()}
function cancelServiceEdit(){editingServiceId='';$('serviceName').value='';$('servicePrice').value='';$('serviceDuration').value='';$('addService').textContent='إضافة خدمة';$('cancelServiceEdit').classList.add('hidden')}
async function deleteService(id){if(confirm('هل تريد حذف الخدمة؟')){try{await api('/services/'+id,{method:'DELETE'});if(editingServiceId===id)cancelServiceEdit();await loadServices();msg('serviceMessage','تم حذف الخدمة','success')}catch(e){msg('serviceMessage',e.message,'error')}}}
async function loadSlots(){const date=$('manualDate').value,service=$('manualService').value;if(!date||!service)return;const d=await api(`/appointments/available/${date}?service=${encodeURIComponent(service)}`);$('manualTime').innerHTML='<option value="">اختر ساعة</option>'+d.availableSlots.map(t=>`<option>${t}</option>`).join('');$('manualTime').disabled=!d.availableSlots.length}
async function createAppointment(){const oneOff=$('manualCustomer').value==='__walk_in__',customerId=$('manualCustomer').value,name=$('manualCustomerName').value.trim(),phone=$('manualCustomerPhone').value.replace(/\D/g,'');if(oneOff&&name.length<2)return msg('manualMessage','يرجى إدخال اسم العميل','error');if(oneOff&&!/^05\d{8}$/.test(phone))return msg('manualMessage','يرجى إدخال رقم هاتف صحيح بصيغة 05XXXXXXXX','error');if(!oneOff&&!customerId)return msg('manualMessage','يرجى اختيار العميل','error');try{const result=await api('/appointments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({oneOff,customerId:oneOff?'':customerId,customerName:name,customerPhone:phone,service:$('manualService').value,date:$('manualDate').value,time:$('manualTime').value})});msg('manualMessage','تم إنشاء الموعد','success');await loadAppointments();if(result.data?.customerPhone)offerWhatsAppReminder(result.data,{},true);if(oneOff){$('manualCustomer').value='';$('manualCustomerName').value='';$('manualCustomerPhone').value='';updateManualCustomerFields()}}catch(e){msg('manualMessage',e.message,'error')}}
const statusOptions=a=>['pending','confirmed','cancelled','completed','no-show'].map(s=>`<option value="${s}" ${a.status===s?'selected':''}>${statusLabel(s)}</option>`).join('');
function getTodayInJerusalem(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
let customerFollowupSelectedId='';
function customerFollowupData(){
 const phoneKey=value=>String(value||'').replace(/\D/g,'');
 const byId=new Map(),byPhone=new Map();
 appointments.filter(item=>item.status!=='cancelled').forEach(item=>{
  const id=String(item.customer?._id||item.customer||''),phone=phoneKey(item.customerPhone);
  const isLater=(previous)=>!previous||new Date(item.date)>new Date(previous.date)||(new Date(item.date).getTime()===new Date(previous.date).getTime()&&String(item.time||'')>String(previous.time||''));
  if(id&&isLater(byId.get(id)))byId.set(id,item);
  if(phone&&isLater(byPhone.get(phone)))byPhone.set(phone,item);
 });
 const today=getTodayInJerusalem(),todayMs=Date.parse(`${today}T00:00:00Z`);
 return customers.map(customer=>{
  const customerId=String(customer.id||customer._id||''),phone=phoneKey(customer.phone);
  let last=byId.get(customerId)||null;const phoneLast=phone?byPhone.get(phone):null;
  if(phoneLast&&(!last||new Date(phoneLast.date)>new Date(last.date)||(new Date(phoneLast.date).getTime()===new Date(last.date).getTime()&&String(phoneLast.time||'')>String(last.time||''))))last=phoneLast;
  const date=last?new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(last.date)):'';
  const daysAgo=date?Math.floor((todayMs-Date.parse(`${date}T00:00:00Z`))/86400000):null;
  const future=Boolean(last&&new Date(last.date).getTime()>Date.now());
  const color=future?'' : daysAgo===null||daysAgo>21?'red':daysAgo>14?'orange':daysAgo>7?'yellow':'green';
  return{...customer,id:customerId,last,date,daysAgo,future,color};
 }).sort((a,b)=>{
  if(!a.date&&!b.date)return String(a.name||'').localeCompare(String(b.name||''),'ar');
  if(!a.date)return-1;if(!b.date)return 1;
  return a.date.localeCompare(b.date)||String(a.last?.time||'').localeCompare(String(b.last?.time||''))||String(a.name||'').localeCompare(String(b.name||''),'ar');
 });
}
function customerFollowupDateLabel(customer){
 if(!customer.last)return'لم يسبق له حجز موعد';
 const date=new Intl.DateTimeFormat('ar',{timeZone:'Asia/Jerusalem',day:'numeric',month:'short',year:'numeric'}).format(new Date(customer.last.date));
 if(customer.future)return`الموعد القادم: ${date} · ${String(customer.last.time||'')}`;
 const relative=customer.daysAgo===0?'اليوم':customer.daysAgo===1?'منذ يوم واحد':`منذ ${customer.daysAgo} أيام`;
 return`آخر موعد: ${date} · ${relative}`;
}
function customerFollowupWhatsAppUrl(customer){
 const phone=String(customer.phone||'').replace(/\D/g,'').replace(/^0/,'972');if(!phone)return'';
 const text=`مرحباً ${customer.name||''} 👋\nاشتقنا لك في Fadila Barber 💈\nهل ترغب في حجز موعد جديد؟`;
 return`https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
function renderCustomerFollowup(){
 const query=String($('customerFollowupSearch')?.value||'').trim().toLocaleLowerCase('ar'),all=customerFollowupData();
 const overdue=all.filter(customer=>customer.color&&customer.color!=='green'&&!customer.future).length;
 $('overviewCustomerFollowupCount').textContent=String(overdue);
 const filtered=all.filter(customer=>!query||String(customer.name||'').toLocaleLowerCase('ar').includes(query));
 if(customerFollowupSelectedId&&!filtered.some(customer=>customer.id===customerFollowupSelectedId))customerFollowupSelectedId='';
 const list=$('customerFollowupList'),selectedBox=$('customerFollowupSelected');if(!list||!selectedBox)return;
 $('customerFollowupSummary').textContent=`${all.length} عميل · ${overdue} بحاجة إلى متابعة`;
 list.innerHTML=filtered.length?filtered.map(customer=>{
  const dot=customer.color?`<i class="customer-followup-dot is-${customer.color}" aria-label="${customer.color}"></i>`:'<i class="customer-followup-dot is-future" aria-label="موعد قادم"></i>';
  const whatsapp=customerFollowupWhatsAppUrl(customer);
  return`<article class="customer-followup-row ${customer.id===customerFollowupSelectedId?'is-selected':''}"><button type="button" class="customer-followup-pick" data-followup-customer="${safe(customer.id)}">${dot}<span class="customer-followup-person"><strong>${safe(customer.name)}</strong><small dir="ltr">${safe(customer.phone)}</small><small class="customer-followup-last">${safe(customerFollowupDateLabel(customer))}</small></span></button>${whatsapp?`<a class="customer-followup-whatsapp" href="${safe(whatsapp)}" target="_blank" rel="noopener noreferrer" aria-label="إرسال رسالة WhatsApp إلى ${safe(customer.name)}">واتساب</a>`:''}</article>`
 }).join(''):'<p class="customer-followup-empty">لا يوجد عملاء بهذا الاسم.</p>';
 const selected=filtered.find(customer=>customer.id===customerFollowupSelectedId);
 if(selected){const whatsapp=customerFollowupWhatsAppUrl(selected);selectedBox.classList.remove('hidden');selectedBox.innerHTML=`<i class="customer-followup-dot is-${selected.color||'future'}"></i><div><strong>${safe(selected.name)}</strong><small>${safe(customerFollowupDateLabel(selected))}</small></div>${whatsapp?`<a class="customer-followup-whatsapp" href="${safe(whatsapp)}" target="_blank" rel="noopener noreferrer">إرسال رسالة WhatsApp</a>`:''}`}
 else{selectedBox.classList.add('hidden');selectedBox.replaceChildren()}
}
function setupCustomerFollowupPanel(){
 $('customerFollowupSearch').addEventListener('input',()=>{customerFollowupSelectedId='';renderCustomerFollowup()});
 $('customerFollowupList').addEventListener('click',event=>{const button=event.target.closest('[data-followup-customer]');if(!button)return;customerFollowupSelectedId=button.dataset.followupCustomer;renderCustomerFollowup()});
 $('closeCustomerFollowup').addEventListener('click',closeCustomerFollowupModal);
 $('customerFollowupModal').addEventListener('click',event=>{if(event.target===$('customerFollowupModal'))closeCustomerFollowupModal()});
}
function openCustomerFollowupModal(){$('customerFollowupSearch').value='';customerFollowupSelectedId='';renderCustomerFollowup();$('customerFollowupModal').classList.remove('hidden');$('customerFollowupSearch').focus({preventScroll:true})}
function closeCustomerFollowupModal(){$('customerFollowupModal').classList.add('hidden')}

function renderOwnerOverview(){
 const today=getTodayInJerusalem(),todayLabel=new Intl.DateTimeFormat('ar',{timeZone:'Asia/Jerusalem',weekday:'long',day:'numeric',month:'long'}).format(new Date());
 $('ownerOverviewDate').textContent=todayLabel;
 $('overviewTodayCount').textContent=String(appointments.filter(item=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(item.date))===today&&item.status!=='cancelled').length);
 renderCustomerFollowup();
 $('overviewUnreadCount').textContent=String(ownerMessages.filter(item=>!item.readAt).length);
 $('overviewFeedbackCount').textContent=String(ownerFeedback.length);
 const currentTime=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
 const upcoming=appointments.filter(item=>{
  if(!['pending','confirmed'].includes(item.status))return false;
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(item.date));
  return day>today||(day===today&&String(item.time||'')>=currentTime);
 }).sort((a,b)=>{
  const aDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(a.date)),bDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(b.date));
  return aDay.localeCompare(bDay)||String(a.time||'').localeCompare(String(b.time||''));
 });
 const next=upcoming[0];
 $('overviewNextName').textContent=next?String(next.customerName||'زبون'): 'لا يوجد موعد قادم';
 $('overviewNextService').textContent=next?String(next.service||''):'';
 if(next&&Debts.badge(Debts.accountKey(next)))$('overviewNextName').insertAdjacentHTML('beforeend',Debts.badge(Debts.accountKey(next)));
 $('overviewNextTime').textContent=next?new Intl.DateTimeFormat('ar',{timeZone:'Asia/Jerusalem',day:'numeric',month:'short'}).format(new Date(next.date))+' · '+String(next.time||''):'';
}
function renderBusinessSummary(){
  const selected=$('revenueMonthPicker').value||getTodayInJerusalem().slice(0,7);
  if(!Debts.ready()){
    $('debtReceipts').textContent='تعذّر تحميل سجل الديون. حدّث الصفحة لعرض الإيرادات.';
    $('summaryMonthRevenue').textContent=$('summaryMonthBookings').textContent='—';
    $('dailyRevenueList').replaceChildren();return;
  }
  const [year,month]=selected.split('-').map(Number),length=new Date(Date.UTC(year,month,0)).getUTCDate();
  const daily=new Map();
  for(let i=1;i<=length;i++) daily.set(selected+'-'+String(i).padStart(2,'0'),{count:0,revenue:0,paid:0});
  for(const a of appointments){
    if(!['confirmed','completed'].includes(a.status))continue;
    const visitDay=appointmentDateString(a),legacy=visitDay<'2026-12-17';
    if(!legacy&&(a.status!=='completed'||!a.customerArrivedAt))continue;
    const row=daily.get(visitDay);
    if(!row)continue;
    row.count++;
    if(legacy&&!Debts.linked(a._id))row.revenue+=Math.round(100*Number(a.price??services.find(s=>s.name===a.service)?.price??0));
  }
  const receipts=Debts.revenue(daily);
  const days=[...daily.values()];
  $('summaryMonthBookings').textContent=days.reduce((n,d)=>n+d.count,0);
  $('summaryMonthRevenue').textContent=Debts.price(days.reduce((n,d)=>n+d.revenue,0));
  $('debtReceipts').textContent='منها دفعات مسجلة: '+Debts.price(receipts);
  $('revenuePeriodLabel').textContent='الفترة: 1 – '+length+' '+new Date(selected+'-01T12:00:00Z').toLocaleDateString('ar',{month:'long',year:'numeric',timeZone:'Asia/Jerusalem'});
  $('dailyRevenueList').innerHTML=[...daily].map(([date,row])=>{
    const label=new Date(date+'T12:00:00Z').toLocaleDateString('ar',{weekday:'long',day:'numeric',month:'short',timeZone:'Asia/Jerusalem'});
    return '<div class="owner-daily-revenue-row"><span>'+label+'</span><small>'+row.count+' مواعيد'+(row.paid?'<br>منها دفعات: '+Debts.price(row.paid):'')+'</small><strong>'+Debts.price(row.revenue)+'</strong></div>';
  }).join('');
}
async function loadWaitlist(){try{const data=await api('/appointments/waitlist'),entries=data.data;const list=$('ownerWaitlistList');list.innerHTML=entries.length?entries.map(item=>{const customer=customers.find(c=>String(c.id)===String(item.customer));return`<article class="appointment waitlist-entry"><div><strong>${safe(item.customerName)}</strong><p>${safe(item.service)} · ${new Date(`${item.date}T12:00:00`).toLocaleDateString('ar',{timeZone:'Asia/Jerusalem'})}</p><small>${item.notifiedAt?'تم إبلاغه بتوفر موعد':'بانتظار توفر موعد'}</small>${customer?.phone?`<small dir="ltr">${safe(customer.phone)}</small>`:''}</div><button type="button" class="danger compact" data-waitlist-remove="${safe(item._id)}">إزالة</button></article>`}).join(''):'<p class="muted">لا يوجد عملاء في قائمة الانتظار.</p>'}catch(error){$('ownerWaitlistList').innerHTML=`<p class="message error">${safe(error.message)}</p>`}}
async function removeWaitlistEntry(id){try{await api('/appointments/waitlist/'+id,{method:'DELETE'});await loadWaitlist()}catch(error){alert(error.message)}}
async function loadAppointments(){const d=await api('/appointments');appointments=d.data;renderAppointments();decorateAllAppointmentDates();renderOneOffReminders();renderCustomersManagement();renderOwnerOverview()}
function oneOffReminderUrl(appointment){const phone=String(appointment.customerPhone||'').replace(/\D/g,'').replace(/^0/,'972');if(!phone)return'';const date=new Intl.DateTimeFormat('ar',{timeZone:'Asia/Jerusalem',day:'numeric',month:'long'}).format(new Date(appointment.date));const text=`مرحباً ${appointment.customerName} 👋\nتذكير بموعدك اليوم في Fadila Barber 💈\nالخدمة: ${appointment.service}\nالتاريخ: ${date}\nالساعة: ${appointment.time}\nننتظرك بكل سرور 😊`;return`https://wa.me/${phone}?text=${encodeURIComponent(text)}`}
function renderOneOffReminders(){const today=getTodayInJerusalem(),now=Date.now(),reminders=appointments.filter(a=>!a.customer&&a.customerPhone&&['pending','confirmed'].includes(a.status)&&new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(a.date))===today&&new Date(a.date).getTime()>now).sort((a,b)=>new Date(a.date)-new Date(b.date));const list=$('oneOffReminders'),summary=$('oneOffReminderSummary');summary.textContent=reminders.length?`${reminders.length} موعد قادم اليوم لزبائن لمرة واحدة. افتح الرسالة وأرسلها من WhatsApp.`:'لا توجد مواعيد قادمة لزبائن لمرة واحدة اليوم';list.innerHTML=reminders.map(a=>{const url=oneOffReminderUrl(a);return`<article class="appointment compact-appointment ${safe(a.status)} one-off-reminder-item"><div class="appointment-summary"><time datetime="${safe(a.date)}">${safe(a.time)}</time><div class="appointment-summary-text"><strong>${safe(a.customerName)}</strong>${Debts.badge(Debts.accountKey(a))}<span>${safe(a.service)}</span></div><a class="secondary compact one-off-reminder-button" href="${safe(url)}" target="_blank" rel="noopener noreferrer">فتح رسالة WhatsApp</a></div></article>`}).join('')}
function renderAppointments(){const date=$('filterDate').value;const list=appointments.filter(a=>(appointmentStatusFilter!=='pending'||a.status==='pending')&&(!date||new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(a.date))===date));$('appointments').innerHTML=list.length?list.map(a=>{const appointmentDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(a.date)),serviceOptions=(services.some(s=>s.name===a.service)?'':`<option value="${safe(a.service)}" selected>${safe(a.service)}</option>`)+services.map(s=>`<option value="${safe(s.name)}" ${s.name===a.service?'selected':''}>${safe(s.name)} — ${s.duration} دقيقة</option>`).join('');return`<article class="appointment compact-appointment ${a.status}" id="appointment-${a._id}"><div class="appointment-summary"><time>${safe(a.time)}</time><div class="appointment-summary-text"><strong>${safe(a.customerName)}</strong>${Debts.badge(Debts.accountKey(a))}<span>${safe(a.service)}</span></div><span class="appointment-status">${safe(statusLabel(a.status))}</span><button class="secondary appointment-edit-toggle" type="button" onclick="toggleAppointmentEditor('${a._id}',this)" aria-expanded="false">تعديل</button></div>${a.notes?`<div class="appointment-customer-note"><strong>ملاحظة من العميل</strong><p>${safe(a.notes)}</p></div>`:'' }<div class="appointment-editor hidden" id="editor-${a._id}"><div class="appointment-schedule-edit"><div class="grid-two appointment-date-time owner-date-time-pair"><label>التاريخ<input id="date-${a._id}" type="date" value="${appointmentDate}"></label><label>الساعة<input id="time-${a._id}" type="time" value="${safe(a.time)}"></label></div><label class="appointment-service-field">نوع الخدمة<select id="service-${a._id}">${serviceOptions}</select></label><label class="appointment-status-field">الحالة<select id="status-${a._id}">${statusOptions(a)}</select></label><label class="appointment-notes-field">ملاحظة العميل<textarea id="notes-${a._id}" maxlength="500" rows="2">${safe(a.notes||'')}</textarea></label></div><div class="appointment-actions"><button onclick="updateAppointment('${a._id}')">حفظ التعديل</button><button class="danger" onclick="deleteAppointment('${a._id}')">حذف الموعد</button></div></div></article>`}).join(''):'<p class="muted">لا توجد مواعيد</p>'}
function updateAppointmentFilterControls(){const pending=appointmentStatusFilter==='pending';$('showAllAppointments').textContent=pending||$('filterDate').value?'عرض كل المواعيد':'عرض مواعيد اليوم';$('timelineEditorButton').disabled=!$('filterDate').value;const status=$('appointmentFilterStatus');if(status){status.textContent=pending?'عرض طلبات بانتظار التأكيد':'';status.classList.toggle('hidden',!pending)}}
function decorateAllAppointmentDates(){appointments.forEach(a=>{const card=$('appointment-'+a._id),detail=card?.querySelector('.appointment-summary-text span');if(!$('filterDate').value&&detail)detail.textContent+=` · ${new Date(a.date).toLocaleDateString('ar',{timeZone:'Asia/Jerusalem'})}`;if(card&&a.changeRequest?.status==='pending'&&!card.querySelector('.owner-change-request'))card.querySelector('.appointment-summary').insertAdjacentHTML('afterend',`<div class="owner-change-request"><strong>طلب تعديل من الزبون</strong><p><b>الخدمة:</b> ${safe(a.changeRequest.requestedService||'غير محددة')} · <b>التاريخ:</b> ${safe(a.changeRequest.requestedDate||'غير محدد')} · <b>الساعة:</b> ${safe(a.changeRequest.requestedTime||'غير محددة')}</p>${a.changeRequest.text?`<p>${safe(a.changeRequest.text)}</p>`:''}<div class="change-request-actions"><button type="button" onclick="resolveChangeRequest('${a._id}','approved')">موافقة وتحديث</button><button type="button" class="danger" onclick="resolveChangeRequest('${a._id}','rejected')">رفض</button><button type="button" class="secondary" onclick="openPartialChangeEdit('${a._id}')">تعديل جزئي</button></div></div>`)})}
function toggleAllAppointments(){if(appointmentStatusFilter==='pending'){appointmentStatusFilter='all';$('filterDate').value=''}else if($('filterDate').value)$('filterDate').value='';else $('filterDate').value=getTodayInJerusalem();updateAppointmentFilterControls();renderAppointments();decorateAllAppointmentDates()}
function statusLabel(status){return({pending:'بانتظار الموافقة',confirmed:'مؤكد',cancelled:'ملغي',completed:'مكتمل','no-show':'لم يحضر'})[status]||status}
function toggleAppointmentEditor(id,button){const editor=$('editor-'+id),open=editor.classList.contains('hidden');editor.classList.toggle('hidden',!open);button.textContent=open?'إغلاق':'تعديل';button.setAttribute('aria-expanded',String(open))}
function whatsappReminderUrl(appointment,changes={},newAppointment=false){if(!appointment?.customerPhone)return'';const phone=String(appointment.customerPhone).replace(/\D/g,'').replace(/^0/,'972'),service=changes.service||appointment.service,dateValue=changes.date||new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(appointment.date)),time=changes.time||appointment.time,date=new Date(`${dateValue}T12:00:00`).toLocaleDateString('ar');const intro=newAppointment?'نؤكد لك موعدك في Fadila Barber 💈':'نذكّرك بموعدك المحدّث في Fadila Barber 💈',reminder=`مرحباً ${appointment.customerName} 👋\n${intro}\nالخدمة: ${service}\nالتاريخ: ${date}\nالساعة: ${time}\nننتظرك بكل سرور 😊`;return`https://wa.me/${phone}?text=${encodeURIComponent(reminder)}`}
function offerWhatsAppReminder(appointment,changes={},newAppointment=false){const url=whatsappReminderUrl(appointment,changes,newAppointment),question=newAppointment?'تم إنشاء الموعد. هل تريد فتح واتساب برسالة تأكيد جاهزة للعميل؟':'تم إرسال إشعار للزبون عبر التطبيق. هل تريد أيضاً إرسال تذكير عبر واتساب؟';if(url&&confirm(question))location.href=url}
function chooseCustomerNotification(count=1){
  const dialog=$('notifyChoice');
  if(dialog.open)return Promise.resolve(null);
  $('notifyTitle').textContent=count===1?'هل تريد إشعار العميل بالتعديل؟':'هل تريد إشعار العملاء بالتعديلات؟';
  $('notifyDescription').textContent=(count>1?'ينطبق اختيارك على كل المواعيد المعدّلة ('+count+'). ':'')+
    'عند الحفظ بدون إشعار، ستظهر تفاصيل الموعد الجديدة بدون رسالة داخل التطبيق أو تنبيه على الهاتف.';
  dialog.returnValue='cancel';
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>{
      resolve(dialog.returnValue==='send'?true:dialog.returnValue==='silent'?false:null);
    },{once:true});
    dialog.showModal();
  });
}
async function updateAppointment(id){const appointment=appointments.find(item=>item._id===id),changes={service:$('service-'+id).value,date:$('date-'+id).value,time:$('time-'+id).value,status:$('status-'+id).value,notes:$('notes-'+id).value};
if(changes.status==='completed' && appointment.rewardIds?.length && !appointment.clubSettled){
  if(!confirm('تأكيد إنجاز الخدمة واستخدام المكافأة؟ السعر النهائي ₪'+appointment.price))return;
  changes.redeem=true;
}
changes.notifyCustomer=await chooseCustomerNotification();
if(changes.notifyCustomer===null)return;
try{await api('/appointments/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(changes)});delete timelinePendingChanges[id];await loadAppointments();await loadOwnerMessages();if(changes.notifyCustomer)offerWhatsAppReminder(appointment,changes)}catch(e){alert(e.message)}}
async function deleteAppointment(id){const a=appointments.find(x=>x._id===id);if(!a||!confirm(`هل تريد حذف موعد ${a.customerName}؟ سيتلقى الزبون إشعار إلغاء.`))return;try{await api('/appointments/'+id,{method:'DELETE'});await loadAppointments()}catch(e){alert(e.message)}}
async function resolveChangeRequest(id,decision){const appointment=appointments.find(item=>item._id===id),isCancel=appointment?.changeRequest?.action==='cancel',label=decision==='approved'?(isCancel?'تأكيد إلغاء الموعد':'الموافقة وتحديث الموعد'):(isCancel?'رفض الإلغاء':'الرفض'),changes=decision==='approved'?{service:appointment?.changeRequest?.requestedService,date:appointment?.changeRequest?.requestedDate,time:appointment?.changeRequest?.requestedTime}:{};if(!confirm(`تأكيد ${label}؟`))return;try{await api(`/appointments/${id}/change-request`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision})});await loadAppointments();await loadOwnerMessages();if(decision==='approved'&&appointment?.changeRequest?.action!=='cancel')offerWhatsAppReminder(appointment,changes)}catch(e){alert(e.message);if(e.requiresManualEdit)openPartialChangeEdit(id)}}
function openMessageAppointmentEditor(id,messageId,forceOpen=false){const appointment=appointments.find(item=>item._id===id),editor=$('message-appointment-editor-'+messageId);if(!appointment||!editor)return alert('لم يتم العثور على الموعد');if(!forceOpen&&!editor.classList.contains('hidden')){editor.classList.add('hidden');return}const hasPendingChange=appointment.changeRequest?.status==='pending',service=hasPendingChange&&appointment.changeRequest.requestedService?appointment.changeRequest.requestedService:appointment.service,date=hasPendingChange&&appointment.changeRequest.requestedDate?appointment.changeRequest.requestedDate:appointmentDateString(appointment),time=hasPendingChange&&appointment.changeRequest.requestedTime?appointment.changeRequest.requestedTime:appointment.time,notes=appointment.notes||(hasPendingChange?appointment.changeRequest.text:'')||'',serviceOptions=(services.some(item=>item.name===service)?'':`<option value="${safe(service)}" selected>${safe(service)}</option>`)+services.map(item=>`<option value="${safe(item.name)}" ${item.name===service?'selected':''}>${safe(item.name)} — ${item.duration} دقيقة</option>`).join('');editor.innerHTML=`<div class="message-appointment-edit-grid"><div class="message-edit-schedule"><label>التاريخ<input id="message-edit-date-${messageId}" type="date" value="${safe(date)}"></label><label>الساعة<input id="message-edit-time-${messageId}" type="time" value="${safe(time)}"></label></div><label class="message-edit-full">نوع الخدمة<select id="message-edit-service-${messageId}">${serviceOptions}</select></label><label class="message-edit-full">الحالة<select id="message-edit-status-${messageId}">${statusOptions(appointment)}</select></label><label class="message-edit-full">ملاحظة<textarea id="message-edit-notes-${messageId}" maxlength="500" rows="3">${safe(notes)}</textarea></label></div><div class="message-appointment-edit-actions"><button type="button" onclick="saveMessageAppointmentEdit('${id}','${messageId}')">حفظ التعديل</button><button type="button" class="secondary" onclick="closeMessageAppointmentEditor('${messageId}')">إغلاق</button></div>`;editor.classList.remove('hidden')}
function closeMessageAppointmentEditor(messageId){$('message-appointment-editor-'+messageId)?.classList.add('hidden')}
async function saveMessageAppointmentEdit(id,messageId){const appointment=appointments.find(item=>item._id===id);if(!appointment)return alert('لم يتم العثور على الموعد');const changes={service:$('message-edit-service-'+messageId).value,date:$('message-edit-date-'+messageId).value,time:$('message-edit-time-'+messageId).value,status:$('message-edit-status-'+messageId).value,notes:$('message-edit-notes-'+messageId).value};try{await api('/appointments/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(changes)});await loadAppointments();await loadOwnerMessages();offerWhatsAppReminder(appointment,changes)}catch(error){alert(error.message)}}
function openPartialChangeEdit(id){const appointment=appointments.find(item=>item._id===id);if(!appointment)return alert('لم يتم العثور على الموعد');if(!$('ownerMessagesPanel').classList.contains('hidden')){const message=ownerMessages.find(item=>messageAppointmentId(item)===id);if(message){openMessageAppointmentEditor(id,message._id,true);return}}const requestedDate=appointment.changeRequest?.requestedDate||appointmentDateString(appointment);if($('filterDate').value!==requestedDate){$('filterDate').value=requestedDate;updateAppointmentFilterControls();renderAppointments();decorateAllAppointmentDates()}const card=$('appointment-'+id),toggle=card?.querySelector('.appointment-edit-toggle'),editor=$('editor-'+id),notes=$('notes-'+id);closeOwnerMessages();if(toggle&&editor?.classList.contains('hidden'))toggleAppointmentEditor(id,toggle);if(appointment.changeRequest?.status==='pending'){if(appointment.changeRequest.requestedDate)$('date-'+id).value=appointment.changeRequest.requestedDate;if(appointment.changeRequest.requestedTime)$('time-'+id).value=appointment.changeRequest.requestedTime;if(appointment.changeRequest.requestedService)$('service-'+id).value=appointment.changeRequest.requestedService;if(notes&&appointment.changeRequest.text&&!notes.value)notes.value=appointment.changeRequest.text}if(notes){notes.placeholder='اكتب للزبون تفاصيل التعديل الذي تقترحه';notes.focus()}card?.scrollIntoView({behavior:'smooth',block:'center'})}
const TIMELINE_START=7,TIMELINE_END=24,TIMELINE_PX_PER_HOUR=72;
function minutesFromTime(time){const [hours,minutes]=time.split(':').map(Number);return hours*60+minutes}
function timeFromMinutes(total){return`${String(Math.floor(total/60)).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`}
function appointmentDateString(a){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(a.date))}
function appointmentsForSelectedDate(){const date=$('filterDate').value;return appointments.flatMap(a=>{const pending=timelinePendingChanges[a._id]||{},appointmentDate=pending.date||appointmentDateString(a);return appointmentDate===date&&a.status!=='cancelled'?[{...a,...pending,date:appointmentDate}]:[]})}
function openTimeline(){const date=$('filterDate').value;if(!date)return alert('يرجى اختيار تاريخ');$('timelineDateLabel').textContent=new Date(`${date}T12:00:00`).toLocaleDateString('ar',{weekday:'long',day:'numeric',month:'long',year:'numeric'});renderTimeline();updateTimelinePendingMessage();$('timelineModal').classList.remove('hidden');document.body.classList.add('timeline-open');const first=appointmentsForSelectedDate().sort((a,b)=>a.time.localeCompare(b.time))[0];$('timelineScroll').scrollTop=first?Math.max(0,(minutesFromTime(first.time)-TIMELINE_START*60)/60*TIMELINE_PX_PER_HOUR-70):0}
function closeTimeline(){$('timelineModal').classList.add('hidden');closeMoveDatePanel();document.body.classList.remove('timeline-open')}
function renderTimeline(){const grid=$('timelineGrid'),height=(TIMELINE_END-TIMELINE_START)*TIMELINE_PX_PER_HOUR,totalTicks=(TIMELINE_END-TIMELINE_START)*12;grid.style.height=`${height}px`;const ticks=Array.from({length:totalTicks+1},(_,i)=>{const totalMinutes=TIMELINE_START*60+i*5,isHour=i%12===0,isQuarter=i%3===0,label=isHour?`${String(Math.floor(totalMinutes/60)).padStart(2,'0')}:00`:'';return`<div class="timeline-tick ${isHour?'hour':isQuarter?'quarter':'minor'}" style="top:${i*TIMELINE_PX_PER_HOUR/12}px">${label?`<span>${label}</span>`:''}</div>`}).join('');grid.innerHTML=ticks+appointmentsForSelectedDate().map(a=>{const start=minutesFromTime(a.time),itemHeight=Math.max(30,Number(a.duration||30)/60*TIMELINE_PX_PER_HOUR),top=Math.max(0,Math.min(height-itemHeight,(start-TIMELINE_START*60)/60*TIMELINE_PX_PER_HOUR)),pending=Boolean(timelinePendingChanges[a._id]);return`<div class="timeline-appointment ${a.status}${pending?' has-pending-change':''}" data-id="${a._id}" style="top:${top}px;height:${itemHeight}px"><div class="timeline-appointment-text"><strong>${safe(a.time)} · ${safe(a.customerName)}</strong><span>${safe(a.service)} · ${safe(a.duration)} دقيقة</span></div><div class="timeline-appointment-buttons"><button type="button" data-move-day-id="${a._id}">نقل ليوم آخر</button><button type="button" data-edit-id="${a._id}">تعديل</button></div><div class="timeline-resize-handle" role="separator" aria-label="اسحب لتغيير مدة الموعد"></div></div>`}).join('');grid.querySelectorAll('.timeline-appointment').forEach(enableTimelineDrag);grid.querySelectorAll('[data-move-day-id]').forEach(button=>button.addEventListener('click',event=>{event.stopPropagation();moveAppointmentToAnotherDay(button.dataset.moveDayId)}));grid.querySelectorAll('[data-edit-id]').forEach(button=>button.addEventListener('click',event=>{event.stopPropagation();closeTimeline();const id=button.dataset.editId,card=$('appointment-'+id),toggle=card?.querySelector('.appointment-edit-toggle');if(toggle&&$('editor-'+id).classList.contains('hidden'))toggleAppointmentEditor(id,toggle);card?.scrollIntoView({behavior:'smooth',block:'center'})}))}
function stageTimelineChange(id,updates){const appointment=appointments.find(item=>item._id===id);if(!appointment)return;const next={...(timelinePendingChanges[id]||{}),...updates},originalDate=appointmentDateString(appointment);if(next.date===originalDate)delete next.date;if(next.time===appointment.time)delete next.time;if(Number(next.duration)===Number(appointment.duration))delete next.duration;if(Object.keys(next).length)timelinePendingChanges[id]=next;else delete timelinePendingChanges[id];updateTimelinePendingMessage();renderTimeline()}
function updateTimelinePendingMessage(text=''){const count=Object.keys(timelinePendingChanges).length,button=$('applyTimelineChanges');$('timelineMessage').textContent=text||(count?`تم تعديل ${count} موعد. يمكنك متابعة التعديلات؛ احفظها عند الانتهاء.`: '');$('timelineMessage').className=count?'message success':'message';button.classList.toggle('hidden',!count);button.disabled=false}
function moveAppointmentToAnotherDay(id){const appointment=appointments.find(item=>item._id===id);if(!appointment)return;movingAppointmentId=id;const pending=timelinePendingChanges[id]||{};$('moveDateCustomer').textContent=`${appointment.customerName} · ${pending.time||appointment.time}`;$('moveDateInput').value=pending.date||$('filterDate').value;$('moveDateInput').min=getTodayInJerusalem();$('moveDatePanel').classList.remove('hidden');$('moveDateInput').focus()}
function closeMoveDatePanel(){movingAppointmentId='';$('moveDatePanel').classList.add('hidden')}
function confirmMoveDate(){const appointment=appointments.find(item=>item._id===movingAppointmentId),newDate=$('moveDateInput').value,currentDate=(timelinePendingChanges[movingAppointmentId]||{}).date||$('filterDate').value;if(!appointment||!newDate)return alert('يرجى اختيار تاريخ جديد');if(newDate===currentDate)return alert('يرجى اختيار يوم آخر');const id=movingAppointmentId,pending=timelinePendingChanges[id]||{};closeMoveDatePanel();stageTimelineChange(id,{...pending,date:newDate});updateTimelinePendingMessage(`تم تجهيز نقل موعد ${appointment.customerName}. اضغط حفظ التغييرات لاختيار طريقة الإشعار.`)}
function enableTimelineDrag(block){block.addEventListener('pointerdown',event=>{if(event.target.closest('button'))return;event.preventDefault();const resizing=Boolean(event.target.closest('.timeline-resize-handle')),startY=event.clientY,startValue=resizing?parseFloat(block.style.height):parseFloat(block.style.top),gridHeight=parseFloat($('timelineGrid').style.height),startTop=parseFloat(block.style.top),startHeight=parseFloat(block.style.height),snap=TIMELINE_PX_PER_HOUR/12;block.setPointerCapture(event.pointerId);block.classList.add('dragging');const move=moveEvent=>{const delta=moveEvent.clientY-startY;if(resizing){const maxHeight=Math.max(15,gridHeight-startTop),raw=Math.max(25,Math.min(maxHeight,startValue+delta)),height=Math.round(raw/snap)*snap;block.style.height=`${height}px`}else{const maxTop=gridHeight-startHeight,raw=Math.max(0,Math.min(maxTop,startValue+delta));block.style.top=`${Math.round(raw/snap)*snap}px`}};const finish=endEvent=>{block.removeEventListener('pointermove',move);block.removeEventListener('pointerup',finish);block.removeEventListener('pointercancel',finish);block.classList.remove('dragging');if(endEvent.type==='pointercancel'){renderTimeline();return}if(resizing){const duration=Math.max(25,Math.round(parseFloat(block.style.height)/snap)*5);stageTimelineChange(block.dataset.id,{duration})}else{const minutes=TIMELINE_START*60+Math.round(parseFloat(block.style.top)/snap)*5;stageTimelineChange(block.dataset.id,{time:timeFromMinutes(minutes)})}};block.addEventListener('pointermove',move);block.addEventListener('pointerup',finish);block.addEventListener('pointercancel',finish)})}
async function applyTimelineChanges(){
  const ids=Object.keys(timelinePendingChanges);
  const button=$('applyTimelineChanges');
  if(!ids.length||button.disabled)return;
  const notifyCustomer=await chooseCustomerNotification(ids.length);
  if(notifyCustomer===null)return;
  const reminders=[];
  const modal=$('timelineModal');
  updateTimelinePendingMessage('جارٍ حفظ التغييرات…');
  button.disabled=true;
  modal.inert=true;
  try{
    for(const id of ids){
      const appointment=appointments.find(item=>item._id===id);
      const change=timelinePendingChanges[id];
      if(!appointment||!change)throw new Error('تعذر العثور على الموعد');
      const changes={service:appointment.service,date:change.date||appointmentDateString(appointment),
        time:change.time||appointment.time,duration:Number(change.duration||appointment.duration),
        status:appointment.status,notes:appointment.notes||'',notifyCustomer};
      await api('/appointments/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(changes)});
      if(notifyCustomer)reminders.push({appointment,changes});
      delete timelinePendingChanges[id];
      await loadAppointments();
    }
    await loadOwnerMessages();
    updateTimelinePendingMessage(notifyCustomer?'✅ تم حفظ التغييرات مع الإشعار.':'✅ تم حفظ التغييرات بدون إشعار.');
  }catch(e){
    const saved=ids.filter(id=>!timelinePendingChanges[id]).length;
    updateTimelinePendingMessage('تم حفظ '+saved+' من '+ids.length+'. '+e.message);
    $('timelineMessage').className='message error';
  }finally{
    modal.inert=false;
    button.disabled=false;
    renderTimeline();
  }
  for(const item of reminders)offerWhatsAppReminder(item.appointment,item.changes);
}
const days={sunday:'الأحد',monday:'الإثنين',tuesday:'الثلاثاء',wednesday:'الأربعاء',thursday:'الخميس',friday:'الجمعة',saturday:'السبت'};
async function loadHours(){businessSettings=await api('/settings')||{workingHours:{},dateOverrides:[]};businessSettings.dateOverrides=businessSettings.dateOverrides||[];$('workingHours').innerHTML=Object.entries(days).map(([key,label])=>{const h=businessSettings.workingHours?.[key]||{};return`<div class="working-hours-row"><div class="working-hours-day"><strong>${label}</strong><label class="inline-check"><input id="${key}-enabled" type="checkbox" ${h.enabled?'checked':''}> مفتوح</label></div><div class="working-hours-times"><label class="working-hours-time-field">الفتح<input id="${key}-start" type="time" value="${h.start||''}"></label><label class="working-hours-time-field">الاغلاق<input id="${key}-end" type="time" value="${h.end||''}"></label></div></div>`}).join('');renderDateOverrides()}
function collectWorkingHours(){const workingHours={};for(const key of Object.keys(days))workingHours[key]={start:$(`${key}-start`).value,end:$(`${key}-end`).value,enabled:$(`${key}-enabled`).checked,breaks:businessSettings.workingHours?.[key]?.breaks||[]};return workingHours}
async function persistHours(messageText){businessSettings=await api('/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({workingHours:collectWorkingHours(),dateOverrides:businessSettings.dateOverrides||[]})});businessSettings.dateOverrides=businessSettings.dateOverrides||[];renderDateOverrides();if(messageText)msg('dateOverrideMessage',messageText,'success')}
async function saveHours(){await persistHours();alert('تم حفظ ساعات العمل')}
function dateOverrideStart(item){return item.startDate||item.date||''}
function dateOverrideEnd(item){return item.endDate||item.date||''}
function dateOverrideKey(item){return`${dateOverrideStart(item)}|${dateOverrideEnd(item)}`}
function startNewDateOverride(){editingDateOverrideKey='';$('overrideStartDate').value='';$('overrideEndDate').value='';$('overrideEndDate').min=$('overrideStartDate').value||getTodayInJerusalem();$('overrideStart').value='09:00';$('overrideEnd').value='19:00';$('overrideEnabled').checked=true}
function renderDateOverrides(){$('dateOverrides').innerHTML=businessSettings.dateOverrides.length?businessSettings.dateOverrides.slice().sort((a,b)=>dateOverrideStart(a).localeCompare(dateOverrideStart(b))).map(item=>{const start=dateOverrideStart(item),end=dateOverrideEnd(item),label=start===end?start:`${start} – ${end}`;return`<button type="button" class="date-override-item" onclick="editDateOverride('${start}','${end}')"><strong>${safe(label)}</strong><span>${item.enabled?`${safe(item.start)}–${safe(item.end)}`:'مغلق'}</span></button>`}).join(''):'<p class="muted">لا توجد تواريخ خاصة</p>'}
function editDateOverride(startDate,endDate=startDate){const item=businessSettings.dateOverrides.find(value=>dateOverrideStart(value)===startDate&&dateOverrideEnd(value)===endDate);if(!item)return;editingDateOverrideKey=dateOverrideKey(item);$('overrideStartDate').value=startDate;$('overrideEndDate').value=endDate;$('overrideStart').value=item.start||'09:00';$('overrideEnd').value=item.end||'19:00';$('overrideEnabled').checked=item.enabled!==false}
async function saveDateOverride(){const startDate=$('overrideStartDate').value,endDate=$('overrideEndDate').value;if(!startDate||!endDate)return msg('dateOverrideMessage','يرجى اختيار تاريخ البداية والنهاية','error');if(startDate>endDate)return msg('dateOverrideMessage','تاريخ النهاية يجب أن يكون بعد تاريخ البداية','error');const item=startDate===endDate?{date:startDate,start:$('overrideStart').value,end:$('overrideEnd').value,enabled:$('overrideEnabled').checked,breaks:[]}:{startDate,endDate,start:$('overrideStart').value,end:$('overrideEnd').value,enabled:$('overrideEnabled').checked,breaks:[]};let index=editingDateOverrideKey?businessSettings.dateOverrides.findIndex(value=>dateOverrideKey(value)===editingDateOverrideKey):businessSettings.dateOverrides.findIndex(value=>dateOverrideKey(value)===dateOverrideKey(item));const overlaps=startDate!==endDate&&businessSettings.dateOverrides.some((value,itemIndex)=>itemIndex!==index&&value.startDate&&value.endDate&&startDate<=value.endDate&&endDate>=value.startDate);if(overlaps)return msg('dateOverrideMessage','يتداخل هذا النطاق مع نطاق تواريخ محفوظ آخر','error');if(index>=0)businessSettings.dateOverrides[index]=item;else businessSettings.dateOverrides.push(item);editingDateOverrideKey=dateOverrideKey(item);try{await persistHours('تم حفظ ساعات الفترة المحددة')}catch(e){msg('dateOverrideMessage',e.message,'error')}}
async function removeDateOverride(){const key=editingDateOverrideKey||dateOverrideKey({startDate:$('overrideStartDate').value,endDate:$('overrideEndDate').value});const index=businessSettings.dateOverrides.findIndex(item=>dateOverrideKey(item)===key);if(index<0)return msg('dateOverrideMessage','اختر إعداداً محفوظاً لإزالته','error');businessSettings.dateOverrides.splice(index,1);startNewDateOverride();try{await persistHours('تمت إزالة الإعداد الخاص')}catch(e){msg('dateOverrideMessage',e.message,'error')}}
function b64(v){const p='='.repeat((4-v.length%4)%4),raw=atob((v+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from([...raw].map(c=>c.charCodeAt(0)))}
async function enablePush(){try{if(!window.isSecureContext)throw new Error('تتطلب الإشعارات اتصال HTTPS آمناً');if(!window.FadilaPwa?.isStandalone())throw new Error('يجب فتح Fadila من الأيقونة على الشاشة الرئيسية');if(!('serviceWorker'in navigator)||!('Notification'in window)||!('PushManager'in window))throw new Error('إصدار الجهاز أو المتصفح لا يدعم الإشعارات');const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error('يرجى السماح بالإشعارات من إعدادات الجهاز');const reg=await navigator.serviceWorker.ready,{publicKey}=await api('/push/public-key');if(!publicKey)throw new Error('لم يتم إعداد مفاتيح الإشعارات على الخادم بعد');let sub=await reg.pushManager.getSubscription();sub=sub||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64(publicKey)});await api('/push/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:sub})});$('notificationState').textContent='✅ الإشعارات مفعّلة';$('enableNotifications').classList.add('hidden')}catch(e){console.error('Push setup failed:',e);$('notificationState').textContent=e.message||'تعذر تفعيل الإشعارات على هذا الجهاز'}}
async function syncExistingOwnerPush(){if(existingPushSynced)return;try{if(!('serviceWorker'in navigator)||!('Notification'in window)||Notification.permission!=='granted')return;const reg=await navigator.serviceWorker.ready,subscription=await reg.pushManager.getSubscription();if(subscription)await api('/push/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription})});existingPushSynced=true}catch(e){console.error('Owner push account sync failed:',e)}}
async function logoutOwner(){try{if('serviceWorker'in navigator){const reg=await navigator.serviceWorker.ready,subscription=await reg.pushManager.getSubscription();if(subscription)await fetch(API+'/push/subscribe',{method:'DELETE',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({endpoint:subscription.endpoint}),keepalive:true})}}catch(e){console.error('Owner push logout cleanup failed:',e)}finally{localStorage.removeItem('token');location.href='index.html'}}
document.addEventListener('click',event=>{if(event.target.closest('#logout')){event.preventDefault();event.stopImmediatePropagation();logoutOwner()}},true);
function notificationDeliveryLabel(status){return({sent:'قُبل الإرسال إلى الأجهزة المسجلة',partial:'قُبل الإرسال لبعض أجهزة العميل فقط',failed:'فشل الإرسال إلى كل الأجهزة المسجلة','no-subscription':'لا يوجد اشتراك إشعارات مسجل'})[status]||'حالة غير معروفة'}
function renderNotificationCampaigns(campaigns){const container=$('notificationCampaignReports');if(!campaigns.length){container.innerHTML='<p class="muted">لا توجد رسائل مسجلة بعد.</p>';return}container.innerHTML=campaigns.map(campaign=>{const missed=campaign.recipients.filter(item=>item.status==='failed'||item.status==='no-subscription'),partial=campaign.recipients.filter(item=>item.status==='partial'),date=new Date(campaign.createdAt).toLocaleString('ar',{timeZone:'Asia/Jerusalem'}),audience=campaign.audience==='all'?'كل العملاء':'عميل واحد';const customerRows=items=>items.length?`<ul>${items.map(item=>`<li><strong>${safe(item.name)}</strong><span>${safe(item.phone)}</span><small>${notificationDeliveryLabel(item.status)}${item.active?'':' · حساب غير نشط'}</small></li>`).join('')}</ul>`:'<p class="muted">لا يوجد عملاء في هذه الفئة.</p>';return `<article class="notification-campaign-card"><header><div><strong>${safe(campaign.title)}</strong><time>${safe(date)}</time></div><span>${audience}</span></header><p class="notification-campaign-totals">${campaign.recipientCount} حسابات · قُبل الإرسال إلى ${campaign.sentDevices} جهازاً · فشل الإرسال إلى ${campaign.failedDevices} أجهزة</p><h4>لم يُرسل أو لا يوجد اشتراك</h4>${customerRows(missed)}${partial.length?`<h4>قُبل الإرسال جزئياً</h4>${customerRows(partial)}`:''}</article>`}).join('')}
async function loadNotificationCampaignReports(){const container=$('notificationCampaignReports');container.innerHTML='<p class="muted">جارٍ تحميل التقارير...</p>';try{const data=await api('/push/campaigns');renderNotificationCampaigns(data.data||[])}catch(error){container.innerHTML=`<p class="message error">${safe(error.message||'تعذر تحميل تقارير الإرسال')}</p>`}}
async function sendCustomerNotification(){try{const selected=$('notificationCustomer').value,title=$('notificationTitle').value.trim(),body=$('notificationBody').value.trim(),sendToAll=selected==='__all__';if(!selected||!title||!body)throw new Error('يرجى اختيار المستلم وكتابة العنوان والرسالة');if(sendToAll&&!confirm('هل تريد إرسال الرسالة لجميع حسابات الزبائن، النشطة وغير النشطة؟'))return;$('sendCustomerNotification').disabled=true;const data=await api('/push/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({customerId:sendToAll?null:selected,sendToAll,title,body})});if(sendToAll){const details=`✅ تم حفظ الرسالة لدى ${data.customerCount} حساباً. وصلت إشعارات فورية إلى ${data.sent} جهازاً لدى ${data.subscribedCustomerCount} عملاء.${data.noSubscriptionCount?` لا يوجد اشتراك إشعارات لدى ${data.noSubscriptionCount} عملاء.`:''}${data.failed?` فشل الإرسال إلى ${data.failed} أجهزة.`:''}`;msg('sendNotificationMessage',details,'success')}else if(data.sent>0){msg('sendNotificationMessage',`✅ تم حفظ الرسالة وإرسال الإشعار إلى ${data.sent} جهازاً`,'success')}else{msg('sendNotificationMessage','تم حفظ الرسالة في محادثة الزبون، لكن لا يوجد جهاز مسجل لإشعارات فورية','success')}$('notificationTitle').value='';$('notificationBody').value='';await loadNotificationCampaignReports()}catch(e){msg('sendNotificationMessage',e.message,'error')}finally{$('sendCustomerNotification').disabled=false}}
function messageAppointmentId(item){if(item.appointment)return String(item.appointment);const match=String(item.tag||'').match(/^(?:change-request-|new-|owner-reminder-|owner-hour-reminder-)([a-f\d]{24})(?:-|$)/i);return match?.[1]||''}
function isCurrentChangeRequestMessage(item,allMessages){const id=messageAppointmentId(item),appointment=appointments.find(a=>a._id===id);if(!id||appointment?.changeRequest?.status!=='pending')return false;const currentTag=appointment.changeRequest.notificationTag;if(currentTag)return item.tag===currentTag;const newest=allMessages.find(message=>messageAppointmentId(message)===id);return newest?._id===item._id}
function isPendingBookingMessage(item){const id=messageAppointmentId(item),appointment=appointments.find(a=>a._id===id);return /^new-[a-f\d]{24}$/i.test(String(item.tag||''))&&appointment?.status==='pending'}
async function approvePendingAppointment(id){const appointment=appointments.find(item=>item._id===id);if(!appointment||!confirm(`تأكيد موعد ${appointment.customerName}؟`))return;try{const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(appointment.date));await api('/appointments/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({service:appointment.service,date,time:appointment.time,status:'confirmed',notes:appointment.notes||''})});await loadAppointments();await loadOwnerMessages()}catch(e){alert(e.message);openPartialChangeEdit(id)}}
function appointmentWhatsAppButton(id){const appointment=appointments.find(item=>item._id===id);if(!appointment?.customerPhone)return'';const phone=String(appointment.customerPhone).replace(/\D/g,'').replace(/^0/,'972');const date=new Date(appointment.date).toLocaleDateString('ar',{timeZone:'Asia/Jerusalem'});const reminder=`مرحباً ${appointment.customerName} 👋\nنذكّرك بموعدك في Fadila Barber 💈\nالخدمة: ${appointment.service}\nالتاريخ: ${date}\nالساعة: ${appointment.time}\nننتظرك بكل سرور 😊`;return`<a class="message-whatsapp-button" href="https://wa.me/${phone}?text=${encodeURIComponent(reminder)}" target="_blank" rel="noopener noreferrer">إرسال تذكير عبر واتساب</a>`}
function ownerMessageActions(item,allMessages){const id=messageAppointmentId(item),isChangeRequest=isCurrentChangeRequestMessage(item,allMessages),isPendingBooking=isPendingBookingMessage(item);let actionButtons='';if(item.conversationId)actionButtons+=`<button type="button" class="secondary" data-open-conversation="${safe(item.conversationId)}">فتح المحادثة والرد</button>`;if(isChangeRequest)actionButtons+=`<button type="button" onclick="resolveChangeRequest('${id}','approved')">موافقة وتحديث</button><button type="button" class="secondary" onclick="openMessageAppointmentEditor('${id}','${item._id}')">تعديل الموعد</button>`;else if(isPendingBooking)actionButtons+=`<button type="button" onclick="approvePendingAppointment('${id}')">موافقة على الموعد</button><button type="button" class="secondary" onclick="openMessageAppointmentEditor('${id}','${item._id}')">تعديل الموعد</button>`;return`<div class="message-actions">${actionButtons}${appointmentWhatsAppButton(id)}<button type="button" class="danger message-delete-button" onclick="deleteOwnerMessage('${item._id}')">حذف الرسالة</button></div>${isChangeRequest||isPendingBooking?`<div id="message-appointment-editor-${item._id}" class="message-appointment-editor hidden"></div>`:''}`}
async function deleteOwnerMessage(id){if(!confirm('هل تريد حذف هذه الرسالة؟'))return;try{await api('/messages/'+id,{method:'DELETE'});await loadOwnerMessages()}catch(e){alert(e.message)}}
async function deleteTreatedMessages(){if(!confirm('هل تريد حذف جميع رسائل طلبات التعديل التي تمت معالجتها؟'))return;try{const result=await api('/messages/treated/all',{method:'DELETE'});await loadOwnerMessages();if(!result.deleted)alert('لا توجد رسائل معالجة للحذف')}catch(e){alert(e.message)}}
async function loadFeedback(){
  try{
    const d=await api('/feedback');ownerFeedback=d.data;renderOwnerOverview();
    $('ownerFeedbackSummary').textContent=d.ratingCount?`متوسط التقييم ${Number(d.averageRating).toFixed(1)} ★★★★★ · ${d.ratingCount} تقييم`:'لا توجد تقييمات منشورة بعد';
    $('ownerFeedbackList').innerHTML=d.data.length?d.data.map(item=>`<article class="owner-feedback-item"><div class="owner-feedback-item-heading"><strong>${safe(item.displayName)}</strong><span aria-label="${item.rating} من 5">${'★'.repeat(item.rating)}${'☆'.repeat(5-item.rating)}</span><time>${new Date(item.createdAt).toLocaleDateString('ar',{timeZone:'Asia/Jerusalem'})}</time></div><p>${safe(item.text)}</p><button type="button" class="danger compact" onclick="deleteFeedback('${item._id}')">حذف التقييم</button></article>`).join(''):'<p class="muted">لا توجد تقييمات منشورة بعد.</p>';
  }catch(error){console.error('Feedback management load failed:',error);$('ownerFeedbackSummary').textContent='تعذر تحميل التقييمات';$('ownerFeedbackList').innerHTML='';renderOwnerOverview()}
}
async function deleteFeedback(id){
  if(!confirm('هل تريد حذف هذا التقييم؟'))return;
  try{await api(`/feedback/${encodeURIComponent(id)}`,{method:'DELETE'});msg('ownerFeedbackMessage','تم حذف التقييم','success');await loadFeedback()}
  catch(error){msg('ownerFeedbackMessage',error.message,'error')}
}
function renderConversationMessages(target,messages){
 target.innerHTML=messages.length?messages.map(item=>`<article class="conversation-message ${item.isMine?'mine':'theirs'}"><div class="conversation-message-meta"><strong>${safe(item.senderName||'')}</strong><time>${new Date(item.createdAt).toLocaleString('ar',{timeZone:'Asia/Jerusalem'})}</time></div><p>${safe(item.body)}</p></article>`).join(''):'<p class="muted">لا توجد رسائل بعد</p>';
 target.scrollTop=target.scrollHeight;
}
async function loadOwnerConversation(){
 const requested=activeOwnerConversationId;const data=await api(`/messages/conversations/${encodeURIComponent(requested)}`);if(requested!==activeOwnerConversationId)return;
 $('ownerConversationMeta').textContent=[data.data.customer?.name,data.data.customer?.phone].filter(Boolean).join(' · ');
 renderConversationMessages($('ownerConversationMessages'),data.data.messages||[]);
}
async function openOwnerConversation(id,fromNotice=false){
 activeOwnerConversationId=String(id||'');if(!activeOwnerConversationId)return;
 $('ownerConversationStatus').textContent='';$('ownerConversationStatus').className='message';
 try{await loadOwnerConversation();if(activeOwnerConversationId!==String(id))return false;$('ownerConversationPanel').classList.remove('hidden');document.body.classList.add('conversation-open');if(!fromNotice)$('ownerConversationReply').focus();return true}
 catch(error){if(!fromNotice)alert(error.message);return false}
}
function closeOwnerConversation(){$('ownerConversationPanel').classList.add('hidden');document.body.classList.remove('conversation-open');activeOwnerConversationId=''}
async function sendOwnerConversationReply(){
 const body=$('ownerConversationReply').value.trim(),button=$('sendOwnerConversationReply');
 if(!body)return msg('ownerConversationStatus','يرجى كتابة الرد','error');
 button.disabled=true;
 try{await api(`/messages/conversations/${encodeURIComponent(activeOwnerConversationId)}/replies`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({body})});$('ownerConversationReply').value='';msg('ownerConversationStatus','تم إرسال الرد إلى العميل','success');await loadOwnerConversation()}
 catch(error){msg('ownerConversationStatus',error.message,'error')}finally{button.disabled=false}
}
async function loadOwnerMessages(){try{void syncExistingOwnerPush();const d=await api('/messages');ownerMessages=d.data;renderOwnerOverview();$('ownerMessagesBadge').textContent=d.unreadCount>99?'99+':String(d.unreadCount);$('ownerMessagesBadge').classList.toggle('hidden',!d.unreadCount);$('ownerMessagesButton').setAttribute('aria-label',`الرسائل، ${d.unreadCount} غير مقروءة`);$('messageBulkBar').classList.toggle('hidden',!d.data.length);$('selectAllMessages').checked=false;$('ownerMessagesList').innerHTML=d.data.length?d.data.map(item=>`<article data-notice="${safe(item._id)}" class="message-item ${item.readAt?'':'unread'}"><label class="message-select"><input class="message-checkbox" type="checkbox" value="${item._id}" onchange="updateMessageSelection()"><span class="sr-only">اختيار الرسالة</span></label><div><h3>${safe(item.title)}</h3><time>${new Date(item.createdAt).toLocaleString('ar',{timeZone:'Asia/Jerusalem'})}</time></div><p>${safe(item.body)}</p>${ownerMessageActions(item,d.data)}</article>`).join(''):'<p class="muted empty-messages">لا توجد رسائل بعد</p>';updateMessageSelection()}catch(e){console.error('Owner messages load failed:',e)}}
function selectedMessageIds(){return[...document.querySelectorAll('.message-checkbox:checked')].map(input=>input.value)}
function updateMessageSelection(){const selected=selectedMessageIds(),total=document.querySelectorAll('.message-checkbox').length;$('selectedMessagesCount').textContent=`${selected.length} محددة`;$('deleteSelectedMessages').disabled=!selected.length;$('selectAllMessages').checked=total>0&&selected.length===total;$('selectAllMessages').indeterminate=selected.length>0&&selected.length<total}
function toggleAllMessages(){document.querySelectorAll('.message-checkbox').forEach(input=>input.checked=$('selectAllMessages').checked);updateMessageSelection()}
async function deleteSelectedMessages(){const ids=selectedMessageIds();if(!ids.length||!confirm(`حذف ${ids.length} رسائل محددة؟`))return;try{await api('/messages',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});await loadOwnerMessages()}catch(e){alert(e.message)}}
async function refreshOwnerMessages(){await loadAppointments();await loadOwnerMessages();await loadFeedback()}
async function refreshOwnerData(){
 const button=$('ownerRefreshButton');
 if(!button||button.disabled)return;
 const label=button.querySelector('span:last-child'),originalLabel=label?.textContent||'تحديث';
 button.disabled=true;button.setAttribute('aria-busy','true');button.classList.add('is-refreshing');
 if(label)label.textContent='جارٍ التحديث...';
 try{
  await Promise.all([loadCustomers(),loadServices(),loadHours(),loadFeedback(),Debts.load()]);
  await loadAppointments();
  await loadOwnerMessages();
  if(label)label.textContent='تم التحديث';
 }catch(e){
  if(label)label.textContent='تعذر التحديث';
  alert(e.message);
 }finally{
  button.disabled=false;button.removeAttribute('aria-busy');button.classList.remove('is-refreshing');
  window.setTimeout(()=>{if(label)label.textContent=originalLabel},1600);
 }
}
async function openOwnerMessages(){closeOwnerNavigation();await refreshOwnerMessages();$('ownerMessagesPanel').classList.remove('hidden');document.body.classList.add('messages-open');try{await api('/messages/read-all',{method:'PUT'});$('ownerMessagesBadge').classList.add('hidden');$('ownerMessagesList').querySelectorAll('.unread').forEach(item=>item.classList.remove('unread'))}catch(e){console.error(e)}}
function closeOwnerMessages(){$('ownerMessagesPanel').classList.add('hidden');document.body.classList.remove('messages-open')}
function showOwnerApp(){const welcome=$('ownerWelcomeView');welcome.classList.add('welcome-leaving');setTimeout(()=>{welcome.classList.add('hidden');$('ownerAppContent').classList.remove('hidden')},360)}
function setupCollapsibleSections(){document.querySelectorAll('.collapsible-card').forEach(card=>{const key=`owner-section-${card.dataset.section}`,button=card.querySelector('.collapse-button');const setCollapsed=collapsed=>{card.classList.toggle('is-collapsed',collapsed);button.textContent=collapsed?'+':'−';button.setAttribute('aria-expanded',String(!collapsed));button.setAttribute('aria-label',`${collapsed?'فتح':'طي'} ${card.querySelector('h2').textContent}`)};setCollapsed(localStorage.getItem(key)==='collapsed');button.addEventListener('click',()=>{const collapsed=!card.classList.contains('is-collapsed');setCollapsed(collapsed);localStorage.setItem(key,collapsed?'collapsed':'open')})})}

let galleryAdminItems=[];
function renderOwnerGallery(){
 const container=$('galleryAdminList');
 if(!container)return;
 container.replaceChildren();
 if(!galleryAdminItems.length){const empty=document.createElement('p');empty.className='owner-gallery-empty muted';empty.textContent='لا توجد صور في المعرض بعد. أضف صوراً لتظهر للعملاء.';container.appendChild(empty);return}
 galleryAdminItems.forEach((item,index)=>{
  const card=document.createElement('article');card.className='owner-gallery-item';
  const image=document.createElement('img');image.alt='صورة '+(index+1)+' من أعمال المحل';image.loading='lazy';image.decoding='async';
  image.src=`${API}/gallery/${encodeURIComponent(item._id)}/image`;
  const controls=document.createElement('div');controls.className='owner-gallery-controls';
  const remove=document.createElement('button');remove.type='button';remove.className='danger compact';remove.dataset.galleryDelete=String(item._id);remove.textContent='حذف';
  const position=document.createElement('span');position.className='owner-gallery-position';position.textContent='الصورة '+(index+1);
  const up=document.createElement('button');up.type='button';up.className='secondary compact';up.dataset.galleryMove=String(item._id);up.dataset.direction='-1';up.disabled=index===0;up.setAttribute('aria-label','تحريك الصورة للأعلى');up.textContent='↑';
  const down=document.createElement('button');down.type='button';down.className='secondary compact';down.dataset.galleryMove=String(item._id);down.dataset.direction='1';down.disabled=index===galleryAdminItems.length-1;down.setAttribute('aria-label','تحريك الصورة للأسفل');down.textContent='↓';
  controls.append(remove,position,up,down);card.append(image,controls);container.appendChild(card);
 });
}
async function loadOwnerGallery(){
 try{galleryAdminItems=await api('/gallery');if(!Array.isArray(galleryAdminItems))galleryAdminItems=[];renderOwnerGallery()}
 catch(error){msg('galleryAdminMessage',error.message,'error')}
}
async function saveOwnerGalleryOrder(){
 try{await api('/gallery/reorder',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({imageIds:galleryAdminItems.map(item=>String(item._id))})});msg('galleryAdminMessage','تم حفظ ترتيب الصور','success')}
 catch(error){msg('galleryAdminMessage',error.message,'error');await loadOwnerGallery()}
}
async function uploadOwnerGalleryFiles(fileList){
 const files=Array.from(fileList||[]);if(!files.length)return;
 const invalid=files.find(file=>!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024);
 if(invalid){msg('galleryAdminMessage','اختر صور JPG أو PNG أو WebP بحجم لا يتجاوز 8 ميغابايت للصورة','error');return}
 const button=$('galleryUploadButton');button.disabled=true;
 try{
  for(let i=0;i<files.length;i++){msg('galleryAdminMessage','جارٍ رفع الصورة '+(i+1)+' من '+files.length+'...');const form=new FormData();form.append('image',files[i]);await api('/gallery',{method:'POST',body:form})}
  await loadOwnerGallery();msg('galleryAdminMessage','تمت إضافة الصور إلى المعرض','success')
 }catch(error){msg('galleryAdminMessage',error.message,'error')}
 finally{button.disabled=false;$('galleryUploadInput').value=''}
}
async function deleteOwnerGalleryImage(id){
 const item=galleryAdminItems.find(image=>String(image._id)===String(id));if(!item||!confirm('هل تريد حذف هذه الصورة من المعرض؟'))return;
 try{await api('/gallery/'+encodeURIComponent(id),{method:'DELETE'});galleryAdminItems=galleryAdminItems.filter(image=>String(image._id)!==String(id));renderOwnerGallery();await saveOwnerGalleryOrder();msg('galleryAdminMessage','تم حذف الصورة','success')}
 catch(error){msg('galleryAdminMessage',error.message,'error')}
}
async function moveOwnerGalleryImage(id,direction){
 const from=galleryAdminItems.findIndex(image=>String(image._id)===String(id)),to=from+Number(direction);if(from<0||to<0||to>=galleryAdminItems.length)return;
 [galleryAdminItems[from],galleryAdminItems[to]]=[galleryAdminItems[to],galleryAdminItems[from]];renderOwnerGallery();await saveOwnerGalleryOrder()
}
function openLogoutConfirmation(){
 closeOwnerNavigation();
 $('logoutConfirmDialog').classList.remove('hidden');
 document.body.classList.add('logout-confirm-open');
 $('cancelLogoutButton').focus();
}
function closeLogoutConfirmation(){
 $('logoutConfirmDialog').classList.add('hidden');
 document.body.classList.remove('logout-confirm-open');
 $('ownerMenuButton').focus();
}
function performOwnerLogout(){localStorage.removeItem('token');location.href='index.html'}
function closeOwnerNavigation(){
 $('ownerNavDrawer').classList.remove('is-open');$('ownerNavDrawer').setAttribute('aria-hidden','true');$('ownerNavBackdrop').classList.add('hidden');$('ownerMenuButton').setAttribute('aria-expanded','false');document.body.classList.remove('owner-nav-open')
}
function openOwnerNavigation(){
 $('ownerNavDrawer').classList.add('is-open');$('ownerNavDrawer').setAttribute('aria-hidden','false');$('ownerNavBackdrop').classList.remove('hidden');$('ownerMenuButton').setAttribute('aria-expanded','true');document.body.classList.add('owner-nav-open')
}
function selectOwnerPanel(name,preserveAppointmentFilter=false){
 if(name==='appointments'&&!preserveAppointmentFilter&&appointmentStatusFilter==='pending'){appointmentStatusFilter='all';$('filterDate').value=getTodayInJerusalem();updateAppointmentFilterControls();renderAppointments();decorateAllAppointmentDates()}
 const panel=document.querySelector('[data-owner-panel="'+name+'"]');if(!panel)return;
 document.querySelectorAll('[data-owner-panel]').forEach(item=>{const isActive=item===panel;item.hidden=!isActive;item.classList.toggle('hidden',!isActive)});
 panel.classList.remove('is-collapsed');const collapseButton=panel.querySelector('.collapse-button');if(collapseButton){collapseButton.textContent='−';collapseButton.setAttribute('aria-expanded','true');localStorage.setItem('owner-section-'+name,'open')}
 document.querySelectorAll('[data-owner-target]').forEach(button=>{if(button.dataset.ownerTarget===name)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current')});
 localStorage.setItem('owner-active-panel',name);closeOwnerNavigation();window.scrollTo({top:0,behavior:'smooth'});
 if(name==='debts')Debts.load();
 if(name==='club')Club.owner();if(name==='gallery')loadOwnerGallery();if(name==='customer-notification'){loadNotificationCampaignReports();window.Rebooking.load()}if(name==='waitlist')loadWaitlist();if(name==='revenue')Debts.load().then(renderBusinessSummary)
}
function setupOwnerNavigation(){
 $('ownerMenuButton').addEventListener('click',()=>{if($('ownerNavDrawer').classList.contains('is-open'))closeOwnerNavigation();else openOwnerNavigation()});
 $('ownerNavClose').addEventListener('click',closeOwnerNavigation);$('ownerNavBackdrop').addEventListener('click',closeOwnerNavigation);
 $('ownerNavDrawer').addEventListener('click',event=>{const button=event.target.closest('[data-owner-target]');if(button)selectOwnerPanel(button.dataset.ownerTarget)});
 $('ownerOverview').addEventListener('click',event=>{if(event.target.closest('[data-overview-messages]')){openOwnerMessages();return}if(event.target.closest('[data-overview-customer-followup]')){openCustomerFollowupModal();return}const button=event.target.closest('[data-overview-target]');if(!button)return;if(button.dataset.overviewTarget==='appointments'){if(button.dataset.overviewFilter==='pending'){appointmentStatusFilter='pending';$('filterDate').value=''}else{appointmentStatusFilter='all';$('filterDate').value=getTodayInJerusalem()}updateAppointmentFilterControls();renderAppointments();decorateAllAppointmentDates();selectOwnerPanel('appointments',true);return}selectOwnerPanel(button.dataset.overviewTarget)});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'){closeOwnerNavigation();closeLogoutConfirmation();closeCustomerFollowupModal();if(!$('ownerConversationPanel').classList.contains('hidden'))closeOwnerConversation()}});
 selectOwnerPanel('overview')
}
function setupOwnerGallery(){
 $('galleryUploadButton').addEventListener('click',()=>$('galleryUploadInput').click());
 $('galleryUploadInput').addEventListener('change',event=>uploadOwnerGalleryFiles(event.target.files));
 $('galleryAdminList').addEventListener('click',event=>{const remove=event.target.closest('[data-gallery-delete]'),move=event.target.closest('[data-gallery-move]');if(remove)deleteOwnerGalleryImage(remove.dataset.galleryDelete);else if(move)moveOwnerGalleryImage(move.dataset.galleryMove,move.dataset.direction)})
}
function renderAppointments(){
 const date=$('filterDate').value,list=appointments.filter(a=>(appointmentStatusFilter!=='pending'||a.status==='pending')&&(!date||appointmentDateString(a)===date));
 $('appointments').innerHTML=list.length?list.map(a=>{const appointmentDate=appointmentDateString(a),serviceOptions=(services.some(s=>s.name===a.service)?'':`<option value="${safe(a.service)}" selected>${safe(a.service)}</option>`)+services.map(s=>`<option value="${safe(s.name)}" ${s.name===a.service?'selected':''}>${safe(s.name)} — ${s.duration} دقيقة</option>`).join(''),phone=String(a.customerPhone||'').replace(/\D/g,'').replace(/^0/,'972'),whatsapp=whatsappReminderUrl(a),quickActions=`<div class="appointment-quick-actions">${a.customerPhone?`<a class="secondary compact" href="tel:${safe(a.customerPhone)}">اتصال</a><a class="secondary compact" href="${safe(whatsapp)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`:''}${arrivalAction(a)}${Debts.actions(a)}${a.customerConfirmedAt?'<span class="appointment-attendance">أكد الحضور</span>':''}</div>`;return`<article class="appointment compact-appointment ${a.status}" id="appointment-${a._id}"><div class="appointment-summary"><time>${safe(a.time)}</time><div class="appointment-summary-text"><strong>${safe(a.customerName)}</strong>${Debts.badge(Debts.accountKey(a))}<span>${safe(a.service)}</span></div><span class="appointment-status">${safe(statusLabel(a.status))}</span><button class="secondary appointment-edit-toggle" type="button" onclick="toggleAppointmentEditor('${a._id}',this)" aria-expanded="false">تعديل</button></div>${quickActions}${a.rewardIds?.length?'<p>🎁 خصم ₪'+a.discountAmount+' · للدفع ₪'+a.price+'</p>':''}${a.notes?`<div class="appointment-customer-note"><strong>ملاحظة من العميل</strong><p>${safe(a.notes)}</p></div>`:''}<div class="appointment-editor hidden" id="editor-${a._id}"><div class="appointment-schedule-edit"><div class="grid-two appointment-date-time owner-date-time-pair"><label>التاريخ<input id="date-${a._id}" type="date" value="${appointmentDate}"></label><label>الساعة<input id="time-${a._id}" type="time" value="${safe(a.time)}"></label></div><label class="appointment-service-field">نوع الخدمة<select id="service-${a._id}">${serviceOptions}</select></label><label class="appointment-status-field">الحالة<select id="status-${a._id}">${statusOptions(a)}</select></label><label class="appointment-notes-field">ملاحظة العميل<textarea id="notes-${a._id}" maxlength="500" rows="2">${safe(a.notes||'')}</textarea></label></div><div class="appointment-actions"><button onclick="updateAppointment('${a._id}')">حفظ التعديل</button><button class="danger" onclick="deleteAppointment('${a._id}')">حذف الموعد</button></div></div></article>`}).join(''):'<p class="muted">لا توجد مواعيد</p>'
}
function decorateAllAppointmentDates(){appointments.forEach(a=>{const card=$('appointment-'+a._id),detail=card?.querySelector('.appointment-summary-text span');if(!$('filterDate').value&&detail)detail.textContent+=` · ${new Date(a.date).toLocaleDateString('ar',{timeZone:'Asia/Jerusalem'})}`;if(!card||a.changeRequest?.status!=='pending'||card.querySelector('.owner-change-request'))return;const cancel=a.changeRequest.action==='cancel',requestDetails=cancel?`<p>طلب إلغاء ${safe(a.service)} · ${new Date(a.date).toLocaleDateString('ar',{timeZone:'Asia/Jerusalem'})} · ${safe(a.time)}</p>`:`<p><b>الخدمة:</b> ${safe(a.changeRequest.requestedService||'غير محددة')} · <b>التاريخ:</b> ${safe(a.changeRequest.requestedDate||'غير محدد')} · <b>الساعة:</b> ${safe(a.changeRequest.requestedTime||'غير محددة')}</p>`;card.querySelector('.appointment-summary').insertAdjacentHTML('afterend',`<div class="owner-change-request"><strong>${cancel?'طلب إلغاء من الزبون':'طلب تعديل من الزبون'}</strong>${requestDetails}${a.changeRequest.text?`<p>${safe(a.changeRequest.text)}</p>`:''}<div class="change-request-actions"><button type="button" onclick="resolveChangeRequest('${a._id}','approved')">${cancel?'تأكيد الإلغاء':'موافقة وتحديث'}</button><button type="button" class="danger" onclick="resolveChangeRequest('${a._id}','rejected')">${cancel?'رفض الإلغاء':'رفض'}</button>${cancel?'':`<button type="button" class="secondary" onclick="openPartialChangeEdit('${a._id}')">تعديل جزئي</button>`}</div></div>`)})}
const arrivalsInProgress=new Set();
function arrivalAction(a) {
  if(a.status==='completed' && a.customerArrivedAt) return '<span class="appointment-arrival">✅ تم الحضور</span>';
  if(a.status!=='confirmed') return '';
  if(!Debts.ready())return '<span class="muted">حدّث سجل الدفعات لتأكيد الحضور</span>';
  const linked=Debts.linked(a._id),cents=Debts.servicePrice(a);
  if(!linked&&(!Number.isSafeInteger(cents)||cents<0))return '<span class="muted">تحقق من سعر الخدمة أولاً</span>';
  const label=linked?'حضر · دون دفعة جديدة':cents?'حضر ودفع <bdi>'+Debts.price(cents)+'</bdi>':'حضر · مجانًا';
  return `<button class="compact" style="background:#137447;color:white" type="button" onclick="markCustomerArrived('${a._id}',this)">✅ ${label}</button>`;
}
async function markCustomerArrived(id,button,choice) {
  const a=appointments.find(item=>item._id===id);
  if(!a||a.status!=='confirmed'||button.disabled||arrivalsInProgress.has(id))return false;
  if(!Debts.ready()){alert('حدّث سجل الدفعات أولاً');return false}
  const redeem=Boolean(a.rewardIds?.length);
  if(redeem && !confirm('تأكيد إنجاز الخدمة واستخدام المكافأة؟ السعر النهائي ₪'+a.price))return false;
  const payment=choice||(Debts.linked(id)?{mode:'existing'}:{mode:'full',expectedPrice:Debts.servicePrice(a)});
  arrivalsInProgress.add(id);
  button.disabled=true;
  let saved=false;
  try {
    const result=await api('/appointments/'+id+'/arrived-with-payment',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({redeem,payment})});
    saved=result.success===true && Boolean(result.settlement);
    if(!saved)throw new Error('تعذّر التحقق من تسجيل الدفعة');
    if(choice)$('debtDialog').close();
    await Debts.load();
    await loadAppointments();
    renderCustomersManagement();
    renderBusinessSummary();
    if(!Debts.ready())alert('تم الحفظ. حدّث الصفحة لعرض الدفعات');
  } catch(error) {
    if(saved)alert('تم الحفظ. حدّث الصفحة لعرض التغييرات');
    else {
      alert(error.message+' · راجع الموعد وسجل الدفعات قبل إعادة المحاولة');
      try {await Debts.load();await loadAppointments();renderBusinessSummary()} catch {}
    }
  } finally {
    arrivalsInProgress.delete(id);
    button.disabled=false;
  }
  return saved;
}
function renderCustomersManagement(){
 const query=$('manageCustomerSearch')?.value||'',filtered=customers.filter(c=>customerMatches(c,query)),select=$('manageCustomerSelect'),previous=select.value;
 select.innerHTML='<option value="">اختر زبوناً</option>'+filtered.map(c=>`<option value="${safe(c.id)}">${safe(c.name)}${c.active===false?' — محظور':''}</option>`).join('');
 if(filtered.some(c=>String(c.id)===previous))select.value=previous;
 const customer=customers.find(c=>String(c.id)===select.value),history=$('customerHistory');
 if(!customer){$('customersManagement').innerHTML='';history.innerHTML='';return}
 const customerAppointments=appointments.filter(a=>String(a.customer?._id||a.customer||'')===String(customer.id)||String(a.customerPhone||'')===String(customer.phone||''));
 const favorite=Object.entries(customerAppointments.filter(a=>a.status!=='cancelled').reduce((counts,a)=>({...counts,[a.service]:(counts[a.service]||0)+1}),{})).sort((a,b)=>b[1]-a[1])[0];
 $('customersManagement').innerHTML=`<article class="customer-management-item ${customer.active===false?'is-blocked':''}"><div class="customer-management-summary"><div><strong>${safe(customer.name)}</strong><span>${safe(customer.phone)} · ${customer.active===false?'محظور':'نشط'}</span></div></div><div class="customer-management-fields"><label>اسم المستخدم<input id="customer-username-${customer.id}" value="${safe(customer.username)}" autocomplete="off"></label><label>رقم الهاتف<input id="customer-phone-${customer.id}" type="tel" inputmode="numeric" maxlength="10" value="${safe(customer.phone)}" autocomplete="tel"></label></div><label>ملاحظات داخلية عن الزبون<textarea id="customer-owner-notes-${customer.id}" maxlength="500" rows="2">${safe(customer.ownerNotes||'')}</textarea></label><div class="customer-management-actions"><button type="button" onclick="updateCustomerDetails('${customer.id}')">حفظ</button><button type="button" onclick="toggleCustomerStatus('${customer.id}',${customer.active===false})">${customer.active===false?'إلغاء الحظر':'حظر'}</button><button type="button" class="danger" onclick="deleteCustomer('${customer.id}')">حذف</button></div><div class="customer-password-reset"><label>كلمة مرور جديدة<input id="customer-password-${customer.id}" type="password" minlength="6" autocomplete="new-password" placeholder="اتركها فارغة لعدم التغيير"></label><div class="customer-password-actions"><button type="button" class="secondary compact" onclick="toggleCustomerPasswordVisibility('${customer.id}',this)">إظهار</button><button type="button" onclick="resetCustomerPassword('${customer.id}')">تغيير كلمة المرور</button></div></div></article>`;
 const recent=customerAppointments.sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,8);
 history.innerHTML=`${Debts.profile(customer.id)}<h3>سجل العميل</h3><p class="muted">الخدمة الأكثر طلباً: ${favorite?`${safe(favorite[0])} (${favorite[1]} مرات)`:'لا توجد حجوزات'}</p>${recent.length?`<ul>${recent.map(a=>`<li>${new Date(a.date).toLocaleDateString('ar',{timeZone:'Asia/Jerusalem'})} · ${safe(a.time)} — ${safe(a.service)} · ${safe(statusLabel(a.status))}</li>`).join('')}</ul>`:'<p class="muted">لا يوجد سجل حجوزات.</p>'}`;
}
async function updateCustomerDetails(id){try{await api('/auth/customers/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:$('customer-username-'+id).value,phone:$('customer-phone-'+id).value,ownerNotes:$('customer-owner-notes-'+id).value})});await loadCustomers();$('manageCustomerSelect').value=id;renderCustomersManagement();msg('manageCustomerMessage','تم حفظ بيانات الزبون','success')}catch(e){msg('manageCustomerMessage',e.message,'error')}}
document.addEventListener('input',event=>{if(event.target.id==='notificationCustomerSearch'||event.target.id==='manualCustomerSearch')renderCustomerSelectors();if(event.target.id==='manageCustomerSearch')renderCustomersManagement()});
document.addEventListener('change',event=>{if(event.target.id==='manageCustomerSelect')renderCustomersManagement()});
document.addEventListener('click',event=>{const open=event.target.closest('[data-open-conversation]'),removeWaitlist=event.target.closest('[data-waitlist-remove]');if(open)openOwnerConversation(open.dataset.openConversation);if(removeWaitlist)removeWaitlistEntry(removeWaitlist.dataset.waitlistRemove);if(event.target.closest('#confirmMoveDate'))confirmMoveDate();if(event.target.closest('#cancelMoveDate'))closeMoveDatePanel()});
document.addEventListener('DOMContentLoaded',async()=>{if(!token)return;setupCustomerFollowupPanel();setupCollapsibleSections();setupOwnerNavigation();renderOwnerOverview();setupOwnerGallery();$('ownerEnterButton').onclick=showOwnerApp;if(window.FadilaNotice.suffix()||sessionStorage.getItem('skipDashboardIntro')==='1'){sessionStorage.removeItem('skipDashboardIntro');$('ownerWelcomeView').classList.add('hidden');$('ownerAppContent').classList.remove('hidden')}$('revenueMonthPicker').value=getTodayInJerusalem().slice(0,7);$('revenueMonthPicker').addEventListener('change',renderBusinessSummary);$('filterDate').value=getTodayInJerusalem();$('overrideStartDate').min=getTodayInJerusalem();$('overrideEndDate').min=getTodayInJerusalem();$('overrideStartDate').onchange=()=>{$('overrideEndDate').min=$('overrideStartDate').value||getTodayInJerusalem();if($('overrideEndDate').value&&$('overrideEndDate').value<$('overrideStartDate').value)$('overrideEndDate').value=$('overrideStartDate').value};updateAppointmentFilterControls();try{const me=await api('/auth/me');if(me.user.role!=='owner')return location.href='index.html'+window.FadilaNotice.suffix();await Promise.allSettled([loadCustomers(),loadServices(),loadHours(),loadFeedback(),Debts.load()]);await loadAppointments().catch(console.error);if(!await window.FadilaNotice.ready(window.NotificationInbox.open,token))await loadOwnerMessages()}catch(e){console.error(e)}$('refreshWaitlist').onclick=loadWaitlist;$('logout').onclick=openLogoutConfirmation;$('cancelLogoutButton').onclick=closeLogoutConfirmation;$('confirmLogoutButton').onclick=performOwnerLogout;$('logoutConfirmDialog').addEventListener('click',event=>{if(event.target===$('logoutConfirmDialog'))closeLogoutConfirmation()});$('ownerMessagesButton').onclick=openOwnerMessages;$('closeOwnerConversation').onclick=closeOwnerConversation;$('sendOwnerConversationReply').onclick=sendOwnerConversationReply;$('ownerConversationPanel').addEventListener('click',event=>{if(event.target===$('ownerConversationPanel'))closeOwnerConversation()});$('closeOwnerMessages').onclick=closeOwnerMessages;$('ownerMessagesPanel').addEventListener('click',event=>{if(event.target===$('ownerMessagesPanel'))closeOwnerMessages()});navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='fadila-message'){refreshOwnerMessages();if(activeOwnerConversationId&&!$('ownerConversationPanel').classList.contains('hidden'))loadOwnerConversation()}});$('createCustomer').onclick=createCustomer;$('addService').onclick=addService;$('cancelServiceEdit').onclick=cancelServiceEdit;$('manualCustomer').onchange=updateManualCustomerFields;$('manualService').onchange=loadSlots;$('manualDate').onchange=loadSlots;$('createAppointment').onclick=createAppointment;$('filterDate').onchange=()=>{updateAppointmentFilterControls();renderAppointments();decorateAllAppointmentDates()};$('showAllAppointments').onclick=toggleAllAppointments;$('timelineEditorButton').onclick=openTimeline;$('closeTimeline').onclick=closeTimeline;$('applyTimelineChanges').onclick=applyTimelineChanges;$('timelineModal').addEventListener('click',event=>{if(event.target===$('timelineModal'))closeTimeline()});$('saveHours').onclick=saveHours;$('newDateOverride').onclick=startNewDateOverride;$('saveDateOverride').onclick=saveDateOverride;$('removeDateOverride').onclick=removeDateOverride;$('selectAllMessages').onchange=toggleAllMessages;$('deleteSelectedMessages').onclick=deleteSelectedMessages;$('enableNotifications').onclick=enablePush;$('sendCustomerNotification').onclick=sendCustomerNotification;$('refreshNotificationCampaigns').onclick=loadNotificationCampaignReports});
