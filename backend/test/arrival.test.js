const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const User = require('../models/User');
const club = require('../services/club');
const push = require('../services/pushService');
const {markCustomerArrived} = require('../controllers/appointmentController');

function setup(t, overrides={}) {
  const a={id:'booking', status:'confirmed', date:new Date('2025-01-01T10:00:00Z'),
    time:'12:00', service:'haircut', price:70, customer:'member',rewardIds:[],
    isModified:key=>key==='status',save:async()=>{},...overrides};
  const user={_id:'member',name:'محمد مثال',stamps:9,rewards:[],isModified:()=>true,save:async()=>{}};
  const query=value=>({session:async()=>value});
  t.mock.method(Appointment,'findById',()=>Object.assign(Promise.resolve(a),query(a)));
  t.mock.method(club.Config,'findById',async()=>({loyalty:true,services:['cut'],target:10,discount:100}));
  t.mock.method(Service,'exists',async filter=>filter.name==='haircut');
  t.mock.method(Service,'findOne',()=>query({id:'cut'}));
  t.mock.method(User,'findById',()=>query(user));
  t.mock.method(mongoose.connection,'transaction',async fn=>fn({}));
  t.mock.method(push,'sendToUser',async()=>{});
  t.mock.method(push,'sendToOwners',async()=>{});
  async function arrive(role='owner'){
    const res={code:200,status(code){this.code=code;return this},json(body){this.body=body}};
    await markCustomerArrived({user:{role},params:{id:a.id},body:{}},res);
    return res.code;
  }
  return {a,user,arrive};
}
test('existing arrival completes once, preserves time and awards free haircut',async t=>{
  const original=new Date('2025-01-01T09:59:00Z');
  const {a,user,arrive}=setup(t,{customerArrivedAt:original});
  assert.equal(await arrive('customer'),403);
  assert.equal(await arrive(),200);
  assert.equal(a.customerArrivedAt,original);
  assert.equal(a.status,'completed');
  assert.equal(a.clubSettled,true);
  assert.equal(await arrive(),409);
  assert.equal(user.stamps,0);
  assert.deepEqual(user.rewards,[{kind:'loyalty',percent:100}]);
});
for(const changes of [{status:'cancelled'},{status:'no-show'},{status:'pending'},{date:new Date('2099-01-01')},{changeRequest:{status:'pending'}},{rewardIds:['gift']}]){
  test('reject arrival '+JSON.stringify(changes),async t=>{
    const {arrive,user}=setup(t,changes);
    assert.equal(await arrive(),409);
    assert.equal(user.stamps,9);
  });
}
for(const changes of [{price:0},{service:'other'},{customer:null}]){
  test('no credit for '+JSON.stringify(changes),async t=>{
    const {arrive,user,a}=setup(t,changes);
    assert.equal(await arrive(),200);
    assert.equal(a.status,'completed');
    assert.equal(user.stamps,9);
    assert.equal(push.sendToUser.mock.callCount(),0);
  });
}
test('first arrival records a timestamp and one visit without issuing a reward',async t=>{
  const {a,user,arrive}=setup(t);
  user.stamps=0;
  assert.equal(await arrive(),200);
  assert.ok(a.customerArrivedAt instanceof Date);
  assert.equal(user.stamps,1);
  assert.equal(await arrive(),409);
  assert.equal(user.stamps,1);
  assert.equal(user.rewards.length,0);
});

for(const [visit,title,body] of [
  [4,'شكراً لزيارتك محمد ❤️','تمت إضافة نقطة ✂️ رصيدك 4/10\nباقي 6 حلاقات لهديتك 🎁'],
  [9,'اقتربت من هديتك محمد 😍','رصيدك 9/10 ✂️ باقي حلاقة واحدة!'],
  [10,'مبروك محمد 🎉','أكملت 10 حلاقات، حلاقتك القادمة مجاناً! 🎁']
]) {
  test('visit '+visit+' sends the customer one personalized message',async t=>{
    const {user,arrive}=setup(t);
    user.stamps=visit-1;
    assert.equal(await arrive(),200);
    assert.equal(await arrive(),409);
    const calls=push.sendToUser.mock.calls;
    assert.equal(calls.length,1);
    assert.deepEqual(calls[0].arguments,['member',{title,body,tag:'progress-booking',url:'./index.html#club'}]);
    assert.equal(push.sendToOwners.mock.callCount(),visit===10?1:0);
  });
}

test('manual balance changes do not claim a visit',async t=>{
  const {user}=setup(t);
  await club.progress(user,0,'manual',{target:10});
  assert.equal(push.sendToUser.mock.calls[0].arguments[1].body,'9 / 10');
});

test('a custom campaign uses the configured target and discount',async t=>{
  const {user}=setup(t);
  user.stamps=0;
  await club.progress(user,1,'custom',{target:5,discount:50},{visit:true});
  assert.equal(push.sendToUser.mock.calls[0].arguments[1].body,'أكملت 5 حلاقات، لك خصم 50% على حلاقتك القادمة! 🎁');
});
