const API_URL=window.FADILA_API_URL;
const el=id=>document.getElementById(id);let currentUser=null,sessionUser=null,customerServices=[],customerAppointments=[],appointmentArchiveTimer=null,selectedFeedbackRating=5,customerFeedback=[],customerFeedbackLoaded=false,customerMessages=[],selectedCustomerMessageIds=new Set(),activeCustomerConversationId='';
const token=()=>localStorage.getItem('token');
const api=async(path,options={})=>{options.headers={...(options.headers||{}),...(token()?{Authorization:`Bearer ${token()}`}:{})};const response=await fetch(`${API_URL}${path}`,options);const data=await response.json().catch(()=>({}));if(response.status===401)logout();if(!response.ok)throw new Error(data.error||'حدث خطأ');return data};
function message(id,text,type=''){el(id).textContent=text;el(id).className=`message ${type}`}
function setupAuth(){
  const loginForm=el('loginForm'), registerForm=el('registerForm'), identifier=el('username');
  function switchForm(register){
    loginForm.classList.toggle('hidden',register);
    registerForm.classList.toggle('hidden',!register);
    message('loginMessage','');
    message('registerMessage','');
    el('password').value='';
    registerForm.reset();
    el('loginView').scrollIntoView({block:'start'});
  }
  el('openRegister').onclick=()=>switchForm(true);
  el('backToLogin').onclick=()=>switchForm(false);
  el('toggleLogin')?.remove();
  async function submit(event){
    event.preventDefault();
    const form=event.currentTarget, register=form===registerForm;
    const button=form.querySelector('button'), status=register?'registerMessage':'loginMessage';
    if(button.disabled)return;
    const body=register?Object.fromEntries(new FormData(form)):
      {phone:identifier.value,password:el('password').value};
    button.disabled=true;
    message(status,'لحظة من فضلك…');
    try{
      const data=await api(register?'/auth/register':'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      localStorage.setItem('token',data.token);
      sessionUser=data.user;
      form.reset();
      message(status,'');
      if(data.user.role==='owner'){sessionStorage.setItem('skipDashboardIntro','1');return location.href='dashboard.html'+window.FadilaNotice.suffix()}
      await showCustomer(data.user);
    }catch(error){message(status,error.message,'error')}
    finally{button.disabled=false}
  }
  loginForm.onsubmit=registerForm.onsubmit=submit;
}
async function syncExistingPushSubscription(){try{if(!token()||!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window)||Notification.permission!=='granted')return;const registration=await navigator.serviceWorker.ready,subscription=await registration.pushManager.getSubscription();if(subscription)await api('/push/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription})})}catch(error){console.error('Push account sync failed:',error)}}
async function logout(){window.CustomerBalance?.stop();if(appointmentArchiveTimer){clearTimeout(appointmentArchiveTimer);appointmentArchiveTimer=null}const savedToken=token();try{if(savedToken&&'serviceWorker'in navigator){const registration=await navigator.serviceWorker.ready,subscription=await registration.pushManager.getSubscription();if(subscription)await fetch(`${API_URL}/push/subscribe`,{method:'DELETE',headers:{Authorization:`Bearer ${savedToken}`,'Content-Type':'application/json'},body:JSON.stringify({endpoint:subscription.endpoint}),keepalive:true})}}catch(error){console.error('Push logout cleanup failed:',error)}finally{localStorage.removeItem('token');location.href='index.html'+window.FadilaNotice.suffix()}}
async function enterApp(){const welcome=el('welcomeView');welcome.classList.add('welcome-leaving');await new Promise(resolve=>setTimeout(resolve,360));welcome.classList.add('hidden');el('appContent').classList.remove('hidden');if(sessionUser){if(sessionUser.role==='owner'){sessionStorage.setItem('skipDashboardIntro','1');return location.href='dashboard.html'+window.FadilaNotice.suffix()}return showCustomer(sessionUser)}el('loginView').classList.remove('hidden')}
function displayCustomerIdentity(user){
 el('customerDrawerName').textContent=user.name||'';
 el('customerDrawerPhone').textContent=user.phone||'';
 el('welcome').textContent=`مرحباً ${user.name}`;
}
async function refreshCustomerIdentity(){
 const {user}=await api('/auth/me',{cache:'no-store'});
 if(!currentUser||user.id!==currentUser.id)return;
 if(el('feedbackName').value===currentUser.name)el('feedbackName').value=user.name;
 currentUser=sessionUser=user;
 displayCustomerIdentity(user);
}
async function showCustomer(user){
 if(!user.birthDate){el('loginView').classList.add('hidden');return Club.birth()}
 currentUser=user;el('loginView').classList.add('hidden');el('customerView').classList.remove('hidden');el('messagesButton').classList.remove('hidden');el('customerRefreshButton').classList.remove('hidden');el('customerMenuButton').classList.remove('hidden');displayCustomerIdentity(user);window.CustomerBalance?.start(user);void syncExistingPushSubscription();void window.NotificationInbox.preference();el('feedbackName').value=user.name||'';await Promise.allSettled([loadServices(),loadAppointments(),loadFeedback(),loadGalleryPreview()]);
 await Club.load();
 const tapped=await window.FadilaNotice.ready(window.NotificationInbox.open,token());
 if(!tapped){await loadMessages();await applyBookingDeepLink();maybeShowFeedbackPrompt()}
 updateNotificationState()}
async function refreshCustomerData(){window.CustomerBalance?.refresh();const button=el('customerRefreshButton');button.disabled=true;button.classList.add('is-refreshing');try{await Promise.all([refreshCustomerIdentity(),loadServices(),loadAppointments(),loadFeedback(),loadGalleryPreview()]);await Club.load();await loadMessages();maybeShowFeedbackPrompt()}catch(error){alert(error.message)}finally{button.disabled=false;button.classList.remove('is-refreshing')}}
function setBookingFormOpen(open){
  const fields=el('bookingFields'),button=el('bookingToggle');
  fields.classList.toggle('hidden',!open);
  button.setAttribute('aria-expanded',String(open));
  button.setAttribute('aria-label',open?'إغلاق نموذج حجز موعد':'فتح نموذج حجز موعد');
  el('bookingToggleHint').textContent=open?'اختر الخدمة والتاريخ والساعة':'اضغط لاختيار الخدمة والتاريخ والساعة';
  el('bookingToggleIcon').textContent=open?'⌃':'⌄';
  el('bookingCard')?.classList.toggle('is-open',open);
}
async function loadServices(){customerServices=await api('/services');el('service').innerHTML='<option value="">اختر خدمة</option>'+customerServices.map(s=>`<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)} — ₪${s.price}</option>`).join('')}
async function loadGalleryPreview(){
  const section=el('customerGallerySection'),grid=el('customerGalleryPreview');
  if(!section||!grid)return;
  try{
    const images=await api('/gallery');
    const validImages=Array.isArray(images)?images.filter(item=>/^[a-f0-9]{24}$/i.test(String(item?._id||''))):[];
    grid.replaceChildren();
    validImages.slice(0,3).forEach((item,index)=>{
      const image=document.createElement('img');
      image.src=`${API_URL}/gallery/${encodeURIComponent(item._id)}/image?v=2`;
      image.alt='صورة '+(index+1)+' من أعمال فاديلا';
      image.loading='lazy';
      image.decoding='async';
      grid.appendChild(image);
    });
    section.classList.toggle('hidden',validImages.length===0);
  }catch(error){
    section.classList.add('hidden');
    console.error('Gallery preview load failed:',error);
  }
}
async function loadSlots(){const date=el('date').value,service=el('service').value,waitlist=el('waitlistJoinBox');if(!date||!service){waitlist.classList.add('hidden');return;}const data=await api(`/appointments/available/${date}?service=${encodeURIComponent(service)}`);el('time').innerHTML='<option value="">اختر ساعة</option>'+data.availableSlots.map(t=>`<option>${t}</option>`).join('');el('time').disabled=!data.availableSlots.length;waitlist.classList.toggle('hidden',Boolean(data.availableSlots.length)||currentUser?.role!=='customer')}
async function applyBookingDeepLink(params=new URLSearchParams(location.search)){const service=params.get('waitlistService'),date=params.get('waitlistDate'),time=params.get('waitlistTime');if(!service||!date||!customerServices.some(item=>item.name===service))return;setBookingFormOpen(true);el('service').value=service;Club.booking();el('date').value=date;await loadSlots();if(time&&[...el('time').options].some(option=>option.value===time))el('time').value=time;el('bookingCard').scrollIntoView({behavior:'smooth',block:'center'});params.delete('waitlistService');params.delete('waitlistDate');params.delete('waitlistTime');history.replaceState({},'',`${location.pathname}${params.toString().length?`?${params}`:''}${location.hash}`)}
el('service').addEventListener('change',()=>Club.booking());
async function book(){try{await api('/appointments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rewardIds:Club.selectedIds(),service:el('service').value,date:el('date').value,time:el('time').value,notes:el('bookingNotes').value.trim()})});message('bookingMessage','تم تأكيد موعدك بنجاح','success');el('bookingNotes').value='';await loadAppointments();await Club.load();maybeShowInstagramFollowPrompt()}catch(error){message('bookingMessage',error.message,'error')}}
async function repeatLastBooking(){const last=customerAppointments.filter(a=>a.status!=='cancelled').sort((a,b)=>new Date(b.date)-new Date(a.date))[0];if(!last)return;const service=customerServices.find(item=>item.name===last.service);if(!service)return message('bookingMessage','الخدمة السابقة لم تعد متاحة، اختر خدمة أخرى','error');setBookingFormOpen(true);el('service').value=service.name;Club.booking();const tomorrow=new Date(`${new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date())}T12:00:00Z`);tomorrow.setUTCDate(tomorrow.getUTCDate()+1);el('date').value=tomorrow.toISOString().slice(0,10);await loadSlots();el('time').focus();el('bookingCard').scrollIntoView({behavior:'smooth',block:'center'})}
async function joinWaitlist(){const button=el('joinWaitlistButton');button.disabled=true;try{const date=el('date').value,service=el('service').value;await api('/appointments/waitlist',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({date,service})});message('bookingMessage','تمت إضافتك إلى قائمة الانتظار. فعّل الإشعارات لتعرف إذا توفر موعد','success');el('waitlistJoinBox').classList.add('hidden')}catch(error){message('bookingMessage',error.message,'error')}finally{button.disabled=false}}
function instagramPromptSnoozeKey(){return `instagramFollowPromptSnoozedUntil:${String(currentUser?.id||'')}`}
function maybeShowInstagramFollowPrompt(){
 if(!currentUser||currentUser.role!=='customer'||currentUser.instagramFollowed)return;
 try{if(Number(localStorage.getItem(instagramPromptSnoozeKey())||0)>Date.now())return}catch(error){console.warn('Instagram prompt state unavailable:',error)}
 const prompt=el('instagramFollowPrompt');if(!prompt)return;
 prompt.classList.remove('hidden');document.body.classList.add('instagram-follow-prompt-open');el('instagramFollowConfirm')?.focus({preventScroll:true});
}
function closeInstagramFollowPrompt(snooze=true){
 el('instagramFollowPrompt')?.classList.add('hidden');document.body.classList.remove('instagram-follow-prompt-open');
 if(snooze&&currentUser?.id){try{localStorage.setItem(instagramPromptSnoozeKey(),String(Date.now()+14*24*60*60*1000))}catch(error){console.warn('Instagram prompt state unavailable:',error)}}
}
async function confirmInstagramFollow(){
 const button=el('instagramFollowConfirm');button.disabled=true;message('instagramFollowMessage','','');
 try{const result=await api('/auth/me/instagram-followed',{method:'POST'});currentUser=result.user;sessionUser=result.user;closeInstagramFollowPrompt(false)}
 catch(error){message('instagramFollowMessage',error.message||'تعذر حفظ التأكيد، حاول مرة أخرى','error')}
 finally{button.disabled=false}
}
async function loadAppointments(){
  const data=await api('/appointments');
  customerAppointments=data.data;
  const now=Date.now(),archiveAfter=60*60*1000,visible=[],archived=[];
  data.data.forEach(a=>(new Date(a.date).getTime()+archiveAfter<=now?archived:visible).push(a));
  archived.sort((a,b)=>new Date(b.date).getTime()-new Date(a.date).getTime()||String(b.time||'').localeCompare(String(a.time||'')));
  const dateLabel=a=>new Date(a.date).toLocaleDateString('ar',{timeZone:'Asia/Jerusalem'});
  const compactAppointment=a=>`<article class="appointment customer-appointment-compact ${a.status}"><time datetime="${escapeHtml(a.date)}">${dateLabel(a)} · ${escapeHtml(a.time)}</time></article>`;
  const fullAppointment=a=>{const pending=a.changeRequest?.status==='pending',isCancel=a.changeRequest?.action==='cancel',canRequest=!['cancelled','completed','no-show'].includes(a.status),calendar=a.status==='cancelled'?'':calendarLink(a);return`<article class="appointment ${a.status}"><strong>${escapeHtml(a.service)}</strong><p>${dateLabel(a)} الساعة ${escapeHtml(a.time)}</p><p>الحالة: ${statusLabel(a.status)}</p>${a.customerConfirmedAt?'<p class="customer-attendance-confirmed">✅ تم تأكيد حضورك</p>':''}${a.notes?`<p>${escapeHtml(a.notes)}</p>`:''}${calendar?`<a class="secondary customer-calendar-link" href="${calendar}" download>إضافة إلى التقويم</a>`:''}${a.status==='confirmed'&&!a.customerConfirmedAt?`<button class="secondary" type="button" onclick="confirmAttendance('${a._id}')">تأكيد حضوري</button>`:''}${pending?`<div class="customer-change-request pending"><strong>${isCancel?'طلب الإلغاء قيد المراجعة':'طلب التعديل قيد المراجعة'}</strong>${!isCancel?`<p>${escapeHtml(a.changeRequest.requestedService)} · ${escapeHtml(a.changeRequest.requestedDate)} · ${escapeHtml(a.changeRequest.requestedTime)}</p>`:''}${a.changeRequest.text?`<p>${escapeHtml(a.changeRequest.text)}</p>`:''}</div>`:''}${canRequest&&!pending?`<button class="secondary change-request-toggle" type="button" onclick="toggleChangeRequest('${a._id}')">طلب تعديل الموعد</button><button class="secondary customer-cancel-request" type="button" onclick="requestCancelAppointment('${a._id}')">طلب إلغاء الموعد</button><div id="change-request-${a._id}" class="change-request-form hidden"></div>`:''}</article>`};
  const appointmentList=el('appointments');
  const activeMarkup=visible.map(a=>new Date(a.date).getTime()>now?fullAppointment(a):compactAppointment(a)).join('');
  const historyMarkup=archived.length?`<details class="customer-appointment-history"><summary>المواعيد السابقة (${archived.length})</summary><div class="customer-appointment-history-list">${archived.map(compactAppointment).join('')}</div></details>`:'';
  appointmentList.innerHTML=activeMarkup+historyMarkup||(data.data.length?'<p class="muted">لا توجد مواعيد قريبة</p>':'<p class="muted">لا توجد مواعيد بعد</p>');
  const previousBooking=data.data.filter(a=>a.status!=='cancelled').sort((a,b)=>new Date(b.date)-new Date(a.date))[0];el('repeatLastBooking').classList.toggle('hidden',!previousBooking);
  if(appointmentArchiveTimer)clearTimeout(appointmentArchiveTimer);
  const nextArchiveAt=data.data.reduce((next,a)=>{const t=new Date(a.date).getTime()+archiveAfter;return Number.isFinite(t)&&t>now?Math.min(next,t):next},Infinity);
  if(Number.isFinite(nextArchiveAt))appointmentArchiveTimer=setTimeout(()=>{appointmentArchiveTimer=null;loadAppointments().catch(error=>console.error('Appointment history refresh failed:',error))},Math.min(nextArchiveAt-now+250,2147483647));
}
function calendarLink(a){const start=new Date(a.date),end=new Date(start.getTime()+(Number(a.duration)||30)*60000),utc=value=>value.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z'),ics=value=>String(value||'').replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/[,;]/g,'\\$&');const body=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Fadila Barber//Appointments//EN','BEGIN:VEVENT',`UID:${a._id}@fadila-barber`,`DTSTAMP:${utc(new Date())}`,`DTSTART:${utc(start)}`,`DTEND:${utc(end)}`,`SUMMARY:${ics(`Fadila Barber — ${a.service}`)}`,`DESCRIPTION:${ics(`موعد ${a.service} في Fadila Barber`)}`,'END:VEVENT','END:VCALENDAR'].join('\r\n');return`data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`}
async function confirmAttendance(id){try{await api(`/appointments/${id}/confirm-attendance`,{method:'POST'});await loadAppointments()}catch(error){alert(error.message)}}
async function requestCancelAppointment(id){if(!confirm('هل تريد إرسال طلب إلغاء الموعد إلى صاحب المحل؟ سيبقى الموعد قائماً حتى تتم الموافقة على الطلب.'))return;try{await api(`/appointments/${id}/change-request`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel'})});await loadAppointments()}catch(error){alert(error.message)}}
function prepareChangeRequestForm(id){const form=el('change-request-'+id),a=customerAppointments.find(item=>item._id===id);if(!form||!a||form.dataset.ready)return;const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date(a.date)),options=customerServices.map(s=>`<option value="${escapeHtml(s.name)}" ${s.name===a.service?'selected':''}>${escapeHtml(s.name)} — ${s.duration} دقيقة</option>`).join('');form.innerHTML=`<label>الخدمة المطلوبة<select id="change-request-service-${id}">${options}</select></label><div class="grid-two customer-booking-date-time"><label>التاريخ المطلوب<input id="change-request-date-${id}" type="date" value="${date}"></label><label>الساعة المطلوبة<input id="change-request-time-${id}" type="time" step="300" value="${escapeHtml(a.time)}"></label></div><label>ملاحظة اختيارية<textarea id="change-request-text-${id}" maxlength="500" rows="3" placeholder="اكتب أي تفاصيل إضافية"></textarea></label><button type="button" onclick="sendChangeRequest('${id}')">إرسال الطلب</button><p id="change-request-message-${id}" class="message"></p>`;form.dataset.ready='1'}
function toggleChangeRequest(id){prepareChangeRequestForm(id);el('change-request-'+id).classList.toggle('hidden')}
async function sendChangeRequest(id){const text=el('change-request-text-'+id).value.trim(),service=el('change-request-service-'+id).value,date=el('change-request-date-'+id).value,time=el('change-request-time-'+id).value;try{await api(`/appointments/${id}/change-request`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,service,date,time})});message('change-request-message-'+id,'تم إرسال طلب التعديل إلى صاحب المحل','success');await loadAppointments()}catch(error){message('change-request-message-'+id,error.message,'error')}}
function statusLabel(s){return({pending:'بانتظار الموافقة',confirmed:'مؤكد',cancelled:'ملغي',completed:'مكتمل','no-show':'لم يحضر'})[s]||s}
function escapeHtml(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]))}
function urlBase64ToUint8Array(value){const padding='='.repeat((4-value.length%4)%4),base64=(value+padding).replace(/-/g,'+').replace(/_/g,'/'),raw=atob(base64);return Uint8Array.from([...raw].map(c=>c.charCodeAt(0)))}
async function enablePush(){try{if(!window.isSecureContext)throw new Error('تتطلب الإشعارات اتصال HTTPS آمناً');if(!window.FadilaPwa?.isStandalone())throw new Error('يجب فتح Fadila من الأيقونة على الشاشة الرئيسية');if(!('serviceWorker'in navigator)||!('Notification'in window)||!('PushManager'in window))throw new Error('إصدار الجهاز أو المتصفح لا يدعم الإشعارات');const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error('يرجى السماح بالإشعارات من إعدادات الجهاز');const registration=await navigator.serviceWorker.ready;const {publicKey}=await api('/push/public-key');if(!publicKey)throw new Error('لم يتم إعداد مفاتيح الإشعارات على الخادم بعد');let subscription=await registration.pushManager.getSubscription();subscription=subscription||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(publicKey)});await api('/push/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription})});updateNotificationState();}catch(error){console.error('Push setup failed:',error);el('notificationState').textContent=error.message||'تعذر تفعيل الإشعارات على هذا الجهاز'}}
function updateNotificationState(){const enabled='Notification'in window&&Notification.permission==='granted';el('notificationCard').classList.remove('hidden');if(enabled){el('notificationState').textContent='✅ الإشعارات مفعّلة على هذا الجهاز';el('enableNotifications').classList.add('hidden')}else{el('enableNotifications').classList.remove('hidden')}}
function setFeedbackRating(rating){
  selectedFeedbackRating=Number(rating);
  el('feedbackRating').querySelectorAll('.feedback-star').forEach(button=>{
    const value=Number(button.dataset.rating),selected=value<=selectedFeedbackRating;
    button.setAttribute('aria-checked',String(value===selectedFeedbackRating));
    button.classList.toggle('is-selected',selected);
  });
}
function renderFeedback(data){
  customerFeedback=Array.isArray(data.data)?data.data:[];
  customerFeedbackLoaded=true;
  const average=Number(data.averageRating)||0,count=Number(data.ratingCount)||0;
  el('feedbackAverageValue').textContent=count?average.toFixed(1):'—';
  const filled=count?Math.max(1,Math.min(5,Math.round(average))):0;
  el('feedbackAverageStars').textContent='★'.repeat(filled)+'☆'.repeat(5-filled);
  el('feedbackCount').textContent=`${count} تقييم`;
  el('feedbackList').innerHTML=data.data.length?data.data.map(item=>`<article class="feedback-item"><div class="feedback-item-heading"><strong>${escapeHtml(item.displayName)}</strong><span class="feedback-item-stars" aria-label="${item.rating} من 5">${'★'.repeat(item.rating)}${'☆'.repeat(5-item.rating)}</span></div><time>${new Date(item.createdAt).toLocaleDateString('ar',{timeZone:'Asia/Jerusalem'})}</time><p>${escapeHtml(item.text)}</p></article>`).join(''):'<p class="muted feedback-empty">كن أول من يشارك رأيه.</p>';
}
function maybeShowFeedbackPrompt(){
  const prompt=el('feedbackPrompt');
  if(!prompt||!currentUser?.id||!customerFeedbackLoaded)return;
  const customerId=String(currentUser.id);
  const hasFeedback=customerFeedback.some(item=>String(item.user?._id||item.user?.id||item.user)===customerId);
  if(hasFeedback){prompt.classList.add('hidden');document.body.classList.remove('feedback-prompt-open');return}
  const hasCompletedVisit=customerAppointments.some(appointment=>appointment.status==='completed');
  let dismissed=false;
  try{dismissed=sessionStorage.getItem('feedbackPromptDismissed:'+customerId)==='1'}catch(error){console.warn('Feedback prompt state unavailable:',error)}
  if(!hasCompletedVisit||dismissed)return;
  prompt.classList.remove('hidden');
  document.body.classList.add('feedback-prompt-open');
  el('feedbackPromptNow')?.focus({preventScroll:true});
}
function dismissFeedbackPrompt(){
  el('feedbackPrompt')?.classList.add('hidden');
  document.body.classList.remove('feedback-prompt-open');
  if(currentUser?.id){try{sessionStorage.setItem('feedbackPromptDismissed:'+String(currentUser.id),'1')}catch(error){console.warn('Feedback prompt state unavailable:',error)}}
}
function openFeedbackFromPrompt(){
  dismissFeedbackPrompt();
  document.querySelector('.customer-feedback-card')?.scrollIntoView({block:'center'});
  el('feedbackRating')?.querySelector('.feedback-star')?.focus({preventScroll:true});
}

async function loadFeedback(){
  try{const data=await api('/feedback');renderFeedback(data)}
  catch(error){console.error('Feedback load failed:',error);if(el('feedbackMessage'))message('feedbackMessage','تعذر تحميل التقييمات حالياً','error')}
}
async function submitFeedback(){
  const displayName=el('feedbackName').value.trim(),text=el('feedbackText').value.trim(),button=el('feedbackSubmit');
  if(displayName.length<2)return message('feedbackMessage','يرجى كتابة الاسم الذي سيظهر','error');
  if(!text)return message('feedbackMessage','يرجى كتابة رأيك','error');
  button.disabled=true;
  try{
    await api('/feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({displayName,text,rating:selectedFeedbackRating})});
    el('feedbackText').value='';
    setFeedbackRating(5);
    message('feedbackMessage','تم نشر تقييمك مباشرة للجميع','success');
    await loadFeedback();
  }catch(error){message('feedbackMessage',error.message,'error')}
  finally{button.disabled=false}
}

function openCustomerMessageComposer(){
 if(!currentUser)return;
 el('customerMessageSender').textContent=currentUser.name||'العميل';
 el('customerMessageStatus').textContent='';
 el('customerMessageStatus').className='message';
 el('customerMessageComposer').classList.remove('hidden');
 document.body.classList.add('customer-message-compose-open');
 el('customerMessageText').focus();
}
function closeCustomerMessageComposer(){
 el('customerMessageComposer').classList.add('hidden');
 document.body.classList.remove('customer-message-compose-open');
 el('inAppMessageButton')?.focus();
}
async function submitCustomerMessage(){
 const text=el('customerMessageText').value.trim(),button=el('customerMessageSubmit');
 if(!text)return message('customerMessageStatus','يرجى كتابة رسالتك','error');
 button.disabled=true;
 try{
  const result=await api('/messages/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({body:text})});
  el('customerMessageText').value='';
  message('customerMessageStatus','تم إرسال رسالتك إلى الإدارة','success');
  if(result.conversationId){closeCustomerMessageComposer();await openCustomerConversation(result.conversationId)}
 }catch(error){message('customerMessageStatus',error.message,'error')}
 finally{button.disabled=false}
}

function updateCustomerMessageSelection(){
 const selectAll=el('selectAllCustomerMessages'),bulk=el('messageBulkBar');
 if(!selectAll||!bulk)return;
 const selectedCount=customerMessages.reduce((count,item)=>count+(selectedCustomerMessageIds.has(String(item._id))?1:0),0);
 selectAll.checked=customerMessages.length>0&&selectedCount===customerMessages.length;
 selectAll.indeterminate=selectedCount>0&&selectedCount<customerMessages.length;
 el('selectedCustomerMessagesCount').textContent=`${selectedCount} محددة`;
 el('deleteSelectedCustomerMessages').disabled=selectedCount===0;
 bulk.classList.toggle('hidden',customerMessages.length===0);
}
function renderConversationMessages(target,messages){
 target.innerHTML=messages.length?messages.map(item=>`<article class="conversation-message ${item.isMine?'mine':'theirs'}"><div class="conversation-message-meta"><strong>${escapeHtml(item.isMine?'أنت':item.senderName||'الإدارة')}</strong><time>${new Date(item.createdAt).toLocaleString('ar',{timeZone:'Asia/Jerusalem'})}</time></div><p>${escapeHtml(item.body)}</p></article>`).join(''):'<p class="muted">لا توجد رسائل بعد</p>';
 target.scrollTop=target.scrollHeight;
}
async function loadCustomerConversation(){
 const requested=activeCustomerConversationId;const data=await api(`/messages/conversations/${encodeURIComponent(requested)}`);if(requested!==activeCustomerConversationId)return;
 el('customerConversationMeta').textContent=data.data.customer?.name||'';
 renderConversationMessages(el('customerConversationMessages'),data.data.messages||[]);
}
async function openCustomerConversation(conversationId,notificationId,fromNotice=false){
 activeCustomerConversationId=String(conversationId||'');if(!activeCustomerConversationId)return;
 closeMessages();el('customerConversationStatus').textContent='';el('customerConversationStatus').className='message';
 try{
  if(notificationId)await api(`/messages/${encodeURIComponent(notificationId)}/read`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({read:true})});
  await loadCustomerConversation();if(activeCustomerConversationId!==String(conversationId))return false;el('customerConversationPanel').classList.remove('hidden');document.body.classList.add('conversation-open');if(!fromNotice){el('customerConversationReply').focus();await loadMessages()}return true;
 }catch(error){if(!fromNotice)alert(error.message);return false}
}
function closeCustomerConversation(){el('customerConversationPanel').classList.add('hidden');document.body.classList.remove('conversation-open');activeCustomerConversationId=''}
async function sendCustomerConversationReply(){
 const body=el('customerConversationReply').value.trim(),button=el('sendCustomerConversationReply');
 if(!body)return message('customerConversationStatus','يرجى كتابة ردك','error');
 button.disabled=true;
 try{await api(`/messages/conversations/${encodeURIComponent(activeCustomerConversationId)}/replies`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({body})});el('customerConversationReply').value='';message('customerConversationStatus','تم إرسال ردك','success');await loadCustomerConversation()}
 catch(error){message('customerConversationStatus',error.message,'error')}finally{button.disabled=false}
}

function renderCustomerMessages(){
 const list=el('messagesList');
 list.innerHTML=customerMessages.length?customerMessages.map(item=>{
  const id=escapeHtml(item._id),isRead=Boolean(item.readAt),selected=selectedCustomerMessageIds.has(String(item._id));
  return `<article data-notice="${id}" class="message-item customer-message-item ${isRead?'':'unread'}">
    <div class="customer-message-top"><label class="customer-message-select"><input type="checkbox" data-message-select value="${id}" ${selected?'checked':''} aria-label="اختيار الرسالة: ${escapeHtml(item.title)}"></label><span class="customer-message-status ${isRead?'is-read':'is-unread'}">${isRead?'مقروءة':'غير مقروءة'}</span></div>
    <div class="customer-message-heading"><h3>${escapeHtml(item.title)}</h3><time>${new Date(item.createdAt).toLocaleString('ar',{timeZone:'Asia/Jerusalem'})}</time></div>
    <p>${escapeHtml(item.body)}</p>
    ${item.tag?.startsWith('club-birthday-')?'<button type="button" onclick="Club.goToClub()">בחירת ההטבה שלי</button>':''}
    ${item.tag?.startsWith('rebook-') || item.tag?.startsWith('waitlist-') ? '<button type="button" data-message-action="booking" data-message-id="'+id+'">احجز موعدك الآن</button>' : ''}
    ${item.url?.endsWith('#club') && !item.tag?.startsWith('club-birthday-') ? '<button type="button" onclick="Club.goToClub()">بطاقة الزيارات</button>' : ''}
    <div class="customer-message-actions">
      ${item.conversationId?`<button type="button" class="secondary compact" data-message-action="conversation" data-conversation-id="${escapeHtml(item.conversationId)}" data-message-id="${id}">فتح المحادثة والرد</button>`:'' }<button type="button" class="secondary compact" data-message-action="${isRead?'unread':'read'}" data-message-id="${id}">${isRead?'تحديد كغير مقروءة':'تأكيد القراءة'}</button>
      <button type="button" class="danger compact" data-message-action="delete" data-message-id="${id}">حذف</button>
    </div>
  </article>`
 }).join(''):'<p class="muted empty-messages">لا توجد رسائل بعد</p>';
 updateCustomerMessageSelection();
}
async function loadMessages(){
 try{
  const data=await api('/messages');
  customerMessages=Array.isArray(data.data)?data.data:[];
  const available=new Set(customerMessages.map(item=>String(item._id)));
  selectedCustomerMessageIds.forEach(id=>{if(!available.has(id))selectedCustomerMessageIds.delete(id)});
  const unreadCount=Number(data.unreadCount)||0;
  el('messagesBadge').textContent=unreadCount>99?'99+':String(unreadCount);
  el('messagesBadge').classList.toggle('hidden',!unreadCount);
  el('messagesBadge').setAttribute('aria-label',`${unreadCount} رسائل غير مقروءة`);
  el('messagesUnreadCount').textContent=`${unreadCount} غير مقروءة`;
  el('messagesUnreadCount').classList.toggle('hidden',!unreadCount);
  renderCustomerMessages();
 }catch(error){console.error('Messages load failed:',error)}
}
async function setCustomerMessageReadState(id,read){
 try{await api(`/messages/${encodeURIComponent(id)}/read`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({read})});await loadMessages()}
 catch(error){alert(error.message)}
}
async function deleteCustomerMessage(id){
 if(!confirm('هل تريد حذف هذه الرسالة؟'))return;
 try{await api(`/messages/${encodeURIComponent(id)}`,{method:'DELETE'});selectedCustomerMessageIds.delete(String(id));await loadMessages()}
 catch(error){alert(error.message)}
}
async function deleteSelectedCustomerMessages(){
 const ids=customerMessages.map(item=>String(item._id)).filter(id=>selectedCustomerMessageIds.has(id));
 if(!ids.length||!confirm(`هل تريد حذف ${ids.length} رسالة محددة؟`))return;
 try{await api('/messages',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});selectedCustomerMessageIds.clear();await loadMessages()}
 catch(error){alert(error.message)}
}
function handleCustomerMessageAction(event){
 const button=event.target.closest('[data-message-action]');if(!button)return;
 const id=button.dataset.messageId,action=button.dataset.messageAction;
 if(action==='booking'){const item=customerMessages.find(m=>String(m._id)===id);if(item){window.NotificationInbox.booking(item);if(!item.readAt)setCustomerMessageReadState(id,true)}return}if(action==='delete')deleteCustomerMessage(id);else if(action==='conversation')openCustomerConversation(button.dataset.conversationId,id);else setCustomerMessageReadState(id,action==='read');
}
async function openMessages(){await loadMessages();el('messagesPanel').classList.remove('hidden');document.body.classList.add('messages-open')}
function closeMessages(){el('messagesPanel').classList.add('hidden');document.body.classList.remove('messages-open')}

