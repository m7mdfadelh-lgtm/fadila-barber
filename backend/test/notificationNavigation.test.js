const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const {MessageChannel} = require('node:worker_threads');
const frontend = path.resolve(__dirname,'../../frontend');
const browserTest = (title,fn) => test(title,{skip:!fs.existsSync(frontend)},fn);
const source = name => fs.readFileSync(path.join(frontend,name),'utf8');

test('push payload points at the right inbox without exposing other recipients or long report text',async t=>{
  const push=require('../services/pushService');
  const webpush=require('web-push');
  const Message=require('../models/Message');
  const Sub=require('../models/PushSubscription');
  t.mock.method(webpush,'setVapidDetails',()=>{});
  process.env.VAPID_PUBLIC_KEY='test';
  process.env.VAPID_PRIVATE_KEY='test';
  t.mock.method(Sub,'find',async()=>[{user:'me'}]);
  const sent=[], stored=[];
  t.mock.method(webpush,'sendNotification',async (endpoint,payload)=>sent.push(JSON.parse(payload)));
  t.mock.method(Message,'updateOne',async (_,update)=>stored.push(update.$setOnInsert));
  for(const [url,tag,target] of [
    ['./index.html','manual-all-abc','./index.html#messages=manual-all-abc'],
    ['./dashboard.html','customer-message-abc','./dashboard.html#messages=customer-message-abc'],
    ['./index.html?open=booking','rebook-first-abc','./index.html#booking=rebook-first-abc']
  ]){
    await push.sendToUser('me',{title:'Hello',body:'Short',messageBody:'Private',url,tag,conversationIds:{me:'mine',other:'theirs'}});
    assert.equal(stored.at(-1).url,url);
    assert.equal(stored.at(-1).conversationId,'mine');
    assert.deepEqual(sent.at(-1),{title:'Hello',body:'Short',url:target,tag});
  }
});

const scope='https://example.org/fadila-barber/';
function worker(windows=[]) {
  const opened=[],events={};
  const self={registration:{scope}, addEventListener:(key,fn)=>{events[key]=fn}};
  const clients={matchAll:async()=>windows,openWindow:async url=>{opened.push(url);return {url}}};
  vm.runInNewContext(source('sw.js'),{self,clients,URL,MessageChannel,setTimeout,clearTimeout});
  return async(url,tag)=>{
    let done,closed=false;
    events.notificationclick({notification:{data:{url},tag,close(){closed=true}},waitUntil(p){done=p}});
    await done;
    assert.ok(closed);
    return opened;
  };
}
browserTest('closed app opens the correct scoped destination for new and existing notifications',async()=>{
  for (const [url,tag,expected] of [
    ['./dashboard.html','customer-message-123','dashboard.html#messages=customer-message-123'],
    ['./index.html#messages=reply-1','reply-1','index.html#messages=reply-1'],
    ['./dashboard.html#messages=report-1','report-1','dashboard.html#messages=report-1'],
    ['./index.html','rebook-first-123','index.html#booking=rebook-first-123'],
    ['https://other.example/dashboard.html','test','index.html#messages=test']
  ]) assert.deepEqual(await worker()(url,tag),[scope+expected]);
});
browserTest('warm app focuses only the right client and falls back when its page is not ready',async()=>{
  for (const ready of [true,false]) {
    const calls=[];
    const wrong={url:scope+'dashboard.html',focus:assert.fail};
    const match={url:scope,focus(){calls.push('focus')},postMessage(data,ports){
      calls.push(data.hash);
      ports[0].postMessage(ready?'handled':'navigate');
    },async navigate(url){calls.push(url);return match}};
    assert.deepEqual(await worker([wrong,match])('./index.html','reply-1'),[]);
    assert.deepEqual(calls,['focus','#messages=reply-1',...(ready?[]:[scope+'index.html#messages=reply-1'])]);
  }
});

