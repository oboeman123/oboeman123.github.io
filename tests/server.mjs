/* Test servers: the website (this repository) on :8080 and a copy of the publishing worker on :8787,
   with an in-memory stand-in for Cloudflare storage. Nothing here talks to the real service. */
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const ACCESS='test-access-code',ADMIN='test-admin-code-123';
export async function start(dir){
  const worker=(await import(pathToFileURL(path.join(ROOT,dir,'worker/worker.js')).href)).default;
  const kv=new Map(),meta=new Map();
  const DB={async get(k,t){const v=kv.get(k);return v==null?null:(t==='json'?JSON.parse(v):v)},
    async put(k,v,o){kv.set(k,typeof v==='string'?v:String(v));if(o&&o.metadata)meta.set(k,o.metadata);else meta.delete(k)},
    async getWithMetadata(k,t){return{value:await this.get(k,t),metadata:meta.get(k)||null}},
    async delete(k){kv.delete(k);meta.delete(k)},
    async list({prefix='',cursor,limit=1000}={}){const all=[...kv.keys()].filter(k=>k.startsWith(prefix)).sort(),st=+(cursor||0),pg=all.slice(st,st+limit),done=st+limit>=all.length;
      return{keys:pg.map(n=>({name:n,metadata:meta.get(n)})),list_complete:done,cursor:done?undefined:String(st+limit)}}};
  const BACKUP={...DB};   // separate store for backups
  {const kv2=new Map(),m2=new Map();Object.assign(BACKUP,{async get(k,t){const v=kv2.get(k);return v==null?null:(t==='json'?JSON.parse(v):v)},async put(k,v,o){kv2.set(k,String(v));if(o&&o.metadata)m2.set(k,o.metadata)},
    async delete(k){kv2.delete(k);m2.delete(k)},async list({prefix='',cursor}={}){const all=[...kv2.keys()].filter(k=>k.startsWith(prefix)).sort();return{keys:all.map(n=>({name:n,metadata:m2.get(n)})),list_complete:true}}})}
  const env={DB,BACKUP,SESSION_SECRET:'test-session-secret',ADMIN_CODE:ADMIN,ACCESS_CODE:ACCESS,PROGRAMS_DIR:'concert/programs',SITE_URL:`http://localhost:8080/${dir}/`,ALLOWED_ORIGINS:'http://localhost:8080'};
  const api=http.createServer(async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);
    try{const r=await worker.fetch(new Request('http://localhost:8787'+req.url,{method:req.method,headers:req.headers,body:['GET','HEAD','OPTIONS'].includes(req.method)?undefined:Buffer.concat(chunks)}),env);
      res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))}catch(e){res.writeHead(500);res.end(String(e))}});
  const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
  const site=http.createServer((req,res)=>{let f=path.join(ROOT,decodeURIComponent(req.url.split('?')[0]));if(!f.startsWith(ROOT)){res.writeHead(403);return res.end()}
    if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,'index.html');
    if(!fs.existsSync(f)){res.writeHead(404);return res.end()}
    res.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(res)});
  await Promise.all([new Promise(r=>api.listen(8787,r)),new Promise(r=>site.listen(8080,r))]);
  return{env,worker,close:()=>{api.close();site.close()}};
}
