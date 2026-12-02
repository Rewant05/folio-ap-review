import {sharedKey,connectWorkspace,disconnectWorkspace} from "./shared.mjs";
import {itemKey} from "./reconcile.mjs";
import {samples,statuses,cash,extract,parseOrders,parseTerms,reserved,canChooseOrder,activeReservation,openHold} from "./engine.mjs";
import {state,getFile,record,importOrders,reviewOrder,importItemTerms,manageRun,closeRun,correctRun,updatePolicy,importReceipts} from "./db.mjs";
import {readDocument,pdfOpen} from "./pdf.mjs";
import {ic} from "./icons.mjs";
const $=s=>document.querySelector(s),app=$("#app"),modal=$("#modal");
const h=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const date=t=>new Intl.DateTimeFormat("en-IN",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}).format(t);
const titles={analytics:"Analytics",overview:"Overview",history:"Run history",orders:"Purchase orders",samples:"Sample library",run:"Run details",live:"Live review"};
const navitems=[["overview","grid","Overview"],["history","clock","Run history"],["orders","layers","Purchase orders"],["analytics","pulse","Analytics"],["samples","book","Samples"]];
let historyCurrency="",historyVendor="",disposeChart=null,csvItems=false;
let guided=false,advance=null;
let data={orders:[],runs:[]},busy=false,live=null,viewToken=0,currentPDF=null,pdfPage=1,selectedLine=null,csvPending=null,filter="all",query="",toastTimer,storageError="";
const route=()=>{const [name="overview",id=""]=location.hash.slice(1).split("/");return {name:titles[name]?name:"overview",id}};
const pill=s=>'<span class="pill '+h(s)+'">'+h(statuses[s])+'</span>';
const tint=(i,t)=>'<span class="tint '+t+'">'+ic(i,18)+'</span>';
const button=(action,label,icon,cls="",more="")=>'<button class="btn '+cls+'" data-act="'+action+'" '+more+'>'+ic(icon,15)+h(label)+'</button>';
const link=(to,label,icon="arrow")=>'<a class="linkbtn" href="#'+to+'">'+h(label)+ic(icon,14)+'</a>';
function toast(msg){const box=$("#toast");box.textContent=msg;box.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.classList.remove("show"),3600)}
function dialog(title,body){modal.innerHTML='<div class="modalbody"><div class="modalhead"><h2 id="dialog-heading">'+h(title)+'</h2><button class="iconbtn" data-act="close" aria-label="Close dialog">'+ic("x")+'</button></div>'+body+'</div>';if(!modal.open)modal.showModal()}
const go=to=>{if(location.hash==="#"+to)render();else location.hash=to};
async function refresh(){data=await state()}
function shell(name, body) {
  const links = navitems.map(([key, , label]) => {
    const active = name === key || (key === "history" && name === "run");
    return '<a href="#'+key+'" class="desk-nav-link" '+(active?'aria-current="page"':'')+'>'+h(key==="overview"?"Invoice desk":label)+'</a>';
  }).join("");
  app.innerHTML = `<div class="desk">
    <header class="masthead"><div class="mast-inner">
      <a class="wordmark" href="#overview" aria-label="Folio home"><span class="folio-emblem" aria-hidden="true"><i></i><i></i><i></i></span>Folio</a>
      <nav class="desk-nav" aria-label="Workspace">${links}</nav>
      <button class="tenant" data-act="workspace"><span class="tenant-monogram">MW</span><span>Meridian Works<small>${sharedKey()?"Shared workspace":"Local workspace"} ▾</small></span></button>
    </div></header>
    <main tabindex="-1" id="main" class="desk-content">${body}</main>
    <footer class="desk-footer"><span>Folio <i>/</i> Accounts payable</span><span>${ic("lock",12)} ${sharedKey()?"Shared workspace · access key required":"Files and run history stay in this browser"}</span></footer>
  </div>`;
}
const heading=(title,sub="",action="")=>'<div class="headrow"><div><h1 class="page-title">'+h(title)+'</h1>'+(sub?'<p>'+h(sub)+'</p>':'')+'</div>'+action+'</div>';
function currentStatus(r){if(r.booked)return "Booked";if(r.release)return "Released";if(r.closed)return "Closed";if(r.status==="review"&&!openHold(r,data.runs))return "Resolved";return statuses[r.status]}
function lifecycle(r){const label=currentStatus(r);return label===statuses[r.status]?pill(r.status):'<span class="pill neutral">'+h(label)+'</span>'}
function runTable(runs,emptyTitle,emptyText){if(!runs.length)return '<div class="empty">'+tint("clock","")+'<div><b>'+h(emptyTitle)+'</b>'+h(emptyText)+'</div></div>';
  return '<div class="listwrap"><table class="tbl"><thead><tr><th>Invoice</th><th>Vendor</th><th>Amount</th><th>Decision</th><th>Processed</th></tr></thead><tbody>'+runs.map(r=>'<tr><td><a href="#run/'+r.id+'">'+h(r.fields.invoice?.value||r.fileName)+'</a></td><td>'+h(r.fields.vendor?.value||"Unidentified")+'</td><td class="num">'+(r.fields.total&&r.fields.currency?cash(r.fields.total.value,r.fields.currency.value):'—')+'</td><td>'+lifecycle(r)+(openHold(r,data.runs)?'<small>'+h(r.assignment?r.assignment.owner+' · '+r.assignment.due:'Unassigned')+'</small>':'')+'</td><td>'+h(date(r.time))+'</td></tr>').join("")+'</tbody></table></div>'}
