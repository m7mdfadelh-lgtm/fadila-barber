// Owner-only ledger. Never embed financial data in customer or appointment responses.
const router = require('express').Router();
const mongoose = require('mongoose');
const { protect, ownerOnly } = require('../middleware/authMiddleware');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const { getJerusalemDateString, getAppointmentInstant, jerusalemDateTimeToUtc } = require('../utils/timeZone');

const {Ledger,check,record,balance,present,settleArrival}=require('../services/ledger');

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
const {randomBytes}=require('node:crypto');
const Bridge=mongoose.model('BarberBridge',new mongoose.Schema({
  _id:String,owner:String,key:String,started:Date,firstStarted:Date,last:Date,paused:Boolean,cycle:String,family:Boolean,
  arrivalsImportedAt:Date, importedVisits:Number, importedCents:Number
}));
async function life(payload){
  const response=await fetch('https://lifesync-home-73.rifecone8.chatgpt.site/api',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{'Content-Type':'application/json','X-Life':'1'},body:JSON.stringify(payload)
  });
  if(!response.ok){
    // A gateway can also return 403. Only stop on an explicit unlink.
    const body=await response.json().catch(()=>null);
    throw Object.assign(Error('LifeSync unavailable'),{
      status:response.status, inactive:response.status===403&&body?.error==='inactive'
    });
  }
  const data=await response.json();
  if(!data.ok)throw Error('Missing acknowledgement');
  return data;
}
const firstDay='2026-12-01';
// The family's one-time opening balance already covers services through Dec 16.
const arrivalStart=jerusalemDateTimeToUtc('2026-12-17','00:00');
function historicPrice(a,until){
  if(a?.status!=='completed'||!(a.customerArrivedAt>=arrivalStart&&a.customerArrivedAt<=until)||
     !(a.date>=arrivalStart&&a.date<=until)||!(getAppointmentInstant(a)<=until))return 0;
  // Never use today's tariff to fill gaps in an old booking.
  const price=a.price??(a.originalPrice-(a.discountAmount??0));
  const cents=Math.round(price*100);
  return Number.isSafeInteger(cents)&&cents>0&&cents<=99999999?cents:0;
}
async function importArrivals(owner,until){
  const window={$gte:arrivalStart,$lte:until};
  const rows=await Appointment.find({status:'completed',customerArrivedAt:window,date:window})
    .select('_id').sort({customerArrivedAt:1}).lean();
  await Ledger.init();
  let importedVisits=0,importedCents=0;
  for(const row of rows){
    const cents=await mongoose.connection.transaction(async session=>{
      const a=await Appointment.findById(row._id).session(session);
      const price=historicPrice(a,until);
      if(!price)return 0;
      // Include unpaid debts, prior partial payments and reversed sales in the exclusion.
      const linked=await Ledger.exists({$or:[{bookings:a.id},{'entries.appointment':a.id}]}).session(session);
      if(linked)return 0;
      a.price??=price/100; // In-memory fallback only. Never re-save the appointment or award points.
      await settleArrival(a,{mode:'full',expectedPrice:price,note:'حسب سعر الموعد عند الحضور'},owner,a.customerArrivedAt,session);
      return price;
    },{maxCommitTimeMS:10000});
    if(cents){importedVisits++;importedCents+=cents}
  }
  return {importedVisits,importedCents};
}
function windowFor(now){
  const date=getJerusalemDateString(now);
  const closing=now>=jerusalemDateTimeToUtc(date,'23:59');
  return {cycle:date+(closing?'-close':'-catchup'),
    end:new Date(+now+1)};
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
// A restart, a new pairing or a missed checkpoint triggers a full replay.
// LifeSync applies only newer revisions for the same Jerusalem business day.
let confirmed;
async function drain(manual){
  const link=await Bridge.findById('life').lean();
  if(!link?.family||link.paused)return;
  const now=new Date();
  const {cycle,end}=windowFor(now);
  const filter={_id:'life',key:link.key};
  if(!await User.exists({_id:link.owner,active:true,role:'owner'}))return;
  try{
    let request;
    const initial=!link.arrivalsImportedAt;
    if(initial){
      const stats=await importArrivals(link.owner,now);
      // Force catch-up even if delivery fails after the ledger committed.
      await Bridge.updateOne({...filter,arrivalsImportedAt:null},{$set:{...stats,arrivalsImportedAt:now,cycle:null}});
    }
    if(!manual&&!initial&&link.cycle===cycle){
      ({request}=await life({a:'barberPoll',key:link.key}));
    }
    const full=manual||initial||request||link.cycle!==cycle||confirmed?.key!==link.key||
      now<confirmed.checked||now-confirmed.fullAt>=30*60000;
    if(!full){
      // Timestamps are set on the ledger document for both payments and
      // reversals (including those applied to a previous business day).
      // Overlap checks to include transactions committing across a tick.
      const since=new Date(+confirmed.checked-120000);
      if(!await Ledger.exists({updatedAt:{$gte:since}})){
        confirmed.checked=now;
        return;
      }
    }
    const rows=await Ledger.aggregate([
      {$unwind:'$entries'},
      {$match:{'entries.kind':'payment','entries.at':{$gte:jerusalemDateTimeToUtc(firstDay,'00:00'),$lt:end}}},
      {$project:{_id:0,kind:'$entries.kind',at:'$entries.at',cents:'$entries.cents',reversedAt:'$entries.reversedAt'}}
    ]);
    const snapshot=summarize(rows);
    const days=full?snapshot:snapshot.filter(d=>confirmed.revisions.get(d.date)!==d.revision);
    if(!full&&!days.length){
      confirmed.checked=now;
      return;
    }
    for(let i=0;i<Math.max(1,days.length);i+=50){
      await life({a:'barberDaily',key:link.key,request:i+50>=days.length?request:undefined,days:days.slice(i,i+50)});
    }
    // Never advance past a failed batch. The next tick retries automatically.
    await Bridge.updateOne(filter,{$set:{last:new Date(),cycle}});
    confirmed={key:link.key,checked:now,fullAt:full?now:confirmed.fullAt,
      revisions:new Map(snapshot.map(d=>[d.date,d.revision]))};
  }catch(err){
    confirmed=undefined;
    if(err.inactive)await Bridge.updateOne(filter,{$set:{paused:true}});
    throw err;
  }
}
let pending;
async function syncPayments(manual=false){
  if(pending){if(!manual)return pending;await pending;return syncPayments(true)}
  pending=drain(manual).finally(()=>{pending=null});
  return pending;
}
function pollPayments(){
  if(mongoose.connection.readyState===1)syncPayments().catch(err=>console.error('Income sync deferred',err.status||err.code||err.name));
}
mongoose.connection.once('connected',()=>setTimeout(pollPayments,5000).unref());
setInterval(pollPayments,60000).unref();
module.exports.daily={windowFor,summarize,importArrivals,historicPrice,syncPayments};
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
    res.json({connected:!!link?.family&&!link.paused,since:link?.firstStarted?getJerusalemDateString(link.firstStarted):null,started:link?.started,last:link?.last,
      importedVisits:link?.importedVisits,importedCents:link?.importedCents});
  }catch{res.status(503).json({error:'تعذّر الاتصال. تحقق من صلاحية الرمز وحالة الربط في LifeSync.'})}
});

