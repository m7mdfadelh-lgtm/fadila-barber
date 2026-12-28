const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const User=require('../models/User');
const Appointment=require('../models/Appointment');
const Waitlist=require('../models/WaitlistEntry');
const {Ledger}=require('../services/ledger');
const auth=require('../controllers/authController');
const id='660000000000000000000001';
const phone='0500000000';
const initial={_id:id,name:'اسم قديم',phone,username:'unchanged',ownerNotes:'notes',password:'stored-password',role:'customer',active:true,stamps:6};

function fixture(t){
  const user=User.hydrate(initial), writes=[], session={};
  t.mock.method(User,'findOne',async filter=>{
    assert.deepEqual(filter,{_id:id,role:'customer'});
    return user;
  });
  const transaction=t.mock.method(User.db,'transaction',async fn=>fn(session));
  const save=t.mock.method(user,'save',async opts=>{
    if(user.isModified('name')||user.isModified('phone'))assert.equal(opts.session,session);
  });
  for(const [collection,method] of [[Appointment,'updateMany'],[Waitlist,'updateMany'],[Ledger,'updateOne']]){
    t.mock.method(collection,method,async (filter,update,options)=>{
      assert.equal(options.session,session);
      writes.push([collection.modelName,JSON.parse(JSON.stringify(filter)),update]);
    });
  }
  async function update(body){
    const res={code:200,status(n){this.code=n;return this},json(data){this.data=data}};
    await auth.updateCustomer({params:{id},body},res);
    return res;
  }
  return {user,transaction,save,update,writes};
}

test('rename updates only the selected account and its labels in one transaction',async t=>{
  const {user,transaction,save,update,writes}=fixture(t);
  const name="מוחמד ג׳מאל أبو عليّ";
  const result=await update({name:'  '+name+' ',role:'owner',stamps:0,active:false});
  assert.equal(result.code,200);
  assert.equal(result.data.user.name,name);
  assert.equal(result.data.user.password,undefined);
  assert.equal(transaction.mock.callCount(),1);
  assert.equal(save.mock.callCount(),1);
  assert.deepEqual(user.modifiedPaths(),['name']);
  for(const key of ['username','phone','password','role','stamps','ownerNotes','active'])assert.equal(user[key],initial[key]);
  assert.deepEqual(writes,[
    ['Appointment',{customer:id},{$set:{customerName:name}}],
    ['WaitlistEntry',{customer:id},{$set:{customerName:name}}],
    ['DebtLedger',{_id:id},{$set:{name}}]
  ]);
});

test('invalid names never save the profile or related fields',async t=>{
  const {save,transaction,writes,update}=fixture(t);
  for(const name of [' ','س','a'.repeat(51),null,['name'],{},'123','<tag>','---']){
    assert.equal((await update({name,ownerNotes:'changed'})).code,400);
  }
  assert.equal(save.mock.callCount(),0);
  assert.equal(transaction.mock.callCount(),0);
  assert.deepEqual(writes,[]);
});

test('renaming and changing phone together updates both labels while notes alone do not',async t=>{
  const {user,update,writes}=fixture(t);
  assert.equal((await update({ownerNotes:'new note'})).code,200);
  assert.equal(user.ownerNotes,'new note');
  assert.equal(writes.length,0);
  t.mock.method(User,'init',async()=>{});
  t.mock.method(User,'exists',async()=>false);
  const name='علي حسن',newPhone='0501111111';
  assert.equal((await update({name,phone:newPhone})).code,200);
  assert.deepEqual(writes[0][2],{$set:{customerName:name,customerPhone:newPhone}});
  assert.deepEqual(writes[2][2],{$set:{name,phone:newPhone}});
});

test('failure to update a related record aborts the transaction without reporting success',async t=>{
  const {update,transaction}=fixture(t);
  Ledger.updateOne.mock.mockImplementation(async()=>{throw Error('db failure')});
  const result=await update({name:'اسماعيل علي'});
  assert.equal(result.data.success,false);
  await assert.rejects(transaction.mock.calls[0].result,/db failure/);
});

const frontend=path.resolve(__dirname,'../../frontend');
test('owner saves a name alone and retains the selected record when the old search stops matching',
  {skip:!fs.existsSync(frontend)},async()=>{
    const dashboard=fs.readFileSync(path.join(frontend,'dashboard.js'),'utf8');
    const inputs={},get=key=>inputs[key]??={value:'',textContent:'',innerHTML:'',focus(){}};
    const request=[],original={...initial,id},namesake={...initial,id:'other'};
    const context=vm.createContext({$:get,customers:[original,namesake],appointments:[{customer:id,customerName:initial.name},{customer:'other',customerName:initial.name,customerPhone:phone}],
      Debts:{profile:()=>'',render(){}},renderCustomerSelectors(){},renderAppointments(){},decorateAllAppointmentDates(){},renderOwnerOverview(){},statusLabel:()=>'',
      api:async(url,options)=>{
        request.push([url,JSON.parse(options.body)]);
        return {user:{id,name:'اسم جديد',phone}};
      }});
    function run(start,end){
      const i=dashboard.indexOf(start),j=dashboard.indexOf(end,i+1);
      assert.ok(i>=0&&j>i);
      vm.runInContext(dashboard.slice(i,j),context);
    }
    run('const safe=', 'async function loadCustomers');
    run('function customerMatches(', 'function renderCustomerSelectors');
    run('function renderCustomersManagement()', "document.addEventListener('input'");
    get('manageCustomerSelect').value=id;
    get('manageCustomerSearch').value='قديم';
    context.renderCustomersManagement();
    assert.match(get('customersManagement').innerHTML,/الاسم الكامل<input[^>]+value="اسم قديم"/);
    for(const [key,value] of [['name','  '],['phone',phone],['username',initial.username],['owner-notes',initial.ownerNotes]]){
      get('customer-'+key+'-'+id).value=value;
    }
    await context.updateCustomerDetails(id);
    assert.equal(request.length,0);
    get('customer-name-'+id).value=' اسم جديد ';
    await context.updateCustomerDetails(id);
    assert.deepEqual(request,[['/auth/customers/'+id,{name:'اسم جديد'}]]);
    assert.equal(get('manageCustomerSelect').value,id);
    assert.equal(get('manageCustomerSearch').value,'اسم جديد');
    assert.match(get('customersManagement').innerHTML,/value="اسم جديد"/);
    assert.equal(context.appointments[0].customerName,'اسم جديد');
    assert.equal(context.appointments[1].customerName,initial.name);
    assert.equal(get('manageCustomerMessage').className,'message success');
  });

test('refreshing the customer greeting preserves a custom public feedback signature',
  {skip:!fs.existsSync(frontend)},async()=>{
    const app=fs.readFileSync(path.join(frontend,'app.js'),'utf8');
    const fields={feedbackName:{value:'توقيعي'},welcome:{},customerDrawerName:{},customerDrawerPhone:{}};
    const context=vm.createContext({el:key=>fields[key],currentUser:{id,name:initial.name},sessionUser:null,
      api:async route=>{assert.equal(route,'/auth/me');return {user:{id,name:'إبراهيم عمر',phone}}}});
    vm.runInContext(app.slice(app.indexOf('function displayCustomerIdentity('),app.indexOf('async function showCustomer(')),context);
    await context.refreshCustomerIdentity();
    assert.equal(fields.welcome.textContent,'مرحباً إبراهيم عمر');
    assert.equal(fields.customerDrawerName.textContent,'إبراهيم عمر');
    assert.equal(fields.feedbackName.value,'توقيعي');
  });
