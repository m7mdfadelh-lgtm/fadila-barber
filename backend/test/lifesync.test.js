const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {ledger:{Ledger,record,balance},eventFor}=require('../routes/debtRoutes');
test('only payment, never customer or booking information, crosses the bridge',()=>{
  const actor='0123456789abcdef01234567',account=new Ledger({_id:actor,name:'Private'});
  const now=new Date('2026-12-17T22:05Z');
  const sale={action:'charge',cents:7000,paid:7000,method:3,sale:true,requestId:randomUUID(),version:0};
  record(account,sale,actor,now,{id:'appointment',label:'Private'});
  assert.equal(balance(account),0);
  assert.equal(record(account,sale,actor,now,{id:'appointment'}),false);
  const item=account.entries[1],e=eventFor(item);
  assert.match(e.ref,/^[a-f0-9]{64}$/);
  assert.deepEqual(e,{ref:e.ref,cents:7000,method:3,kind:'sale',date:'2026-12-18',voided:false});
  item.synced=true;
  record(account,{action:'reverse',paymentId:item.id,requestId:randomUUID(),version:0},actor,now);
  assert.equal(item.synced,false);
  assert.deepEqual(eventFor(item),{...e,voided:true});
});
