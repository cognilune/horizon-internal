// @ts-nocheck
const test=require('node:test'),assert=require('node:assert/strict'),{earnings}=require('../lib/internal-earnings');
test('live earnings deduplicate, respect UTC week/month bounds and separate base from tax and fee recovery',()=>{
 const now=new Date('2026-12-05T12:00:00Z'),fx={date:'2026-12-04',source:'fixture',rates:{INR:1,USD:90,GBP:110,AUD:60,CAD:65}},record={verified:true,mode:'live',paymentId:'p',currency:'USD',amountMinor:1200,baseMinor:1000,processingMinor:100,taxMinor:100,createdAt:'2026-12-01T00:00:00Z'};
 const r=earnings([record,record,{...record,paymentId:'test',mode:'test'},{...record,paymentId:'unverified',verified:false},{...record,paymentId:'future',createdAt:'2027-01-01'},{...record,paymentId:'prior',currency:'INR',createdAt:'2026-11-30T00:00:00Z'},{...record,paymentId:'legacy',createdAt:'2026-11-01',baseMinor:null}],fx,now);
 assert.equal(r.periods[0].rows.find(x=>x.currency==='USD').count,2);assert.equal(r.periods[0].inr.missingBreakdown,1);assert.equal(r.periods[1].start,'2026-11-30T00:00:00.000Z');assert.equal(r.periods[1].inr.grossMinor,109200);assert.equal(r.periods[2].inr.grossMinor,108000);assert.equal(r.periods[2].inr.baseMinor,90000);assert.equal(r.periods[2].rows.find(x=>x.currency==='USD').taxMinor,100);assert.equal(r.excluded,3);assert.equal(r.fx.stale,false);
});
