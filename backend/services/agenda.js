const mongoose=require('mongoose');
const Appointment=require('../models/Appointment');
const Service=require('../models/Service');
const User=require('../models/User');
const Hours=require('../models/BusinessSettings');
const push=require('./pushService');
const {getScheduleForDate}=require('../utils/businessHours');
const {getJerusalemDateString:day,jerusalemDateTimeToUtc:instant}=require('../utils/timeZone');

const Lock=mongoose.model('AgendaLock',new mongoose.Schema({_id:String,revision:Number}));
const Audit=mongoose.model('AgendaHistory',new mongoose.Schema({
  appointment:{type:mongoose.Schema.Types.ObjectId,index:true}, customerName:String,actor:mongoose.Schema.Types.ObjectId,
  before:Object,after:Object, at:{type:Date,default:Date.now,index:true}
}));
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const time=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const info=a=>({date:day(a.date),time:a.time,duration:a.duration,status:a.status,service:a.service});
const describe=a=>a.customerName+' ('+a.time+' – '+time(minutes(a.time)+a.duration)+')';
const problem=message=>Object.assign(new Error(message),{club:true});
const fail=message=>{throw problem(message)};

function interval(a,date){
  const start=minutes(a.time),end=start+a.duration;
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(a.time)||
     !Number.isInteger(a.duration)||a.duration<5||end>1440||!Number.isFinite(+instant(date,a.time))||
     day(instant(date,a.time))!==date)fail('تاريخ أو وقت غير صالح للزبون '+a.customerName);
  return {a,start,end};
}
function checkDay(date,settings,rows,changed){
  const hours=getScheduleForDate(settings,date);
  const errors=[],ids=new Set();
  const ranges=rows.filter(a=>a.status!=='cancelled').map(a=>interval(a,date)).sort((x,y)=>x.start-y.start);
  for(let i=0;i<ranges.length;i++){
    const {a,start,end}=ranges[i];
    if(changed.has(a.id)){
      let reason='';
      if(!hours?.enabled)reason='المحل مغلق';
      else if(start<minutes(hours.start)||end>minutes(hours.end))reason='خارج ساعات العمل';
      else if((hours.breaks||[]).some(b=>start<minutes(b.end)&&end>minutes(b.start)))reason='يتداخل مع الاستراحة';
      if(reason){errors.push(date+' · '+describe(a)+' — '+reason);ids.add(a.id)}
    }
    for(let j=i+1;j<ranges.length&&ranges[j].start<end;j++){
      const b=ranges[j];
      if(!changed.has(a.id)&&!changed.has(b.a.id))continue;
      const overlap=Math.min(end,b.end)-b.start;
      ids.add(a.id);ids.add(b.a.id);
      errors.push(date+' · '+describe(a)+' ↔ '+describe(b.a)+' · تعارض '+overlap+' دقيقة');
    }
  }
  if(errors.length)throw Object.assign(problem(errors.join('\n')),{ids:[...ids]});
}

async function lock(session){
  // Serialize all booking paths before the final availability read.
  await Lock.updateOne({_id:'schedule'},{$inc:{revision:1}},{upsert:true,session});
}
async function validate(rows,session){
  const settings=await Hours.findOne().session(session);
  const ids=new Set(rows.map(a=>a.id));
  for(const date of new Set(rows.map(a=>day(a.date)))){
    const existing=await Appointment.find({_id:{$nin:[...ids]},status:{$ne:'cancelled'},
      date:{$gte:instant(date,'00:00'),$lte:instant(date,'23:59')}}).session(session);
    checkDay(date,settings,existing.concat(rows.filter(a=>day(a.date)===date)),ids);
  }
}
async function guard(a,session,owner=false){
  await lock(session);
  try{await validate([a],session)}
  catch(e){if(e.club&&!owner)fail('الساعة المختارة غير متاحة');throw e}
}
function log(a,before,actor,session,removed=false){
  return new Audit({appointment:a._id,customerName:a.customerName,before,after:removed?null:info(a),actor}).save({session});
}
async function record(a,before,actor,removed=false){
  if(!a._id)return;
  if(before&&!removed&&a.status!=='cancelled')checkReleased([{before,after:info(a)}]);
  try{await log(a,before,actor,undefined,removed)}catch(e){console.error('History:',e.name)}
}

