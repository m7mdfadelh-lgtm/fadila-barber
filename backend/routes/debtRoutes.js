// Owner-only ledger. Never embed financial data in customer or appointment responses.
const router = require('express').Router();
const mongoose = require('mongoose');
const { protect, ownerOnly } = require('../middleware/authMiddleware');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const { getJerusalemDateString, getAppointmentInstant } = require('../utils/timeZone');

const entry = new mongoose.Schema({
  kind: {type:String, enum:['charge','payment'], required:true},
  cents: {type:Number, required:true, min:1, validate:Number.isSafeInteger},
  sale:Boolean,method:Number,synced:Boolean,at: {type:Date,required:true}, note: String, appointment: String,
  actor: mongoose.Schema.Types.ObjectId, reversedAt:Date, reversedBy:mongoose.Schema.Types.ObjectId
});
const schema = new mongoose.Schema({
  _id:String, name:String, phone:String, entries:[entry],
  bookings:[String], requests:[String]
},{optimisticConcurrency:true,timestamps:true});
schema.index({bookings:1},{unique:true,partialFilterExpression:{'bookings.0':{$exists:true}}});
const Ledger = mongoose.model('DebtLedger',schema);

function check(ok,message='بيانات غير صالحة',status=400) {
  if(!ok) throw Object.assign(new Error(message),{ledgerStatus:status});
}
function balance(account) {
  return account.entries.reduce((n,e)=>e.reversedAt?n:n+(e.kind==='charge'?e.cents:-e.cents),0);
}
function amount(value) {
  check(Number.isSafeInteger(value)&&value>0&&value<=99999999,'تحقق من المبلغ');
  return value;
}
function record(account,body,actor,at,booking) {
  const {action,note='',requestId,version}=body;
  check(typeof requestId==='string' && /^[a-f0-9-]{32,40}$/i.test(requestId));
  if(account.requests.includes(requestId))return false;
  check(version===(account.isNew?0:account.__v+1),'تغيّر الرصيد. حدّث الصفحة وحاول مجدداً',409);
  check(typeof note==='string'&&note.length<=250,'الملاحظة طويلة جداً');
  const method=body.method??null;check(method===null||[0,1,2,3,4].includes(method));
  if(action==='charge'){
    const cents=amount(body.cents),paid=body.paid??0;
    check(Number.isSafeInteger(paid)&&paid>=0&&(paid<cents||(booking&&body.sale===true&&paid===cents)),'الدفعة يجب أن تكون أقل من المبلغ الإجمالي');
    if(booking){
      check(!account.bookings.includes(booking.id),'تم تسجيل هذا الموعد مسبقاً',409);
      account.bookings.push(booking.id);
    }
    const description=[booking?.label,note.trim()].filter(Boolean).join(' · ');
    account.entries.push({kind:'charge',cents,appointment:booking?.id,note:description||'دين يدوي',actor,at});
    if(paid) account.entries.push({kind:'payment',cents:paid,method,sale:paid===cents,note:(paid===cents?'تسديد · ':'دفعة أولى · ')+description,actor,at});
  }else if(action==='pay'){
    const cents=amount(body.cents);
    check(cents<=balance(account),'قيمة الدفعة أكبر من الرصيد المتبقي');
    account.entries.push({kind:'payment',cents,method,note:note.trim(),actor,at});
  }else if(action==='reverse'){
    const payment=account.entries.find(e=>e.id===body.paymentId&&e.kind==='payment');
    check(payment&&!payment.reversedAt,'الدفعة غير موجودة أو ملغاة',409);
    payment.reversedAt=at;payment.synced=false;
    payment.reversedBy=actor;
  }else check(false);
  account.requests.push(requestId);
  return true;
}
function present(account){
  return {id:account._id,name:account.name,phone:account.phone,version:account.isNew?0:account.__v+1,
    balance:balance(account),entries:account.entries.map(e=>({
      id:e.id,kind:e.kind,cents:e.cents,note:e.note,appointment:e.appointment,
      at:e.at,day:getJerusalemDateString(e.at),reversedAt:e.reversedAt
    }))};
}
router.use(protect,ownerOnly);
router.get('/',async(req,res)=>{
  res.set('Cache-Control','no-store');
  res.json((await Ledger.find().select('-requests')).map(present));
});
router.post('/',async(req,res)=>{
  try{
    const b=req.body||{},now=new Date();
    const valid=id=>typeof id==='string'&&/^[a-f0-9]{24}$/.test(id);
    let key=b.account,booking,person;
    if(b.action==='charge'&&b.appointment){
      check(valid(b.appointment));
      const a=await Appointment.findById(b.appointment);
      check(a && ['confirmed','completed'].includes(a.status)&&getAppointmentInstant(a)<=now,'لا يمكن تسجيل دين لهذا الموعد');
      const price=a.price??(await Service.findOne({name:a.service}))?.price;
      check(price>0 && Math.round(price*100)===b.expectedPrice,'راجع السعر بعد الخصم وحدّث الصفحة',409);
      check(key===(a.customer?String(a.customer):'guest-'+a.id),'تغيّرت بيانات العميل',409);
      if(b.sale)check(a.status==='completed'&&b.paid===b.cents,'أكد الحضور أولاً');
      booking={id:a.id,label:a.service+' · '+getJerusalemDateString(a.date)+' '+a.time};
      person={name:a.customerName,phone:a.customerPhone};
    }
    check(valid(key)||(typeof key==='string'&&/^guest-[a-f0-9]{24}$/.test(key)));
    if(b.action==='charge'&&valid(key)){
      person=await User.findOne({_id:key,role:'customer'}).select('name phone');
      check(person,'العميل غير موجود',404);
    }
    await Ledger.init();
    let account=await Ledger.findById(key);
    if(!account){
      check(b.action==='charge'&&person,'الحساب غير موجود',404);
      account=new Ledger({_id:key,name:person.name,phone:person.phone});
    }
    if(record(account,b,req.user._id,now,booking)){await account.save();scheduleSync();}
    res.set('Cache-Control','no-store');
    res.json(present(account));
  }catch(error){
    if(error.ledgerStatus)return res.status(error.ledgerStatus).json({error:error.message});
    if(error.name==='VersionError'||error.code===11000)
      return res.status(409).json({error:'تم تحديث السجل من جهاز آخر أو تسجيل الموعد مسبقاً. حدّث الصفحة.'});
    res.status(500).json({error:'تعذّر تأكيد الحفظ. راجع السجل قبل المحاولة مجدداً.'});
  }
});
module.exports=router;
module.exports.ledger={Ledger,record,balance,present};

