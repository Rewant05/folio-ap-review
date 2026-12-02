import test from "node:test";
import assert from "node:assert/strict";
import {initialOrders,extract,decide,parseOrders,fromDecimal,reserved,csvHeader} from "../dist/engine.mjs";
const invoice=(entries)=>entries.map(text=>({text,page:1,x:0.1,y:0.2,w:0.6,h:0.04}));
const base=["Vendor: Orbis Supply Co","Invoice number: OR-7791","Invoice date: 30 Nov 2026","Purchase order: PO-2202","Total due: INR 42,000.00"];
const evaluate=(rows,runs=[])=>{const parsed=extract(invoice(rows),initialOrders);return {...decide(parsed,initialOrders,runs),fields:parsed.fields}};
test("prior commitments hold a split invoice and preserve opening evidence",()=>{
  const result=evaluate(base);assert.equal(result.status,"review");assert.equal(result.balance.after,-700000);
  assert.equal(result.po.openingInvoices.reduce((n,v)=>n+v.amount,0),6500000);
});
test("ready reserves once and vendor plus number deduplicates a re-upload",()=>{
  const rows=[...base.slice(0,4),"Item Qty Price Amount","Ergonomic task chair 4 8500 34000","Monitor arm 0.5 2000 1000","Total due: INR 35,000.00"];
  const first={...evaluate(rows),id:"original"};assert.equal(first.status,"ready");
  const copy=evaluate(rows,[first]);assert.equal(copy.status,"duplicate");assert.equal(copy.priorId,"original");
  assert.equal(reserved(initialOrders[1],[first,copy]),3500000);
});
test("recognizes a duplicate from the opening ledger",()=>{
  const r=evaluate(base.with(1,"Invoice number: OR-7532").with(4,"Total due: INR 40,000.00"));assert.equal(r.status,"duplicate");assert.equal(r.priorSource.number,"OR-7532");
});
test("ambiguous reference, wrong vendor, currency, date, and missing total require review",()=>{
  for(const rows of [base.with(0,"Vendor: Another Company"),base.with(4,"Total due: USD 100.00"),base.with(2,"Invoice date: 31/02/2026"),base.slice(0,-1),base.with(3,"Purchase order: PO-0001"),[...base,"Invoice number: OR-9000"]])assert.equal(evaluate(rows).status,"review");
  const ambiguous=evaluate(base.filter((_,i)=>i!==3).with(0,"Vendor: Northline Studio"));assert.deepEqual(ambiguous.candidates,["PO-2201","PO-2203"]);
});
test("amounts and imports reject malformed money and duplicate PO keys",()=>{
  assert.equal(fromDecimal("1,00,000.90"),10000090);assert.equal(fromDecimal("4,00,00"),null);
  const row='PO-9000,"Baker, Inc.",USD,5500.55,100.10';
  assert.equal(parseOrders(csvHeader+"\r\n"+row)[0].committed,10010);
  assert.throws(()=>parseOrders(csvHeader+"\n"+row+"\n"+row));
  assert.throws(()=>parseOrders(csvHeader+'\nPO-9,T,INR,1,2'));
});
test("an analyst can link an ambiguous order while live balance and duplicate checks still apply",()=>{
  const rows=["Vendor: Northline Studio","Invoice number: NS-1080","Invoice date: 30 Nov 2026","Description Qty Price Amount","Catalogue layout 1 6500 6500","Print-ready export 2 1500 3000","Total due: INR 9,500.00"];
  const parsed=extract(invoice(rows),initialOrders);
  const first=decide(parsed,initialOrders,[]);
  assert.equal(first.status,"review");
  assert.equal(first.po,null);
  const ready=decide(parsed,initialOrders,[],"PO-2203");
  assert.equal(ready.status,"ready");
  assert.equal(ready.po.id,"PO-2203");
  assert.equal(parsed.fields.po,undefined);
  assert.throws(()=>decide(parsed,initialOrders,[],"PO-2202"));
  const smaller=initialOrders.map(po=>po.id==="PO-2203"?{...po,limit:po.committed+500000}:po);
  assert.equal(decide(parsed,smaller,[],"PO-2203").status,"review");
  assert.equal(decide(parsed,initialOrders,[{...ready,fields:parsed.fields,id:"first"}],"PO-2203").status,"duplicate");
});
test("a contradictory currency declaration goes to review",()=>{
  const result=evaluate([...base.with(4,"Total due: INR 100.00"),"Currency: USD"]);
  assert.equal(result.status,"review");
  assert.ok(result.issues.includes("The stated currency conflicts with the payable total."));
});

test('releasing a reservation restores quantity and amount, and allows the corrected invoice',()=>{
 const rows=["Vendor: Northline Studio","Invoice number: QA-7","Invoice date: 30 Nov 2026","PO: PO-2201","Description Qty Price Amount","Artwork preparation 3 5500 16500","Total due: INR 16500"];
 const first={...evaluate(rows),id:"r1"};assert.equal(first.status,"ready");
 const next=rows.with(1,"Invoice number: QA-8");
 assert.match(evaluate(next,[first]).issues.join(" "),/remaining ordered quantity/);
 const released={...first,release:{note:"Vendor withdrew the bill",time:1}};
 assert.equal(reserved(initialOrders[0],[released]),0);assert.equal(evaluate(next,[released]).status,"ready");
 assert.equal(evaluate(rows,[released]).status,"ready");
});
test('printed percentage and signed rounding reconcile independently of grand total',()=>{
 const rows=["Vendor: Northline Studio","Invoice number: QA-9","Invoice date: 30 Nov 2026","PO: PO-2201","Description Qty Price Amount","Artwork preparation 1 5500 5500","Tax (10%) 500","Total due: INR 6000"];
 assert.match(evaluate(rows).issues.join(" "),/stated percentage/);
 assert.equal(evaluate([...rows.slice(0,-2),"Tax (10%) 550","Round-off -0.10","Total due: INR 6049.90"]).status,"ready");
});
test("normalizes whitespace around hyphens in invoice and PO identifiers without backfilling vendor",()=>{
 const inline=extract(invoice(["Invoice Number: DPF - 2601","Invoice Date: 30 Nov 2026","Purchase Order: PO - 4101","Total due: INR 5000"]),initialOrders);
 assert.equal(inline.fields.invoice.value,"DPF-2601");
 assert.equal(inline.fields.po.value,"PO-4101");
 assert.equal(inline.fields.vendor,undefined);
 const fallback=extract(invoice(["Invoice Number: DPF - 2602","Reference PO - 2201 for services","Total due: INR 5000"]),initialOrders);
 assert.equal(fallback.fields.po.value,"PO-2201");
 assert.equal(fallback.fields.vendor,undefined);
 const col=[{text:"Invoice Number:",page:1,x:0.1,y:0.2,w:0.15,h:0.01},{text:"DPF - 2603",page:1,x:0.35,y:0.2,w:0.12,h:0.01}];
 assert.equal(extract(col,initialOrders).fields.invoice.value,"DPF-2603");
});
