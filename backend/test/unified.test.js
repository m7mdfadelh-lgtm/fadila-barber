const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const mongoose=require('mongoose');
const auth=require('../controllers/authController');
const access=require('../controllers/accountAccess');
const agenda=require('../services/agenda');
const User=require('../models/User');
const Visit=require('../models/Appointment');
const Hours=require('../models/BusinessSettings');
const Service=require('../models/Service');
const {jerusalemDateTimeToUtc:instant}=require('../utils/timeZone');
const root=path.join(__dirname,'../../frontend');
const source=name=>fs.readFileSync(path.join(root,name),'utf8');
const date='2099-06-14';
const h={enabled:true,start:'09:00',end:'18:00',breaks:[{start:'12:00',end:'12:30'}]};
const settings={dateOverrides:[{date,...h}]};
const first='a'.repeat(24),second='b'.repeat(24);
const patch=(id,time,duration)=>({id,time,duration,date,version:2});
const rows=()=>[patch(first,'15:30',30),patch(second,'16:00',30)].map((p,i)=>Visit.hydrate({
  _id:p.id,__v:2,customerName:['أول','ثاني'][i],customerPhone:'0501234567',time:p.time,date:instant(date,p.time),
  service:'حلاقة',price:60,duration:p.duration,status:'confirmed'
}));
const response=()=>({code:200,status(c){this.code=c;return this},set(){return this},json(data){this.result=data}});
test('one identifier selects a unique owner by username or phone, including legacy customer-only logins',async t=>{
  const owner=User.hydrate({_id:first,username:'shop',role:'owner',phone:'0505551234',active:true});
  const client=User.hydrate({_id:second,username:'client',role:'customer',phone:'0502221111',active:true});
  for(const u of [client,owner])u.comparePassword=async p=>p==='valid-test-pass';
  t.mock.method(User,'findOne',async f=>f.username==='shop'&&f.role==='owner'?owner:null);
  t.mock.method(User,'find',f=>({limit:()=>[client,owner].filter(u=>(f.phone||f.$or[0].phone)===u.phone&&(!f.role||f.role===u.role))}));
  for(const [data,role] of [[{identifier:' SHOP '},'owner'],[{identifier:'+972505551234'},'owner'],[{phone:owner.phone},null],
    [{identifier:'client'},null],[{identifier:'٠٥٠٢٢٢١١١١'},'customer'],[{identifier:'shop',password:'invalid'},null]]){
    const res=response();await auth.login({body:{password:'valid-test-pass',...data}},res);
    assert.equal(res.result.user?.role||null,role);
    assert.equal(res.result.user?.password,undefined);
  }
  assert.equal(await access.identify({}),null);
  owner.phone=client.phone;assert.equal(await access.identify(client.phone),null);
  owner.phone='0500000000';assert.equal(await access.identify(owner.phone),null);
});
test('existing sessions work at version zero, elevated access needs an owner and reset revokes old sessions',async t=>{
  const {protect,ownerOnly}=require('../middleware/authMiddleware');
  const user=User.hydrate({_id:first,active:true,role:'customer'});
  t.mock.method(User,'findById',async()=>user);
  const req={headers:{authorization:'Bearer '+auth.newSession(user)}},res=response();
  let count=0;const next=()=>count++;
  await protect(req,res,next);assert.equal(count,1);
  ownerOnly(req,res,next);assert.equal(res.code,403);
  user.sessionVersion++;await protect(req,res,next);assert.equal(res.code,401);assert.equal(count,1);
});
test('recovery codes are stored as hashes and invalidated with password changes',async t=>{
  const u=User.hydrate({_id:first,username:'shop',active:true,role:'owner'});
  u.comparePassword=async p=>p==='old';
  u.save=async()=>{};
  const res=response();
  await access.issue({user:u,body:{current:'old'}},res);
  assert.match(u.recoveryHash,/^[a-f0-9]{64}$/);
  assert.notEqual(res.result.code.replaceAll('-',''),u.recoveryHash);
  t.mock.method(User.db,'transaction',fn=>fn({}));
  await access.change({user:u,body:{current:'old',password:'valid-test',again:'valid-test'}},res);
  assert.equal(u.recoveryHash,undefined);assert.equal(u.sessionVersion,1);
  assert.equal(u.toSafeObject().recoveryHash,undefined);
});
test('save final schedule in one transaction, even when moving before shortening and adding a walk-in',async t=>{
  const session={},writes=[],log=[];
  const query=data=>({session:s=>{assert.equal(s,session);return data}});
  t.mock.method(mongoose.connection,'transaction',fn=>fn(session));
  t.mock.method(mongoose.model('AgendaLock'),'updateOne',async(...args)=>assert.equal(args[2].session,session));
  t.mock.method(Hours,'findOne',()=>query(settings));
  t.mock.method(Service,'findOne',()=>query({name:'حلاقة',price:75,duration:30}));
  t.mock.method(Visit,'find',()=>query([]));
  t.mock.method(Visit,'findById',id=>query(rows().find(a=>a.id===id)));
  t.mock.method(Visit.prototype,'save',async function(o){assert.equal(o.session,session);await this.validate();writes.push(this)});
  t.mock.method(mongoose.model('AgendaHistory').prototype,'save',async function(o){assert.equal(o.session,session);log.push(this)});
  const move=patch(second,'15:55',30);
  await assert.rejects(agenda.saveBatch([move,patch(first,'15:30',30)],first),e=>
    e.ids.length===2&&/أول.*15:30.*ثاني.*15:55.*5 دقيقة/.test(e.message));
  assert.equal(writes.length,0);
  await agenda.saveBatch([move,patch(first,'15:30',25),{...patch('draft-1234abcd','16:25',20),guest:true,name:'ثالث',phone:'0501234567',service:'حلاقة'}],first);
  assert.deepEqual(writes.map(a=>[a.time,a.duration,a.price]),[['15:55',30,60],['15:30',25,60],['16:25',20,75]]);
  assert.equal(log.length,3);assert.equal(log[1].before.duration,30);assert.equal(log[2].before,null);
});
test('stale edits, active rewards, invalid intervals and breaks are rejected',()=>{
  const [a]=rows(),p=patch(first,'15:35',25);
  for(const data of [{...p,version:1},{...p,time:'15:32'},{...p,duration:4},{...p,date:'2025-02-30'}])
    assert.throws(()=>agenda.assign(a,data,new Date()),e=>!!e.club);
  a.rewardIds=[second];assert.throws(()=>agenda.assign(a,p,new Date()),/مكافأة/);
  a.time='12:10';assert.throws(()=>agenda.checkDay(date,settings,[a],new Set([a.id])),/استراحة/);
  a.status='cancelled';agenda.checkDay(date,settings,[a],new Set([a.id]));
});
test('front-end draft matches API overlap, free time, hours and zero overlap on adjacent visits',{skip:!fs.existsSync(root)},()=>{
  const context={timelinePendingChanges:{[second]:{}},minutesFromTime:t=>60*+t.slice(0,2)+ +t.slice(3),timeFromMinutes:t=>String(t)};
  const calc=vm.runInNewContext(source('agenda.js')+'\nAgenda.calculate',context);
  const all=rows().map(a=>({...a.toObject(),date,_id:a.id}));
  all[1].time='15:55';assert.equal(calc(all,h,date).conflicts.length,1);
  all[0].duration=25;
  const result=calc(all,h,date);assert.equal(result.conflicts.length,0);
  assert.equal(result.free,455);assert.equal(result.percent,11);assert.equal(result.gaps.at(-1)[0],985);
});
test('business rollback copies preserve BSON values and reject modified snapshots',()=>{
  process.env.SNAPSHOT_SECRET=require('node:crypto').randomBytes(32).toString('hex');
  const {seal,open,project}=require('../services/snapshots');
  const data={appointments:[{_id:new mongoose.Types.ObjectId(),date:new Date()}]};
  const record=seal(data);
  assert.deepEqual(open(record),data);
  assert.equal(project.users.password,0);assert.equal(project.users.recoveryHash,0);
  record.content[1]^=1;assert.throws(()=>open(record));
});
test('only valid native registrations can use the matching provider',()=>{
  const {valid}=require('../services/nativePush');
  assert.ok(valid('ios','ios:'+'ab'.repeat(32)));
  assert.ok(!valid('android','ios:'+'ab'.repeat(32)));
  assert.ok(!valid('ios','ios:invalid/path'));
  assert.ok(valid('android','android:'+'abcd-123:'.repeat(8)));
});
test('all fields exist once, scripts compile together and the install prompt no longer blocks login',{skip:!fs.existsSync(root)},()=>{
  for(const page of ['index','admin','dashboard']){
    const html=source(page+'.html');
    const scripts=[...html.matchAll(/<script src="([^"?]+).*?"><\/script>/g)].map(m=>source(m[1]));
    new vm.Script(scripts.join('\n;\n'));
    const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(ids.length,new Set(ids).size);
    assert.ok(ids.includes(page==='admin'?'recoveryOpen':'accountOpen'));
    if(page==='dashboard')for(const [,id] of source('agenda.js').matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(id),id);
  }
  assert.match(source('index.html'),/name="identifier" type="text"/);
  assert.match(source('app.js'),/identifier:identifier.value/);
  assert.ok(!source('pwa.js').includes('if(gate&&!isStandalone()&&!window.FadilaNotice'));
});

