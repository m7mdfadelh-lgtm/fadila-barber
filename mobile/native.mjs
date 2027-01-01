import {Capacitor} from '@capacitor/core';
import {PushNotifications as Push} from '@capacitor/push-notifications';
import {NativeBiometric as Bio} from '@capgo/capacitor-native-biometric';
const platform=Capacitor.getPlatform();
const server='com.fadilabarber.app';
if(Capacitor.isNativePlatform()){
 const clear=()=>Bio.deleteCredentials({server});
 const unlock=async()=> (await Bio.getSecureCredentials({server,reason:'تسجيل الدخول إلى صالون فضيلة',title:'صالون فضيلة'})).password;
 const secure=async(username,password)=>{
  if(!(await Bio.isAvailable()).isAvailable)throw Error('فعّل البصمة أو التعرّف على الوجه من إعدادات الجهاز أولًا');
  await Bio.setCredentials({server,username,password,accessControl:1});
  try{if(await unlock()!==password)throw Error('تعذّر تفعيل البصمة')}catch(e){await clear();throw e}
 };
 Push.addListener('pushNotificationActionPerformed',({notification})=>{
  const tag=notification.data?.tag||'';
  const suffix=tag.startsWith('rebook-')?'booking':'messages';
  const hash='#'+suffix+'='+(/^[a-zA-Z0-9_-]{1,240}$/.test(tag)?tag:'');
  if(location.pathname.endsWith('gallery.html'))location.replace('index.html'+hash);
  else if(location.hash!==hash)location.hash=hash;
  else window.dispatchEvent(new Event('hashchange'));
 });
 const subscription=async(ask)=>{
  const config=await fetch(window.FADILA_API_URL+'/push/native',{signal:AbortSignal.timeout(5000)}).then(r=>r.json());
  if(!config[platform]||(platform==='android'&&!ANDROID_FIREBASE)){
   if(ask)throw Error('لم تكتمل تهيئة إشعارات الهاتف بعد. راجع رسائلك من داخل التطبيق.');
   return null;
  }
  let state=await Push.checkPermissions();
  if(state.receive!=='granted'&&ask)state=await Push.requestPermissions();
  if(state.receive!=='granted')return null;
  const handles=[];
  let timer;
  try{
   const token=await new Promise((resolve,reject)=>{
    timer=setTimeout(()=>reject(Error('تعذّر ربط الإشعارات')),10000);
    Promise.all([Push.addListener('registration',t=>resolve(t.value)),
     Push.addListener('registrationError',()=>reject(Error('تعذّر ربط الجهاز')))])
     .then(list=>{handles.push(...list);return Push.register()}).catch(reject);
   });
   return {platform,endpoint:platform+':'+token,unsubscribe:()=>Push.unregister()};
  }finally{clearTimeout(timer);handles.forEach(h=>h.remove())}
 };
 window.FadilaNative={subscription,secure,unlock,clear};
}
