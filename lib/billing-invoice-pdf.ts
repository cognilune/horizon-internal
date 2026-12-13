import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { BillingInvoice } from "./billing-invoices";

export async function renderBillingInvoice(invoice: BillingInvoice) {
  const document = await PDFDocument.create(); document.registerFontkit(fontkit);
  document.setTitle(invoice.invoiceNumber); document.setAuthor("Cognilune Technologies");
  const root = path.join(process.cwd(), "public");
  const [regular, strong, devanagari, logo] = await Promise.all([
    document.embedFont(await readFile(path.join(root,"billing-fonts/NotoSans-Regular.woff")), { subset: true }),
    document.embedFont(await readFile(path.join(root,"billing-fonts/NotoSans-Semibold.woff")), { subset: true }),
    document.embedFont(await readFile(path.join(root,"billing-fonts/NotoSans-Devanagari.woff")), { subset: true }),
    document.embedPng(await readFile(path.join(root,"horizon-orbit-logo-transparent.png"))),
  ]);
  const ink = rgb(.16,.13,.17), muted = rgb(.43,.39,.44), accent = rgb(.66,.21,.36), line = rgb(.9,.86,.89), tint = rgb(1,.95,.97);
  let page: PDFPage = document.addPage([595.28,841.89]), y = 44;
  const fontFor = (character: string, bold: boolean) => /[\u0900-\u097f]/u.test(character) ? devanagari : bold ? strong : regular;
  function runs(text: string, bold: boolean): Array<{ text: string; font: PDFFont }> {
    const result: Array<{ text: string; font: PDFFont }> = [];
    for(const character of text){const font=fontFor(character,bold),last=result.at(-1);if(last?.font===font)last.text+=character;else result.push({text:character,font});}
    return result;
  }
  const width = (text: string, size: number, bold: boolean) => runs(text,bold).reduce((sum,run)=>sum+run.font.widthOfTextAtSize(run.text,size),0);
  function draw(text: string, x: number, top: number, size: number, bold: boolean, color=ink){
    for(const run of runs(text,bold)){page.drawText(run.text,{x,y:841.89-top-size,size,font:run.font,color});x+=run.font.widthOfTextAtSize(run.text,size);}
  }
  function footer(){page.drawLine({start:{x:44,y:64},end:{x:551,y:64},color:line,thickness:.6});draw("Cognilune Technologies",44,790,8,false,muted);draw("horizon.cognilune.com",420,790,8,false,muted);}
  function room(height:number){if(y+height>750){footer();page=document.addPage([595.28,841.89]);draw(`${invoice.invoiceNumber} · continued`,44,40,10,true);y=75;}}
  function text(value: string, x:number, top:number, maxWidth:number,size=10,bold=false,color=ink){
    const words=value.replace(/[\x00-\x1f\x7f]/g," ").split(/\s+/);let current="",offset=0;
    for(const word of words){const candidate=current?current+" "+word:word;if(width(candidate,size,bold)<=maxWidth){current=candidate;continue;}if(current){draw(current,x,top+offset,size,bold,color);offset+=size+5;current="";}for(const character of word){if(current&&width(current+character,size,bold)>maxWidth){draw(current,x,top+offset,size,bold,color);offset+=size+5;current=character;}else current+=character;}}
    if(current)draw(current,x,top+offset,size,bold,color);
    return top+offset+size+5;
  }
  const q=invoice.quote,money=(minor:number)=>`${q.currency} ${(minor/100).toFixed(2)}`;
  const logoSize=logo.scaleToFit(52,52);
  page.drawImage(logo,{x:43,y:841.89-47-logoSize.height,...logoSize});draw("Horizon",109,44,25,true,accent);draw("by Cognilune",110,78,9,false,muted);
  const title=invoice.mode==="test"?"TEST INVOICE":"TAX INVOICE";draw(title,551-width(title,11,true),47,11,true);
  draw(invoice.invoiceNumber,551-width(invoice.invoiceNumber,9,false),72,9,false);
  const date=new Date(invoice.issuedAt).toLocaleDateString("en-GB",{timeZone:"Asia/Kolkata"});draw(date,551-width(date,9,false),92,9,false,muted);
  page.drawLine({start:{x:44,y:720},end:{x:551,y:720},color:line,thickness:.6});
  draw("FROM",44,142,8,true,muted);draw("BILL TO",310,142,8,true,muted);
  let left=text(q.seller.name,44,163,235,11,true);left=text(q.seller.address,44,left+5,235,9,false,muted);left=text(`GSTIN ${q.seller.gstin}`,44,left+5,235,9);
  let right=text(q.buyer.companyName,310,163,241,11,true);
  for(const value of [q.buyer.address,`${q.buyer.city}, ${q.buyer.postalCode}, ${q.buyer.country}`,q.buyer.gstin?`GSTIN ${q.buyer.gstin}`:""])if(value)right=text(value,310,right+5,241,9,false,muted);
  y=Math.max(left,right)+28;room(65);page.drawRectangle({x:44,y:841.89-y-30,width:507,height:30,color:tint});draw("DESCRIPTION",56,y+9,8,true,accent);draw("AMOUNT",490,y+9,8,true,accent);y+=43;
  const description=q.purchase.kind==="topup"?`${q.purchase.credits} Horizon credits`:`Horizon ${q.purchase.plan==="lite"?"Starter":q.purchase.plan==="starter"?"Plus":"Pro"} · ${q.purchase.interval==="yearly"?"yearly prepaid":"monthly subscription"}`;
  draw(description,56,y,10,true);const base=money(q.baseMinor);draw(base,539-width(base,10,true),y,10,true);y+=28;draw(`SAC ${q.seller.sac}`,56,y,8,false,muted);y+=28;
  const rows:Array<[string,number]>=[["Processing charge",q.processingMinor],...(q.treatment==="cgst_sgst"?[["CGST (9%)",q.cgstMinor],["SGST (9%)",q.sgstMinor]] as Array<[string,number]>:q.treatment==="igst"?[["IGST (18%)",q.igstMinor]] as Array<[string,number]>:[["IGST (0%)",0]] as Array<[string,number]>)];
  for(const[label,value]of rows){room(28);draw(label,56,y,9,false,muted);const amount=money(value);draw(amount,539-width(amount,9,false),y,9,false);y+=27;}
  room(100);page.drawRectangle({x:44,y:841.89-y-48,width:507,height:48,color:tint});draw("Total paid",58,y+16,11,true,accent);const total=money(q.totalMinor);draw(total,537-width(total,16,true),y+12,16,true,accent);y+=72;
  for(const note of [`Payment reference: ${invoice.paymentId}`,`Place of supply: ${q.buyer.country}${q.buyer.stateCode?` / state ${q.buyer.stateCode}`:""}`,q.treatment==="verified_export"?`Supply meant for export under Letter of Undertaking without payment of integrated tax. LUT: ${q.lutReference}`:""]){if(note){room(45);y=text(note,44,y,507,8,false,muted)+9;}}
  if(q.testFixture){room(40);y=text("TEST ONLY: simulated export eligibility, not evidence of an actual export.",44,y,507,8,false,muted)+9;}
  footer();return Buffer.from(await document.save());
}
