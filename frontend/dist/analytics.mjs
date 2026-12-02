import {reserved,openHold,activeReservation,cash} from './engine.mjs';
import {mountChart} from './chart.mjs';
const views={
 orders:{name:'Purchase order balances',axes:['Prior committed','Reserved','Available'],note:'Each point is one purchase order. Select it to inspect the balance behind the point.'},
 invoices:{name:'Invoice exposure',axes:['Billed','Available at review','Overage'],note:'Each point is one saved decision with a matched order and a comparable balance. Values are snapshots from the time of review.'},
 vendors:{name:'Vendor activity',axes:['Review runs','Open holds','Reserved amount'],note:'Each point is a vendor in the selected currency. Find vendors with outstanding exceptions and inspect their invoices.'}
};
const money=(v,c)=>cash(Math.round(v*100),c);
const colors={green:'#17775b',amber:'#be641c',red:'#b34835',slate:'#64727b'};
export function analytics(host,data,h,onHistory){
 host.innerHTML='<div class="headrow"><div><div class="division">Accounts payable</div><h1 class="page-title">Analytics</h1><p>Explore the orders and invoices in your workspace.</p></div></div><div class="analysis-controls"><label>View<select data-dimension></select></label><label>Currency<select data-currency></select></label><label>Vendor<select data-vendor></select></label></div><section class="analysis-spread"><div class="analysis-main"><h2 data-title></h2><p data-caption></p><div data-chart></div></div><aside data-inspect aria-live="polite"></aside></section><section class="register"><div class="register-title"><h2>Underlying records</h2><span data-size></span></div><div class="listwrap" data-table></div></section>';
 const el=k=>host.querySelector('[data-'+k+']'),currency=el('currency'),vendor=el('vendor'),view=el('dimension');
 const option=(value,label)=>new Option(label,value);
 for(const [id,c] of Object.entries(views))view.add(option(id,c.name));
 for(const c of [...new Set([...data.orders.map(o=>o.currency),...data.runs.map(r=>r.fields.currency?.value)].filter(Boolean))].sort())currency.add(option(c,c));
 const vendors=()=>{const c=currency.value,old=vendor.value;vendor.replaceChildren(option('','All vendors'));const names=[...data.orders.filter(o=>o.currency===c).map(o=>o.vendor),...data.runs.filter(r=>r.fields.currency?.value===c).map(r=>r.fields.vendor?.value||'Unidentified')];for(const n of [...new Set(names)].sort())vendor.add(option(n,n));if(names.includes(old))vendor.value=old};
 let dispose=null;
 function redraw(){
  dispose?.();el('chart').replaceChildren();
  const c=currency.value,id=view.value,cfg=views[id],axes=cfg.axes;
  const orders=data.orders.filter(o=>o.currency===c&&(!vendor.value||o.vendor===vendor.value));
  const runs=data.runs.filter(r=>r.fields.currency?.value===c&&(!vendor.value||vendor.value===(r.fields.vendor?.value||'Unidentified')));
  const points=[];
  if(id==='orders')for(const o of orders){const used=reserved(o,data.runs),available=o.limit-o.committed-used;
   points.push({id:o.id,label:o.id,sub:o.vendor,x:o.committed/100,y:used/100,z:available/100,color:available<=0?colors.red:colors.green,href:'#orders/'+encodeURIComponent(o.id),action:'Inspect order terms'})}
  if(id==='invoices')for(const r of runs){const b=r.balance;if(!b)continue;
   points.push({id:r.id,label:r.fields.invoice?.value||r.fileName,sub:r.fields.vendor?.value,x:b.invoice/100,y:b.available/100,z:Math.max(0,-b.after)/100,color:openHold(r,data.runs)?colors.amber:activeReservation(r)?colors.green:colors.slate,href:'#run/'+r.id,action:'Inspect decision'})}
  if(id==='vendors')for(const v of new Set([...orders.map(o=>o.vendor),...runs.map(r=>r.fields.vendor?.value||'Unidentified')])){
   const group=runs.filter(r=>(r.fields.vendor?.value||'Unidentified')===v),holds=group.filter(r=>openHold(r,data.runs)).length;
   points.push({id:v,label:v,sub:c+' activity',x:group.length,y:holds,z:group.filter(activeReservation).reduce((s,r)=>s+r.fields.total.value,0)/100,color:holds?colors.amber:colors.green})}
  const format=(p,i)=>id==='vendors'&&i<2?String([p.x,p.y][i]):money([p.x,p.y,p.z][i],c);
  function inspect(p){el('inspect').innerHTML='<div class="division">Selected record</div><h3>'+h(p.label)+'</h3><p>'+h(p.sub)+'</p><dl>'+axes.map((a,i)=>'<div><dt>'+h(a)+'</dt><dd>'+h(format(p,i))+'</dd></div>').join('')+'</dl>'+(p.href?'<a class="btn sm" href="'+h(p.href)+'">'+h(p.action)+'</a>':'<button class="btn sm" data-recent>See vendor runs</button>');el('recent')?.addEventListener('click',()=>onHistory(p.label,c));
   Array.from(el('table').querySelectorAll('tbody tr')).forEach((row,i)=>row.classList.toggle('selected',points[i]===p));}
  el('title').textContent=cfg.name;el('caption').textContent=cfg.note+(id==='invoices'?' '+points.length+' of '+runs.length+' filtered runs plotted. '+(runs.length-points.length)+' lack a comparable order balance.':'');el('size').textContent=points.length+' records';
  el('table').innerHTML='<table class="tbl"><thead><tr><th>Record</th>'+axes.map(a=>'<th>'+h(a)+'</th>').join('')+'</tr></thead><tbody>'+points.map((p,index)=>'<tr><td><button class="rowpick" data-index="'+index+'">'+h(p.label)+'</button><small>'+h(p.sub)+'</small></td>'+axes.map((_,i)=>'<td class="num">'+h(format(p,i))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  el('table').onclick=e=>{const b=e.target.closest('[data-index]');if(b)inspect(points[Number(b.dataset.index)])};
  if(points.length){dispose=mountChart(el('chart'),{points,axes:axes.map((a,i)=>id==='vendors'&&i<2?a:a+' ('+c+')'),onSelect:inspect});inspect(points[0])}
  else{el('chart').innerHTML='<div class="analysis-empty"><b>No comparable records yet</b><p>Review an invoice with a matching purchase order, or change the filters.</p><a class="btn" href="#samples">Open sample library</a></div>';el('inspect').textContent='Select a populated view to inspect a record.'}
 }
 currency.onchange=()=>{vendors();redraw()};vendor.onchange=view.onchange=redraw;vendors();redraw();return ()=>dispose?.();
}