function overview() {
  const counts = {
    all:data.runs.length,
    ready:data.runs.filter(activeReservation).length,
    review:data.runs.filter(run=>openHold(run,data.runs)).length,
    duplicate:data.runs.filter(run => run.status === "duplicate").length
  };
  const metrics = [["all","Total runs"],["ready","Active reservations"],["review","Open holds"],["duplicate","Duplicates"]];
  const counters = metrics.map(([key,label]) =>
    `<button class="ledger-count ${key}" data-act="filterruns" data-key="${key}"><span>${label}</span><strong>${counts[key]}</strong></button>`
  ).join("");
  const rows = [
    ["standard","Standard invoice","Northline Studio","NS-1048"],
    ["ambiguous","Missing PO reference","Northline Studio","NS-1080"],
    ["scan","Scanned invoice","Northline Studio","NS-1110"]
  ].map(([key,label,vendor,id]) =>
    `<button class="case-row" data-act="sample" data-key="${key}"><span><b>${label}</b><small>${vendor} · ${id}</small></span>${ic("play",14)}</button>`
  ).join("");
  return `<section class="desk-intake" data-drop="pdf" aria-labelledby="desk-title">
    <div class="intake-copy"><div class="division">Accounts payable</div>
      <h1 id="desk-title">Invoice desk<span>.</span></h1>
      <p>Match vendor invoices to purchase orders and see which bills need a closer look.</p>
      <div class="intake-actions">${button("choosepdf","Choose invoice PDF","upload","ink-btn")}${button("pick","Try a sample","play","outline-btn")}</div>
      <small class="file-hint">Or drop a PDF here · Text or English scans · 12 MB max</small>
    </div>
    <button class="exhibit" data-act="sample" data-key="overage" aria-label="Run split billing sample for Orbis Supply Co">
      <span class="exhibit-mat" aria-hidden="true"><i class="mat-rule"></i><span class="folder-back"></span><span class="paper-under"></span><img class="source-sheet" src="media/orbis-invoice.webp" alt="" width="552" height="780"><span class="paperclip"></span></span>
      <span class="exhibit-caption"><span class="case-tag">Sample invoice</span><b>Split billing</b><small>Orbis Supply Co · ₹42,000</small></span>
      <span class="exhibit-arrow" aria-hidden="true">${ic("upRight",18)}</span>
    </button>
  </section>
  <section class="ledger-strip" aria-label="Filter run history by decision">${counters}</section>
  <div class="registers">
    <section class="register"><div class="register-title"><h2>Recent runs</h2>${link("history","Full history")}</div>
      <div class="register-body">${runTable(data.runs.slice(0,5),"No invoices reviewed yet","Choose a PDF or run a sample to start your register.")}</div>
    </section>
    <section class="case-index"><div class="register-title"><h2>Sample files</h2>${link("samples","View all")}</div>${rows}</section>
  </div>`;
}
function library(){return heading("Sample library","Run these invoice PDFs through the same checks used for your own uploads.")+'<div class="libgrid">'+samples.map(s=>'<article class="samplecard librarycard"><div class="cardtop">'+tint(s.icon,s.tone)+'<span class="tag">'+h(s.tag)+'</span></div><h3>'+h(s.name)+'</h3><p>'+h(s.note)+'</p><div class="actionrow">'+button("sample","Run sample","play","sm","data-key="+s.key)+'<a class="btn sm" href="'+(s.key==="receipt"?receiptSample:"samples/"+s.file)+'" download="'+s.file+'">'+ic("download",13)+' PDF</a></div></article>').join("")+'</div>'}
function historyRows(){const q=query.trim().toLowerCase();return data.runs.filter(r=>(filter==="all"||(filter==="ready"?activeReservation(r):filter==="review"?openHold(r,data.runs):filter==="archive"?["Released","Closed","Resolved"].includes(currentStatus(r)):r.status===filter))&&(!historyCurrency||r.fields.currency?.value===historyCurrency)&&(!historyVendor||(r.fields.vendor?.value||"Unidentified")===historyVendor)&&[r.fields.vendor?.value,r.fields.invoice?.value,r.fileName].some(v=>String(v||"").toLowerCase().includes(q)))}
function history(){return heading("Run history","Reopen a decision to inspect its source document and processing trace.",button("upload","Upload PDF","upload","dark"))+
 (historyVendor?'<p class="note">'+h(historyVendor)+' · '+h(historyCurrency)+' '+button("clearvendor","Clear vendor filter","x","sm")+'</p>':'')+'<div class="toolbar"><label class="searchfield">'+ic("search",16)+'<input id="run-search" aria-label="Search invoices or vendors" placeholder="Search invoices or vendors" value="'+h(query)+'"></label><select id="status-filter" aria-label="Filter by decision">'+[["all","All decisions"],["ready","Active reservations"],["review","Open holds"],["duplicate","Duplicates"],["archive","Released, closed or resolved"]].map(([k,v])=>'<option value="'+k+'" '+(k===filter?"selected":"")+'>'+v+'</option>').join("")+'</select></div><div id="history-rows" class="panel">'+runTable(historyRows(),"No matching runs",data.runs.length?"Try another search or decision filter.":"Upload an invoice or run a sample to create your first decision.")+'</div>'}
function orders(){return heading("Purchase orders","Inspect approved amounts, active reservations and agreed item prices.",button("csv","Import CSV","upload","dark"))+
 '<div class="toolbar"><span class="tag">'+data.orders.length+' orders in this workspace</span><a class="btn sm" href="sample-orders.csv" download>'+ic("download",14)+' Order template</a><a class="btn sm" href="sample-items.csv" download>Item template</a><a class="btn sm" href="sample-receipts.csv" download>Receipt template</a>'+button("receiptimport","Import receipts","upload","sm")+'</div><section class="panel listwrap"><table class="tbl"><thead><tr><th>Order / Vendor</th><th>Approved</th><th>Prior committed</th><th>Reserved here</th><th>Available</th></tr></thead><tbody>'+data.orders.map(p=>{const held=reserved(p,data.runs);return '<tr><td><button class="rowpick" data-act="terms" data-id="'+h(p.id)+'">'+h(p.id)+'</button><small>'+h(p.vendor)+'</small></td>'+[p.limit,p.committed,held,p.limit-p.committed-held].map(a=>'<td class="num">'+cash(a,p.currency)+'</td>').join("")+'</tr>'}).join("")+'</tbody></table></section><p class="note">Ready-for-approval invoices reserve balance once. Duplicate and held invoices have no effect on availability. CSV imports update matching order IDs and add new ones.</p>'}