async function newVisit(change,session){
  if(typeof change.service!=='string')fail('اختر الخدمة');
  const service=await Service.findOne({name:change.service}).session(session);
  if(!service)fail('الخدمة غير متاحة');
  let customerName,customerPhone,customer=null;
  if(change.guest===true){
    customerName=String(change.name||'').trim();
    customerPhone=String(change.phone||'');
    if(customerName.length<2||customerName.length>50||!/^05\d{8}$/.test(customerPhone))fail('تحقّق من اسم ورقم الزبون');
  }else{
    if(!/^[\da-f]{24}$/i.test(change.customerId))fail('اختر زبونًا');
    const user=await User.findOne({_id:change.customerId,role:'customer',active:true}).session(session);
    if(!user)fail('الزبون غير متاح');
    customer=user._id;customerName=user.name;customerPhone=user.phone;
  }
  return new Appointment({customer,customerName,customerPhone,service:service.name,price:service.price,
    status:'confirmed',approvalDecision:'approved',approvalDecisionAt:new Date()});
}
function assign(a,c,now){
  if(typeof c.time!=='string'||typeof c.date!=='string'||!Number.isInteger(c.duration)||
     c.duration<5||c.duration>720||c.duration%5||minutes(c.time)%5)fail('اختر الوقت والمدة بفواصل 5 دقائق — '+a.customerName);
  interval({time:c.time,duration:c.duration,customerName:a.customerName},c.date);
  const start=instant(c.date,c.time);
  const moved=a.time!==c.time||!a.date||day(a.date)!==c.date;
  if(!a.isNew){
    if(!['pending','confirmed'].includes(a.status)||a.customerArrivedAt||a.clubSettled)fail('موعد مغلق — '+describe(a));
    if((a.__v??0)!==c.version)fail('تغيّر موعد '+describe(a)+'، حدّث البيانات');
    if(a.rewardIds?.length&&moved)fail('موعد مرتبط بمكافأة — '+describe(a));
  }
  if(moved&&start<=now)fail('لا يمكن النقل إلى وقت مضى — '+a.customerName);
  if(moved){
    Object.assign(a,{date:start,time:c.time,customerConfirmedAt:null,clientReminderSent:false,
      clientDayReminderSent:false,client15MinuteReminderSent:false,ownerHourReminderSent:false,ownerReminderSent:false});
    if(a.changeRequest?.status==='pending'){a.changeRequest.status='adjusted';a.changeRequest.resolvedAt=now}
  }
  a.duration=c.duration;
}

function checkReleased(changes){
  const old=changes.filter(({before:b,after:a})=>b&&b.status!=='cancelled'&&b.date>=day()&&
    (b.date!==a.date||b.time!==a.time||b.duration>a.duration)).map(({before})=>before);
  if(old.length)require('./queue').alertMoved(old).catch(e=>console.error('Openings:',e.name));
}
async function saveBatch(changes,actor,report=false){
  if(!Array.isArray(changes)||!changes.length||changes.length>100)fail('تحقّق من المواعيد المحددة');
  const ids=changes.map(c=>c?.id);
  if(ids.some(id=>typeof id!=='string'||!/^([a-f0-9]{24}|draft-[\da-f-]{8,64})$/.test(id))||new Set(ids).size!==ids.length)
    fail('تحقّق من المواعيد المحددة');
  return mongoose.connection.transaction(async session=>{
    await lock(session);
    const rows=[],previous=[];
    for(const c of changes){
      const a=c.id.startsWith('draft-')?await newVisit(c,session):await Appointment.findById(c.id).session(session);
      if(!a)fail('تم حذف موعد. حدّث البيانات');
      previous.push(a.isNew?null:info(a));
      assign(a,c,new Date());
      rows.push(a);
    }
    await validate(rows,session);
    for(const [i,a] of rows.entries()){
      await a.save({session});
      await log(a,previous[i],actor,session);
    }
    const saved=rows.map((a,i)=>({id:a.id,created:!previous[i],name:a.customerName,customer:a.customer,...info(a)}));
    return report?{previous,saved}:saved;
  },{maxCommitTimeMS:10000});
}

exports.apply=async(req,res)=>{
  try{
    const {saved:rows,previous}=await saveBatch(req.body?.changes,req.user._id,true);
    checkReleased(rows.map((after,i)=>({before:previous[i],after})));
    res.json({success:true,saved:rows.length});
    if(req.body.notifyCustomer===true)for(const a of rows)if(a.customer){
      push.sendToUser(a.customer,{title:a.created?'تم تأكيد موعدك':'تم تعديل موعدك',
        body:a.service+' · '+a.date+' · '+a.time+' – '+time(minutes(a.time)+a.duration),
        url:'./index.html',tag:'schedule-'+a.id+'-'+Date.now()}).catch(e=>console.error('Schedule notification:',e.name));
    }
  }catch(e){
    if(e.club)return res.status(409).json({error:e.message,ids:e.ids||[]});
    console.error('Agenda:',e.name);
    res.status(409).json({error:'تعذّر الحفظ. حدّث الجدول وتحقق من المواعيد قبل إعادة المحاولة'});
  }
};
exports.history=async(req,res)=>res.set('Cache-Control','no-store').json(await Audit.find().sort({at:-1}).limit(100).lean());
Object.assign(exports,{assign,guard,checkDay,describe,record,saveBatch,info});
