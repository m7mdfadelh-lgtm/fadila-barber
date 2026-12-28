const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const User = require('../models/User');
const club = require('../services/club');
const push = require('../services/pushService');
const job = require('../services/rebooking');
const {protect,ownerOnly} = require('../middleware/authMiddleware');
const routes = require('../routes/pushRoutes');
const {getJerusalemDateString:day} = require('../utils/timeZone');
const at = new Date('2026-12-28T16:00:00Z');
const user = {_id: 'a'.repeat(24), name:'أحمد علي',phone:'0500000000'};
const service = {_id:'b'.repeat(24), name:'حلاقة شعر'};
const visit = {customer:user._id, _id:'c'.repeat(24)};
const read = v => ({lean:async()=>v,select(){return this;},sort(){return this;}});

function fixture(t, options={}) {
  const sent=[], claims=new Set();
  t.mock.method(job.Settings,'findById',()=>read(options.settings || null));
  t.mock.method(club,'settings',async()=>({services: [service._id]}));
  t.mock.method(Service,'find',query=>{
    assert.deepEqual(query._id.$in, [service._id]);
    return read([service]);
  });
  t.mock.method(Appointment,'find',filter=>{
    assert.equal(filter.status,'completed');
    assert.equal(filter.customerArrivedAt.$type,'date');
    assert.deepEqual(filter.service.$in,[service.name]);
    const start = day(filter.date.$gte);
    assert.equal(day(filter.date.$lt),club.shift(start,1));
    return read(start === (options.visitDay || '2026-12-14') ? [visit] : []);
  });
  t.mock.method(User,'findOne',q=>{
    assert.deepEqual(q,{_id:user._id,active:true,role:'customer'});
    return read(options.inactive ? null : user);
  });
  t.mock.method(job.OptOut,'exists',async()=>options.off);
  t.mock.method(Appointment,'findOne',filter=>{
    assert.equal(filter.status,'completed');
    assert.equal(filter.$or[0].customer, user._id);
    return read(options.newer ? {_id:randomUUID()} : visit);
  });
  t.mock.method(Appointment,'exists',async q=>{
    assert.deepEqual(q.status.$in,['pending','confirmed']);
    assert.deepEqual(q.$or,[{customer:user._id},{customer:null,customerPhone:user.phone}]);
    assert.ok(q.date.$gte instanceof Date);
    return options.booked;
  });
  t.mock.method(job.Receipt,'exists',async q=>claims.has(q._id));
  t.mock.method(job.Receipt,'updateOne',async (key,change)=>{
    if (!change.$setOnInsert || claims.has(key._id)) return {upsertedCount:0};
    claims.add(key._id);
    return {upsertedCount:1};
  });
  t.mock.method(push,'sendToUser',async(customer,payload)=>{
    sent.push({customer,...payload});
    return {sent:1};
  });
  return sent;
}

test('two exact haircut anniversaries at 18:00 Jerusalem, including DST',async t=>{
  const calls=fixture(t);
  const cfg=await job.config();
  assert.deepEqual(job.schedule(cfg,at),[{stage:'first',day:'2026-12-14'},{stage:'second',day:'2026-11-28'}]);
  assert.equal(job.schedule(cfg,new Date('2026-07-01T15:00Z'))[0].day,'2026-06-17');
  assert.equal(job.schedule(cfg,new Date('2026-04-03T15:00Z'))[0].day,'2026-03-20');
  for(const time of ['2026-12-28T15:59Z','2026-12-28T16:15Z','2026-12-28T22:30Z']) await job.run(new Date(time));
  assert.equal(calls.length,0);
  assert.deepEqual(job.schedule({...cfg,enabled:false},at),[]);
  assert.equal(job.schedule({...cfg,followUp:false},at).length,1);
  assert.equal(job.schedule({...cfg,time:'17:00',first:10},new Date('2026-12-28T15:00Z'))[0].day,'2026-12-18');
});
test('new visit, future booking, opt-out, blocked and unrelated past visits are skipped',async t=>{
  for(const opts of [{newer:true},{booked:true},{inactive:true},{off:true},{visitDay:'2026-12-07'},{visitDay:'2026-12-13'}]){
    await t.test(JSON.stringify(opts),async sub=>{
      const calls=fixture(sub,opts);
      await job.run(at);
      assert.equal(calls.length,0);
    });
  }
});
test('first and follow-up each send once, independently of retries and parallel workers',async t=>{
  const calls=fixture(t);
  await Promise.all([job.run(at),job.run(at)]);
  await job.run(new Date(+at+60000));
  await job.run(new Date('2027-01-13T16:00Z'));
  assert.equal(calls.length,2);
  assert.deepEqual(calls.map(c=>c.tag),['rebook-first-'+visit._id,'rebook-second-'+visit._id]);
  for (const c of calls) {
    assert.equal(c.customer,user._id);
    assert.equal(c.url,'./index.html?open=booking');
    assert.match(c.title,/تجدّد/);
    assert.match(c.body,/أهلاً أحمد 👋/);
    assert.ok(!c.body.includes('علي') && !c.body.includes(user.phone));
  }
});
test('settings are owner-only, validated and separate from the personal preference',async t=>{
  fixture(t);
  const cfg=await job.config();
  for (const route of routes.stack.filter(s=>s.route?.path==='/rebooking')){
    assert.deepEqual(route.route.stack.slice(0,2).map(r=>r.handle),[protect,ownerOnly]);
  }
  assert.ok(job.validate(cfg));
  for (const edits of [{first:0},{first:14.5},{second:14},{time:'24:60'},{enabled:'true'},{serviceIds:['foreign']},{title:' '},{body:'x'.repeat(401)}]) {
    assert.equal(job.validate({...cfg,...edits}),null);
  }
  assert.equal(job.validate({...cfg,body:'أهلاً {name}', admin:true}).admin,undefined);
  const pref=routes.stack.find(s=>s.route?.path==='/rebooking/preference' && s.route.methods.put).route;
  let key;
  t.mock.method(job.OptOut,'updateOne',async filter=>{key=filter});
  await pref.stack.at(-1).handle({user:{role:'customer',_id:user._id},body:{enabled:false,_id:'other'}},{json(){}});
  assert.deepEqual(key,{_id:user._id});
});
