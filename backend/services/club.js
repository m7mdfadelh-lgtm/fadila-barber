const mongoose = require('mongoose');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const push = require('./pushService');
const { getJerusalemDateString: today } = require('../utils/timeZone');

const greeting = `🎉 יום הולדת שמח, {name}!

משפחת Fadila Barber מאחלת לך המון בריאות, אושר והצלחה ❤️

לכבוד יום הולדתך מחכה לך הטבה של {percent}% הנחה על השירות שאתה בוחר.

ההטבה בתוקף למשך {days} ימים.

✂️ מחכים לראותך!`;
const Config = mongoose.model('ClubConfig', new mongoose.Schema({
  _id: {type:String, default:'club'},
  loyalty: {type:Boolean,default:false}, birthday: {type:Boolean,default:false},
  target: {type:Number,default:10}, discount: {type:Number,default:100},
  birthdayVisits:{type:Number,default:6}, birthdayMonths:{type:Number,default:6}, birthdayRecent:{type:Number,default:60},
  percent: {type:Number,default:25}, days: {type:Number,default:7},
  advance: {type:Number,default:3}, stack: {type:Boolean,default:false},
  services: [String], birthdayServices: [String],
  greeting: {type:String,default:greeting}
}));
async function settings() {
  return await Config.findById('club') || new Config();
}
function shift(date, days) {
  const value = new Date(date+'T12:00:00Z');
  value.setUTCDate(value.getUTCDate()+days);
  return value.toISOString().slice(0,10);
}
function validBirth(date) {
  return typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date>='1900-01-01' &&
    date<today() && Number.isFinite(Date.parse(date)) && shift(date,0)===date;
}
function anniversary(date,year) {
  const value = year+date.slice(4);
  return shift(value,0)===value ? value : year+'-02-28';
}
function formatGreeting(user,c) {
  return c.greeting.replace(/\{(name|days|percent)\}/g,(_,k)=>k==='name'?user.name.trim().split(/\s+/)[0]:c[k]);
}
function state(r,day=today()) {
  if (r.usedAt) return 'used';
  if (r.expires && r.expires<day) return 'expired';
  return r.booking ? 'reserved' : r.service ? 'selected' : 'available';
}
function enabled(c,r) { return r.kind==='birthday'?c.birthday:c.loyalty; }
function allowed(c,r) { return r.kind==='birthday'?c.birthdayServices:c.services; }
function notify(user,title,body,tag) {
  const payload={title,body,tag,url:user?'./index.html#club':'./dashboard.html'};
  return (user?push.sendToUser(user,payload):push.sendToOwners(payload)).catch(e=>console.error('Club notification:',e.message));
}
function birthNotice(user) {
  return notify(null,'تم تسجيل تاريخ الميلاد',user.name+' · '+user.birthDate,'birth-'+user.id+'-'+user.birthDate);
}
function monthsBefore(day,months) {
  const [y,m,d]=day.split('-').map(Number);
  const last=new Date(Date.UTC(y,m-months,0)).getUTCDate();
  return new Date(Date.UTC(y,m-1-months,Math.min(d,last))).toISOString().slice(0,10);
}