function page(owner, items, hash='#messages=target') {
  const nodes={}, events={}, opened=[], writes=[];
  const get=id=>nodes[id]??={
    value:'', classList:{values:new Set(['hidden']), contains(key){return this.values.has(key)},
      add(key){this.values.add(key)}, remove(key){this.values.delete(key)}},
    focus(){this.focused=true},scrollIntoView(){this.visible=true},
    querySelectorAll(){return items.map(item=>get('row-'+item._id))},querySelector(){return null}
  };
  for(const item of items)get('row-'+item._id).dataset={notice:item._id};
  const document={body:get('body'),getElementById:get,addEventListener(){}};
  if(owner)document.body.classList.add('owner-page');
  const window={addEventListener(){}}, location={hash,pathname:owner?'/dashboard.html':'/index.html',search:''};
  const context={
    document,window,location,history:{replaceState(){location.hash=''}},
    navigator:{serviceWorker:{addEventListener(key,fn){events[key]=fn}}},localStorage:{getItem:()=> 'login'},
    closeCustomerNavigation(){},closeCustomerConversation(){},closeOwnerNavigation(){},closeOwnerConversation(){},
    closeOwnerMessages(){},closeCustomerFollowupModal(){},closeMessages(){},closeInstagramFollowPrompt(){},
    loadMessages:async()=>{},loadOwnerMessages:async()=>{},setBookingFormOpen(open){opened.push(open)},
    openOwnerConversation:async id=>{opened.push('owner-'+id);return true},
    openCustomerConversation:async id=>{opened.push('customer-'+id);return true},
    ownerMessages:owner?items:[],customerMessages:owner?[]:items,
    api:async (url,opts)=>{writes.push([url,opts.method])}
  };
  vm.runInNewContext(source('pwa.js')+'\n'+source('notifications.js'),context);
  const notice=window.FadilaNotice;
  return {get,opened,writes,events,notice,ready:()=>notice.ready(window.NotificationInbox.open,'login')};
}
for (const owner of [true,false]) {
  const role=owner?'owner':'customer';
  browserTest(role+' follows the tapped conversation after authentication and only marks that item',async()=>{
    const p=page(owner,[{tag:'other',_id:'x'},{tag:'target',_id:'y',conversationId:'thread'}]);
    assert.equal(p.notice.suffix(),'#messages=target');
    assert.deepEqual(p.opened,[]);
    await p.ready();
    assert.deepEqual(p.opened,[role+'-thread']);
    assert.deepEqual(p.writes,[['/messages/y/read','PUT']]);
    assert.equal(p.notice.suffix(),'');
  });
  browserTest(role+' focuses the right message and falls back to the inbox for a missing tag',async()=>{
    const p=page(owner,[{_id:'x',tag:'target'}]);
    await p.ready();
    assert.equal(p.get('row-x').visible,true);
    const other=page(owner,[{_id:'x',tag:'other'}]);
    await other.ready();
    assert.equal(other.get(owner?'ownerMessagesPanel':'messagesPanel').classList.contains('hidden'),false);
    assert.deepEqual(other.writes,[]);
  });
}
browserTest('a booking reminder opens the form on warm delivery, receipt alone does not navigate',async()=>{
  const p=page(false,[{tag:'rebook-first-abc',_id:'r'}],'');
  await p.ready();
  p.events.message({data:{type:'fadila-message'}});
  assert.deepEqual(p.opened,[]);
  const ack=[];
  p.events.message({data:{type:'fadila-open',hash:'#booking=rebook-first-abc'},ports:[{postMessage:m=>ack.push(m)}]});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(ack,['handled']);
  assert.deepEqual(p.opened,[true]);
  assert.equal(p.get('bookingCard').visible,true);
  assert.deepEqual(p.writes,[['/messages/r/read','PUT']]);
});
browserTest('all entry pages carry the new notification scripts and preserve the login destination',()=>{
  for (const name of ['index.html','admin.html','dashboard.html']){
    const html=source(name);
    assert.ok(html.includes('pwa.js?v=46'));
    if(name!=='admin.html')assert.ok(html.includes('notifications.js?v=1'));
  }
  for (const name of ['admin.html','app.js','dashboard.js'])assert.match(source(name),/FadilaNotice\.suffix\(\)/);
  const sw=source('sw.js');
  for (const [page, file] of [['index.html','app.js'],['dashboard.html','dashboard.js'],['index.html','notifications.js'],['dashboard.html','rebooking.js']]) {
    const asset=source(page).split('src="').find(path=>path.startsWith(file+'?v='))?.split('"')[0];
    assert.ok(asset && sw.includes("'./"+asset+"'"),file+' version must match '+page);
  }
});
