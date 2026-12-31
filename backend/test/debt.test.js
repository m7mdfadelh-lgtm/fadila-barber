const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const route=require('../routes/debtRoutes');
const {Ledger,record,balance,present}=route.ledger;
const {ownerOnly,protect}=require('../middleware/authMiddleware');
const actor='0123456789abcdef01234567';
const day=new Date('2026-01-31T21:45:00Z'),later=new Date('2026-01-31T22:10:00Z');
const booking={id:'booking',label:'Test service'};
const account=()=>new Ledger({_id:actor,name:'Test'});
const request=(action,cents,extra={})=>({action,cents,version:0,requestId:randomUUID(),...extra});

test('ledger always requires sign-in and owner authorization',()=>{
  assert.equal(route.stack[0].handle,protect);
  assert.equal(route.stack[1].handle,ownerOnly);
  ownerOnly({user:{role:'customer'}},{status(code){assert.equal(code,403);return {json(){}}}},()=>assert.fail());
});
test('partial payment, product, settlement and reversal retain history',async()=>{
  const a=account();
  record(a,request('charge',5000,{paid:1500}),actor,day,booking);
  assert.equal(balance(a),3500);
  record(a,request('charge',1250,{note:'Product'}),actor,day);
  record(a,request('pay',750),actor,later);
  assert.equal(balance(a),4000);
  record(a,request('pay',4000),actor,later);
  assert.equal(balance(a),0);
  const entries=present(a).entries;
  assert.equal(entries[1].day,'2026-01-31');
  assert.equal(entries[4].day,'2026-02-01');
  const cancel=()=>record(a,request('reverse',0,{paymentId:entries[4].id}),actor,later);
  cancel();
  assert.throws(cancel);
  assert.equal(balance(a),4000);
  assert.equal(a.entries.length,5);
  assert.ok(present(a).entries[4].reversedAt);
  await a.validate();
});
test('prevent replay, duplicate appointment, stale updates and overpayment',()=>{
  const a=account(),r=request('charge',4300);
  record(a,r,actor,day,booking);
  assert.equal(record(a,r,actor,day,booking),false);
  assert.throws(()=>record(a,request('charge',4300),actor,day,booking));
  for(const n of [0,-1,1.1,4301,NaN,'20'])assert.throws(()=>record(a,request('pay',n),actor,later));
  assert.throws(()=>record(a,request('charge',100,{paid:100}),actor,day));
  a.isNew=false;a.__v=0;
  assert.equal(present(a).version,1);
  assert.throws(()=>record(a,request('pay',100),actor,later));
  assert.equal(balance(a),4300);
});
const fs=require('node:fs'),path=require('node:path');
const frontend=path.resolve(__dirname,'../../frontend');
test('report counts each active receipt once on its payment day',{skip:!fs.existsSync(frontend)},async()=>{
  const a=account();
  record(a,request('charge',5000,{paid:1500}),actor,day,booking);
  record(a,request('pay',1000),actor,later);
  record(a,request('pay',2500),actor,later);
  record(a,request('reverse',0,{paymentId:a.entries.at(-1).id}),actor,later);
  const fields={},$=id=>fields[id]??={value:''};
  const read=file=>fs.readFileSync(path.join(frontend,file),'utf8');
  const report=read('dashboard.js').split('function renderBusinessSummary(){')[1].split('\n}')[0];
  const context={$,document:{addEventListener(){},querySelectorAll:()=>[]},api:async()=>[present(a)],safe:String,customers:[],
    appointments:[{_id:'booking',status:'completed',price:50},{_id:'other',status:'confirmed',price:30}],
    appointmentDateString:()=> '2026-01-31',getTodayInJerusalem:()=> '2026-01-31'};
  const run=require('node:vm').runInNewContext(read('debts.js')+'\nasync function run(){await Debts.load();'+report+'\n}\nrun',context);
  await run();
  assert.equal($('summaryMonthRevenue').textContent,'₪45');
  $('revenueMonthPicker').value='2026-02';
  await run();
  assert.equal($('summaryMonthRevenue').textContent,'₪10');
});
test('owner manual charges have no attendance and count only recorded receipts',()=>{
  for(const paid of [0,1250,5000]){
    const a=account(),body=request('charge',5000,{manual:true,paid,method:paid?0:null,sale:paid===5000,note:'Hair product'});
    assert.equal(record(a,body,actor,day),true);
    assert.equal(record(a,body,actor,day),false);
    assert.equal(balance(a),5000-paid);
    assert.deepEqual(Array.from(a.bookings),[]);
    assert.equal(present(a).entries.filter(e=>e.kind==='payment').reduce((s,e)=>s+e.cents,0),paid);
    assert.equal(a.entries[0].note,'Hair product');
  }
  for(const extra of [{paid:100},{paid:5000,sale:true},{paid:5001,sale:true,method:1},{paid:5000,method:1}]){
    assert.throws(()=>record(account(),request('charge',5000,{manual:true,...extra}),actor,day));
  }
});
