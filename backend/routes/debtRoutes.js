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
  at: {type:Date,required:true}, note: String, appointment: String,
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
  if(action==='charge'){
    const cents=amount(body.cents),paid=body.paid??0;
    check(Number.isSafeInteger(paid)&&paid>=0&&paid<cents,'الدفعة يجب أن تكون أقل من المبلغ الإجمالي');
    if(booking){
      check(!account.bookings.includes(booking.id),'تم تسجيل هذا الموعد مسبقاً',409);
      account.bookings.push(booking.id);
    }
    const description=[booking?.label,note.trim()].filter(Boolean).join(' · ');
    account.entries.push({kind:'charge',cents,appointment:booking?.id,note:description||'دين يدوي',actor,at});
    if(paid) account.entries.push({kind:'payment',cents:paid,note:'دفعة أولى · '+description,actor,at});
  }else if(action==='pay'){
    const cents=amount(body.cents);
    check(cents<=balance(account),'قيمة الدفعة أكبر من الرصيد المتبقي');
    account.entries.push({kind:'payment',cents,note:note.trim(),actor,at});
  }else if(action==='reverse'){
    const payment=account.entries.find(e=>e.id===body.paymentId&&e.kind==='payment');
    check(payment&&!payment.reversedAt,'الدفعة غير موجودة أو ملغاة',409);
    payment.reversedAt=at;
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
    if(record(account,b,req.user._id,now,booking)) await account.save();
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
