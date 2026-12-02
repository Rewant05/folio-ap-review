let library,ocrScript;
const asset=(path)=>new URL(path,import.meta.url).href;
export async function pdfOpen(blob){
  library??=import("./vendor/pdfjs/pdf.min.mjs");const pdfjs=await library;
  pdfjs.GlobalWorkerOptions.workerSrc=asset("./vendor/pdfjs/pdf.worker.min.mjs");
  return pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false,useSystemFonts:true,cMapUrl:asset("./vendor/pdfjs/cmaps/"),cMapPacked:true,standardFontDataUrl:asset("./vendor/pdfjs/standard_fonts/"),wasmUrl:asset("./vendor/pdfjs/wasm/")}).promise;
}
function box(page,item,view){const [x,y]=item.transform.slice(4);const bb=view.convertToViewportRectangle([x,y,x+item.width,y+Math.max(item.height,6)]);return {page,x:Math.max(0,Math.min(bb[0],bb[2])/view.width),y:Math.max(0,Math.min(bb[1],bb[3])/view.height),w:Math.abs(bb[2]-bb[0])/view.width,h:Math.abs(bb[3]-bb[1])/view.height}}
export function textLines(items,view,page){
  const tokens=items.filter(i=>i.str?.trim()).map(i=>({...box(page,i,view),text:i.str.trim()}));
  const rows=[];for(const t of tokens.sort((a,b)=>a.y-b.y||a.x-b.x)){const row=rows.find(r=>Math.abs((r[0].y+r[0].h)-(t.y+t.h))<0.005);if(row)row.push(t);else rows.push([t])}
  const lines=[];
  for(const row of rows){let cur;for(const t of row.sort((a,b)=>a.x-b.x)){
    if(!cur||t.x-cur.x-cur.w>0.042){cur={...t};lines.push(cur)}else{cur.text+=" "+t.text;const end=Math.max(cur.y+cur.h,t.y+t.h);cur.y=Math.min(cur.y,t.y);cur.h=end-cur.y;cur.w=Math.max(cur.w,t.x+t.w-cur.x)}
  }}return lines;
}
function loadOCR(){return ocrScript??=new Promise((ok,no)=>{const s=document.createElement("script");s.src=asset("./vendor/ocr/tesseract.min.js");s.onload=ok;s.onerror=()=>{ocrScript=null;no(Error("The OCR engine could not load."))};document.head.append(s)})}
export function needsImageOCR(lines,hasImage){
  if(lines.reduce((n,l)=>n+l.text.replace(/\s/g,"").length,0)<24)return true;
  if(!hasImage)return false;
  const text=lines.map(l=>l.text).join(" ");
  return !/\b(?:qty|quantity|units)\b/i.test(text)||!/(?:total|amount due|net payable|payable total|amount payable)\b/i.test(text)||lines.filter(l=>/\d+[,.]\d{2}\b/.test(l.text)).length<3;
}
export function mergeOCR(vector,tokens){
 const overlaps=(a,b)=>{
   if(a.page!=null&&b.page!=null&&a.page!==b.page)return false;
   const width=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x);
   const height=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y);
   if(width>a.w*.4&&height>a.h*.35)return true;
   const cx=a.x+a.w/2,cy=a.y+a.h/2;
   return cx>=b.x-.008&&cx<=b.x+b.w+.008&&cy>=b.y-.005&&cy<=b.y+b.h+.005;
 };
 const entries=[...vector,...tokens.filter(t=>!vector.some(v=>overlaps(t,v)))];
 const rows=[];
 for(const t of entries.sort((a,b)=>(a.y+a.h)-(b.y+b.h))){
   const row=rows.find(r=>Math.abs(r[0].y+r[0].h-t.y-t.h)<.007);
   if(row)row.push(t);else rows.push([t]);
 }
 return rows.flatMap(row=>{
   const out=[];
   for(const t of row.sort((a,b)=>a.x-b.x)){
     const prev=out.at(-1);
     if(!prev||t.x-prev.x-prev.w>.027){out.push({...t});continue}
     const bottom=Math.max(prev.y+prev.h,t.y+t.h);
     prev.text+=" "+t.text;prev.y=Math.min(prev.y,t.y);prev.h=bottom-prev.y;prev.w=Math.max(prev.w,t.x+t.w-prev.x);
     if(t.confidence!=null)prev.confidence=Math.min(prev.confidence??100,t.confidence);
   }
   return out;
 });
}

