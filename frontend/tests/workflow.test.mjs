import test from 'node:test';
import assert from 'node:assert/strict';
import {needsImageOCR,mergeOCR} from '../dist/pdf.mjs';
import {extract,decide,initialOrders,activeReservation,openHold,reserved} from '../dist/engine.mjs';
import {state,record,manageRun,importOrders,closeRun,correctRun,importReceipts} from '../dist/db.mjs';
const lines=(item='Artwork preparation',extra=[],amount='5500')=>['Vendor: Northline Studio','Invoice number: QA-77','Invoice date: 30 Nov 2026','PO: PO-2201','Description Qty Price Amount',item+' 1 5500 5500',...extra,'Total due: INR '+amount].map(text=>({text,page:1}));
test('mixed raster body and explicit per-rate tax bases',()=>{
 assert.equal(needsImageOCR([{text:'Vendor letterhead with enough selectable characters'}],true),true);
 const a=extract(lines(undefined,['GST (5%) on 2000 100','GST (10%) on 3500 350'],'5950'),initialOrders);
 assert.equal(decide(a,initialOrders,[]).status,'ready');
});
test('revisions, attribution, posting, reimport and booked identity',async()=>{
 globalThis.sessionStorage={getItem:()=> 'demo'};
 let ledger={orders:structuredClone(initialOrders),runs:[],revision:'1'};
 globalThis.fetch=async(url,options)=>{
   if(url.includes('/files/'))return new Response('%PDF-qa');
   if(options.method==='PUT'){const d=JSON.parse(options.body);assert.equal(d.revision,ledger.revision);ledger={...d,revision:String(+d.revision+1)}}
   return Response.json(ledger);
 };
 const submit=item=>record(extract(lines(item),initialOrders),{started:performance.now(),trace:[]},new Blob(['%PDF-qa']));
 const hold=await submit('Chair');await manageRun(hold.id,'assign','Rewant','Procurement','2026-12-03');
 const repeat=await submit('Chair');assert.equal(repeat.parentId,hold.id);assert.equal(repeat.assignment.owner,'Procurement');
 const clean=await submit('Artwork preparation');assert.equal(clean.parentId,repeat.id);assert.equal(clean.status,'ready');
 let d=await state();assert.equal(d.runs.filter(r=>openHold(r,d.runs)).length,0);
 const po=d.orders.find(p=>p.id==='PO-2201'),amount=clean.fields.total.value;
 await assert.rejects(importOrders([{...po,committed:po.committed+amount}]),/Reconcile/);
 const available=po.limit-po.committed-reserved(po,d.runs);await manageRun(clean.id,'book','Rewant',null,null,'GL-22');await manageRun(clean.id,'book','Rewant',null,null,'GL-22');
 d=await state();const updated=d.orders.find(p=>p.id===po.id);assert.equal(updated.limit-updated.committed-reserved(updated,d.runs),available);assert.equal(d.runs.filter(activeReservation).length,0);
 await importOrders([updated]);assert.equal((await submit('Artwork preparation')).status,'duplicate');
 const changed=await submit('Chair');assert.equal(changed.status,'review');assert.equal(changed.priorId,clean.id);assert.ok(changed.differences.length);
 await closeRun(changed.id,'Vendor withdrew revision','Analyst');assert.equal((await state()).runs.find(r=>r.id===changed.id).closed.actor,'Analyst');
 const sourceLines=lines().filter(line=>!line.text.startsWith("Invoice date")).map(line=>({...line}));
 const missing=await record(extract(sourceLines,initialOrders),{started:performance.now(),trace:[],fileName:"held.pdf"},new Blob(["%PDF-qa"]));
 const corrected=await correctRun(missing.id,{lines:sourceLines,pages:1,ocrPages:[],issues:[]},{actor:"Reviewer",field:"date",value:"30 Nov 2026",page:1,quote:"30 Nov 2026",note:"Date is visible on page."});
 assert.equal(corrected.parentId,missing.id);assert.equal(corrected.fields.date.manual,true);
 assert.equal(corrected.status,"duplicate");
 const csv="po_id,receipt_reference,description,received_quantity\nPO-2204,EXTRA,Letterhead pack,4";
 assert.equal(await importReceipts(csv,"Receiving clerk"),1);assert.equal(await importReceipts(csv,"Receiving clerk"),0);
 assert.equal((await state()).orders.find(o=>o.id==="PO-2204").receipts.length,2);
});

test("horizontal labels respect adjacent buyer columns and supplier evidence",()=>{
 const cell=(text,x,y,w=.12)=>({text,x,y,w,h:.01,page:1});
 const cells=[
  cell("Seller: Northline Studio",.08,.10,.27),
  cell("Invoice Number:",.08,.20),
  cell("TEST-741 CONSIGNEE / BUYER:",.34,.20,.28),
  cell("Atlas Paperworks",.60,.22),
  cell("Invoice Date:",.08,.28),cell("01 Dec 2026",.34,.28),
  cell("PO Reference:",.08,.33),cell("PO-2201",.34,.33),
  cell("Net Payable Total",.08,.70),cell("INR 5,500.00",.34,.70)
 ];
 const f=extract(cells,initialOrders).fields;
 assert.equal(f.invoice.value,"TEST-741");assert.equal(f.total.value,550000);
 assert.equal(f.vendor.value,"Northline Studio");
 assert.equal(extract([cell("Bill to:",.1,.1),cell("Atlas Paperworks",.1,.13)],initialOrders).fields.vendor,undefined);
});

