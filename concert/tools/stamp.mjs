/* Run after changing studio.js or studio.css:  node tools/stamp.mjs
   It writes one version into index.html (STUDIO_V) and studio.js (the build line at the end), so a browser
   never runs an old page with a new editor or the other way round. */
import fs from 'fs';import crypto from 'crypto';import path from 'path';import {fileURLToPath} from 'url';
const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'..'),f=n=>path.join(dir,n);
const swap=(text,re,v,name)=>{if((text.match(re)||[]).length!==1)throw new Error('version line not found once in '+name);return text.replace(re,(m,a,b)=>a+v+b)};
let js=fs.readFileSync(f('studio.js'),'utf8');const css=fs.readFileSync(f('studio.css'),'utf8');
const JS_RE=/(window\.ConcertStudio\.build=')[^']*(';)/g,HTML_RE=/(const STUDIO_V=')[^']*(';)/g;
const v=crypto.createHash('sha1').update(js.replace(JS_RE,'')+'\0'+css).digest('hex').slice(0,10);
js=swap(js,JS_RE,v,'studio.js');
const html=swap(fs.readFileSync(f('index.html'),'utf8'),HTML_RE,v,'index.html');
fs.writeFileSync(f('studio.js'),js);fs.writeFileSync(f('index.html'),html);
console.log('studio version',v);
