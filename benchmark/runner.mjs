import {baseline} from '../frontend/dist/baseline.mjs';
import {extract,decide,norm} from '../frontend/dist/engine.mjs';
import {readDocument} from '../frontend/dist/pdf.mjs';
const out=document.querySelector('pre'),picker=document.querySelector('input');
picker.onchange=async()=>{
 picker.disabled=true;
 try{
 const files=new Map();for(const f of picker.files){if(files.has(f.name))throw Error('Repeated filename '+f.name);files.set(f.name,f)}
 const load=async n=>JSON.parse(await files.get(n).text());
 const cases=await load('cases.json'),orders=await load('orders.json'),gold=await load('gold.json');
 if(cases.length!==24||new Set(cases.map(c=>c.file)).size!==24||files.size<27||[...files.keys()].filter(n=>n.endsWith('.pdf')).length!==24)throw Error('Expected 24 distinct case PDFs.');
 const rows=[];
 for(const c of cases){
 out.textContent='Reading '+c.file;
 const prior=c.prior||[],blob=files.get(c.file);if(!blob||!gold[c.file])throw Error('Missing input or label for '+c.file);
 let parsed;
 try{const doc=await readDocument(blob,()=>{});parsed=extract(doc.lines,orders);parsed.issues.push(...doc.issues);
 if(Object.values(parsed.fields).some(f=>f.line?.confidence!=null&&f.line.confidence<60))parsed.issues.push('Low field confidence.');
 }catch(e){throw Error(c.file+' failed to execute: '+e.message)}
 const b=baseline(parsed,orders,prior),f=decide(parsed,orders,prior),g=gold[c.file];
 if(!['ready','duplicate','review'].includes(g.status)||typeof g.material_revision!=='boolean')throw Error('Invalid label for '+c.file);
 const got=Object.fromEntries(Object.entries(parsed.fields).map(([k,v])=>[k,v.value]));
 const keys=['vendor','invoice','po','currency','total'];if(!keys.every(k=>Object.hasOwn(g.fields,k)))throw Error('Incomplete gold fields for '+c.file);
 const wrong=keys.filter(k=>k==='vendor'?norm(got[k])!==norm(g.fields[k]):(got[k]??null)!==g.fields[k]);
 rows.push({file:c.file,gold:g.status,material_revision:g.material_revision,baseline:b,folio:f.status,reason:f.reason,wrong_fields:wrong,extracted:got});
 }
 const statuses=['ready','review','duplicate'];
 const counts=k=>{
   const confusion=Object.fromEntries(statuses.map(actual=>[actual,Object.fromEntries(statuses.map(pred=>[pred,rows.filter(r=>r.gold===actual&&r[k]===pred).length]))]));
   return {correct:rows.filter(r=>r[k]===r.gold).length,unsafe_ready:rows.filter(r=>r[k]==='ready'&&r.gold!=='ready').length,unnecessary_review:rows.filter(r=>r[k]==='review'&&r.gold==='ready').length,revision_as_duplicate:rows.filter(r=>r.material_revision&&r[k]==='duplicate').length,confusion};
 };
 const report={total:rows.length,gold_ready:rows.filter(r=>r.gold==='ready').length,gold_review:rows.filter(r=>r.gold==='review').length,gold_duplicate:rows.filter(r=>r.gold==='duplicate').length,material_revisions:rows.filter(r=>r.material_revision).length,all_five_fields_exact:rows.filter(r=>!r.wrong_fields.length).length,baseline:counts('baseline'),folio:counts('folio'),rows};
 out.textContent=JSON.stringify(report,null,2);
 }catch(e){out.textContent='Evaluation incomplete. '+e.message}finally{picker.disabled=false}
};
