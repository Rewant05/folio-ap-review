// Amounts are integer minor units. Both systems receive the same parsed fields.
import {norm,reserved,activeReservation} from './engine.mjs';
export function baseline(parsed,orders,runs){
  const value=k=>parsed.fields[k]?.value;
  const vendor=norm(value('vendor')),number=String(value('invoice')||'').trim().toLowerCase();
  if(!vendor||!number)return 'review';
  const seen=runs.some(r=>(activeReservation(r)||r.booked)&&norm(r.fields.vendor?.value)===vendor&&r.fields.invoice?.value.trim().toLowerCase()===number);
  const opening=orders.some(o=>norm(o.vendor)===vendor&&o.openingInvoices?.some(i=>i.number.trim().toLowerCase()===number));
  if(seen||opening)return 'duplicate';
  const po=orders.find(o=>o.id.toLowerCase()===String(value('po')||'').toLowerCase());
  if(!value('date')||!po||norm(po.vendor)!==vendor||po.currency!==value('currency'))return 'review';
  const total=value('total');
  return Number.isSafeInteger(total)&&total>0&&total<=po.limit-po.committed-reserved(po,runs)?'ready':'review';
}
