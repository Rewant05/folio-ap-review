import {initialOrders} from "./engine.mjs";
// Replace this URL with your deployed Cloudflare Worker URL if enabling Shared Workspace.
const api="https://folio-workspace-sync.workers.dev";
const storageKey="folio-team-key-v1";
export const sharedKey=()=>sessionStorage.getItem(storageKey);
const hex=buffer=>[...new Uint8Array(buffer)].map(n=>n.toString(16).padStart(2,"0")).join("");
async function request(key,path,method="GET",body,headers={}){
  const result=await fetch(api+path,{method,headers:{Authorization:"Bearer "+key,...headers},body,cache:"no-store",referrerPolicy:"no-referrer",credentials:"omit"});
  if(!result.ok){const info=await result.json().catch(()=>({}));const err=Error(info.error||"Workspace sync failed. Check the connection and access key.");err.status=result.status;throw err}
  return result;
}
export async function connectWorkspace(input){
  const create=input==null,key=create?hex(crypto.getRandomValues(new Uint8Array(32))):input.trim();
  if(!/^[a-f0-9]{64}$/.test(key))throw Error("Paste the full 64-character access key.");
  if(create){
    await request(key,"/workspace","POST");
    const data=await (await request(key,"/workspace")).json();
    await request(key,"/workspace","PUT",JSON.stringify({orders:initialOrders,runs:[],revision:data.revision}));
  }else await request(key,"/workspace");
  sessionStorage.setItem(storageKey,key);return key;
}
export function disconnectWorkspace(){sessionStorage.removeItem(storageKey)}
export async function cloudTransaction(names,mode,task){
  const key=sharedKey();
  for(let attempt=0;attempt<4;attempt++){
    const data=await (await request(key,"/workspace")).json();
    const tables={orders:new Map(data.orders.map(p=>[p.id,p])),runs:new Map(data.runs.map(r=>[r.id,r]))};
    const getBlob=async id=>{const run=tables.runs.get(id);if(!run?.fileHash)return;return (await request(key,"/files/"+run.fileHash)).blob()};
    const putBlob=async (blob,id)=>{const digest=hex(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()));await request(key,"/files/"+digest,"PUT",blob);tables.runs.get(id).fileHash=digest};
    const t={objectStore:name=>name==="files"?{get:getBlob,add:putBlob}:{
      getAll:async()=>[...tables[name].values()],get:async id=>tables[name].get(id),
      put:async obj=>tables[name].set(obj.id,obj),add:async obj=>{if(tables[name].has(obj.id))throw Error("Record already exists.");tables[name].set(obj.id,obj)}
    }};
    const value=await task(t);if(mode==="readonly")return value;
    try{await request(key,"/workspace","PUT",JSON.stringify({orders:[...tables.orders.values()],runs:[...tables.runs.values()],revision:data.revision}));return value}
    catch(err){if(err.status!==409||attempt===3)throw err}
  }
}
