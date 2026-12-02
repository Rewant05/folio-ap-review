import {baseline} from "./baseline.mjs";
import {reconcile,itemKey,quantity} from "./reconcile.mjs";
import {sharedKey,cloudTransaction} from "./shared.mjs";
import {initialOrders,decide,reserved,norm,canChooseOrder,activeReservation,openHold,fromDecimal,dateOK,validCurrency,extract,readCSV} from "./engine.mjs";
const req=r=>r instanceof Promise?r:new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
let opening;
function openDB(){
  if(opening)return opening;
  opening=new Promise((resolve,reject)=>{
    const request=indexedDB.open("folio-review-v1");
    const fail=()=>{opening=null;reject(Error("Browser storage is unavailable. Allow site storage and reopen the desk."))};
    request.onerror=fail;
    request.onblocked=()=>{opening=null;reject(Error("A previous Folio tab is upgrading storage. Close that tab and reload this desk."))};
    request.onupgradeneeded=()=>{
      const db=request.result,orders=db.createObjectStore("orders",{keyPath:"id"});
      for(const po of initialOrders)orders.add(po);
      db.createObjectStore("runs",{keyPath:"id"});db.createObjectStore("files");
    };
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>{db.close();opening=null};
      // Older installations use the same stores. Populate known order terms as ordinary data.
      const write=db.transaction("orders","readwrite"),cursor=write.objectStore("orders").openCursor();
      cursor.onsuccess=()=>{const entry=cursor.result;if(!entry)return;
        const po=entry.value,seed=initialOrders.find(x=>x.id===po.id&&x.vendor===po.vendor&&x.currency===po.currency&&x.limit===po.limit&&x.committed===po.committed);
        if(seed&&(!po.terms||(seed.requireReceipt&&po.requireReceipt===undefined))){
          const receiptDefaults=po.requireReceipt===undefined&&seed.requireReceipt?{requireReceipt:true,receipts:seed.receipts}:{};
          entry.update({...po,...receiptDefaults,terms:po.terms||seed.terms});
        }
        entry.continue();
      };
      write.oncomplete=()=>resolve(db);write.onabort=()=>{db.close();fail()};
    };
  });
  return opening;
}
async function tx(names,mode,task){
  if(sharedKey())return cloudTransaction(names,mode,task);
  const db=await openDB(),transaction=db.transaction(names,mode);
  const done=new Promise((ok,no)=>{transaction.oncomplete=()=>ok();transaction.onabort=()=>no(transaction.error||Error("Storage transaction cancelled."));transaction.onerror=()=>{}});
  done.catch(()=>{});try{const value=await task(transaction);await done;return value}catch(e){try{transaction.abort()}catch{}throw e}
}
export const state=()=>tx(["orders","runs"],"readonly",async t=>{const [orders,runs]=await Promise.all([req(t.objectStore("orders").getAll()),req(t.objectStore("runs").getAll())]);runs.sort((a,b)=>b.time-a.time);return {orders,runs}});
export const getFile=id=>tx(["files"],"readonly",t=>req(t.objectStore("files").get(id)));
export async function record(parsed,meta,blob){
  return tx(["orders","runs","files"],"readwrite",async t=>{const s=t.objectStore("runs");const [orders,runs]=await Promise.all([req(t.objectStore("orders").getAll()),req(s.getAll())]);
    const result=decide(parsed,orders,runs);result.baseline=baseline(parsed,orders,runs);const run={...meta,...result,fields:parsed.fields,id:crypto.randomUUID(),time:Date.now()};
    const invoice=String(parsed.fields.invoice?.value||"").trim().toLowerCase(),vendor=norm(parsed.fields.vendor?.value);
    if(invoice&&vendor&&run.status!=="duplicate"){
      const previous=runs.filter(r=>openHold(r,runs)&&norm(r.fields.vendor?.value)===vendor&&String(r.fields.invoice?.value||"").trim().toLowerCase()===invoice).sort((a,b)=>b.time-a.time);
      if(previous.length){run.parentId=previous[0].id;run.assignment=previous[0].assignment;run.revision=true;
        for(const older of previous.slice(1))await req(s.put({...older,closed:{time:run.time,note:"Consolidated under revision "+run.id,actor:"Folio"}}));
      }
    }
    const checked=meta.trace.map((step,i)=>i===2?{...step,detail:result.checks[1].text}:i===3?{...step,detail:result.balance?result.checks.find(c=>c.name==="Remaining balance").text:result.reason}:step);
    run.trace=[...checked,{label:"Save decision",detail:result.reason,ms:Math.round(performance.now()-meta.started)}];delete run.started;
    await Promise.all([req(s.add(run)),req(t.objectStore("files").add(blob,run.id))]);return run;
  });
}
export async function importOrders(incoming){return tx(["orders","runs"],"readwrite",async t=>{
  const s=t.objectStore("orders");const [old,runs]=await Promise.all([req(s.getAll()),req(t.objectStore("runs").getAll())]);
  for(const p of incoming){const prev=old.find(o=>o.id===p.id);if(!prev)continue;
    if(prev.currency===p.currency&&norm(prev.vendor)===norm(p.vendor)){
      for(const key of ["terms","receipts","requireReceipt","roundingPaise","policyAudit"])if(prev[key]!==undefined)p[key]=prev[key];
    }else if(prev.receipts?.length)throw Error("Use a new PO ID when changing the vendor or currency for a received order.");
    if(prev.openingInvoices&&prev.committed===p.committed&&prev.currency===p.currency&&norm(prev.vendor)===norm(p.vendor))p.openingInvoices=prev.openingInvoices;
    const booked=reserved(prev,runs);
    if(booked&&prev.committed!==p.committed)throw Error("Reconcile active reservations on "+p.id+" before changing its booked total. Mark posted invoices as booked.");
    if(runs.some(r=>r.booked&&r.po?.id===p.id)&&(p.committed<prev.committed||p.currency!==prev.currency||norm(p.vendor)!==norm(prev.vendor)))throw Error("This import conflicts with recorded bookings on "+p.id+".");
    if(booked&&(norm(prev.vendor)!==norm(p.vendor)||prev.currency!==p.currency))throw Error(p.id+" has reserved invoices. Its vendor and currency must match the existing order.");
    if(p.limit<p.committed+booked)throw Error(p.id+" has existing commitments and reservations above the new limit.");}
  await Promise.all(incoming.map(p=>req(s.put(p))));return incoming.length;
})}

