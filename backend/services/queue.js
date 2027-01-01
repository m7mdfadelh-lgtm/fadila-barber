const mongoose=require('mongoose');
const Entry=require('../models/WaitlistEntry');
const Appointment=require('../models/Appointment');
const Service=require('../models/Service');
const User=require('../models/User');
const Settings=require('../models/BusinessSettings');
const {getJerusalemDateString:day,jerusalemDateTimeToUtc:at,formatJerusalemDate}=require('../utils/timeZone');
const {getScheduleForDate}=require('../utils/businessHours');
const {slotsForDay}=require('../controllers/availabilityController');
const {matchesPeriod}=require('./waitlistService');
const agenda=require('./agenda');
const push=require('./pushService');
const valid=id=>typeof id==='string' && /^[a-f0-9]{24}$/i.test(id);
const stale='تغيّر الطلب أو انتهى العرض. حدّث القائمة.';
const fail=(message=stale)=>{throw Object.assign(new Error(message),{queue:true})};
const terms=(offer,s)=>s&&offer.duration===s.duration&&offer.price===s.price;

// Read the schedule once and reuse the calculated slots for equal service lengths.
async function enrich(entries){
  if(!entries.length)return [];
  const dates=[...new Set(entries.map(e=>e.date))].sort();
  const [settings,services,visits]=await Promise.all([
    Settings.findOne(),
    Service.find({name:{$in:[...new Set(entries.map(e=>e.service))]}}).lean(),
    Appointment.find({status:{$ne:'cancelled'},date:{
      $gte:at(dates[0],'00:00'),$lte:at(dates.at(-1),'23:59')
    }}).select('date time duration').lean()
  ]);
  const byDay=new Map(dates.map(d=>[d,[]]));
  for(const a of visits)byDay.get(day(a.date))?.push(a);
  const catalog=new Map(services.map(s=>[s.name,s]));
  const now=new Date(),cache=new Map();
  return entries.map(e=>{
    const s=catalog.get(e.service);
    const key=e.date+'/'+s?.duration;
    if(s&&!cache.has(key))cache.set(key,slotsForDay(e.date,getScheduleForDate(settings,e.date),byDay.get(e.date),s.duration,now));
    const availableSlots=(cache.get(key)||[]).filter(t=>matchesPeriod(e.periods,t));
    const offer=e.offer&&{...e.offer};
    if(offer?.state==='pending'&&(!terms(offer,s)||!availableSlots.includes(offer.time)))offer.state='expired';
    return {...e,offer,availableSlots,duration:s?.duration,price:s?.price};
  });
}
exports.enrich=enrich;
exports.alertMoved=async previous=>{
  const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  const dates=[...new Set(previous.map(a=>a.date))];
  const rows=await enrich(await Entry.find({date:{$in:dates}}).lean());
  for(const date of dates){
    const freed=previous.filter(a=>a.date===date);
    const found=rows.filter(e=>e.date===date&&e.availableSlots.some(t=>freed.some(a=>
      minutes(t)<minutes(a.time)+a.duration&&minutes(t)+e.duration>minutes(a.time))));
    if(found.length)await push.sendToOwners({title:'موعد متاح بعد تعديل الجدول',body:date+' · عدد الطلبات المناسبة: '+found.length,
      url:'./dashboard.html',tag:'queue-open-'+date+'-'+Date.now()});
  }
};
exports.offers=async(req,res)=>{
  if(req.user.role!=='customer')return res.status(403).json({error:'للزبائن فقط'});
  const entries=await Entry.find({customer:req.user._id,'offer.state':'pending',date:{$gte:day()}}).sort({date:1}).lean();
  const data=(await enrich(entries)).filter(e=>e.offer.state==='pending')
    .map(e=>({_id:e._id,offerId:e.offer._id,service:e.service,date:e.date,time:e.offer.time,duration:e.duration,price:e.price}));
  return res.set('Cache-Control','no-store').json({data});
};

