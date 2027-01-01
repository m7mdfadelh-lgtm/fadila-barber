const WaitlistEntry = require('../models/WaitlistEntry');
const pushService = require('./pushService');
const { getJerusalemDateString, formatJerusalemDate } = require('../utils/timeZone');

// Stored appointment times are salon-local. Legacy entries have no restriction.
function matchesPeriod(periods, time) {
  const hour = Number(time.split(':')[0]);
  return !periods?.length || periods.includes(hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening');
}

async function notifyForReleasedAppointment(appointment) {
  const date = getJerusalemDateString(appointment.date);
  const now=new Date();
  if(appointment.date<=now)return;
  const service=await require('../models/Service').findOne({name:appointment.service});
  if(!service)return;
  const slot={id:'opening-'+appointment._id,status:'confirmed',customerName:'متاح',time:appointment.time,duration:service.duration};
  const {jerusalemDateTimeToUtc:at}=require('../utils/timeZone');
  const rows=await require('../models/Appointment').find({date:{$gte:at(date,'00:00'),$lte:at(date,'23:59')},status:{$ne:'cancelled'}});
  const settings=await require('../models/BusinessSettings').findOne();
  try{require('./agenda').checkDay(date,settings,[...rows,slot],new Set([slot.id]))}catch{return}
  const entries = await WaitlistEntry.find({
    date,
    $or: [{ service: appointment.service }, { service: '*' }]
  });
  const matching=entries.filter(e=>matchesPeriod(e.periods,appointment.time));
  if(matching.length){
    try {
      await pushService.sendToOwners({title:'موعد متاح لقائمة الانتظار',
        body:`${formatJerusalemDate(appointment.date)} · ${appointment.time} · ${appointment.service} · عدد الطلبات المناسبة: ${matching.length}`,
        url:'./dashboard.html',tag:'queue-open-'+appointment._id+'-'+Date.now()});
    } catch(e){console.error('Waitlist owner alert:',e.name)}
  }
  for (const entry of matching) {
    try {
      const result = await pushService.sendToUser(entry.customer, {
        title: 'توفّر موعد في اليوم اللي طلبته',
        body: `${formatJerusalemDate(appointment.date)} — الساعة ${appointment.time}. ادخل لحجز ${appointment.service} بسرعة.`,
        url: `./index.html?waitlistService=${encodeURIComponent(appointment.service)}&waitlistDate=${encodeURIComponent(date)}&waitlistTime=${encodeURIComponent(appointment.time)}`,
        tag: `waitlist-${appointment._id}-${entry._id}-${Date.now()}`
      });
      if (result.sent > 0) {
        entry.notifiedAt = new Date();
        await entry.save();
      }
    } catch (error) {
      console.error('Waitlist notification failed:', error);
    }
  }
}

module.exports = { notifyForReleasedAppointment, matchesPeriod };
