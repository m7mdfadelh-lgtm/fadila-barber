// Owner-only ledger. Never embed financial data in customer or appointment responses.
const router = require('express').Router();
const mongoose = require('mongoose');
const { protect, ownerOnly } = require('../middleware/authMiddleware');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const { getJerusalemDateString, getAppointmentInstant, jerusalemDateTimeToUtc } = require('../utils/timeZone');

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
    if(record(account,b,req.user._id,now,booking)){await account.save();}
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
  _id:String,owner:String,key:String,started:Date,firstStarted:Date,last:Date,paused:Boolean,cycle:String,family:Boolean
}));
async function life(payload){
  const response=await fetch('https://lifesync-home-73.rifecone8.chatgpt.site/api',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{'Content-Type':'application/json','X-Life':'1'},body:JSON.stringify(payload)
  });
  if(!response.ok)throw Object.assign(Error('LifeSync unavailable'),{status:response.status});
  const data=await response.json();
  if(!data.ok)throw Error('Missing acknowledgement');
  return data;
}
const firstDay='2026-12-01';
function windowFor(now,manual=false){
  const date=getJerusalemDateString(now);
  const closing=now>=jerusalemDateTimeToUtc(date,'23:59');
  return {cycle:date+(closing?'-close':'-catchup'),
    end:manual||closing?new Date(+now+1):jerusalemDateTimeToUtc(date,'00:00')};
}
// A payment can only be appended or reversed. Each transition advances its day's revision.
function summarize(entries){
  const days=new Map();
  for(const e of entries){
    const date=getJerusalemDateString(e.at);
    if(date<firstDay||e.kind!=='payment')continue;
    const day=days.get(date)||{date,cents:0,revision:0};
    if(!e.reversedAt)day.cents+=e.cents;
    day.revision+=e.reversedAt?2:1;
    days.set(date,day);
  }
  return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
async function drain(manual){
  const link=await Bridge.findById('life').lean();
  if(!link?.family||link.paused)return;
  const now=new Date();
  const {cycle}=windowFor(now);
  const filter={_id:'life',key:link.key};
  if(!await User.exists({_id:link.owner,active:true,role:'owner'}))return;
  try{
    let request;
    if(!manual&&link.cycle===cycle){
      ({request}=await life({a:'barberPoll',key:link.key}));
      if(!request)return;
    }
    const {end}=windowFor(now,manual||!!request);
    const rows=await Ledger.aggregate([
      {$unwind:'$entries'},
      {$match:{'entries.kind':'payment','entries.at':{$gte:jerusalemDateTimeToUtc(firstDay,'00:00'),$lt:end}}},
      {$project:{_id:0,kind:'$entries.kind',at:'$entries.at',cents:'$entries.cents',reversedAt:'$entries.reversedAt'}}
    ]);
    const days=summarize(rows);
    for(let i=0;i<Math.max(1,days.length);i+=50){
      await life({a:'barberDaily',key:link.key,request:i+50>=days.length?request:undefined,days:days.slice(i,i+50)});
    }
    await Bridge.updateOne(filter,{$set:{last:new Date(),...(manual?{}:{cycle})}});
  }catch(err){
    if(err.status===403)await Bridge.updateOne(filter,{$set:{paused:true}});
    throw err;
  }
}
let pending;
async function syncPayments(manual=false){
  if(pending){if(!manual)return pending;await pending;return syncPayments(true)}
  pending=drain(manual).finally(()=>{pending=null});
  return pending;
}
setInterval(()=>{if(mongoose.connection.readyState===1)syncPayments().catch(()=>{})},60000).unref();
module.exports.daily={windowFor,summarize};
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
      await life({a:'barberPair',key,code,family:true});
      await Bridge.updateOne({_id:'life',owner},{$set:{key,started,paused:false,last:null,family:true,cycle:null},$setOnInsert:{firstStarted:started}},{upsert:true});
    }
    if(['pair','sync'].includes(req.body.op)){
      await syncPayments(true);
      link=await Bridge.findById('life').lean();
    }
    res.json({connected:!!link?.family&&!link.paused,since:link?.firstStarted?getJerusalemDateString(link.firstStarted):null,started:link?.started,last:link?.last});
  }catch{res.status(503).json({error:'تعذّر الاتصال. تحقق من صلاحية الرمز وحالة الربط في LifeSync.'})}
});

