// A step at a time. Keep the original form fields as the source for rewards and links.
window.Booking=(()=>{
 const get=id=>document.getElementById(id);
 const service=get('service'),date=get('date'),time=get('time'),wait=get('waitSheet');
 const zone='Asia/Jerusalem';
 const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:zone}).format(new Date());
 const label=(key,options)=>new Intl.DateTimeFormat(Salon.tr('ar-u-nu-latn','he-IL'),{...options,timeZone:zone}).format(new Date(key+'T12:00:00Z'));
 const offset=(day,count)=>new Date(Date.parse(day+'T12:00:00Z')+count*86400000).toISOString().slice(0,10);
 let first,stage='services',request=0,saving=false,waiting=false;
 const notice=(text='',type='error')=>message('bookingMessage',text,type);
 function btn(text,handler){
   const node=document.createElement('button');node.type='button';node.textContent=text;node.onclick=handler;return node;
 }
 function services(list){
   const selected=service.value;
   const grid=get('servicesList');grid.replaceChildren();service.replaceChildren(new Option('',''));
   for(const item of list){
     service.add(new Option(item.name,item.name));
     const b=btn('',()=>select(item.name));
     b.innerHTML=Salon.icon('cut')+'<div><strong dir="auto">'+escapeHtml(item.name)+'</strong><small>'+Number(item.duration)+' '+Salon.tr('دقيقة','דקות')+'</small></div><bdi>₪'+Number(item.price)+'</bdi>'+Salon.icon('forward');
     grid.append(b);
   }
   if(list.some(s=>s.name===selected))service.value=selected;
   if(!list.length){
     grid.textContent=Salon.tr('لا توجد خدمات متاحة حالياً','אין שירותים זמינים כרגע');
     grid.append(btn(Salon.tr('تحديث البيانات','רענון'),async function(){
       this.disabled=true;
       try{await loadServices()}catch{notice('تعذر تحميل الخدمات')}finally{this.disabled=false}
     }));
   }
 }
 function display(next){
   stage=next;notice();
   get('bookingTitle').textContent=({services:'اختر الخدمة',slots:'اختار موعدك',review:'تأكيد الموعد'})[next];
   get('servicesList').hidden=next!=='services';get('schedule').hidden=next==='services';
   get('availability').hidden=next!=='slots';get('review').hidden=next!=='review';
   window.scrollTo(0,0);
 }
 function hide(){
   ++request;if(wait.open)wait.close();get('bookingCard').classList.add('hidden');
 }
 function open(){
   if(saving||waiting)return;
   ++request;Salon.page('book');services(customerServices);display('services');
   service.value='';date.value='';time.value='';Club.booking();
 }
 async function select(name,day=undefined,wanted=undefined,reward=undefined){
   if(saving||waiting)return;
   if(document.body.dataset.view!=='book')open();
   const chosen=customerServices.find(s=>s.name===name);
   if(!chosen){display('services');notice('الخدمة السابقة لم تعد متاحة، اختر خدمة أخرى');return}
   service.value=chosen.name;
   date.min=today();date.value=day||date.min;
   if(!date.value||date.value<date.min)date.value=date.min;
   first=date.value;
   get('selectedService').textContent=chosen.name;
   get('selectedCost').textContent=chosen.duration+' '+Salon.tr('دقيقة','דקות')+' · ₪'+chosen.price;
   Club.booking(reward);display('slots');await slots(day===date.value?wanted:undefined);
 }
 function days(){
   const strip=get('dateStrip');strip.replaceChildren();
   const last=offset(first,4),crossYear=first.slice(0,4)!==last.slice(0,4);
   const month=key=>label(key,{month:'long',year:'numeric'});
   get('monthLabel').textContent=first.slice(0,7)===last.slice(0,7)?month(first):
     (crossYear?month(first):label(first,{month:'long'}))+' – '+month(last);
   get('prevDays').disabled=first<=today();
   for(let i=0;i<5;i++){
     const key=offset(first,i);
     const button=btn(label(key,{weekday:'short'}),()=>{date.value=key;slots()});
     const number=document.createElement('strong');
     number.textContent=Number(key.slice(-2));button.append(number);
     button.setAttribute('aria-label',label(key,{weekday:'long',month:'long',day:'numeric'}));
     button.setAttribute('aria-pressed',String(key===date.value));strip.append(button);
   }
 }
 function choose(value){
   time.value=value;
   for(const button of get('slotGrid').querySelectorAll('button[data-time]'))button.setAttribute('aria-pressed',String(button.dataset.time===value));
   get('reviewBooking').disabled=!time.value;
 }
 function times(values,wanted){
   const grid=get('slotGrid');grid.replaceChildren();
   time.replaceChildren(new Option('',''));
   for(const value of values){
     time.add(new Option(value,value));
     const b=btn(value,()=>choose(value));b.dataset.time=value;b.dir='ltr';grid.append(b);
   }
   choose(values.includes(wanted)?wanted:'');
   if(!values.length)grid.textContent=Salon.tr('لا توجد مواعيد متاحة في هذا اليوم','אין תורים פנויים ביום הזה');
   if(wanted&&!time.value)notice('هذا الموعد لم يعد متاحاً. اختر وقتاً آخر.');
   if(time.value)grid.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
 }
 async function slots(wanted){
   const index=++request,day=date.value,name=service.value;
   const grid=get('slotGrid');
   notice();get('waitlistJoinBox').classList.add('hidden');time.replaceChildren();choose('');
   grid.replaceChildren();
   if(!day||day<today()||!name){notice('يرجى اختيار تاريخ صالح');return}
   if(!first||day<first||day>offset(first,4))first=day;
   days();grid.textContent=Salon.tr('جارٍ البحث…','מחפש שעות…');
   try{
     const res=await api('/appointments/available/'+day+'?service='+encodeURIComponent(name),{cache:'no-store',signal:AbortSignal.timeout(15000)});
     if(request!==index||date.value!==day||name!==service.value)return;
     if(!Array.isArray(res.availableSlots))throw Error();
     times(res.availableSlots,wanted);
     get('waitlistJoinBox').classList.toggle('hidden',currentUser?.role!=='customer');
   }catch{
     if(index!==request)return;
     grid.replaceChildren(btn(Salon.tr('حاول مرة أخرى','לנסות שוב'),()=>slots()));
     notice('تعذّر تحميل الساعات');
   }
 }
 function waitlist(){
   if(!date.value||!service.value||waiting)return;
   for(const b of wait.querySelectorAll('[data-period]'))b.setAttribute('aria-pressed','false');
   get('waitSummary').textContent=service.value+' · '+label(date.value,{weekday:'long',day:'numeric',month:'long'});
   get('waitStatus').textContent='';get('waitSend').disabled=true;wait.showModal();
 }
 const periods=()=>[...wait.querySelectorAll('[data-period][aria-pressed=true]')].map(b=>b.dataset.period);
 async function sendWait(){
   const selected=periods();if(!selected.length||waiting)return;
   waiting=true;for(const b of wait.querySelectorAll('button'))b.disabled=true;
   try{
     const result=await api('/appointments/waitlist',{method:'POST',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({date:date.value,service:service.value,periods:selected}),signal:AbortSignal.timeout(15000)});
     wait.close();
     if(selected.every(p=>result.data?.periods?.includes(p)))notice('تم حفظ أوقات الانتظار. سنخبرك إذا توفّر موعد مناسب.','success');
     else notice('تم تسجيل اليوم كاملاً. لم يتم تأكيد تفضيلات الوقت.');
     get('bookingMessage').scrollIntoView({block:'nearest'});
   }catch(e){get('waitStatus').textContent=e.message}
   finally{waiting=false;for(const b of wait.querySelectorAll('button'))b.disabled=false}
 }
 async function submit(){
   if(saving||stage!=='review'||!time.value||!date.value||!service.value)return;
   const payload={rewardIds:Club.selectedIds(),service:service.value,date:date.value,time:time.value,notes:get('bookingNotes').value.trim()};
   saving=true;get('bookingCard').inert=true;get('bookButton').disabled=true;
   try{
     await api('/appointments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   }catch(e){
     saving=false;get('bookingCard').inert=false;get('bookButton').disabled=false;
     display('slots');await slots();notice(e.message);get('bookingMessage').scrollIntoView({block:'nearest'});return;
   }
   // A failed refresh must not look like a failed booking and invite a duplicate.
   get('bookingNotes').value='';time.replaceChildren();display('services');
   saving=false;get('bookingCard').inert=false;get('bookButton').disabled=false;
   Salon.page('home');message('homeStatus','تم تأكيد موعدك بنجاح','success');
   setTimeout(()=>message('homeStatus',''),7000);
   await Promise.allSettled([loadAppointments(),Club.load(false)]);
   if(document.body.dataset.view==='home'&&!document.body.classList.contains('messages-open'))maybeShowInstagramFollowPrompt();
 }
 function setup(){
   get('bookingToggle').onclick=()=>Salon.page('home');
   get('stepBack').onclick=()=>stage==='services'?Salon.page('home'):display(stage==='review'?'slots':'services');
   get('changeService').onclick=()=>display('services');
   get('reviewBooking').onclick=()=>{
     if(!time.value)return;
     get('chosenDate').textContent=label(date.value,{weekday:'long',day:'numeric',month:'long',year:'numeric'})+' · '+time.value;
     display('review');
   };
   date.onchange=()=>{first=date.value;slots()};
   date.parentElement.onclick=e=>{if(e.target!==date&&date.showPicker){e.preventDefault();try{date.showPicker()}catch{date.focus()}}};
   for(const [id,delta] of [['prevDays',-5],['nextDays',5]]){
     get(id).onclick=()=>{first=offset(first,delta);if(first<today())first=today();date.value=first;slots()};
   }
   wait.oncancel=e=>{if(waiting)e.preventDefault()};
   get('waitCancel').onclick=()=>wait.close();get('waitSend').onclick=sendWait;
   for(const button of wait.querySelectorAll('[data-period]'))button.onclick=()=>{
     button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
     get('waitSend').disabled=!periods().length;
   };
 }
 return {setup,open,hide,slots,services,select,wait:waitlist,submit,repeat:()=>select(Salon.last()?.service)};
})();
