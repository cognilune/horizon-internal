// @ts-nocheck

const source='https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
const fallback={date:'2026-12-04',rates:{INR:1,USD:100.427/1.0801,GBP:100.427/.83413,AUD:100.427/1.6444,CAD:100.427/1.5412},source};
let cached=fallback,expires=0,pending;
async function exchangeRates(){
 if(Date.now()<expires)return cached;
 pending||=(async()=>{try{const response=await fetch(source,{signal:AbortSignal.timeout(5000)});if(!response.ok)throw Error('FX unavailable');const xml=await response.text(),date=xml.match(/Cube time=['"]([0-9-]+)['"]/)?.[1],eur=Object.fromEntries([...xml.matchAll(/currency=['"]([A-Z]{3})['"] rate=['"]([0-9.]+)['"]/g)].map(m=>[m[1],Number(m[2])]));if(!date||!['INR','USD','GBP','AUD','CAD'].every(c=>Number.isFinite(eur[c])&&eur[c]>0)||date<cached.date)throw Error('Invalid FX response');cached={date,source,rates:Object.fromEntries(Object.keys(fallback.rates).map(c=>[c,eur.INR/eur[c]]))};}catch{}expires=Date.now()+6*3600000;return cached;})().finally(()=>pending=null);
 return pending;
}
function earnings(records,fx,now=new Date()){
 const end=+now,month=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1),today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()),week=today-((now.getUTCDay()+6)%7)*86400000;
 const distinct=new Map();let excluded=0;
 for(const r of records){const date=Date.parse(r.createdAt);if(!r.verified||r.mode!=='live'||!r.paymentId||!Number.isSafeInteger(r.amountMinor)||r.amountMinor<=0||!Object.hasOwn(fallback.rates,r.currency)||!Number.isFinite(date)||date>end){excluded++;continue;}const key=(r.merchant||'razorpay')+':'+r.paymentId;if(!distinct.has(key)||distinct.get(key).baseMinor==null&&r.baseMinor!=null)distinct.set(key,r);}
 const periods=[['total','All time',0],['week','This week',week],['month','This month',month]].map(([key,label,start])=>{
  const rows=Object.keys(fallback.rates).map(currency=>({currency,count:0,grossMinor:0,baseMinor:0,processingMinor:0,taxMinor:0,missingBreakdown:0}));
  for(const r of distinct.values()){if(Date.parse(r.createdAt)<start)continue;const row=rows.find(x=>x.currency===r.currency);row.count++;row.grossMinor+=r.amountMinor;if([r.baseMinor,r.processingMinor,r.taxMinor].every(n=>Number.isSafeInteger(n)&&n>=0)&&r.baseMinor+r.processingMinor+r.taxMinor===r.amountMinor){row.baseMinor+=r.baseMinor;row.processingMinor+=r.processingMinor;row.taxMinor+=r.taxMinor;}else row.missingBreakdown++;}
  const converted={grossMinor:0,baseMinor:0,missingBreakdown:rows.reduce((n,r)=>n+r.missingBreakdown,0)};for(const r of rows){const rate=fx.rates[r.currency];if(!Number.isFinite(rate)||rate<=0)throw Error('Reporting rate unavailable');converted.grossMinor+=Math.round(r.grossMinor*rate);converted.baseMinor+=Math.round(r.baseMinor*rate);}return {key,label,start:new Date(start).toISOString(),end:now.toISOString(),rows,inr:converted};
 });
 return {generatedAt:now.toISOString(),timezone:'UTC',mode:'live',periods,excluded,fx:{...fx,stale:end-Date.parse(fx.date)>7*86400000},definitions:['Live paid receipts only; test payments, grants, unverified records and refunded records are excluded.','Base receipts exclude GST and processing recovery. Wallet purchases are cash receipts, not recognised profit.','All currencies use the displayed ECB reporting-date rate for the INR estimate; this is not historical FX or actual Razorpay settlement.','Weeks start Monday UTC. Missing historical breakdowns are counted and excluded from base totals.']};
}
export {earnings,exchangeRates};