// Use completed appointments rather than the stamp counter, which resets on redemption.
function eligibility(dates,birthday,c) {
  const from=monthsBefore(birthday,c.birthdayMonths);
  const recent=shift(birthday,-c.birthdayRecent);
  const visits=dates.filter(date=>date>=from && date<birthday);
  const last=visits.sort().at(-1);
  return {count:visits.length,last,eligible:visits.length>=c.birthdayVisits && last>=recent};
}
async function visitDates(ids,from,through,c) {
  const result=new Map();
  if(!ids.length || !c.services.length) return result;
  const services=await require('../models/Service').find({_id:{$in:c.services}}).select('name').lean();
  const rows=await Appointment.find({
    customer:{$in:ids},status:'completed',customerArrivedAt:{$type:'date'},
    service:{$in:services.map(s=>s.name)},
    date:{$gte:new Date(shift(from,-1)),$lt:new Date(shift(through,1))}
  }).select('customer date customerArrivedAt').lean();
  for(const row of rows){
    const key=String(row.customer), date=today(row.date);
    if(date<from || date>through || today(row.customerArrivedAt)>through) continue;
    if(!result.has(key)) result.set(key,[]);
    result.get(key).push(date);
  }
  return result;
}
async function issueBirthday(user,c,day,send=true) {
  const year=Number(day.slice(0,4));
  const text=formatGreeting(user,c);
  const reward={kind:'birthday',year,percent:c.percent,expires:shift(day,c.days-1),text,reminded:!send};
  const result=await User.updateOne({_id:user._id,active:true,role:'customer',birthDate:user.birthDate,
    'rewards.year':{$ne:year}},{$push:{rewards:reward},$inc:{__v:1}});
  if(result.modifiedCount && send) await notify(user._id,'🎉 عيد ميلاد سعيد!',text,'club-birthday-'+year);
  return Boolean(result.modifiedCount);
}
function plainWish(user){
  return 'كل عام وأنت بخير يا '+user.name.trim().split(/\s+/)[0]+'! نتمنى لك سنة حلوة ❤️';
}
async function checkBirthday(user,c,day=today()) {
  if(!user.birthDate || !user.active) return;
  const year=Number(day.slice(0,4));
  const upcoming=shift(day,c.advance);
  if(c.advance && anniversary(user.birthDate,upcoming.slice(0,4))===upcoming) {
    const claimed=await User.updateOne({_id:user._id,advanceSent:{$ne:upcoming}},{$set:{advanceSent:upcoming}});
    if(claimed.modifiedCount) await notify(null,'عيد ميلاد قريب',user.name+' · '+upcoming,'advance-'+user.id+upcoming);
  }
  const date=anniversary(user.birthDate,year);
  if(date===day) {
    const marked=await User.updateOne({_id:user._id,birthdaySent:{$ne:day}},{$set:{birthdaySent:day}});
    if(marked.modifiedCount) await notify(null,'عيد ميلاد اليوم',user.name,'today-'+user.id+day);
  }
  if(!c.birthday) return;
  if(day===date && !user.rewards.some(r=>r.year===year)) {
    const visits=await visitDates([user._id],monthsBefore(day,c.birthdayMonths),day,c);
    if(eligibility(visits.get(String(user._id))||[],day,c).eligible) await issueBirthday(user,c,day);
  }
  for(const r of user.rewards) {
    if(r.expires!==shift(day,1) || r.usedAt || r.reminded) continue;
    const result=await User.updateOne({_id:user._id,rewards:{$elemMatch:{_id:r._id,reminded:{$ne:true},usedAt:null}}},{$set:{'rewards.$.reminded':true}});
    if(result.modifiedCount) await notify(user._id,'تذكير بالهدية','غداً آخر يوم لاستخدام هدية عيد ميلادك','club-last-'+r.id);
  }
}
async function daily() {
  const c=await settings();
  for await (const user of User.find({role:'customer',active:true,birthDate:{$type:'string'}}).cursor()) {
    await checkBirthday(user,c).catch(e=>console.error('Birthday check:',e.message));
  }
}
function fail(message) { throw Object.assign(new Error(message),{club:true}); }
const STAMP_MONTHS=4;
function validThrough(day){
  return monthsBefore(day,-STAMP_MONTHS);
}
function activeDays(days,day){
  return days.filter(d=>d<=day && validThrough(d)>=day).sort();
}
// A missing array denotes a legacy counter. An empty array is a settled card.
async function syncCards(users,day=today(),session=null){
  const legacy=users.filter(u=>u.stampDays==null && u.stamps>0);
  const byCustomer=new Map();
  if(legacy.length){
    const rows=await Appointment.find({
      customer:{$in:legacy.map(u=>u._id)},clubSettled:true,status:'completed',
      customerArrivedAt:{$type:'date'},price:{$gt:0},
      date:{$gte:new Date(shift(monthsBefore(day,STAMP_MONTHS),-1))}
    }).select('customer customerArrivedAt date').sort({customerArrivedAt:-1}).session(session).lean();
    for(const row of rows){
      const key=String(row.customer);
      if(!byCustomer.has(key))byCustomer.set(key,[]);
      byCustomer.get(key).push(row);
    }
  }
  for(const user of users){
    let dates=user.stampDays;
    if(dates==null){
      const issued=user.rewards.reduce((last,r)=>r.kind==='loyalty'&&r.issuedAt?Math.max(last,+r.issuedAt):last,0);
      dates=(byCustomer.get(String(user._id))||[]).filter(a=>+a.customerArrivedAt>issued)
        .slice(0,user.stamps).map(a=>today(a.date));
    }
    user.stampDays=activeDays(dates,day);
    user.stamps=user.stampDays.length;
  }
}
function adjustCard(user,count,day){
  const dates=user.stampDays;
  if(count<dates.length)dates.splice(0,dates.length-count);
  while(dates.length<count)dates.push(day);
  user.stamps=dates.length;
}
function award(user,c) {
  if(!c.loyalty) return 0;
  const count=Math.floor(user.stamps/c.target);
  for(let i=0;i<count;i++) user.rewards.push({kind:'loyalty',percent:c.discount});
  if(count && user.stampDays) user.stampDays.splice(0,count*c.target);
  user.stamps%=c.target;
  return count;
}
function visitMessage(user,count,c) {
  const first=String(user.name || '').trim().split(/\s+/)[0];
  const name=first?' '+first:'';
  const balance=user.stamps+'/'+c.target;
  const remaining=c.target-user.stamps;
  if(count) {
    const reward=c.discount===100?'حلاقتك القادمة مجاناً!':'لك خصم '+c.discount+'% على حلاقتك القادمة!';
    const completed=c.target>=3 && c.target<=10?c.target+' حلاقات':'بطاقتك';
    return {title:'مبروك'+name+' 🎉',body:'أكملت '+completed+'، '+reward+' 🎁'};
  }
  if(remaining===1) {
    return {title:'اقتربت من هديتك'+name+' 😍',body:'رصيدك '+balance+' ✂️ باقي حلاقة واحدة!'};
  }
  const left=remaining===2?'حلاقتان':remaining+(remaining<=10?' حلاقات':' حلاقة');
  return {title:'شكراً لزيارتك'+name+' ❤️',body:'تمت إضافة نقطة ✂️ رصيدك '+balance+'\nباقي '+left+' لهديتك 🎁'};
}
async function progress(user,count,tag,c,{visit=false,notifyCustomer=true}={}) {
  const message=visit?visitMessage(user,count,c):{
    title:'بطاقة الزيارات',body:count?'اكتملت البطاقة! لديك مكافأة جديدة':user.stamps+' / '+c.target
  };
  if(notifyCustomer) await notify(user._id,message.title,message.body,'progress-'+tag);
  if(count) await notify(null,'اكتملت بطاقة الزيارات',user.name,'earned-'+tag);
}
function quote(rewards,price) {
  return rewards.reduce((total,r)=>Math.round(total*(100-r.percent))/100,price);
}
async function reserve(appointment,ids,service) {
  if(!ids?.length) return mongoose.connection.transaction(async session=>{
    await require('./agenda').guard(appointment,session);
    return appointment.save({session});
  });
  if(!Array.isArray(ids)||ids.length>2||!appointment.customer) fail('اختيار غير صالح');
  const c=await settings();
  await mongoose.connection.transaction(async session=>{
    const user=await User.findById(appointment.customer).session(session);
    const rewards=ids.map(id=>user.rewards.id(id));
    if(rewards.length>1 && (!c.stack || rewards.some(r=>r?.percent===100) || rewards[0]?.kind===rewards[1]?.kind)) fail('لا يمكن الجمع بين المكافآت');
    for(const r of rewards) {
      if(!r || !enabled(c,r) || !allowed(c,r).includes(service.id) || r.service!==service.id ||
        state(r)!=='selected' || (r.expires && today(appointment.date)>r.expires)) fail('المكافأة غير متاحة لهذه الخدمة أو التاريخ');
      r.booking=appointment._id;
    }
    await require('./agenda').guard(appointment,session);
    appointment.rewardIds=ids;
    appointment.originalPrice=service.price;
    appointment.price=quote(rewards,service.price);
    appointment.discountAmount=Number((service.price-appointment.price).toFixed(2));
    await user.save({session});
    await appointment.save({session});
  });
  return appointment;
}
async function applyChange(a,{redeem=false,remove=false,notifyCustomer=true,onArrival}={}) {
  // Ordinary arrivals need the same atomicity as visits with rewards.
  const moving=!!a.isModified && !remove && a.status!=='cancelled' &&
    (['date','time','duration'].some(field=>a.isModified(field))||(a.status==='confirmed'&&a.isModified('status')));
  const saveVisit=async session=>{
    if(moving)await require('./agenda').guard(a,session,true);
    await a.save({session});
    if(onArrival)await onArrival(session);
  };
  const save=()=>onArrival||moving?mongoose.connection.transaction(saveVisit,{maxCommitTimeMS:10000}):a.save();
  const reserved=a.rewardIds.length>0;
  const completed=a.status==='completed';
  if(a.clubSettled && (remove || !completed || a.isModified('service') || a.isModified('date') || a.isModified('time'))) fail('تم إغلاق الموعد. عدّل الرصيد من نادي العملاء');
  if(a.clubSettled || reserved) a.price=Number((a.originalPrice-a.discountAmount).toFixed(2));
  if(a.clubSettled) return save();
  
  const release=remove || ['cancelled','no-show'].includes(a.status);
  if(reserved && !release && (a.isModified('service') || a.isModified('date') || a.isModified('time'))) fail('ألغِ الحجز وأعد الحجز بالمكافأة لتغيير موعدها');
  if(!a.customer || (!reserved && (!completed || remove))) return remove?a.deleteOne():save();
  if(reserved && completed && !remove && !redeem) fail('يرجى تأكيد استخدام المكافأة');
  const c=await settings();
  if (!reserved) {
    if(!a.customerArrivedAt) return save();
    if (!a.isModified('status') || !c.loyalty || !(a.price>0)) return save();
    const eligible=await require('../models/Service').exists({name:a.service,_id:{$in:c.services}});
    if (!eligible) return save();
  }
  if(completed && !remove && a.date>new Date()) fail('لا يمكن إكمال موعد مستقبلي');
  let notice;
  await mongoose.connection.transaction(async session=>{
    notice=undefined;
    const current=await Appointment.findById(a._id).session(session);
    if(!current || current.__v!==a.__v || current.clubSettled) fail('تغير الموعد. حدّث الصفحة');
    const user=await User.findById(a.customer).session(session);
    if(!user) fail('العميل غير موجود');
    for(const id of current.rewardIds) {
      const r=user.rewards.id(id);
      if(!r || String(r.booking)!==a.id || r.usedAt) fail('تعذر التحقق من المكافأة');
      if(release) r.booking=undefined;
      else if(completed) {
        if(r.expires && r.expires<today()) fail('انتهت صلاحية المكافأة');
        r.usedAt=new Date(); r.serviceName=a.service;
      }
    }
    if(release && reserved) {
      a.price=a.originalPrice; a.rewardIds=[]; a.discountAmount=0;
    }
    if(completed && !remove) {
      a.clubSettled=true;
      if(!reserved) a.originalPrice=a.price;
      const service=await require('../models/Service').findOne({name:a.service}).session(session);
      const day=today(),visit=today(a.date);
      if(c.loyalty && a.customerArrivedAt && a.price>0 && service && c.services.includes(service.id) &&
         visit<=day && validThrough(visit)>=day) {
        await syncCards([user],day,session);
        user.stampDays.push(visit);
        user.stampDays.sort();
        user.stamps=user.stampDays.length;
        notice={user,count:award(user,c)};
      }
    }
    if(user.isModified()) await user.save({session});
    if(remove) await current.deleteOne({session});
    else await saveVisit(session);
  },{maxCommitTimeMS:10000});
  if(notice) await progress(notice.user,notice.count,a.id,c,{visit:true,notifyCustomer});
}
module.exports={STAMP_MONTHS,validThrough,activeDays,syncCards,adjustCard,monthsBefore,eligibility,visitDates,issueBirthday,plainWish,Config,settings,shift,anniversary,validBirth,formatGreeting,notify,birthNotice,checkBirthday,daily,state,allowed,enabled,award,progress,quote,reserve,applyChange};
