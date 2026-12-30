let deferredInstallPrompt;
const isStandalone=()=>!!window.FadilaNative||window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true;
const isIos=()=>/iphone|ipad|ipod/i.test(navigator.userAgent);
window.addEventListener('beforeinstallprompt',event=>{if(!document.getElementById('installGate'))return;event.preventDefault();deferredInstallPrompt=event;document.getElementById('installButton')?.classList.remove('hidden')});
window.addEventListener('appinstalled',()=>{document.getElementById('installGate')?.classList.add('hidden');deferredInstallPrompt=null});
document.addEventListener('DOMContentLoaded',async()=>{
  if(!window.FadilaNative&&'serviceWorker'in navigator){
    const updating=!!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)reg.update().catch(()=>{})});
    }).catch(error=>console.error('Service worker:',error));
    if(updating)navigator.serviceWorker.addEventListener('controllerchange',()=>{
      const link=document.createElement('button');link.className='fad-update';link.textContent='نسخة جديدة متوفرة · اضغط للتحديث';
      link.onclick=()=>location.reload();document.body.append(link);
    },{once:true});
  }
  const gate=document.getElementById('installGate');
  if(gate&&!isStandalone()){
    document.getElementById('skipInstall').onclick=()=>gate.classList.add('hidden');
    const install=document.createElement('button');install.type='button';install.className='secondary';
    install.textContent='تثبيت التطبيق';install.onclick=()=>gate.classList.remove('hidden');
    document.getElementById('loginForm')?.append(install);
    document.getElementById('customerNavDrawer')?.append(install.cloneNode(true));
    const drawer=document.getElementById('customerNavDrawer');
    if(drawer)drawer.lastElementChild.onclick=install.onclick;
  }
  document.getElementById('iosInstructions')?.classList.remove('hidden');
  document.getElementById('androidInstructions')?.classList.remove('hidden');
  document.getElementById('installButton')?.addEventListener('click',async()=>{if(!deferredInstallPrompt)return;await deferredInstallPrompt.prompt();deferredInstallPrompt=null});
});
window.FadilaPwa={isStandalone};

// Notification navigation is deliberately separate from background refresh.
window.FadilaNotice = (() => {
  function parse(hash) {
    const match = /^#(messages|booking)(?:=([a-zA-Z0-9_-]{0,240}))?$/.exec(hash);
    return match && {action:match[1], tag:match[2] || '', hash};
  }
  let pending = parse(location.hash);
  let handler, activeToken;
  const suffix = () => pending?.hash || '';
  async function consume() {
    if (!pending || !handler) return false;
    const item = pending;
    await handler(item);
    if (pending === item) {
      pending = null;
      if (location.hash === item.hash) history.replaceState(null, '', location.pathname + location.search);
    }
    return true;
  }
  function ready(fn, signedInToken) {
    handler = fn;
    activeToken = signedInToken;
    return consume();
  }
  navigator.serviceWorker?.addEventListener('message', event => {
    if (event.data?.type !== 'fadila-open') return;
    const link = parse(event.data.hash);
    if (!link || !handler || !activeToken || activeToken !== (window.FadilaAccess?.token()||localStorage.getItem('token'))) {
      event.ports[0]?.postMessage('navigate');
      return;
    }
    pending = link;
    event.ports[0]?.postMessage('handled');
    consume().catch(() => location.assign(location.pathname + location.search + link.hash));
  });
  window.addEventListener('hashchange', () => {
    const link = parse(location.hash);
    if (!link) return;
    pending = link;
    if (handler && activeToken === (window.FadilaAccess?.token()||localStorage.getItem('token'))) consume();
    else location.reload();
  });
  return {ready, suffix};
})();
