const test = require('node:test');
const assert = require('node:assert/strict');
const club = require('../services/club');

test('campaigns require activation and default to a free eleventh haircut', () => {
  const c = new club.Config();
  const customer = { stamps: 10, rewards: [] };
  assert.equal(c.birthday, false);
  assert.equal(club.award(customer,c), 0);
  assert.equal(customer.stamps,10);
  c.loyalty = true;
  assert.equal(club.award(customer,c),1);
  assert.equal(customer.stamps,0);
  assert.equal(club.quote(customer.rewards,80),0);
  assert.equal(club.award(customer,c),0);
});
test('birthday is a past calendar date, including leap day', () => {
  assert.ok(club.validBirth('2000-02-29'));
  for (const date of ['2001-02-29','1990-04-31','3000-01-01',null,'']) assert.equal(club.validBirth(date),false);
  assert.equal(club.anniversary('2000-02-29',2027),'2027-02-28');
  assert.equal(club.anniversary('2000-02-29',2028),'2028-02-29');
});
test('seven calendar days include the birthday and cross year boundaries', () => {
  const c = new club.Config();
  const r = {expires:club.shift('2026-12-29',c.days-1),percent:c.percent};
  assert.equal(club.state(r,'2027-01-04'),'available');
  assert.equal(club.state(r,'2027-01-05'),'expired');
  assert.equal(club.quote([r],100),75);
  assert.equal(club.quote([r],49.99),37.49);
  assert.match(club.formatGreeting({name:'אחמד פדילה'},c),/אחמד![\s\S]*25%[\s\S]*7 ימים/);
});
test('reservations and redemption take precedence over selection', () => {
  const r={service:'cut',expires:'2026-12-20'};
  assert.equal(club.state(r,'2026-12-16'),'selected');
  r.booking='booking';
  assert.equal(club.state(r,'2026-12-16'),'reserved');
  r.usedAt=new Date();
  assert.equal(club.state(r,'2026-12-22'),'used');
});

test('birthday window clamps month ends and counts only prior visits',()=>{
  const c=new club.Config();
  assert.equal(club.monthsBefore('2024-08-31',6),'2024-02-29');
  const day='2026-12-16',dates=['2026-06-16','2026-07-01','2026-08-02','2026-09-01','2026-09-28'];
  const qualifies=extra=>club.eligibility([...dates,...extra],day,c).eligible;
  assert.ok(qualifies([club.shift(day,-60)]));
  assert.ok(!qualifies([club.shift(day,-61)]));
  assert.ok(!qualifies(['2026-06-15',day,'2026-12-17']));
  assert.ok(!club.eligibility(['2026-12-15'],day,c).eligible);
  c.birthdayVisits=1;c.birthdayMonths=1;
  assert.ok(club.eligibility(['2026-11-16'],day,c).eligible);
  assert.ok(!club.eligibility(['2026-11-15'],day,c).eligible);
});
test('birthday job requires approved completed haircuts and grants once even after stamp reset',async t=>{
  const Service=require('../models/Service'),Appointment=require('../models/Appointment');
  const User=require('../models/User'),push=require('../services/pushService');
  const user={active:true,_id:'member',name:'Test',birthDate:'1999-12-16',stamps:0,rewards:[]};
  const c=new club.Config({birthday:true,services:['cut']});
  const query=rows=>({select:()=>({lean:async()=>rows})});
  t.mock.method(Service,'find',()=>query([{name:'Cut'}]));
  const rows=[];
  t.mock.method(Appointment,'find',filter=>{
    assert.equal(filter.status,'completed');
    assert.equal(filter.customerArrivedAt.$type,'date');
    assert.deepEqual(filter.service.$in,['Cut']);
    return query(rows);
  });
  let granted;
  t.mock.method(User,'updateOne',async(filter,update)=>{
    if(!update.$push || granted)return {modifiedCount:0};
    assert.equal(filter['rewards.year'].$ne,2026);
    granted=update.$push.rewards;
    return {modifiedCount:1};
  });
  const sent=t.mock.method(push,'sendToUser',async()=>{});
  const run=()=>club.checkBirthday(user,c,'2026-12-16');
  await run();
  assert.equal(sent.mock.callCount(),0);
  for(let n=1;n<=6;n++){
    const date=new Date(club.shift('2026-12-16',-n*25));
    rows.push({customer:'member',date,customerArrivedAt:date});
  }
  await run();await run();
  assert.equal(granted.percent,25);
  assert.equal(granted.expires,'2026-12-22');
  assert.equal(sent.mock.callCount(),1);
});
test('manual exception can be silent, plain wishes never promise a gift',async t=>{
  const User=require('../models/User'),push=require('../services/pushService');
  const user={name:'Test',_id:'customer',birthDate:'2000-01-01'};
  t.mock.method(User,'updateOne',async(filter,update)=>{
    assert.equal(update.$push.rewards.reminded,true);
    return {modifiedCount:1};
  });
  const sent=t.mock.method(push,'sendToUser',async()=>{});
  assert.equal(await club.issueBirthday(user,new club.Config(),'2026-12-30',false),true);
  assert.equal(sent.mock.callCount(),0);
  assert.doesNotMatch(club.plainWish(user),/%|خصم|هدية/);
});
test('no combination with free haircut even if discount stacking is enabled',async t=>{
  const mongoose=require('mongoose'),User=require('../models/User');
  t.mock.method(club.Config,'findById',async()=>({stack:true}));
  t.mock.method(mongoose.connection,'transaction',async fn=>fn({}));
  t.mock.method(User,'findById',()=>({session:async()=>({rewards:{id:kind=>({kind,percent:kind==='loyalty'?100:25})}})}));
  await assert.rejects(club.reserve({customer:'member'},['birthday','loyalty'],{}),/لا يمكن الجمع/);
});
