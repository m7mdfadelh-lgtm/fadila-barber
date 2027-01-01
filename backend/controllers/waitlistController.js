const WaitlistEntry = require('../models/WaitlistEntry');
const Service = require('../models/Service');
const { getJerusalemDateString } = require('../utils/timeZone');

exports.join = async (req, res) => {
  if (req.user.role !== 'customer') return res.status(403).json({ success: false, error: 'هذه الخدمة متاحة للزبائن فقط' });
  const service = String(req.body.service || '').trim();
  const date = String(req.body.date || '').slice(0, 10);
  const choices = req.body.periods;
  if (choices !== undefined && (!Array.isArray(choices) || choices.length < 1 || choices.length > 3 ||
      !choices.every(p => ['morning','afternoon','evening'].includes(p)))) {
    return res.status(400).json({success:false, error:'اختر وقتاً مناسباً'});
  }
  const periods = [...new Set(choices)];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < getJerusalemDateString() ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) return res.status(400).json({ success: false, error: 'يرجى اختيار تاريخ صالح' });
  if (!await Service.exists({ name: service })) return res.status(400).json({ success: false, error: 'الخدمة غير متاحة' });
  try {
    const entry = await WaitlistEntry.findOneAndUpdate({ customer: req.user._id, service, date }, { $unset:{offer:1}, $set: { customerName: req.user.name, periods, notifiedAt: null } }, { upsert: true, new: true, runValidators: true });
    return res.status(201).json({ success: true, data: entry });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({success:false, error:'تم تحديث القائمة، حاول مجدداً'});
    throw error;
  }
};

exports.list = async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ success: false, error: 'هذه الخدمة متاحة لصاحب المحل فقط' });
  const entries = await WaitlistEntry.find({ date: { $gte: getJerusalemDateString() } }).sort({ date: 1, createdAt: 1 }).lean();
  res.set('Cache-Control','no-store').json({success:true,data:await require('../services/queue').enrich(entries)});
};

exports.remove = async (req, res) => {
  const query = { _id: req.params.id };
  if (req.user.role !== 'owner') query.customer = req.user._id;
  const entry = await WaitlistEntry.findOneAndDelete(query);
  if (!entry) return res.status(404).json({ success: false, error: 'لم يتم العثور على الطلب' });
  res.json({ success: true });
};
