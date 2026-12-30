const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const WaitlistEntry = require('../models/WaitlistEntry');
const { Ledger } = require('../services/ledger');

const JWT_SECRET = process.env.JWT_SECRET || 'development-only-change-me';

function sign(user) {
  return jwt.sign({ id: user._id, role: user.role, version: user.sessionVersion || 0 }, JWT_SECRET);
}

const club = require('../services/club');
const { randomUUID } = require('node:crypto');

function mobile(value) {
  if (typeof value !== 'string') return '';
  const phone = value.trim().replace(/[٠-٩]/g, d => d.charCodeAt(0) - 1632)
    .replace(/[ -]/g, '').replace(/^\+9725/, '05');
  return /^05\d{8}$/.test(phone) ? phone : '';
}

function duplicatePhone(res) {
  return res.status(409).json({ success:false, error:'رقم الهاتف مسجّل مسبقاً. سجّل الدخول أو تواصل مع صاحب المحل لاستعادة حسابك.' });
}

async function phoneTaken(phone) {
  await User.init();
  return User.exists({ phone });
}

exports.register = async (req, res) => {
  const {name, phone, confirmPhone, birthDate, password, confirmPassword} = req.body || {};
  const invalid = error => res.status(400).json({success:false, error});
  if (typeof name !== 'string' || !/^[\p{L}\p{M} .’'-]{2,50}$/u.test(name.trim()) || !/\p{L}/u.test(name))
    return invalid('أدخل اسمك الكامل');
  const number = mobile(phone);
  if (!number) return invalid('أدخل رقم هاتف صحيحاً بصيغة 05XXXXXXXX');
  if (number !== mobile(confirmPhone)) return invalid('رقما الهاتف غير متطابقين');
  if (!club.validBirth(birthDate)) return invalid('أدخل تاريخ ميلاد صحيحاً');
  if (typeof password !== 'string' || password.trim().length < 6 || Buffer.byteLength(password) > 72)
    return invalid('اختر كلمة مرور من 6 أحرف على الأقل وبحد أقصى 72 بايت');
  if (password !== confirmPassword) return invalid('كلمتا المرور غير متطابقتين');
  try {
    if (await phoneTaken(number)) return duplicatePhone(res);
    // A self-reported number never grants access to earlier bookings.
    const user = await User.create({role:'customer', username:'client-' + randomUUID(),
      name:name.trim(), phone:number, birthDate, password});
    await club.notify(null, 'تسجيل زبون جديد', user.name + ' · ' + number, 'registered-' + user.id);
    return res.status(201).json({success:true, token:sign(user), user:user.toSafeObject()});
  } catch (error) {
    if (error.code === 11000) return duplicatePhone(res);
    return res.status(500).json({success:false, error:'تعذّر إنشاء الحساب. حاول مجدداً لاحقاً.'});
  }
};

const access = require('./accountAccess');
exports.login = async (req, res) => {
  const body=req.body || {};
  let user;
  if (body.identifier !== undefined) {
    user=await access.identify(body.identifier);
  } else if (body.phone !== undefined) {
    // Older customer apps must never be routed into an owner account.
    const phone = mobile(body.phone);
    const matches = phone ? await User.find({phone, role:'customer'}).limit(2) : [];
    if (matches.length > 1) return res.status(409).json({error:'هذا الرقم مرتبط بأكثر من حساب. تواصل مع صاحب المحل لتحديث رقم هاتفك.'});
    user=matches[0];
  } else {
    const username = String(body.username || '').trim().toLowerCase();
    user=await User.findOne({ username, role:'owner', active:true });
  }
  if (!user?.active || typeof body.password !== 'string' || !(await user.comparePassword(body.password))) {
    return res.status(400).json({ success: false, error: 'بيانات الدخول غير صحيحة' });
  }
  res.json({ success: true, token: sign(user), user: user.toSafeObject() });
};
exports.newSession=sign;
exports.mobile=mobile;

exports.me = (req, res) => res.json({ success: true, user: req.user.toSafeObject() });

exports.markInstagramFollowed = async (req, res) => {
  if (req.user.role !== 'customer') {
    return res.status(403).json({ success: false, error: 'هذه العملية متاحة للزبائن فقط' });
  }
  if (!req.user.instagramFollowedAt) {
    req.user.instagramFollowedAt = new Date();
    await req.user.save();
  }
  res.json({ success: true, user: req.user.toSafeObject() });
};

exports.createCustomer = async (req, res) => {
  try {
    const phone = mobile(req.body.phone);
    if (!phone) return res.status(400).json({error:'رقم الهاتف غير صالح'});
    if (await phoneTaken(phone)) return duplicatePhone(res);
    if (!club.validBirth(req.body.birthDate)) return res.status(400).json({error:'أدخل تاريخ ميلاد صحيحاً'});
    const user = await User.create({
      birthDate:req.body.birthDate,
      username: String(req.body.username || '').trim().toLowerCase(),
      password: String(req.body.password || ''),
      role: 'customer',
      name: String(req.body.name || '').trim(),
      phone
    });
    await Appointment.updateMany(
      { customerPhone: user.phone, $or: [{ customer: { $exists: false } }, { customer: null }] },
      { $set: { customer: user._id, customerName: user.name } }
    );
    await club.birthNotice(user);
    res.status(201).json({ success: true, user: user.toSafeObject() });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.reservedPhone) return duplicatePhone(res);
    const message = error.code === 11000 ? 'اسم المستخدم موجود مسبقاً' : (error.message || 'تعذر إنشاء حساب الزبون');
    res.status(400).json({ success: false, error: message });
  }
};

exports.listCustomers = async (req, res) => {
  const users = await User.find({ role: 'customer' }).sort({ active: -1, name: 1 });
  res.json({ success: true, data: users.map((user) => ({ ...user.toSafeObject(), ownerNotes: user.ownerNotes || '' })) });
};

exports.updateCustomer = async (req, res) => {
  try {
    const updates = req.body || {};
    const hasName = Object.prototype.hasOwnProperty.call(updates, 'name');
    const hasUsername = Object.prototype.hasOwnProperty.call(updates, 'username');
    const hasPhone = Object.prototype.hasOwnProperty.call(updates, 'phone');
    const hasPassword = Object.prototype.hasOwnProperty.call(updates, 'password');
    const hasOwnerNotes = Object.prototype.hasOwnProperty.call(updates, 'ownerNotes');
    if (!hasName && !hasUsername && !hasPhone && !hasPassword && !hasOwnerNotes) {
      return res.status(400).json({ success: false, error: 'لم يتم إرسال بيانات للتحديث' });
    }
    const user = await User.findOne({ _id: req.params.id, role: 'customer' });
    if (!user) return res.status(404).json({ success: false, error: 'لم يتم العثور على الزبون' });
    if (hasName) {
      const name = typeof updates.name === 'string' ? updates.name.trim() : '';
      if (name.length < 2 || name.length > 50 || !/^[\p{L}\p{M} .’'״׳"-]+$/u.test(name) || !/\p{L}/u.test(name)) {
        return res.status(400).json({success:false, error:'أدخل اسمًا صحيحًا من حرفين إلى 50 حرفًا'});
      }
      user.name = name;
    }
    if (hasUsername) {
      const username = String(updates.username || '').trim().toLowerCase();
      if (!username) return res.status(400).json({ success: false, error: 'اسم المستخدم مطلوب' });
      user.username = username;
    }
    let phoneChanged = false;
    if (hasPhone) {
      const phone = mobile(updates.phone);
      if (!/^05\d{8}$/.test(phone)) {
        return res.status(400).json({ success: false, error: 'رقم الهاتف غير صالح (05XXXXXXXX)' });
      }
      phoneChanged = phone !== user.phone;
      if (phoneChanged && await phoneTaken(phone)) return duplicatePhone(res);
      user.phone = phone;
    }
    if (hasPassword) {
      const password = String(updates.password || '');
      if (password) {
        if (password.length < 6) return res.status(400).json({ success: false, error: 'يجب أن تحتوي كلمة المرور على 6 أحرف على الأقل' });
        user.password = password;
        user.sessionVersion = (user.sessionVersion || 0) + 1;
        user.set('recoveryHash', undefined);
        user.set('recoveryExpires', undefined);
      }
    }
    if (hasOwnerNotes) {
      const ownerNotes = String(updates.ownerNotes || '').trim();
      if (ownerNotes.length > 500) return res.status(400).json({ success: false, error: 'الملاحظة طويلة جداً' });
      user.ownerNotes = ownerNotes;
    }
    if (user.isModified('name') || phoneChanged) {
      // Keep saved labels in sync by account ID, even for shared legacy numbers.
      const appointmentFields = { customerName: user.name };
      const ledgerFields = { name: user.name };
      if (phoneChanged) {
        appointmentFields.customerPhone = user.phone;
        ledgerFields.phone = user.phone;
      }
      await User.db.transaction(async session => {
        await user.save({session});
        await Appointment.updateMany({customer:user._id}, {$set:appointmentFields}, {session});
        if (hasName) {
          await WaitlistEntry.updateMany({customer:user._id}, {$set:{customerName:user.name}}, {session});
        }
        await Ledger.updateOne({_id:String(user._id)}, {$set:ledgerFields}, {session});
      });
    } else {
      await user.save();
    }
    res.json({ success: true, user: user.toSafeObject() });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.reservedPhone) return duplicatePhone(res);
    if (error.name === 'VersionError') {
      return res.status(409).json({success:false, error:'تغيّرت بيانات الزبون. حدّث الصفحة وحاول مجدداً'});
    }
    const message = error.code === 11000 ? 'اسم المستخدم موجود مسبقاً' : 'تعذر تحديث بيانات الزبون';
    res.status(400).json({ success: false, error: message });
  }
};

exports.setCustomerStatus = async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, role: 'customer' });
  if (!user) return res.status(404).json({ success: false, error: 'لم يتم العثور على الزبون' });
  user.active = req.body.active === true;
  await user.save();
  res.json({ success: true, user: user.toSafeObject() });
};

