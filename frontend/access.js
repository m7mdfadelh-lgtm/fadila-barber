// Common sign-in, device registration and account settings for both roles.
window.FadilaAccess=(()=>{
 const by=id=>document.getElementById(id),native=window.FadilaNative;
 const token=()=>sessionStorage.getItem('mobileSession')||localStorage.getItem('token');
 const owner=()=>user?.role==='owner';
 let user,subscribed=false;
 const box=document.createElement('dialog');
 box.className='fad-dialog';box.setAttribute('aria-labelledby','accessHeading');document.body.append(box);
 const status=text=>{if(by('accessStatus'))by('accessStatus').textContent=text};
 const hide=()=>{box.close();box.replaceChildren()};
 const snoozeKey=()=>'push-later-'+user.id;
 function modal(title,content,buttons,onDismiss=hide){
  box.innerHTML='<h2 id="accessHeading"></h2>'+content+'<p class="message" id="accessStatus" role="status"></p>';
  by('accessHeading').textContent=title;
  for(const [label,action] of buttons){
   const button=document.createElement('button');button.type='button';button.textContent=label;
   if(box.querySelector('button'))button.className='secondary';
   button.onclick=async()=>{
    button.disabled=true;
    try{await action()}catch(e){status(e.message||'تعذّر تنفيذ العملية')}finally{button.disabled=false}
   };
   box.append(button);
  }
  box.oncancel=e=>{e.preventDefault();onDismiss()};
  if(!box.open)box.showModal();
  by('accessHeading').scrollIntoView({block:'nearest'});
 }
 async function request(path,body,method=body?'POST':'GET'){
  const headers={'Content-Type':'application/json'};
  if(token()&&path!=='/auth/recover')headers.Authorization='Bearer '+token();
  const res=await fetch(window.FADILA_API_URL+path,{method,headers,body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await res.json().catch(()=>null);
  if(!res.ok||!data)throw Error(data?.error||'تعذّر الاتصال بالخادم، حاول مرة أخرى');
  return data;
 }
 async function signedIn(data,register=false){
  user=data.user;
  if(native&&localStorage.getItem('unlock')){
   await native.clear().catch(()=>{});localStorage.removeItem('unlock');
  }
  sessionStorage.removeItem('mobileSession');
  localStorage.setItem('token',data.token);
  if(register)localStorage.setItem('guide-'+user.id,'yes');
 }
 async function logout(){
  try{
   const sub=native?await native.subscription(false):await web(false);
   if(sub){
    try{if(token())await request('/push/subscribe',{endpoint:sub.endpoint},'DELETE')}finally{await sub.unsubscribe?.()}
   }
  }catch{}finally{
   if(native){await native.clear().catch(()=>{});localStorage.removeItem('unlock')}
   sessionStorage.removeItem('mobileSession');localStorage.removeItem('token');
   location.replace('index.html'+window.FadilaNotice.suffix());
  }
 }
 function guide(after=hide){
  const book=()=>{setBookingFormOpen(true);by('bookingCard').scrollIntoView({behavior:'smooth'});after()};
  modal('أهلًا '+user.name+'، نوّرت فاديلا!','<p>موعدك، رسائلك ونقاطك كلها بمكان واحد.</p>'+
   '<ol><li>اضغط «حجز موعد» واختَر الخدمة.</li><li>حدّد اليوم والساعة المناسبة. إذا اليوم مليان، سجّل بقائمة الانتظار.</li>'+
   '<li>اضغط «تأكيد الموعد» وتابع حالة الحجز في «مواعيدي».</li></ol>',
   [['احجز أول موعد',book],['فهمت',after]],after);
 }
 const ios=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
 function guidance(){
  if(native)return 'اسمح بالتنبيهات من إعدادات الهاتف ثم ارجع للتطبيق.';
  if(ios()&&!window.FadilaPwa.isStandalone())return 'افتح الموقع في Safari، اضغط مشاركة ثم «إضافة إلى الشاشة الرئيسية». افتح فاديلا من الأيقونة وفعّل الإشعارات.';
  if(!('Notification'in window&&'serviceWorker'in navigator&&'PushManager'in window))return 'التنبيهات غير متاحة في هذا المتصفح. جرّب متصفّحًا محدثًا يدعم الإشعارات.';
  if(Notification.permission==='denied')return 'الإشعارات محظورة. افتح إعدادات الموقع أو التطبيق، اسمح بالإشعارات ثم اضغط «تفعيل الإشعارات».';
  return 'فعّل التنبيهات لتصلك التذكيرات والتغييرات فورًا.';
 }
 async function web(ask){
  if(!('Notification'in window&&'serviceWorker'in navigator&&'PushManager'in window)||ios()&&!window.FadilaPwa.isStandalone())return null;
  if(Notification.permission!=='granted'&&(!ask||await Notification.requestPermission()!=='granted'))return null;
  const reg=await navigator.serviceWorker.getRegistration();
  if(!reg?.active)return null;
  const sub=await reg.pushManager.getSubscription();
  if(sub||!ask)return sub;
  const {publicKey}=await request('/push/public-key');
  const raw=atob(publicKey.replace(/-/g,'+').replace(/_/g,'/'));
  return reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(raw,c=>c.charCodeAt(0))});
 }
 function report(){
  by('notificationCard')?.classList.remove('hidden');
  if(by('notificationState'))by('notificationState').textContent=subscribed?'الإشعارات مفعّلة على هذا الجهاز':'الإشعارات غير مفعّلة على هذا الجهاز';
  by('enableNotifications')?.classList.toggle('hidden',subscribed);
 }
 async function sync(ask){
  subscribed=false;
  const subscription=native?await native.subscription(ask):await web(ask);
  if(subscription){
   await request('/push/subscribe',{subscription});
   subscribed=true;localStorage.removeItem(snoozeKey());
  }
  report();return subscribed;
 }
 function prompt(){
  const later=()=>{localStorage.setItem(snoozeKey(),String(Date.now()+3*86400000));hide()};
  modal('فعّل الإشعارات', '<p>'+(owner()?'تابع الحجوزات ورسائل الزبائن أولًا بأول.':'خلّيك على اطلاع بمواعيدك ورسائلك.')+'</p><p id="pushHelp"></p>',
   [['تفعيل الإشعارات',async()=>{
    if(await sync(true)){modal('تم تفعيل الإشعارات','<p>ستصلك التنبيهات على هذا الجهاز.</p>',[['تم',hide]])}
    else status(guidance());
   }],['ذكّرني بعد ٣ أيام',later]],later);
  by('pushHelp').textContent=guidance();
 }
 async function ready(account,tapped){
  user=account;
  const closeMenu=()=>owner()?closeOwnerNavigation():closeCustomerNavigation();
  by('accountOpen').onclick=()=>{closeMenu();settings()};
  if(by('guideOpen'))by('guideOpen').onclick=()=>{closeMenu();guide()};
  by('enableNotifications').onclick=()=>{closeMenu();prompt()};
  await sync(false).catch(report);
  if(tapped||box.open)return false;
  const remind=!subscribed&&Number(localStorage.getItem(snoozeKey())||0)<=Date.now();
  const key='guide-'+user.id;
  if(!owner()&&localStorage.getItem(key)){
   localStorage.removeItem(key);guide(remind?prompt:hide);return true;
  }
  if(remind)prompt();
  return remind;
 }
 async function devices(){
  const {ids}=await request('/push/devices');
  const missing=customers.filter(c=>c.active&&!ids.includes(c.id));
  modal('بدون جهاز مسجّل للإشعارات · '+missing.length,'<p>حسب آخر تسجيل للأجهزة. قد تتغيّر أذونات الهاتف لاحقًا.</p><div id="missingDevices"></div>',[['رجوع',settings]]);
  for(const c of missing){const row=document.createElement('article');row.textContent=c.name+' · '+c.phone;by('missingDevices').append(row)}
 }
 async function snapshots(){
  const info=await request('/auth/me/snapshots');
  modal('نسخ احتياطية يومية','<p>احتفظ بآخر ٣ نسخ مشفّرة من سجلات العمل داخل قاعدة البيانات نفسها. لا تشمل كلمات المرور أو مفاتيح الدخول.</p><p id="snapshotInfo"></p>',
   [[info.enabled?'إيقاف النسخ اليومي':'تشغيل النسخ اليومي',async()=>{await request('/auth/me/snapshots',{enabled:!info.enabled},'PUT');await snapshots()}],['رجوع',settings]]);
  by('snapshotInfo').textContent=(info.last?'آخر نسخة '+new Date(info.last).toLocaleString('ar'):'لا توجد نسخة بعد')+(info.failed?' · تعذّر آخر نسخ':'');
 }
 const fields={
  current:['كلمة المرور الحالية','password','current-password'],phone:['رقم الهاتف الخاص بالإدارة','tel','tel'],
  identifier:['رقم الهاتف أو اسم المستخدم','text','username'],code:['رمز الاسترداد المحفوظ','text','off'],
  password:['كلمة مرور جديدة (٨ أحرف على الأقل)','password','new-password'],again:['تأكيد كلمة المرور الجديدة','password','new-password']
 };
 function change(title,keys,action,back=settings,note=''){
  modal(title,'<p>'+note+'</p><form id="accessForm">'+keys.map(k=>{
   const [label,type,fill]=fields[k];
   return '<label>'+label+'<input name="'+k+'" type="'+type+'" autocomplete="'+fill+'" dir="ltr" required></label>';
  }).join('')+'</form>',[['متابعة',()=>by('accessForm').requestSubmit()],['رجوع',back]],back);
  const form=by('accessForm');
  form.onsubmit=async e=>{
   e.preventDefault();if(form.inert)return;form.inert=true;status('لحظة من فضلك…');
   try{await action(Object.fromEntries(new FormData(form)))}catch(e){status(e.message)}finally{form.inert=false}
  };
 }
 function done(text){modal(text,'',[['تم',hide]])}
 async function bio(){
  if(localStorage.getItem('unlock')){
   await native.clear();localStorage.setItem('token',token());sessionStorage.removeItem('mobileSession');localStorage.removeItem('unlock');
  }else{
   const session=token();await native.secure(user.id,session);
   sessionStorage.setItem('mobileSession',session);localStorage.setItem('unlock','1');localStorage.removeItem('token');
  }
  settings();
 }
 function settings(){
  const actions=[
   ['تغيير كلمة المرور',()=>change('تغيير كلمة المرور',['current','password','again'],async body=>{
    const data=await request('/auth/me/password',body,'PUT');
    await signedIn({...data,user});location.reload();
   },settings,'بعد الحفظ سيُلغى رمز الاسترداد والدخول بالبصمة وستحتاج لتسجيل الدخول على الأجهزة الأخرى.')],
   ['إنشاء رمز استرداد',()=>change('رمز استرداد لمرة واحدة',['current'],async body=>{
    const data=await request('/auth/me/recovery-code',body);
    modal('احفظ الرمز بمكان آمن','<p>لن يظهر مجددًا. صالح لمرة واحدة لمدة ٩٠ يومًا. لا تشاركه مع أحد.</p><p id="accessCode" class="access-code"></p>',[['حفظته',hide]]);
    by('accessCode').textContent=data.code;
   },settings,'الرمز الجديد يلغي أي رمز سابق.')]];
  if(native)actions.push([localStorage.getItem('unlock')?'إيقاف الدخول بالبصمة':'الدخول بالوجه أو البصمة',bio]);
  if(owner())actions.push(['تحديث رقم الإدارة',()=>change('ربط رقم الإدارة',['phone','current'],async body=>{
    const data=await request('/auth/me/owner-phone',body,'PUT');user=data.user;settings();
   },settings,'استخدم رقمًا غير مسجّل لزبون. يبقى اسم المستخدم صالحًا للدخول.')],['حالة إشعارات الزبائن',devices],['النسخ الاحتياطي',snapshots]);
  else actions.push(['طلب حذف الحساب',()=>change('إرسال طلب حذف الحساب',['current'],async body=>{
   await request('/auth/me/close-request',body);done('أُرسل طلبك إلى إدارة المحل للمراجعة');
  },settings,'اضغط متابعة لإرسال طلب حذف حسابك وبياناتك إلى الإدارة.')]);
  modal('إعدادات الحساب','<p id="accountIdentity"></p>',[...actions,['إغلاق',hide]]);
  by('accountIdentity').textContent=owner()?user.username+(user.phone==='0500000000'?'':' · '+user.phone):user.phone;
 }
 if(by('recoveryOpen'))by('recoveryOpen').onclick=()=>change('استعادة الحساب',['identifier','code','password','again'],async body=>{
  await request('/auth/recover',body);done('تم التغيير. سجّل الدخول بكلمة المرور الجديدة');
 },hide,'استخدم الرمز الذي حفظته من إعدادات الحساب. إذا لم تحفظه، تواصل مع الإدارة.');
 if(native&&by('bioOpen')&&localStorage.getItem('unlock')){
  by('bioOpen').hidden=false;
  by('bioOpen').onclick=async()=>{
   try{
    const session=await native.unlock();
    sessionStorage.setItem('mobileSession',session);location.reload();
   }catch{by('loginMessage').textContent='تعذّر التحقّق. أدخل بياناتك للمتابعة.'}
  };
 }
 window.addEventListener('storage',e=>{if(e.key==='token'&&e.oldValue!==e.newValue)location.reload()});
 return {token,signedIn,ready,prompt,logout};
})();
