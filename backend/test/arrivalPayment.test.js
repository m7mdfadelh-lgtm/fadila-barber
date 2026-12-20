const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const Service = require('../models/Service');
const club = require('../services/club');
const {Ledger, balance, settleArrival} = require('../services/ledger');
const {daily:{summarize}} = require('../routes/debtRoutes');
const {markArrivalWithPayment} = require('../controllers/appointmentController');
const owner = '0123456789abcdef01234567';
const at = new Date('2026-12-19T13:12Z');
const day = '2026-12-19';

function scenario(t, changes={}) {
  const session={};
  const log=[];
  let account;
  const a={id:'booking',_id:'booking',status:'confirmed',customer:null,price:60,
    service:'Haircut',date:new Date(Date.now()-86400000),time:'10:00',rewardIds:[],
    isModified:k=>k==='status',__v:0,save:async opts=>{
      assert.equal(opts.session,session);log.push('arrival');
    },...changes};
  t.mock.method(Appointment,'findById',()=>Object.assign(Promise.resolve(a),{session:async()=>a}));
  t.mock.method(Ledger,'init',async()=>{});
  t.mock.method(Ledger,'findById',key=>({session:async s=>{
    assert.equal(s,session);assert.equal(key,a.customer||'guest-booking');return account;
  }}));
  t.mock.method(Ledger.prototype,'save',async function(opts){
    assert.equal(opts.session,session);await this.validate();log.push('ledger');account=this;
  });
  t.mock.method(mongoose.connection,'transaction',async fn=>{
    log.push('begin');
    try {await fn(session);log.push('commit')}catch(e){log.push('rollback');throw e}
  });
  const arrive=async(payment,role='owner')=>{
    const res={code:200,status(code){this.code=code;return this},json(body){this.body=body}};
    await markArrivalWithPayment({user:{_id:owner,role},params:{id:a.id},body:{payment,redeem:true}},res);
    return res;
  };
  return {arrive,a,log,session,account:()=>account};
}

test('one click records one full receipt using the stored price and cannot repeat',async t=>{
  const f=scenario(t);
  const payment={mode:'full',expectedPrice:6000,paid:1,cents:9999};
  assert.equal((await f.arrive(payment,'customer')).code,403);
  const res=await f.arrive(payment);
  assert.equal(res.body.settlement,'full');
  assert.deepEqual(f.log,['begin','arrival','ledger','commit']);
  assert.equal(balance(f.account()),0);
  assert.equal(f.account().entries[1].cents,6000);
  assert.equal(f.account().entries[1].method,null);
  assert.equal(f.account().entries[1].at.getTime(),f.a.customerArrivedAt.getTime());
  assert.equal((await f.arrive(payment)).code,409);
  assert.equal(f.account().entries.length,2);
  assert.equal(res.body.data.entries,undefined);
});
test('discounted visit settles the final price within the reward transaction',async t=>{
  const f=scenario(t,{customer:owner,rewardIds:['reward'],price:60,originalPrice:60,discountAmount:15});
  const reward={booking:f.a.id};
  const user={rewards:{id:()=>reward},isModified:()=>true,save:async({session})=>{
    assert.equal(session,f.session);f.log.push('reward');
  }};
  t.mock.method(club.Config,'findById',async()=>({loyalty:false}));
  t.mock.method(User,'findById',()=>({session:async()=>user}));
  t.mock.method(Service,'findOne',()=>({session:async()=>({id:'cut'})}));
  assert.equal((await f.arrive({mode:'full',expectedPrice:4500})).code,200);
  assert.deepEqual(f.log,['begin','reward','arrival','ledger','commit']);
  assert.equal(f.account().entries[1].cents,4500);
  assert.ok(reward.usedAt);
});
test('a free visit has no financial entries',async t=>{
  const f=scenario(t,{price:0});
  assert.equal((await f.arrive({mode:'full',expectedPrice:0})).body.settlement,'free');
  assert.equal(f.account(),undefined);
});
for(const mode of ['unpaid','partial']){
  test(mode+' is preserved and only actual receipts reach the family',async t=>{
    const f=scenario(t,{status:'completed',customerArrivedAt:at});
    await settleArrival(f.a,{mode,paid:2000,method:0,expectedPrice:6000},owner,at,f.session);
    assert.equal(balance(f.account()),mode==='unpaid'?6000:4000);
    assert.deepEqual(summarize(f.account().entries),mode==='unpaid'?[]:[{date:day,cents:2000,revision:1}]);
    assert.equal(await settleArrival(f.a,{mode:'existing'},owner,at,f.session),'existing');
    await assert.rejects(settleArrival(f.a,{mode:'full',expectedPrice:6000},owner,at,f.session),{ledgerStatus:409});
    assert.equal(f.log.length,1);
  });
}
test('stale price, stale debt or invalid partial payments roll back the visit',async t=>{
  const f=scenario(t);
  for(const payment of [{mode:'full',expectedPrice:5000},{mode:'existing'},...[-1,0,6000,7000,1.5].map(paid=>({mode:'partial',method:1,paid,expectedPrice:6000}))]){
    f.a.status='confirmed';
    assert.ok([400,409].includes((await f.arrive(payment)).code));
    assert.equal(f.log.at(-1),'rollback');
    assert.equal(f.account(),undefined);
  }
});
test('concurrent ledger conflict rolls back arrival instead of counting twice',async t=>{
  const f=scenario(t);
  t.mock.method(Ledger.prototype,'save',async()=>{throw Object.assign(Error('duplicate'),{code:11000})});
  assert.equal((await f.arrive({mode:'full',expectedPrice:6000})).code,409);
  assert.deepEqual(f.log,['begin','arrival','rollback']);
});

