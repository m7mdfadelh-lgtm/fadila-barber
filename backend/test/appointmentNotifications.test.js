const test = require('node:test');
const assert = require('node:assert/strict');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const Settings = require('../models/BusinessSettings');
const push = require('../services/pushService');
const club = require('../services/club');
const {updateAppointment} = require('../controllers/appointmentEditController');

for (const notifyCustomer of [false,true,undefined]) {
  test('save timeline with notifyCustomer='+notifyCustomer,async t=>{
    const appointment = {customer:'member',service:'cut',date:new Date('2026-01-04T10:00:00Z'),
      time:'12:00',price:70,status:'confirmed',rewardIds:[],save:async()=>{}};
    const save=t.mock.method(appointment,'save');
    t.mock.method(Appointment,'findById',async()=>appointment);
    t.mock.method(Appointment,'find',async()=>[]);
    t.mock.method(Service,'findOne',async()=>({duration:30,price:70}));
    t.mock.method(Settings,'findOne',async()=>({workingHours:{sunday:{enabled:true,start:'09:00',end:'18:00'}}}));
    const send=t.mock.method(push,'sendToUser',async()=>({sent:1}));
    const res={json(body){this.body=body},status(code){throw Error(String(code))}};
    await updateAppointment({user:{role:'owner'},params:{id:'test'},body:{time:'12:15',duration:45,notifyCustomer}},res);
    assert.equal(save.mock.callCount(),1);
    assert.equal(appointment.time,'12:15');
    assert.equal(appointment.duration,45);
    assert.equal(send.mock.callCount(),notifyCustomer===false?0:1);
    assert.equal(res.body.pushNotificationSent,notifyCustomer!==false);
  });
}
test('silent completion skips the customer message and retains the owner reward notice',async t=>{
  const send=t.mock.method(push,'sendToUser',async()=>{});
  const owners=t.mock.method(push,'sendToOwners',async()=>{});
  await club.progress({_id:'member',stamps:0,name:'Sample'},1,'test',{target:10,discount:100},{visit:true,notifyCustomer:false});
  assert.equal(send.mock.callCount(),0);
  assert.equal(owners.mock.callCount(),1);
});
