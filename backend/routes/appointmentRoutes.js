const express = require("express");
const router = express.Router();

const {
  getAllAppointments,
  getAppointment,
  deleteAppointment,
  confirmAttendance,
  markArrivalWithPayment
} = require("../controllers/appointmentController");

const {
  createAppointment
} = require("../controllers/bookingController");

const {
  getAvailableSlots
} = require("../controllers/availabilityController");

const {
  updateAppointment
} = require("../controllers/appointmentEditController");
const { protect, ownerOnly } = require('../middleware/authMiddleware');
const { createChangeRequest, resolveChangeRequest } = require('../controllers/appointmentChangeRequestController');
const waitlist = require('../controllers/waitlistController');

router.use(protect);
const agenda = require('../services/agenda');
router.post('/agenda',ownerOnly,agenda.apply);
router.get('/agenda/history',ownerOnly,agenda.history);
router.post("/", createAppointment);
router.post('/:id/confirm-attendance', confirmAttendance);
// Older installed dashboards send only the reward choice. Resolve the price
// here, then revalidate both the price and any existing debt at settlement.
router.post('/:id/arrived', ownerOnly, async (req,res)=>{
  const a=await require('../models/Appointment').findById(req.params.id);
  if(!a||a.status!=='confirmed')return res.status(409).json({error:'لا يمكن تسجيل الوصول لهذا الموعد'});
  const {Ledger}=require('../services/ledger');
  const existing=await Ledger.exists({bookings:a.id});
  const price=a.price??(await require('../models/Service').findOne({name:a.service}))?.price;
  req.body={redeem:req.body?.redeem,payment:existing?{mode:'existing'}:{mode:'full',expectedPrice:Math.round(price*100)}};
  return markArrivalWithPayment(req,res);
});
// Separate endpoint so a cached or older server cannot silently ignore the payment.
router.post('/:id/arrived-with-payment', ownerOnly, markArrivalWithPayment);
router.get("/available/:date", getAvailableSlots);
router.post('/waitlist', waitlist.join);
router.get('/waitlist', waitlist.list);
router.delete('/waitlist/:id', waitlist.remove);
const queue = require('../services/queue');
router.get('/waitlist/offers',queue.offers);
router.post('/waitlist/:id/assign',ownerOnly,queue.assign);
router.post('/waitlist/:id/offer',ownerOnly,queue.offer);
router.post('/waitlist/:id/respond',queue.respond);
router.put('/:id/one-off-reminder',ownerOnly,queue.reminder);

router.get("/", getAllAppointments);
router.post("/:id/change-request", createChangeRequest);
router.put("/:id/change-request", ownerOnly, resolveChangeRequest);
router.get("/:id", getAppointment);
router.put("/:id", updateAppointment);
router.delete("/:id", ownerOnly, deleteAppointment);

module.exports = router;