function showTerms(id){
 const po=data.orders.find(p=>p.id===id);if(!po)return;
 const active=data.runs.filter(r=>activeReservation(r)&&r.po?.id===id),legacy=active.some(r=>!r.arithmetic?.items?.length);
 const used=t=>active.flatMap(r=>r.arithmetic?.items||[]).filter(i=>itemKey(i.description)===itemKey(t.description)).reduce((n,i)=>n+i.qty,0);
 dialog(po.id+" · Order terms",'<p class="note">'+h(po.vendor)+' · '+cash(po.limit-po.committed-reserved(po,data.runs),po.currency)+' available</p>'+(po.terms?.length?'<div class="listwrap"><table class="tbl"><thead><tr><th>Item</th><th>Agreed rate</th><th>Remaining units</th></tr></thead><tbody>'+po.terms.map(t=>'<tr><td>'+h(t.description)+'</td><td>'+cash(t.price,po.currency)+'</td><td>'+(legacy?'Unverified':(t.qty-used(t))/1000)+'</td></tr>').join('')+'</tbody></table></div>':'<p>Import the item template for this purchase order.</p>')+
 '<h3>Goods receipts</h3><p>'+h(po.requireReceipt?"Required for this order":"Optional for this order")+'</p>'+
 (po.receipts?.length?'<ul>'+po.receipts.map(r=>'<li>'+h(r.reference+" · "+r.description+" · "+r.qty/1000+" units"+(r.actor?" · "+r.actor:""))+'</li>').join("")+'</ul>':'<p>No receipts recorded.</p>')+
 '<p>Payable rounding limit · '+h(cash(po.roundingPaise||0,po.currency))+'</p>'+
 button("policy","Edit matching policy","shield","sm",'data-id="'+h(po.id)+'"'));
}
const stageNames=["Read invoice PDF","Extract invoice fields","Match purchase order","Verify items, arithmetic and balance","Save decision"];
function liveBody(){return '<section class="running"><div class="hero"><div><div class="eyebrow">'+ic("pulse",14)+' Live review</div><h2>'+h(live?.fileName||"Opening invoice")+'</h2><p>'+h(live?.subtitle||"Processing your document")+'</p></div></div><div class="panel runsteps" aria-live="polite">'+stageNames.map((s,i)=>'<div id="stage-'+i+'" class="runstep"><span class="stepnum">'+(i+1)+'</span><div><b>'+s+'</b><small>Waiting</small></div></div>').join("")+'</div><div id="guide-controls"></div></section>'}
function paintLive(){if(!live)return;live.steps.forEach((s,i)=>{const el=$("#stage-"+i);if(!el)return;el.className="runstep "+s.status;el.querySelector("small").textContent=s.detail;el.querySelector(".stepnum").innerHTML=s.status==="done"?ic("tick",14):String(i+1)})}
function openLive(fileName,subtitle){live={fileName,subtitle,steps:stageNames.map(()=>({status:"",detail:"Waiting"}))};historyAPI("live");shell("live",liveBody());paintLive()}
function historyAPI(to){window.history.replaceState(null,"","#"+to)}
async function tick(){await new Promise(ok=>{const id=setTimeout(ok,60);requestAnimationFrame(()=>{clearTimeout(id);setTimeout(ok,0)})})}
function samplePicker(){dialog("Choose a sample invoice",'<label class="guide-switch"><input type="checkbox" id="guided"> Pause between stages for a narrated demo</label>'+samples.map(s=>'<button class="samplerow" data-act="sample" data-key="'+s.key+'">'+tint(s.icon,s.tone)+'<span><strong>'+h(s.name)+'</strong><small>'+h(s.note)+'</small></span><span class="end">'+ic("chev",15)+'</span></button>').join(""))}
function uploadPicker(){dialog("Upload an invoice",'<p class="note">Choose an invoice PDF up to 12 MB. Text PDFs and English scans are supported. '+(sharedKey()?"This PDF and its decision will be saved to the shared workspace.":"The PDF and its decision stay in this browser.")+'</p><button class="dropzone" data-drop="pdf" data-act="choosepdf">'+ic("upload",22)+'<br><b>Choose a PDF or drop it here</b></button>')}
const receiptSample="data:application/pdf;base64,JVBERi0xLjMKJZOMi54gUmVwb3J0TGFiIEdlbmVyYXRlZCBQREYgZG9jdW1lbnQgKG9wZW5zb3VyY2UpCjEgMCBvYmoKPDwKL0YxIDIgMCBSCj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9CYXNlRm9udCAvSGVsdmV0aWNhIC9FbmNvZGluZyAvV2luQW5zaUVuY29kaW5nIC9OYW1lIC9GMSAvU3VidHlwZSAvVHlwZTEgL1R5cGUgL0ZvbnQKPj4KZW5kb2JqCjMgMCBvYmoKPDwKL0NvbnRlbnRzIDcgMCBSIC9NZWRpYUJveCBbIDAgMCA1OTUgODQyIF0gL1BhcmVudCA2IDAgUiAvUmVzb3VyY2VzIDw8Ci9Gb250IDEgMCBSIC9Qcm9jU2V0IFsgL1BERiAvVGV4dCAvSW1hZ2VCIC9JbWFnZUMgL0ltYWdlSSBdCj4+IC9Sb3RhdGUgMCAvVHJhbnMgPDwKCj4+IAogIC9UeXBlIC9QYWdlCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9QYWdlTW9kZSAvVXNlTm9uZSAvUGFnZXMgNiAwIFIgL1R5cGUgL0NhdGFsb2cKPj4KZW5kb2JqCjUgMCBvYmoKPDwKL0F1dGhvciAoYW5vbnltb3VzKSAvQ3JlYXRpb25EYXRlIChEOjIwMjYxMjAyMDA0ODI3KzAwJzAwJykgL0NyZWF0b3IgKGFub255bW91cykgL0tleXdvcmRzICgpIC9Nb2REYXRlIChEOjIwMjYxMjAyMDA0ODI3KzAwJzAwJykgL1Byb2R1Y2VyIChSZXBvcnRMYWIgUERGIExpYnJhcnkgLSBcKG9wZW5zb3VyY2VcKSkgCiAgL1N1YmplY3QgKHVuc3BlY2lmaWVkKSAvVGl0bGUgKHVudGl0bGVkKSAvVHJhcHBlZCAvRmFsc2UKPj4KZW5kb2JqCjYgMCBvYmoKPDwKL0NvdW50IDEgL0tpZHMgWyAzIDAgUiBdIC9UeXBlIC9QYWdlcwo+PgplbmRvYmoKNyAwIG9iago8PAovRmlsdGVyIFsgL0FTQ0lJODVEZWNvZGUgL0ZsYXRlRGVjb2RlIF0gL0xlbmd0aCAzNDAKPj4Kc3RyZWFtCkdhc2JWNXU1QkAhKFFHUygjTWxKUm06XVJHKzRtSDksPVc2XWQoTHRETTxnQ05XN2pZPyJaaWcwZElhW0hnaDs7T0VUIWdYQGhEP2k5SD5TMTVJa2M1MyExbmdrblw4OjYwKTRPXjhdVyZuYWtQUVNnTyRDJWw+dFkhLlZjTFVcMDVVMGApbC1GW2xEcyw0NiNmQjBzZDkjRUxJWDZxbWVWTXFgaSlVWTRIYl5aXChvUWdQVFlnTmxMKiZjOiZiU21DZlpJWjY0bWdkU2BWTWwqLnAvcGRjRktKZUZxOC9TP1FGMUUvcjkxbzhUZF1ralNrXDErXGI2cyUvNVA3PV0uQGYvSG5bPUlWWyUlNV4iNy8mQVdCQl8+clpwOy1qYiktJSk0J0BiWGQ5Ti5TaD5jJzkvYHBvXzwtUm9sPywrQmpZZSxzK0UqP1BBZjMqVzdxfj5lbmRzdHJlYW0KZW5kb2JqCnhyZWYKMCA4CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDA2MSAwMDAwMCBuIAowMDAwMDAwMDkyIDAwMDAwIG4gCjAwMDAwMDAxOTkgMDAwMDAgbiAKMDAwMDAwMDM5MiAwMDAwMCBuIAowMDAwMDAwNDYwIDAwMDAwIG4gCjAwMDAwMDA3MjEgMDAwMDAgbiAKMDAwMDAwMDc4MCAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9JRCAKWzwzNTFhZWM1YmM2NTM3MjUwNzE5ZGMwZjlkY2ZiMmYzZj48MzUxYWVjNWJjNjUzNzI1MDcxOWRjMGY5ZGNmYjJmM2Y+XQolIFJlcG9ydExhYiBnZW5lcmF0ZWQgUERGIGRvY3VtZW50IC0tIGRpZ2VzdCAob3BlbnNvdXJjZSkKCi9JbmZvIDUgMCBSCi9Sb290IDQgMCBSCi9TaXplIDgKPj4Kc3RhcnR4cmVmCjEyMTAKJSVFT0YK";
async function sampleBlob(s){
 if(s.key==="receipt"){
   const bytes=Uint8Array.from(atob(receiptSample.split(",")[1]),c=>c.charCodeAt(0));
   return new File([bytes],s.file,{type:"application/pdf"});
 }
 const r=await fetch("samples/"+s.file);
 if(!r.ok)throw Error("The sample invoice could not be loaded.");
 return new File([await r.blob()],s.file,{type:"application/pdf"});
}
async function processOne(file,subtitle){
 if(file.size>12*1024*1024||file.size<5)throw Error("Choose a PDF between 5 bytes and 12 MB.");
 const sig=await file.slice(0,1024).text();if(!sig.includes("%PDF-"))throw Error("The selected file does not contain a PDF header.");
 openLive(file.name,subtitle);const started=performance.now(),trace=[];
 async function stage(i,detail){live.steps[i]={status:"active",detail};paintLive();await tick()}
 async function finish(i,detail){live.steps[i]={status:"done",detail};trace.push({label:stageNames[i],detail,ms:Math.round(performance.now()-started)});paintLive();
   if(guided){const controls=$("#guide-controls");controls.innerHTML='<div class="actionrow feature-actions">'+button("advance","Continue to "+stageNames[i+1].toLowerCase(),"arrow","dark")+button("autofinish","Finish automatically","play","sm")+'</div>';await new Promise(ok=>{advance=ok});advance=null;controls.replaceChildren()}}
 await stage(0,"Opening document and reading text layers.");let doc,unreadable;
 try{doc=await readDocument(file,msg=>{live.steps[0].detail=msg;paintLive()})}catch(e){unreadable=e.name==="PasswordException"?"The PDF is password-protected. Supply an unlocked copy.":"The document could not be fully read. Inspect the source or supply a readable PDF.";doc={lines:[],pages:0,ocrPages:[],issues:[unreadable]}}
 await finish(0,unreadable||doc.pages+" page"+(doc.pages===1?"":"s")+" read"+(doc.ocrPages.length?" · English OCR on "+doc.ocrPages.length+" page(s)": " · embedded PDF text"));
 await stage(1,"Reading vendor, invoice number, date, order reference and payable total.");const current=await state();const parsed=extract(doc.lines,current.orders);parsed.issues=[...doc.issues,...parsed.issues];
 if(Object.values(parsed.fields).some(f=>f.line?.confidence!=null&&f.line.confidence<60))parsed.issues.push("A decision field has low OCR confidence. Verify it against the scan.");
 await finish(1,Object.keys(parsed.fields).length+" of 6 fields identified.");
 await stage(2,"Looking up open orders in the purchase-order register.");
 const {decide}=await import("./engine.mjs");const preview=decide(parsed,current.orders,current.runs);
 await finish(2,preview.checks.find(c=>c.name==="Purchase-order match").text);
 await stage(3,"Checking item quantities, unit prices, printed totals and earlier invoices.");
 await finish(3,preview.balance?cash(preview.balance.available,preview.balance.currency)+" available before this run.":preview.reason);
 await stage(4,"Recording the decision and source PDF together.");
 const run=await record(parsed,{started,trace,fileName:file.name,fileSize:file.size,pages:doc.pages,ocrPages:doc.ocrPages,origin:subtitle,policy:"Check invoice identity, vendor, currency, line arithmetic, order quantities, unit prices and remaining balance. Reserve once on ready."},file);
 live.steps[4]={status:"done",detail:statuses[run.status]};paintLive();await tick();return run;
}
async function launch(input,isSample=false){if(busy)return;guided=isSample&&Boolean($("#guided")?.checked&&modal.open);busy=true;if(modal.open)modal.close();
 try{let run;if(isSample){const s=samples.find(v=>v.key===input);if(!s)throw Error("Unknown sample.");
   if(s.key==="duplicate"||s.key==="changed"){const d=await state();if(!d.runs.some(r=>activeReservation(r)&&r.fields.invoice?.value==="NS-1048"&&r.fields.vendor?.value==="Northline Studio"))await processOne(await sampleBlob(samples[0]),"Sample prerequisite · original NS-1048")}
   run=await processOne(await sampleBlob(s),"Sample library · "+s.name)
 }else run=await processOne(input,"Uploaded invoice");
 await refresh();busy=false;live=null;historyAPI("run/"+run.id);await render();window.scrollTo(0,0);
 }catch(e){busy=false;live=null;historyAPI("overview");await render();dialog("Review could not finish",'<p class="notice err">'+h(e.name==="QuotaExceededError"?"Browser storage is full. Free some space or use another browser profile.":e.message)+'</p>'+button("close","Back to workspace","back"))}}