export async function reviewOrder(originalId, orderId, note, actor) {
  actor=reviewer(actor);
  const explanation = note.trim();
  if (!explanation || explanation.length > 320) throw Error("Add a review note of 1–320 characters.");
  return tx(["orders","runs","files"], "readwrite", async transaction => {
    const runsStore = transaction.objectStore("runs");
    const files = transaction.objectStore("files");
    const [orders, runs] = await Promise.all([
      req(transaction.objectStore("orders").getAll()), req(runsStore.getAll())
    ]);
    const existing = runs.find(run => run.parentId === originalId);
    if (existing) return existing;
    const original = runs.find(run => run.id === originalId);
    if (original?.closed || !canChooseOrder(original) || !original.candidates.includes(orderId)) {
      throw Error("This invoice is ineligible for order selection.");
    }
    const started = performance.now();
    const input={fields:original.fields,arithmetic:original.arithmetic,issues:[],gst:original.gst};
    const decision=decide(input,orders,runs,orderId);decision.baseline=baseline(input,orders,runs);
    const source = await req(files.get(originalId));
    if (!source) throw Error("The original PDF is unavailable in this browser.");
    const result = {
      ...original, ...decision, id:crypto.randomUUID(), parentId:originalId, time:Date.now(),
      reviewActor:actor,reviewNote:explanation, reviewedOrderId:orderId, origin:"Analyst review",
      trace:[
        {label:"Reuse original PDF evidence", detail:"Source fields were read from the original run.", ms:0},
        {label:"Record analyst choice", detail:orderId + " · " + explanation, ms:0},
        ...decision.checks.map(check => ({label:check.name,detail:check.text,ms:Math.round(performance.now()-started)})),
        {label:"Save follow-up decision", detail:decision.reason, ms:Math.round(performance.now()-started)}
      ]
    };
    await Promise.all([req(runsStore.add(result)), req(files.add(source,result.id))]);
    return result;
  });
}

