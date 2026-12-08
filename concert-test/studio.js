/* Concert Program Studio: the editor and the "My programs" screen.
   index.html loads this file (and studio.css) only on teachers' pages, so an audience link never downloads it.
   The page hands over what the editor shares with it as CP: values that change (cfg, CUR, SLUG, ...) are read as CP.x. */
window.ConcertStudio=function(CP){
'use strict';
const{
  $,ACC_KEY,ANIMS,CONF,COVERS,COVER_CATS,DEFAULT,EMBLEMS,FONTS,FX,HONORS,LIB,PKEY,SCHEMA,THEMES,app,applyT,applyTheme,artThumb,buildBook,clamp,coverById,
  coverDefaults,dropMiddle,el,fetchProgram,fitIn,getPubs,goPage,h,instRank,layout,libBySlug,maxRest,newId,normalize,pageList,panelAlphaDefault,
  parseCredit,progUrl,properCase,renderPage,saveLib,setCustom,setPub,slugOk,splitName,state,store,updateUI,whenLine
}=CP;
document.querySelectorAll('#studio,#sToast').forEach(n=>n.remove());   // left by a start that failed
document.body.insertAdjacentHTML('beforeend',`<div class="studio" id="studio" role="dialog" aria-modal="true" aria-labelledby="sTitle">
  <header class="s-top">
    <div class="s-brand"><span class="s-logo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 17.5a3 3 0 1 1-2-2.83V5l12-2v11.5a3 3 0 1 1-2-2.83V6.36L9 7.7z"/></svg></span>
      <div><h2 id="sTitle">Concert Program Studio</h2><p>Edit details, upload class lists and publish your program</p></div></div>
    <div class="s-acts">
      <button class="sbtn" id="sHome" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/></svg><span class="lb">My programs</span></button>
      <span class="saved" id="sSaved" role="status">✓ Saved</span>
      <button class="sbtn" id="sExport" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg><span class="lb">Export (.json)</span></button>
      <button class="sbtn" id="sImport" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V5M7 10l5-5 5 5M5 20h14"/></svg><span class="lb">Import (.json)</span></button>
      <input type="file" id="sImportFile" accept=".json,application/json" hidden>
      <button class="sbtn gold" id="sPreview" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5c3-1.5 6-1.5 8 .5 2-2 5-2 8-.5v14c-3-1.5-6-1.5-8 .5-2-2-5-2-8-.5z"/><path d="M12 5.5v14"/></svg>Preview Flipbook</button>
    </div>
  </header>
  <nav class="s-tabs" id="tabs" role="tablist" aria-label="Studio sections"></nav>
  <div class="s-body" id="sBody"></div>
</div>
<div class="toast" id="sToast" role="status" aria-live="polite"></div>`);
let ACC=store.get(ACC_KEY,null),ACCOUNTS=true,cloudIdx={};   // sign-in shows unless the service says accounts are off
let cloudT=0,cloudDirty=false,roomWarned=false;
function saveDraft(){
  if(!CP.CUR)return;
  const it=LIB.items[CP.CUR]||(LIB.items[CP.CUR]={id:CP.CUR,slug:''}),S=CP.cfg.show,T=THEMES[CP.cfg.theme]||{};
  Object.assign(it,{title:S.title||'Untitled',updated:Date.now(),date:S.dateISO||'',art:CP.cfg.coverArt||'',color:(CP.cfg.colors&&CP.cfg.colors.cover)||T.cover||''});
  if(!store.set(PKEY(CP.CUR),CP.cfg)&&!roomWarned){roomWarned=true;toast(ACC?'This browser is out of room, but your account still has your changes.':'This browser is out of room. Delete old programs or sign in to save to your account.')}
  saveLib();
  if(ACC){cloudDirty=true;clearTimeout(cloudT);cloudT=setTimeout(cloudSave,45000)}
}
async function cloudSave(){
  clearTimeout(cloudT);if(!ACC||!CP.CUR||!cloudDirty)return;
  const id=CP.CUR,cfg=CP.cfg,it=LIB.items[id];if(!it)return;   // kept: going home clears CP.CUR while this runs
  if(await pullNewer(true,id))return;   // changed on another device since: never write over it
  if(!cloudDirty&&CP.CUR===id)return;cloudDirty=false;
  try{await callCloud('save',{token:ACC.token,id,program:cfg,meta:{title:it.title,slug:it.slug||'',updated:it.updated,date:it.date,art:it.art==='custom'?'':it.art,color:it.color}});it.cloud=true;it.owner=ACC.user;it.synced=it.updated;saveLib();cloudWarn(false)}
  catch(e){cloudDirty=e.status!==401;if(cloudDirty){cloudWarn(true);cloudT=setTimeout(cloudSave,60000)}}   // try again in a minute
}
/* When the account cannot be reached (no connection, or a school web filter), say so: the changes are only on this device. */
let cloudOff=false;
function cloudWarn(on){cloudOff=on;const b=document.getElementById('sSaved');if(!b)return;b.classList.toggle('off',on);
  if(on){b.textContent='⚠ Saved on this device only';b.title='Your account could not be reached, so other devices do not have these changes yet. It keeps trying.'}else{b.title='';if(!b.classList.contains('busy'))b.textContent='✓ Saved'}}
/* A program saved on this device may be older than the copy in the account (edited on another device since).
   Check before it is shown or edited, and when the tab comes back. If both changed, this device's version is kept as a copy. */
let pulling=null,pulledAt=0;
function pullNewer(force,id){
  id=id||CP.CUR;
  if(!ACC||!id||CP.SLUG||pulling||(!force&&Date.now()-pulledAt<5000))return pulling||Promise.resolve(false);
  const it=LIB.items[id];if(!it||(it.owner&&it.owner!==ACC.user)||!(it.cloud||cloudIdx[id]))return Promise.resolve(false);
  pulledAt=Date.now();const cfg0=id===CP.CUR?CP.cfg:store.get(PKEY(id),null);
  return pulling=(async()=>{
    try{
      const j=await callCloud('list',{token:ACC.token}),f={};j.programs.forEach(x=>f[x.id]=x);cloudIdx=f;
      /* changed elsewhere: the account's copy is newer than the one this device last saved or opened */
      const c=f[id],base=it.synced!=null?it.synced:(it.updated||0);if(!c||(c.updated||0)<=base)return false;
      const d=(await callCloud('load',{token:ACC.token,id})).program;
      const mine=(cloudDirty&&(id===CP.CUR||!CP.CUR))||(it.synced!=null&&(it.updated||0)>(it.synced||0));   // changes here that never reached the account
      if(mine&&cfg0){const nid=newId(),t=(it.title||'Untitled')+' (from this device)';store.set(PKEY(nid),cfg0);
        const m=LIB.items[nid]={id:nid,slug:'',title:t,updated:Date.now(),date:it.date,art:it.art,color:it.color};
        callCloud('save',{token:ACC.token,id:nid,program:cfg0,meta:{title:t,slug:'',updated:m.updated,date:m.date,art:m.art==='custom'?'':m.art,color:m.color}}).then(()=>{m.cloud=true;m.owner=ACC.user;m.synced=m.updated;saveLib();if(homeMode)renderHome(true)}).catch(()=>{})}
      store.set(PKEY(id),d);Object.assign(it,{title:c.title||it.title,slug:c.slug||'',updated:c.updated,synced:c.updated,date:c.date||'',art:c.art||it.art,color:c.color||it.color,cloud:true,owner:ACC.user});saveLib();
      clearTimeout(cloudT);cloudDirty=false;cloudWarn(false);
      if(id===CP.CUR){CP.cfg=normalize(d);pending=null;applyTheme();FX.configure(CP.cfg.anim);
        if(studioOpen()&&!homeMode){bookDirty=true;renderEditor()}else if(!homeMode)rebuild()}
      if(homeMode)renderHome(true);
      toast((id===CP.CUR?'Opened the newer version from your account.':'Your account had a newer version of “'+(c.title||'a program')+'”.')+(mine?' Changes made on this device are kept as a separate copy in My programs.':''));
      return true;
    }catch(e){return false}finally{pulling=null}
  })();
}
addEventListener('pagehide',()=>{if(!CP.SLUG)flushSave();if(cloudDirty&&ACC&&CP.CUR&&navigator.sendBeacon){try{const it=LIB.items[CP.CUR];navigator.sendBeacon(CONF.publishEndpoint.replace(/\/+$/,'')+'/save',new Blob([JSON.stringify({token:ACC.token,id:CP.CUR,program:CP.cfg,meta:{title:it.title,slug:it.slug||'',updated:it.updated,date:it.date,art:it.art==='custom'?'':it.art,color:it.color}})],{type:'text/plain'}))}catch(e){}}});
/* Phones often close a backgrounded tab without pagehide: save when the page is hidden. */
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&!CP.SLUG){flushSave();cloudSave()}else if(document.visibilityState==='visible'&&!homeMode)pullNewer()});

/* =====================================================================
   PROGRAM STUDIO (editor)
   ===================================================================== */
