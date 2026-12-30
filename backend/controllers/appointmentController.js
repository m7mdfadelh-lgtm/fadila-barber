const Appointment = require('../models/Appointment');
const pushService = require('../services/pushService');
const { formatJerusalemDate, getAppointmentInstant } = require('../utils/timeZone');
const { notifyForReleasedAppointment } = require('../services/waitlistService');

function scope(req) {
  return req.user.role === 'owner' ? {} : { customer: req.user._id };
}

exports.getAllAppointments = async (req, res) => {
  const data = await Appointment.find(scope(req)).sort({ date: 1 });
  res.json({ success: true, data });
};

exports.getAppointment = async (req, res) => {
  const data = await Appointment.findOne({ _id: req.params.id, ...scope(req) });
  if (!data) return res.status(404).json({ success: false, error: 'لم يتم العثور على الموعد' });
  res.json({ success: true, data });
};

exports.confirmAttendance = async (req, res) => {
  if (req.user.role !== 'customer') return res.status(403).json({ success: false, error: 'هذه العملية متاحة للزبائن فقط' });
  const appointment = await Appointment.findOne({ _id: req.params.id, customer: req.user._id });
  if (!appointment || appointment.status !== 'confirmed' || appointment.date <= new Date()) {
    return res.status(409).json({ success: false, error: 'لا يمكن تأكيد الحضور لهذا الموعد' });
  }
  appointment.customerConfirmedAt = new Date();
  await appointment.save();
  await pushService.sendToOwners({
    title: 'الزبون أكد حضوره',
    body: `${appointment.customerName} أكد حضوره لـ${appointment.service} بتاريخ ${formatJerusalemDate(appointment.date)} الساعة ${appointment.time}`,
    url: './dashboard.html', appointmentId: appointment._id, actionType: 'owner-message', tag: `attendance-${appointment._id}`
  }).catch((error) => console.error('Attendance confirmation notification failed:', error));
  res.json({ success: true, data: appointment });
};

exports.markCustomerArrived = (req,res) => arrive(req,res,null);
exports.markArrivalWithPayment = (req,res) => arrive(req,res,req.body?.payment ?? {});

async function arrive(req,res,payment) {
  if (req.user.role !== 'owner') return res.status(403).json({ success: false, error: 'هذه العملية متاحة لصاحب المحل فقط' });
  const appointment = await Appointment.findById(req.params.id);
  if (!appointment || appointment.status !== 'confirmed') return res.status(409).json({ success: false, error: 'لا يمكن تسجيل الوصول لهذا الموعد' });
  const now = new Date();
  const start = getAppointmentInstant(appointment);
  if (!(start <= now) || appointment.date > now) {
    return res.status(409).json({ error: 'لا يمكن إكمال الموعد قبل وقته' });
  }
  if (appointment.changeRequest?.status === 'pending') {
    return res.status(409).json({ error: 'يرجى معالجة طلب تعديل الموعد أولاً' });
  }
  appointment.customerArrivedAt ??= now;
  appointment.status = 'completed';
  try {
    let onArrival, settlement;
    if (payment !== null) {
      const {Ledger,settleArrival} = require('../services/ledger');
      await Ledger.init();
      onArrival = async session => {
        settlement = await settleArrival(appointment,payment,req.user._id,now,session);
      };
    }
    await require('../services/club').applyChange(appointment, { redeem: req.body?.redeem === true, onArrival });
    res.json({ success: true, data: appointment, settlement });
  } catch (error) {
    if (error.ledgerStatus) return res.status(error.ledgerStatus).json({error:error.message});
    if (error.club || error.name === 'VersionError' || error.code === 11000) {
      return res.status(409).json({ error: error.club ? error.message : 'تغير الموعد. حدّث الصفحة' });
    }
    console.error('Arrival failed:', error.message);
    res.status(500).json({ error: 'تعذر تسجيل الوصول. حدّث الصفحة وتحقق من الموعد' });
  }
};

exports.deleteAppointment = async (req, res) => {
  if (req.user.role !== 'owner') return res.status(403).json({ success: false, error: 'يمكن لصاحب المحل فقط حذف موعد' });
  const data = await Appointment.findById(req.params.id);
  if (!data) return res.status(404).json({ success: false, error: 'لم يتم العثور على الموعد' });
  try { await require('../services/club').applyChange(data,{remove:true}); }
  catch(error){ if(error.club) return res.status(409).json({error:error.message}); throw error; }
  const agenda=require('../services/agenda');
  await agenda.record(data,agenda.info(data),req.user._id,true);
  let pushResult = { sent: 0 };
  try {
    pushResult = await pushService.sendToUser(data.customer, {
      title: 'تم إلغاء موعدك',
      body: `${data.service}، ${formatJerusalemDate(data.date)} الساعة ${data.time}`,
      url: './index.html',
      tag: `appointment-deleted-${data._id}`
    });
  } catch (error) {
    console.error('Appointment deletion notification failed:', error);
  }

  if (data.status !== 'cancelled') notifyForReleasedAppointment(data).catch((error) => console.error('Waitlist release failed:', error));
  res.json({ success: true, pushNotificationSent: pushResult.sent > 0 });
};
