const { test } = require('node:test');
const assert = require('node:assert/strict');
const User = require('../models/User');
const auth = require('../controllers/authController');
const club = require('../services/club');
const phone = '0501234567', password = '123456';
const data = { name:'محمد فديلة', phone, confirmPhone:'+972501234567', birthDate:'2000-05-11', password, confirmPassword:password, role:'owner', stamps:99 };
async function call(handler, body) {
  const res = { code:200, status(n){this.code=n;return this}, json(obj){this.body=obj} };
  await handler({body}, res);
  return res;
}
test('reject invalid signup fields before writing', async () => {
  for (const bad of [{confirmPhone:'0500000000'},{confirmPassword:'2'},{birthDate:'2024-02-30'},{phone:'bad'},{password:'123',confirmPassword:'123'}])
    assert.equal((await call(auth.register,{...data,...bad})).code,400);
});
test('customer registration reserves phone, ignores roles and rewards, notifies once', async t => {
  let record;
  t.mock.method(User,'init',async()=>{});
  t.mock.method(User,'exists',async()=>!!record);
  t.mock.method(User.collection,'insertOne',async doc=>{
    assert.equal(doc.reservedPhone,phone);
    if(record) throw Object.assign(new Error('duplicate'),{code:11000});
    record=doc;
    return {insertedId:doc._id};
  });
  const notify=t.mock.method(club,'notify',async()=>{});
  const results=await Promise.all([call(auth.register,data),call(auth.register,data)]);
  assert.deepEqual(results.map(r=>r.code).sort(),[201,409]);
  assert.equal(notify.mock.callCount(),1);
  assert.equal(record.role,'customer');
  assert.equal(record.stamps,0);
  assert.notEqual(record.password,password);
  assert.equal((await call(auth.register,data)).code,409);
  const customer=User.hydrate(record);
  t.mock.method(User,'find',({phone:p})=>({limit:()=>p===phone?[customer]:[]}));
  t.mock.method(User,'findOne',async()=>customer);
  assert.equal((await call(auth.login,{phone,password})).code,200);
  assert.equal((await call(auth.login,{username:'old',password})).code,200);
  assert.equal((await call(auth.login,{phone,password:'wrong'})).code,400);
  customer.active=false;
  assert.equal((await call(auth.login,{phone,password})).code,400);
});
