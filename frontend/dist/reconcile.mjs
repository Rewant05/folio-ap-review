// All prices and totals use integer minor units. Quantities use thousandths of a unit.
const amountToken = /^[-+]?(?:\d+(?:,\d{2,3})*)(?:\.\d{1,2})?$/;
const quantityToken = /^\d+(?:\.\d{1,3})?$/;
const currencyTag = /\b(?:INR|USD|GBP|EUR)\b|[₹£€]/gi;
export const itemKey = name => String(name).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function minor(text) {
  let s=String(text).trim().replace(currencyTag,"").trim();
  if (!amountToken.test(s) || (s.includes(",") && !/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(s))) return null;
  const n=Math.round(Number(s.replaceAll(",",""))*100);
  return Number.isSafeInteger(n)&&Math.abs(n)<1e13?n:null;
}
export function quantity(text) {
  const s=String(text).trim();
  if (!quantityToken.test(s)) return null;
  const n=Math.round(Number(s)*1000);
  return n>0 && Number.isSafeInteger(n) && n<=1e9?n:null;
}
const invoiceTotal=/^(?:grand total|total(?:\s+(?:due|amount|payable))?|invoice total|amount (?:due|payable)|balance due|net payable(?: total)?|payable total)\b/i;
export function visualRows(lines) {
  const rows=[];
  for(const line of lines) {
    const prior=rows.at(-1);
    const sameRow=prior&&Number.isFinite(line.y)&&Number.isFinite(prior.y)&&line.x>=prior.lastX+0.001&&(
      Math.abs(line.y-prior.y)<.008||(Number.isFinite(line.h)&&Number.isFinite(prior.h)&&Math.abs((line.y+line.h)-(prior.y+prior.h))<.007)
    );
    if (sameRow) {
      prior.text+=" "+line.text; prior.lastX=line.x;
    } else rows.push({text:line.text.trim(),page:line.page,y:line.y,h:line.h,x:line.x,lastX:line.x});
  }
  return rows;
}
export const payableDiscrepancy="The payable total differs from the verified items and adjustments.";
const tableFooterRe=/^(?:payment terms|bank details|notes|terms and conditions|page \d|remittance|goods dispatched|material safety|registered works|authorized signatory|for\s+)/i;
const tableEndRe=/^(?:amount\s+(?:chargeable\s+)?in\s+words|total\s+in\s+words|rupees\s+|bank\s+(?:name|details|a\/c|account)|a\/c\s+no|ifsc|swift|iban|declaration|subject\s+to|thank\s+you|e\.\s*&\s*o\.?\s*e|authorised\s+signatory|authorized\s+signatory|computer[- ]generated|for\s+and\s+on\s+behalf|remarks\s*:|hsn|sac\s+summary)/i;
const adjRe=/^(sub[ -]?total|taxable amount|discount|tax(?: amount)?|sales tax|VAT|GST|CGST|SGST|IGST|shipping|freight|delivery charge|round[ -]?off)\b(?:\s*(?:@\s*)?\(?([\d.]+)\s*%\)?)?(?:\s*\((?:INR|USD|EUR|GBP)\))?\s*[:=]?\s*(.*?)$/i;
const basedTaxRe=/^(tax|GST|CGST|SGST|IGST|VAT)\s*\(?([\d.]+)%\)?\s+on\s+(?:(?:INR|USD|EUR|GBP)\s*)?([\d,.]+)\s*[:=]?\s+(?:(?:INR|USD|EUR|GBP)\s*)?([\d,.]+)$/i;
function isTableHeader(text){
  const clean=text.replace(/[|¦]/g," ").replace(/\s+/g," ").trim();
  if(!clean||/\d[\d,.]*$/.test(clean))return false;
  const hasDesc=/\b(?:descr[i1l]pt[i1l]on|items?(?:\s+descr[i1l]pt[i1l]on)?|part[i1l]culars|serv[i1l]ces?|products?|goods|mater[i1l]als?)\b/i.test(clean);
  const hasQty=/\b(?:[oq]ty|quant[i1l]ty|un[i1l]ts?|nos\.?|pcs)\b/i.test(clean);
  const hasPrice=/\b(?:pr[i1l]ce|rate)\b/i.test(clean);
  const hasAmt=/\b(?:am[o0]unt|amt|total|extens[i1l][o0]n|value)\b/i.test(clean);
  return (hasDesc&&hasQty&&(hasPrice||hasAmt))||(hasQty&&hasPrice&&hasAmt);
}
function hasSerialHeader(text){
  return /^(?:sr\.?|s\.?\s*no\.?|sl\.?\s*no\.?|#|no\.?|item\s*(?:no\.?|#)|line\s*(?:no\.?|#)|pos\.?|code)(?:\s|$)/i.test(text.replace(/[|¦]/g," ").trim());
}
function cleanTableRow(text){
  return text.replace(/[|¦]/g," ").replace(/\bRs\.?(?=\s*[\d,.])/gi,"").replace(currencyTag,"").replace(/(\d)\/-(?=\s|$)/g,"$1").replace(/\s+/g," ").trim();
}
function parseItemCols(clean,allowNoDesc){
  let m=clean.match(/^(.+?)\s+(\d+(?:\.\d{1,3})?)\s+(?:pcs|nos|units?|ea|each|kgs?|ltrs?|box(?:es)?|packs?|sets?|hrs?|hours?|days?|mtrs?)\.?\s+([\d,.]+)\s+([\d,.]+)$/i);
  if(m)return {desc:m[1].trim(),qtyText:m[2],priceText:m[3],amtText:m[4]};
  m=clean.match(/^(.+?)\s+(\S+)\s+([\d,.]+)\s+([\d,.]+)$/);
  if(m)return {desc:m[1].trim(),qtyText:m[2],priceText:m[3],amtText:m[4]};
  if(allowNoDesc){
    m=clean.match(/^(\S+)\s+([\d,.]+)\s+([\d,.]+)$/);
    if(m&&/\d/.test(m[1]))return {desc:"",qtyText:m[1],priceText:m[2],amtText:m[3]};
  }
  return null;
}
function stripExplicitSerial(desc){
  return desc.replace(/^(?:sr\.?\s*)?(?:#?\d{1,3}[.)]?|[A-Za-z]{2,5}-\d{1,4})\s+(?=\S)/i,"");
}
export function reconcile(lines, total) {
  const rows=visualRows(lines),items=[],adjustments=[],issues=[];
  let table=false,subtotal=null,taxBase=null,description="",sawHeader=false,hasIndexCol=false,tableItems=[],pendingDesc=[];
  const bad=message=>{if(!issues.includes(message))issues.push(message)};
  const flushTable=()=>{
    if(pendingDesc.length)bad("A line in the item table could not be verified.");
    if(!hasIndexCol){
      if(tableItems.length>=2){
        const parts=tableItems.map(entry=>entry.item.description.match(/^0*(\d{1,3})[.)]?\s+(\S.*)$/));
        if(parts.every((m,idx)=>m&&Number(m[1])===idx+1)){
          tableItems.forEach((entry,idx)=>{entry.item.description=parts[idx][2].trim()});
        }
      }else if(tableItems.length===1&&/^0*1[.)]\s+\S/.test(tableItems[0].item.description)){
        tableItems[0].item.description=tableItems[0].item.description.replace(/^0*1[.)]\s+/,"").trim();
      }
    }
    tableItems=[];pendingDesc=[];
  };
  const nextItemAfter=(fromIdx,assumePending)=>{
    for(let j=fromIdx+1;j<rows.length;j++){
      const nextText=rows[j].text.replace(/\s+/g," ").trim();
      if(isTableHeader(nextText)||basedTaxRe.test(nextText)||adjRe.test(nextText)||invoiceTotal.test(nextText)||tableFooterRe.test(nextText))return null;
      const nextClean=cleanTableRow(nextText);
      if(!nextClean||/^[-_=|¦.•*\s]+$/.test(nextClean))continue;
      if(tableEndRe.test(nextClean))return null;
      const cols=parseItemCols(nextClean,assumePending);
      if(cols)return {row:rows[j],cols};
    }
    return null;
  };
  for(let i=0;i<rows.length;i++) {
    const row=rows[i],s=row.text.replace(/\s+/g," ").trim();
    if(isTableHeader(s)){
      if(table)flushTable();
      table=true;sawHeader=true;
      hasIndexCol=hasSerialHeader(s);
      continue;
    }
    const based=s.match(basedTaxRe);
    if(based){if(table){flushTable();table=false}const basis=minor(based[3]),amount=minor(based[4]),rate=Number(based[2]);if(basis===null||amount===null||!Number.isFinite(rate))bad("Unreadable tax allocation.");else adjustments.push({name:based[1],basis,amount,rate});continue}
    const rowCols=table?parseItemCols(cleanTableRow(s),pendingDesc.length>0):null;
    const adj=!rowCols?s.match(adjRe):null;
    if(adj){
      const value=minor(adj[3]),name=adj[1],rate=adj[2]===undefined?null:Number(adj[2]);
      const explicitAdj=value!==null||!table||adj[2]!==undefined||/[:=]/.test(s)||/^(?:sub[ -]?total|taxable amount)\b/i.test(name)||!/[A-Za-z]/.test(adj[3]);
      if(explicitAdj){
        if(table){flushTable();table=false}
        if(value===null){bad("A subtotal, tax or adjustment could not be read.");continue}
        if(/^sub/i.test(name)){if(subtotal!==null&&subtotal!==value)bad("Different subtotals are printed on this invoice.");subtotal=value}
        else if(/^taxable amount$/i.test(name)){if(taxBase!==null&&taxBase!==value)bad("Different taxable amounts require manual allocation.");taxBase=value}
        else adjustments.push({name,amount:/discount/i.test(name)?-Math.abs(value):value,rate});
        continue;
      }
    }
    if(!rowCols&&(invoiceTotal.test(s)||tableFooterRe.test(s))){if(table){flushTable();table=false}continue}
    const rate=s.match(/^(\d+(?:\.\d{1,3})?)\s+[\w-]+\s+(?:at|@)\s+((?:INR|USD|EUR|GBP|₹|£|€)\s*[\d,.]+)\s*(?:each|per unit)\b/i);
    if(rate&&description){const qty=quantity(rate[1]),price=minor(rate[2]);if(qty&&price!==null)items.push({description,qty,price,amount:Math.round(qty*price/1000),page:row.page,derived:true});else bad("A unit quantity or rate could not be read.");if(table){flushTable();table=false}continue}
    if(table){
      const clean=cleanTableRow(s);
      if(!clean||/^[-_=|¦.•*\s]+$/.test(clean))continue;
      const cols=parseItemCols(clean,pendingDesc.length>0);
      if(cols){
        let desc=pendingDesc.length?[...pendingDesc,cols.desc].filter(Boolean).join(" "):cols.desc;
        pendingDesc=[];
        if(hasIndexCol)desc=stripExplicitSerial(desc);
        const qty=quantity(cols.qtyText),price=minor(cols.priceText),amount=minor(cols.amtText);
        if(!qty||price===null||amount===null||!Number.isSafeInteger(qty*price)){bad("A line has an invalid quantity or price.");continue}
        const item={description:desc,qty,price,amount,page:row.page};
        items.push(item);tableItems.push({item,lastY:row.y});
        if(Math.round(qty*price/1000)!==amount)bad("Quantity × unit price differs from the printed line amount for "+desc+".");
        continue;
      }
      if(tableEndRe.test(clean)){flushTable();table=false;continue}
      if(!tableItems.length&&!pendingDesc.length&&/^(?:no\.?|units?|rate|price|amount|total|inr|usd|eur|gbp|\([a-z0-9./%\s]+\)|\s)+$/i.test(clean))continue;
      const nextItem=nextItemAfter(i,true);
      if(/^\d{1,3}[.)]?$/.test(clean)&&nextItem&&Number.isFinite(row.y)&&Number.isFinite(nextItem.row.y)&&Math.abs(row.y-nextItem.row.y)<0.015){
        pendingDesc.push(clean);continue;
      }
      const looksBrokenNumeric=/\s+(?:[\d,.]+|\d+\/\S*|\?+)(?:\s+(?:[\d,.]+|\d+\/\S*|\?+)){1,2}$/.test(clean)&&!/\([a-z0-9\s-]+\)$/i.test(clean);
      if(!looksBrokenNumeric&&/[A-Za-z]/.test(clean)){
        const lastEntry=tableItems.at(-1);
        if(!nextItem){
          if(lastEntry&&Number.isFinite(row.y)&&Number.isFinite(lastEntry.lastY)&&row.y>=lastEntry.lastY&&row.y-lastEntry.lastY<=0.026){
            lastEntry.item.description+=" "+clean;lastEntry.lastY=row.y;continue;
          }
          bad("A line in the item table could not be verified.");continue;
        }
        if(!lastEntry||!nextItem.cols.desc){pendingDesc.push(clean);continue}
        const serialLead=clean.match(/^0*(\d{1,3})[.)]?\s+\S/);
        if(serialLead&&(hasIndexCol||Number(serialLead[1])===tableItems.length+1)){pendingDesc.push(clean);continue}
        if(Number.isFinite(row.y)&&Number.isFinite(lastEntry.lastY)&&Number.isFinite(nextItem.row.y)&&(row.y-lastEntry.lastY)<=(nextItem.row.y-row.y)+0.002&&(row.y-lastEntry.lastY)<=0.030){
          lastEntry.item.description+=" "+clean;lastEntry.lastY=row.y;continue;
        }
        pendingDesc.push(clean);continue;
      }
      bad("A line in the item table could not be verified.");continue;
    }else if(s && !/^(?:description|invoice|vendor|purchase order|bill to|accounts payable)/i.test(s)){description=s}
  }
  if(table)flushTable();
  if(!items.length)bad(sawHeader?"No complete line items could be verified.":"The invoice has no verifiable item breakdown.");
  const lineSum=items.reduce((sum,x)=>sum+x.amount,0),expected=lineSum+adjustments.reduce((sum,x)=>sum+x.amount,0);
  const base=lineSum+adjustments.filter(a=>/discount/i.test(a.name)).reduce((sum,a)=>sum+a.amount,0);
  if(taxBase!==null&&taxBase!==base)bad("The taxable amount differs from items less discounts. Verify the tax basis.");
  for(const a of adjustments){
    if(a.rate===null)continue;
    const basis=a.basis??(/discount/i.test(a.name)?lineSum:(taxBase??base));
    if(basis>base&&a.basis!=null)bad("Allocated tax base exceeds taxable items.");
    if(!Number.isFinite(a.rate)||Math.round(basis*a.rate/100)!==Math.abs(a.amount))bad("The printed "+a.name+" differs from its stated percentage.");
  }
  if(subtotal!==null&&subtotal!==lineSum)bad("The printed subtotal differs from the sum of the line items.");
  if(items.length&&total!=null&&expected!==total)bad(payableDiscrepancy);
  return {items,adjustments,lineSum,subtotal,expected,issues};
}
export const demoTerms={
 "PO-2201":[["Product illustration",6,6500],["Artwork preparation",4,5500],["Catalogue artwork revisions",4,3600]],
 "PO-2202":[["Ergonomic task chair",4,8500],["Monitor arm",4,2000]],
 "PO-2203":[["Catalogue layout",4,6500],["Print-ready export",8,1500]],
 "PO-2204":[["Letterhead pack",12,4000]]
};
export function seededTerms(po){
  return (demoTerms[po.id]||[]).map(([description,qty,price])=>({description,qty:qty*1000,price:price*100}));
}
export function itemChecks(items,po,activeRuns){
  const issues=[],counts=new Map();
  if(!po.terms?.length)return ["The order has no item terms. Import its descriptions, quantities and prices."];
  for(const prior of activeRuns){
    if(!prior.arithmetic?.items?.length)return ["An earlier reservation predates item checks. Release and reprocess it before verifying remaining quantities."];
    for(const i of prior.arithmetic.items)counts.set(itemKey(i.description),(counts.get(itemKey(i.description))||0)+i.qty);
  }
  for(const i of items){
    const key=itemKey(i.description),term=po.terms.find(t=>itemKey(t.description)===key);
    if(!term){issues.push(i.description+" is absent from the purchase order.");continue}
    if(i.price!==term.price)issues.push(i.description+" has a different unit price from the purchase order.");
    const combined=(counts.get(key)||0)+i.qty;counts.set(key,combined);
    if(combined>term.qty)issues.push(i.description+" exceeds the remaining ordered quantity.");
  }
  return [...new Set(issues)];
}
