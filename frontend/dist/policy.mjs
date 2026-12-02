import {itemKey} from "./reconcile.mjs";

export function receiptShortfalls(order,items,used){
  if(used.some(run=>!run.arithmetic?.items?.length))return ["Earlier invoices need item details before receipt matching."];
  const available=new Map();
  for(const receipt of order.receipts||[]){
    const key=itemKey(receipt.description);
    available.set(key,(available.get(key)||0)+receipt.qty);
  }
  for(const item of [...used.flatMap(run=>run.arithmetic.items),...items]){
    const key=itemKey(item.description);
    available.set(key,(available.get(key)||0)-item.qty);
  }
  return [...new Set(items.filter(item=>available.get(itemKey(item.description))<0).map(item=>
    item.description+" exceeds received and unbilled quantity by "+(-available.get(itemKey(item.description))/1000)+" units."))];
}

const alphabet="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function validGSTIN(value){
  if(!/^(?:0[1-9]|[12]\d|3[0-8]|97|99)[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[A-Z0-9]$/.test(value))return false;
  let sum=0;
  for(let i=13,factor=2;i>=0;i--,factor=3-factor){
    const product=alphabet.indexOf(value[i])*factor;
    sum+=Math.floor(product/36)+product%36;
  }
  return value[14]===alphabet[(36-sum%36)%36];
}

export function inspectGST(lines){
  const ids=new Map();
  for(const line of lines){
    const labelled=/\bGSTIN\s*[:#-]?\s*([A-Z0-9]{12,18})\b/gi;
    for(const match of line.text.matchAll(labelled)){
      const value=match[1].toUpperCase();
      ids.set(value,{value,valid:validGSTIN(value),page:line.page});
    }
  }
  return [...ids.values()];
}
