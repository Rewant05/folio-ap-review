import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {textLines,pdfOpen} from '../dist/pdf.mjs';
import {extract,decide,initialOrders} from '../dist/engine.mjs';
const require=createRequire(import.meta.url);
const canvas=require(require.resolve('@napi-rs/canvas',{paths:[process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES||process.cwd(),process.cwd()]}));
Object.assign(globalThis,{DOMMatrix:canvas.DOMMatrix,ImageData:canvas.ImageData,Path2D:canvas.Path2D});
async function run(path,prior=[]){
 const source=await pdfOpen(new Blob([await readFile(path)])),lines=[];
 try {for(let i=1;i<=source.numPages;i++){const page=await source.getPage(i);lines.push(...textLines((await page.getTextContent()).items,page.getViewport({scale:1}),i))}}finally{await source.destroy()}
 const parsed=extract(lines,initialOrders);
 return {...decide(parsed,initialOrders,prior),fields:parsed.fields,id:path};
}
const fixtures=JSON.parse(await readFile(new URL('./fixtures/expected.json',import.meta.url)));
for(const f of fixtures)test(f.file,async()=>{
 const prior=f.prerequisite?[await run('dist/samples/northline-ns-1048.pdf')]:[];
 if(prior.length)assert.equal(prior[0].status,'ready');
 const r=await run(f.relative_path,prior),value=k=>r.fields[k]?.value;
 assert.equal(value('invoice'),f.invoice_number);assert.equal(value('vendor'),f.vendor);assert.equal(value('currency'),f.currency);
 assert.equal(value('po'),f.po);assert.equal(value('total'),f.printed_total*100);
 assert.equal(new Date(value('date')+' UTC').toISOString().slice(0,10),f.date);
 assert.equal(r.status,f.expected_action,r.reason+' '+r.issues.join(' '));
 if(!f.file.includes('unreadable'))assert.equal(r.arithmetic.lineSum,f.sum_of_line_amounts*100);
 if(f.prerequisite)assert.equal(r.variance.delta,1000000);
});
test('original samples retain their end-to-end decisions',async()=>{
 const first=await run('dist/samples/northline-ns-1048.pdf');
 assert.equal(first.status,'ready',first.reason);
 const over=await run('dist/samples/orbis-or-7791.pdf');assert.equal(over.balance.after,-700000);assert.equal(over.status,'review');
 const copy=await run('dist/samples/northline-ns-1048-copy.pdf',[first]);assert.equal(copy.status,'duplicate');
 const missing=await run('dist/samples/northline-ns-1080.pdf');assert.equal(missing.issues.length,1,missing.issues.join(' / '));assert.equal(missing.candidates.length,2);
});