function balancePanel(r){const b=r.balance;if(!b)return "";const unit=b.currency,over=Math.max(0,-b.after),fits=Math.min(b.invoice,b.available),den=Math.max(b.limit,b.committed+b.reserved+b.invoice),frac=n=>(100*n/den).toFixed(3)+"%";
 const row=(a,v)=>'<div class="minirow"><span>'+a+'</span><b class="num">'+cash(v,unit)+'</b></div>';
 return '<section class="panel"><div class="paneltitle"><h2>'+ic("layers",16)+' Purchase-order balance</h2><span class="tag">'+h(r.po.id)+'</span></div><div class="budget"><div class="minirow"><span>Available before this invoice</span></div><strong>'+cash(b.available,unit)+'</strong><div class="bar" role="img" aria-label="Portions of the order balance, prior commitments, reserved invoices, current invoice and overage">'+[["past",b.committed],["pending",b.reserved],["bill",fits],["excess",over]].map(([c,v])=>'<i class="'+c+'" style="width:'+frac(v)+'"></i>').join("")+'</div>'+row("Approved order",b.limit)+row("Previously committed",b.committed)+row("Reserved by earlier runs",b.reserved)+row("This invoice",b.invoice)+(over?row("Over available balance",over):row("Balance if accepted",b.after))+
 ((r.po.openingInvoices?.length||r.reservedRuns?.length)?button("ledger","Inspect prior invoices","book","sm feature-actions"):"")+'</div></section>'}
