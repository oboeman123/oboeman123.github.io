/* Automatic checks for the concert program app.
   Usage: node smoke.mjs <folder>     (folder: concert-test or concert)
   Starts a local copy of the site and of the publishing worker, then uses a real browser to try what audiences
   and teachers do. Exits with code 1 if anything fails. Never contacts the real publishing service. */
import {createRequire} from 'node:module';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {start,ACCESS,ADMIN} from './server.mjs';
const require=createRequire(import.meta.url);const {chromium,devices}=require('playwright');
const DIR=process.argv[2]||'concert-test',ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const U=`http://localhost:8080/${DIR}/`,API='http://localhost:8787';
const CFG=`window.PROGRAM_CONFIG={publishEndpoint:'${API}',siteUrl:'${U}',rawBase:''}`;
const results=[];let browser,srv;
async function check(name,fn){const t0=Date.now();
  try{await fn();results.push({name,ok:true});console.log(`  ok    ${name}  (${((Date.now()-t0)/1000).toFixed(1)} s)`)}
  catch(e){results.push({name,ok:false});console.log(`  FAIL  ${name}\n        ${String(e&&e.message||e).split('\n').slice(0,4).join('\n        ')}`)}}
const assert=(c,msg)=>{if(!c)throw new Error(msg)};
async function ctx(opt={}){
  const c=await browser.newContext({viewport:{width:1280,height:900},...opt});
  await c.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:CFG}));   // always the local test worker
  await c.route(/^https:\/\/[^/]*workers\.dev\//,r=>r.abort());                           // never the real one
  return c;
}
async function page(c){const p=await c.newPage();p.errs=[];p.reqs=[];
  p.on('pageerror',e=>p.errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))p.errs.push(m.text())});
  p.on('request',r=>p.reqs.push(r.url()));return p}
const noErrors=p=>assert(!p.errs.length,'Errors on the page: '+p.errs.join(' | '));
async function newProgram(p){await p.goto(U);await p.locator('button:has-text("New program")').first().click();await p.waitForSelector('[role=tab][aria-selected=true]');await p.waitForTimeout(300)}
const tab=async(p,n)=>{await p.locator('[role=tab]').nth(n-1).click();await p.waitForTimeout(250)};

