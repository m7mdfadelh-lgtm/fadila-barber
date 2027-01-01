const test=require('node:test'),assert=require('node:assert/strict');
const mongoose=require('mongoose'),queue=require('../services/queue'),agenda=require('../services/agenda'),push=require('../services/pushService');
const Entry=require('../models/WaitlistEntry'),Appointment=require('../models/Appointment'),User=require('../models/User'),Service=require('../models/Service'),Hours=require('../models/BusinessSettings');
const {jerusalemDateTimeToUtc:at}=require('../utils/timeZone'),{getDayKey}=require('../utils/businessHours');
const id='a'.repeat(24),customer='b'.repeat(24),id2='c'.repeat(24),customer2='d'.repeat(24),date='2099-01-07';
const service={name:'Cut',duration:25,price:40},owner={role:'owner',_id:'1'.repeat(24)};
const details={time:'17:00',updatedAt:'2098-01-01T12:00:00.000Z',duration:25,price:40};
const settings={workingHours:{[getDayKey(date)]:{enabled:true,start:'16:30',end:'19:00',breaks:[{start:'17:25',end:'17:45'}]}}};
async function call(fn,user,body,key=id){
 const res={status(n){this.code=n;return this},json(o){this.data=o},code:200};
 await fn({params:{id:key},body,user},res);return res;
}
function setup(t){
 const entries=new Map(),saved=[],pushed=[],session={};
 for(const [key,user] of [[id,customer],[id2,customer2]]){
   const entry=new Entry({_id:key,customer:user,service:'Cut',date,periods:['evening'],customerName:'Test',updatedAt:new Date(details.updatedAt)});
   entry.save=async opts=>assert.equal(opts.session,session);
   entries.set(key,entry);
 }
 let chain=Promise.resolve();
 t.mock.method(mongoose.connection,'transaction',fn=>{
   const run=chain.then(()=>fn(session));chain=run.catch(()=>{});return run;
 });
 const q=data=>({session:s=>{assert.equal(s,session);return data}});
 t.mock.method(Entry,'findOne',filter=>{
   const e=entries.get(filter._id);
   return q(e&&(!filter.customer||String(e.customer)===filter.customer&&String(e.offer?._id)===filter['offer._id']&&e.offer.state===filter['offer.state'])?e:null);
 });
 t.mock.method(Entry,'deleteOne',async(f,opt)=>{assert.equal(opt.session,session);return {deletedCount:Number(entries.delete(f._id))}});
 t.mock.method(User,'findOne',f=>q({_id:f._id,name:'Real Name',phone:'0500000001'}));
 t.mock.method(Service,'findOne',()=>q(service));
 t.mock.method(agenda,'record',async()=>{});
 t.mock.method(mongoose.model('AgendaLock'),'updateOne',async(f,d,o)=>assert.equal(o.session,session));
 t.mock.method(Hours,'findOne',()=>q(settings));
 t.mock.method(Appointment,'find',()=>q(saved));
 t.mock.method(Appointment.prototype,'save',async function(opts){assert.equal(opts.session,session);await this.validate();saved.push(this)});
 t.mock.method(push,'sendToUser',async(user,p)=>pushed.push([String(user),p.tag,p.title]));
 t.mock.method(push,'sendToOwners',async p=>pushed.push(['owner',p.tag]));
 return {entries,saved,pushed};
}
test('two assignments use schedule guard; only confirmed entry removed; no alert on silent booking',async t=>{
 const {saved,entries,pushed}=setup(t);
 const results=await Promise.all([id,id2].map(key=>call(queue.assign,owner,{...details,customerId:owner._id,notifyCustomer:false},key)));
 assert.deepEqual(results.map(r=>r.code),[200,409]);
 assert.equal(saved.length,1);assert.equal(String(saved[0].customer),customer);
 assert.equal(+saved[0].date,+at(date,'17:00'));assert.equal(saved[0].duration,25);
 assert.equal(saved[0].status,'confirmed');assert.deepEqual([...entries.keys()],[id2]);assert.equal(pushed.length,0);
});
test('check role, preferred time, breaks, closing, stale requests and notification option',async t=>{
 const {saved,entries,pushed}=setup(t);
 assert.equal((await call(queue.assign,{role:'customer',_id:customer},details)).code,403);
 for(const patch of [{time:'16:30'},{time:'17:10'},{time:'18:40'},{time:'21:00'},{duration:20},{price:1},{updatedAt:'old'}])
   assert.equal((await call(queue.assign,owner,{...details,...patch})).code,409);
 assert.equal(saved.length,0);assert.equal(entries.size,2);
 assert.equal((await call(queue.assign,owner,{...details,notifyCustomer:true})).code,200);
 assert.equal(pushed[0][0],customer);
});
test('only recipient can answer; decline preserves the request, superseded offer cannot be accepted',async t=>{
 const {entries,saved,pushed}=setup(t);
 await call(queue.offer,owner,details);
 const user={role:'customer',_id:customer},offerId=String(entries.get(id).offer._id);
 assert.equal(saved.length,0);assert.equal(pushed[0][1],'queue-offer-'+offerId);
 assert.equal(pushed[0][2],'اقتراح موعد من صالون فضيلة');
 assert.equal((await call(queue.respond,{...user,_id:customer2},{decision:'accept',offerId})).code,409);
 assert.equal((await call(queue.respond,user,{decision:'decline',offerId})).code,200);
 assert.equal(entries.size,2);assert.equal(entries.get(id).offer.state,'declined');
 await call(queue.offer,owner,{...details,time:'18:00'});
 assert.equal((await call(queue.respond,user,{decision:'accept',offerId})).code,409);
 const accept={decision:'accept',offerId:String(entries.get(id).offer._id),time:'18:15'};
 assert.equal((await call(queue.respond,user,accept)).code,200);
 assert.equal(saved[0].time,'18:00');assert.equal((await call(queue.respond,user,accept)).code,409);
 assert.equal(saved.length,1);
});
test('two acceptances do not double-book',async t=>{
 const {entries,saved}=setup(t),offers=[];
 for(const key of [id,id2]){
  await call(queue.offer,owner,details,key);
  offers.push([key,String(entries.get(key).offer._id),String(entries.get(key).customer)]);
 }
 const results=await Promise.all(offers.map(([key,offerId,_id])=>call(queue.respond,{role:'customer',_id},{decision:'accept',offerId},key)));
 assert.deepEqual(results.map(r=>r.code),[200,409]);
 assert.equal(saved.length,1);assert.equal(entries.size,1);
});
test('available times respect duration, break, periods and occupied slots',async t=>{
 t.mock.method(Hours,'findOne',async()=>settings);
 t.mock.method(Service,'find',()=>({lean:async()=>[service]}));
 t.mock.method(Appointment,'find',()=>({select:()=>({lean:async()=>[{date:at(date,'18:00'),time:'18:00',duration:30}]})}));
 const [row]=await queue.enrich([{date,service:'Cut',periods:['evening'],offer:{state:'pending',time:'18:00',duration:25,price:40}}]);
 assert.deepEqual(row.availableSlots,['17:00','18:30','18:35']);assert.equal(row.offer.state,'expired');
});
test('manual confirmation is limited to an owner and exact guest visit',async t=>{
 let writes=0;
 t.mock.method(Appointment,'findOneAndUpdate',async(q,op)=>{
  assert.equal(q.customer,null);assert.equal(+q.date,+at(date,'17:00'));writes++;return {oneOffReminderFor:op.$set?.oneOffReminderFor};
 });
 const body={date:at(date,'17:00').toISOString(),sent:true};
 assert.equal((await call(queue.reminder,{role:'customer'},body)).code,403);
 assert.equal((await call(queue.reminder,owner,body)).code,200);
 assert.equal((await call(queue.reminder,owner,{...body,sent:false})).data.oneOffReminderFor,null);
 assert.equal(writes,2);
});
