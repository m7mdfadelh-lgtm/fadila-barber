// Owner-only ledger, shared by manual payments and arrival settlement.
const mongoose = require('mongoose');
const {randomUUID} = require('node:crypto');
const Service = require('../models/Service');
const {getJerusalemDateString} = require('../utils/timeZone');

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
    const manual = !booking && !body.appointment && body.manual === true;
    if (manual && paid) check(method !== null,'اختر طريقة الدفع');
    check(Number.isSafeInteger(paid)&&paid>=0&&(paid<cents||((booking||manual)&&body.sale===true&&paid===cents)),'الدفعة يجب أن تكون أقل من المبلغ الإجمالي');
    if(booking){
      check(!account.bookings.includes(booking.id),'تم تسجيل هذا الموعد مسبقاً',409);
      account.bookings.push(booking.id);
    }
    const description=[booking?.label,note.trim()].filter(Boolean).join(' · ') || (manual?'مبلغ يدوي':'');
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
// Run inside the same transaction as the appointment and any loyalty changes.
// Re-read the ledger on every transaction attempt. Never infer a payment for
// an appointment that was already booked as debt, even after a reversal.
async function settleArrival(a, choice, actor, at, session) {
  check(session && actor && a.status==='completed' && a.customerArrivedAt);
  check(choice && ['full','partial','unpaid','existing'].includes(choice.mode));
  const key=a.customer?String(a.customer):'guest-'+a.id;
  let account=await Ledger.findById(key).session(session);
  const linked=account?.bookings.includes(a.id)===true;
  check(linked===(choice.mode==='existing'),'تغيّر سجل الدفع. حدّث الصفحة وراجع الحساب',409);
  if(linked) return 'existing';
  const price=a.price??(await Service.findOne({name:a.service}).session(session))?.price;
  const cents=Math.round(price*100);
  check(Number.isFinite(price)&&Number.isSafeInteger(cents)&&cents>=0&&choice.expectedPrice===cents,
    'تغيّر السعر بعد الخصم. حدّث الصفحة وراجع السعر',409);
  if(cents===0){
    check(choice.mode==='full');
    return 'free';
  }
  const paid=choice.mode==='full'?cents:choice.mode==='partial'?choice.paid:0;
  if(choice.mode==='partial'){
    check(Number.isSafeInteger(paid)&&paid>0&&paid<cents,'تحقق من مبلغ الدفعة الجزئية');
    check([0,1,2,3,4].includes(choice.method),'اختر طريقة الدفع');
  }
  if(!account)account=new Ledger({_id:key,name:a.customerName,phone:a.customerPhone});
  record(account,{
    action:'charge',requestId:randomUUID(),version:account.isNew?0:account.__v+1,
    cents,paid,sale:choice.mode==='full',method:paid?choice.method??null:null,note:choice.note
  },actor,at,{id:a.id,label:a.service+' · '+getJerusalemDateString(a.date)+' '+a.time});
  await account.save({session});
  return choice.mode;
}

module.exports={Ledger,check,record,balance,present,settleArrival};