function rowsDetail(r){
 const cells=[["vendor","Vendor"],["invoice","Invoice number"],["date","Invoice date"],["po","PO reference"],["total","Payable total"],["currency","Currency"]];
 return '<section class="panel"><div class="paneltitle"><h2>'+ic("scan",16)+' Extracted fields</h2><span class="tag">Source evidence</span></div><div class="fields">'+cells.map(([k,label])=>{const f=r.fields[k];return '<button class="field" data-act="evidence" data-key="'+k+'" '+(!f?"disabled":"")+'><span>'+label+'</span><span class="value">'+h(f?(k==="total"?(r.fields.currency?cash(f.value,r.fields.currency.value):(f.value/100).toFixed(2)):f.value):"Unavailable")+(f?ic("scan",13):"")+'</span></button>'}).join("")+'</div></section>';
}
function itemPanel(r){
 const a=r.arithmetic;if(!a)return "";const c=r.fields.currency?.value,fmt=v=>c?cash(v,c):(v/100).toFixed(2);
 return '<section class="panel"><div class="paneltitle"><h2>'+ic("table",16)+' Invoice arithmetic</h2></div><div class="listwrap"><table class="tbl"><thead><tr><th>Invoice item</th><th>Qty</th><th>Rate / PO rate</th><th>Printed line</th></tr></thead><tbody>'+a.items.map(i=>{const t=r.po?.terms?.find(t=>itemKey(t.description)===itemKey(i.description));return '<tr><td>'+h(i.description)+'</td><td>'+i.qty/1000+'</td><td>'+h(fmt(i.price))+'<small>'+h(t?fmt(t.price):"No matching term")+'</small></td><td>'+h(fmt(i.amount))+(i.derived?' <small>Calculated</small>':Math.round(i.qty*i.price/1000)!==i.amount?'<small>Expected '+h(fmt(Math.round(i.qty*i.price/1000)))+'</small>':'')+'</td></tr>'}).join('')+'</tbody></table></div><div class="budget">'+[["Line sum",a.lineSum],...a.adjustments.map(x=>[x.name,x.amount]),["Calculated payable",a.expected],["Printed payable",r.fields.total?.value]].map(([label,v])=>'<div class="minirow"><span>'+h(label)+'</span><b>'+h(v==null?"Unavailable":fmt(v))+'</b></div>').join('')+'</div></section>';
}
function decisionEvidence(run){
 const policy=run.policySnapshot,gst=run.gst||[];
 return '<section class="panel"><div class="paneltitle"><h2>Decision comparison</h2></div><ul class="facts">'+
 '<li><b>Basic checker</b><small>'+h(run.baseline?statuses[run.baseline]:"Available on new runs")+' · Required fields, PO balance and repeated invoice numbers</small></li>'+
 '<li><b>Folio</b><small>'+h(statuses[run.status])+'</small></li>'+
 (policy?'<li><b>Policy '+h(policy.version)+'</b><small>'+h(policy.receiptRequired?"Receipt required":"Receipt optional")+' · Rounding limit '+h(cash(policy.roundingPaise,"INR"))+(policy.roundingApplied?' · Applied '+h(cash(policy.roundingApplied,"INR")):'')+'</small></li>':'')+
 '</ul></section>'+
 (run.fields.currency?.value==="INR"?'<section class="panel"><div class="paneltitle"><h2>GSTIN format and checksum</h2></div><ul class="facts">'+
 (gst.length?gst.map(g=>'<li><b>'+h(g.value)+'</b><small>'+h((g.valid?"Format and checksum pass":"Check the printed GSTIN")+" · Page "+g.page)+'</small></li>').join(""):'<li>No labelled GSTIN found.</li>')+
 '<li><small>Advisory only. Registration status, tax jurisdiction, IRN and signed QR require separate verification.</small></li></ul></section>':'');
}
function detail(r){
 const headingText=r.booked?"Booked in procurement":r.differences?.length?"Review changed invoice":r.variance?"Invoice amount or currency changed":r.status==="ready"?"Ready for AP approval":r.status==="duplicate"?"Duplicate invoice detected":r.balance?.after<0?cash(-r.balance.after,r.balance.currency)+" over the remaining PO balance":"Invoice needs review";
 const next=r.variance?"Compare both source invoices and confirm the revision with the vendor.":r.status==="ready"?"The amount is reserved in this workspace for the AP reviewer.":r.status==="duplicate"?"Inspect the prior invoice before taking further action.":r.balance?.after<0?"Ask procurement to confirm the excess or obtain a revised invoice.":canChooseOrder(r)?"Confirm the order with procurement, then record the reference and rerun the checks.":"Verify the flagged information and upload a corrected invoice.";
 const followUp = data.runs.find(item => item.parentId === r.id);
 const reviewAction = followUp ? link("run/"+followUp.id,"Open follow-up decision")
   : !r.closed && canChooseOrder(r) ? button("selectorder","Resolve PO reference","branch","sm feature-actions") : "";
 const attribution = r.corrections?.length&&r.origin==="Analyst correction" ? '<aside class="review-record"><b>Source corrections</b><ul>'+r.corrections.map(c=>'<li>'+h(c.actor+" · "+c.field+" · "+(c.before??"Unavailable")+" → "+c.value+" · page "+c.page+" · "+c.quote+" · "+c.note)+'</li>').join("")+'</ul>'+link("run/"+r.parentId,"Inspect preceding decision")+'</aside>' : r.revision ? '<aside class="review-record">Invoice revision · '+link("run/"+r.parentId,"Inspect preceding hold")+'</aside>' : r.parentId ? '<aside class="review-record"><b>Analyst review · '+h((r.reviewActor||"Reviewer")+" · "+r.reviewedOrderId)+'</b><p>'+h(r.reviewNote)+'</p>'+link("run/"+r.parentId,"Inspect original hold")+'</aside>' : "";
 return '<div class="detailhead">'+link("history","Run history","back")+heading(r.fields.invoice?.value||r.fileName,"",button("audit","Export decision","download","sm"))+'<div class="metarow">'+ic("file",14)+h(r.fileName)+' <span>·</span> '+h(date(r.time))+' <span>·</span> '+h(r.pages===0?"Unreadable PDF":r.ocrPages?.length?"English OCR":"PDF text")+'</div></div>'+
 '<section class="decision '+r.status+'">'+pill(r.status)+'<h2>'+h(headingText)+'</h2><p>'+h(r.reason)+'</p>'+(r.variance?'<div class="variance"><div>Original invoice<strong>'+h(cash(r.variance.priorAmount,r.variance.priorCurrency))+'</strong></div><div>This copy<strong>'+h(r.variance.currentAmount!=null&&r.variance.currentCurrency?cash(r.variance.currentAmount,r.variance.currentCurrency):'Unverified')+'</strong></div>'+(r.variance.delta!==null?'<div>Difference<strong>'+h((r.variance.delta>0?'+':'')+cash(r.variance.delta,r.variance.priorCurrency))+'</strong></div>':'')+'</div>':'')+(!r.booked&&!r.closed&&!r.release&&!followUp?'<p><b>Next action</b> · '+h(next)+'</p>':'')+(r.priorId?link("run/"+r.priorId,"Open original run","upRight"):"")+(r.priorSource?'<a class="linkbtn" href="samples/'+h(r.priorSource.file)+'" target="_blank" rel="noopener">Open recorded invoice '+ic("upRight",13)+'</a>':'')+
 (r.issues.some(v=>v!==r.reason)?'<ul class="issues">'+r.issues.filter(v=>v!==r.reason).map(v=>'<li>'+h(v)+'</li>').join("")+'</ul>':"")+reviewAction+(openHold(r,data.runs)&&r.pages>0?button("correct","Correct extracted field","scan","sm feature-actions"):"")+((activeReservation(r)||openHold(r,data.runs))?button("closure",activeReservation(r)?"Release reservation":"Close hold","book","sm feature-actions"):"")+(activeReservation(r)?button("book","Mark as booked","book","sm"):openHold(r,data.runs)?button("assign","Assign hold","book","sm"):"")+(r.assignment?'<p>Owner · '+h(r.assignment.owner)+' · Due '+h(r.assignment.due)+'</p>':'')+(r.events||[]).map(e=>'<p>'+h(date(e.time))+' · '+h(e.actor)+' · '+h(e.action==="book"?"Booked · "+e.reference:"Assigned to "+e.owner+" · due "+e.due)+'</p>').join("")+'</section>'+((r.release||r.closed)?'<aside class="review-record"><b>'+h(currentStatus(r))+' · '+h(date((r.release||r.closed).time))+'</b><p>'+h(((r.release||r.closed).actor||"Legacy entry")+" · "+(r.release||r.closed).note)+'</p></aside>':'')+attribution+
 '<div class="details"><div class="col detail-document"><section class="panel" id="document-panel"><div class="paneltitle"><h2>'+ic("file",16)+' Source document</h2>'+button("getpdf","Download","download","sm")+'</div><div class="pdfstage"><div class="pdfsheet" id="pdfsheet"><div class="portrait-msg">Opening saved PDF…</div></div></div><div class="pdfnav"><button class="iconbtn" data-act="prev" aria-label="Previous page" disabled>'+ic("back",15)+'</button><span id="page-info"></span><button class="iconbtn" data-act="next" aria-label="Next page" disabled>'+ic("arrow",15)+'</button></div></section>'+
 '<section class="panel"><div class="paneltitle"><h2>'+ic("pulse",16)+' Processing trace</h2></div><ol class="trail">'+r.trace.map(t=>'<li><span class="stepdot">'+ic("tick",13)+'</span><span><b>'+h(t.label)+'</b><small>'+h(t.detail)+'</small></span><em>'+h((t.ms/1000).toFixed(2))+' s</em></li>').join("")+'</ol></section></div>'+
 '<div class="col">'+rowsDetail(r)+itemPanel(r)+balancePanel(r)+decisionEvidence(r)+'<section class="panel"><div class="paneltitle"><h2>'+ic("shield",16)+' Decision checks</h2></div><ul class="facts">'+r.checks.map(c=>'<li><b>'+h(c.name)+'</b><small>'+h(c.text)+'</small></li>').join("")+r.reasons.map(v=>'<li>'+h(v)+'</li>').join("")+'</ul></section></div></div>';
}
let pdfRenderToken=0;
async function drawPage(){const doc=currentPDF,el=$("#pdfsheet");if(!doc||!el)return;const rendering=++pdfRenderToken;
 const p=await doc.getPage(pdfPage),v=p.getViewport({scale:Math.min(2.2,1300/p.getViewport({scale:1}).width)}),canvas=document.createElement("canvas");canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height);canvas.setAttribute("aria-label","Invoice source, page "+pdfPage);
 await p.render({canvas,viewport:v}).promise;
 if(rendering!==pdfRenderToken||doc!==currentPDF||!el.isConnected)return;
 el.replaceChildren(canvas);if(selectedLine&&selectedLine.page===pdfPage&&Number.isFinite(selectedLine.x)){const l=selectedLine,m=document.createElement("div");m.className="mark";m.style.left=Math.max(0,l.x*100-.45)+"%";m.style.top=Math.max(0,l.y*100-.3)+"%";m.style.width=Math.min(100,(l.w*100)+.9)+"%";m.style.height=(l.h*100+.65)+"%";el.append(m)}
 $("#page-info").textContent="Page "+pdfPage+" of "+doc.numPages;document.querySelector('[data-act="prev"]').disabled=pdfPage<=1;document.querySelector('[data-act="next"]').disabled=pdfPage>=doc.numPages;
}
async function loadSource(id,token){try{const blob=await getFile(id);if(token!==viewToken)return;const doc=await pdfOpen(blob);if(token!==viewToken){await doc.destroy();return}currentPDF=doc;await drawPage()}catch{if(token===viewToken&&$("#pdfsheet"))$("#pdfsheet").innerHTML='<div class="portrait-msg">Preview unavailable. Download the stored PDF to inspect it.</div>'}}
async function render(){
 if(busy&&live){if(route().name!=="live")historyAPI("live");return}
 disposeChart?.();disposeChart=null;const token=++viewToken;++pdfRenderToken;if(currentPDF){const old=currentPDF;currentPDF=null;old.destroy().catch(()=>{})}pdfPage=1;selectedLine=null;
 const {name,id}=route();if(storageError){shell("overview",heading("Workspace unavailable")+'<p class="notice err">'+h(storageError)+'</p>'+button('workspace','Workspace access','layers'));return}
 if(name==="live"&&!busy){historyAPI("history");return render()}
 if(name==="run"){const r=data.runs.find(v=>v.id===id);if(!r){shell("history",heading("Run unavailable","Open the workspace that processed this invoice.")+link("history","Open run history"));return}shell(name,detail(r));loadSource(id,token);return}
 if(name==="analytics"){shell(name,'<div id="analytics-view"></div>');const {analytics}=await import("./analytics.mjs");if(token===viewToken)disposeChart=analytics($("#analytics-view"),data,h,(vendor,currency)=>{historyVendor=vendor;historyCurrency=currency;query="";filter="all";go("history")});return}
 shell(name,({overview,history,orders,samples:library}[name]||overview)());if(name==="orders"&&id)showTerms(decodeURIComponent(id));
}
function saveBlob(blob,name){const a=document.createElement("a"),url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),15000)}
function csvDialog(){dialog("Import purchase orders",'<p class="note">Import the order register or replace item terms for the orders listed in your file. For terms, remaining_quantity is the quantity left after prior commitments, before reservations here. Use amounts in major currency units. Previously booked invoices belong in <b>already_committed</b>. Folio calculates reservations from this workspace separately.</p><a class="linkbtn" href="sample-orders.csv" download>Order template '+ic("download",14)+'</a> · <a class="linkbtn" href="sample-items.csv" download>Item template</a><button class="dropzone" data-act="choosecsv">'+ic("table",20)+'<br><b>Choose CSV file</b></button><details class="pastebox"><summary>Paste rows from Google Sheets or Excel</summary><label for="paste-orders">Copy all columns, including the header row.</label><textarea id="paste-orders" rows="5" spellcheck="false" placeholder="Paste spreadsheet rows here"></textarea>'+button("pastecsv","Preview rows","table","sm")+'</details>')}
async function receiveCSV(f){try{if(f.size>1024*1024)throw Error("Choose a CSV smaller than 1 MB.");const source=await f.text();csvItems=source.split(/\r?\n/,1)[0].includes("remaining_quantity");csvPending=csvItems?parseTerms(source):parseOrders(source);
 if(csvItems){dialog("Review item terms",'<p class="note">Replace the complete item list for these orders. Orders with active reservations are protected.</p><ul class="facts">'+csvPending.map(o=>'<li><b>'+h(o.id)+'</b><small>'+h(o.terms.map(t=>t.description+" × "+t.qty/1000).join(", "))+'</small></li>').join('')+'</ul>'+button("confirmcsv","Import item terms","tick","dark"));return}const updates=csvPending.filter(p=>data.orders.some(o=>o.id===p.id)).length;
 dialog("Review CSV import",'<p class="note">'+h(f.name)+' contains '+csvPending.length+' valid orders. This will add '+(csvPending.length-updates)+' and update '+updates+'.</p><div class="panel listwrap"><table class="tbl"><thead><tr><th>Order</th><th>Vendor</th><th>Approved</th></tr></thead><tbody>'+csvPending.slice(0,8).map(p=>'<tr><td>'+h(p.id)+'</td><td>'+h(p.vendor)+'</td><td>'+cash(p.limit,p.currency)+'</td></tr>').join("")+'</tbody></table></div><div class="actionrow feature-actions">'+button("confirmcsv","Import "+csvPending.length+" orders","tick","dark")+button("close","Cancel","x")+'</div>');
 }catch(e){csvPending=null;dialog("Check CSV file",'<p class="notice err">'+h(e.message)+'</p>'+button("csv","Choose another file","upload"))}}
