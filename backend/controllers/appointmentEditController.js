const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const BusinessSettings = require('../models/BusinessSettings');
const pushService = require('../services/pushService');
const { jerusalemDateTimeToUtc, getAppointmentInstant, getJerusalemDateString, formatJerusalemDate } = require('../utils/timeZone');
const { getScheduleForDate } = require('../utils/businessHours');
const { notifyForReleasedAppointment } = require('../services/waitlistService');

const allowed = ['pending', 'confirmed', 'cancelled', 'completed', 'no-show'];

exports.updateAppointment = async (req, res) => {
  try {
    if (req.user.role !== 'owner') return res.status(403).json({ success: false, error: 'يمكن لصاحب المحل فقط تحديث موعد' });
    const appointment = await Appointment.findById(req.params.id);
    if (!appointment) return res.status(404).json({ success: false, error: 'لم يتم العثور على الموعد' });
    const previous = { date: getJerusalemDateString(appointment.date), time: appointment.time, service: appointment.service, duration: appointment.duration, status: appointment.status };
    const service = String(req.body.service ?? appointment.service);
    const serviceDoc = await Service.findOne({ name: service });
    if (!serviceDoc) return res.status(400).json({ success: false, error: 'لم يتم العثور على الخدمة' });
    const date = String(req.body.date || previous.date);
    const time = String(req.body.time || appointment.time);
    const status = String(req.body.status || appointment.status);
    if (!allowed.includes(status)) return res.status(400).json({ success: false, error: 'حالة الموعد غير صالحة' });
    const duration = Number(req.body.duration ?? (service===previous.service ? appointment.duration : serviceDoc.duration) ?? serviceDoc.duration);
    if(!Number.isInteger(duration)||duration<5||duration>720)return res.status(400).json({error:'مدة الموعد غير صالحة'});
    const start = jerusalemDateTimeToUtc(date, time);
    const end = new Date(start.getTime() + duration * 60000);
    if (Number.isNaN(start.getTime())) return res.status(400).json({ success: false, error: 'التاريخ أو الساعة غير صالحين' });
    if (status !== 'cancelled') {
      const settings = await BusinessSettings.findOne();
      const hours = getScheduleForDate(settings, date);
      if (!hours?.enabled) return res.status(400).json({ success: false, error: 'المحل مغلق في اليوم المختار' });
      const workStart = jerusalemDateTimeToUtc(date, hours.start);
      const workEnd = jerusalemDateTimeToUtc(date, hours.end);
      if (start < workStart || end > workEnd) return res.status(400).json({ success: false, error: 'الموعد خارج ساعات العمل' });
      if ((hours.breaks || []).some((item) => start < jerusalemDateTimeToUtc(date, item.end) && end > jerusalemDateTimeToUtc(date, item.start))) {
        return res.status(409).json({ success: false, error: 'الساعة المختارة تقع ضمن وقت الاستراحة' });
      }
    }
    const others = status === 'cancelled' ? [] : await Appointment.find({ _id: { $ne: appointment._id }, status: { $ne: 'cancelled' }, date: { $gte: new Date(start - 86400000), $lte: new Date(start.getTime() + 86400000) } });
    const conflict=others.find((item) => { const s = getAppointmentInstant(item); return start < new Date(s.getTime() + item.duration * 60000) && end > s; });
    if(conflict){
      return res.status(409).json({ success: false, error: appointment.customerName+' '+time+' ↔ '+require('../services/agenda').describe(conflict) });
    }
    Object.assign(appointment, { service, duration, price: service===previous.service && appointment.price!=null ? appointment.price : Number(serviceDoc.price) || 0, date: start, time, status, notes: String(req.body.notes || '') });
    const scheduleChanged = previous.date !== date || previous.time !== time || previous.service !== service;
    if (scheduleChanged) { appointment.clientReminderSent = false; appointment.client15MinuteReminderSent = false; appointment.clientDayReminderSent = false; appointment.customerConfirmedAt = null; appointment.customerArrivedAt = null; appointment.ownerHourReminderSent = false; appointment.ownerReminderSent = false; }
    if (status === 'cancelled') { appointment.customerConfirmedAt = null; appointment.customerArrivedAt = null; }
    if (previous.status === 'pending' && ['confirmed', 'cancelled'].includes(status)) {
      appointment.approvalDecision = status === 'confirmed' ? 'approved' : 'rejected';
      appointment.approvalDecisionAt = new Date();
    }
    if (appointment.changeRequest?.status === 'pending') {
      appointment.changeRequest.status = 'adjusted';
      appointment.changeRequest.resolvedAt = new Date();
    }
    const notifyCustomer = req.body.notifyCustomer !== false;
    await require('../services/club').applyChange(appointment,{redeem:req.body.redeem===true,notifyCustomer});
    await require('../services/agenda').record(appointment,previous,req.user._id);
    if (previous.status !== 'cancelled' && status === 'cancelled') {
      notifyForReleasedAppointment(appointment).catch((error) => console.error('Waitlist release failed:', error));
    }
    if (!notifyCustomer) {
      return res.json({ success: true, data: appointment, pushNotificationSent: false });
    }
    let title = 'تم تحديث موعدك';
    if (status === 'cancelled') title = 'تم إلغاء موعدك';
    else if (previous.status === 'pending' && status === 'confirmed') title = 'تم تأكيد موعدك';
    const pushResult = await pushService.sendToUser(appointment.customer, {
      title, body: `${service}، ${formatJerusalemDate(start)} الساعة ${time}${appointment.notes ? ` — ${appointment.notes}` : ''}`,
      url: './index.html', tag: `appointment-update-${appointment._id}-${Date.now()}`
    });
    res.json({ success: true, data: appointment, pushNotificationSent: pushResult.sent > 0 });
  } catch (error) {
    console.error('Appointment update failed:', error);
    if(error.club || error.name==='VersionError') return res.status(409).json({error:error.club?error.message:'تغير الموعد. حدّث الصفحة'});
    res.status(500).json({ success: false, error: 'حدث خطأ أثناء تحديث الموعد' });
  }
};
