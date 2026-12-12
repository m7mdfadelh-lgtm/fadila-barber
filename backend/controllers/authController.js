const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Appointment = require('../models/Appointment');

const JWT_SECRET = process.env.JWT_SECRET || 'development-only-change-me';

function sign(user) {
  return jwt.sign({ id: user._id, role: user.role }, JWT_SECRET);
}

exports.login = async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const user = await User.findOne({ username, active: true });
  if (!user || !(await user.comparePassword(String(req.body.password || '')))) {
    return res.status(400).json({ success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
  }
  res.json({ success: true, token: sign(user), user: user.toSafeObject() });
};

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
    const club = require('../services/club');
    if (!club.validBirth(req.body.birthDate)) return res.status(400).json({error:'أدخل تاريخ ميلاد صحيحاً'});
    const user = await User.create({
      birthDate:req.body.birthDate,
      username: String(req.body.username || '').trim().toLowerCase(),
      password: String(req.body.password || ''),
      role: 'customer',
      name: String(req.body.name || '').trim(),
      phone: String(req.body.phone || '').replace(/\D/g, '')
    });
    await Appointment.updateMany(
      { customerPhone: user.phone, $or: [{ customer: { $exists: false } }, { customer: null }] },
      { $set: { customer: user._id, customerName: user.name } }
    );
    await club.birthNotice(user);
    res.status(201).json({ success: true, user: user.toSafeObject() });
  } catch (error) {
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
    const hasUsername = Object.prototype.hasOwnProperty.call(updates, 'username');
    const hasPhone = Object.prototype.hasOwnProperty.call(updates, 'phone');
    const hasPassword = Object.prototype.hasOwnProperty.call(updates, 'password');
    const hasOwnerNotes = Object.prototype.hasOwnProperty.call(updates, 'ownerNotes');
    if (!hasUsername && !hasPhone && !hasPassword && !hasOwnerNotes) {
      return res.status(400).json({ success: false, error: 'لم يتم إرسال بيانات للتحديث' });
    }
    const user = await User.findOne({ _id: req.params.id, role: 'customer' });
    if (!user) return res.status(404).json({ success: false, error: 'لم يتم العثور على الزبون' });
    if (hasUsername) {
      const username = String(updates.username || '').trim().toLowerCase();
      if (!username) return res.status(400).json({ success: false, error: 'اسم المستخدم مطلوب' });
      user.username = username;
    }
    let phoneChanged = false;
    if (hasPhone) {
      const phone = String(updates.phone || '').replace(/\D/g, '');
      if (!/^05\d{8}$/.test(phone)) {
        return res.status(400).json({ success: false, error: 'رقم الهاتف غير صالح (05XXXXXXXX)' });
      }
      phoneChanged = phone !== user.phone;
      user.phone = phone;
    }
    if (hasPassword) {
      const password = String(updates.password || '');
      if (password) {
        if (password.length < 6) return res.status(400).json({ success: false, error: 'يجب أن تحتوي كلمة المرور على 6 أحرف على الأقل' });
        user.password = password;
      }
    }
    if (hasOwnerNotes) {
      const ownerNotes = String(updates.ownerNotes || '').trim();
      if (ownerNotes.length > 500) return res.status(400).json({ success: false, error: 'الملاحظة طويلة جداً' });
      user.ownerNotes = ownerNotes;
    }
    await user.save();
    if (phoneChanged) {
      await Appointment.updateMany(
        { customer: user._id },
        { $set: { customerPhone: user.phone, customerName: user.name } }
      );
    }
    res.json({ success: true, user: user.toSafeObject() });
  } catch (error) {
    const message = error.code === 11000 ? 'اسم المستخدم موجود مسبقاً' : (error.message || 'تعذر تحديث بيانات الزبون');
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