exports.deleteCustomer = async (req, res) => {
  const PushSubscription = require('../models/PushSubscription');
  const Message = require('../models/Message');
  const user = await User.findOne({ _id: req.params.id, role: 'customer' });
  if (!user) return res.status(404).json({ success: false, error: 'لم يتم العثور على الزبون' });
  await Promise.all([
    Appointment.updateMany({ customer: user._id }, { $set: { customer: null } }),
    PushSubscription.deleteMany({ user: user._id }),
    Message.deleteMany({ user: user._id })
  ]);
  await user.deleteOne();
  res.json({ success: true });
};

exports.createOwner = async () => {
  const existing = await User.findOne({ role: 'owner' });
  if (existing) return existing;
  const username = process.env.OWNER_USERNAME || 'owner';
  const legacy = await User.db.collection('admins').findOne({ username });
  if (legacy?.password) {
    await User.collection.insertOne({ username, password: legacy.password, role: 'owner', name: process.env.OWNER_NAME || 'صاحب المحل', phone: process.env.OWNER_PHONE || '0500000000', active: true, createdAt: new Date(), updatedAt: new Date() });
    return User.findOne({ role: 'owner' });
  }
  const password = process.env.OWNER_PASSWORD;
  if (!password) throw new Error('OWNER_PASSWORD is required when no legacy owner exists');
  return User.create({ username, password, role: 'owner', name: process.env.OWNER_NAME || 'صاحب المحل', phone: process.env.OWNER_PHONE || '0500000000' });
};
