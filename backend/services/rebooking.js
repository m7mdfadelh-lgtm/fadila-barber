const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const Service = require('../models/Service');
const club = require('./club');
const push = require('./pushService');
const {getJerusalemDateString: dayOf, jerusalemDateTimeToUtc: localTime} = require('../utils/timeZone');

const defaults = {
  enabled: true, first: 14, followUp: true, second: 30, time: '18:00',
  title: 'صار وقت تجدّد طلّتك؟ 💈',
  body: 'أهلاً {name} 👋\nاشتقنالك في Fadila Barber ❤️\nاحجز موعدك واختار الوقت اللي بناسبك، وخلي طلّتك دايمًا مميّزة ✂️🔥',
  serviceIds: []
};
const Settings = mongoose.model('RebookingSettings', new mongoose.Schema({
  _id: String, enabled: Boolean, first: Number, followUp: Boolean, second: Number,
  time: String, title: String, body: String, serviceIds: [String]
}, {versionKey: false}));
const OptOut = mongoose.model('RebookingOptOut', new mongoose.Schema({_id: mongoose.Schema.Types.ObjectId}));
// A unique receipt outlives dismissal/deletion of the inbox message. Don't
// re-send after restarts, concurrent workers or edits to the dispatch time.
const Receipt = mongoose.model('RebookingReceipt', new mongoose.Schema({
  _id: String, at: Date, status: String
}, {versionKey: false}));

async function config() {
  const row = await Settings.findById('shop').lean();
  return {...defaults, ...row, _id: undefined};
}

function validate(input) {
  const {enabled, first, followUp, second, time, title, body, serviceIds} = input || {};
  if (typeof enabled !== 'boolean' || typeof followUp !== 'boolean' ||
      !Number.isInteger(first) || first < 1 || first > 365 ||
      !Number.isInteger(second) || second < 1 || second > 365 || (followUp && second <= first) ||
      typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      typeof title !== 'string' || !title.trim() || title.trim().length > 80 ||
      typeof body !== 'string' || !body.trim() || body.trim().length > 400 ||
      !Array.isArray(serviceIds) || serviceIds.some(id => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id))) {
    return null;
  }
  return {enabled, first, followUp, second, time, title: title.trim(), body: body.trim(), serviceIds: [...new Set(serviceIds)]};
}

async function servicesFor(cfg) {
  // Follow the shop's haircut selection even when rewards are switched off.
  const ids = cfg.serviceIds.length ? cfg.serviceIds : (await club.settings()).services;
  const filter = ids.length ? {_id: {$in: ids}} : {name: /תספורת|hair\s*cut|قصّ?\s*(?:ال)?شعر|حلاق[ةه]\s*(?:ال)?(?:شعر|رأس|راس)|^حلاق[ةه]$/i};
  const list = await Service.find(filter).select('name').lean();
  return list.map(s => s.name);
}

function schedule(cfg, now) {
  const day = dayOf(now);
  const elapsed = +now - localTime(day, cfg.time);
  if (!cfg.enabled || elapsed < 0 || elapsed >= 15 * 60000) return [];
  const stages = [['first', cfg.first]];
  if (cfg.followUp) stages.push(['second', cfg.second]);
  return stages.map(([stage, days]) => ({stage, day: club.shift(day, -days)}));
}

const haircutFilter = (names, now) => ({
  status: 'completed', customerArrivedAt: {$type: 'date', $lte: now}, service: {$in: names}
});

async function deliver(visit, stage, cfg, names, now) {
  const tag = 'rebook-' + stage + '-' + visit._id;
  if (await Receipt.exists({_id: tag})) return;
  const customer = visit.customer;
  const user = await User.findOne({_id: customer, role: 'customer', active: true}).select('name phone').lean();
  if (!user || await OptOut.exists({_id: customer})) return;
  // A guest booking can suppress a reminder but never grants access to a
  // customer's history or makes a guest eligible for a notification.
  const identity = [{customer}];
  if (user.phone) identity.push({customer: null, customerPhone: user.phone});
  const latest = await Appointment.findOne({
    ...haircutFilter(names, now), $or: identity, date: {$lte: now}
  }).sort({date: -1, _id: -1}).select('_id').lean();
  if (String(latest?._id) !== String(visit._id)) return;
  if (await Appointment.exists({$or: identity, status: {$in: ['pending','confirmed']}, date: {$gte: now}})) return;
  const claim = await Receipt.updateOne({_id: tag}, {$setOnInsert: {at: now, status: 'claimed'}}, {upsert: true});
  if (!claim.upsertedCount) return;
  const name = user.name.trim().split(/\s+/)[0];
  const personalize = (template, max) => template.replace(/\{name\}/g, () => name).slice(0, max);
  try {
    const result = await push.sendToUser(customer, {
      title: personalize(cfg.title, 80), body: personalize(cfg.body, 500),
      tag, url: './index.html?open=booking'
    });
    await Receipt.updateOne({_id: tag}, {$set: {status: result.sent ? 'sent' : 'inbox'}});
  } catch (error) {
    // Retry only if we never reached the inbox, before any push was attempted.
    if (!await require('../models/Message').exists({user: customer, tag})) {
      await Receipt.deleteOne({_id: tag, status: 'claimed'});
    }
    throw error;
  }
}

async function run(now = new Date()) {
  const cfg = await config();
  const due = schedule(cfg, now);
  if (!due.length) return;
  const names = await servicesFor(cfg);
  if (!names.length) return;
  for (const {stage, day} of due) {
    const rows = await Appointment.find({
      ...haircutFilter(names, now), customer: {$ne: null},
      date: {$gte: localTime(day, '00:00'), $lt: localTime(club.shift(day, 1), '00:00')}
    }).select('_id customer').lean();
    for (const visit of rows) {
      try { await deliver(visit, stage, cfg, names, now); }
      catch (error) { console.error('Rebooking reminder deferred:', error.code || error.name); }
    }
  }
}

module.exports = {config, validate, servicesFor, schedule, run, Settings, OptOut, Receipt};