const headerBand=0.26;
function ocrTokens(data,pageNum,width,height){
  const scaleItem=(text,bbox,confidence)=>({text,page:pageNum,x:bbox.x0/width,y:bbox.y0/height,w:(bbox.x1-bbox.x0)/width,h:(bbox.y1-bbox.y0)/height,confidence});
  const groups=(data.blocks||[]).flatMap(b=>b.paragraphs||[]).flatMap(a=>a.lines||[]);
  return groups.flatMap(group=>group.words?.length
    ? group.words.filter(w=>w.text?.trim()).map(w=>scaleItem(w.text.trim(),w.bbox,w.confidence))
    : group.text?.trim()?[scaleItem(group.text.trim(),group.bbox,group.confidence)]:[]);
}
function needsHeaderOCR(lines){
  const top=lines.filter(l=>l.y<headerBand);
  if(top.length<2)return true;
  const buyerLine=top.find(l=>/^(?:bill(?:ed)?\s*to|consignee|buyer|customer|invoiced\s*to)\b/i.test(l.text.trim()));
  const bannerLimit=buyerLine?Math.min(0.18,buyerLine.y):0.18;
  const hasBanner=top.some(l=>l.y<bannerLimit&&/[A-Za-z]{4,}/.test(l.text)
    &&!/^(?:(?:tax|commercial|supply|pro\s*forma)\s+)?invoice(?:\s*(?:no\.?|number|date|id|#).*)?$/i.test(l.text.trim())
    &&!/^(?:bill(?:ed)?\s*to|consignee|buyer|customer|p\.?o\.?|purchase\s+order|date|gstin|pan|original|duplicate|triplicate)\b/i.test(l.text.trim())
    &&(l.confidence==null||l.confidence>=65));
  const hasDateLabel=top.some(l=>/\b(?:invoice\s+date|date\s+of\s+issue|issue\s+date|issued\s+on|bill\s+date|date)\b/i.test(l.text));
  const hasDate=hasDateLabel&&top.some(l=>/\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4}|\d{1,2}[ -](?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ ,\-]+\d{4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/i.test(l.text)&&(l.confidence==null||l.confidence>=65));
  return !hasBanner||!hasDate;
}

export async function readDocument(blob,onUpdate){
  const doc=await pdfOpen(blob);const all=[],issues=[],ocrPages=[];let worker=null,ocrCount=0,pageNum=0;
  try{const cap=Math.min(doc.numPages,15);if(doc.numPages>cap)issues.push("The invoice exceeds the 15-page automatic review limit.");
    for(pageNum=1;pageNum<=cap;pageNum++){onUpdate("Reading page "+pageNum+" of "+doc.numPages);const p=await doc.getPage(pageNum),view=p.getViewport({scale:1});const vectorLines=textLines((await p.getTextContent()).items,view,pageNum);let lines=vectorLines;
      const vectorChars=vectorLines.reduce((n,l)=>n+l.text.replace(/\s/g,"").length,0);
      const {OPS}=await library,ops=await p.getOperatorList();
      const hasImage=ops.fnArray.some(op=>[OPS.paintImageXObject,OPS.paintInlineImageXObject,OPS.paintImageXObjectRepeat].includes(op));
      if(needsImageOCR(lines,hasImage)){
        if(ocrCount>=3){issues.push("Additional scanned pages require manual review.");break}
        ocrCount++;ocrPages.push(pageNum);onUpdate("Starting English OCR on page "+pageNum);await loadOCR();
        const base=asset("./vendor/ocr/");worker??=await window.Tesseract.createWorker("eng",1,{workerPath:base+"worker.min.js",corePath:base+"tesseract-core-lstm.js",langPath:base.slice(0,-1),workerBlobURL:false,gzip:true,logger:m=>{if(m.status==="recognizing text")onUpdate("OCR · page "+pageNum+" · "+Math.round(m.progress*100)+"%")}});
        const v=p.getViewport({scale:Math.min(3,2200/Math.max(view.width,view.height))});const canvas=document.createElement("canvas");canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height);await p.render({canvas,viewport:v}).promise;
        const {data}=await worker.recognize(canvas,{}, {text:true,blocks:true});
        const tokens=ocrTokens(data,pageNum,canvas.width,canvas.height);
        lines=mergeOCR(vectorLines,tokens);
        canvas.width=canvas.height=1;
        if(pageNum===1&&vectorChars<24&&needsHeaderOCR(lines)){
          onUpdate("OCR · header pass · page "+pageNum);
          const hv=p.getViewport({scale:Math.min(3.5,3200/Math.max(view.width,view.height))});
          const hCanvas=document.createElement("canvas");hCanvas.width=Math.ceil(hv.width);hCanvas.height=Math.ceil(hv.height*headerBand);
          await p.render({canvas:hCanvas,viewport:hv}).promise;
          const {data:hData}=await worker.recognize(hCanvas,{},{text:true,blocks:true});
          const hTokens=ocrTokens(hData,pageNum,hCanvas.width,hv.height).filter(t=>t.y+t.h/2<headerBand);
          hCanvas.width=hCanvas.height=1;
          if(hTokens.length){
            const topVector=vectorLines.filter(l=>l.y<headerBand);
            const topFullPage=tokens.filter(t=>t.y<headerBand);
            lines=[...mergeOCR(mergeOCR(topVector,hTokens),topFullPage),...lines.filter(l=>l.y>=headerBand)];
          }
        }
        if(!lines.length||data.confidence<65)issues.push("The scan has low OCR confidence. Check the original document.");
      }
      all.push(...lines);p.cleanup();
    }return {lines:all,issues:[...new Set(issues)],pages:doc.numPages,ocrPages};
  }finally{try{if(worker)await worker.terminate()}finally{await doc.destroy()}}
}
