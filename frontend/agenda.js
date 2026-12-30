// The owner drafts a whole schedule. No request is sent while dragging.
const Agenda=(()=>{
 const px=3, snap=n=>Math.round(n/5)*5, min=t=>minutesFromTime(t), clock=m=>timeFromMinutes(m);
 const clamp=(n,low,high)=>Math.max(low,Math.min(high,n));
 const fmt=a=>a.time+' – '+clock(min(a.time)+a.duration);
 const changed=()=>Object.keys(timelinePendingChanges);
 const date=()=>$('filterDate').value;
 const draft=id=>id.startsWith('draft-');
 let undo=[],saving=false,localErrors=[],layout,selected,base=[];
 const rows=()=>base.filter(a=>a.status!=='cancelled').map(a=>({...a,date:appointmentDateString(a),...timelinePendingChanges[a._id]}))
  .concat(changed().filter(draft).map(id=>timelinePendingChanges[id]));
 function hours(d){
  const list=businessSettings.dateOverrides||[];
  return list.find(h=>h.date===d)||list.find(h=>h.startDate<=d&&h.endDate>=d)||
   businessSettings.workingHours?.[Object.keys(days)[new Date(d+'T12:00:00Z').getUTCDay()]];
 }
 function calculate(all,h,d){
  const events=all.filter(a=>a.date===d).map(a=>({a,start:min(a.time),end:min(a.time)+a.duration})).sort((x,y)=>x.start-y.start);
  const breaks=(h?.breaks||[]).map(b=>({start:min(b.start),end:min(b.end)}));
  const start=h?.enabled?min(h.start):0, end=h?.enabled?min(h.end):0;
  const conflicts=[],bad=new Set();
  let shown=a=>a.customerName+' ('+fmt(a)+')';
  for(const [i,p] of events.entries()){
   const a=p.a;
   if(timelinePendingChanges[a._id]){
    const error=!h?.enabled?'المحل مغلق':p.start<start||p.end>end?'خارج ساعات العمل':
       breaks.some(b=>b.start<p.end&&b.end>p.start)?'يتداخل مع الاستراحة':'';
    if(error){bad.add(a._id);conflicts.push({id:a._id,text:d+' · '+shown(a)+' · '+error})}
   }
   for(const q of events.slice(i+1)){
    if(q.start>=p.end)break;
    if(!timelinePendingChanges[a._id]&&!timelinePendingChanges[q.a._id])continue;
    const id=timelinePendingChanges[q.a._id]?q.a._id:a._id;
    bad.add(a._id);bad.add(q.a._id);
    conflicts.push({id,text:d+' · '+shown(a)+' ↔ '+shown(q.a)+' · تعارض '+(Math.min(p.end,q.end)-q.start)+' دقيقة'});
   }
  }
  const gaps=[],blocked=[...events,...breaks].sort((a,b)=>a.start-b.start);
  let cursor=start;
  for(const b of blocked){
   if(cursor>=end)break;
   if(b.start>cursor)gaps.push([cursor,Math.min(b.start,end)]);
   cursor=Math.max(cursor,b.end);
  }
  if(cursor<end)gaps.push([cursor,end]);
  const length=items=>items.reduce((n,[s,e])=>n+e-s,0);
  const free=length(gaps),work=end-start-length(breaks.map(b=>[Math.max(start,b.start),Math.min(end,b.end)]).filter(([s,e])=>s<e));
  return {events,conflicts,bad,gaps,start,end,free,percent:work>0?clamp(Math.round(100*(1-free/work)),0,100):0};
 }
 function open(){
  if(!date())return alert('اختر تاريخًا أولًا');
  base=appointments.map(a=>({...a}));
  $('timelineDateLabel').textContent=new Date(date()+'T12:00:00').toLocaleDateString('ar',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  $('timelineModal').classList.remove('hidden');document.body.classList.add('timeline-open');
  render();
  $('timelineScroll').scrollTop=Math.max(0,(layout.events[0]?.start||layout.start||480)*px-48);
 }
 function close(){
  if(saving||changed().length&&!confirm('إلغاء كل التعديلات غير المحفوظة؟'))return;
  timelinePendingChanges={};undo=[];base=[];
  $('timelineModal').classList.add('hidden');document.body.classList.remove('timeline-open');
 }
 function stage(id,patch){
  undo.push({...timelinePendingChanges});
  if(!patch)delete timelinePendingChanges[id];
  else if(draft(id))timelinePendingChanges[id]={...timelinePendingChanges[id],...patch,_id:id};
  else{
   const a=base.find(item=>item._id===id);
   const c={date:appointmentDateString(a),time:a.time,duration:a.duration,version:a.__v??0,...timelinePendingChanges[id],...patch};
   if(c.date===appointmentDateString(a)&&c.time===a.time&&c.duration===a.duration)delete timelinePendingChanges[id];
   else timelinePendingChanges[id]=c;
  }
  render();
 }
 function status(text='',error=false){
  const output=$('timelineMessage');
  output.textContent=text||(!localErrors.length&&changed().length?'تغييرات بانتظار الحفظ: '+changed().length:'');
  output.className=error?'message error':'message';
  for(const issue of localErrors){
   const link=document.createElement('button');link.type='button';link.className='agenda-problem';link.textContent=issue.text+' · تعديل';
   link.onclick=()=>edit(rows().find(a=>a._id===issue.id));output.append(link);
  }
  $('applyTimelineChanges').classList.toggle('hidden',!changed().length);
  $('applyTimelineChanges').disabled=saving||!!localErrors.length;
  $('agendaUndo').disabled=saving||!undo.length;
 }
 function render(){
  const grid=$('timelineGrid'),all=rows(),d=date();
  layout=calculate(all,hours(d),d);
  localErrors=layout.conflicts.slice();
  for(const other of new Set(changed().map(id=>timelinePendingChanges[id].date))){
   if(other!==d)localErrors.push(...calculate(all,hours(other),other).conflicts);
  }
  $('agendaSummary').textContent=hours(d)?.enabled?'الإشغال '+layout.percent+'٪  ·  متاح '+layout.free+' دقيقة':'المحل مغلق';
  grid.style.height=(1440*px)+'px';
  let html='';
  for(let i=0;i<1440;i+=15)html+='<div class="timeline-tick '+(i%60?'quarter':'hour')+'" style="top:'+i*px+'px">'+(i%30?'':'<span dir="ltr">'+clock(i)+'</span>')+'</div>';
  for(const [s,e] of layout.gaps){
   html+='<button type="button" class="agenda-free" aria-label="إضافة موعد '+clock(s)+'" data-at="'+s+'" style="top:'+s*px+'px;height:'+(e-s)*px+'px">'+
     ((e-s)>=15?'<span dir="ltr">'+clock(s)+' – '+clock(e)+'</span> · '+(e-s)+' د  ＋':'＋')+'</button>';
  }
  for(const {a,start} of layout.events){
   const id=a._id,active=['confirmed','pending'].includes(a.status)&&!a.customerArrivedAt&&!a.clubSettled;
   html+='<div tabindex="0" role="button" data-id="'+id+'" class="timeline-appointment '+a.status+(a.duration<17?' agenda-short':'')+
    (timelinePendingChanges[id]?' has-pending-change':'')+(layout.bad.has(id)?' agenda-overlap':'')+(active?'':' agenda-locked')+'" style="top:'+start*px+'px;height:'+a.duration*px+'px">'+
    '<div class="agenda-caption"><strong><bdi>'+safe(a.customerName)+'</bdi> · <bdi dir="ltr">'+fmt(a)+'</bdi></strong><small>'+safe(a.service)+' · '+a.duration+' د</small></div>'+
    (active?'<button class="secondary agenda-edit" type="button">تعديل</button><div class="timeline-resize-handle" role="separator" aria-label="اسحب لتغيير مدة الموعد"></div>':'<small>'+safe(statusLabel(a.status))+'</small>')+'</div>';
  }
  grid.innerHTML=html;
  grid.querySelectorAll('[data-at]').forEach(btn=>btn.onclick=e=>{
   const time=Number(btn.dataset.at);
   const m=e.detail?time+Math.floor((e.clientY-btn.getBoundingClientRect().top)/px/5)*5:time;
   add(m);
  });
  grid.querySelectorAll('[data-id]').forEach(node=>{
   const a=all.find(item=>item._id===node.dataset.id);
   if(node.classList.contains('agenda-locked'))return;
   node.querySelector('button').onclick=()=>edit(a);
   node.onkeydown=e=>{if(e.target===node&&['Enter',' '].includes(e.key)){e.preventDefault();edit(a)}};
   node.onpointerdown=e=>drag(e,node,a);
  });
  status();
 }
 function drag(event,node,a){
  if(saving||event.target.closest('button')||!event.isPrimary||event.button!==0)return;
  event.preventDefault();
  const resize=!!event.target.closest('.timeline-resize-handle'),initial=min(a.time),y=event.clientY;
  let time=initial,duration=a.duration;
  node.setPointerCapture(event.pointerId);node.classList.add('dragging');
  node.onpointermove=e=>{
   const delta=snap((e.clientY-y)/px);
   if(resize)duration=clamp(a.duration+delta,5,Math.min(720,1440-initial));
   else time=clamp(initial+delta,0,1440-duration);
   node.style.top=time*px+'px';node.style.height=duration*px+'px';
   const str=clock(time)+' – '+clock(time+duration);
   node.querySelector('strong').textContent=a.customerName+' · '+str;
   node.querySelector('small').textContent=a.service+' · '+duration+' د';
   $('timelineMessage').textContent=str+' · '+duration+' دقيقة';
  };
  node.onpointercancel=()=>render();
  node.onpointerup=()=>{
   if(time===initial&&duration===a.duration){render();if(!resize)edit(a);return}
   stage(a._id,{time:clock(time),duration});
  };
 }
 function add(start){
  const now=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  const floor=date()===getTodayInJerusalem()?min(now)+1:0;
  if(start===undefined)start=layout.gaps.map(([s,e])=>[Math.ceil(Math.max(s,floor)/5)*5,e]).find(([s,e])=>e-s>=5)?.[0];
  if(start===undefined||date()<getTodayInJerusalem())return status('لا توجد فترة متاحة في هذا اليوم',true);
  edit({_id:'draft-'+crypto.randomUUID(),date:date(),time:clock(start),duration:services[0]?.duration||30,service:services[0]?.name||''});
 }
 function edit(a){
  if(!a)return;
  selected=a;
  const isNew=draft(a._id);
  $('slotTitle').textContent=isNew?'موعد جديد':a.customerName;
  $('slotNew').hidden=!isNew;
  $('slotRemove').hidden=!timelinePendingChanges[a._id];
  $('slotWhen').value=a.date;$('slotTime').value=a.time;$('slotDuration').value=a.duration;
  $('slotError').textContent='';
  const prev=rows().filter(b=>b.date===a.date&&b._id!==a._id&&b.time<a.time).sort((x,y)=>y.time.localeCompare(x.time))[0];
  $('slotSnap').hidden=!prev;
  $('slotSnap').onclick=()=>{$('slotTime').value=clock(min(prev.time)+prev.duration);preview()};
  if(isNew){
   $('slotService').innerHTML=services.map(s=>'<option>'+safe(s.name)+'</option>').join('');
   $('slotService').value=a.service;
   $('slotCustomer').innerHTML='<option value="">اختر زبونًا</option><option value="guest">زبون لمرة واحدة</option>'+
     customers.filter(c=>c.active).map(c=>'<option value="'+safe(c.id)+'">'+safe(c.name)+' · '+safe(c.phone)+'</option>').join('');
   $('slotCustomer').value=a.guest?'guest':a.customerId||'';
   $('guestName').value=a.name||'';$('guestPhone').value=a.phone||'';
  }
  $('slotGuest').hidden=!isNew||!a.guest;
  preview();$('slotEdit').showModal();
 }
 function preview(){
  const value=$('slotTime').value,n=Number($('slotDuration').value);
  $('slotEnd').textContent=value&&n>0?'نهاية الموعد '+clock(min(value)+n):'';
 }
 function prepare(){
  const a=selected,patch={date:$('slotWhen').value,time:$('slotTime').value,duration:Number($('slotDuration').value)};
  const error=text=>$('slotError').textContent=text;
  if(!patch.date||!patch.time||min(patch.time)%5||patch.duration<5||patch.duration>720||patch.duration%5||min(patch.time)+patch.duration>1440)return error('تحقّق من الوقت والمدة بفواصل 5 دقائق');
  if(draft(a._id)){
   const id=$('slotCustomer').value,guest=id==='guest',user=customers.find(c=>c.id===id),service=$('slotService').value;
   const name=$('guestName').value.trim(),phone=$('guestPhone').value.trim();
   if(!service||(!guest&&!user)||(guest&&(name.length<2||!/^05\d{8}$/.test(phone))))return error('اختر الخدمة وتحقّق من بيانات الزبون');
   Object.assign(patch,{guest,service,name:guest?name:'',phone:guest?phone:'',customerId:guest?'':id,customerName:guest?name:user.name,customerPhone:guest?phone:user.phone,status:'confirmed'});
  }
  $('slotEdit').close();stage(a._id,patch);
  if(patch.date===date())$('timelineScroll').scrollTop=min(patch.time)*px-55;
 }
 async function save(){
  if(saving||!changed().length||localErrors.length)return;
  const notifyCustomer=await chooseCustomerNotification(changed().length);
  if(notifyCustomer===null)return;
  const changes=changed().map(id=>({...timelinePendingChanges[id],id}));
  const reminders=rows().filter(a=>timelinePendingChanges[a._id]&&a.customerPhone);
  saving=true;$('timelineModal').inert=true;status('جارٍ الحفظ…');
  try{
   await api('/appointments/agenda',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({changes,notifyCustomer})});
   timelinePendingChanges={};undo=[];
   try{
    await loadAppointments();base=appointments.map(a=>({...a}));render();
    status('تم الحفظ '+(notifyCustomer?'مع طلب إشعار العملاء':'بدون إشعار'));
    if(notifyCustomer)for(const a of reminders)offerWhatsAppReminder(a,a,draft(a._id));
   }catch{closeAfterRefreshError()}
  }catch(e){
   status(e.message,true);
   for(const el of $('timelineGrid').querySelectorAll('[data-id]'))if(e.ids?.includes(el.dataset.id))el.classList.add('agenda-overlap');
  }finally{saving=false;$('timelineModal').inert=false;$('applyTimelineChanges').disabled=!!localErrors.length}
 }
 function closeAfterRefreshError(){
  $('timelineModal').classList.add('hidden');document.body.classList.remove('timeline-open');alert('تم الحفظ. حدّث الصفحة لعرض الجدول الجديد');
 }
 async function history(){
  $('agendaLog').showModal();const list=$('agendaEntries');list.textContent='جارٍ التحميل…';
  const label=v=>v?v.date+' '+v.time+' · '+v.duration+' د · '+v.service+' · '+statusLabel(v.status):'—';
  try{
   const logs=await api('/appointments/agenda/history');
   list.innerHTML=logs.length?logs.map(r=>'<article><strong>'+safe(r.customerName)+'</strong> · '+new Date(r.at).toLocaleString('ar',{timeZone:'Asia/Jerusalem'})+'<br>'+safe(label(r.before))+'<br>← '+safe(r.after?label(r.after):'محذوف')+'</article>').join(''):'لا تعديلات مسجّلة بعد';
  }catch(e){list.textContent=e.message}
 }
 function setup(){
  $('agendaHistory').onclick=history;
  $('agendaUndo').onclick=()=>{if(undo.length){timelinePendingChanges=undo.pop();render()}};
  $('agendaAdd').onclick=()=>add();
  $('slotTime').oninput=$('slotDuration').oninput=preview;
  $('slotService').onchange=()=>{$('slotDuration').value=services.find(s=>s.name===$('slotService').value)?.duration||30;preview()};
  $('slotCustomer').onchange=()=>{$('slotGuest').hidden=$('slotCustomer').value!=='guest'};
  $('slotEdit').querySelector('form').onsubmit=e=>{if(!e.submitter){e.preventDefault();prepare()}};
  $('slotWhen').onchange=()=>{$('slotSnap').hidden=$('slotWhen').value!==selected.date||!rows().some(b=>b.date===selected.date&&b.time<selected.time)};
  $('slotPrepare').onclick=prepare;
  $('slotRemove').onclick=()=>{$('slotEdit').close();stage(selected._id,null)};
  window.addEventListener('beforeunload',e=>{if(changed().length){e.preventDefault();e.returnValue=''}});
 }
 return {open,close,save,setup,calculate};
})();
