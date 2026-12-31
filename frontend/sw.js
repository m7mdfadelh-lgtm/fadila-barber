const CACHE = 'fadila-pwa-v92';
const ASSETS = ['./salon.css?v=1','./language.js?v=1','./salon.js?v=1','./booking.js?v=1','./gallery.html','./config.js?v=38','./club.js?v=6','./access.js?v=3','./','./index.html','./admin.html','./dashboard.html','./style.css','./access.js?v=1','./agenda.js?v=1','./upgrade.css?v=1','./config.js?v=44','./app.css?v=74','./app.css?v=39','./app.css','./config.js','./pwa.js','./pwa.js?v=46','./notifications.js?v=1','./notifications.css?v=1','./rebooking.js?v=1','./app.js','./app.js?v=90','./balance.css?v=1','./balance.js?v=1','./app.css?v=62','./dashboard.js','./dashboard.js?v=92','./debts.css?v=1','./debts.js?v=6','./club.js?v=5','./club.css?v=1','./club.css?v=3','./images/Logo.png','./images/icon-192.png','./images/icon-512.png'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => { if(event.request.method==='GET') event.respondWith(fetch(event.request).catch(() => caches.match(event.request))); });

function notificationTarget(data) {
  const owner = /^\.\/dashboard\.html(?:[?#]|$)/.test(data.url || '');
  const target = new URL(owner ? 'dashboard.html' : 'index.html', self.registration.scope);
  const tag = String(data.tag || '');
  const action = !owner && tag.startsWith('rebook-') ? 'booking' : 'messages';
  target.hash = action + '=' + encodeURIComponent(tag);
  return target;
}

self.addEventListener('push', event => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(Promise.all([
    self.registration.showNotification(data.title || 'إشعار جديد', {
      body: data.body || '', icon: './images/icon-192.png', badge: './images/icon-192.png',
      tag: data.tag || 'notification', data: {url: data.url || './index.html', tag: data.tag}
    }),
    clients.matchAll({type:'window', includeUncontrolled:true})
      .then(list => list.filter(c => c.url.startsWith(self.registration.scope))
        .forEach(client => client.postMessage({type:'fadila-message'})))
  ]));
});

// Let a ready app open the notification without discarding unsaved work.
// An older page or a page still starting up needs full navigation instead.
function handOff(client, target) {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const finish = ok => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 800);
    channel.port1.onmessage = event => finish(event.data === 'handled');
    try { client.postMessage({type:'fadila-open', hash:target.hash}, [channel.port2]); }
    catch { finish(false); }
  });
}

async function openNotification(target) {
  const list = await clients.matchAll({type:'window', includeUncontrolled:true});
  const match = list.find(client => {
    const page = new URL(client.url);
    return page.origin === target.origin && (page.pathname === target.pathname || page.pathname + '.html' === target.pathname ||
      (target.pathname.endsWith('/index.html') && page.pathname === new URL(self.registration.scope).pathname));
  });
  if (match) {
    try {
      await match.focus();
      if (await handOff(match, target)) return;
      if (await match.navigate(target.href)) return;
    } catch { /* the window closed or could not be focused */ }
  }
  const opened = await clients.openWindow(target.href);
  // Some installed apps reuse their launch URL instead of the supplied URL.
  if (opened && new URL(opened.url).hash !== target.hash && opened.url.startsWith(self.registration.scope)) {
    if (new URL(opened.url).pathname !== target.pathname || !await handOff(opened, target)) {
      await opened.navigate(target.href);
    }
  }
}

self.addEventListener('notificationclick', event => {
  const {data, tag} = event.notification;
  event.notification.close();
  event.waitUntil(openNotification(notificationTarget({url:data?.url, tag:data?.tag || tag})));
});