const studio=$('#studio'),sBody=$('#sBody'),sTabs=$('#tabs');
void studio.offsetWidth;   // style it closed first, so its first opening fades in
let previewFn=null,tab='event',uid=0,t1=0,t2=0,pvRaf=0,lastEdit=null,bookDirty=false,editDirty=false,touched=false,themeDirty=false,pending=null,toastT=0;
const openNotes=new WeakSet(),openCL=new WeakSet();
let newObj=null;
const markNew=(obj,node)=>{if(obj&&obj===newObj&&node)node.setAttribute('data-new','');return node};
const studioOpen=()=>studio.classList.contains('open');
const ICON={up:'<path d="M6 14l6-6 6 6"/>',down:'<path d="M6 10l6 6 6-6"/>',del:'<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',dup:'<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  note:'<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7"/>',edit:'<path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z"/>',
  dl:'<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',ul:'<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',book:'<path d="M4 5c3-1.5 6-1.5 8 .5 2-2 5-2 8-.5v14c-3-1.5-6-1.5-8 .5-2-2-5-2-8-.5z"/><path d="M12 5.5v14"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',sort:'<path d="M7 4v16M3 16l4 4 4-4M14 6h7M14 11h5M14 16h3"/>',copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'};
const svg=k=>`<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
const ib=(k,label,fn,dis,cls)=>{const b=el('button',{class:'ib'+(cls?' '+cls:''),type:'button','aria-label':label,title:label,disabled:dis?'':null});b.innerHTML=svg(k);b.addEventListener('click',fn);return b};
const sbtn=(label,fn,o={})=>{const b=el('button',{type:'button',class:'sbtn'+(o.cls?' '+o.cls:'')});b.innerHTML=(o.icon?svg(o.icon):'')+`<span class="${o.icon&&o.short?'lb':''}">${h(label)}</span>`;b.addEventListener('click',fn);return b};
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const sameName=(a,b)=>{a=norm(a);b=norm(b);return!!a&&!!b&&(a===b||a.includes(b)||b.includes(a))};
function toast(msg){const t=$('#sToast');t.textContent=msg;t.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('show'),2600)}
function setSaved(ok){const b=$('#sSaved');b.classList.toggle('busy',!ok);if(cloudOff&&ok)return cloudWarn(true);b.textContent=ok?'✓ Saved':'Saving…'}
function rebuild(){
  bookDirty=false;applyTheme();if(CP.leaves.length)buildBook();else layout();
  state.rest=clamp(state.rest,0,maxRest());state.t=state.rest;state.v=0;applyT();updateUI();
}
/* Saves the draft; the book behind the studio is rebuilt when the studio closes (or right away if it is closed). */
/* The cover preview redraws at most once per frame, however fast the input events come. */
function schedPreview(){if(previewFn&&!pvRaf)pvRaf=requestAnimationFrame(()=>{pvRaf=0;if(previewFn)previewFn()})}
function commit(structural,noPreview){
  editDirty=touched=true;setSaved(false);clearTimeout(t1);if(!noPreview)schedPreview();schedLen();
  t1=setTimeout(()=>{t1=0;saveDraft();setSaved(true);bookDirty=true;if(!studioOpen())rebuild();if(structural)renderEditor()},structural?0:350);
}
/* For settings that do not change the pages (animation, page-turn feel): save once the slider stops. */
function saveSoon(){touched=true;setSaved(false);clearTimeout(t2);t2=setTimeout(()=>{t2=0;saveDraft();setSaved(true)},350)}
function flushSave(){
  if(t1){clearTimeout(t1);t1=0;saveDraft();bookDirty=true;setSaved(true)}
  if(t2){clearTimeout(t2);t2=0;saveDraft();setSaved(true)}
}
function liveLook(){FX.configure(CP.cfg.anim);themeDirty=true;saveSoon()}   // themeDirty: the effect layer is set by applyTheme   // the effect is applied when the editor closes
/* Theme colors restyle the whole page, so while the editor hides it, only do that where a preview shows them. */
function themeLook(){if(studioOpen()&&tab!=='event')themeDirty=true;else applyTheme()}

/* ---- field helpers ---- */
function fText(label,get,set,o={}){
  const id='f'+(++uid);
  const inp=o.area?el('textarea',{id,rows:o.rows||4,placeholder:o.ph||null}):el('input',{id,type:'text',placeholder:o.ph||null,list:o.list||null});
  inp.value=get()||'';inp.addEventListener('input',()=>set(inp.value));
  return el('div',{class:'fld'+(o.full?' full':'')},el('label',{for:id},label),inp);
}
function fRange(label,get,set,min,max,fmt){
  const id='f'+(++uid),r=el('input',{id,type:'range',min,max,value:get()}),out=el('output',{for:id},fmt?fmt(get()):get());
  r.addEventListener('input',()=>{out.textContent=fmt?fmt(+r.value):r.value;set(+r.value)});
  return el('div',{class:'fld'},el('label',{for:id},label),el('div',{class:'row'},r,out));
}
function fCheck(label,get,set,hint){
  const id='f'+(++uid),c=el('input',{id,type:'checkbox'});c.checked=!!get();c.addEventListener('change',()=>set(c.checked));
  return el('label',{class:'check',for:id},c,el('span',null,label,hint?el('div',{class:'note'},hint):null));
}
function fChips(label,opts,get,set){
  const box=el('div',{class:'chips',role:'group','aria-label':label});
  Object.entries(opts).forEach(([k,v])=>{const b=el('button',{type:'button',class:'chip','aria-pressed':get()===k},v);b.addEventListener('click',()=>{set(k);box.querySelectorAll('.chip').forEach(x=>x.setAttribute('aria-pressed',x===b))});box.append(b)});
  return el('div',{class:'fld'},el('span',{class:'lab'},label),box);
}
function fColor(label,get,set,reset){
  const id='f'+(++uid),inp=el('input',{id,type:'color',value:get()});
  inp.addEventListener('input',()=>set(inp.value));
  const row=el('div',{class:'row'},inp);
  if(reset){const r=el('button',{type:'button',class:'sbtn sm quiet'},'Use theme color');r.addEventListener('click',()=>{reset();inp.value=get()});row.append(r)}
  return el('div',{class:'fld'},el('label',{for:id},label),row);
}
const wrap=()=>el('div',{class:'s-wrap'});
function card(title,sub,cls){const c=el('section',{class:'card'+(cls?' '+cls:'')});if(title)c.append(el('div',{class:'card-h'},el('h3',null,title),sub?el('p',null,sub):null));return c}
const grid=(...k)=>el('div',{class:'grid'},...k);
const track=(node,pg)=>{node.addEventListener('focusin',()=>{lastEdit=pg});node.addEventListener('click',()=>{lastEdit=pg});slots.push({src:pg,host:node});return node};   // also where its length warning goes

/* ---- page helpers ---- */
const blockLen=i=>{let j=i+1;while(j<CP.cfg.pages.length&&CP.cfg.pages[j].type==='classlist')j++;return j-i};
function moveBlock(pg,neighbor,dir){
  const i=CP.cfg.pages.indexOf(pg),n=blockLen(i),blk=CP.cfg.pages.splice(i,n);
  let t=CP.cfg.pages.indexOf(neighbor);if(dir>0)t+=blockLen(t);
  CP.cfg.pages.splice(t,0,...blk);
}
function insertAfterLast(types,pg){
  let at=-1;CP.cfg.pages.forEach((p,i)=>{if(types.includes(p.type))at=i});
  if(at>=0)at+=blockLen(at);else{at=CP.cfg.pages.length;while(at>0&&['thanks','events'].includes(CP.cfg.pages[at-1].type))at--}
  CP.cfg.pages.splice(at,0,pg);
}
const listsFor=pg=>CP.cfg.pages.filter(p=>p.type==='classlist'&&sameName(p.heading,pg.heading));
/* Pop-up confirm() is blocked inside the artifact frame, so destructive buttons ask for a second tap instead. */
let armKey=null,armT=0,armBtn=null,lastBtn=null;
studio.addEventListener('click',e=>{lastBtn=e.target.closest('button')},true);
function disarm(){clearTimeout(armT);armKey=null;if(armBtn)armBtn.classList.remove('armed');armBtn=null}
function confirmTwice(key,msg,fn){
  if(armKey===key){disarm();fn();return}
  disarm();armKey=key;armBtn=lastBtn;if(armBtn)armBtn.classList.add('armed');
  toast(msg);armT=setTimeout(disarm,4000);
}
function delPage(pg,what){confirmTwice(pg,`Tap delete again to remove ${what}.`,()=>{const i=CP.cfg.pages.indexOf(pg);if(i>=0)CP.cfg.pages.splice(i,1);commit(true);toast('Deleted.')})}

/* =========== Length warnings ===========
   Long text is shrunk to fit its page, and past a point it no longer fits. A hidden copy of each page, at a fixed
   size, shows how much. The book scales with the screen, so the result holds on every device. */
const LEN={line:.7,page:.8};      // warn when a cover line prints under 70% of its normal size, or a page's text under 80%
const LINE_LABEL={ensemble:'School or organization',title:'Concert title',subtitle:'Subtitle',date:'Date and time',venue:'Venue',dirName:'Director name',dirRole:'Position'};
let slots=[],lenIssues=null,lenFor=null,lenT=0,lenGen=0,lenProbe=null,lenFontWait=false;
const lenCache=new Map();
function lineKey(e){const p=e.parentElement;
  return e.closest('.kick')?'ensemble':e.closest('.ttl')?'title':e.closest('.role')?'dirRole':e.closest('.dir')?'dirName':e.closest('.sub')?'subtitle':
    e.closest('.when')?(p===p.parentElement.firstElementChild?'date':'venue'):''}
/* How one laid-out page fit: fit is the page's text scale, clf the class list names' scale, lf each cover line's scale.
   cs is the cover's Text size setting. */
function readFit(face){
  const c=face.querySelector('.content');if(!c)return{fit:1,cs:1,clf:1,cut:false,lines:[],names:false};
  const num=(n,k)=>parseFloat(n&&n.style.getPropertyValue(k))||1,pad=n=>{const s=getComputedStyle(n);return parseFloat(s.paddingLeft)+parseFloat(s.paddingRight)};
  const lines=[...face.querySelectorAll('.fit1')].map(e=>{const m=e.closest('.mid');return{key:lineKey(e),f:num(e,'--lf'),cut:e.offsetWidth>c.clientWidth-pad(c)-(m?pad(m):0)}});
  return{fit:num(c,'--fit'),cs:num(face.firstElementChild,'--cs'),clf:num(face.querySelector('.cl'),'--clf'),cut:c.scrollHeight>c.clientHeight+1,lines,
    names:[...face.querySelectorAll('.cl li')].some(li=>li.scrollWidth>li.clientWidth+1)};
}
/* Lays out the pages whose text changed since the last check (the rest come from the cache), one at a time and
   yielding every few milliseconds, so typing stays smooth in a big program. Pictures do not change how text fits,
   so they are left out (an uploaded picture is a megabyte of text). done(results) runs unless a newer check started. */
function measure(list,done){
  const g=++lenGen,F=FONTS[CP.cfg.font]||FONTS.classic,fk=F.display+F.body+F.scale+'\n',out=[],todo=[];let early=false;
  list.forEach((pg,i)=>{const html=renderPage(pg,i).replace(/url\([^)]*\)/g,'none'),k=fk+html,hit=lenCache.get(k);if(hit)out[i]=hit;else todo.push({i,k,html})});
  const run=()=>{
    if(g!==lenGen||!studioOpen()||homeMode)return;
    if(!lenProbe){lenProbe=el('div',{class:'fitprobe','aria-hidden':'true'});document.body.append(lenProbe)}
    lenProbe.style.cssText=`--display:${F.display};--body:${F.body};--dscale:${F.scale}`;
    const t0=performance.now();
    while(todo.length&&performance.now()-t0<8){
      const t=todo.shift(),f=el('div',{class:'face front'});f.innerHTML=t.html;lenProbe.append(f);
      fitIn(lenProbe);out[t.i]=readFit(f);f.remove();
      if(document.fonts&&document.fonts.status!=='loaded')early=true;else lenCache.set(t.k,out[t.i]);   // laid out with a stand-in font
    }
    if(todo.length){setTimeout(run,0);return}
    while(lenCache.size>150)lenCache.delete(lenCache.keys().next().value);
    /* Some pages were measured before the program's fonts arrived: check again once they have. */
    if((early||document.fonts&&document.fonts.status!=='loaded')&&!lenFontWait){lenFontWait=true;document.fonts.ready.then(()=>{lenFontWait=false;schedLen(0)})}
    done(out);
  };
  run();
}
/* One entry per problem: a cover line that prints small, a page whose text is shrunk or does not fit, names that overflow.
   Sizes compare with the normal size, or with the chosen cover text size when that is smaller. */
function issuesFrom(PL,R){
  const by=new Map(),out=[];
  PL.forEach((pg,i)=>{
    if(pg.type==='endp')return;
    const src=pg.type==='classlist'?pg.src:pg.type==='cover'||pg.type==='back'?pg.type:pg,r=R[i],big=Math.max(1,r.cs);
    r.lines.forEach(l=>{const s=l.f*r.fit*big;if(l.key&&(l.cut||s<LEN.line))out.push({src,type:pg.type,field:l.key,level:l.cut?'bad':'warn',pct:Math.round(s*100),big:r.cs>1})});
    const s=r.fit*big*r.clf,pct=Math.round(s*100);
    if(r.cut||s<LEN.page){const o=by.get(src);   // a class list can run to several pages: keep the worst
      if(!o)by.set(src,{src,type:pg.type,level:r.cut?'bad':'warn',pct,longNames:r.clf<.9});
      else{if(r.cut)o.level='bad';o.pct=Math.min(o.pct,pct);o.longNames=o.longNames||r.clf<.9}}
    if(r.names&&!out.some(x=>x.src===src&&x.names))out.push({src,type:pg.type,names:true,level:'warn'});
  });
  by.forEach(o=>{if(out.some(x=>x.src===o.src&&x.names))o.longNames=false});   // the overflow warning already gives the name tip
  return out.concat([...by.values()]);
}
function lenText(i){
  const initials=i.src&&(i.src.nameFmt||'full')==='full'?' Try “First name, last initial”.':'';
  if(i.names)return'Some names are too long for their column and run into the next one.'+initials;
  if(i.field==='date')return(i.level==='bad'?'The date line is too long for one line on the cover.':`The date line prints at ${i.pct}% of full size to fit on one line of the cover.`)
    +' Turning off the day of the week or the year makes it shorter'+(i.big?', and a lower text size (Cover text layout) gives it room.':'.');
  if(i.field)return i.level==='bad'?'Too long for one line on the cover, even at the smallest size. Please shorten it'+(i.big?', or lower the text size under Cover text layout.':'.')
    :`Long, so it prints at ${i.pct}% of full size to fit on one line of the cover. Shorter text prints bigger.`;
  const bad=i.level==='bad';
  switch(i.type){
    case'cover':return bad?'The cover text does not fit. Lower the text size or the spacing, or shorten the text.':`The cover text is shrunk to ${i.pct}% of full size to fit. Less spacing or shorter text gives it more room.`;
    case'back':return bad?'The back cover text does not fit, even at half size. Shorten the closing message or the note.':`The back cover text is shrunk to ${i.pct}% of full size to fit.`;
    case'welcome':return bad?'This note is too long for one page, even with the text at half size: the end is crowded or cut off. Shorten it, or move part of it into another note.':`This note is long, so it prints at ${i.pct}% of full size.`;
    case'program':return bad?'Too much for one page, even with the text at half size: the bottom is crowded or cut off. Remove a piece or shorten the details.':`This page is full, so its text prints at ${i.pct}% of full size.`;
    case'classlist':return bad?'Part of this list does not fit on its page, even with the names at half size.'+(i.longNames?initials:''):`Names on this list print at ${i.pct}% of full size so they fit.`+(i.longNames?initials+' Or turn off “Shrink text so long names fit” in the list’s Layout options.':'');
    default:return bad?'Too much for one page, even with the text at half size: the end is crowded or cut off. Shorten the text.':`This page has a lot of text, so it prints at ${i.pct}% of full size.`;
  }
}
function lenWhere(i){const s=i.src;
  if(i.field)return'Cover · '+LINE_LABEL[i.field];if(s==='cover')return'Cover text';if(s==='back')return'Back cover';
  const n=s.heading?'“'+s.heading+'”':'';
  return s.type==='program'?(n||'Ensemble')+' page':s.type==='classlist'?'Class list '+n:s.type==='welcome'?(n||'Director’s note'):SCHEMA[s.type].label+(n?' '+n:'');
}
const lenLine=i=>el('span',{class:'lw '+i.level},lenText(i));
const lenFocus=n=>{const f=n.querySelector('textarea,input,[aria-pressed="true"]')||n.querySelector('button');if(f)f.dataset.lenfocus='';return n};   // what "Show me" focuses in a card
/* Where warnings show: next to a cover field, at the top of a page's card, as a chip in Page order, or as the list on Publish. */
function lenAt(node,src,field){const n=el('p',{class:'lenwarn',hidden:''});node.append(n);slots.push({src,field,n});return node}
function paintLen(){
  const I=lenIssues||[];slots=slots.filter(s=>(s.n||s.host).isConnected);
  for(const s of slots){
    if(s.summary){paintSummary(s.n,I);continue}
    if(s.thumbs){paintThumbs(s.n,I);continue}
    const mine=I.filter(i=>i.src===s.src&&(s.chip||(s.field?i.field===s.field:!i.field)));
    if(s.chip){const bad=mine.some(i=>i.level==='bad');s.n.hidden=!mine.length;s.n.className='lenchip '+(bad?'bad':'warn');s.n.textContent=bad?'Does not fit':'Small text';continue}
    if(!s.n){if(!mine.length)continue;s.n=el('p',{class:'lenwarn'});const h0=s.host.firstElementChild;h0?h0.after(s.n):s.host.prepend(s.n)}
    s.n.hidden=!mine.length;s.n.replaceChildren(...mine.map(lenLine));
  }
}
function paintSummary(n,I){
  n.hidden=false;n.textContent='';
  if(!I.length){n.className='lensum ok';n.append(el('b',null,'✓ All the text fits on its pages.'));return}
  n.className='lensum';
  n.append(el('b',null,I.length===1?'One thing to check before you publish':I.length+' things to check before you publish'),
    el('p',{class:'note'},'Long text is shrunk to fit its page. Shortening it makes the program easier to read.'));
  const ul=el('ul');
  I.forEach(i=>{const go=sbtn('Show me',()=>lenGo(i),{cls:'sm quiet'});ul.append(el('li',{class:i.level},el('div',null,el('b',null,lenWhere(i)),el('span',null,lenText(i))),go))});
  n.append(ul);
}
/* "Show me": open the tab where the text is edited and bring its warning into view. */
function lenGo(i){
  const s=i.src;tab=s==='cover'||s==='back'?'event':TYPE_TAB[s.type]||'ack';
  if(s.type==='classlist')openCL.add(s);lastEdit=s==='back'?'cover':s;
  renderEditor();paintLen();
  const sl=slots.find(x=>!x.chip&&!x.summary&&x.src===s&&(i.field?x.field===i.field:!x.field)),t=sl&&(sl.n||sl.host);
  if(t){t.scrollIntoView({block:'center'});const box=sl.host||sl.n.parentElement,f=box.querySelector('[data-lenfocus]')||box.querySelector('input,textarea');f&&f.focus({preventScroll:true})}
}
function schedLen(ms){clearTimeout(lenT);lenT=setTimeout(()=>{lenT=0;if(!studioOpen()||homeMode)return;const c=CP.cfg,PL=pageList();
  measure(PL,R=>{if(c!==CP.cfg)return;lenFor=c;lenIssues=issuesFrom(PL,R);paintLen()})},ms==null?400:ms)}

/* =========== 1. Event & Cover =========== */
let coverCat='All';
function loadImg(file){return new Promise((res,rej)=>{const u=URL.createObjectURL(file),img=new Image();img.onload=()=>{URL.revokeObjectURL(u);res(img)};img.onerror=()=>{URL.revokeObjectURL(u);rej()};img.src=u})}
function rgb2hsl(r,g,b){r/=255;g/=255;b/=255;const mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2;let h=0,s=0;
  if(mx!==mn){const d=mx-mn;s=l>.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;h*=60}return[h,s,l]}
const hsl=(h,s,l)=>{s=clamp(s,0,1);l=clamp(l,0,1);const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l),f=n=>l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1));return'#'+[f(0),f(8),f(4)].map(x=>Math.round(x*255).toString(16).padStart(2,'0')).join('')};
/* Builds a color scheme from the picture: the main hue for covers and backgrounds, the most vivid hue for accents. */
function schemeFromImage(img){
  const c=document.createElement('canvas');c.width=40;c.height=56;const g=c.getContext('2d');g.drawImage(img,0,0,40,56);
  const d=g.getImageData(0,0,40,56).data,bins=new Array(12).fill(0),bh=new Array(12).fill(0);let sx=0,sy=0,ws=0,cl=0,cn=0,sat=0;
  for(let i=0;i<d.length;i+=4){const[h,s,l]=rgb2hsl(d[i],d[i+1],d[i+2]),px=(i/4)%40,py=((i/4)/40)|0;
    const w=s*(1-Math.abs(l-.5)*1.6);if(w>0){sx+=Math.cos(h*Math.PI/180)*w;sy+=Math.sin(h*Math.PI/180)*w;ws+=w}
    if(s>.25&&l>.2&&l<.8){const b=Math.floor(h/30)%12;bins[b]+=s;bh[b]+=h*s}
    sat+=s;if(px>6&&px<34&&py>14&&py<42){cl+=l;cn++}}
  const main=ws?((Math.atan2(sy,sx)*180/Math.PI)+360)%360:220,ms=clamp(sat/(40*56)*1.1,.08,.5);
  let bi=0;bins.forEach((v,i)=>{if(v>bins[bi])bi=i});const acc=bins[bi]>8?bh[bi]/bins[bi]:main,as=bins[bi]>8?.62:.35;
  const light=cl/cn>.55;
  return{panel:light?'light':'dark',scheme:{stage:[hsl(main,ms,.08),hsl(main,ms,.3)],paper:hsl(main,ms*.35,.975),ink:hsl(main,ms*.5,.13),accent:hsl(acc,as,.4),cover:hsl(main,ms,.2),foil:hsl(acc,.55,.84),chrome:hsl(main,ms*.3,.92),emblem:'notes',anim:'sparkles'}};
}
async function uploadArt(file,pick){
  if(file.type&&!/^image\//.test(file.type)){toast('Choose a JPG or PNG picture.');return}
  let img;try{img=await loadImg(file)}catch(e){toast('That picture could not be opened. Try a JPG or PNG.');return}
  const W=1000,H=1400,cv=document.createElement('canvas');cv.width=W;cv.height=H;const g=cv.getContext('2d');
  const iw=img.naturalWidth,ih=img.naturalHeight,sc=Math.max(W/iw,H/ih);g.fillStyle='#fff';g.fillRect(0,0,W,H);g.drawImage(img,(W-iw*sc)/2,(H-ih*sc)/2,iw*sc,ih*sc);
  const sch=schemeFromImage(cv);let src=cv.toDataURL('image/jpeg',.82);
  if(src.length>1400000)src=cv.toDataURL('image/jpeg',.65);
  CP.cfg.customArt={src,panel:sch.panel,scheme:sch.scheme};setCustom(CP.cfg.customArt);
  pick(CP.CUSTOM);
  const r=ih/iw;toast(iw<1000||ih<1400?`Added. This picture is ${iw} × ${ih}, so it may look soft. 1500 × 2100 is best.`:Math.abs(r-1.4)>.15?'Added. It was trimmed to fit the page shape (5 : 7).':'Your artwork is on the cover.');
}
function tabEvent(){
  const S=CP.cfg.show,w=wrap();lastEdit='cover';
  const tc=card('Concert hall color theme','Sets the cover, paper and accent colors. It also picks a matching animation, which you can change under Look & Animation.');
  const th=el('div',{class:'themes'});
  if(THEMES[CP.cfg.theme]&&THEMES[CP.cfg.theme].hidden){const t=THEMES[CP.cfg.theme],b=el('button',{type:'button',class:'th matched','aria-pressed':'true'});
    b.innerHTML=`<span class="dot" style="background:${t.cover};border-color:${t.foil}"></span><span><b>Matched to your artwork</b><small>Colors picked to go with the cover. Choose any theme below to change them.</small></span>`;th.append(b)}
  Object.entries(THEMES).filter(([k,t])=>!t.hidden).forEach(([k,t])=>{
    const b=el('button',{type:'button',class:'th','aria-pressed':CP.cfg.theme===k});
    b.innerHTML=`<span class="dot" style="background:${t.cover};border-color:${t.foil}"></span><span><b>${h(t.name)}</b><small>${h(t.desc)}</small></span>`;
    b.addEventListener('click',()=>{CP.cfg.theme=k;CP.cfg.emblem=t.emblem;CP.cfg.anim.type=t.anim;CP.cfg.colors={};applyTheme();FX.configure(CP.cfg.anim);commit(true)});
    th.append(b);
  });
  tc.append(th);w.append(tc);

  const cc=card('Cover artwork','Choose artwork for the front cover, or keep a plain cover in your theme color.');
  const chips=el('div',{class:'chips',role:'group','aria-label':'Cover category'});
  COVER_CATS.forEach(c=>{const b=el('button',{type:'button',class:'chip','aria-pressed':coverCat===c},c);b.addEventListener('click',()=>{coverCat=c;renderEditor()});chips.append(b)});
  const gridC=el('div',{class:'covers'});
  const tile=(id,name)=>{const b=el('button',{type:'button',class:'cv','aria-pressed':CP.cfg.coverArt===id,'aria-label':name});
    b.innerHTML=(id?`<img src="${artThumb(coverById(id))}" alt="" loading="lazy" width="130" height="182">`:`<span class="plain" style="background:var(--cover);color:var(--foil)">Aa</span>`)+`<span class="cn">${h(name)}</span>`;return b};
  const pickArt=c=>{CP.cfg.cover.alpha=null;CP.cfg.coverArt=c.id;CP.cfg.theme=c.theme;CP.cfg.colors={};CP.cfg.emblem=THEMES[c.theme].emblem;if(c.id!=='custom')CP.cfg.anim.type=c.anim;applyTheme();FX.configure(CP.cfg.anim);commit(true)};
  if(coverCat==='All'){
    const up=el('label',{class:'cv up','aria-label':'Upload your own artwork'});up.innerHTML=`<span class="plain">${svg('ul')}<span>Upload your own</span></span><span class="cn">JPG or PNG</span>`;
    const fi=el('input',{type:'file',accept:'image/*'});fi.addEventListener('change',()=>{const f=fi.files[0];fi.value='';if(f)uploadArt(f,pickArt)});up.append(fi);gridC.append(up);
    if(CP.CUSTOM){const b=tile('custom','Your artwork');b.addEventListener('click',()=>pickArt(CP.CUSTOM));gridC.append(b)}
    const b=tile('','Plain cover');b.addEventListener('click',()=>{CP.cfg.coverArt='';commit(true)});gridC.append(b)}
  COVERS.filter(c=>coverCat==='All'||c.cat===coverCat).forEach(c=>{const b=tile(c.id,c.name);
    b.addEventListener('click',()=>pickArt(c));gridC.append(b)});
  const dims=el('div',{class:'dims'});dims.innerHTML='<b>Your own artwork:</b> use a tall (portrait) image, ideally <b>1500 × 2100 pixels</b> (a 5 : 7 shape), and at least 1000 × 1400. JPG or PNG. The edges may be trimmed slightly on some screens, so keep faces and lettering away from the borders. The concert text sits in a box over the middle, and you can move it under Cover text layout.';
  const rm=CP.CUSTOM?el('div',null,sbtn('Remove your artwork',()=>confirmTwice('rmart','Tap again to remove your artwork.',()=>{if(CP.cfg.coverArt==='custom')CP.cfg.coverArt='';if(CP.cfg.theme==='custom')CP.cfg.theme='winter';delete CP.cfg.customArt;setCustom(null);applyTheme();commit(true)}),{cls:'sm danger'})):null;
  cc.append(chips,gridC,dims,rm||'',fCheck('Use the same artwork on the back cover',()=>CP.cfg.coverBack,v=>{CP.cfg.coverBack=v;commit(false,true)}));
  w.append(cc);

  w.append(layoutCard());
  const dc=card('Front and back cover details','Appears on the front cover, the back cover and the page headers.');
  dc.append(grid(
    lenAt(fText('Concert title',()=>S.title,v=>{S.title=v;commit()},{ph:'Winter Concert'}),'cover','title'),
    lenAt(fText('Subtitle',()=>S.subtitle,v=>{S.subtitle=v;commit()},{ph:'An evening of music for the season'}),'cover','subtitle'),
    lenAt(fText('School or organization',()=>S.ensemble,v=>{S.ensemble=v;commit()},{ph:'Lincoln High School Music Department'}),'cover','ensemble'),
    lenAt(fText('Venue or auditorium',()=>S.venue,v=>{S.venue=v;commit()},{ph:'Performing Arts Center'}),'cover','venue')
  ));
  const shows=el('div',{class:'shows'}),upd=()=>{shows.innerHTML='Shows on the cover as: <b>'+h(whenLine(S)||'—')+'</b>'};
  const di=el('input',{type:'date',id:'f'+(++uid)});di.value=S.dateISO||'';di.addEventListener('input',()=>{S.dateISO=di.value;upd();commit()});
  const ti=el('input',{type:'time',id:'f'+(++uid)});ti.value=/^\d{2}:\d{2}$/.test(S.time||'')?S.time:'';ti.addEventListener('input',()=>{S.time=ti.value;upd();commit()});
  upd();
  dc.append(lenAt(el('div',{class:'dtwrap'},el('div',{class:'dtrow'},el('div',{class:'fld'},el('label',{for:di.id},'Concert date'),di),el('div',{class:'fld'},el('label',{for:ti.id},'Performance time'),ti),
    el('div',{class:'fld'},fCheck('Show the day of the week',()=>S.showWeekday!==false,v=>{S.showWeekday=v;upd();commit()}),fCheck('Show the year',()=>S.showYear,v=>{S.showYear=v;upd();commit()}))),shows),'cover','date'));
  const dn=fText('Director name',()=>S.dirName,v=>{S.dirName=v;commit()},{ph:'Jordan Ellis'});
  dn.querySelector('input').addEventListener('change',e=>{const p=parseCredit(e.target.value);if(p.role||p.hon){S.dirName=p.name;if(p.role)S.dirRole=p.role;if(p.hon)S.dirHonor=p.hon;commit(true)}});
  dc.append(grid(lenAt(dn,'cover','dirName'),fChips('Title',HONORS,()=>S.dirHonor||'',v=>{S.dirHonor=v;commit()}),lenAt(fText('Position (cover only)',()=>S.dirRole,v=>{S.dirRole=v;commit()},{ph:'Director of Bands'}),'cover','dirRole')),
    el('p',{class:'note'},'Ensemble pages fill in this name automatically, without the position. Change the conductor for any ensemble on the Repertoire tab.'));
  dc.append(lenAt(grid(fText('Back cover closing message',()=>S.back,v=>{S.back=v;commit(false,true)},{area:true,rows:3}),
    fText('Back cover note (website, QR text)',()=>S.backNote,v=>{S.backNote=v;commit(false,true)},{area:true,rows:3,ph:'Follow us at …'})),'back'));
  w.append(dc);
  return w;
}

function layoutCard(){
  const C=CP.cfg.cover,lc=card('Cover text layout','Move the text, change its size and spacing, and set how see-through the box behind it is. Each line shrinks to fit on one line.');
  const pv=el('div',{class:'cpv','aria-hidden':'true'});
  previewFn=()=>{pv.innerHTML=renderPage({type:'cover'},0);fitIn(pv);
    if(document.fonts&&document.fonts.status!=='loaded')document.fonts.ready.then(()=>{if(pv.isConnected)fitIn(pv)})};
  const box=el('div',{class:'cpv-ctl'});
  const set=(k,v,full)=>{C[k]=v;commit(full)};
  const alphaWrap=el('div');
  const drawAlpha=()=>{alphaWrap.textContent='';const p=C.panel&&C.panel!=='auto'?C.panel:coverDefaults().panel;
    if(!p||p==='none'){alphaWrap.append(el('p',{class:'note'},'No box behind the text. Choose Light or Dark to add one.'));return}
    alphaWrap.append(fRange('Box opacity',()=>C.alpha==null?panelAlphaDefault():C.alpha,v=>{C.alpha=v;commit()},0,100,v=>v+'%'))};
  box.append(
    fChips('Text position',{auto:'Artwork default',top:'Top',upper:'Upper',center:'Center',lower:'Lower',bottom:'Bottom'},()=>C.pos||'auto',v=>{C.pos=v;commit()}),
    grid(fRange('Text size',()=>C.size||100,v=>{C.size=v;commit()},70,130,v=>v+'%'),fRange('Spacing between lines',()=>C.spacing==null?100:C.spacing,v=>{C.spacing=v;commit()},40,180,v=>v+'%')),
    fChips('Box behind text',{auto:'Artwork default',light:'Light',dark:'Dark',none:'None'},()=>C.panel||'auto',v=>{C.panel=v;C.alpha=null;commit();drawAlpha()}),
    alphaWrap,
    el('div',null,sbtn('Reset layout',()=>{Object.assign(C,{pos:'auto',size:100,spacing:100,panel:'auto',alpha:null});commit(true)},{cls:'sm quiet'})));
  drawAlpha();
  lc.append(el('div',{class:'cpv-row'},pv,box));slots.push({src:'cover',host:lc});
  requestAnimationFrame(()=>previewFn&&previewFn());
  return lc;
}

/* =========== 2. Director's note =========== */
function tabNote(){
  const w=wrap(),list=CP.cfg.pages.filter(p=>p.type==='welcome');
  list.forEach((pg,i)=>{
    const c=track(card(i?'Additional note':'Director’s note','The first page the audience reads. A large first letter is added automatically.'),pg);
    c.append(grid(fText('Heading',()=>pg.heading,v=>{pg.heading=v;commit()},{ph:'Welcome'}),fText('Signed by',()=>pg.sign,v=>{pg.sign=v;commit()},{ph:'Ms. Director, Director of Bands'}),
      lenFocus(fText('Message',()=>pg.body,v=>{pg.body=v;commit()},{area:true,rows:12,full:true,ph:'Leave a blank line between paragraphs.'}))));
    c.append(el('div',{class:'foot'},el('span',{class:'note'},'Leave a blank line between paragraphs.'),sbtn('Delete note',()=>delPage(pg,'this note'),{cls:'sm danger'})));
    w.append(c);
  });
  const S=CP.cfg.show,ec=card('Concert etiquette','Shown in a box below the director’s note.');
  ec.append(fCheck('Show concert etiquette',()=>S.etqShow!==false,v=>{S.etqShow=v;commit()}),
    grid(fText('Heading',()=>S.etqTitle,v=>{S.etqTitle=v;commit()},{ph:'Concert Etiquette'}),fText('Guidelines, one per line',()=>S.etiquette,v=>{S.etiquette=v;commit()},{area:true,rows:5,full:true})),
    list.length?'':el('p',{class:'note'},'Add a director’s note to show the etiquette box.'));
  const add=card(list.length?'':'No director’s note yet',list.length?'':'Add a welcome letter from the director. It opens the program.','slim');
  add.append(el('div',{class:'addbar'},sbtn(list.length?'Add another note':'Add a director’s note',()=>{
    const pg=Object.assign({type:'welcome'},JSON.parse(JSON.stringify(SCHEMA.welcome.blank)));
    const at=list.length?CP.cfg.pages.indexOf(list[list.length-1])+1:0;CP.cfg.pages.splice(at,0,pg);lastEdit=pg;commit(true)},{icon:'plus'})));
  w.append(add,ec);
  return w;
}

/* =========== 3. Repertoire & ensembles =========== */
function tabRep(){
  const w=wrap();
  const items=CP.cfg.pages.filter(p=>p.type==='program'||p.type==='intermission');
  const add=card('','', 'slim');
  add.append(el('div',{class:'addbar'},
    sbtn('Add ensemble',()=>{const pg={type:'program',heading:'New Ensemble',conductor:null,honor:null,verb:'Conducted by',items:[{title:'',composer:'',detail:'',note:''}]};insertAfterLast(['program','intermission'],pg);lastEdit=pg;newObj=pg;commit(true)},{icon:'plus',cls:'gold'}),
    sbtn('Add intermission',()=>{const pg=Object.assign({type:'intermission'},JSON.parse(JSON.stringify(SCHEMA.intermission.blank)));insertAfterLast(['program'],pg);newObj=pg;commit(true)},{icon:'plus'})));
  w.append(add);
  if(!items.length)w.append(el('div',{class:'card empty'},'No ensembles yet. Add your first one above.'));
  items.forEach((pg,k)=>{
    const mv=d=>{moveBlock(pg,items[k+d],d);commit(true)};
    const cd=pg.type==='program'?ensCard(pg,k,items.length,mv):interCard(pg,k,items.length,mv);
    if(pg===newObj)markNew(pg,cd.querySelector('input'));
    w.append(cd);
  });
  return w;
}
function ensCard(pg,k,n,mv){
  const T=THEMES[CP.cfg.theme]||THEMES.winter,acc=()=>pg.accent||(CP.cfg.colors&&CP.cfg.colors.accent)||T.accent;
  const c=track(el('section',{class:'card ens',style:`--ea:${acc()}`}),pg);
  const name=el('input',{type:'text',class:'big','aria-label':'Ensemble name',placeholder:'Ensemble name'});name.value=pg.heading||'';
  name.addEventListener('input',()=>{pg.heading=name.value;commit()});
  c.append(el('div',{class:'ens-h'},el('div',{class:'t'},el('span',{class:'kicker'},'Ensemble '+(CP.cfg.pages.filter(p=>p.type==='program').indexOf(pg)+1)),name),
    el('div',{class:'acts'},ib('up','Move ensemble earlier',()=>mv(-1),k===0),ib('down','Move ensemble later',()=>mv(1),k===n-1),
      ib('dup','Duplicate ensemble',()=>{const cp=JSON.parse(JSON.stringify(pg));cp.heading=(pg.heading||'Ensemble')+' (copy)';CP.cfg.pages.splice(CP.cfg.pages.indexOf(pg)+blockLen(CP.cfg.pages.indexOf(pg)),0,cp);commit(true)}),
      ib('del','Delete ensemble',()=>delPage(pg,`“${pg.heading||'this ensemble'}” and its pieces`),false,'del'))));
  const S=CP.cfg.show,cid='f'+(++uid),cn=el('input',{type:'text',id:cid,placeholder:'Conductor name'});
  cn.value=pg.conductor==null?(S.dirName||''):pg.conductor;
  const hint=el('div',{class:'row'}),showHint=()=>{hint.textContent='';if(pg.conductor==null)hint.append(el('span',{class:'note'},'Filled in from the cover'));
    else{const b=el('button',{type:'button',class:'sbtn sm quiet'},'Use the cover name');b.addEventListener('click',()=>{pg.conductor=null;cn.value=S.dirName||'';showHint();commit()});hint.append(b)}};
  cn.addEventListener('input',()=>{const v=cn.value;pg.conductor=v.trim()===String(S.dirName||'').trim()?null:v;showHint();commit()});showHint();
  c.append(grid(
    el('div',{class:'fld'},el('label',{for:cid},'Conductor'),cn,hint),
    fChips('Title',HONORS,()=>pg.honor==null?(S.dirHonor||''):pg.honor,v=>{pg.honor=v===(S.dirHonor||'')?null:v;commit()}),
    fChips('Credit line',{'Conducted by':'Conducted by','Directed by':'Directed by','':'Name only'},()=>pg.verb==null?'Conducted by':pg.verb,v=>{pg.verb=v;commit()}),
    fText('Line under the credit (optional)',()=>pg.subtext,v=>{pg.subtext=v;commit()},{ph:'With guest soloist Maria Lopez, trumpet'}),
    fColor('Accent color',acc,v=>{pg.accent=v;c.style.setProperty('--ea',v);commit()},()=>{delete pg.accent;c.style.setProperty('--ea',acc());commit()})
  ));
  const lists=listsFor(pg),cnt=lists.reduce((a,l)=>a+(l.members||[]).length,0);
  c.append(el('div',{class:'tbar'},
    el('div',{class:'row'},sbtn('Add piece',()=>{const it={title:'',composer:'',detail:'',note:''};items.push(it);newObj=it;commit(true)},{icon:'plus',cls:'sm gold'})),
    el('div',{class:'row'},lists.length?el('span',{class:'badge gold'},`Class list: ${cnt} student${cnt===1?'':'s'}`):el('span',{class:'note'},'No class list yet'),
      sbtn(lists.length?'Edit class list':'Add class list',()=>{
        if(!lists.length){const m={first:'',last:'',instrument:'',grade:''},pg2={type:'classlist',heading:pg.heading||'Class List',sub:'',members:[m],nameFmt:'initial',groupBy:true,showGrade:false,order:'score'};
          const i=CP.cfg.pages.indexOf(pg);CP.cfg.pages.splice(i+blockLen(i),0,pg2);openCL.add(pg2);lastEdit=pg2;newObj=m;tab='class';commit(true);return}
        lists.forEach(l=>openCL.add(l));tab='class';renderEditor();sBody.scrollTop=0},{cls:'sm'}))));
  const tb=el('div',{class:'tbl'});
  tb.append(el('div',{class:'tr hd'},el('span'),el('span',null,'Title'),el('span',null,'Composer / arranger'),el('span',null,'Performers (optional)'),el('span')));
  const items=pg.items=pg.items||[];
  items.forEach((it,j)=>{
    const inp=(key,ph,cls)=>{const x=el('input',{type:'text',placeholder:ph,'aria-label':`${ph}, piece ${j+1}`,class:cls||null});x.value=it[key]||'';x.addEventListener('input',()=>{it[key]=x.value;commit()});return x};
    const has=()=>!!(it.note&&it.note.trim());
    const nb=ib('note',has()?'Edit program note':'Add program note',()=>{openNotes.has(it)?openNotes.delete(it):openNotes.add(it);renderEditor()},false,has()||openNotes.has(it)?'on':'');
    const t=markNew(it,inp('title','Title'));const tw=el('div',{class:'t'},t);
    const dI=inp('detail','Performers (optional)');
    const mini=(label,on,fn)=>{const b=el('button',{type:'button',class:'mini','aria-pressed':on()});b.textContent=label;b.addEventListener('click',()=>{fn();it.detail=dI.value;commit();perf.querySelectorAll('.mini').forEach(x=>x.setAttribute('aria-pressed',x===eb?isEns():isSolo()))});return b};
    const isEns=()=>/^full ensemble$/i.test(it.detail||''),isSolo=()=>/^soloists?\b/i.test(it.detail||'');
    const eb=mini('Ensemble',isEns,()=>{dI.value=isEns()?'':'Full ensemble'});
    const sb=mini('Soloist',isSolo,()=>{if(!isSolo())dI.value='Soloist: ';dI.focus();const n=dI.value.length;try{dI.setSelectionRange(n,n)}catch(e){}});
    const perf=el('div',{class:'perf'},dI,eb,sb);
    dI.addEventListener('input',()=>{eb.setAttribute('aria-pressed',isEns());sb.setAttribute('aria-pressed',isSolo())});
    tb.append(el('div',{class:'tr'},el('span',{class:'num'},j+1),tw,inp('composer','Composer / arranger'),perf,
      el('span',{class:'ra'},nb,ib('up','Move piece up',()=>{[items[j-1],items[j]]=[items[j],items[j-1]];commit(true)},j===0),
        ib('down','Move piece down',()=>{[items[j+1],items[j]]=[items[j],items[j+1]];commit(true)},j===items.length-1),
        ib('del','Remove piece',()=>{items.splice(j,1);commit(true)},false,'del'))));
    if(openNotes.has(it)){
      const ta=el('textarea',{rows:4,'aria-label':`Program note for ${it.title||'piece '+(j+1)}`,placeholder:'Program note: history, fun facts, what to listen for. The audience taps the piece to read it.'});ta.value=it.note||'';
      ta.addEventListener('input',()=>{it.note=ta.value;nb.classList.toggle('on',true);commit()});
      tb.append(el('div',{class:'tr'},el('span',{class:'num'}),el('div',{class:'nt'},ta)));
    }
  });
  c.append(tb);
  return c;
}
function interCard(pg,k,n,mv){
  const c=track(card('','', 'slim'),pg);
  c.append(el('div',{class:'ens-h'},el('div',{class:'t'},el('span',{class:'kicker'},'Intermission')),
    el('div',{class:'acts'},ib('up','Move intermission earlier',()=>mv(-1),k===0),ib('down','Move intermission later',()=>mv(1),k===n-1),ib('del','Delete intermission',()=>delPage(pg,'the intermission page'),false,'del'))));
  c.append(grid(fText('Heading',()=>pg.heading,v=>{pg.heading=v;commit()}),lenFocus(fText('Message',()=>pg.body,v=>{pg.body=v;commit()},{area:true,rows:2}))));
  return c;
}

/* =========== 4. Class lists =========== */
const INSTRUMENTS=['Piccolo','Flute','Oboe','Bassoon','Clarinet','Bass Clarinet','Alto Saxophone','Tenor Saxophone','Baritone Saxophone','Trumpet','French Horn','Trombone','Bass Trombone','Euphonium','Tuba','Percussion','Timpani','Mallets','Piano','Guitar','Bass Guitar','Drum Set','Violin','Violin I','Violin II','Viola','Cello','Double Bass','Harp','Soprano','Soprano I','Soprano II','Alto','Alto I','Alto II','Tenor','Baritone','Bass'];
const Roster=(()=>{
  const colIdx=s=>{let n=0;for(const ch of s.toUpperCase())n=n*26+ch.charCodeAt(0)-64;return n-1};
  function csv(text){
    text=text.replace(/^﻿/,'');
    const head=text.split(/\r?\n/).slice(0,6).join('\n');
    const delim=['\t',',',';'].map(d=>[d,head.split(d).length]).sort((a,b)=>b[1]-a[1])[0][0];
    const rows=[];let row=[],cell='',q=false;
    for(let i=0;i<text.length;i++){const ch=text[i];
      if(q){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++}else q=false}else cell+=ch}
      else if(ch==='"'&&!cell.trim())q=true;
      else if(ch===delim){row.push(cell);cell=''}
      else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell=''}
      else cell+=ch}
    if(cell!==''||row.length){row.push(cell);rows.push(row)}
    return rows.map(r=>r.map(c=>c.trim()));
  }
  async function inflate(u8){return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())}
  async function unzip(buf){
    const u=new Uint8Array(buf),dv=new DataView(buf),td=new TextDecoder();let e=u.length-22;
    while(e>=0&&dv.getUint32(e,true)!==0x06054b50)e--;if(e<0)throw new Error('notzip');
    const n=dv.getUint16(e+10,true),files={};let p=dv.getUint32(e+16,true);
    for(let i=0;i<n;i++){const nl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true);
      files[td.decode(u.subarray(p+46,p+46+nl))]={m:dv.getUint16(p+10,true),cs:dv.getUint32(p+20,true),off:dv.getUint32(p+42,true)};p+=46+nl+xl+cl}
    return async name=>{const f=files[name];if(!f)return null;const st=f.off+30+dv.getUint16(f.off+26,true)+dv.getUint16(f.off+28,true),d=u.subarray(st,st+f.cs);return td.decode(f.m===0?d:await inflate(d))};
  }
  async function xlsx(buf){
    if(typeof DecompressionStream==='undefined')throw new Error('old');
    const get=await unzip(buf),X=s=>new DOMParser().parseFromString(s,'application/xml'),ss=[];
    const sst=await get('xl/sharedStrings.xml');
    if(sst)for(const si of X(sst).getElementsByTagName('si'))ss.push([...si.getElementsByTagName('t')].map(t=>t.textContent).join(''));
    const wb=X(await get('xl/workbook.xml')),rels=X((await get('xl/_rels/workbook.xml.rels'))||'<x/>'),rm={};
    for(const r of rels.getElementsByTagName('Relationship'))rm[r.getAttribute('Id')]=r.getAttribute('Target');
    const sheets=[];
    for(const s of wb.getElementsByTagName('sheet')){
      let t=rm[s.getAttribute('r:id')]||'';if(!t)continue;t=t.startsWith('/')?t.slice(1):'xl/'+t.replace(/^\.\//,'');
      const xml=await get(t);if(!xml)continue;const rows=[];
      for(const r of X(xml).getElementsByTagName('row')){
        const row=[];
        for(const c of r.getElementsByTagName('c')){
          const ref=(c.getAttribute('r')||'').replace(/\d+/g,''),col=ref?colIdx(ref):row.length,tp=c.getAttribute('t'),v=c.getElementsByTagName('v')[0];
          let val=tp==='s'?(ss[+(v&&v.textContent)]||''):tp==='inlineStr'?[...c.getElementsByTagName('t')].map(x=>x.textContent).join(''):(v?v.textContent:'');
          row[col]=String(val).trim();
        }
        rows[(+r.getAttribute('r')||rows.length+1)-1]=Array.from(row,x=>x||'');
      }
      sheets.push({name:s.getAttribute('name')||'',rows:Array.from(rows,r=>r||[])});
    }
    return sheets;
  }
  const RX={skip:/(\bid\b|number|no\.|#|e-?mail|phone|birth|\bdob\b|gender|\bsex\b|\bage\b|address|parent|guardian|teacher|counselor|homeroom)/i,both:/(last.*first|first.*last)/i,middle:/middle/i,
    pref:/(preferred|nick)/i,first:/(first|given|fname)/i,last:/(last|surname|family|lname)/i,grade:/(^grade|^gr\.?$|^year$|^yr\.?$|class of|grade level)/i,
    instr:/(instrument|voice|part\b|^instr)/i,chair:/(chair|seat)/i,group:/(ensemble|group|^class$|class name|course|^band$|^choir$|^chorus$|^orchestra$|period|^level$|^team$)/i,
    name:/(student|name|performer|member|musician|singer)/i,section:/^section$/i};
  function mapCols(r){
    const m={name:-1,first:-1,last:-1,pref:-1,instr:-1,grade:-1,group:-1};let hits=0;
    r.forEach((c,j)=>{c=String(c||'').trim();if(!c||c.length>40)return;
      if(RX.skip.test(c)||RX.middle.test(c))return;
      if(RX.chair.test(c)){hits++}
      else if(m.name<0&&RX.both.test(c)){m.name=j;hits++}
      else if(m.pref<0&&RX.pref.test(c)){m.pref=j;hits++}
      else if(m.first<0&&RX.first.test(c)){m.first=j;hits++}else if(m.last<0&&RX.last.test(c)){m.last=j;hits++}
      else if(m.grade<0&&RX.grade.test(c)){m.grade=j;hits++}else if(m.instr<0&&RX.instr.test(c)){m.instr=j;hits++}
      else if(RX.chair.test(c)){hits++}else if(m.group<0&&RX.group.test(c)){m.group=j;hits++}
      else if(m.name<0&&RX.name.test(c)){m.name=j;hits++}else if(m.instr<0&&RX.section.test(c)){m.instr=j;hits++}});
    return(m.name>=0||m.first>=0||m.last>=0)?m:null;
  }
  const GROUPWORD=/(band|choir|chorus|orchestra|ensemble|strings|winds|percussion|jazz|period|class|singers|chorale|guitar|piano|grade|section|combo|symphon|philharmon|chamber|honors|varsity|treble|concert|marching|show)/i;
  const titleCase=s=>s.replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim().replace(/\b[a-z]/g,c=>c.toUpperCase());
  function person(r,m){
    const g=k=>m[k]>=0?String(r[m[k]]||'').replace(/\s+/g,' ').trim():'';
    let res;
    if(m.first>=0||m.last>=0){
      const f=g('first'),l=g('last');
      if(!l)res=splitName(f);                                   // a "First" column holding the whole name
      else if(!f)res=splitName(l);
      else{
        const sp=splitName(l+', '+f);                           // handles middle initials and Jr./III
        res={first:properCase(dropMiddle(f.replace(/,/g,' ').split(' ')).join(' ')),last:sp.last};
      }
    }else res=splitName(g('name'));
    const p=g('pref');if(p)res.first=properCase(p);
    return res;
  }
  function parseSheet(rows,fallback){
    rows=rows.map(r=>(r||[]).map(c=>String(c==null?'':c).trim()));
    let start=0,m=null,cur='';
    for(let i=0;i<Math.min(rows.length,15);i++){const mm=mapCols(rows[i]);if(mm){m=mm;start=i+1;
      for(let j=i-1;j>=0;j--){const ne=rows[j].filter(Boolean);if(ne.length===1){cur=ne[0];break}if(ne.length)break}break}}
    const counts=rows.map(r=>r.filter(Boolean).length).filter(Boolean).sort((a,b)=>a-b),wide=(counts[counts.length>>1]||1)>=2;
    if(!m){const w=counts[counts.length-1]||1;m={name:0,first:-1,last:-1,pref:-1,instr:w>1?1:-1,grade:w>2?2:-1,group:-1}}
    const nameCol=m.first>=0?m.first:m.name>=0?m.name:m.last,groups=new Map();
    const add=(g,mem)=>{g=properCase(g||fallback);const k=norm(g);if(!groups.has(k))groups.set(k,{name:g,members:[]});groups.get(k).members.push(mem)};
    for(let i=start;i<rows.length;i++){
      const r=rows[i],ne=r.filter(Boolean);if(!ne.length)continue;
      const hm=mapCols(r);if(hm&&(hm.instr>=0||hm.first>=0||hm.last>=0||hm.grade>=0)){m=hm;continue}
      if(ne.length===1&&(wide||GROUPWORD.test(ne[0]))&&(r.indexOf(ne[0])!==nameCol||GROUPWORD.test(ne[0]))){cur=ne[0].replace(/:$/,'');continue}
      const nm=person(r,m);if(!nm.first&&!nm.last)continue;if(/^(total|count|students?)$/i.test(nm.first+nm.last))continue;
      add(m.group>=0&&r[m.group]?r[m.group]:cur,{first:nm.first,last:nm.last,instrument:m.instr>=0?properCase(r[m.instr]||''):'',grade:m.grade>=0?(r[m.grade]||''):''});
    }
    return[...groups.values()];
  }
  async function read(file){
    const base=titleCase(file.name.replace(/\.[^.]+$/,''));
    let sheets;
    if(/\.xlsx$/i.test(file.name))sheets=await xlsx(await file.arrayBuffer());
    else if(/\.(xls|numbers|pages|docx?|pdf)$/i.test(file.name))throw new Error('type');
    else sheets=[{name:'',rows:csv(await file.text())}];
    return analyze(sheets,base);
  }
  function analyze(sheets,base){
    const out=new Map();
    sheets.forEach(sh=>{const generic=!sh.name||/^sheet\s*\d*$/i.test(sh.name);
      parseSheet(sh.rows,generic?base:sh.name).forEach(g=>{const k=norm(g.name);if(!out.has(k))out.set(k,{name:g.name,members:[]});out.get(k).members.push(...g.members)})});
    return[...out.values()].filter(g=>g.members.length);
  }
  return{read,fromText:(t,base)=>analyze([{name:'',rows:csv(t)}],base||'Class List')};
})();
function stage4(groups){
  if(!groups.length){toast('No student names were found. Check that the file has a name column.');return}
  const progs=CP.cfg.pages.filter(p=>p.type==='program');
  pending={groups:groups.map(g=>({name:g.name,members:g.members,include:true,target:progs.find(p=>sameName(p.heading,g.name))||'end'}))};
  renderEditor();
}
async function handleFiles(files){
  const all=[];
  for(const f of files){
    try{all.push(...await Roster.read(f))}
    catch(e){toast(e.message==='type'?`${f.name}: save it as .xlsx or .csv and try again.`:e.message==='old'?'This browser cannot open Excel files. Save as .csv and try again.':`Could not read ${f.name}.`);}
  }
  if(all.length)stage4(all);
}
function applyPending(){
  let added=0,updated=0;
  pending.groups.filter(g=>g.include&&g.members.length).forEach(g=>{
    const ex=CP.cfg.pages.find(p=>p.type==='classlist'&&norm(p.heading)===norm(g.name));
    if(ex){ex.members=g.members;updated++;openCL.add(ex);return}
    const pg={type:'classlist',heading:g.name,sub:'',members:g.members,nameFmt:'initial',groupBy:g.members.some(m=>m.instrument),showGrade:false,order:'score'};
    let at=-1;
    if(g.target&&g.target!=='end'){const i=CP.cfg.pages.indexOf(g.target);if(i>=0)at=i+blockLen(i)}
    if(at<0){at=CP.cfg.pages.length;while(at>0&&['thanks','events'].includes(CP.cfg.pages[at-1].type))at--}
    CP.cfg.pages.splice(at,0,pg);added++;lastEdit=pg;
  });
  if(!added&&!updated){pending=null;renderEditor();toast('Nothing was selected, so no class lists were added.');return}
  pending=null;commit(true);
  toast(`${added?added+' class list page'+(added>1?'s':'')+' added':''}${added&&updated?', ':''}${updated?updated+' updated':''}.`);
}
function downloadText(name,text,type){
  const a=el('a',{href:URL.createObjectURL(new Blob([text],{type})),download:name});document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},800);
}
function tabClass(){
  const w=wrap();
  const up=card('Upload class lists','Use an Excel (.xlsx), CSV or tab-separated file. Each class, ensemble or worksheet becomes its own program page, grouped by instrument or voice part.');
  const fin=el('input',{type:'file',accept:'.csv,.tsv,.txt,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',multiple:''});
  fin.addEventListener('change',()=>{handleFiles([...fin.files]);fin.value=''});
  const drop=el('label',{class:'drop'});drop.innerHTML=`<svg viewBox="0 0 24 24">${ICON.ul}</svg><b>Drop a file here or tap to choose</b><span class="note">We look for these columns: student name (or first and last name), instrument or voice part, grade, and class or ensemble.</span>`;drop.append(fin);
  drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('over')});drop.addEventListener('dragleave',()=>drop.classList.remove('over'));
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('over');handleFiles([...e.dataTransfer.files])});
  const ta=el('textarea',{rows:5,placeholder:'Copy the cells in Excel or Google Sheets, including the header row, and paste them here.','aria-label':'Pasted class list'});
  const paste=el('details',{class:'paste'},el('summary',null,'Or paste from Excel or Google Sheets'),ta,el('div',null,sbtn('Read pasted list',()=>{if(ta.value.trim())stage4(Roster.fromText(ta.value,'Class List'))},{cls:'sm gold'})));
  if(!CP.cfg.pages.some(p=>p.type==='classlist'&&(p.members||[]).some(m=>m.first||m.last)))paste.open=true;   // no lists yet: show the paste box
  up.append(drop,paste,el('div',{class:'foot'},el('span',{class:'note'},'Files with several classes are split automatically, by a Class or Ensemble column, by worksheet, or by title rows such as “Concert Band”.'),
    sbtn('Download a template',()=>downloadText('class-list-template.csv','First Name,Last Name,Instrument,Grade,Ensemble\nAlex,Rivera,Flute,9,Concert Band\nJordan,Mills,Clarinet,10,Concert Band\nTaylor,Shaw,Trumpet,11,Concert Band\nAvery,Tran,Soprano,10,Concert Chorus\nQuinn,Baker,Tenor,12,Concert Chorus\n','text/csv'),{icon:'dl',cls:'sm'})));
  w.append(up);
  const add=card('','','slim');
  add.append(el('div',{class:'addbar'},sbtn('Add an empty class list',()=>{const pg={type:'classlist',heading:'Class List',sub:'',members:[{first:'',last:'',instrument:'',grade:''}],nameFmt:'initial',groupBy:true,showGrade:false,order:'score'};insertAfterLast(['classlist','program'],pg);openCL.add(pg);lastEdit=pg;newObj=pg.members[0];commit(true)},{icon:'plus'})));
  w.append(add);

  if(pending){
    const tot=pending.groups.reduce((a,g)=>a+g.members.length,0);
    const pc=card('Review before adding',`Found ${tot} student${tot===1?'':'s'} in ${pending.groups.length} group${pending.groups.length===1?'':'s'}. Rename groups or choose where each page goes.`);
    const progs=CP.cfg.pages.filter(p=>p.type==='program'),pv=el('div',{class:'pv'});
    pending.groups.forEach(g=>{
      const cb=el('input',{type:'checkbox','aria-label':'Include '+g.name});cb.checked=g.include;cb.addEventListener('change',()=>g.include=cb.checked);
      const nm=el('input',{type:'text','aria-label':'Page heading'});nm.value=g.name;nm.addEventListener('input',()=>g.name=nm.value);
      const ins=[...new Set(g.members.map(m=>m.instrument).filter(Boolean))];
      const ex=CP.cfg.pages.find(p=>p.type==='classlist'&&norm(p.heading)===norm(g.name));
      const sel=el('select',{'aria-label':'Where this page goes'});sel.append(el('option',{value:'end'},'Near the end of the program'));
      progs.forEach((p,i)=>sel.append(el('option',{value:i},'After “'+(p.heading||'Ensemble')+'”')));
      sel.value=g.target==='end'?'end':String(progs.indexOf(g.target));sel.addEventListener('change',()=>g.target=sel.value==='end'?'end':progs[+sel.value]);
      pv.append(el('div',{class:'pv-r'},cb,nm,el('div',{class:'meta'},el('b',null,`${g.members.length} students`),el('br'),ins.length?ins.slice(0,4).join(', ')+(ins.length>4?` +${ins.length-4} more`:''):'No instrument column',ex?el('div',{class:'ok'},'Replaces the existing list'):null),sel));
    });
    pc.append(pv,el('div',{class:'addbar'},sbtn('Add class list pages',applyPending,{cls:'gold',icon:'plus'}),sbtn('Cancel',()=>{pending=null;renderEditor()},{cls:'quiet'})));
    w.append(pc);
  }
  const lists=CP.cfg.pages.filter(p=>p.type==='classlist');
  const PL=pageList();lists.forEach(pg=>w.append(clCard(pg,PL)));
  w.append(el('datalist',{id:'instList'},...INSTRUMENTS.map(x=>el('option',{value:x}))));
  return w;
}
const pasteCL=new Set();   // class lists with their paste box open
const combineCL=new Set();   // class lists with their Combine box open
/* Moves the students of another class list into this one (each student once) and removes the other list's page. */
function combineLists(into,from){
  const key=m=>norm(((m.first||'')+' '+(m.last||'')).trim()||m.name||''),have=new Set(into.members.filter(m=>m.first||m.last||m.name).map(key));
  let added=0,twice=0;(from.members||[]).forEach(m=>{const k=key(m);if(!k)return;if(have.has(k)){twice++;return}have.add(k);into.members.push(m);added++});
  into.members=into.members.filter(m=>m.first||m.last||m.name||m.instrument||m.grade);
  const i=CP.cfg.pages.indexOf(from);if(i>=0)CP.cfg.pages.splice(i,1);
  openCL.delete(from);combineCL.delete(into);
  return{added,twice};
}
function clCard(pg,PL){
  const mem=pg.members=pg.members||[],c=track(card('','', 'ens'),pg);
  const pages=(PL||pageList()).filter(x=>x.src===pg).length;
  /* Buttons inside one list redraw only that list, not the whole tab (lists can hold hundreds of students). */
  const redraw=()=>{const n=clCard(pg),sc=sBody.scrollTop;c.replaceWith(n);sBody.scrollTop=sc;if(lenIssues&&lenFor===CP.cfg)paintLen();
    if(newObj){newObj=null;const x=n.querySelector('[data-new]');if(x){x.scrollIntoView({block:'center'});x.focus({preventScroll:true})}}};
  const local=fn=>()=>{fn();commit();redraw()};
  const name=el('input',{type:'text',class:'big','aria-label':'Class list heading'});name.value=pg.heading||'';name.addEventListener('input',()=>{pg.heading=name.value;commit()});
  const idx=CP.cfg.pages.indexOf(pg);
  c.append(el('div',{class:'ens-h'},el('div',{class:'t'},el('span',{class:'kicker'},'Class list'),name),
    el('span',{class:'badge'},`${mem.filter(m=>m.first||m.last).length} students`),pages>1?el('span',{class:'badge'},`${pages} pages`):null,
    el('div',{class:'acts'},ib('up','Move one page earlier',()=>{[CP.cfg.pages[idx-1],CP.cfg.pages[idx]]=[CP.cfg.pages[idx],CP.cfg.pages[idx-1]];commit(true)},idx===0),
      ib('down','Move one page later',()=>{[CP.cfg.pages[idx+1],CP.cfg.pages[idx]]=[CP.cfg.pages[idx],CP.cfg.pages[idx+1]];commit(true)},idx===CP.cfg.pages.length-1),
      ib('del','Delete class list',()=>delPage(pg,`the “${pg.heading}” class list`),false,'del'))));
  const counts={};mem.forEach(m=>{if(m.first||m.last){const k=m.instrument||'No instrument';counts[k]=(counts[k]||0)+1}});
  const ks=Object.keys(counts).sort((a,b)=>instRank(a)-instRank(b));
  if(pg.groupBy!==false&&ks.length)c.append(el('div',{class:'mix'},ks.map(k=>`${k} ${counts[k]}`).join('  ·  ')));
  c.append(grid(
    fText('Subtitle (optional)',()=>pg.sub,v=>{pg.sub=v;commit()},{ph:'Directed by Ms. Director'}),
    lenFocus(fChips('Show names as',{full:'Full name',initial:'First name, last initial',first:'First name only'},()=>pg.nameFmt||'full',v=>{pg.nameFmt=v;commit()})),
    el('div',{class:'fld'},el('span',{class:'lab'},'Layout'),
      fCheck('Group by instrument or voice part',()=>pg.groupBy!==false,v=>{pg.groupBy=v;commit(true)}),
      fCheck('Use score order for sections',()=>pg.order!=='file',v=>{pg.order=v?'score':'file';commit()},'Otherwise sections follow the order in your file.'),
      fCheck('Show grade',()=>pg.showGrade,v=>{pg.showGrade=v;commit()}),
      fCheck('Shrink text so long names fit on one line',()=>pg.fit!==false,v=>{pg.fit=v;commit()},'Turn off to keep every name full size. Long names wrap onto a second line instead.'))
  ));
  const open=openCL.has(pg);
  const bar=el('div',{class:'tbar'},el('div',{class:'row'},sbtn(open?'Hide student list':'Show student list ('+mem.length+')',()=>{open?openCL.delete(pg):openCL.add(pg);redraw()},{icon:'edit',cls:'sm'}),
    open?sbtn('Add student',local(()=>{const m={first:'',last:'',instrument:'',grade:''};mem.unshift(m);newObj=m}),{icon:'plus',cls:'sm gold'}):null,
    open?sbtn('Sort by last name',local(()=>{mem.sort((a,b)=>String(a.last).localeCompare(String(b.last))||String(a.first).localeCompare(String(b.first)))}),{icon:'sort',cls:'sm'}):null,
    sbtn('Paste names',()=>{pasteCL.has(pg)?pasteCL.delete(pg):pasteCL.add(pg);redraw();},{icon:'copy',cls:'sm'}),
    CP.cfg.pages.some(x=>x.type==='classlist'&&x!==pg)?sbtn('Combine with another list',()=>{combineCL.has(pg)?combineCL.delete(pg):combineCL.add(pg);redraw()},{icon:'plus',cls:'sm'}):null,
    open?sbtn('Fix capitalization',local(()=>{mem.forEach(m=>{m.first=properCase(m.first);m.last=properCase(m.last);m.instrument=properCase(m.instrument)})}),{cls:'sm'}):null));
  c.append(bar);
  if(combineCL.has(pg)){
    const others=CP.cfg.pages.filter(x=>x.type==='classlist'&&x!==pg),sel=el('select',{'aria-label':'List to combine into '+(pg.heading||'this list')});
    others.forEach((x,i)=>sel.append(el('option',{value:i},`${x.heading||'Class list'} (${(x.members||[]).filter(m=>m.first||m.last||m.name).length} students)`)));
    c.append(el('div',{class:'clcombine'},el('p',{class:'note'},`Moves the students from the list you pick into “${pg.heading||'this list'}”, and removes that list’s page. Students on both lists appear once. You can rename this list above.`),
      el('div',{class:'addbar'},sel,sbtn('Combine',()=>{const from=others[+sel.value];if(!from)return;const r=combineLists(pg,from);commit(true);
        toast(`Combined. ${r.added} student${r.added===1?'':'s'} from “${from.heading||'the other list'}” added`+(r.twice?`; ${r.twice} already on this list ${r.twice===1?'was':'were'} not added twice.`:'.'))},{icon:'plus',cls:'sm gold'}),
        sbtn('Cancel',()=>{combineCL.delete(pg);redraw()},{cls:'sm quiet'}))));
  }
  if(pasteCL.has(pg)){
    const ta=el('textarea',{rows:5,placeholder:'Copy the names in Excel or Google Sheets and paste them here. Include the header row if there is one (Name, Instrument, Grade). One name per line also works.','aria-label':'Pasted names for '+(pg.heading||'this class list')});
    const read=replace=>{const got=Roster.fromText(ta.value,pg.heading||'Class List').flatMap(g=>g.members);
      if(!got.length){toast('No names were found. Paste one student per line, or copy the columns with a header row.');ta.focus();return}
      if(replace)mem.splice(0,mem.length,...got);else{const blank=mem.filter(m=>!(m.first||m.last||m.instrument||m.grade));blank.forEach(b=>mem.splice(mem.indexOf(b),1));mem.push(...got)}
      pasteCL.delete(pg);commit();redraw();toast(`${got.length} student${got.length>1?'s':''} ${replace?'now in':'added to'} this list.`)};
    c.append(el('div',{class:'clpaste'},ta,el('div',{class:'addbar'},sbtn('Add to this list',()=>read(false),{icon:'plus',cls:'sm gold'}),
      mem.some(m=>m.first||m.last)?sbtn('Replace this list',()=>confirmTwice('clrep','Tap again to replace every name on this list.',()=>read(true)),{cls:'sm'}):null,
      sbtn('Cancel',()=>{pasteCL.delete(pg);redraw()},{cls:'sm quiet'}))));
    setTimeout(()=>{if(ta.isConnected)ta.focus({preventScroll:true})},0);
  }
  if(!open)c.append(el('span',{class:'note'},'For student privacy, many schools print first names with a last initial.'));
  if(open){
    const tb=el('div',{class:'tbl'});
    tb.append(el('div',{class:'tr cl-r hd'},el('span'),el('span',null,'First name'),el('span',null,'Last name'),el('span',null,'Instrument or voice'),el('span',null,'Grade'),el('span')));
    mem.forEach((m,j)=>{
      const inp=(k,ph,list)=>{const x=el('input',{type:'text',placeholder:ph,'aria-label':`${ph}, student ${j+1}`,list:list||null});x.value=m[k]||'';x.addEventListener('input',()=>{m[k]=x.value;commit()});return x};
      tb.append(el('div',{class:'tr cl-r'},el('span',{class:'num'},j+1),markNew(m,inp('first','First name')),inp('last','Last name'),inp('instrument','Instrument or voice','instList'),inp('grade','Grade'),
        el('span',{class:'ra'},ib('del','Remove student',local(()=>{mem.splice(j,1)}),false,'del'))));
    });
    c.append(tb);
  }
  return c;
}

/* =========== 5. Acknowledgments & events =========== */
function listField(obj,def){
  const[key,label,,sub,addLabel]=def,arr=obj[key]=obj[key]||[],box=el('div',{class:'fld full'});
  box.append(el('div',{class:'tbar'},el('span',{class:'lab'},label),sbtn(addLabel,()=>{const b={};sub.forEach(([k])=>b[k]='');arr.push(b);newObj=b;commit(true)},{icon:'plus',cls:'sm gold'})));
  const tb=el('div',{class:'tbl'});
  arr.forEach((it,i)=>{
    const g=grid(...sub.map(([k,l,kind])=>fText(l,()=>it[k],v=>{it[k]=v;commit()},{area:kind==='area',rows:3})));markNew(it,g.querySelector('input,textarea'));
    tb.append(el('div',{class:'card',style:'padding:14px;background:#0e1527'},el('div',{class:'ens-h'},el('div',{class:'t'},el('span',{class:'kicker'},`${label.replace(/s$/,'')} ${i+1}`)),
      el('div',{class:'acts'},ib('up','Move up',()=>{[arr[i-1],arr[i]]=[arr[i],arr[i-1]];commit(true)},i===0),ib('down','Move down',()=>{[arr[i+1],arr[i]]=[arr[i],arr[i+1]];commit(true)},i===arr.length-1),ib('del','Remove',()=>{arr.splice(i,1);commit(true)},false,'del'))),g));
  });
  box.append(tb);
  return box;
}
function pageForm(pg){
  return grid(...SCHEMA[pg.type].fields.map(def=>def[2]==='list'?listField(pg,def):(def[2]==='area'?lenFocus:x=>x)(fText(def[1],()=>pg[def[0]],v=>{pg[def[0]]=v;commit()},{area:def[2]==='area',rows:6,full:def[2]==='area'}))));
}
function tabAck(){
  const w=wrap(),types=['thanks','events','text','roster'];
  const list=CP.cfg.pages.filter(p=>types.includes(p.type));
  const add=card(list.length?'':'Nothing here yet',list.length?'':'Thank sponsors and volunteers, or list upcoming events.','slim');
  add.append(el('div',{class:'addbar'},...[['thanks','Thank you page'],['events','Upcoming events'],['text','Text page'],['roster','Simple roster']].map(([t,l])=>
    sbtn(l,()=>{const pg=Object.assign({type:t},JSON.parse(JSON.stringify(SCHEMA[t].blank)));CP.cfg.pages.push(pg);lastEdit=pg;newObj=pg;commit(true)},{icon:'plus',cls:'sm'}))));
  w.append(add);
  list.forEach(pg=>{
    const c=track(card(SCHEMA[pg.type].label,null),pg);
    c.append(el('div',{class:'tbar'},el('span'),sbtn('Delete page',()=>delPage(pg,'this page'),{cls:'sm danger'})),pageForm(pg));
    if(pg===newObj)markNew(pg,c.querySelector('input,textarea'));
    w.append(c);
  });
  return w;
}

/* =========== 6. Look & animation =========== */
function tabLook(){
  const w=wrap();
  const tc=card('Type and emblem');
  tc.append(fChips('Font style',Object.fromEntries(Object.entries(FONTS).map(([k,f])=>[k,f.name])),()=>CP.cfg.font,v=>{CP.cfg.font=v;themeLook();commit()}),
    fChips('Cover emblem (plain covers)',EMBLEMS,()=>CP.cfg.emblem,v=>{CP.cfg.emblem=v;commit()}));
  w.append(tc);
  const cc=card('Fine-tune colors','Start from a theme on the Event & Cover tab, then adjust.');
  const T=()=>THEMES[CP.cfg.theme]||THEMES.winter;
  cc.append(grid(...[['cover','Cover'],['accent','Accent'],['paper','Paper']].map(([k,l])=>fColor(l,()=>(CP.cfg.colors&&CP.cfg.colors[k])||T()[k],v=>{CP.cfg.colors=CP.cfg.colors||{};CP.cfg.colors[k]=v;themeLook();commit()},()=>{if(CP.cfg.colors)delete CP.cfg.colors[k];applyTheme();commit()}))));
  w.append(cc);
  const A=CP.cfg.anim,ac=card('Animation','Plays over the program for the whole concert. It pauses for people who turn on reduced motion.');
  ac.append(fChips('Effect',ANIMS,()=>A.type,v=>{A.type=v;liveLook()}),
    grid(fRange('How many',()=>A.density,v=>{A.density=v;liveLook()},5,100,v=>v+'%'),fRange('Speed',()=>A.speed,v=>{A.speed=v;liveLook()},5,100,v=>v+'%'),
      fRange('Size',()=>A.size,v=>{A.size=v;liveLook()},5,100,v=>v+'%'),fRange('Wind',()=>A.wind,v=>{A.wind=v;liveLook()},-50,50,v=>v===0?'0':(v<0?'← ':'')+Math.abs(v)+(v>0?' →':''))),
    fChips('Show animation',{over:'In front of the pages',behind:'Behind the pages'},()=>A.layer,v=>{A.layer=v;liveLook()}),
    grid(fRange('Opacity',()=>A.opacity==null?100:A.opacity,v=>{A.opacity=v;liveLook()},10,100,v=>v+'%'),
      fChips('Colors',{effect:'Effect colors',theme:'Match my theme'},()=>A.mix||'effect',v=>{A.mix=v;A.color='';liveLook();renderEditor()})),
    fColor('One color for everything',()=>A.color||'#ffffff',v=>{A.color=v;liveLook()},()=>{A.color='';liveLook()}));
  w.append(ac);
  const M=CP.cfg.motion,mc=card('Motion','Small touches that make the program feel alive.');
  mc.append(fCheck('Opening animation',()=>M.intro,v=>{M.intro=v;saveSoon()},'The program floats onto the screen when it first opens.'),
    fCheck('Shimmer on the cover title',()=>M.shine,v=>{M.shine=v;commit()},'A slow foil glint passes across the concert title.'));
  w.append(mc);
  const pc=card('Page turns');
  pc.append(fRange('Page-turn feel',()=>CP.cfg.turn.feel,v=>{CP.cfg.turn.feel=v;saveSoon()},0,100,v=>v<34?'Soft':v<67?'Medium':'Quick'));
  w.append(pc);
  return w;
}

/* =========== 7. Page order =========== */
/* Drag a row by its grip (mouse, pen or finger). Rows slide aside to show where it will land. */
function dragSort(box,sel,onDrop){
  box.addEventListener('pointerdown',e=>{
    const g=e.target.closest('.grip');if(!g||e.button>0)return;
    const rows=[...box.querySelectorAll(sel)],row=g.closest(sel),from=rows.indexOf(row);if(from<0)return;
    e.preventDefault();try{g.setPointerCapture(e.pointerId)}catch(x){}
    const R=rows.map(r=>r.getBoundingClientRect()),gap=R.length>1?R[1].top-R[0].bottom:6,hh=R[from].height+gap,y0=e.clientY,st0=sBody.scrollTop;
    let to=from,lastY=y0,raf=0;row.classList.add('dragging');
    const place=()=>{const dy=lastY-y0+(sBody.scrollTop-st0),cy=R[from].top+R[from].height/2+dy;row.style.transform=`translateY(${dy}px)`;
      to=from;for(let i=0;i<from;i++)if(cy<R[i].top+R[i].height/2){to=i;break}
      for(let i=R.length-1;i>from;i--)if(cy>R[i].top+R[i].height/2){to=i;break}
      rows.forEach((r,i)=>{if(r===row)return;const sh=from<to&&i>from&&i<=to?-hh:from>to&&i>=to&&i<from?hh:0;r.style.transform=sh?`translateY(${sh}px)`:''})};
    const tick=()=>{const b=sBody.getBoundingClientRect();let v=0;if(lastY<b.top+60)v=-Math.ceil((b.top+60-lastY)/6);else if(lastY>b.bottom-60)v=Math.ceil((lastY-b.bottom+60)/6);
      if(v){sBody.scrollTop+=v;place()}raf=requestAnimationFrame(tick)};raf=requestAnimationFrame(tick);
    const mv=ev=>{lastY=ev.clientY;place()};
    const up=()=>{cancelAnimationFrame(raf);g.removeEventListener('pointermove',mv);g.removeEventListener('pointerup',up);g.removeEventListener('pointercancel',up);
      rows.forEach(r=>r.style.transform='');row.classList.remove('dragging');if(to!==from)onDrop(from,to)};
    g.addEventListener('pointermove',mv);g.addEventListener('pointerup',up);g.addEventListener('pointercancel',up);
  });
  box.addEventListener('keydown',e=>{const g=e.target.closest('.grip');if(!g||(e.key!=='ArrowUp'&&e.key!=='ArrowDown'))return;
    const rows=[...box.querySelectorAll(sel)],i=rows.indexOf(g.closest(sel)),j=i+(e.key==='ArrowUp'?-1:1);if(j<0||j>=rows.length)return;e.preventDefault();onDrop(i,j);
    setTimeout(()=>{const n=[...box.isConnected?box.querySelectorAll(sel):sBody.querySelectorAll(sel)][j];const gg=n&&n.querySelector('.grip');gg&&gg.focus()},30)});
}
const TYPE_TAB={welcome:'note',program:'rep',intermission:'rep',classlist:'class',thanks:'ack',events:'ack',text:'ack',roster:'ack'};
function tabOrder(){
  const w=wrap(),c=card('Page order','Drag the handle on the left to move a page, or use the arrows. The covers stay in place. When the page count is odd, a decorative inside back cover is added so the book closes evenly.');
  const ord=el('div',{class:'ord'}),pages=CP.cfg.pages;
  const chip=src=>{const n=el('span',{class:'lenchip',hidden:''});slots.push({src,chip:true,n});return n};
  ord.append(el('div',{class:'ord-r fixed'},el('span',{class:'n'},''),el('span',{class:'tt'},el('small',null,'Front cover'),el('b',null,CP.cfg.show.title||'Cover'),chip('cover'))));
  pages.forEach((pg,i)=>{
    const grip=el('button',{type:'button',class:'grip','aria-label':'Drag to reorder',title:'Drag to reorder'});grip.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';
    const edit=ib('edit','Edit this page',()=>{lastEdit=pg;if(pg.type==='classlist')openCL.add(pg);tab=TYPE_TAB[pg.type]||'ack';renderEditor();sBody.scrollTop=0});
    ord.append(el('div',{class:'ord-r'},grip,el('span',{class:'n'},i+1),el('span',{class:'tt'},el('small',null,SCHEMA[pg.type].label),el('b',null,pg.heading||'Untitled'),chip(pg)),
      el('div',{class:'acts'},edit,ib('up','Move page earlier',()=>{[pages[i-1],pages[i]]=[pages[i],pages[i-1]];commit(true)},i===0),
        ib('down','Move page later',()=>{[pages[i+1],pages[i]]=[pages[i],pages[i+1]];commit(true)},i===pages.length-1),
        ib('dup','Duplicate page',()=>{pages.splice(i+1,0,JSON.parse(JSON.stringify(pg)));commit(true)}),
        ib('del','Delete page',()=>delPage(pg,`“${pg.heading||SCHEMA[pg.type].label}”`),false,'del'))));
  });
  ord.append(el('div',{class:'ord-r fixed'},el('span',{class:'n'},''),el('span',{class:'tt'},el('small',null,'Back cover'),el('b',null,'Back cover'),chip('back'))));
  dragSort(ord,'.ord-r:not(.fixed)',(from,to)=>{const[m]=pages.splice(from,1);pages.splice(to,0,m);commit(true)});
  const sel=el('select',{'aria-label':'Page type'});Object.entries(SCHEMA).forEach(([k,v])=>sel.append(el('option',{value:k},v.label)));
  c.append(el('div',{class:'addbar'},el('div',{style:'flex:1;min-width:180px'},sel),sbtn('Add page',()=>{const t=sel.value,pg=Object.assign({type:t},JSON.parse(JSON.stringify(SCHEMA[t].blank)));pages.push(pg);commit(true)},{icon:'plus',cls:'gold'})),ord);
  w.append(c);
  return w;
}

/* =========== 8. Publish =========== */
const fileName=()=>(norm(CP.cfg.show.title)||'concert program').replace(/ /g,'-')+'.json';
function exportFile(){downloadText(fileName(),JSON.stringify(CP.cfg,null,2),'application/json');toast('Program file downloaded.')}
function importText(txt){let d;try{d=JSON.parse(txt);d=d&&d.program&&d.program.pages?d.program:d;
    if(!d||typeof d!=='object'||!Array.isArray(d.pages)||!d.show||typeof d.show!=='object')throw 0;normalize(d)}catch(e){toast('That file is not a program file.');return false}
  if(homeMode||!CP.CUR){startProgram(d).then(()=>toast('Program imported.'));return true}
  CP.cfg=normalize(d);pending=null;applyTheme();FX.configure(CP.cfg.anim);commit(true);toast('Program loaded.');return true}
/* Signed-in teachers' links start with their user name, so two teachers never want the same link. */
const userPrefix=u=>String(u||'').split('@')[0].toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,28).replace(/-+$/,'')||'teacher';
const suggestRest=()=>{const S=CP.cfg.show,y=(S.dateISO||'').slice(0,4);return cleanSlug([S.title||'concert',y].filter(Boolean).join(' ')).replace(/-+$/,'').slice(0,20).replace(/-+$/,'')||'concert'};
const suggestSlug=()=>{const S=CP.cfg.show,y=(S.dateISO||'').slice(0,4);let b=[S.ensemble&&!/your school/i.test(S.ensemble)?S.ensemble:'',S.title,y].filter(Boolean).join(' ');
  b=b.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/&/g,' and ').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,50).replace(/-+$/,'');return b||'concert-program'};
const cleanSlug=v=>String(v||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+/,'').slice(0,50);
let qrP=null;
const loadQR=()=>qrP||(qrP=new Promise((res,rej)=>{if(window.qrcode)return res();const sc=document.createElement('script');sc.src='qrcode.js';sc.onload=res;sc.onerror=()=>{qrP=null;rej()};document.head.append(sc)}));
async function drawQR(text,px){await loadQR();const q=qrcode(0,'M');q.addData(text);q.make();const n=q.getModuleCount(),qz=4,sc=Math.max(1,Math.floor(px/(n+qz*2))),cv=document.createElement('canvas');
  cv.width=cv.height=(n+qz*2)*sc;const g=cv.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,cv.width,cv.height);g.fillStyle='#000';
  for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))g.fillRect((c+qz)*sc,(r+qz)*sc,sc,sc);return cv}
const copyText=(t,ok)=>{let p;try{p=navigator.clipboard.writeText(t)}catch(e){p=Promise.reject()}p.then(()=>toast(ok||'Copied.')).catch(()=>toast('Press and hold to copy: '+t))};
async function callCloud(action,body){
  let r;try{r=await fetch(CONF.publishEndpoint.replace(/\/+$/,'')+'/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})}catch(e){throw new Error('Could not reach the publishing service. Check your internet connection and try again.')}
  let j={};try{j=await r.json()}catch(e){}
  if(!r.ok||!j.ok){const er=new Error(j.error||('Something went wrong (error '+r.status+').'));er.status=r.status;
    if(r.status===401&&ACC){ACC=null;store.del(ACC_KEY);toast('Please sign in again.')}throw er}
  return j;
}
function shareCard(){
  const it=CP.CUR&&LIB.items[CP.CUR],live=it&&it.slug?it.slug:'',pub=live?(getPubs()[live]||{}):null;
  const c=card(live?'Your program is online':'Publish online',live?'Share the link or QR code. When you change something, press Update. It replaces the program at the same link.':'Pick a short name for your link. You get a link and a QR code to share with families, with nothing to download.');
  if(!CONF.publishEndpoint){c.append(el('p',{class:'note'},'Online publishing is not set up on this copy of the program. You can still export a program file below.'));return c}
  if(!it){c.append(el('p',{class:'note'},'Open this program from My programs to publish it.'));return c}
  const err=el('div',{class:'err',role:'alert'});
  const nid='f'+(++uid),nm=el('input',{type:'text',id:nid,autocomplete:'off',autocapitalize:'off',spellcheck:'false',placeholder:'lincoln-winter-band-2026'});
  const pre=!live&&ACC?userPrefix(ACC.user)+'-':'';
  /* one link per program: another program of yours already using a name makes it unavailable here */
  const usedBy=k=>Object.values(LIB.items).find(x=>x.id!==CP.CUR&&x.slug===k)||Object.values(cloudIdx).find(x=>x.id!==CP.CUR&&x.slug===k);
  let sug=live||(pre?suggestRest():suggestSlug());
  if(!live){const base=sug,max=pre?50-pre.length:50;for(let i=2;usedBy(pre+sug)&&i<100;i++)sug=base.slice(0,max-String(i).length-1).replace(/-+$/,'')+'-'+i}
  nm.value=sug;if(live)nm.disabled=true;
  if(pre){nm.maxLength=50-pre.length;nm.placeholder='winter-program'}
  const prev=el('div',{class:'note'});const sp=()=>{prev.textContent=live?'Publishing again replaces the program at this link.':'Link: '+progUrl(pre+(nm.value.replace(/-+$/,'')||'…'))};
  nm.addEventListener('input',()=>{const p=nm.selectionStart,v=cleanSlug(nm.value);if(v!==nm.value){nm.value=v;try{nm.setSelectionRange(p,p)}catch(e){}}sp()});sp();
  const cid='f'+(++uid),code=el('input',{type:'password',id:cid,autocomplete:'off',placeholder:'From your music department'});try{code.value=localStorage.getItem('concert-program-code')||''}catch(e){}
  const agree=el('input',{type:'checkbox'});agree.checked=!!live;
  const label=live?'Update published program':'Publish program';
  const btn=sbtn(label,async()=>{
    err.textContent='';const k=pre+nm.value.replace(/-+$/,'');
    if(!slugOk(k)){err.textContent='Use 3 to 50 lowercase letters, numbers and single dashes, for example lincoln-winter-band-2026.';nm.focus();return}
    if(!ACC&&!code.value.trim()){err.textContent='Enter the access code.';code.focus();return}
    if(!agree.checked){err.textContent='Please check the box about student names first.';return}
    if(ACC&&!live){try{const j=await callCloud('list',{token:ACC.token});const f={};j.programs.forEach(x=>f[x.id]=x);cloudIdx=f}catch(e){}}
    const other=!live&&usedBy(k);
    if(other){err.textContent=`You already use this link for “${other.title||'another program'}”. Choose a different link name.`;nm.focus();return}
    const mine=getPubs()[k];
    btn.disabled=true;btn.querySelector('span').textContent='Publishing…';
    try{
      const j=await callCloud('publish',{slug:k,id:CP.CUR,program:CP.cfg,token:ACC?ACC.token:undefined,code:ACC?undefined:code.value.trim(),key:mine?mine.key:''});
      if(!ACC)try{localStorage.setItem('concert-program-code',code.value.trim())}catch(e){}
      if(j.key)setPub(k,{key:j.key,at:Date.now()});
      it.slug=k;saveDraft();cloudDirty=!!ACC;await cloudSave();
      toast(live?'Updated. Families see the changes right away.':'Published! Your link and lobby poster are ready.');renderEditor();
    }catch(e){err.textContent=e.message;btn.disabled=false;btn.querySelector('span').textContent=label}
  },{icon:'ul',cls:'gold'});
  c.append(grid(el('div',{class:'fld'},el('label',{for:nid},'Link name'),pre?el('div',{class:'slugrow'},el('span',{class:'pre',title:'Your user name keeps your links unique'},pre),nm):nm,prev),
    ACC?el('div',{class:'fld'},el('span',{class:'lab'},'Account'),el('div',{class:'note'},'Signed in as '+ACC.user+'. No access code needed.')):el('div',{class:'fld'},el('label',{for:cid},'Access code'),code,el('span',{class:'note'},'Ask whoever shared this site with you.'))),
    el('label',{class:'check'},agree,el('span',null,'I understand the published program, including student names, can be seen by anyone with the link. ',el('span',{class:'note'},'Showing first names with a last initial is safest.'))),
    err,el('div',{class:'addbar'},btn));
  if(live){
    const url=progUrl(live),qb=el('div',{class:'qrbox'});
    drawQR(url,360).then(cv=>qb.append(cv)).catch(()=>qb.append(el('span',{class:'note',style:'color:#333'},'QR code could not load.')));
    const dl=sbtn('Download QR code',async()=>{try{const cv=await drawQR(url,1200);const a=document.createElement('a');a.href=cv.toDataURL('image/png');a.download=live+'-qr.png';document.body.append(a);a.click();a.remove()}catch(e){toast('QR code could not load.')}},{icon:'dl',cls:'sm'});
    const side=el('div',{style:'display:grid;gap:12px;min-width:0'},el('span',{class:'lab'},'Your link'),el('a',{class:'linkbox',href:url,target:'_blank',rel:'noopener'},url),
      el('div',{class:'addbar'},sbtn('Copy link',()=>copyText(url,'Link copied.'),{icon:'copy',cls:'sm gold'}),dl,sbtn('Lobby poster',()=>{const b=c.querySelector('.pblock');if(b)b.scrollIntoView({behavior:'smooth',block:'center'})},{icon:'dl',cls:'sm'})));
    if(pub&&pub.key)side.append(el('span',{class:'lab'},ACC?'Backup edit code':'Your edit code'),el('div',{class:'row'},el('span',{class:'ekey'},pub.key),sbtn('Copy',()=>copyText(pub.key,'Edit code copied.'),{icon:'copy',cls:'sm'})),
      el('span',{class:'note'},ACC?'Your account already lets you edit this anywhere. Keep this code as a backup.':'Save this code somewhere safe. You need it, with the link name, to change this program from another computer or browser. Or create an account on the My programs screen.'));
    c.append(el('div',{class:'share-out'},qb,side),posterBlock(url,live));
    c.append(el('div',{class:'foot'},el('span',{class:'note'},'Taking it offline deletes it from the website. Your copy stays in My programs.'),
      sbtn('Take program offline',()=>confirmTwice('unpub','Tap again to remove this program from the website.',async()=>{try{await takeOffline(live);it.slug='';saveDraft();cloudDirty=!!ACC;await cloudSave();toast('The program is offline.');renderEditor()}catch(e){toast(e.message)}}),{cls:'sm danger'})));
  }
  return c;
}
async function takeOffline(k){const p=getPubs()[k];await callCloud('delete',{slug:k,token:ACC?ACC.token:undefined,key:p?p.key:''});setPub(k,null)}

/* ---------------- My programs (home screen) ---------------- */
let homeMode=false,recoveryShown='',acctTab='in';
function openHome(){
  if(CP.CUR){const pend=t1||t2||touched;clearTimeout(t1);t1=0;clearTimeout(t2);t2=0;if(pend)saveDraft();touched=false;cloudSave()}   // an unchanged program keeps its date
  homeMode=true;CP.CUR='';CP.SLUG='';history.replaceState(null,'',location.pathname);clearTimeout(lenT);lenGen++;   // no length checks here
  FX.pause(true);studio.classList.add('open','home-mode');app.inert=true;document.body.classList.add('editing');renderHome();
}
function leaveHome(){homeMode=false;studio.classList.remove('home-mode')}
async function openProgram(id,given){
  let data=store.get(PKEY(id),null)||given||null;const loc=LIB.items[id],c=cloudIdx[id];
  if(ACC&&(c||(loc&&loc.cloud))){
    try{const j=await callCloud('load',{token:ACC.token,id});
      if(!data||!loc||(j.meta&&j.meta.updated||0)>=(loc.updated||0)){data=j.program;LIB.items[id]=Object.assign({},loc||{},j.meta||{},{id,cloud:true,owner:ACC.user});LIB.items[id].synced=LIB.items[id].updated;store.set(PKEY(id),data);saveLib()}}
    catch(e){if(!data){toast(e.message);return}}
  }
  if(!data){toast('That program could not be opened.');return}
  CP.CUR=id;CP.SLUG='';history.replaceState(null,'','?open='+id);
  CP.cfg=normalize(data);pending=null;lastEdit='cover';state.rest=state.t=0;applyTheme();FX.configure(CP.cfg.anim);bookDirty=true;touched=false;
  leaveHome();tab='event';renderEditor();sBody.scrollTop=0;
}
function startProgram(data,slug){
  const id=newId();CP.CUR=id;LIB.items[id]={id,slug:slug||''};CP.cfg=normalize(data);saveDraft();
  if(ACC){cloudDirty=true;cloudSave()}
  return openProgram(id,CP.cfg);
}
async function programData(id){let d=store.get(PKEY(id),null);if(!d&&ACC&&cloudIdx[id]){try{d=(await callCloud('load',{token:ACC.token,id})).program}catch(e){}}return d}
async function syncUp(){
  if(!ACC)return 0;let n=0;
  for(const it of Object.values(LIB.items)){
    /* Upload programs made on this device, and account programs edited here since they were last saved to the account.
       Never another account's programs, and never over a newer copy in the account. */
    if(it.owner&&it.owner!==ACC.user)continue;const cl=cloudIdx[it.id];
    if(!(cl?(it.updated||0)>(cl.updated||0):(!it.cloud||(it.owner===ACC.user&&(it.updated||0)>(it.synced||0)))))continue;
    const d=store.get(PKEY(it.id),null);if(!d)continue;
    try{await callCloud('save',{token:ACC.token,id:it.id,program:d,meta:{title:it.title,slug:it.slug||'',updated:it.updated||Date.now(),date:it.date,art:it.art==='custom'?'':it.art,color:it.color}});it.cloud=true;it.owner=ACC.user;it.synced=it.updated;cloudIdx[it.id]=it;n++}catch(e){if(e.status===401)break}}
  saveLib();return n;
}
/* "Next concert": a copy that keeps what carries over from one concert to the next (ensembles, class lists, thank-yous, the look)
   and clears what changes (pieces, notes, the welcome message, upcoming events). */
function nextConcert(d,title,date){
  const n=JSON.parse(JSON.stringify(d)),S=n.show;
  S.title=title;S.subtitle='';S.dateISO=date||'';S.date='';
  n.pages=(n.pages||[]).map(p=>{
    if(p.type==='program')p.items=[{title:'',composer:'',detail:'',note:''}];
    else if(p.type==='welcome')p.body='';
    else if(p.type==='events')p.items=[{date:'',title:'',detail:''}];
    return p});
  return n;
}
let nextFor='';
const ago=t=>{if(!t)return'';const m=Math.round((Date.now()-t)/6e4);if(m<1)return'just now';if(m<60)return m+' min ago';const h2=Math.round(m/60);if(h2<24)return h2+' hr ago';const d=Math.round(h2/24);return d<31?d+' day'+(d>1?'s':'')+' ago':new Date(t).toLocaleDateString()};
function progCard(it){
  const local=!!LIB.items[it.id],a=it.art&&it.art!=='custom'?coverById(it.art):null;
  const th=el('div',{class:'pthumb',style:`background-color:${/^#[0-9a-f]{3,8}$/i.test(it.color||'')?it.color:'#2a3553'};${a?`background-image:url('${artThumb(a)}')`:''}`},a?'':'♪');
  const dateTxt=it.date?(()=>{try{return new Date(it.date+'T12:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}catch(e){return it.date}})():'';
  const meta=el('div',{class:'meta'},dateTxt?el('span',null,'Concert: '+dateTxt):null,el('span',null,'Edited '+ago(it.updated)),
    el('div',{class:'row',style:'gap:6px;margin-top:4px'},it.slug?el('span',{class:'badge ok'},'Published'):el('span',{class:'badge'},'Not published'),
      ACC?(cloudIdx[it.id]||(it.cloud&&(!it.owner||it.owner===ACC.user))?el('span',{class:'badge'},'In your account'):el('span',{class:'badge'},'This device only')):null));
  const acts=el('div',{class:'acts2'},sbtn('Open',()=>openProgram(it.id),{icon:'edit',cls:'sm gold'}),
    it.slug?sbtn('Copy link',()=>copyText(progUrl(it.slug),'Link copied.'),{icon:'copy',cls:'sm'}):null,
    it.slug?el('a',{class:'sbtn sm',href:progUrl(it.slug),target:'_blank',rel:'noopener'},'View'):null,
    sbtn('Next concert',()=>{nextFor=nextFor===it.id?'':it.id;renderHome(true)},{icon:'plus',cls:'sm'}),
    sbtn('Duplicate',async()=>{const d=await programData(it.id);if(!d){toast('That program could not be copied.');return}await startProgram(JSON.parse(JSON.stringify(d)));toast('Copy made. It has its own link when you publish it.')},{icon:'dup',cls:'sm'}),
    sbtn('Delete',()=>confirmTwice('del-'+it.id,it.slug?'Tap Delete again. This also takes its published link offline.':'Tap Delete again to delete this program.',async()=>{
      try{if(it.slug)await takeOffline(it.slug)}catch(e){if(e.status!==404){toast(e.message);return}}
      if(ACC&&cloudIdx[it.id])try{await callCloud('remove',{token:ACC.token,id:it.id})}catch(e){}
      delete LIB.items[it.id];delete cloudIdx[it.id];store.del(PKEY(it.id));saveLib();toast('Deleted.');renderHome(true)}),{icon:'del',cls:'sm danger'}));
  let nx=null;
  if(nextFor===it.id){
    const tid='f'+(++uid),did='f'+(++uid),ti=el('input',{type:'text',id:tid,placeholder:'Spring Concert'}),da=el('input',{type:'date',id:did}),err=el('div',{class:'err',role:'alert'});
    const go=sbtn('Start next concert',async()=>{
      if(!ti.value.trim()){err.textContent='Give the new concert a title.';ti.focus();return}
      go.disabled=true;const d=await programData(it.id);if(!d){go.disabled=false;toast('That program could not be copied.');return}
      nextFor='';await startProgram(nextConcert(d,ti.value.trim(),da.value));
      toast('Ready. Your ensembles, class lists, thank-yous and look carried over. Add the new pieces on the Repertoire tab.')},{icon:'plus',cls:'sm gold'});
    nx=el('div',{class:'nextc'},el('p',{class:'note'},'Starts a new program from this one. Ensembles, class lists, thank-yous, the director and the look stay. Pieces, program notes, the welcome message and upcoming events are cleared.'),
      grid(el('div',{class:'fld'},el('label',{for:tid},'New concert title'),ti),el('div',{class:'fld'},el('label',{for:did},'Date (optional)'),da)),err,
      el('div',{class:'addbar'},go,sbtn('Cancel',()=>{nextFor='';renderHome(true)},{cls:'sm quiet'})));
    setTimeout(()=>{if(ti.isConnected)ti.focus()},0);
  }
  return el('div',{class:'pc'},th,el('div',{style:'min-width:0'},el('h4',{title:it.title||'Untitled'},it.title||'Untitled'),meta),acts,nx);
}
function accountCard(){
  const c=card(ACC?'Your account':'Sign in to use your programs anywhere',ACC?'':'With an account, your programs are saved online, so you can open them on any computer, tablet or phone. Without one, programs stay in this browser.');
  if(!CONF.publishEndpoint||(!ACCOUNTS&&!ACC)){c.querySelector('h3')&&(c.querySelector('h3').textContent='Saved in this browser');
    const p=c.querySelector('p');if(p)p.textContent='Your programs are saved in this browser. To move one to another computer, export a program file from its Publish tab.';return c}
  if(recoveryShown){const r=el('div',{class:'recov'});r.append(el('b',null,'Save your recovery code: '),el('span',{class:'ekey',style:'color:#fff'},recoveryShown),el('div',{class:'note',style:'color:#e8d6a6;margin-top:6px'},'You need it, with your user name, if you ever forget your password. Write it down or keep it with your school files.'),
    el('div',{class:'addbar'},sbtn('Copy code',()=>copyText(recoveryShown,'Recovery code copied.'),{icon:'copy',cls:'sm'}),sbtn('I saved it',()=>{recoveryShown='';renderHome()},{cls:'sm gold'})));c.append(r)}
  if(ACC){c.append(el('div',{class:'acct'},el('div',null,'Signed in as ',el('b',null,ACC.user),el('div',{class:'note'},'Your programs save to your account as you work.')),
    el('div',{class:'row'},sbtn('Sign out',()=>{ACC=null;store.del(ACC_KEY);cloudIdx={};renderHome()},{cls:'sm'}),
      sbtn('Sign out and clear this device',()=>confirmTwice('clear','Tap again. Programs not saved to your account will be lost.',()=>{let kept=0;Object.keys(LIB.items).forEach(id=>{const it=LIB.items[id],cl=cloudIdx[id];
        if(!cl&&!it.cloud)return;   // made on this device, never in the account
        const safe=cl?(cl.updated||0)>=(it.updated||0):(it.owner===ACC.user&&(it.synced||0)>=(it.updated||0));
        if(safe){store.del(PKEY(id));delete LIB.items[id]}else kept++});
      saveLib();ACC=null;store.del(ACC_KEY);cloudIdx={};
      toast(kept?`Signed out. ${kept} program${kept>1?'s have':' has'} changes not yet in your account, so ${kept>1?'they were':'it was'} kept on this device.`:'Signed out. This device no longer has your account programs.');renderHome()}),{cls:'sm danger'}))));return c}
  const seg=el('div',{class:'seg'});[['in','Sign in'],['up','Create account'],['reset','Forgot password']].forEach(([k,l])=>{const b=el('button',{type:'button',class:'chip','aria-pressed':acctTab===k},l);b.addEventListener('click',()=>{acctTab=k;renderHome()});seg.append(b)});
  const f=(ph,type,ac)=>{const x=el('input',{type,placeholder:ph,'aria-label':ph,autocomplete:ac||'off',autocapitalize:'off',spellcheck:'false'});return x};
  const user=f('User name or school email','text','username'),pw=f(acctTab==='reset'?'New password (8 or more characters)':'Password',
    'password',acctTab==='in'?'current-password':'new-password'),code=f(acctTab==='up'?'Access code from your music department':'Recovery code','text');
  const err=el('div',{class:'err',role:'alert'});
  const go=sbtn(acctTab==='in'?'Sign in':acctTab==='up'?'Create account':'Set new password',async()=>{
    err.textContent='';go.disabled=true;
    try{const body={user:user.value.trim(),password:pw.value};if(acctTab==='up')body.code=code.value.trim();if(acctTab==='reset')body.recovery=code.value.trim();
      const j=await callCloud(acctTab==='in'?'login':acctTab==='up'?'signup':'reset',body);
      ACC={user:j.user,token:j.token};store.set(ACC_KEY,ACC);if(j.recovery)recoveryShown=j.recovery;
      await renderHome();   // fetch the account's list first, so newer cloud edits are never overwritten
      const n=await syncUp();if(n)toast(`Added ${n} program${n>1?'s':''} from this device to your account.`);renderHome();
    }catch(e){err.textContent=e.message;go.disabled=false}},{cls:'gold'});
  const form=el('form',{style:'display:grid;gap:10px;max-width:440px'},user,acctTab!=='in'?code:null,pw,err,el('div',null,go));
  form.addEventListener('submit',e=>{e.preventDefault();go.click()});
  c.append(seg,form);return c;
}
function editCodeCard(){
  const c=card('Have an edit code?','Open a program you published before, using its link name and edit code.');
  const a=el('input',{type:'text',placeholder:'Link name','aria-label':'Link name',autocapitalize:'off',spellcheck:'false'}),b=el('input',{type:'text',placeholder:'Edit code','aria-label':'Edit code',autocapitalize:'characters',spellcheck:'false'}),err=el('div',{class:'err',role:'alert'});
  const go=sbtn('Open program',async()=>{err.textContent='';const k=cleanSlug(a.value).replace(/-+$/,''),key=b.value.trim().toUpperCase();if(!slugOk(k)||!key){err.textContent='Enter both the link name and the edit code.';return}
    go.disabled=true;try{await callCloud('verify',{slug:k,key});const prog=await fetchProgram(k);if(!prog)throw new Error('The program is still being set up online. Try again in a minute.');
      setPub(k,{key,at:Date.now()});const ex=libBySlug(k);if(ex){store.set(PKEY(ex.id),prog);await openProgram(ex.id)}else await startProgram(prog,k);toast('Program opened.')}catch(e){err.textContent=e.message}go.disabled=false},{cls:'sm gold'});
  c.append(grid(a,b),err,el('div',null,go));return c;
}
async function renderHome(skipFetch){
  if(!homeMode)return;
  sTabs.textContent='';previewFn=null;const w=wrap();
  const hero=card('Welcome to Concert Program Studio','Start a new program, or open one you made before. Your work saves as you go, and publishing again updates the same link.');
  hero.append(el('div',{class:'addbar'},sbtn('New program',()=>startProgram(JSON.parse(JSON.stringify(DEFAULT))).then(()=>toast('New program started from the sample. Replace the sample details with yours.')),{icon:'plus',cls:'gold'}),
    sbtn('Import a program file',()=>$('#sImportFile').click(),{icon:'ul'})));
  w.append(hero,accountCard());
  const lc=card('My programs');const list=el('div',{class:'plist'});lc.append(list);w.append(lc);
  const all=Object.assign({},cloudIdx);Object.values(LIB.items).forEach(it=>{all[it.id]=Object.assign({},cloudIdx[it.id]||{},it,(cloudIdx[it.id]&&(cloudIdx[it.id].updated||0)>(it.updated||0))?{updated:cloudIdx[it.id].updated,title:cloudIdx[it.id].title}:{})});
  const items=Object.values(all).sort((a,b)=>(b.updated||0)-(a.updated||0));
  items.forEach(it=>list.append(progCard(it)));
  if(!items.length)list.append(el('p',{class:'note'},ACC?'No programs yet. Press New program to start.':'No programs in this browser yet. Press New program to start, or sign in to see programs saved to your account.'));
  if(CONF.publishEndpoint)w.append(editCodeCard());
  if(CONF.publishEndpoint&&(()=>{try{return localStorage.getItem('concert-program-admin-device')}catch(e){return null}})())w.append(el('p',{class:'note',style:'text-align:center;margin:6px 0 18px'},el('a',{href:'admin.html',style:'color:#e3c27a'},'Admin page')));
  const sc=sBody.scrollTop;sBody.textContent='';sBody.append(w);sBody.scrollTop=sc;
  if(ACC&&!skipFetch){try{const j=await callCloud('list',{token:ACC.token});const fresh={};j.programs.forEach(p=>fresh[p.id]=p);
    const changed=JSON.stringify(fresh)!==JSON.stringify(cloudIdx);cloudIdx=fresh;if(changed)renderHome(true)}catch(e){if(e.status===401)renderHome(true)}}
}

/* =========== Every page at a glance (Publish tab) =========== */
let thumbGen=0;
const srcOf=pg=>pg.type==='classlist'?pg.src:pg.type==='cover'||pg.type==='back'?pg.type:pg;
function editPage(pg){if(pg.type!=='endp')lenGo({src:srcOf(pg)})}
function thumbsCard(){
  const c=card('Every page','A quick look at the whole program, with anything to check marked. Tap a page to edit it.');
  const box=el('div',{class:'thumbs'}),PL=pageList(),F=FONTS[CP.cfg.font]||FONTS.classic,g=++thumbGen;
  box.style.cssText=`--display:${F.display};--body:${F.body};--dscale:${F.scale}`;
  c.append(box);slots.push({thumbs:true,n:box});
  let i=0;
  const step=()=>{   // a few pages at a time, so the tab opens at once even for a long program
    if(g!==thumbGen||!box.isConnected)return;
    const t0=performance.now();
    while(i<PL.length&&performance.now()-t0<12){
      const j=i++,pg=PL[j],f=el('div',{class:'face front'}),v=el('div',{class:'thv'},f);f.innerHTML=renderPage(pg,j);v.inert=true;
      const lab=j===0?'Cover':pg.type==='back'?'Back cover':pg.type==='endp'?'End page':'Page '+j;
      const b=el('button',{type:'button',class:'th','aria-label':lab+(pg.type==='endp'?'':'. Edit this page')},v,el('span',{class:'thn'},lab),el('span',{class:'thw',hidden:''}));
      b._pg=pg;b.addEventListener('click',()=>editPage(pg));box.append(b);fitIn(v);
    }
    if(i<PL.length)setTimeout(step,0);else if(lenIssues&&lenFor===CP.cfg)paintThumbs(box,lenIssues);
  };
  setTimeout(step,0);
  return c;
}
function paintThumbs(box,I){
  box.querySelectorAll('.th').forEach(b=>{const s=srcOf(b._pg),mine=I.filter(i=>i.src===s),bad=mine.some(i=>i.level==='bad'),w=b.querySelector('.thw');
    b.classList.toggle('warn',!!mine.length&&!bad);b.classList.toggle('bad',bad);w.hidden=!mine.length;w.textContent=bad?'Does not fit':'Small text'});
}

/* =========== Print or save as PDF =========== */
/* Pages are laid out at their printed size (5 by 7 inches, two to a letter sheet turned sideways), fitted, then printed.
   "Booklet" puts them in folding order: print on both sides, flip on the short edge, stack and fold in half. */
let printOpts={mode:'spreads',notes:true};
function printPageNode(pg,j,PL){
  if(!pg)return el('div',{class:'pp'});
  const f=el('div',{class:'face front'});f.innerHTML=renderPage(pg,j);
  if(printOpts.notes)f.querySelectorAll('li[data-note]').forEach(li=>{const[a,b]=li.dataset.note.split(':').map(Number),it=PL[a]&&PL[a].items&&PL[a].items[b];
    if(it&&it.note)li.append(el('div',{class:'pnote'},it.note))});
  return el('div',{class:'pp'},f);
}
function printSheets(PL){
  const N=PL.length,sheets=[];
  if(printOpts.mode==='booklet'){
    const P=PL.slice();while(P.length%4)P.splice(P.length-1,0,null);   // blank pages go just before the back cover
    const M=P.length,idx=pg=>pg?PL.indexOf(pg):-1;
    for(let k=0;k<M/4;k++){sheets.push([P[M-1-2*k],P[2*k]],[P[2*k+1],P[M-2-2*k]])}
    return sheets.map(s=>s.map(pg=>printPageNode(pg,idx(pg),PL)));
  }
  sheets.push([null,PL[0]]);                                  // like the flipbook: the cover on its own, then facing pages
  for(let i=1;i<N-1;i+=2)sheets.push([PL[i],i+1<N-1?PL[i+1]:null]);
  sheets.push([PL[N-1],null]);
  return sheets.map(s=>s.map(pg=>printPageNode(pg,pg?PL.indexOf(pg):-1,PL)));
}
async function runPrint(sheets,size,cls){
  document.querySelectorAll('#printRoot,#printPage').forEach(n=>n.remove());
  const F=FONTS[CP.cfg.font]||FONTS.classic,root=el('div',{id:'printRoot',class:cls||''});
  root.style.cssText=`--display:${F.display};--body:${F.body};--dscale:${F.scale};--pw:480px`;
  sheets.forEach(s=>root.append(el('div',{class:'psheet'},...s)));
  document.body.append(root);
  const st=el('style',{id:'printPage'});st.textContent=`@page{size:${size};margin:0}`;document.head.append(st);
  fitIn(root);
  /* wait for cover pictures, so they are on the paper (at most a few seconds) */
  const urls=[...new Set([...root.querySelectorAll('[style*="url("]')].flatMap(n=>[...n.getAttribute('style').matchAll(/url\('([^']+)'\)/g)].map(m=>m[1])))].filter(u=>!/covers\/(t|m)\//.test(u));
  await Promise.race([Promise.all(urls.map(u=>new Promise(r=>{const im=new Image();im.onload=im.onerror=r;im.src=u}))),new Promise(r=>setTimeout(r,5000))]);
  await (document.fonts?document.fonts.ready:Promise.resolve());
  const done=()=>{document.body.classList.remove('printing');root.remove();st.remove();window.removeEventListener('afterprint',done)};
  window.addEventListener('afterprint',done);document.body.classList.add('printing');
  window.print();
  setTimeout(()=>{if(!matchMedia('print').matches&&document.body.classList.contains('printing')&&!/iPhone|iPad|Android/i.test(navigator.userAgent))done()},1500);   // browsers that never send afterprint
}
function printCard(){
  const c=card('Print or save as PDF','For families who want paper, or to send a file to the school print shop. In the print window, choose “Save as PDF” to make a file.');
  const note=el('p',{class:'note'});
  const sayHow=()=>{note.textContent=printOpts.mode==='booklet'?'Print on both sides of letter paper, flipping on the short edge. Stack the sheets, then fold them in half to make a booklet.':'Two pages to each letter sheet turned sideways, in reading order, like the open flipbook.'};sayHow();
  c.append(fChips('Layout',{spreads:'Pages in order',booklet:'Folded booklet'},()=>printOpts.mode,v=>{printOpts.mode=v;sayHow()}),
    fCheck('Print program notes under each piece',()=>printOpts.notes,v=>{printOpts.notes=v},'On paper, nothing can be tapped open, so the notes print with the pieces. Pages get fuller.'),
    note,el('div',{class:'addbar'},sbtn('Print or save as PDF',()=>runPrint(printSheets(pageList()),'11in 8.5in').catch(()=>toast('Printing could not start.')),{icon:'dl',cls:'gold'})));
  return c;
}
/* Poster: one 8 x 10 inch picture (300 dots per inch) made from the program: the cover art, the title and date,
   and a big QR code. The same picture is shown, printed and saved, so what you see is what you get. */
const PW=2400,PH=3000,DPI=300;
function wrapText(x,text,maxW,lines){const words=String(text||'').split(/\s+/).filter(Boolean),out=[];let cur='';
  words.forEach(w=>{const t=cur?cur+' '+w:w;if(cur&&x.measureText(t).width>maxW){out.push(cur);cur=w}else cur=t});if(cur)out.push(cur);
  return out.length<=lines&&out.every(l=>x.measureText(l).width<=maxW)?out:null}
function fitText(x,text,font,size,min,maxW,lines){for(let s=size;s>=min;s-=4){x.font=font(s);const r=wrapText(x,text,maxW,lines);if(r)return{s,lines:r}}
  x.font=font(min);return{s:min,lines:wrapText(x,text,maxW,99)||[text]}}
const posterImg=src=>new Promise((res,rej)=>{const im=new Image();im.onload=()=>res(im);im.onerror=rej;im.src=src});
function rrect(x,X,Y,W,H,r){x.beginPath();x.moveTo(X+r,Y);x.arcTo(X+W,Y,X+W,Y+H,r);x.arcTo(X+W,Y+H,X,Y+H,r);x.arcTo(X,Y+H,X,Y,r);x.arcTo(X,Y,X+W,Y,r);x.closePath()}
async function posterCanvas(url){
  const cfg=CP.cfg,S=cfg.show,F=FONTS[cfg.font]||FONTS.classic,css=getComputedStyle(document.documentElement);
  const cover=(css.getPropertyValue('--cover')||'#13304f').trim(),accent=(css.getPropertyValue('--accent')||cover).trim();
  const a=coverById(cfg.coverArt),art=a?await posterImg(a.src||'covers/'+a.id+'.jpg').catch(()=>null):null;
  const qr=await drawQR(url,1200);
  const D=s=>`500 ${Math.round(s*F.scale)}px ${F.display}`,B=(s,w)=>`${w||400} ${s}px ${F.body}`,BI=s=>`italic 400 ${s}px ${F.body}`;
  if(document.fonts){try{await Promise.all([document.fonts.load(D(100)),document.fonts.load(B(60)),document.fonts.load(B(60,600)),document.fonts.load(BI(60))])}catch(e){}}
  const cv=document.createElement('canvas');cv.width=PW;cv.height=PH;const x=cv.getContext('2d');
  x.fillStyle='#fff';x.fillRect(0,0,PW,PH);
  x.fillStyle=cover;x.globalAlpha=.07;x.fillRect(0,0,PW,PH);x.globalAlpha=1;
  const bw=36;x.lineWidth=bw;x.strokeStyle=cover;x.strokeRect(bw/2+60,bw/2+60,PW-bw-120,PH-bw-120);   // border, inside a white edge for printers that cannot print to the edge
  const M=170;let top=M+20;
  /* the cover, small, with the title and date beside it */
  const cw=art?860:0,ch=art?Math.round(cw*1.4):0,tx=art?M+cw+110:M,tw=PW-M-tx;
  if(art){x.save();x.shadowColor='rgba(0,0,0,.3)';x.shadowBlur=40;x.shadowOffsetY=14;rrect(x,M,top,cw,ch,14);x.fillStyle='#ddd';x.fill();x.restore();
    x.save();rrect(x,M,top,cw,ch,14);x.clip();const r=Math.max(cw/art.width,ch/art.height),w=art.width*r,h=art.height*r;x.drawImage(art,M+(cw-w)/2,top+(ch-h)/2,w,h);x.restore()}
  const block=[];
  if(S.ensemble){const ef=fitText(x,S.ensemble.toUpperCase(),s=>B(s,600),58,36,tw-6*S.ensemble.length,2);block.push({font:B(ef.s,600),color:accent,lines:ef.lines,lh:Math.round(ef.s*1.3),sp:1})}
  const T=fitText(x,S.title||'Concert Program',D,210,110,tw,3);block.push({font:D(T.s),color:cover,lines:T.lines,lh:Math.round(T.s*F.scale*1.08),gap:30});
  if(S.subtitle){const t=fitText(x,S.subtitle,BI,66,46,tw,3);block.push({font:BI(t.s),color:'#333',lines:t.lines,lh:Math.round(t.s*1.3),gap:30})}
  const when=[whenLine(S),S.venue].filter(Boolean);
  when.forEach((w,i)=>{const t=fitText(x,w,s=>B(s,600),64,44,tw,2);block.push({font:B(t.s,600),color:'#222',lines:t.lines,lh:Math.round(t.s*1.3),gap:i?6:44})});
  if(S.dirName){const dn=[S.dirHonor,S.dirName].filter(Boolean).join(' ')+(S.dirRole?', '+S.dirRole:'');const t=fitText(x,dn,BI,58,42,tw,2);block.push({font:BI(t.s),color:'#333',lines:t.lines,lh:Math.round(t.s*1.3),gap:40})}
  const bh=block.reduce((s,b)=>s+(b.gap||0)+b.lines.length*b.lh,0),areaH=art?ch:bh;
  let y=top+Math.max(0,(areaH-bh)/2);x.textBaseline='top';x.textAlign=art?'left':'center';const ax=art?tx:PW/2;
  block.forEach(b=>{y+=b.gap||0;x.font=b.font;x.fillStyle=b.color;if('letterSpacing'in x)x.letterSpacing=b.sp?'6px':'0px';
    b.lines.forEach(l=>{x.fillText(l,ax,y);y+=b.lh})});
  if('letterSpacing'in x)x.letterSpacing='0px';
  top+=Math.max(areaH,bh)+150;
  /* the call to scan, and the code */
  x.textAlign='center';const H=fitText(x,'Scan for tonight’s program',D,150,90,PW-2*M,1);x.font=D(H.s);x.fillStyle=cover;x.fillText(H.lines[0],PW/2,top);top+=Math.round(H.s*F.scale*1.15)+60;
  const note='Point your phone’s camera at the code. No app needed.',noteH=70,q=Math.min(1080,PH-M-40-noteH-60-top);
  x.fillStyle='#fff';rrect(x,(PW-q)/2-30,top-30,q+60,q+60,30);x.fill();
  x.imageSmoothingEnabled=false;x.drawImage(qr,(PW-q)/2,top,q,q);x.imageSmoothingEnabled=true;top+=q+70;
  x.font=B(56);x.fillStyle='#333';x.fillText(note,PW/2,top);
  return cv;
}

function printPoster(cv){const img=el('img',{alt:'Poster',src:cv.toDataURL('image/png')});
  return new Promise(r=>{if(img.complete)r();else img.onload=img.onerror=r}).then(()=>runPrint([[img]],'8in 10in','posterprint'))}
function savePoster(blob,name){
  const file=typeof File==='function'?new File([blob],name,{type:'image/png'}):null;
  if(file&&/iPhone|iPad|Android|Macintosh/.test(navigator.userAgent)&&'ontouchend'in document&&navigator.canShare&&navigator.canShare({files:[file]}))
    return navigator.share({files:[file]}).catch(e=>{if(!e||e.name!=='AbortError')download()});   // iPad and phones: Save Image, Save to Files, AirDrop, Print
  download();
  function download(){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);toast('Poster saved to your downloads.')}
}
function posterBlock(url,slug){
  const view=el('div',{class:'pview'}),fail=()=>toast('The poster could not be made. Check your internet connection.');
  let cv=null,blob=null;const name=(slug||'concert')+'-poster.png';
  const ready=posterCanvas(url).then(c=>{cv=c;c.setAttribute('role','img');c.setAttribute('aria-label','Poster preview');view.append(c);
    return new Promise(r=>c.toBlob(b=>{blob=b;r()},'image/png'))});
  ready.catch(()=>view.append(el('span',{class:'note',style:'padding:10px;display:block;color:#333'},'The poster could not load. Check your internet connection.')));
  const extra=typeof printSign==='function'?[sbtn('Simple QR sign instead',()=>printSign(url).catch(fail),{icon:'dl',cls:'sm'})]:[];
  return el('div',{class:'pblock'},view,el('div',{style:'display:grid;gap:10px;align-content:start;min-width:0'},
    el('span',{class:'lab'},'Poster for the lobby'),
    el('span',{class:'note'},'Made for you from your program: an 8 by 10 inch poster with a big QR code. Print it, or save it as a picture to send to the print shop or print as an 8 by 10.'),
    el('div',{class:'addbar'},sbtn('Print poster',()=>ready.then(()=>printPoster(cv)).catch(fail),{icon:'dl',cls:'gold'}),
      sbtn('Save poster',()=>{if(blob)savePoster(blob,name);else ready.then(()=>savePoster(blob,name)).catch(fail)},{icon:'dl',cls:'gold'}),...extra)));
}
async function printSign(url){
  const S=CP.cfg.show,cv=await drawQR(url,1200),img=el('img',{alt:'QR code',src:cv.toDataURL('image/png')});
  const line=whenLine(S);
  const sheet=el('div',{class:'qsign'},
    S.ensemble?el('div',{class:'qk'},S.ensemble):null,el('h1',null,S.title||'Concert Program'),
    line||S.venue?el('p',{class:'qw'},[line,S.venue].filter(Boolean).join(' · ')):null,
    el('div',{class:'qimg'},img),el('p',{class:'qs'},'Scan for tonight’s program'),el('p',{class:'qu'},url.replace(/^https?:\/\//,'')));
  await new Promise(r=>{if(img.complete)r();else img.onload=img.onerror=r});
  return runPrint([[sheet]],'8.5in 11in','qrprint');
}

function tabPublish(){
  const w=wrap(),sum=el('div',{class:'lensum',hidden:''});slots.push({summary:true,n:sum});
  w.append(el('section',{class:'card slim'},sum),shareCard(),thumbsCard(),printCard());
  const pc=card('Back up your program','Your edits are saved in this browser. Export a program file as a backup, or to move it to another computer.');
  const ta=el('textarea',{rows:5,readonly:'','aria-label':'Program data',style:'font:12px/1.4 ui-monospace,Menlo,monospace'}),full=()=>JSON.stringify(CP.cfg);
  /* An uploaded picture can be a megabyte of text: show it shortened (Copy still copies everything). */
  ta.value=CP.cfg.customArt&&CP.cfg.customArt.src?JSON.stringify(CP.cfg,(k,v)=>k==='src'&&typeof v==='string'&&v.startsWith('data:')?v.slice(0,64)+'…':v):full();
  pc.append(el('div',{class:'addbar'},sbtn('Export program file',exportFile,{icon:'dl',cls:'gold'}),sbtn('Copy program data',()=>{let p;try{p=navigator.clipboard.writeText(full())}catch(e){p=Promise.reject()}p.then(()=>toast('Copied.')).catch(()=>{ta.value=full();ta.select();toast('Select the text and copy it.')})},{icon:'copy'})),ta);
  w.append(pc);
  const ic=card('Open a saved program','Load a program file you exported earlier, or paste program data.');
  const imp=el('textarea',{rows:4,placeholder:'Paste program data here','aria-label':'Paste program data'});
  ic.append(el('div',{class:'addbar'},sbtn('Choose program file',()=>$('#sImportFile').click(),{icon:'ul'})),imp,el('div',null,sbtn('Load pasted data',()=>importText(imp.value),{cls:'sm'})));
  w.append(ic);
  const rc=card('Start over');
  rc.append(el('div',null,sbtn('Reset to the sample program',()=>confirmTwice('reset','Tap again to replace everything with the sample program.',()=>{CP.cfg=normalize(DEFAULT);pending=null;applyTheme();FX.configure(CP.cfg.anim);commit(true);toast('Sample program restored.')}),{cls:'danger'})));
  w.append(rc);
  return w;
}

const TABS=[['event','1. Event & Cover',tabEvent],['note','2. Director’s Note',tabNote],['rep','3. Repertoire & Ensembles',tabRep],['class','4. Class Lists & Instruments',tabClass],
  ['ack','5. Acknowledgments & Events',tabAck],['look','6. Look & Animation',tabLook],['order','7. Page Order',tabOrder],['publish','8. Publish',tabPublish]];
function renderEditor(){
  if(homeMode)return renderHome(true);
  if(themeDirty&&tab==='event'){themeDirty=false;applyTheme()}
  sTabs.textContent='';
  TABS.forEach(([k,l])=>{const b=el('button',{type:'button',role:'tab','aria-selected':tab===k},l);b.addEventListener('click',()=>{if(tab!==k){tab=k;renderEditor();sBody.scrollTop=0}});sTabs.append(b)});
  previewFn=null;slots=[];
  const sc=sBody.scrollTop;sBody.textContent='';sBody.append(TABS.find(t=>t[0]===tab)[2]());sBody.scrollTop=sc;
  if(lenIssues&&lenFor===CP.cfg)paintLen();schedLen(30);   // last check's warnings at once, then a fresh check
  const cur=sTabs.querySelector('[aria-selected="true"]');if(cur&&cur.scrollIntoView)cur.scrollIntoView({block:'nearest',inline:'nearest'});
  if(newObj){newObj=null;const x=sBody.querySelector('[data-new]');if(x){x.scrollIntoView({block:'center'});x.focus({preventScroll:true})}}
}
function openEditor(){FX.pause(true);editDirty=touched=false;studio.classList.add('open');app.inert=true;document.body.classList.add('editing');setSaved(true);renderEditor();setTimeout(()=>{const b=sTabs.querySelector('[aria-selected="true"]');b&&b.focus({preventScroll:true})},60)}
function closeEditor(){
  studio.classList.remove('open');app.inert=false;document.body.classList.remove('editing');
  clearTimeout(t1);t1=0;clearTimeout(t2);t2=0;
  if(touched||bookDirty)saveDraft();cloudSave();
  if(editDirty||bookDirty||!CP.leaves.length)rebuild();else if(themeDirty)applyTheme();
  if((themeDirty||editDirty)&&CP.cfg.anim.mix==='theme')FX.configure(CP.cfg.anim);   // re-read the theme colors (applied when FX resumes)
  editDirty=touched=themeDirty=false;
  FX.pause(false);   // after the theme is applied: 'Match my theme' effects read its colors
  let i=-1;if(lastEdit==='cover')i=0;else if(lastEdit)i=CP.P.findIndex(x=>x===lastEdit||x.src===lastEdit);
  if(i>=0)goPage(i,true);
  $('#btnEdit').focus({preventScroll:true});
}
$('#sHome').addEventListener('click',openHome);
$('#sPreview').addEventListener('click',closeEditor);
$('#sExport').addEventListener('click',exportFile);
$('#sImport').addEventListener('click',()=>$('#sImportFile').click());
$('#sImportFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(f)importText(await f.text())});
studio.addEventListener('keydown',e=>{if(e.key==='Escape'&&!homeMode&&!e.target.closest('input,textarea,select'))closeEditor()});


/* Runs once when a teacher's page opens. A program opened by its link may be only in the account. */
async function prepare(){
  if(CP.CUR&&!LIB.items[CP.CUR]){
    if(ACC){try{const j=await callCloud('load',{token:ACC.token,id:CP.CUR});store.set(PKEY(CP.CUR),j.program);LIB.items[CP.CUR]=Object.assign({id:CP.CUR},j.meta||{},{cloud:true});saveLib();CP.cfg=normalize(j.program)}catch(e){CP.CUR=''}}
    else CP.CUR='';
  }
  else if(CP.CUR&&ACC)await Promise.race([pullNewer(true),new Promise(r=>setTimeout(r,4000))]);   // a newer copy from another device
  if(CONF.publishEndpoint)fetch(CONF.publishEndpoint.replace(/\/+$/,'')+'/status').then(r=>r.json()).then(j=>{ACCOUNTS=!!j.accounts;if(homeMode)renderHome()}).catch(()=>{});
}
return{isOpen:studioOpen,openHome,openEditor,closeEditor,prepare};
};
window.ConcertStudio.build='2d5d60be11';