test("meaningful leading numbers survive; expressly labelled serials are removed",()=>{
 const noSerial=extract(lines("12 Port Switch"),initialOrders);
 const serial=extract(lines("1 12 Port Switch").map(l=>l.text.startsWith("Description")?{...l,text:"# "+l.text}:l),initialOrders);
 assert.equal(noSerial.arithmetic.items[0].description,"12 Port Switch");
 assert.equal(serial.arithmetic.items[0].description,"12 Port Switch");
});

test("receipt shortfall and rounding apply independently of PO prices and balance",()=>{
 const order=initialOrders.find(o=>o.id==="PO-2204");
 const rows=['Vendor: Atlas Paperworks','Invoice Number: EX-10','Date: 01 Dec 2026','PO Reference: PO-2204','Description Qty Unit Price Amount','Letterhead pack 10 4000 40000','Total due: INR 40000'].map(text=>({text,page:1}));
 const r=extract(rows,[order]);assert.match(decide(r,[order],[]).reason,/received and unbilled.*4 units/);
 const po={...order,receipts:[...order.receipts,{reference:"NEW",description:"Letterhead pack",qty:4000}]};
 assert.equal(decide(r,[po],[]).status,"ready");
 const cents=extract(rows.with(-1,{text:"Total due: INR 40000.50",page:1}),[po]);
 const allowed={...po,roundingPaise:50};assert.equal(decide(cents,[allowed],[]).policySnapshot.roundingApplied,50);
 assert.equal(decide(cents,[{...allowed,limit:4000000}],[]).status,"review");
});

test("GSTIN shape and checksum are advisory",async()=>{
 const {validGSTIN,inspectGST}=await import('../dist/policy.mjs');
 assert.equal(validGSTIN("27AAPFU0939F1ZV"),true);
 assert.equal(validGSTIN("27AAPFU0939F1ZA"),false);
 assert.equal(inspectGST([{text:"Buyer GSTIN: 27AAPFU0939F1ZA",page:1}])[0].valid,false);
});
test("mergeOCR suppresses padded center-overlap OCR tokens and preserves distant OCR tokens",()=>{
 const vec=[{text:"Invoice No:",page:1,x:0.10,y:0.20,w:0.12,h:0.012}];
 const dupCenter={text:"Invo1ce",page:1,x:0.14,y:0.197,w:0.04,h:0.004};
 const dupPad={text:"No",page:1,x:0.222,y:0.202,w:0.01,h:0.008};
 const real={text:"DPF-2601",page:1,x:0.35,y:0.20,w:0.09,h:0.012};
 const merged=mergeOCR(vec,[dupCenter,dupPad,real]);
 assert.deepEqual(merged.map(l=>l.text),["Invoice No:","DPF-2601"]);
});
test("reconcile handles distorted headers, sequential indices, wrapped descriptions, and product numbers",()=>{
 const distorted=extract([
  {text:"Vendor: Northline Studio",page:1,y:0.10,x:0.1},
  {text:"Invoice number: QA-88",page:1,y:0.13,x:0.1},
  {text:"Invoice date: 30 Nov 2026",page:1,y:0.16,x:0.1},
  {text:"PO: PO-2201",page:1,y:0.19,x:0.1},
  {text:"Partlculars | Oty | Rate | Amt",page:1,y:0.35,x:0.1},
  {text:"1 | Product illustration 2 6500 13000",page:1,y:0.40,x:0.1},
  {text:"2 | Artwork",page:1,y:0.44,x:0.1},
  {text:"preparation 1 5500 5500",page:1,y:0.455,x:0.1},
  {text:"Total due: INR 18500",page:1,y:0.60,x:0.1}
 ],initialOrders);
 assert.deepEqual(distorted.arithmetic.items.map(i=>i.description),["Product illustration","Artwork preparation"]);
 assert.equal(decide(distorted,initialOrders,[]).status,"ready");
 const wrappedPost=extract([
  {text:"Description Qty Price Amount",page:1,y:0.35,x:0.1},
  {text:"1 Heavy duty corrugated 2 1000 2000",page:1,y:0.40,x:0.1},
  {text:"shipping carton",page:1,y:0.414,x:0.1},
  {text:"2 12 Port Switch 1 5000 5000",page:1,y:0.45,x:0.1},
  {text:"Total due: INR 7000",page:1,y:0.60,x:0.1}
 ],initialOrders);
 assert.deepEqual(wrappedPost.arithmetic.items.map(i=>i.description),["Heavy duty corrugated shipping carton","12 Port Switch"]);
 const genuine=extract([
  {text:"Description Qty Price Amount",page:1,y:0.35,x:0.1},
  {text:"12 Port Switch 1 5000 5000",page:1,y:0.40,x:0.1},
  {text:"24 Port Switch 1 8000 8000",page:1,y:0.44,x:0.1},
  {text:"Total due: INR 13000",page:1,y:0.60,x:0.1}
 ],initialOrders);
 assert.deepEqual(genuine.arithmetic.items.map(i=>i.description),["12 Port Switch","24 Port Switch"]);
});