export async function closeRun(id,note,actor){
 actor=reviewer(actor);
 if(!note.trim()||note.length>320)throw Error("Enter a reason of 1–320 characters.");
 return tx(["runs"],"readwrite",async t=>{
   const store=t.objectStore("runs"),runs=await req(store.getAll()),run=runs.find(r=>r.id===id);
   if(!run)throw Error("Invoice run not found.");
   if(run.release||run.closed)return;
   const entry={actor,time:Date.now(),note:note.trim()};
   if(activeReservation(run))run.release=entry;
   else if(openHold(run,runs))run.closed=entry;
   else throw Error("This run has already been resolved.");
   await req(store.put(run));
 });
}
export async function importItemTerms(rows){
 return tx(["runs","orders"],"readwrite",async t=>{
   const s=t.objectStore("orders"),orders=await req(s.getAll()),runs=await req(t.objectStore("runs").getAll());
   for(const row of rows){
     const po=orders.find(p=>p.id===row.id);if(!po)throw Error("Import order "+row.id+" before its item terms.");
     if(runs.some(r=>r.po?.id===po.id&&activeReservation(r)))throw Error("Release active reservations on "+po.id+" before replacing its item terms.");
   }
   await Promise.all(rows.map(row=>req(s.put({...orders.find(p=>p.id===row.id),terms:row.terms}))));
   return rows.length;
 });
}

function reviewer(value){const name=String(value||"").trim();if(!name||name.length>80)throw Error("Enter a reviewer name of 1–80 characters.");return name}
export function manageRun(id,action,actor,owner,due,reference){
 actor=reviewer(actor);
 return tx(["orders","runs"],"readwrite",async t=>{
  const orders=t.objectStore("orders"),store=t.objectStore("runs"),runs=await req(store.getAll()),run=runs.find(r=>r.id===id);
  if(!run)throw Error("Run unavailable.");
  const event={actor,time:Date.now(),action};
  if(action==="assign"){
    if(!openHold(run,runs))throw Error("Only open holds can be assigned.");
    event.owner=reviewer(owner);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(due)||!Number.isFinite(Date.parse(due))||new Date(due).toISOString().slice(0,10)!==due)throw Error("Choose a valid due date.");
    event.due=due;run.assignment=event;
  }else if(action==="book"){
    reference=String(reference||"").trim();
    if(run.booked?.reference===reference)return;
    if(!reference||reference.length>100||!activeReservation(run))throw Error("An active reservation and posting reference are required.");
    if(runs.some(r=>r.booked?.reference.toLowerCase()===reference.toLowerCase()))throw Error("Posting reference is already recorded.");
    const po=await req(orders.get(run.po.id));po.committed+=run.fields.total.value;
    for(const i of run.arithmetic?.items||[]){const term=po.terms?.find(t=>norm(t.description)===norm(i.description));if(!term||term.qty<i.qty)throw Error("Order quantities require reconciliation.");term.qty-=i.qty}
    if(!run.arithmetic?.items?.length)throw Error("Release and reprocess this legacy reservation before booking.");
    await req(orders.put(po));event.reference=reference;run.booked=event;
  }else throw Error("Unknown review action.");
  run.events=[...(run.events||[]),event];await req(store.put(run));
 });
}