const fs=require('node:fs'),path=require('node:path');
const frontend=path.resolve(__dirname,'../../frontend');
test('dashboard shows the price and submits exactly once, including exceptions',{skip:!fs.existsSync(frontend)},async()=>{
  const read=file=>fs.readFileSync(path.join(frontend,file),'utf8');
  const dashboard=read('dashboard.js');
  const visit=dashboard.slice(dashboard.indexOf('const arrivalsInProgress'),dashboard.indexOf('function renderCustomersManagement()',dashboard.indexOf('const arrivalsInProgress')));
  const booking={_id:'a',status:'confirmed',price:45,customerName:'Example',service:'Cut'};
  const sent=[],fields={},handlers={};
  const $=id=>id==='ownerPanel-revenue'?null:fields[id]??={value:'',showModal(){},close(){},querySelectorAll:()=>[]};
  const ctx={$,safe:String,appointmentDateString:()=>day,customers:[],appointments:[booking],
    document:{querySelectorAll:()=>[],addEventListener(event,fn){handlers[event]=fn}},
    alert:assert.fail,renderBusinessSummary(){},renderCustomersManagement(){},loadAppointments:async()=>{},
    api:async(url,opts)=>{
      if(url==='/debts')return [];
      assert.equal(url,'/appointments/a/arrived-with-payment');
      sent.push(JSON.parse(opts.body).payment);
      return {success:true,settlement:sent.at(-1).mode};
    }};
  const ui=require('node:vm').runInNewContext(read('debts.js')+'\n'+visit+'\n({Debts,arrivalAction,markCustomerArrived})',ctx);
  handlers.DOMContentLoaded();
  await ui.Debts.load();
  assert.match(ui.arrivalAction(booking),/حضر ودفع.*₪45/);
  await Promise.all([ui.markCustomerArrived('a',{}),ui.markCustomerArrived('a',{})]);
  assert.deepEqual(sent,[{mode:'full',expectedPrice:4500}]);
  for(const op of ['partial','unpaid']){
    handlers.click({target:{closest:()=>({dataset:{debtOp:op,key:'a'}})}});
    $('debtAmount').value='45';
    $('debtPaid').value='20';
    $('paymentMethod').value='1';
    await $('debtForm').onsubmit({preventDefault(){},submitter:{value:'arrive'}});
    assert.equal(sent.at(-1).mode,op);
    assert.equal(sent.at(-1).paid,op==='partial'?2000:0);
  }
  assert.equal(sent.length,3);
});

