import {inspectGST,receiptShortfalls} from "./policy.mjs";
import {reconcile,payableDiscrepancy,seededTerms,itemChecks,itemKey,minor,quantity} from "./reconcile.mjs";
export const initialOrders = [
  {id:"PO-2201",vendor:"Northline Studio",currency:"INR",limit:8500000,committed:2000000},
  {id:"PO-2202",vendor:"Orbis Supply Co",currency:"INR",limit:10000000,committed:6500000,openingInvoices:[{number:"OR-7532",amount:4000000,file:"orbis-or-7532.pdf"},{number:"OR-7624",amount:2500000,file:"orbis-or-7624.pdf"}]},
  {id:"PO-2203",vendor:"Northline Studio",currency:"INR",limit:6000000,committed:1000000},
  {id:"PO-2204",vendor:"Atlas Paperworks",currency:"INR",limit:4800000,committed:0}
];
for(const po of initialOrders)po.terms=seededTerms(po);
Object.assign(initialOrders.find(po=>po.id==="PO-2204"),{requireReceipt:true,receipts:[{reference:"GRN-2204-01",description:"Letterhead pack",qty:6000}]});
export const samples = [

  {key:"standard",name:"Standard invoice",file:"northline-ns-1048.pdf",icon:"file",tone:"green",vendor:"Northline Studio",note:"A clean invoice with a matching purchase order.",tag:"Happy path"},
  {key:"overage",name:"Split billing",file:"orbis-or-7791.pdf",icon:"layers",tone:"amber",vendor:"Orbis Supply Co",note:"Prior invoices have used part of the order balance.",tag:"Balance check"},
  {key:"duplicate",name:"Reformatted copy",file:"northline-ns-1048-copy.pdf",icon:"copy",tone:"violet",vendor:"Northline Studio",note:"Records the original first if needed, then checks the copy.",tag:"Duplicate check"},
  {key:"ambiguous",name:"Missing PO reference",file:"northline-ns-1080.pdf",icon:"branch",tone:"blue",vendor:"Northline Studio",note:"Two open orders belong to the same vendor.",tag:"Match review"},
  {key:"scan",name:"Scanned invoice",file:"northline-scan-ns-1110.pdf",icon:"scan",tone:"rose",vendor:"Northline Studio",note:"An image-only PDF read with on-device English OCR.",tag:"OCR"},
  {key:"changed",name:"Changed invoice copy",file:"northline-changed-copy-ns-1048.pdf",icon:"copy",tone:"rose",note:"Compare a revised total to the first accepted NS-1048.",tag:"Amount variance"},
  {key:"arithmetic",name:"Incorrect payable total",file:"northline-arithmetic-ns-1210.pdf",icon:"table",tone:"amber",note:"The printed amount conflicts with the sum of the two services.",tag:"Arithmetic"},
  {key:"wrongitems",name:"Items outside the order",file:"northline-wrong-items-ns-1211.pdf",icon:"layers",tone:"rose",note:"Furniture appears on an order for design services.",tag:"Item match"},
  {key:"alternate",name:"Alternate invoice layout",file:"northline-alternate-layout-ns-1212.pdf",icon:"file",tone:"green",note:"A billing statement with its currency in the table header.",tag:"Field extraction"},
  {key:"receipt",name:"Partial delivery",file:"atlas-partial-delivery.pdf",icon:"layers",tone:"amber",note:"Ten packs billed against six received. The order and amount both allow ten.",tag:"Goods receipt"}
];
export const statuses = {ready:"Ready for approval",review:"Needs review",duplicate:"Duplicate"};
export function norm(s){return String(s??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim()}
export function cash(cents,currency="INR"){return new Intl.NumberFormat(currency==="INR"?"en-IN":"en-US",{style:"currency",currency,minimumFractionDigits:cents%100?2:0,maximumFractionDigits:2}).format(cents/100)}
export function fromDecimal(s){
  const v=String(s??"").trim();
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(v))return null;
  const [a,b=""]=v.replaceAll(",","").split(".");const n=Number(a)*100+Number(b.padEnd(2,"0"));
  return Number.isSafeInteger(n)&&n<1e13?n:null;
}
const codes={INR:"INR","₹":"INR",Rs:"INR",USD:"USD",EUR:"EUR","€":"EUR",GBP:"GBP","£":"GBP"};
export const validCurrency=c=>["INR","USD","EUR","GBP"].includes(c);
export function dateOK(s){
  const clean=String(s??"").trim();
  const numeric = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  const named=/^(\d{1,2})[ -]([A-Za-z]{3,9})[ ,\-]+(\d{4})$/.exec(clean);
  const indian=/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(clean);
  const usNamed=/^([A-Za-z]{3,9})[ ](\d{1,2}),? +([0-9]{4})$/.exec(clean);
  if(usNamed)return dateOK(usNamed[2]+" "+usNamed[1]+" "+usNamed[3]);
  let y,m,d;
  if(numeric){[,y,m,d]=numeric}else if(named){d=named[1];y=named[3];m=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(named[2].toLowerCase().slice(0,3))+1}else if(indian){d=indian[1];m=indian[2];y=indian[3]}else return false;
  const date=new Date(Date.UTC(+y,+m-1,+d));return date.getUTCFullYear()===+y&&date.getUTCMonth()+1===+m&&date.getUTCDate()===+d;
}
const INV_RE=/^(?:(?:commercial\s+|tax\s+|supply\s+)?(?:invoice|bill)\s*(?:number|no\.?|id|#)|inv\.?\s*(?:no\.?|#)|invoice\s*#)\s*[:#-]?\s*(.*)$/i;
const DATE_RE=/^(?:invoice date|date of issue|issue date|issued on|bill date|date)\s*[:#-]?\s*(.*)$/i;
const PO_RE=/^(?:purchase order(?:\s*(?:number|no\.?|#|reference|ref\.?))?|p\.?o\.?\s*(?:number|no\.?|#|reference|ref\.?)|order reference|order ref\.?)\s*[:#-]?\s*(.*)$/i;
const CURR_RE=/^(?:billing\s+|settlement\s+|invoice\s+)?currency\s*[:#-]?\s*(.*)$/i;
const VENDOR_RE=/^(?:vendor(?: name)?|supplier(?: name)?|seller|billed by|from)\s*[:#-]?\s*(.*)$/i;

function isAnyHeaderLabel(text){
  const t=String(text??"").trim();
  return INV_RE.test(t)||DATE_RE.test(t)||PO_RE.test(t)||CURR_RE.test(t)||VENDOR_RE.test(t)||/^(?:billed to|bill to|consignee|buyer|customer|invoiced to)/i.test(t);
}

function rightOfLabel(lines,label,validate){
  const aligned=lines.filter(l=>l.page===label.page&&l.x>=label.x+(label.w||0)-.006&&l!==label&&Math.abs((l.y+l.h)-(label.y+label.h))<.008).sort((a,b)=>a.x-b.x);
  for(const line of aligned){
    if(isAnyHeaderLabel(line.text)||/^(?:net payable|payable total|total|amount due)\b/i.test(line.text))break;
    const value=line.text.split(/\s+(?=(?:consignee(?:\s*\/\s*buyer)?|buyer|bill(?:ed)? to):)/i)[0].trim();
    if(validate(value))return {...line,text:value};
    break;
  }
  return null;
}

function findColumnBelow(lines, headerLine, validate){
  if(!Number.isFinite(headerLine.x)||!Number.isFinite(headerLine.y))return null;
  const cx=headerLine.x + (headerLine.w||0)/2;
  const candidates=lines
    .filter(l=>l.page===headerLine.page && l!==headerLine && Number.isFinite(l.y) && l.y>headerLine.y+0.002 && l.y-headerLine.y<0.09)
    .map(l=>{
      const lcx=l.x + (l.w||0)/2;
      const horizOverlap=(l.x <= headerLine.x + (headerLine.w||0.12) + 0.03) && (l.x + (l.w||0.05) >= headerLine.x - 0.03);
      return {l, dx:Math.abs(lcx-cx), dy:l.y-headerLine.y, horizOverlap};
    })
    .filter(c=>c.horizOverlap || c.dx<0.12)
    .sort((a,b)=>a.dy-b.dy || a.dx-b.dx);
  for(const c of candidates){
    const txt=c.l.text.trim();
    if(!txt || isAnyHeaderLabel(txt))continue;
    if(validate(txt))return c.l;
  }
  return null;
}

export function extract(lines,orders){
  const fields={},issues=[]; const put=(k,v,l)=>{fields[k]={value:v,line:l}};
  function labelled(key,re,validate=()=>true,transform=v=>v){
    const found=new Set();
    const check=v=>validate(transform(v));
    for(let i=0;i<lines.length;i++){
      const l=lines[i];const m=l.text.match(re);if(!m)continue;
      let v=(m[1]||"").trim(),e=l;
      if(!v){
        const colMatch=rightOfLabel(lines,l,check)||findColumnBelow(lines,l,check);
        if(colMatch){e=colMatch;v=e.text.trim();}
        else if(!Number.isFinite(l.y)&&lines[i+1]?.page===l.page && !isAnyHeaderLabel(lines[i+1].text)){e=lines[i+1];v=e.text.trim();}
      }
      v=transform(v);
      if(v&&validate(v)){found.add(norm(v));if(!fields[key])put(key,v,e)}
    }
    if(found.size>1)issues.push("The document contains conflicting "+({invoice:"invoice numbers",vendor:"vendor names",date:"invoice dates",po:"purchase-order references"}[key])+".");
  }
  const normalizeId=v=>v.replace(/\s*-\s*/g,"-");
  labelled("vendor",VENDOR_RE,v=>!/^(?:invoice|buyer|address|bill to)\b/i.test(v));
  if(!fields.vendor){
    const header=lines.filter(l=>l.page===1).slice(0,22);
    const buyer=header.find(l=>/^(?:billed to|bill to|consignee|buyer|customer|invoiced to)\b/i.test(l.text));
    const matches=[];
    for(const line of header){
      if(line===buyer)break;
      const title=line.text.replace(/\s+(?:tax|supply|commercial)?\s*invoice\s*$/i,"");
      const known=orders.find(p=>norm(p.vendor)===norm(title));
      if(known)matches.push({value:known.vendor,line});
    }
    if(new Set(matches.map(m=>norm(m.value))).size===1)put("vendor",matches[0].value,matches[0].line);
  }
  labelled("invoice",INV_RE,v=>/^[A-Za-z0-9][A-Za-z0-9./-]{1,49}$/.test(v) && !isAnyHeaderLabel(v),normalizeId);
  labelled("date",DATE_RE,dateOK);
  labelled("po",PO_RE,v=>/^[A-Za-z0-9][A-Za-z0-9./-]{1,49}$/.test(v) && !isAnyHeaderLabel(v),normalizeId);
  if(!fields.po){
    const matches=lines.map(l=>[l,l.text.match(/\b(PO\s*[-–]\s*\d[\w-]*)\b/i)]).filter(v=>v[1]);
    const clean=m=>m.replace(/\s*[-–]\s*/g,"-");
    const ids=new Set(matches.map(v=>norm(clean(v[1][1]))));
    if(ids.size===1)put("po",clean(matches[0][1][1]),matches[0][0]);
    else if(ids.size>1)issues.push("The invoice references more than one purchase order.");
  }
  if(!fields.po&&lines.some(l=>/^(?:purchase order|p\.?o\.? (?:ref|number|no)|order ref)[^:]{0,12}:\s*\S/i.test(l.text)))issues.push("The stated purchase-order reference needs verification.");

  // Currency detection (inline label, column below label, or table header)
  labelled("currency",CURR_RE,v=>Boolean(codes[v.toUpperCase()]||codes[v]||/^rs\.?$/i.test(v)));
  if(fields.currency){
    const tok=fields.currency.value.replace(".","");
    fields.currency.value=codes[tok.toUpperCase()]||codes[tok]||"INR";
  }

  const totalLabelRe=/^(?:grand total|total (?:due|amount|payable)|invoice total|amount (?:due|payable)|balance due|net payable(?: total)?|payable total|total)\b/i;
  const explicit=lines.filter(l=>totalLabelRe.test(l.text));
  const headerCurrencies=lines.filter(l=>/price|amount|rate|extension/i.test(l.text)).flatMap(l=>l.text.toUpperCase().match(/\b(?:INR|USD|EUR|GBP)\b/g)||[]);
  const documentCurrencies=[...new Set(headerCurrencies)];
  const possible=[];
  for(const l of explicit){
    let ln=l;
    let v=l.text.replace(totalLabelRe,"").replace(/^\s*[:=]?\s*/,"").trim();
    if(!v){
      const isAmount=txt=>/^(?:(INR|USD|EUR|GBP|₹|€|£|Rs\.?)\s*)?[\d,]+(?:\.\d{1,2})?(?:\s*(INR|USD|EUR|GBP))?$/i.test(txt);
      const below=rightOfLabel(lines,l,isAmount)||findColumnBelow(lines,l,isAmount);
      if(below){ln=below;v=below.text.trim();}
      else{
        const next=lines[lines.indexOf(l)+1];
        if(!Number.isFinite(l.y)&&next?.page===l.page){ln=next;v=next.text.trim();}
      }
    }
    const match=v.match(/^(?:(INR|USD|EUR|GBP|₹|€|£|Rs\.?)\s*)?([\d,]+(?:\.\d{1,2})?)(?:\s*(INR|USD|EUR|GBP))?$/i);
    if(!match)continue;
    const token=(match[1]||match[3]||fields.currency?.value||(documentCurrencies.length===1?documentCurrencies[0]:"")).trim().replace(".","");
    const currency=codes[token.toUpperCase()]||codes[token]||(/^rs$/i.test(token)?"INR":null);
    const amount=fromDecimal(match[2]);
    if(amount!==null)possible.push({amount,currency,ln});
  }
  if(possible.length){
    const {amount,currency,ln}=possible[0];
    put("total",amount,ln);
    if(currency && !fields.currency)put("currency",currency,ln);
    else if(currency && fields.currency && fields.currency.value!==currency){
      issues.push("The stated currency conflicts with the payable total.");
    }
    if(possible.some(p=>p.amount!==amount||(p.currency&&currency&&p.currency!==currency)))issues.push("The document contains conflicting payable totals.");
  }
  if(lines.some(l=>/^\s*pro\s*forma\b/i.test(l.text)))issues.push("Pro forma documents require review.");
  if(lines.some(l=>/\b(?:credit note|credit memo)\b/i.test(l.text)))issues.push("Credit notes require a separate accounts payable review.");
  const arithmetic=reconcile(lines,fields.total?.value);
  return {fields,issues,arithmetic,gst:fields.currency?.value==="INR"?inspectGST(lines):[]};
}
export const activeReservation = run => run.status==="ready" && !run.booked && !run.release;
export const openHold = (run,runs) => run.status==="review" && !run.closed && !runs.some(next=>next.parentId===run.id);
export function reserved(po,runs){return runs.filter(r=>activeReservation(r)&&r.po?.id===po.id).reduce((x,r)=>x+r.fields.total.value,0)}
const ambiguousOrder = "Multiple open purchase orders match the vendor and currency.";
export function canChooseOrder(run) {
  return run?.status === "review" && !run.fields.po && run.candidates?.length > 1
    && run.issues.length === 1 && run.issues[0] === ambiguousOrder;
}
export function decide(parsed,orders,runs,reviewedOrderId){
  const f=parsed.fields,v=k=>f[k]?.value;const issues=[...parsed.issues],reasons=[];const checks=[];
  for(const k of ["vendor","invoice","date","total","currency"]){if(v(k)==null)issues.push("Missing or unreadable "+({invoice:"invoice number",date:"invoice date",total:"payable total"}[k]||k)+".")}
  if(v("total")!=null&&v("total")<=0)issues.push("The payable amount must be positive.");
  const key=s=>String(s??"").normalize("NFKC").trim().toLowerCase();
  const dup=v("invoice")&&v("vendor")&&runs.find(r=>(activeReservation(r)||r.booked)&&norm(r.fields.vendor?.value)===norm(v("vendor"))&&key(r.fields.invoice?.value)===key(v("invoice")));
  const priorSource=orders.filter(p=>norm(p.vendor)===norm(v("vendor"))).flatMap(p=>p.openingInvoices||[]).find(i=>key(i.number)===key(v("invoice")));
  checks.push({name:"Invoice identity",text:(dup||priorSource)?"Vendor and invoice number match an earlier accepted run.":v("vendor")&&v("invoice")?"No prior accepted invoice has this vendor and number.":"Vendor and invoice number are required."});
  const vendorOrders=orders.filter(p=>norm(p.vendor)===norm(v("vendor")));
  const candidates=vendorOrders.filter(p=>p.currency===v("currency")&&p.limit-p.committed-reserved(p,runs)>0);
  let po=v("po")?orders.find(p=>key(p.id)===key(v("po"))):null;
  if(v("po")&&!po)issues.push("The referenced order "+v("po")+" is absent from the register.");
  if (!v("po") && reviewedOrderId) {
    po = candidates.find(order => order.id === reviewedOrderId);
    if (!po) throw Error("This order is no longer open for the invoice vendor and currency. Reopen the purchase-order register.");
    reasons.push("The analyst linked " + po.id + " after reviewing the missing reference.");
  } else if(!v("po")){if(candidates.length===1&&!parsed.issues.some(x=>x.includes("more than one purchase order"))){po=candidates[0];reasons.push("Matched the only open order for this vendor and currency.")}else issues.push(candidates.length>1?ambiguousOrder:"A matching open purchase order could not be identified.")}
  if(po&&norm(po.vendor)!==norm(v("vendor")))issues.push("The invoice vendor differs from the purchase order vendor.");
  if(po&&po.currency!==v("currency"))issues.push("The invoice currency differs from the purchase order currency.");
  checks.push({name:"Purchase-order match",text:po?po.id+" · "+po.vendor:(candidates.map(p=>p.id).join(" / ")||"No confirmed order")});
  let balance=null;
  if(po&&v("total")!=null&&po.currency===v("currency")){
    const held=reserved(po,runs),available=po.limit-po.committed-held;balance={limit:po.limit,committed:po.committed,reserved:held,available,invoice:v("total"),after:available-v("total"),currency:po.currency};
    if(balance.after<0)issues.push(cash(-balance.after,po.currency)+" over the remaining PO balance.");
    checks.push({name:"Remaining balance",text:cash(available,po.currency)+" available before this invoice. Zero overage tolerance."});
  }
  const arithmetic=parsed.arithmetic;
  const originalArithmeticIssues=arithmetic?.issues||["Item arithmetic has not been verified. Reprocess the source PDF."];
  const cap=po?.currency==="INR"?po?.roundingPaise||0:0;
  const roundingDifference=Math.abs((v("total")??0)-(arithmetic?.expected??0));
  const allowed=cap>0&&roundingDifference>0&&roundingDifference<=cap&&originalArithmeticIssues.length===1&&originalArithmeticIssues[0]===payableDiscrepancy&&
    arithmetic.items.every(i=>!i.derived)&&arithmetic.adjustments.every(a=>!/^round/i.test(a.name));
  const policySnapshot={version:"2026-12-02.1",roundingPaise:cap,receiptRequired:Boolean(po?.requireReceipt),roundingApplied:allowed?roundingDifference:0};
  const arithmeticIssues=allowed?[]:originalArithmeticIssues;
  if(allowed)reasons.push("Payable rounding difference of "+cash(roundingDifference,"INR")+" is within the order policy.");
  issues.push(...arithmeticIssues);
  checks.push({name:"Invoice arithmetic",text:arithmeticIssues[0]||"Item extensions, adjustments and payable total reconcile."});
  if(po && arithmetic?.items?.length){
    const discrepancies=itemChecks(arithmetic.items,po,runs.filter(r=>activeReservation(r)&&r.po?.id===po.id));
    issues.push(...discrepancies);
    checks.push({name:"Ordered items",text:discrepancies[0]||"Descriptions, prices and remaining quantities match the order."});
  }
  if(po?.requireReceipt){
    const receiptIssues=arithmetic?.items?.length?receiptShortfalls(po,arithmetic.items,runs.filter(r=>(r.booked||activeReservation(r))&&r.po?.id===po.id)):["Item evidence is required for receipt matching."];
    issues.push(...receiptIssues);
    checks.push({name:"Goods receipt",text:receiptIssues.join(" ")||"Received and unbilled quantities cover this invoice."});
  }
  const priorAmount=dup?.fields.total?.value??priorSource?.amount;
  const priorCurrency=dup?.fields.currency?.value??(priorSource?orders.find(order=>order.openingInvoices?.includes(priorSource))?.currency:null);
  const changed=Boolean((dup||priorSource) && (priorAmount!==v("total") || priorCurrency!==v("currency")));
  const variance=changed?{priorAmount,priorCurrency,currentAmount:v("total"),currentCurrency:v("currency"),delta:priorCurrency===v("currency")&&v("total")!=null?v("total")-priorAmount:null}:null;
  const differences=[];
  if(dup){
    const rows=a=>(a?.items||[]).map(i=>JSON.stringify([itemKey(i.description),i.qty,i.price,i.amount])).sort();
    if(dup.arithmetic&&JSON.stringify(rows(dup.arithmetic))!==JSON.stringify(rows(arithmetic))){
      const describe=i=>i.description+" × "+i.qty/1000+" at "+cash(i.price,v("currency")||"INR");
      differences.push("Earlier items: "+(dup.arithmetic.items||[]).map(describe).join(", ")+". This copy: "+(arithmetic?.items||[]).map(describe).join(", ")+".");
    }
    if(key(dup.fields.po?.value)!==key(v("po")))differences.push("Purchase-order reference changed.");
    if(key(dup.fields.date?.value)!==key(v("date")))differences.push("Invoice date changed.");
    const adjustments=a=>(a?.adjustments||[]).map(i=>JSON.stringify([itemKey(i.name),i.amount,i.rate??null])).sort();
    if(dup.arithmetic&&JSON.stringify(adjustments(dup.arithmetic))!==JSON.stringify(adjustments(arithmetic)))differences.push("Printed tax or adjustments changed.");
    if(!dup.arithmetic)differences.push("Original item details are unavailable for comparison.");
  }
  issues.push(...differences);
  const status=changed||differences.length?"review":(dup||priorSource)?"duplicate":issues.length?"review":"ready";
  const reason=differences.length?differences.join(" "):changed?"The vendor and invoice number match a prior invoice, but the amount or currency has changed.":priorSource?"This invoice already appears in the opening commitments.":dup?"This vendor and invoice number already appear in an active reservation.":issues[0]||"Invoice arithmetic, ordered items and available balance pass the checks.";
  return {status,reason,differences,variance,policySnapshot,gst:parsed.gst||[],arithmetic:arithmetic||null,issues:[...new Set(issues)],reasons,checks,po:po?{...po}:null,balance,priorId:dup?.id||null,priorSource:priorSource||null,reservedRuns:po?runs.filter(r=>activeReservation(r)&&r.po?.id===po.id).map(r=>({id:r.id,number:r.fields.invoice.value,amount:r.fields.total.value})):[],candidates:!po?candidates.map(p=>p.id):[]};
}
export const csvHeader="po_id,vendor,currency,approved_amount,already_committed";
export function readCSV(text){
  const rows=[];let row=[],cell="",quoted=false,closed=false;const finish=()=>{row.push(cell.trim());cell="";closed=false};
  const source=text.replace(/^\uFEFF/,"");
  for(let i=0;i<source.length;i++){const c=source[i];if(quoted){if(c==='"'&&source[i+1]==='"'){cell+='"';i++}else if(c==='"'){quoted=false;closed=true}else cell+=c;continue}
    if(c==='"'){if(cell.trim()||closed)throw Error("Unexpected quotation mark in CSV.");quoted=true}
    else if(c===",")finish();else if(c==="\n"||c==="\r"){if(c==="\r"&&source[i+1]==="\n")i++;finish();if(row.some(Boolean))rows.push(row);row=[]}
    else if(closed&&c.trim())throw Error("Unexpected text after a quoted CSV value.");else cell+=c;
  }
  if(quoted)throw Error("A quoted CSV field is incomplete.");finish();if(row.some(Boolean))rows.push(row);
  return rows;
}
export function parseOrders(text){
  const rows=readCSV(text);
  const header=rows.shift()||[],keys=csvHeader.split(",");if(header.length!==5||keys.some(k=>!header.includes(k)))throw Error("Use the five column names in the downloadable CSV template.");
  if(!rows.length||rows.length>2000)throw Error("Include between 1 and 2,000 purchase orders.");
  const seen=new Set();return rows.map((r,i)=>{if(r.length!==5)throw Error("Expected five values on row "+(i+2)+".");const vals=Object.fromEntries(header.map((k,j)=>[k,r[j]]));
    const id=vals.po_id.toUpperCase(),vendor=vals.vendor,currency=vals.currency.toUpperCase(),limit=fromDecimal(vals.approved_amount),committed=fromDecimal(vals.already_committed);
    if(!/^[A-Z0-9][A-Z0-9._/-]{0,49}$/.test(id)||!vendor||vendor.length>150||!validCurrency(currency)||limit==null||committed==null||limit<=0||committed>limit||seen.has(id))throw Error("Invalid or duplicate order on row "+(i+2)+". Check ID, vendor, currency and amounts.");
    seen.add(id);return {id,vendor,currency,limit,committed};
  });
}

export const termsHeader="po_id,description,remaining_quantity,unit_price";
export function parseTerms(text){
 const rows=readCSV(text),keys=termsHeader.split(","),headers=rows.shift()||[];
 if(headers.length!==4||keys.some(k=>!headers.includes(k))||!rows.length||rows.length>2000)throw Error("Use the four item-template columns and 1–2,000 rows.");
 const grouped=new Map();
 for(const [index,row] of rows.entries()){
   const field=k=>row[headers.indexOf(k)]||"",id=field("po_id").toUpperCase(),description=field("description"),qty=quantity(field("remaining_quantity")),price=minor(field("unit_price"));
   const terms=grouped.get(id)||[];
   if(row.length!==4||!id||!itemKey(description)||description.length>150||!qty||price===null||price<0||terms.some(t=>itemKey(t.description)===itemKey(description)))throw Error("Invalid quantity, price or repeated item on row "+(index+2)+".");
   terms.push({description,qty,price});grouped.set(id,terms);
 }
 return [...grouped].map(([id,terms])=>({id,terms}));
}
