const router = require('express').Router();
const {protect,ownerOnly}=require('../middleware/authMiddleware');
const User=require('../models/User');
const Service=require('../models/Service');
const Appointment=require('../models/Appointment');
const club=require('../services/club');
const {getJerusalemDateString:today}=require('../utils/timeZone');
router.use(protect);

router.post('/birth',async(req,res)=>{
  const {birthDate}=req.body;
  if(req.user.role!=='customer'||!club.validBirth(birthDate)) return res.status(400).json({error:'تاريخ الميلاد غير صالح'});
  const user=await User.findOneAndUpdate({_id:req.user._id,birthDate:null},{$set:{birthDate},$inc:{__v:1}},{new:true});
  if(!user) return res.status(409).json({error:'تم تسجيل التاريخ مسبقاً، حدّث الصفحة'});
  await club.birthNotice(user);
  res.json(user.toSafeObject());
});

router.get('/',async(req,res)=>{
  const config=await club.settings();
  const services=await Service.find().select('name price');
  const day=today();
  if(req.user.role==='owner'){
    const customers=await User.find({role:'customer'}).select('name phone birthDate active stamps rewards').sort({name:1});
    const year=Number(day.slice(0,4));
    const history=await Appointment.find({clubSettled:true,'rewardIds.0':{$exists:true}}).select('customerName service price discountAmount date').sort({date:-1});
    return res.json({config,services,day,history,customers:customers.map(u=>{
      let next=u.birthDate && club.anniversary(u.birthDate,year);
      if(next && next<day) next=club.anniversary(u.birthDate,year+1);
      return {...u.toObject(),next,greeting:club.formatGreeting(u,config),
        rewards:u.rewards.map(r=>({...r.toObject(),state:club.state(r,day)}))};
    })});
  }
  await club.checkBirthday(req.user,config,day);
  const user=await User.findById(req.user._id);
  res.json({loyalty:config.loyalty,stamps:user.stamps,target:config.target,discount:config.discount,stack:config.stack,
    rewards:user.rewards.filter(r=>club.enabled(config,r) && !['expired','used'].includes(club.state(r,day))).map(r=>({
      ...r.toObject(),state:club.state(r,day),choices:services.filter(s=>club.allowed(config,r).includes(s.id))
    }))});
});

router.put('/settings',ownerOnly,async(req,res)=>{
  const body=req.body;
  const fields={};
  for(const [k,min,max] of [['target',1,100],['discount',1,100],['percent',1,100],['days',1,365],['advance',0,60]]){
    if(!Number.isInteger(body[k])||body[k]<min||body[k]>max) return res.status(400).json({error:'تحقق من الأعداد والنسب'});
    fields[k]=body[k];
  }
  const ids=new Set((await Service.find()).map(s=>s.id));
  for(const key of ['services','birthdayServices']){
    if(!Array.isArray(body[key])||body[key].some(id=>!ids.has(id))) return res.status(400).json({error:'خدمة غير صالحة'});
    fields[key]=body[key];
  }
  for(const key of ['loyalty','birthday','stack']) fields[key]=body[key]===true;
  if((fields.loyalty&&!fields.services.length)||(fields.birthday&&!fields.birthdayServices.length)) return res.status(400).json({error:'اختر الخدمات المشاركة لكل عرض مفعّل'});
  fields.greeting=String(body.greeting||'').trim();
  if(!fields.greeting || fields.greeting.length>400) return res.status(400).json({error:'أدخل رسالة حتى 400 حرف'});
  await club.Config.findByIdAndUpdate('club',{$set:fields},{upsert:true});
  res.json({success:true});
});

router.put('/customer/:id',ownerOnly,async(req,res)=>{
  const user=await User.findOne({_id:req.params.id,role:'customer'});
  if(!user) return res.sendStatus(404);
  const {birthDate,stamps}=req.body;
  const c=await club.settings();
  if((birthDate||user.birthDate)&&!club.validBirth(birthDate)) return res.status(400).json({error:'تاريخ غير صالح'});
  if(!Number.isInteger(stamps)||stamps<0||stamps>Math.max(user.stamps,c.target)) return res.status(400).json({error:'تحقق من عدد الزيارات'});
  const adjusted=user.stamps!==stamps;
  if(birthDate) user.birthDate=birthDate;
  user.stamps=stamps;
  const earned=adjusted?club.award(user,c):0;
  await user.save();
  if(adjusted) await club.progress(user,earned,user.id+'-'+user.__v,c);
  res.json({success:true});
});

router.put('/choice/:id',async(req,res)=>{
  const u=req.user;
  const r=u.rewards.id(req.params.id);
  const c=await club.settings();
  const service=await Service.findById(req.body.service);
  if(!r || !service || !club.enabled(c,r) || !club.allowed(c,r).includes(service.id) ||
    !['available','selected'].includes(club.state(r))) return res.status(409).json({error:'هذه المكافأة غير متاحة'});
  if(r.service!==service.id){
    r.service=service.id;
    r.serviceName=service.name;
    await u.save();
    await club.notify(null,'تم اختيار هدية',u.name+' · '+service.name,'choice-'+r.id+'-'+u.__v);
  }
  res.json({price:club.quote([r],service.price)});
});
module.exports=router;
