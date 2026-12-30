const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const User = require('../models/User');
const BusinessSettings = require('../models/BusinessSettings');
const pushService = require('../services/pushService');
const { jerusalemDateTimeToUtc, getAppointmentInstant, formatJerusalemDate } = require('../utils/timeZone');
const { getScheduleForDate } = require('../utils/businessHours');

exports.createAppointment = async (req, res) => {
  try {
    if (req.user.role==='customer' && !req.user.birthDate) return res.status(400).json({error:'سجّل تاريخ الميلاد أولاً'});
    const { service, date, time } = req.body;
    const notes = String(req.body.notes || '').trim();
    if (notes.length > 500) return res.status(400).json({ success: false, error: 'الملاحظة طويلة جداً' });
    let customerId, customerName, customerPhone;
    if (req.user.role === 'owner' && req.body.oneOff === true) {
      customerName = String(req.body.customerName || '').trim();
      customerPhone = String(req.body.customerPhone || '').replace(/\D/g, '');
      if (customerName.length < 2 || customerName.length > 50) {
        return res.status(400).json({ success: false, error: 'اسم العميل غير صالح' });
      }
      if (!/^05\d{8}$/.test(customerPhone)) {
        return res.status(400).json({ success: false, error: 'رقم الهاتف غير صالح (05XXXXXXXX)' });
      }
      customerId = null;
    } else if (req.user.role === 'owner') {
      const customer = await User.findOne({ _id: req.body.customerId, role: 'customer', active: true });
      if (!customer) return res.status(400).json({ success: false, error: 'يرجى اختيار زبون موجود أو عميل لمرة واحدة' });
      customerId = customer._id;
      customerName = customer.name;
      customerPhone = customer.phone;
    } else {
      customerId = req.user._id;
      customerName = req.user.name;
      customerPhone = req.user.phone;
    }
    const serviceDoc = await Service.findOne({ name: service });
    if (!serviceDoc) return res.status(400).json({ success: false, error: 'لم يتم العثور على الخدمة' });
    const start = jerusalemDateTimeToUtc(date, time);
    if (Number.isNaN(start.getTime()) || start <= new Date()) return res.status(400).json({ success: false, error: 'التاريخ أو الساعة غير صالحين' });
    const duration = Number(serviceDoc.duration) || 30;
    const end = new Date(start.getTime() + duration * 60000);
    const settings = await BusinessSettings.findOne();
    const hours = getScheduleForDate(settings, date);
    if (!hours?.enabled) return res.status(400).json({ success: false, error: 'المحل مغلق في اليوم المختار' });
    const workStart = jerusalemDateTimeToUtc(date, hours.start);
    const workEnd = jerusalemDateTimeToUtc(date, hours.end);
    if (start < workStart || end > workEnd) return res.status(400).json({ success: false, error: 'الموعد خارج ساعات العمل' });
    if ((hours.breaks || []).some((item) => start < jerusalemDateTimeToUtc(date, item.end) && end > jerusalemDateTimeToUtc(date, item.start))) {
      return res.status(409).json({ success: false, error: 'الساعة المختارة تقع ضمن وقت الاستراحة' });
    }
    const nearby = await Appointment.find({ status: { $ne: 'cancelled' }, date: { $gte: new Date(start - 86400000), $lte: new Date(start.getTime() + 86400000) } });
    const conflict = nearby.find((item) => {
      const otherStart = getAppointmentInstant(item);
      const otherEnd = new Date(otherStart.getTime() + (Number(item.duration) || 30) * 60000);
      return start < otherEnd && end > otherStart;
    });
    if (conflict) return res.status(409).json({success:false,error:req.user.role==='owner'?
      require('../services/agenda').describe({customerName,time,duration})+' ↔ '+require('../services/agenda').describe(conflict):'الساعة المختارة غير متاحة'});
    const status = 'confirmed';
    const appointment = new Appointment({
      customer: customerId || null, customerName, customerPhone,
      service, duration, price: Number(serviceDoc.price) || 0, date: start, time, notes, status,
      approvalRequestedAt: status === 'pending' ? new Date() : null,
      approvalDecisionAt: status === 'confirmed' ? new Date() : null,
      approvalDecision: status === 'confirmed' ? 'approved' : null
    });
    await require('../services/club').reserve(appointment, req.body.rewardIds, serviceDoc);
    await require('../services/agenda').record(appointment,null,req.user._id);
    res.status(201).json({ success: true, data: appointment, message: 'تم تأكيد الموعد' });
    if (customerId && (req.user.role!=='owner'||req.body.notifyCustomer!==false)) {
      pushService.sendToUser(customerId, { title: 'تم تأكيد موعدك', body: `${service}، ${formatJerusalemDate(start)} الساعة ${time}`, url: './index.html', tag: `created-${appointment._id}` });
    }
    if (req.user.role === 'customer') {
      pushService.sendToOwners({
        title: 'تم حجز موعد جديد',
        body: `${customerName} · ${service} · ${formatJerusalemDate(start)} الساعة ${time}`,
        url: './dashboard.html',
        tag: `new-${appointment._id}`,
        appointmentId: appointment._id,
        actionType: 'new-booking'
      }).catch((notificationError) => console.error('New booking owner notification failed:', notificationError));
    }
  } catch (error) {
    console.error('Appointment creation failed:', error);
    if(error.club || error.name==='VersionError') return res.status(409).json({error:error.club?error.message:'تغير الموعد. حدّث الصفحة'});
    res.status(500).json({ success: false, error: 'حدث خطأ أثناء إنشاء الموعد' });
  }
};
