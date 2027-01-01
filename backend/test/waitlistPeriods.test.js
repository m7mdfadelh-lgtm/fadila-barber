const {test}=require('node:test');
const assert=require('node:assert/strict');
const Entry=require('../models/WaitlistEntry');
const Service=require('../models/Service');
const {join}=require('../controllers/waitlistController');
const {matchesPeriod}=require('../services/waitlistService');
test('local slot start determines the period, old records remain eligible',()=>{
  for(const [slot,name] of [['09:05','morning'],['11:55','morning'],['12:00','afternoon'],['16:55','afternoon'],['17:00','evening'],['20:10','evening']]){
    assert.equal(matchesPeriod([name],slot),true);
    assert.equal(matchesPeriod(['morning','evening'],slot),name!=='afternoon');
    assert.equal(matchesPeriod(undefined,slot),true);
    assert.equal(matchesPeriod([],slot),true);
  }
});
test('customer can change their own time preferences without a second entry',async t=>{
  const calls=[];
  t.mock.method(Service,'exists',async()=>true);
  t.mock.method(Entry,'findOneAndUpdate',async(...args)=>{calls.push(args);return args[1].$set});
  const save=async(periods,date='2099-02-28')=>{
    const res={code:200,status(c){this.code=c;return this},json(data){return {...data,code:this.code}}};
    return join({user:{_id:'id',name:'Client',role:'customer'},body:{date,service:'Haircut',periods,customer:'other'}},res);
  };
  for(const periods of [null,[],{},'morning',['dawn'],['morning',null]])assert.equal((await save(periods)).code,400);
  assert.equal((await save(['evening'],'2099-02-29')).code,400);
  assert.equal(calls.length,0);
  assert.deepEqual((await save(['evening','evening','morning'])).data.periods,['evening','morning']);
  assert.deepEqual((await save(['afternoon'])).data.periods,['afternoon']);
  assert.deepEqual((await save()).data.periods,[]);
  for(const [where,,options] of calls){
    assert.deepEqual(where,{customer:'id',service:'Haircut',date:'2099-02-28'});
    assert.equal(options.upsert,true);
  }
});
test('release notifies matching preferences and older entries only',async t=>{
  const pushed=[],saved=[],owner=[];
  t.mock.method(require('../services/pushService'),'sendToOwners',async p=>owner.push(p));
  t.after(()=>{assert.equal(owner.length,1);assert.match(owner[0].body,/3$/)});
  const rows=[['a',['morning']],['b',['afternoon']],['c',['morning','evening']],['d',undefined],['e',[]]]
    .map(([customer,periods])=>({customer,periods,save:async()=>saved.push(customer)}));
  t.mock.method(Service,'findOne',async()=>({duration:30}));
  t.mock.method(require('../models/Appointment'),'find',async()=>[]);
  t.mock.method(require('../models/BusinessSettings'),'findOne',async()=>({}));
  t.mock.method(require('../services/agenda'),'checkDay',()=>{});
  t.mock.method(Entry,'find',async()=>rows);
  t.mock.method(require('../services/pushService'),'sendToUser',async(id,payload)=>{
    pushed.push([id,payload.url]);return {sent:1};
  });
  await require('../services/waitlistService').notifyForReleasedAppointment({
    _id:'test',date:new Date('2099-02-28T15:00:00Z'),time:'17:00',service:'Haircut'
  });
  assert.deepEqual(pushed.map(([id])=>id),['c','d','e']);
  assert.deepEqual(saved,['c','d','e']);
  assert.match(pushed[0][1],/waitlistTime=17%3A00/);
});