const correctionConflicts={
 vendor:["The document contains conflicting vendor names."],
 invoice:["The document contains conflicting invoice numbers."],
 po:["The document contains conflicting purchase-order references.","The invoice references more than one purchase order.","The stated purchase-order reference needs verification."],
 total:["The document contains conflicting payable totals."],
 date:["The document contains conflicting invoice dates."],
 currency:["The stated currency conflicts with the payable total.","The document contains conflicting currency declarations."]
};
export function correctRun(id,doc,input){
 const actor=reviewer(input.actor),quote=input.quote.trim(),note=input.note.trim(),text=input.value.trim(),field=input.field,page=input.page;
 if(!Object.hasOwn(correctionConflicts,field)||!text||text.length>150||!quote||quote.length>320||!note||note.length>320||!Number.isInteger(page)||page<1||page>doc.pages)throw Error("Enter a valid field, source page, source quotation and reason.");
 let value=text;
 if(field==="total"){value=fromDecimal(text);if(!value)throw Error("Enter a positive amount in major currency units.")}
 if(field==="currency"){value=text.toUpperCase();if(!validCurrency(value))throw Error("Choose INR, USD, GBP or EUR.")}
 if(field==="date"&&!dateOK(text))throw Error("Use a valid invoice date, such as 2026-12-02.");
 if((field==="invoice"||field==="po")&&!/^[\w][\w./-]{0,49}$/.test(value))throw Error("Enter a valid reference.");
 if(!quote.toUpperCase().includes(text.toUpperCase()))throw Error("Include the corrected value in the source quotation.");
 return tx(["orders","runs","files"],"readwrite",async t=>{
  const s=t.objectStore("runs"),f=t.objectStore("files");
  const [orders,runs]=await Promise.all([req(t.objectStore("orders").getAll()),req(s.getAll())]);
  const previous=runs.find(run=>run.id===id);
  if(!previous||!openHold(previous,runs))throw Error("Only the current open hold can be corrected.");
  const source=await req(f.get(id));if(!source)throw Error("Source PDF unavailable.");
  const parsed=extract(doc.lines,orders);
  const correction={field,value,page,quote,note,actor,time:Date.now(),before:previous.fields[field]?.value??null};
  const corrections=[...(previous.corrections||[]),correction];
  for(const c of corrections){
    const original=parsed.fields[c.field];
    const line=original?.line?.page===c.page&&original.value===c.value?original.line:{page:c.page,text:c.quote};
    parsed.fields[c.field]={value:c.value,line,manual:true};
    parsed.issues=parsed.issues.filter(issue=>!correctionConflicts[c.field].includes(issue));
  }
  parsed.issues.push(...doc.issues);
  if(Object.values(parsed.fields).some(v=>v.line?.confidence!=null&&v.line.confidence<60))parsed.issues.push("Extracted invoice fields contain low confidence text.");
  parsed.arithmetic=reconcile(doc.lines,parsed.fields.total?.value);
  const decision=decide(parsed,orders,runs);
  const result={...decision,baseline:baseline(parsed,orders,runs),fields:parsed.fields,corrections,parentId:id,assignment:previous.assignment,
    id:crypto.randomUUID(),time:correction.time,origin:"Analyst correction",fileName:previous.fileName,fileSize:previous.fileSize,pages:doc.pages,ocrPages:doc.ocrPages,
    trace:[{label:"Read original source",detail:"Page "+page+" · "+quote,ms:0},{label:"Record reviewer correction",detail:actor+" · "+note,ms:0},
      ...decision.checks.map(c=>({label:c.name,detail:c.text,ms:0})),{label:"Save linked decision",detail:decision.reason,ms:0}]};
  await Promise.all([req(s.add(result)),req(f.add(source,result.id))]);return result;
 });
}

export function updatePolicy(id,requireReceipt,rounding,actor){
 actor=reviewer(actor);
 const roundingPaise=fromDecimal(rounding);
 if(roundingPaise==null||roundingPaise>1000)throw Error("Enter a rounding limit between ₹0 and ₹10.");
 return tx(["orders"],"readwrite",async t=>{
  const s=t.objectStore("orders"),po=await req(s.get(id));if(!po)throw Error("Purchase order unavailable.");
  if(po.currency!=="INR"&&roundingPaise>0)throw Error("Rounding tolerance is currently available for INR orders.");
  await req(s.put({...po,requireReceipt,roundingPaise,policyAudit:{actor,time:Date.now()}}));
 });
}

export function importReceipts(source,actor){
 actor=reviewer(actor);
 const rows=readCSV(source),header=rows.shift();
 const required=["po_id","receipt_reference","description","received_quantity"];
 if(header?.join(",")!==required.join(",")||!rows.length||rows.length>2000)throw Error("Use the goods receipt template and include 1–2,000 rows.");
 return tx(["orders"],"readwrite",async t=>{
  const s=t.objectStore("orders"),orders=await req(s.getAll()),changed=new Set();
  for(const [index,row] of rows.entries()){
    const [id,reference,description,value]=row,qty=quantity(value);
    const po=orders.find(order=>order.id===id);
    const term=po?.terms?.find(term=>itemKey(term.description)===itemKey(description));
    if(row.length!==4||!term||!qty||!reference||reference.length>80)throw Error("Invalid order, item, reference or received quantity on row "+(index+2)+".");
    const match=po.receipts?.find(r=>r.reference.toUpperCase()===reference.toUpperCase()&&itemKey(r.description)===itemKey(description));
    if(match){if(match.qty!==qty)throw Error("Receipt "+reference+" already records a different quantity for this item.");continue}
    po.receipts=[...(po.receipts||[]),{reference,description:term.description,qty,actor,time:Date.now()}];changed.add(po);
  }
  await Promise.all([...changed].map(po=>req(s.put(po))));
  return changed.size;
 });
}