// Invitations never hold a slot. Revalidate against the logged-in account,
// the current offer, and the same schedule lock used by ordinary bookings.
async function transact(user,id,body,action){
  const reply=action==='accept'||action==='decline';
  if(!valid(id)||(reply&&!valid(body.offerId)))fail();
  const filter={_id:id,date:{$gte:day()}};
  if(reply)Object.assign(filter,{customer:user._id,'offer._id':body.offerId,'offer.state':'pending'});
  return mongoose.connection.transaction(async session=>{
    const entry=await Entry.findOne(filter).session(session);
    if(!entry)fail();
    const time=reply?entry.offer.time:body.time;
    if(action==='decline'){
      entry.offer.state='declined';
      await entry.save({session});
      return {entry,time};
    }
    if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!matchesPeriod(entry.periods,time))fail();
    const date=at(entry.date,time);
    if(!(date>new Date()))fail('انتهى وقت الموعد');
    const customer=await User.findOne({_id:entry.customer,role:'customer',active:true}).session(session);
    if(!customer)fail('حساب الزبون غير متاح');
    const service=await Service.findOne({name:entry.service}).session(session);
    if(!terms(reply?entry.offer:body,service))fail('تغيّرت تفاصيل الخدمة. حدّث القائمة.');
    if(!reply&&body.updatedAt!==entry.updatedAt?.toISOString())fail();
    const appointment=new Appointment({
      customer:customer._id,customerName:customer.name,customerPhone:customer.phone,
      service:service.name,duration:service.duration,price:service.price,date,time,
      status:'confirmed',approvalDecision:'approved',approvalDecisionAt:new Date()
    });
    await agenda.guard(appointment,session,!reply);
    if(date<=new Date())fail();
    if(action==='offer'){
      entry.offer={time,state:'pending',duration:service.duration,price:service.price};
      await entry.save({session});
      return {entry,time};
    }
    await appointment.save({session});
    const removed=await Entry.deleteOne(filter,{session});
    if(removed.deletedCount!==1)fail();
    return {entry,time,appointment};
  });
}
async function notify(action,{entry,time,appointment},send){
  const details=`${entry.service} · ${formatJerusalemDate(at(entry.date,time))} · ${time}`;
  if(action==='offer')return push.sendToUser(entry.customer,{
    title:'اقتراح موعد من صالون فضيلة',body:details+' · افتح التطبيق للقبول أو الرفض. الموعد غير محجوز بعد.',
    url:'./index.html',tag:'queue-offer-'+entry.offer._id
  });
  if(action==='assign'){
    if(send)return push.sendToUser(entry.customer,{title:'تم تأكيد موعدك',body:details,
      url:'./index.html',tag:'created-'+appointment._id});
    return;
  }
  return push.sendToOwners({title:appointment?'تم قبول الموعد وحجزه':'تم رفض اقتراح الموعد',
    body:entry.customerName+' · '+details,tag:'queue-'+action+'-'+entry.offer._id,url:'./dashboard.html'});
}
function handle(action){
  return async(req,res)=>{
    const body=req.body||{};
    const op=action==='reply'?body.decision:action;
    if(action==='reply'&&!['accept','decline'].includes(op))return res.status(400).json({error:'اختر القبول أو الرفض'});
    if(req.user.role!==(action==='reply'?'customer':'owner'))return res.status(403).json({error:'غير مصرح'});
    let result;
    try{result=await transact(req.user,req.params.id,body,op)}
    catch(e){
      if(e.club||e.queue||e.name==='VersionError')return res.status(409).json({error:e.name==='VersionError'?stale:e.message});
      console.error('Waitlist update:',e.name);
      return res.status(500).json({error:'تعذّر تحديث الطلب. راجع القائمة قبل المحاولة مجدداً.'});
    }
    if(result.appointment)await agenda.record(result.appointment,null,req.user._id);
    let noticeFailed=false;
    try{await notify(op,result,body.notifyCustomer===true)}
    catch(e){noticeFailed=true;console.error('Waitlist alert:',e.name)}
    return res.json({success:true,noticeFailed,booked:!!result.appointment});
  };
}
exports.assign=handle('assign');
exports.offer=handle('offer');
exports.respond=handle('reply');

exports.reminder=async(req,res)=>{
  const {sent,date}=req.body||{};
  if(req.user.role!=='owner')return res.status(403).json({error:'غير مصرح'});
  if(typeof sent!=='boolean'||!valid(req.params.id)||typeof date!=='string'||!Number.isFinite(Date.parse(date)))
    return res.status(400).json({error:'طلب غير صالح'});
  const row=await Appointment.findOneAndUpdate({_id:req.params.id,customer:null,date:new Date(date),
    status:{$in:['pending','confirmed']}},sent?{$set:{oneOffReminderFor:new Date(date)}}:{$unset:{oneOffReminderFor:1}},{new:true});
  if(!row)return res.status(409).json({error:'تغيّر الموعد. حدّث القائمة.'});
  return res.json({success:true,oneOffReminderFor:row.oneOffReminderFor||null});
};
