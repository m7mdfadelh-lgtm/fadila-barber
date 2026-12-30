const crypto = require('node:crypto');
const User = require('../models/User');
const Subscription = require('../models/PushSubscription');
const auth = () => require('./authController');
const attempts = new Map();

exports.throttle = (req,res,next)=>{
  const raw = req.body?.identifier ?? req.body?.username ?? req.body?.phone ?? '';
  const key = req.user?.id || auth().mobile(raw) || String(raw).trim().toLowerCase().slice(0,96);
  const now=Date.now();
  if (attempts.size>3000) for(const [k,v] of attempts) if(v.until<=now) attempts.delete(k);
  if(!attempts.has(key) && attempts.size>10000) return res.status(429).json({error:'حاول لاحقًا'});
  let slot=attempts.get(key);
  if(!slot||slot.until<=now)attempts.set(key,slot={count:0,until:now+10*60000});
  if(slot.count>=12)return res.status(429).json({error:'محاولات كثيرة. أعد المحاولة بعد عشر دقائق'});
  slot.count++;
  res.once('finish',()=>{if(res.statusCode<400 && attempts.get(key)===slot)attempts.delete(key)});
  next();
};

exports.identify=async value=>{
  if(typeof value!=='string'||!value.trim()||value.length>128)return null;
  const username=value.trim().toLowerCase();
  const phone=auth().mobile(value);
  if(!phone)return User.findOne({username,role:'owner',active:true});
  const matches=await User.find({$or:[{phone},{username,role:'owner'}]}).limit(2);
  if(matches.length!==1)return null;
  const account=matches[0];
  if(account.role==='owner' && phone==='0500000000' && account.username!==username)return null;
  return account;
};

const deny=res=>res.status(400).json({error:'تحقّق من بيانات الدخول أو رمز الاسترداد'});
const verify=(user,body)=>typeof body?.current==='string' && user.comparePassword(body.current);
const digest=code=>crypto.createHash('sha256').update(code).digest('hex');

exports.ownerPhone=async(req,res)=>{
  const phone=auth().mobile(req.body?.phone);
  if(!phone||phone==='0500000000'||!await verify(req.user,req.body))return deny(res);
  if(await User.exists({_id:{$ne:req.user._id},phone}))return res.status(409).json({error:'رقم الهاتف مستخدم لحساب آخر'});
  req.user.phone=phone;
  req.user.reservedPhone=phone;
  try{await req.user.save({validateModifiedOnly:true})}
  catch(e){if(e.code===11000)return res.status(409).json({error:'الرقم مستخدم'});throw e}
  res.json({user:req.user.toSafeObject()});
};

exports.issue=async(req,res)=>{
  if(!await verify(req.user,req.body))return deny(res);
  const code=crypto.randomBytes(16).toString('hex');
  const expires=new Date(Date.now()+90*86400000);
  req.user.recoveryHash=digest(code);
  req.user.recoveryExpires=expires;
  await req.user.save({validateModifiedOnly:true});
  res.set('Cache-Control','no-store').json({code:code.match(/.{4}/g).join('-'),expires});
};

async function replace(user,body,res,reset){
  const next=body.password;
  if(typeof next!=='string'||next.trim().length<8||Buffer.byteLength(next)>72||next!==body.again)
    return res.status(400).json({error:'أدخل كلمة مرور متطابقة من 8 أحرف على الأقل'});
  user.password=next;
  user.sessionVersion=(user.sessionVersion||0)+1;
  user.set('recoveryHash',undefined);
  user.set('recoveryExpires',undefined);
  user.markModified('recoveryHash');user.markModified('recoveryExpires');
  try{
    await User.db.transaction(async session=>{
      await user.save({session,validateModifiedOnly:true});
      if(reset)await Subscription.deleteMany({user:user._id},{session});
    });
  }catch(e){if(e.name==='VersionError')return deny(res);throw e}
  res.set('Cache-Control','no-store').json(reset?{success:true}:{token:auth().newSession(user)});
}
exports.change=async(req,res)=>{
  if(!await verify(req.user,req.body))return deny(res);
  return replace(req.user,req.body,res,false);
};
exports.recover=async(req,res)=>{
  const code=String(req.body?.code||'').replace(/[\s-]/g,'').toLowerCase();
  if(!/^[0-9a-f]{32}$/.test(code))return deny(res);
  const account=await exports.identify(req.body.identifier);
  if(!account?.active)return deny(res);
  const user=await User.findOne({_id:account._id,active:true,recoveryHash:digest(code),recoveryExpires:{$gt:new Date()}});
  if(!user)return deny(res);
  return replace(user,req.body,res,true);
};
exports.requestClosure=async(req,res)=>{
  if(req.user.role!=='customer'||!await verify(req.user,req.body))return deny(res);
  await require('../services/pushService').sendToOwners({
    title:'طلب حذف الحساب',body:req.user.name+' · '+req.user.phone+' — راجع الطلب واحذف الحساب من إدارة الزبائن.',
    tag:'close-account-'+req.user.id+'-'+Date.now(),url:'./dashboard.html'
  });
  res.json({success:true});
};
