/* Copies the test copy (concert-test/) to the live site (concert/), but only if every check passes,
   before and after the copy. Keeps concert/config.js (the test copy's says "test copy") and concert/SETUP.md.
   Used by the "Make test copy live" action. On a computer: node tests/promote.mjs */
import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),FROM=path.join(ROOT,'concert-test'),TO=path.join(ROOT,'concert');
const KEEP=new Set(['config.js','SETUP.md']);
const check=dir=>execFileSync(process.execPath,['smoke.mjs',dir],{cwd:path.join(ROOT,'tests'),stdio:'inherit'});
const walk=(d,base='')=>fs.readdirSync(path.join(d,base),{withFileTypes:true}).flatMap(e=>{const r=path.join(base,e.name);return e.isDirectory()?walk(d,r):[r]});
check('concert-test');
const want=new Set(walk(FROM).filter(f=>!KEEP.has(f)));
for(const f of walk(TO))if(!KEEP.has(f)&&!want.has(f))fs.rmSync(path.join(TO,f));   // files removed from the test copy
for(const f of want){const a=path.join(FROM,f),b=path.join(TO,f);fs.mkdirSync(path.dirname(b),{recursive:true});
  if(!fs.existsSync(b)||!fs.readFileSync(a).equals(fs.readFileSync(b)))fs.copyFileSync(a,b)}
check('concert');
console.log('The live copy now matches the test copy.');
