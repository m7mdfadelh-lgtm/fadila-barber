const {test}=require('node:test');
const assert=require('node:assert/strict');
const {daily:{windowFor,summarize,syncPayments}}=require('../routes/debtRoutes');
test('daily receipts exclude debt charges, reversals and November, without identifiers',()=>{
 const e={at:new Date('2026-11-30T22:00Z'),kind:'payment',cents:1000,name:'Private'};
 const entries=[e,{...e,cents:550},{...e,reversedAt:new Date()},{...e,kind:'charge'},{...e,at:new Date(+e.at-1)}];
 assert.deepEqual(summarize(entries),[{date:'2026-12-01',revision:4,cents:1550}]);
});
test('automatic sync includes today before close, at midnight and in summer',()=>{
 for(const t of ['2026-12-17T21:59Z','2027-07-17T20:59Z']){
 const at=new Date(t);
 assert.match(windowFor(at).cycle,/-close$/);
 assert.equal(+windowFor(new Date(+at+60000)).end,+at+60001);
 assert.equal(+windowFor(new Date(+at-60000)).end,+at-59999);
 assert.match(windowFor(new Date(+at-60000)).cycle,/-catchup$/);
 }
});

const mongoose=require('mongoose');
const Bridge=mongoose.model('BarberBridge');
const {Ledger}=require('../services/ledger');
const User=require('../models/User');
function setup(t){
  const now=new Date('2026-12-23T10:00:00Z');
  t.mock.timers.enable({apis:['Date'],now:+now});
  const link={key:require('node:crypto').randomBytes(32).toString('hex'),family:true,
    owner:'owner',arrivalsImportedAt:now,cycle:windowFor(now).cycle};
  const state={link,rows:[],posts:[],dirty:true};
  t.mock.method(Bridge,'findById',()=>({lean:async()=>({...link})}));
  t.mock.method(Bridge,'updateOne',async(filter,changes)=>{
    assert.equal(filter.key,link.key);
    Object.assign(link,changes.$set);
  });
  t.mock.method(User,'exists',async()=>true);
  t.mock.method(Ledger,'exists',async filter=>{
    assert.ok(filter.updatedAt.$gte<=new Date());
    return state.dirty;
  });
  t.mock.method(Ledger,'aggregate',async pipeline=>{
    const range=pipeline[1].$match['entries.at'];
    return state.rows.filter(e=>e.at>=range.$gte&&e.at<range.$lt);
  });
  t.mock.method(global,'fetch',async(url,opts)=>{
    const body=JSON.parse(opts.body);
    assert.equal(body.key,link.key);
    if(body.a==='barberPoll')return Response.json({ok:true,request:state.request});
    assert.equal(body.a,'barberDaily');
    state.posts.push({days:body.days,request:body.request});
    if(state.failure)return state.failure;
    return Response.json({ok:true});
  });
  return state;
}
test('startup catches up, then automatic ticks send only changed days, including old reversals',async t=>{
  const s=setup(t);
  const old={kind:'payment',cents:4000,at:new Date('2026-12-21T08:30Z')};
  s.rows.push(old);
  await syncPayments();
  assert.equal(s.posts.length,1);
  s.rows.push({kind:'payment',cents:1500,at:new Date()});
  await Promise.all([syncPayments(),syncPayments()]);
  assert.deepEqual(s.posts[1].days,[{date:'2026-12-23',cents:1500,revision:1}]);
  await syncPayments();
  assert.equal(s.posts.length,2);
  old.reversedAt=new Date();
  await syncPayments();
  assert.deepEqual(s.posts[2].days,[{date:'2026-12-21',cents:0,revision:2}]);
  s.dirty=false;
  await syncPayments();
  assert.equal(s.posts.length,3);
  s.request='refresh';
  await syncPayments();
  assert.equal(s.posts[3].request,'refresh');
  assert.equal(s.posts[3].days.length,2);
  s.request=null;
  t.mock.timers.tick(30*60000);
  await syncPayments();
  assert.equal(s.posts[4].days.length,2);
});
test('a conflict or gateway failure is retried without re-pairing, unlink stays stopped',async t=>{
  const s=setup(t);
  await syncPayments();
  const last=s.link.last;
  t.mock.timers.tick(60000);
  s.rows.push({kind:'payment',cents:4500,at:new Date()});
  for(const failure of [Response.json({error:'retry'},{status:409}),new Response('gateway',{status:403})]){
    s.failure=failure;
    await assert.rejects(syncPayments());
    assert.equal(s.link.last,last);
    assert.ok(!s.link.paused);
  }
  s.failure=null;
  await syncPayments();
  assert.ok(s.link.last>last);
  assert.deepEqual(s.posts[1].days,s.posts[3].days);
  s.failure=Response.json({error:'inactive'},{status:403});
  await assert.rejects(syncPayments(true));
  assert.ok(s.link.paused);
  await syncPayments();
  assert.equal(s.posts.length,5);
});