for (const same of [true,false]) test('approve a time change '+(same?'preserving the custom visit':'using the new service terms'),async t=>{
  const {resolveChangeRequest}=require('../controllers/appointmentChangeRequestController');
  const [visit]=rows();
  visit.duration=25;
  const requestedService=same?visit.service:'خدمة مختلفة';
  visit.changeRequest={action:'change',status:'pending',requestedService,requestedDate:date,requestedTime:'15:55'};
  t.mock.method(Visit,'findById',async()=>visit);
  t.mock.method(Visit,'find',async()=>[]);
  t.mock.method(Hours,'findOne',async()=>settings);
  t.mock.method(Service,'findOne',async()=>({name:requestedService,price:85,duration:45}));
  t.mock.method(require('../services/club'),'applyChange',async()=>{});
  t.mock.method(require('../models/Message'),'deleteMany',async()=>{});
  t.mock.method(require('../services/pushService'),'sendToUser',async()=>({sent:0}));
  t.mock.method(agenda,'record',async()=>{});
  const res=response();
  await resolveChangeRequest({user:{role:'owner',_id:first},params:{id:first},body:{decision:'approved'}},res);
  assert.equal(res.code,200);
  assert.equal(visit.time,'15:55');
  assert.deepEqual([visit.duration,visit.price],same?[25,60]:[45,85]);
});