const {daily:{historicPrice,importArrivals}}=require('../routes/debtRoutes');
const start=new Date('2026-12-16T22:00:00Z');
const visit={id:'recorded',date:new Date('2026-12-17T10:00Z'),time:'12:00',customerArrivedAt:new Date('2026-12-17T10:02Z'),status:'completed',service:'Trim',price:45};
test('catch-up excludes covered December dates, missing arrivals, no-shows, future and free services',()=>{
  assert.equal(historicPrice(visit,at),4500);
  assert.equal(historicPrice({...visit,date:start,time:'00:00',customerArrivedAt:start},at),4500);
  assert.equal(historicPrice({...visit,price:null,originalPrice:60,discountAmount:15},at),4500);
  for(const changes of [{date:new Date(+start-1)},{customerArrivedAt:new Date(+start-1)},
    {customerArrivedAt:null},{customerArrivedAt:new Date(+at+1000)},{price:0},{price:null},
    {status:'cancelled'},{status:'no-show'},{status:'confirmed'}, {status:'pending'}]){
    assert.equal(historicPrice({...visit,...changes},at),0);
  }
});

test('catch-up keeps the original date, protects linked debts and never reruns loyalty or reversed payments',async t=>{
  const session={}, accounts=new Map();
  const visits=['unpaid','partial','recorded','free'].map(id=>({...visit,id,price:id==='free'?0:45}));
  t.mock.method(Appointment,'find',filter=>{
    assert.equal(+filter.date.$gte,+start);
    assert.equal(filter.status,'completed');
    return {select(){return this},sort(){return this},lean:async()=>visits.map(a=>({_id:a.id}))};
  });
  t.mock.method(Appointment,'findById',id=>({session:async()=>visits.find(a=>a.id===id)}));
  t.mock.method(Ledger,'init',async()=>{});
  t.mock.method(Ledger,'exists',filter=>({session:async()=>{
    const id=filter.$or[0].bookings;
    return ['unpaid','partial'].includes(id)||accounts.has('guest-'+id);
  }}));
  t.mock.method(Ledger,'findById',id=>({session:async()=>accounts.get(id)}));
  t.mock.method(Ledger.prototype,'save',async function(opts){
    assert.equal(opts.session,session);await this.validate();accounts.set(this.id,this);
  });
  t.mock.method(mongoose.connection,'transaction',async fn=>fn(session));
  t.mock.method(club,'applyChange',assert.fail);
  assert.deepEqual(await importArrivals(owner,at),{importedVisits:1,importedCents:4500});
  const account=accounts.get('guest-recorded');
  assert.equal(accounts.size,1);
  assert.equal(balance(account),0);
  assert.deepEqual(summarize(account.entries),[{date:'2026-12-17',cents:4500,revision:1}]);
  account.entries[1].reversedAt=at;
  assert.deepEqual(await importArrivals(owner,at),{importedVisits:0,importedCents:0});
  assert.deepEqual(summarize(account.entries),[{date:'2026-12-17',cents:0,revision:2}]);
});

test('monthly report preserves the opening period, ignores future reservations and counts each receipt once',async()=>{
  const read=file=>fs.readFileSync(path.join(frontend,file),'utf8');
  const report=read('dashboard.js').split('function renderBusinessSummary(){')[1].split('\n}')[0];
  const fields={},$=id=>fields[id]??={value:''};
  const context={$,document:{addEventListener(){},querySelectorAll:()=>[]},customers:[],safe:String,
    appointments:[{...visit,_id:'old',d:'2026-12-16',price:60},{...visit,_id:'paid',d:day},
      {...visit,_id:'unpaid',d:day},{...visit,_id:'future',d:'2026-12-25',status:'confirmed'}],
    appointmentDateString:a=>a.d,getTodayInJerusalem:()=>day,
    api:async()=>[{id:'example',entries:[{kind:'charge',appointment:'paid'},{kind:'charge',appointment:'unpaid'},
      {kind:'payment',day,cents:4500},{kind:'payment',day,cents:2700,reversedAt:at}]}]};
  const run=require('node:vm').runInNewContext(read('debts.js')+'\nasync function run(){await Debts.load();'+report+'\n}\nrun',context);
  await run();
  assert.equal($('summaryMonthRevenue').textContent,'₪105');
  assert.equal($('summaryMonthBookings').textContent,3);
});