// Only the owner can pair. Keep the revocable, write-only credential on the server.
const {randomBytes,createHash}=require('node:crypto');
const Bridge=mongoose.model('BarberBridge',new mongoose.Schema({
  _id:String,owner:String,key:String,started:Date,firstStarted:Date,last:Date,paused:Boolean
}));
async function life(payload){
  const response=await fetch('https://lifesync-home-73.rifecone8.chatgpt.site/api',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{'Content-Type':'application/json','X-Life':'1'},body:JSON.stringify(payload)
  });
  if(!response.ok)throw Object.assign(Error('LifeSync unavailable'),{status:response.status});
  if(!(await response.json()).ok)throw Error('Missing acknowledgement');
}
function eventFor(e){
  return {ref:createHash('sha256').update('Fadila-payment:'+String(e._id)).digest('hex'),
    cents:e.cents,method:e.method??null,kind:e.sale?'sale':'debt',
    date:getJerusalemDateString(e.at),voided:!!e.reversedAt};
}
let pending;
async function drain(){
  const link=await Bridge.findById('life').lean();
  if(!link||link.paused)return;
  const filter={_id:'life',key:link.key};
  if(!await User.exists({_id:link.owner,active:true,role:'owner'}))return;
  try{
    const rows=await Ledger.aggregate([
      {$match:{entries:{$elemMatch:{kind:'payment',at:{$gte:link.started}}}}},
      {$unwind:'$entries'},
      {$match:{'entries.kind':'payment','entries.at':{$gte:link.started},'entries.synced':{$ne:true}}},
      {$limit:50},{$project:{_id:0,'entries._id':1,'entries.at':1,'entries.cents':1,'entries.sale':1,'entries.method':1,'entries.reversedAt':1}}
    ]);
    if(!rows.length)return;
    await life({a:'barberIncome',key:link.key,events:rows.map(x=>eventFor(x.entries))});
    await Ledger.bulkWrite(rows.map(({entries:e})=>({updateOne:{
      filter:{entries:{$elemMatch:{_id:e._id,reversedAt:e.reversedAt||null}}},
      update:{$set:{'entries.$.synced':true}}
    }})));
    await Bridge.updateOne(filter,{$set:{last:new Date()}});
  }catch(err){
    if(err.status===403)await Bridge.updateOne(filter,{$set:{paused:true}});
    throw err;
  }
}
function syncPayments(){
  if(!pending)pending=drain().finally(()=>{pending=null});
  return pending;
}
function scheduleSync(){if(mongoose.connection.readyState===1)syncPayments().catch(()=>{});}
setInterval(scheduleSync,60000).unref();
router.post('/lifesync',async(req,res)=>{
  res.set('Cache-Control','no-store');
  const owner=String(req.user._id);
  try{
    let link=await Bridge.findById('life').lean();
    if(link&&link.owner!==owner)return res.sendStatus(403);
    if(req.body.op==='pair'){
      const code=String(req.body.code||'').trim().toLowerCase();
      if(!/^[a-f0-9]{32}$/.test(code))return res.status(400).json({error:'تحقق من الرمز'});
      const key=randomBytes(32).toString('hex'),started=new Date();
      await life({a:'barberPair',key,code});
      await Bridge.updateOne({_id:'life',owner},{$set:{key,started,paused:false,last:null},$setOnInsert:{firstStarted:started}},{upsert:true});
      link={started,firstStarted:link?.firstStarted||started};
    }else if(req.body.op==='sync'&&link&&!link.paused){
      await life({a:'barberIncome',key:link.key,events:[]}).catch(async e=>{
        if(e.status!==403)throw e;
        await Bridge.updateOne({_id:'life',key:link.key},{$set:{paused:true}});
      });
      await syncPayments();
      link=await Bridge.findById('life').lean();
    }
    res.json({connected:!!link&&!link.paused,since:link?.firstStarted?getJerusalemDateString(link.firstStarted):null,started:link?.started,last:link?.last});
  }catch{res.status(503).json({error:'تعذّر الاتصال. تحقق من صلاحية الرمز وحالة الربط في LifeSync.'})}
});
module.exports.eventFor=eventFor;
