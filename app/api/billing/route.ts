import {requireAdmin,audit} from '@/lib/auth';
import {readSnapshot,json,apiError,PublicError} from '@/lib/db';
import {billingSources,billingList,billingDetail,billingEarnings,invoiceSnapshot,type BillingResource} from '@/lib/internal-billing';
import {renderBillingInvoice} from '@/lib/billing-invoice-pdf';
import {toCsv} from '@/lib/filters';
import type {BillingInvoice} from '@/lib/billing-invoices';
export const dynamic='force-dynamic';export const runtime='nodejs';
export async function GET(request:Request){try{const admin=await requireAdmin(),p=new URL(request.url).searchParams,view=p.get('view')||'list';if(view==='earnings')return json(await readSnapshot(q=>billingEarnings(q,p)));const resource=p.get('resource')||'organisations';if(!Object.hasOwn(billingSources,resource))throw new PublicError('Unknown billing report.',404);const key=resource as BillingResource,id=p.get('id')||'';if(['detail','pdf'].includes(view)&&(!id||id.length>200))throw new PublicError('Choose a valid record.',400);
 if(view==='pdf'){const snapshot=await readSnapshot(q=>invoiceSnapshot(q,id,p));const bytes=await renderBillingInvoice(snapshot as BillingInvoice);await audit(admin.userId,'admin.invoice_download',{id});return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${String((snapshot as BillingInvoice).invoiceNumber).replace(/[^a-zA-Z0-9_-]/g,'-')}.pdf"`,'Cache-Control':'no-store, private',Vary:'Cookie'}});}
 if(view==='detail'){const data=await readSnapshot(q=>billingDetail(q,key,id,p));await audit(admin.userId,'admin.billing_record_view',{resource,id});return json(data);}
 if(!['list','export'].includes(view))throw new PublicError('Unknown billing view.',404);const data=await readSnapshot(q=>billingList(q,key,p));if(view==='export'){await audit(admin.userId,'admin.billing_csv_export',{resource,rows:data.rows.length});return new Response(toCsv(data.rows,Object.keys(data.rows[0]||{id:''})),{headers:{'Content-Type':'text/csv;charset=utf-8','Content-Disposition':`attachment; filename="horizon-${resource}-minor-units.csv"`,'Cache-Control':'no-store, private',Vary:'Cookie'}});}return json(data);
 }catch(error){return apiError(error);}}