const actorInput=()=>'<label class="note-label">Reviewer name (self-reported)<input class="key-input" id="action-actor" maxlength="80" required value="'+h(sessionStorage.getItem("folio-reviewer")||"")+'"></label>';
function actor(){const name=$("#action-actor").value.trim();if(!name)throw Error("Enter your reviewer name.");sessionStorage.setItem("folio-reviewer",name);return name}
function showOrderReview(run) {
  const options = run.candidates.map(id => {
    const po = data.orders.find(order => order.id === id);
    if (!po) return "";
    const available = cash(po.limit-po.committed-reserved(po,data.runs),po.currency);
    return '<label class="order-option"><input required type="radio" name="chosen" value="'+h(id)+'"><span><b>'+h(id)+'</b><small>'+h(po.vendor)+'</small></span><span>'+h(available)+' available</span></label>';
  }).join("");
  const sampleReply = run.origin === "Sample library · Missing PO reference"
    && run.fields.invoice?.value === "NS-1080"
    ? '<details class="sample-reply"><summary>Read sample vendor reply</summary><p><b>Northline Studio · Invoice NS-1080</b></p><p>“The ₹9,500 on NS-1080 is for PO-2203. We left the order number off the invoice.”</p><small>Fictional correspondence supplied with this demo case.</small></details>'
    : "";
  dialog("Resolve PO reference", '<form id="order-review"><p class="note">Choose the order confirmed for '+h(run.fields.invoice.value)+'. Folio will check its current balance and record a linked decision.</p>'+sampleReply+'<fieldset><legend>Confirmed purchase order</legend>'+options+'</fieldset>'+actorInput()+'<label class="note-label" for="review-note">How did you confirm this reference?</label><textarea id="review-note" name="note" required maxlength="320" rows="2"></textarea><div class="actionrow feature-actions"><button class="btn ink-btn" type="submit">Save and recheck invoice</button></div></form>');
}
document.addEventListener("submit", async event => {
  if (event.target.id !== "order-review") return;
  event.preventDefault();
  const form = event.target;
  const values = new FormData(form);
  const submit = form.querySelector("button[type=submit]");
  submit.disabled = true;
  try {
    const result = await reviewOrder(currentRun().id, values.get("chosen"), values.get("note"),actor());
    await refresh();
    modal.close();
    go("run/"+result.id);
  } catch (err) {
    submit.disabled = false;
    toast(err.message);
  }
});
function workspaceDialog(){
 const key=sharedKey();
 dialog(key?"Shared workspace":"Workspace access",key?'<p class="note">Anyone with this access key can open the same PDFs, orders and review history on another device. Keep a copy before closing this tab.</p><details><summary>Show access key</summary><code class="workspace-key">'+h(key)+'</code></details><div class="actionrow feature-actions">'+button("copykey","Copy workspace key","copy","dark")+button("localspace","Return to local desk","back")+'</div>':'<p class="note">Your local desk saves PDFs and runs in this browser. Create a separate shared desk for a team, or open one with its access key. A new shared desk starts with the sample orders and an empty history.</p>'+button("newspace","Create shared workspace","layers","dark")+'<hr><label class="note-label" for="workspace-key">Existing workspace key</label><input type="password" autocomplete="off" id="workspace-key" class="key-input" placeholder="Paste the 64-character key">'+button("joinspace","Open shared workspace","book"));
}
function currentRun(){return data.runs.find(r=>r.id===route().id)}
document.addEventListener("click",async e=>{const btn=e.target.closest("[data-act]");if(!btn)return;const a=btn.dataset.act;
 try{

 if(a==="close"){modal.close();return}
 if(a==="advance"||a==="autofinish"){if(a==="autofinish")guided=false;if(advance)advance();return}
 if(busy)return;
 if(a==="filterruns"){historyVendor="";historyCurrency="";query="";filter=btn.dataset.key;go("history")}
 else if(a==="clearvendor"){historyCurrency="";historyVendor="";render()}
 else if(a==="correct"){const r=currentRun();dialog("Correct extracted field",'<p class="note">Read the value from the original PDF. Folio records your transcription, source page and reason and reruns the checks.</p>'+actorInput()+
  '<label>Field<select id="correction-field" class="key-input">'+Object.entries({vendor:"Vendor",invoice:"Invoice number",date:"Date",po:"PO reference",total:"Payable total in major units",currency:"Currency"}).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join("")+'</select></label>'+
  '<label>Corrected value<input class="key-input" id="correction-value" maxlength="150"></label><label>Source page<input class="key-input" id="correction-page" type="number" min="1" max="'+r.pages+'" value="'+pdfPage+'"></label>'+
  '<label>Exact source quotation<input class="key-input" id="correction-quote" maxlength="320"></label><label>Reason<input class="key-input" id="correction-note" maxlength="320"></label>'+button("recheck","Save correction and recheck","tick","dark"))}
 else if(a==="recheck"){
  const id=currentRun().id,input={actor:actor(),field:$("#correction-field").value,value:$("#correction-value").value,page:Number($("#correction-page").value),
    quote:$("#correction-quote").value,note:$("#correction-note").value};
  btn.disabled=true;btn.textContent="Reading source and rechecking…";busy=true;
  try{const doc=await readDocument(await getFile(id),msg=>{btn.textContent=msg});const next=await correctRun(id,doc,input);await refresh();modal.close();go("run/"+next.id)}
  finally{busy=false;btn.disabled=false;btn.textContent="Save correction and recheck"}
 }
 else if(a==="receiptimport")dialog("Import goods receipts",'<p class="note">Import receipts for goods received but not already billed outside Folio. Include the receipt reference and quantity for each ordered item.</p><a href="sample-receipts.csv" download>Download receipt template</a>'+actorInput()+
   '<label>Receipt CSV<input class="key-input" type="file" accept=".csv,text/csv" id="receipt-file"></label>'+button("savereceipts","Import goods receipts","upload","dark"));
 else if(a==="savereceipts"){const file=$("#receipt-file").files[0];if(!file||file.size>1024*1024)throw Error("Choose a receipt CSV smaller than 1 MB.");
  btn.disabled=true;try{const updated=await importReceipts(await file.text(),actor());await refresh();modal.close();render();toast(updated?"Goods receipts recorded. Recheck held invoices after delivery.":"Receipts already recorded.")}finally{btn.disabled=false}}
 else if(a==="policy"){const po=data.orders.find(order=>order.id===btn.dataset.id);dialog(po.id+" · Matching policy",actorInput()+
   '<label class="guide-switch"><input id="require-receipt" type="checkbox" '+(po.requireReceipt?"checked":"")+'> Require receipt quantities for this order</label>'+
   '<label>Payable rounding tolerance (INR, ₹0–₹10)<input id="rounding" class="key-input" type="number" min="0" max="10" step=".01" value="'+(po.roundingPaise||0)/100+'"></label>'+
   '<p class="note">Applies only to a small payable-total discrepancy after item extensions and tax reconcile. PO limits and agreed unit prices are strict.</p>'+button("savepolicy","Save policy","tick","dark",'data-id="'+h(po.id)+'"'))}
 else if(a==="savepolicy"){btn.disabled=true;try{await updatePolicy(btn.dataset.id,$("#require-receipt").checked,$("#rounding").value,actor());await refresh();showTerms(btn.dataset.id)}finally{btn.disabled=false}}
 else if(a==="terms")showTerms(btn.dataset.id);
 else if(a==="workspace")workspaceDialog();
 else if(a==="newspace"||a==="joinspace"||a==="localspace"){const input=$("#workspace-key")?.value??"";busy=true;btn.disabled=true;try{if(a==="localspace")disconnectWorkspace();else await connectWorkspace(a==="newspace"?null:input);await refresh();storageError="";historyVendor="";historyCurrency="";filter="all";query="";historyAPI("overview");await render();workspaceDialog()}finally{busy=false;btn.disabled=false}}
 else if(a==="copykey"){await navigator.clipboard.writeText(sharedKey());toast("Access key copied.")}
 else if(a==="assign"||a==="book"){dialog(a==="book"?"Record procurement posting":"Assign open hold",actorInput()+(a==="book"?'<label>Posting reference<input id="posting" class="key-input" maxlength="100"></label>':'<label>Owner<input id="owner" class="key-input" maxlength="80"></label><label>Due date<input id="due" type="date" class="key-input"></label>')+button("manage","Save","tick","dark","data-mode="+a))}
 else if(a==="manage"){btn.disabled=true;try{await manageRun(currentRun().id,btn.dataset.mode,actor(),$("#owner")?.value,$("#due")?.value,$("#posting")?.value);await refresh();modal.close();render()}finally{btn.disabled=false}}
 else if(a==="closure"){const r=currentRun();dialog(activeReservation(r)?"Release reservation":"Close hold",'<p class="note">'+(activeReservation(r)?"Return this invoice’s balance and item quantities to the order.":"Remove this hold from the open queue.")+' The original decision and your note stay in run history.</p>'+actorInput()+'<label class="note-label" for="closure-note">Reason</label><textarea id="closure-note" rows="3" maxlength="320"></textarea>'+button("saveclosure","Save decision note","tick","dark"))}
 else if(a==="saveclosure"){btn.disabled=true;try{await closeRun(currentRun().id,$("#closure-note").value,actor());await refresh();modal.close();render()}finally{btn.disabled=false}}
 else if(a==="selectorder")showOrderReview(currentRun());
 else if(a==="upload")uploadPicker();else if(a==="choosepdf")$("#pdfinput").click();else if(a==="pick")samplePicker();else if(a==="sample")await launch(btn.dataset.key,true);
 else if(a==="csv")csvDialog();else if(a==="choosecsv")$("#csvinput").click();
 else if(a==="pastecsv"){const raw=$("#paste-orders").value.trim();if(!raw){toast("Paste the header row and at least one order.");return}if(raw.length>1024*1024)throw Error("Paste up to 1 MB of order data.");let csv=raw;if(raw.split(/\r?\n/,1)[0].includes("\t"))csv=raw.split(/\r?\n/).map(row=>row.split("\t").map(cell=>'"'+cell.replaceAll('"','""')+'"').join(",")).join("\n");await receiveCSV(new File([csv],"Pasted spreadsheet rows",{type:"text/csv"}))}
 else if(a==="confirmcsv"&&csvPending){btn.disabled=true;try{const n=await (csvItems?importItemTerms:importOrders)(csvPending);csvPending=null;await refresh();modal.close();go("orders");toast("Updated "+n+" purchase orders.")}finally{btn.disabled=false}}
 else if(a==="audit"){const r=currentRun();saveBlob(new Blob([JSON.stringify(r,null,2)],{type:"application/json"}),"folio-"+r.id+".json")}
 else if(a==="getpdf"){const r=currentRun();saveBlob(await getFile(r.id),r.fileName)}
 else if(a==="evidence"){const line=currentRun()?.fields[btn.dataset.key]?.line;if(!line)return;selectedLine=line;pdfPage=line.page;await drawPage();$("#document-panel")?.scrollIntoView({behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"instant":"smooth",block:"nearest"});toast("Source on page "+line.page+" · "+line.text)}
 else if(a==="prev"||a==="next"){if(currentPDF){pdfPage=Math.max(1,Math.min(currentPDF.numPages,pdfPage+(a==="next"?1:-1)));selectedLine=null;await drawPage()}}
 else if(a==="ledger"){const r=currentRun(),p=r.po;const seed=(p.openingInvoices||[]).map(v=>'<li><b>'+h(v.number)+' · '+cash(v.amount,p.currency)+'</b><a href="samples/'+h(v.file)+'" target="_blank" rel="noopener">Open booked invoice ↗</a></li>');
 const held=(r.reservedRuns||[]).map(v=>'<li><b>'+h(v.number)+' · '+cash(v.amount,p.currency)+'</b>'+link("run/"+v.id,"Open saved run")+'</li>');dialog("Prior invoices · "+p.id,'<p class="note">Commitments and reservations recorded before this decision.</p><ul class="facts">'+seed.concat(held).join("")+'</ul>')}
 }catch(err){dialog("Action needs attention",'<p class="notice err">'+h(err.message)+'</p>'+button("close","Close","x"))}
});
$("#pdfinput").addEventListener("change",e=>{const f=e.target.files[0];e.target.value="";if(f)launch(f)});
$("#csvinput").addEventListener("change",e=>{const f=e.target.files[0];e.target.value="";if(f)receiveCSV(f)});
document.addEventListener("input",e=>{if(e.target.id==="run-search"){query=e.target.value;$("#history-rows").innerHTML=runTable(historyRows(),"No matching runs","Try a different search.")}});
document.addEventListener("change",e=>{if(e.target.id==="status-filter"){filter=e.target.value;$("#history-rows").innerHTML=runTable(historyRows(),"No matching runs","Try a different filter.")}});
document.addEventListener("dragover",e=>{if(e.dataTransfer?.types?.includes("Files")){e.preventDefault();e.target.closest("[data-drop]")?.classList.add("drag")}});
document.addEventListener("dragleave",e=>e.target.closest?.("[data-drop]")?.classList.remove("drag"));
document.addEventListener("drop",e=>{if(!e.dataTransfer?.files?.length)return;e.preventDefault();const t=e.target.closest("[data-drop]");if(t){t.classList.remove("drag");launch(e.dataTransfer.files[0])}});
modal.addEventListener("click",e=>{if(e.target===modal)modal.close()});
window.addEventListener("hashchange",()=>{if(modal.open)modal.close();render();window.scrollTo(0,0)});
window.addEventListener("focus",async()=>{if(!busy&&!modal.open){try{await refresh();if(["overview","history","orders","analytics"].includes(route().name)&&document.activeElement?.tagName!=="INPUT")render()}catch{}}});
try{await refresh()}catch(e){storageError=e.message}await render();
