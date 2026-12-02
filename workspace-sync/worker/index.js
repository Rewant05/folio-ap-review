const defaultOrigins = [
  "https://folio-ap-review.netlify.app",
  "http://127.0.0.1:8000",
  "http://localhost:8000"
];
function allowedOrigins(env){
  const extra=String(env?.ALLOWED_ORIGINS||"").split(",").map(s=>s.trim().replace(/\/+$/,"")).filter(Boolean);
  return new Set([...defaultOrigins,...extra]);
}
const json = (value,status=200,extra={}) => new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json",...extra}});
const hex = bytes => [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,"0")).join("");
async function dispatch(req,bucket) {
  const path=new URL(req.url).pathname,method=req.method;
  if(path==="/health" && method==="GET")return json({available:Boolean(bucket)});
  const key=req.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if(!key)return json({error:"An access key is required."},401);
  const prefix=hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key)))+"/";
  const ledger=prefix+"ledger";
  if(path==="/workspace" && method==="POST"){
    const fresh=await bucket.put(ledger,JSON.stringify({orders:[],runs:[]}),{onlyIf:{etagDoesNotMatch:"*"}});
    return fresh?json({created:true},201):json({error:"Workspace already exists."},409);
  }
  const current=await bucket.head(ledger);
  if(!current)return json({error:"Workspace key was not found."},404);
  if(path==="/workspace" && method==="GET"){
    const result=await bucket.get(ledger);
    const data=await result.json();
    return json({...data,revision:result.etag},200,{ETag:result.httpEtag});
  }
  if(path==="/workspace" && method==="PUT"){
    const body=await req.arrayBuffer();
    if(body.byteLength>6*1024*1024)return json({error:"Workspace metadata limit reached."},413);
    let data;try{data=JSON.parse(new TextDecoder().decode(body))}catch{return json({error:"Invalid workspace data."},400)}
    if(!data||typeof data!=="object")return json({error:"Invalid workspace data."},400);
    const legacy=req.headers.get("If-Match")?.replace(/^W\//,"");
    if(data.revision!==current.etag&&legacy!==current.httpEtag)return json({error:"Another reviewer updated this workspace."},409);
    if(!Array.isArray(data.orders)||!Array.isArray(data.runs)||data.orders.length>3000||data.runs.length>5000)return json({error:"Workspace capacity or format is invalid."},400);
    const saved=await bucket.put(ledger,JSON.stringify({orders:data.orders,runs:data.runs}),{onlyIf:{etagMatches:current.etag}});
    return saved?json({saved:true}):json({error:"Another reviewer updated this workspace."},409);
  }
  const file=path.match(/^\/files\/([a-f0-9]{64})$/);
  if(file){const name=prefix+"files/"+file[1];
    if(method==="PUT"){
      const body=await req.arrayBuffer();
      if(body.byteLength>12*1024*1024||body.byteLength<5)return json({error:"Invalid PDF size."},413);
      if(hex(await crypto.subtle.digest("SHA-256",body))!==file[1]||!new TextDecoder().decode(body.slice(0,1024)).includes("%PDF-"))return json({error:"Invalid PDF content."},400);
      await bucket.put(name,body,{onlyIf:{etagDoesNotMatch:"*"}});return json({saved:true});
    }
    if(method==="GET"){const obj=await bucket.get(name);return obj?new Response(obj.body,{headers:{"Content-Type":"application/pdf"}}):json({error:"Source file unavailable."},404)}
  }
  return json({error:"Unknown workspace request."},404);
}
export default {async fetch(req,env){
  const origin=req.headers.get("Origin"),permitted=origin?allowedOrigins(env).has(origin):false;
  if(origin&&!permitted)return json({error:"Unrecognized origin."},403);
  const cors={"Access-Control-Allow-Origin":origin||defaultOrigins[0],"Access-Control-Allow-Headers":"Authorization, Content-Type, If-Match","Access-Control-Allow-Methods":"GET,POST,PUT,OPTIONS","Access-Control-Expose-Headers":"ETag","Cache-Control":"no-store","Vary":"Origin","Referrer-Policy":"no-referrer"};
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  let response;try{response=await dispatch(req,env?.BUCKET)}catch{return json({error:"Workspace storage is temporarily unavailable."},503,cors)}
  const headers=new Headers(response.headers);for(const [key,value]of Object.entries(cors))headers.set(key,value);
  return new Response(response.body,{status:response.status,headers});
}};