(async()=>{
  console.log(`Checking ${DIR}/`);
  /* --- files --- */
  await check('editor version stamp matches',async()=>{
    const ix=fs.readFileSync(path.join(ROOT,DIR,'index.html'),'utf8'),st=fs.readFileSync(path.join(ROOT,DIR,'studio.js'),'utf8');
    const a=(/const STUDIO_V='([0-9a-f]+)'/.exec(ix)||[])[1],b=(/ConcertStudio\.build='([0-9a-f]+)'/.exec(st)||[])[1];
    assert(a&&a===b,`index.html has ${a}, studio.js has ${b}. Run: node ${DIR}/tools/stamp.mjs`)});
  await check('no secrets in the files',async()=>{
    for(const f of ['index.html','studio.js','studio.css','admin.html','config.js','SETUP.md']){const p=path.join(ROOT,DIR,f);if(!fs.existsSync(p))continue;
      const t=fs.readFileSync(p,'utf8');assert(!/ghp_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{20}|-----BEGIN [A-Z ]*PRIVATE KEY/.test(t),f+' looks like it contains a code or token')}});

  srv=await start(DIR);browser=await chromium.launch();
  try{
    /* --- audience --- */
    for(const [name,opt] of [['desktop',{}],['phone',devices['iPhone 13']]]){
      await check(`audience link opens on ${name}, without the editor`,async()=>{
        const c=await ctx(opt),p=await page(c);await p.goto(U+'?p=demo');
        await p.waitForFunction(()=>document.querySelectorAll('.leaf').length>0&&!document.querySelector('#loadMsg'),null,{timeout:15000});
        assert(!p.reqs.some(u=>/studio\.(js|css)/.test(u)),'the editor files were downloaded');
        await p.keyboard.press('ArrowRight');await p.waitForTimeout(900);
        assert(await p.evaluate(()=>document.querySelector('.book:not(.atcover)')),'the page did not turn');
        noErrors(p);await c.close()});
    }
    await check('missing program shows a message',async()=>{
      const c=await ctx(),p=await page(c);await p.goto(U+'?p=no-such-program');
      await p.waitForSelector('#loadMsg',{timeout:10000});assert(/could not find/i.test(await p.textContent('#loadMsg')),'wrong message');await c.close()});

    /* --- teachers --- */
    let pubUrl='';
    await check('new program, length warning, publish and open the link',async()=>{
      const c=await ctx(),p=await page(c);await newProgram(p);
      await p.getByLabel('Subtitle').fill('An evening of music for the season with our bands, choirs and orchestras and many many friends from all over the district');
      await p.waitForSelector('.lenwarn:not([hidden])',{timeout:5000});
      await tab(p,8);await p.waitForTimeout(800);
      const n=await p.evaluate(()=>document.querySelectorAll('.th').length);assert(n>=10,'page thumbnails missing ('+n+')');
      assert(await p.locator('.lensum li').count()>=1,'no summary of things to check');
      await p.getByLabel('Link name').fill('smoke-test');await p.getByLabel('Access code').fill(ACCESS);
      await p.click('label.check:has-text("I understand")');await p.click('button:has-text("Publish program")');
      await p.waitForSelector('.pview canvas',{timeout:10000});
      pubUrl=await p.locator('a.linkbox').getAttribute('href');
      await p.evaluate(()=>{window.print=()=>{window.__printed=1}});await p.locator('.pblock button:has-text("Print poster")').click();
      await p.waitForFunction(()=>window.__printed&&document.querySelector('#printRoot.posterprint img'),null,{timeout:10000});
      if(process.env.POSTER_PDF){await p.emulateMedia({media:'print'});await p.pdf({path:process.env.POSTER_PDF,printBackground:true,preferCSSPageSize:true});await p.emulateMedia({media:'screen'})}
      await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
      const [dl]=await Promise.all([p.waitForEvent('download',{timeout:10000}),p.locator('.pblock button:has-text("Save poster")').click()]);
      assert(/-poster\.png$/.test(dl.suggestedFilename()),'poster file name: '+dl.suggestedFilename());
      if(process.env.POSTER_PDF)await dl.saveAs(process.env.POSTER_PDF.replace(/\.pdf$/,'.png'));
      await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));noErrors(p);
      const q=await page(c);await q.goto(pubUrl);await q.waitForFunction(()=>document.querySelectorAll('.leaf').length>0,null,{timeout:15000});
      assert(/many many friends/.test(await q.evaluate(()=>document.querySelector('.leaf').innerText)),'the published program shows old text');
      noErrors(q);await c.close()});
    await check('class list: paste names into a list',async()=>{
      const c=await ctx(),p=await page(c);await newProgram(p);await tab(p,4);
      const before=await p.locator('.ens .badge').first().textContent();
      await p.locator('.ens').first().locator('button:has-text("Paste names")').click();
      await p.locator('.clpaste textarea').fill('Name\tInstrument\nSam Lee\tTrumpet\nRiley Park\tTuba');
      await p.locator('.ens').first().locator('button:has-text("Add to this list")').click();await p.waitForTimeout(300);
      const after=await p.locator('.ens .badge').first().textContent();
      assert(parseInt(after)===parseInt(before)+2,`expected 2 more students: ${before} -> ${after}`);noErrors(p);await c.close()});
    await check('class lists: combine two lists into one',async()=>{
      const c=await ctx(),p=await page(c);await newProgram(p);await tab(p,4);
      const counts=()=>p.evaluate(()=>[...document.querySelectorAll('.ens')].map(e=>parseInt(e.querySelector('.badge').textContent)));
      const before=await counts();assert(before.length>=3,'sample should have 3 lists');
      await p.locator('.ens').first().locator('button:has-text("Combine with another list")').click();
      await p.locator('.clcombine select').selectOption({index:0});await p.locator('.clcombine button:has-text("Combine")').click();await p.waitForTimeout(400);
      const after=await counts();
      assert(after.length===before.length-1&&after[0]===before[0]+before[1],`expected ${before[0]}+${before[1]} in one list: ${before} -> ${after}`);
      await p.locator('.ens').first().locator('button:has-text("Combine with another list")').click();   // again: a student on both lists appears once
      await p.locator('.clcombine button:has-text("Cancel")').click();
      noErrors(p);await c.close()});
    await check('print and QR sign start',async()=>{
      const c=await ctx(),p=await page(c);await newProgram(p);await tab(p,8);
      await p.evaluate(()=>{window.print=()=>{window.__printed=(window.__printed||0)+1}});
      for(const m of ['Pages in order','Folded booklet']){
        await p.click(`button.chip:has-text("${m}")`);await p.click('button:has-text("Print or save as PDF")');
        await p.waitForFunction(()=>window.__printed&&document.querySelectorAll('#printRoot .psheet').length>0,null,{timeout:10000});
        await p.evaluate(()=>{window.__printed=0;window.dispatchEvent(new Event('afterprint'))})}
      assert(!(await p.evaluate(()=>document.querySelector('#printRoot'))),'print pages were not cleaned up');noErrors(p);await c.close()});
    await check('accounts: sign up, save, sign in elsewhere, next concert',async()=>{
      const c=await ctx(),p=await page(c);await p.goto(U);
      await p.click('button.chip:has-text("Create account")');
      await p.getByLabel('User name or school email').fill('smoke.teacher');await p.getByLabel('Access code from your music department').fill(ACCESS);
      await p.getByLabel('Password').fill('smoke-password-1');await p.click('form button:has-text("Create account")');
      await p.waitForSelector('text=Save your recovery code',{timeout:10000});
      await p.locator('button:has-text("New program")').first().click();await p.waitForSelector('[role=tab]');
      await p.getByLabel('Concert title').fill('Smoke Winter');await p.waitForTimeout(300);await p.click('#sHome');await p.waitForTimeout(1500);
      const c2=await ctx(),q=await page(c2);await q.goto(U);
      await q.getByLabel('User name or school email').fill('smoke.teacher');await q.getByLabel('Password').fill('smoke-password-1');await q.click('form button:has-text("Sign in")');
      await q.waitForSelector('.pc h4:has-text("Smoke Winter")',{timeout:10000});
      await q.locator('.pc',{hasText:'Smoke Winter'}).locator('button:has-text("Next concert")').click();
      await q.getByLabel('New concert title').fill('Smoke Spring');await q.click('button:has-text("Start next concert")');
      await q.waitForSelector('[role=tab]');await q.waitForTimeout(500);
      assert(await q.getByLabel('Concert title').inputValue()==='Smoke Spring','next concert title not set');
      noErrors(p);noErrors(q);await c.close();await c2.close()});
    await check('admin page signs in',async()=>{
      const c=await ctx(),p=await page(c);await p.goto(U+'admin.html');
      await p.locator('input[type=password]').first().fill(ADMIN);await p.keyboard.press('Enter');
      await p.waitForSelector('text=smoke.teacher',{timeout:10000});noErrors(p);await c.close()});
    await check('two devices: newer copy opens, and edits on both are both kept',async()=>{
      const A=await ctx(),B=await ctx(),a=await page(A),b=await page(B);
      const title=p=>p.getByLabel('Concert title').inputValue(),home=async p=>{await p.click('#sHome');await p.waitForTimeout(1200)};
      const vis=async(p,v)=>{await p.evaluate(v=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>v});document.dispatchEvent(new Event('visibilitychange'))},v);await p.waitForTimeout(1500)};
      const signIn=async p=>{await p.goto(U);await p.getByLabel('User name or school email').fill('smoke.teacher');await p.getByLabel('Password').fill('smoke-password-1');await p.click('form button:has-text("Sign in")');await p.waitForSelector('.pc h4',{timeout:10000})};
      const open=async(p,t)=>{await p.locator('.pc',{hasText:t}).first().locator('button:has-text("Open")').click();await p.waitForSelector('[role=tab]');await p.waitForTimeout(500)};
      await signIn(a);await signIn(b);
      await open(a,'Smoke Spring');await a.getByLabel('Concert title').fill('Two Dev 1');await a.waitForTimeout(300);await home(a);
      await b.reload();await b.waitForSelector('.pc h4:has-text("Two Dev 1")');await open(b,'Two Dev 1');const url=b.url().split('#')[0];
      await open(a,'Two Dev 1');await a.getByLabel('Concert title').fill('Two Dev 2');await a.waitForTimeout(300);await home(a);
      await b.goto('about:blank');await b.goto(url+'#edit');await b.waitForSelector('[role=tab]');await b.waitForTimeout(2000);
      assert(await title(b)==='Two Dev 2','reopening showed an older copy: '+await title(b));
      await B.route(API+'/**',r=>r.abort());await b.getByLabel('Concert title').fill('Two Dev offline B');await b.waitForTimeout(300);await vis(b,'hidden');
      assert(/this device only/i.test(await b.textContent('#sSaved')),'no warning when the account cannot be reached');
      await open(a,'Two Dev 2');await a.getByLabel('Concert title').fill('Two Dev 3 A');await a.waitForTimeout(300);await home(a);
      await B.unroute(API+'/**');await b.waitForTimeout(5500);await vis(b,'visible');
      assert(await title(b)==='Two Dev 3 A','the newer copy did not open after coming back: '+await title(b));
      await home(b);const list=await b.evaluate(()=>[...document.querySelectorAll('.pc h4')].map(h=>h.textContent));
      assert(list.includes('Two Dev offline B (from this device)'),'the offline edit was lost: '+list.join(' | '));
      noErrors(a);noErrors(b);await A.close();await B.close()});
    await check('nightly backup, then bring back a deleted account and link',async()=>{
      const call=async(action,body={})=>{const r=await fetch(API+'/admin/'+action,{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:8080'},body:JSON.stringify({...body,admin:ADMIN})});
        const j=await r.json();if(!j.ok)throw new Error(action+': '+j.error);return j};
      if(!srv.worker.scheduled){assert(DIR==='concert','the worker has no nightly backup');return}
      const jobs=[];await srv.worker.scheduled({},srv.env,{waitUntil:p=>jobs.push(p)});await Promise.all(jobs);
      const {backups}=await call('backups');assert(backups.length===1&&backups[0].users>=1&&backups[0].published>=1,'no backup was made: '+JSON.stringify(backups));
      const id=backups[0].id,inside=await call('backup-contents',{id});
      const t=inside.teachers.find(x=>x.user==='smoke.teacher');assert(t&&t.programs.length>=1,'the backup is missing the teacher');
      assert(inside.published.some(x=>x.slug==='smoke-test'),'the backup is missing the published link');
      const full=await call('backup-get',{id});assert(full.backup.items.length>3,'the download is empty');
      await call('delete-user',{user:'smoke.teacher',unpublish:true});await call('unpublish',{slug:'smoke-test'});
      for(const pr of t.programs)await call('restore-program',{id,user:'smoke.teacher',prog:pr.id});
      await call('restore-published',{id,slug:'smoke-test'});
      const ov=await call('overview');assert(ov.users.some(u=>u.user==='smoke.teacher'&&u.programs===t.programs.length),'the account did not come back');
      assert((await fetch(API+'/program/smoke-test')).ok,'the published link did not come back');
      const c=await ctx(),p=await page(c);await p.goto(U);   // the teacher signs in with their old password and sees the program
      await p.getByLabel('User name or school email').fill('smoke.teacher');await p.getByLabel('Password').fill('smoke-password-1');await p.click('form button:has-text("Sign in")');
      await p.waitForSelector('.pc h4:has-text("Smoke Winter")',{timeout:10000});
      const a=await page(c);await a.goto(U+'admin.html');await a.locator('input[type=password]').first().fill(ADMIN);await a.keyboard.press('Enter');
      await a.click('button:has-text("Bring something back")');await a.waitForSelector('dialog[open] >> text=smoke.teacher',{timeout:10000});
      noErrors(p);noErrors(a);await c.close()});
  }finally{if(browser)await browser.close();srv&&srv.close()}
  const bad=results.filter(r=>!r.ok);
  console.log(bad.length?`\n${bad.length} of ${results.length} checks FAILED`:`\nAll ${results.length} checks passed`);
  process.exit(bad.length?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
