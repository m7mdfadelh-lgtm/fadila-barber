// Shared navigation and the customer home. Never copy account data into local storage.
window.Salon=(()=>{
 const by=id=>document.getElementById(id);
 const paths={
  bell:'M4 17h16l-2-3V9a6 6 0 0 0-12 0v5z M10 20q2 2.5 4 0',
  calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2z M7 3v4m10-4v4 M3 10h18M8 15h2m4 0h2',
  chat:'M5 18l-2 3 6-2a9 8 0 1 0-4-1z M8 10h8M8 14h5',
  menu:'M3 4h7v6H3zM14 4h7v6h-7zM3 14h7v6H3zM14 14h7v6h-7z',
  home:'M3 10l9-8 9 8v11h-6v-7H9v7H3z',
  cut:'M8 15L19 2M16 15L5 2 M9.4 18a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 1 1 6.4 0M21 18a3.2 3.2 0 1 1-6.4 0 3.2 3.2 0 1 1 6.4 0',
  person:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 0 1 16 0z',
  close:'M5 5l14 14M5 19L19 5',back:'M9 5l7 7-7 7',forward:'M15 5l-7 7 7 7',
  check:'M4 12l5 5L20 6',exit:'M10 3H4v18h6m-2-9h13m-5-5 5 5-5 5',reload:'M4 10a8.4 8.4 0 1 1 1 7M4 4v6h6',
  help:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M9 9a3 3 0 1 1 5 2l-2 2v1m0 3v.1',
  gift:'M4 11v10h16V11M2 7h20v4H2zM12 7v14m0-14C4 8 4 2 7 2s5 5 5 5 2-5 5-5 3 6-5 5',
  wallet:'M21 8H5a2 2 0 0 1 0-4h13v4M3 6v13q0 2 2 2h16zM21 12h-6v5h6',
  photo:'M3 3h18v18H3zM3 18l6-6 4 4 4-5 4 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-6 6-6 14 0 20 6-6 6-14 0-20',
  moon:'M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11zM17 4v5m-2.5-2.5h5',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  rise:'M2 17h20M6 21h12M6 17a6 6 0 0 1 12 0M12 4v3M4 8l2 2m12 0 2-2',
  pause:'M9 6v12m6-12v12',play:'M8 5l11 7-11 7z'
 };
 const icon=k=>'<svg class="salonIcon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>';
 function icons(root){
   for(const node of root.querySelectorAll('[data-icon]')){
     if(paths[node.dataset.icon]&&!node.querySelector('.salonIcon')) node.insertAdjacentHTML('afterbegin',icon(node.dataset.icon));
   }
 }
 const hebrew=()=>document.documentElement.lang==='he';
 const tr=(ar,he)=>hebrew()?he:ar;
 const hello=name=>tr('أهلاً ','שלום ')+String(name||'').trim().split(/\s+/)[0];
 const reduce=window.matchMedia('(prefers-reduced-motion: reduce)');
 const moveTo=node=>node?.scrollIntoView({block:'start',behavior:reduce.matches?'instant':'smooth'});
 function page(view){
   closeCustomerNavigation();
   for(const id of ['hero','homeSheet','homeFoot'])by(id).classList.toggle('hidden',view!=='home');
   by('myAppointments').classList.toggle('hidden',view!=='dates');
   by('bookingCard').classList.toggle('hidden',view!=='book');
   by('customerDock').classList.toggle('hidden',view==='book');
   for(const [name,id] of [['home','goHome'],['dates','goDates']]){
     if(name===view)by(id).setAttribute('aria-current','page');else by(id).removeAttribute('aria-current');
   }
   if(view!=='book')Booking.hide();
   document.body.dataset.view=view;
   window.scrollTo(0,0);
 }
 let previous,upNext,urls=[],slide=0,paused=reduce.matches,rotation;
 function visits(items){
   const now=Date.now(),sorted=items.slice().sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
   upNext=sorted.find(a=>['confirmed','pending'].includes(a.status)&&Date.parse(a.date)>now);
   previous=sorted.filter(a=>Date.parse(a.date)<=now&&['completed','confirmed'].includes(a.status)).at(-1);
   by('repeatLastBooking').classList.toggle('hidden',!previous);
   by('customerView').classList.toggle('booked',!!upNext);
   const box=by('upcoming');
   box.classList.toggle('hidden',!upNext);
   box.replaceChildren();
   if(!upNext)return;
   const day=new Intl.DateTimeFormat(tr('ar-u-nu-latn','he-IL'),{timeZone:'Asia/Jerusalem',weekday:'long',day:'numeric',month:'long'}).format(new Date(upNext.date));
   const canEdit=upNext.changeRequest?.status!=='pending';
   box.innerHTML='<h2>موعدك القادم</h2><div class="selection">'+icon('calendar')+
     '<div><strong>'+escapeHtml(day)+'</strong><small dir="auto">'+escapeHtml(upNext.service)+'</small></div><bdi dir="ltr">'+escapeHtml(upNext.time)+'</bdi></div>'+
     '<div class="pair"><button id="visitDetails">تفاصيل الموعد</button>'+(canEdit?'<button id="visitEdit" class="secondary">طلب تعديل الموعد</button>':'')+'</div>';
   function details(edit){
     page('dates');
     const target=[...document.querySelectorAll('[data-visit]')].find(e=>e.dataset.visit===upNext._id);
     if(edit&&target){prepareChangeRequestForm(upNext._id);by('change-request-'+upNext._id)?.classList.remove('hidden')}
     moveTo(target);
   }
   by('visitDetails').onclick=()=>details(false);
   if(canEdit)by('visitEdit').onclick=()=>details(true);
 }
 function stamps(member){
   by('goClub').classList.toggle('hidden',by('club').classList.contains('hidden'));
   if(!member.loyalty)return;
   const progress=by('club').querySelector('progress');
   const title=by('club').querySelector('h2');
   title.innerHTML=icon('gift')+' بطاقة الوفاء <bdi dir="ltr">'+Number(member.stamps)+' / '+Number(member.target)+'</bdi>';
   if(member.target>20)return;
   const stamps=document.createElement('div');stamps.className='stamps';stamps.setAttribute('aria-hidden','true');
   for(let i=0;i<member.target;i++){
     const mark=document.createElement('span');
     if(i<member.stamps)mark.innerHTML=icon('check');
     stamps.append(mark);
   }
   progress.className='sr-progress';progress.after(stamps);
 }
 function showSlide(i){
   if(!urls.length)return;
   slide=(i+urls.length)%urls.length;
   const area=by('slides'),img=new Image();
   img.alt='';img.decoding='async';
   img.onload=()=>{
     if(urls[slide]!==img.src)return;
     const old=area.lastElementChild;
     area.append(img);if(old)setTimeout(()=>old.remove(),550);
   };
   img.onerror=()=>{if(urls[slide]===img.src){urls.splice(slide,1);slideControls();showSlide(slide)}};
   img.src=urls[slide];
   [...by('slideDots').children].forEach((dot,n)=>dot.setAttribute('aria-pressed',String(n===slide)));
 }
 function slideControls(){
   const control=by('slideControl');
   control.classList.toggle('hidden',urls.length<2);
   control.innerHTML=icon(paused?'play':'pause');
   control.setAttribute('aria-label',paused?'تشغيل الصور':'إيقاف الصور');
   by('slideDots').replaceChildren();
   if(urls.length<2)return;
   urls.forEach((_,i)=>{
     const dot=document.createElement('button');dot.type='button';
     dot.setAttribute('aria-label',tr('صورة ','תמונה ')+(i+1));dot.setAttribute('aria-pressed',String(i===slide));
     dot.onclick=()=>showSlide(i);by('slideDots').append(dot);
   });
   control.onclick=()=>{paused=!paused;slideControls()};
 }
 function gallery(items){
   const valid=Array.isArray(items)?items.filter(im=>/^[a-f0-9]{24}$/i.test(im?._id)):[];
   urls=valid.slice(0,4).map(im=>API_URL+'/gallery/'+im._id+'/image?v=2');
   clearInterval(rotation);by('slides').replaceChildren();slide=0;slideControls();
   by('customerGallerySection').classList.toggle('hidden',!urls.length);
   const grid=by('customerGalleryPreview');grid.replaceChildren();
   urls.slice(0,3).forEach((src,i)=>{
     const link=document.createElement('a'),img=new Image();
     link.href='gallery.html#'+valid[i]._id;
     img.src=src;img.alt=tr('عرض صورة ','הצגת תמונה ')+(i+1);img.loading='lazy';
     link.append(img);grid.append(link);
   });
   if(!urls.length)return;
   showSlide(0);
   if(urls.length>1)rotation=setInterval(()=>{
     if(!paused&&!document.hidden&&document.body.dataset.view==='home'&&!document.querySelector('dialog[open]')&&window.scrollY<420)showSlide(slide+1);
   },6500);
 }
 function start(){
   by('loginLang').classList.add('hidden');by('inboxBell').classList.remove('hidden');
   page('home');
   by('goHome').onclick=()=>page('home');
   by('goDates').onclick=()=>page('dates');
   by('goMenu').onclick=openCustomerNavigation;
   by('goInbox').onclick=by('inboxBell').onclick=openMessages;
   by('goBook').onclick=by('reserve').onclick=()=>Booking.open();
   by('goClub').onclick=()=>{closeCustomerNavigation();Club.goToClub()};
   by('goReviews').onclick=()=>{page('home');moveTo(document.querySelector('.customer-feedback-card'))};
   by('newMessage').onclick=openCustomerMessageComposer;
   by('retryHome').onclick=refreshCustomerData;
   by('noticeToggle').onclick=()=>{
     const prefs=by('noticePrefs');prefs.hidden=!prefs.hidden;
     by('noticeToggle').setAttribute('aria-expanded',String(!prefs.hidden));
   };
   let x;
   by('slides').ontouchstart=e=>{x=e.touches[0].clientX};
   by('slides').ontouchend=e=>{const d=e.changedTouches[0].clientX-x;if(Math.abs(d)>50)showSlide(slide+(d>0?1:-1))};
   document.addEventListener('visibilitychange',()=>{
     if(!document.hidden&&currentUser&&document.body.dataset.view==='home')loadAppointments().catch(()=>{});
   });
   document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('messages-open'))closeMessages()});
 }
 icons(document);
 if(by('ownerDock')){
   by('ownerDock').onclick=e=>{
     const b=e.target.closest('[data-owner-target]');
     if(b)selectOwnerPanel(b.dataset.ownerTarget);
   };
   by('ownerMenu').onclick=()=>by('ownerMenuButton').click();
   by('ownerInbox').onclick=()=>by('ownerMessagesButton').click();
   const badge=by('ownerMessagesBadge');
   if(badge)new MutationObserver(()=>by('ownerInbox').classList.toggle('dot',Number.parseInt(badge.textContent)>0)).observe(badge,{childList:true,subtree:true});
   const targets={overview:'home',appointments:'calendar',revenue:'wallet',debts:'wallet',feedback:'star',waitlist:'rise',club:'gift','manage-customers':'person','create-appointment':'calendar','customer-notification':'bell','working-hours':'sun',gallery:'photo',services:'cut','create-customer':'person','one-off-reminders':'bell'};
   for(const b of document.querySelectorAll('#ownerNavDrawer [data-owner-target],.owner-overview-quick-grid [data-overview-target]')){
     const tag=targets[b.dataset.ownerTarget||b.dataset.overviewTarget];
     if(tag&&b.querySelector('span'))b.querySelector('span').outerHTML=icon(tag);
   }
 }
 return {icons,icon,page,start,visits,stamps,hello,gallery,tr,last:()=>previous};
})();