function openLogoutConfirmation(){
 closeCustomerNavigation();
 el('logoutConfirmDialog').classList.remove('hidden');
 document.body.classList.add('logout-confirm-open');
 el('cancelLogoutButton').focus();
}
function closeLogoutConfirmation(){
 el('logoutConfirmDialog').classList.add('hidden');
 document.body.classList.remove('logout-confirm-open');
 el('customerMenuButton').focus();
}
function closeCustomerNavigation(){el('customerNavDrawer').classList.remove('is-open');el('customerNavDrawer').setAttribute('aria-hidden','true');el('customerNavBackdrop').classList.add('hidden');el('customerMenuButton').setAttribute('aria-expanded','false');document.body.classList.remove('customer-nav-open')}
function openCustomerNavigation(){el('customerNavDrawer').classList.add('is-open');el('customerNavDrawer').setAttribute('aria-hidden','false');el('customerNavBackdrop').classList.remove('hidden');el('customerMenuButton').setAttribute('aria-expanded','true');document.body.classList.add('customer-nav-open')}
function setupCustomerNavigation(){
 el('customerMenuButton').addEventListener('click',()=>{if(el('customerNavDrawer').classList.contains('is-open'))closeCustomerNavigation();else openCustomerNavigation()});
 el('customerNavClose').addEventListener('click',closeCustomerNavigation);
 el('customerNavBackdrop').addEventListener('click',closeCustomerNavigation);
 el('customerNavDrawer').addEventListener('click',event=>{const button=event.target.closest('[data-customer-nav]');if(!button)return;closeCustomerNavigation();if(button.dataset.customerNav==='appointments')el('myAppointments').scrollIntoView({behavior:'smooth',block:'start'})});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'){closeCustomerNavigation();closeLogoutConfirmation()}});
}
document.addEventListener('DOMContentLoaded',async()=>{el('date').min=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jerusalem'});setupCustomerNavigation();el('inAppMessageButton').onclick=openCustomerMessageComposer;el('closeCustomerMessage').onclick=closeCustomerMessageComposer;el('customerMessageSubmit').onclick=submitCustomerMessage;el('closeCustomerConversation').onclick=closeCustomerConversation;el('sendCustomerConversationReply').onclick=sendCustomerConversationReply;el('customerConversationPanel').addEventListener('click',event=>{if(event.target===el('customerConversationPanel'))closeCustomerConversation()});el('customerMessageComposer').addEventListener('click',event=>{if(event.target===el('customerMessageComposer'))closeCustomerMessageComposer()});el('enterButton').onclick=enterApp;setupAuth();el('logoutButton').onclick=openLogoutConfirmation;el('cancelLogoutButton').onclick=closeLogoutConfirmation;el('confirmLogoutButton').onclick=logout;el('logoutConfirmDialog').addEventListener('click',event=>{if(event.target===el('logoutConfirmDialog'))closeLogoutConfirmation()});el('messagesButton').onclick=()=>{closeCustomerNavigation();openMessages()};el('customerRefreshButton').onclick=()=>{closeCustomerNavigation();refreshCustomerData()};el('closeMessages').onclick=closeMessages;el('feedbackPromptClose').onclick=dismissFeedbackPrompt;el('feedbackPromptLater').onclick=dismissFeedbackPrompt;el('feedbackPromptNow').onclick=openFeedbackFromPrompt;el('feedbackPrompt').addEventListener('click',event=>{if(event.target===el('feedbackPrompt'))dismissFeedbackPrompt()});document.addEventListener('keydown',event=>{if(event.key==='Escape'){if(!el('feedbackPrompt').classList.contains('hidden'))dismissFeedbackPrompt();if(!el('customerMessageComposer').classList.contains('hidden'))closeCustomerMessageComposer();if(!el('customerConversationPanel').classList.contains('hidden'))closeCustomerConversation()}});el('messagesPanel').addEventListener('click',event=>{if(event.target===el('messagesPanel'))closeMessages()});el('messagesList').addEventListener('click',handleCustomerMessageAction);el('messagesList').addEventListener('change',event=>{const checkbox=event.target.closest('[data-message-select]');if(!checkbox)return;const id=String(checkbox.value);if(checkbox.checked)selectedCustomerMessageIds.add(id);else selectedCustomerMessageIds.delete(id);updateCustomerMessageSelection()});el('selectAllCustomerMessages').addEventListener('change',event=>{selectedCustomerMessageIds.clear();if(event.target.checked)customerMessages.forEach(item=>selectedCustomerMessageIds.add(String(item._id)));renderCustomerMessages()});el('deleteSelectedCustomerMessages').onclick=deleteSelectedCustomerMessages;navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='fadila-message'&&currentUser){loadMessages();loadFeedback();if(activeCustomerConversationId&&!el('customerConversationPanel').classList.contains('hidden'))loadCustomerConversation()}});el('enableNotifications').onclick=enablePush;el('bookingToggle').onclick=()=>setBookingFormOpen(el('bookingToggle').getAttribute('aria-expanded')!=='true');setBookingFormOpen(false);el('service').onchange=loadSlots;el('date').onchange=loadSlots;el('bookButton').onclick=book;el('repeatLastBooking').onclick=repeatLastBooking;el('joinWaitlistButton').onclick=joinWaitlist;el('feedbackSubmit').onclick=submitFeedback;el('feedbackRating').addEventListener('click',event=>{const button=event.target.closest('.feedback-star');if(button)setFeedbackRating(button.dataset.rating)});setFeedbackRating(5);if(token()){try{const data=await api('/auth/me');sessionUser=data.user}catch{sessionUser=null}}if(window.FadilaNotice.suffix())await enterApp()});
document.addEventListener('DOMContentLoaded',()=>{
 el('instagramFollowClose').onclick=()=>closeInstagramFollowPrompt(true);
 el('instagramFollowLater').onclick=()=>closeInstagramFollowPrompt(true);
 el('instagramFollowConfirm').onclick=confirmInstagramFollow;
 el('instagramFollowPrompt').addEventListener('click',event=>{if(event.target===el('instagramFollowPrompt'))closeInstagramFollowPrompt(true)});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!el('instagramFollowPrompt').classList.contains('hidden'))closeInstagramFollowPrompt(true)});
});
