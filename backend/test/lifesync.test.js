const {test}=require('node:test');
const assert=require('node:assert/strict');
const {daily:{windowFor,summarize}}=require('../routes/debtRoutes');
test('daily receipts exclude debt charges, reversals and November, without identifiers',()=>{
 const e={at:new Date('2026-11-30T22:00Z'),kind:'payment',cents:1000,name:'Private'};
 const entries=[e,{...e,cents:550},{...e,reversedAt:new Date()},{...e,kind:'charge'},{...e,at:new Date(+e.at-1)}];
 assert.deepEqual(summarize(entries),[{date:'2026-12-01',revision:4,cents:1550}]);
});
test('Israel close, midnight catch-up, manual sync and daylight saving',()=>{
 for(const t of ['2026-12-17T21:59Z','2027-07-17T20:59Z']){
 const at=new Date(t);
 assert.match(windowFor(at).cycle,/-close$/);
 assert.equal(+windowFor(new Date(+at+60000)).end,+at+60000);
 assert.equal(+windowFor(new Date(+at-60000),true).end,+at-59999);
 assert.match(windowFor(new Date(+at-60000)).cycle,/-catchup$/);
 }
});
