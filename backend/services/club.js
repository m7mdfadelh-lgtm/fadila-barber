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
  percent: {type:Number,default:30}, days: {type:Number,default:7},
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
  if(day===date) {
    const text=formatGreeting(user,c);
    const reward={kind:'birthday',year,percent:c.percent,expires:shift(day,c.days-1),text};
    const result=await User.updateOne({_id:user._id,birthDate:user.birthDate,'rewards.year':{$ne:year}},{$push:{rewards:reward},$inc:{__v:1}});
    if(result.modifiedCount) await notify(user._id,'🎉 יום הולדת שמח!',text,'club-birthday-'+year);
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
function award(user,c) {
  if(!c.loyalty) return 0;
  const count=Math.floor(user.stamps/c.target);
  for(let i=0;i<count;i++) user.rewards.push({kind:'loyalty',percent:c.discount});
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
  if(!ids?.length) return appointment.save();
  if(!Array.isArray(ids)||ids.length>2||!appointment.customer) fail('اختيار غير صالح');
  const c=await settings();
  await mongoose.connection.transaction(async session=>{
    const user=await User.findById(appointment.customer).session(session);
    const rewards=ids.map(id=>user.rewards.id(id));
    if(rewards.length>1 && (!c.stack || rewards[0]?.kind===rewards[1]?.kind)) fail('لا يمكن الجمع بين المكافآت');
    for(const r of rewards) {
      if(!r || !enabled(c,r) || !allowed(c,r).includes(service.id) || r.service!==service.id ||
        state(r)!=='selected' || (r.expires && today(appointment.date)>r.expires)) fail('المكافأة غير متاحة لهذه الخدمة أو التاريخ');
      r.booking=appointment._id;
    }
    appointment.rewardIds=ids;
    appointment.originalPrice=service.price;
    appointment.price=quote(rewards,service.price);
    appointment.discountAmount=Number((service.price-appointment.price).toFixed(2));
    await user.save({session});
    await appointment.save({session});
  });
  return appointment;
}
async function applyChange(a,{redeem=false,remove=false,notifyCustomer=true}={}) {
  const reserved=a.rewardIds.length>0;
  const completed=a.status==='completed';
  if(a.clubSettled && (remove || !completed || a.isModified('service') || a.isModified('date') || a.isModified('time'))) fail('تم إغلاق الموعد. عدّل الرصيد من نادي العملاء');
  if(a.clubSettled || reserved) a.price=Number((a.originalPrice-a.discountAmount).toFixed(2));
  if(a.clubSettled) return a.save();
  
  const release=remove || ['cancelled','no-show'].includes(a.status);
  if(reserved && !release && (a.isModified('service') || a.isModified('date') || a.isModified('time'))) fail('ألغِ الحجز وأعد الحجز بالمكافأة لتغيير موعدها');
  if(!a.customer || (!reserved && (!completed || remove))) return remove?a.deleteOne():a.save();
  if(reserved && completed && !remove && !redeem) fail('يرجى تأكيد استخدام المكافأة');
  const c=await settings();
  if (!reserved) {
    if (!a.isModified('status') || !c.loyalty || !(a.price>0)) return a.save();
    const eligible=await require('../models/Service').exists({name:a.service,_id:{$in:c.services}});
    if (!eligible) return a.save();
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
      if(c.loyalty && a.price>0 && service && c.services.includes(service.id)) {
        user.stamps++;
        notice={user,count:award(user,c)};
      }
    }
    if(user.isModified()) await user.save({session});
    if(remove) await current.deleteOne({session});
    else await a.save({session});
  },{maxCommitTimeMS:10000});
  if(notice) await progress(notice.user,notice.count,a.id,c,{visit:true,notifyCustomer});
}
module.exports={Config,settings,shift,anniversary,validBirth,formatGreeting,notify,birthNotice,checkBirthday,daily,state,allowed,enabled,award,progress,quote,reserve,applyChange};
