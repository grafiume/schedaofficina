'use strict';
/* Schedaofficina definitivo — stesso database e stessi login del programma
   precedente. Logica recuperata dal programma vero (records, quotes,
   quote_items, photos, storage photos, ingresso3/4, Fase 2 in quotes.notes)
   con le correzioni approvate da Graziano. */
const sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const up = s => String(s ?? '').trim().toUpperCase();
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const today = () => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const fmtDate = v => { if(!v) return ''; const s=String(v).slice(0,10); const m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : s; };
const money = v => (v===null||v===undefined||v==='') ? '' : Number(v).toLocaleString('it-IT',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
const parseMoney = v => { if(v===null||v===undefined) return null; let s=String(v).trim().replace(/\s/g,'').replace(/[^\d,.-]/g,''); if(!s) return null; if(s.includes('.')&&s.includes(',')) s=s.replace(/\./g,'').replace(',','.'); else if(!s.includes(',')&&/^\d{1,3}(\.\d{3})+$/.test(s)) s=s.replace(/\./g,''); else s=s.replace(',','.'); const n=Number(s); return Number.isFinite(n)?n:null; };
const fmtEuro0 = v => { const n = Number(v); return Number.isFinite(n) ? '€ ' + Math.round(n).toLocaleString('it-IT') : ''; };
const pvFmt = v => { const n = parseMoney(v); return n===null ? '' : fmtEuro0(n); };
const parseNum = v => { if(v===null||v===undefined||String(v).trim()==='') return null; const n=Number(String(v).trim().replace(',','.')); return Number.isFinite(n)?n:NaN; };
const STATI = ['In attesa','In lavorazione','Completata'];
const statoClass = s => s==='Completata'?'completata':(s==='In attesa'?'attesa':'lavorazione');
const FASI = [
 ['05','SMONTAGGIO COMPLETO DEL MOTORE SISTEMATICO'],
 ['29','LAVAGGIO COMPONENTI E TRATTAMENTO TERMICO AVVOLGIMENTI'],
 ['06','VERIFICHE MECCANICHE ALBERI E ALLOGGIAMENTO CUSCINETTI E VERIFICHE ELETTRICHE AVVOLGIMENTI'],
 ['07','TORNITURA SMICATURA ED EQUILIBRATURA ROTORE'],
 ['22','SOSTITUZIONE COLLETTORE CON RECUPERO AVVOLGIMENTO'],
 ['01','AVVOLGIMENTO INDOTTO CON RECUPERO COLLETTORE'],
 ['01C','AVVOLGIMENTO INDOTTO CON SOSTITUZIONE COLLETTORE'],
 ['08','ISOLAMENTO STATORE'],
 ['02','AVVOLGIMENTO STATORE'],
 ['31','LAVORAZIONI MECCANICHE ALBERO'],
 ['32','LAVORAZIONI MECCANICHE FLANGE'],
 ['19','SOSTITUZIONE SPAZZOLE'],
 ['20','SOSTITUZIONE MOLLE PREMISPAZZOLE'],
 ['21','SOSTITUZIONE CUSCINETTI'],
 ['23','SOSTITUZIONE TENUTA MECCANICA'],
 ['26','SOSTITUZIONE GUARNIZIONI PARAOLIO'],
 ['30','MONTAGGIO COLLAUDO E VERNICIATURA'],
 ['16','RICAMBI VARI'],
];
const REC_FIELDS = 'id,cliente,telefono,email,descrizione,modello,dataApertura,dataArrivo,dataAccettazione,dataScadenza,dataChiusura,statoPratica,cassetto,cassetto_storico,docTrasporto,note,importoConcordato,battCollettore,lunghezzaAsse,lunghezzaPacco,larghezzaPacco,punta,numPunte,image_url,created_at';

let session = null;
let records = [];
let quotesByRecord = new Map();
let photoCache = new Map();
let view = { name:'home', filter:'', page:1 };
let searchState = { q:'', cassetto:'', note:'', tech:{}, applied:false, page:1 };
let unlocked = sessionStorage.getItem('ELIP_UNLOCKED') === '1';

function saveView(){ try{ sessionStorage.setItem('ELIP_VIEW', JSON.stringify({view, searchState})); }catch(e){} }
function restoreView(){ try{ const s=JSON.parse(sessionStorage.getItem('ELIP_VIEW')||'null'); if(s){ view=s.view||view; searchState=s.searchState||searchState; } }catch(e){} }

async function loadData(){
  const [rec, quo] = await Promise.all([
    sb.from('records').select(REC_FIELDS).order('dataApertura',{ascending:false}).range(0,9999),
    sb.from('quotes').select('id,record_id,status,sent_at,accepted_at,notes,subtotal_ex_vat,grand_total,progress_percent,created_at').order('created_at',{ascending:false}).range(0,9999),
  ]);
  if(rec.error) throw rec.error;
  records = rec.data || [];
  quotesByRecord = new Map();
  for(const q of (quo.data||[])){
    if(!quotesByRecord.has(q.record_id)) quotesByRecord.set(q.record_id, []);
    quotesByRecord.get(q.record_id).push(q);
  }
}
const recById = id => records.find(r => String(r.id)===String(id));
function phaseBlock(recordId){
  for(const q of (quotesByRecord.get(recordId)||[])){
    const rows = parsePhase2(q.notes);
    if(rows) return { quote:q, rows };
  }
  return null;
}
function parsePhase2(notes){
  if(!notes) return null;
  const m = String(notes).match(/<!--ELIP_PHASE2_JSON_START-->([\s\S]*?)<!--ELIP_PHASE2_JSON_END-->/);
  if(!m) return null;
  try{
    const obj = JSON.parse(decodeURIComponent(escape(atob(m[1].trim()))));
    const saved = Array.isArray(obj.rows) ? obj.rows : [];
    return FASI.map(([code,description],i)=>{
      const s = saved.find(r=>String(r.code)===code) || {};
      return { code, description, position:i, checked:!!s.checked,
        ore:s.ore??'', addetto:s.addetto??'', dataEntrata:s.dataEntrata??'',
        dataUscita:s.dataUscita??'', prezzo:s.prezzo??'', testo:s.testo??'' };
    });
  }catch(e){ return null; }
}
function phase2Notes(existingNotes, rows){
  const payload = btoa(unescape(encodeURIComponent(JSON.stringify({rows, savedAt:new Date().toISOString()}))));
  const block = `<!--ELIP_PHASE2_JSON_START-->${payload}<!--ELIP_PHASE2_JSON_END-->`;
  const base = String(existingNotes||'').replace(/<!--ELIP_PHASE2_JSON_START-->[\s\S]*?<!--ELIP_PHASE2_JSON_END-->/,'').trim();
  return base ? base+'\n'+block : block;
}
const phaseTotal = rows => rows.filter(r=>r.checked).reduce((a,r)=>a+(parseMoney(r.prezzo)||0),0);
const hasPreventivo = id => { const b=phaseBlock(id); return !!(b && b.rows.some(r=>r.checked)); };
function importoOf(r){
  const b = phaseBlock(r.id);
  if(b && b.rows.some(x=>x.checked)) return phaseTotal(b.rows);
  return (r.importoConcordato===null||r.importoConcordato===undefined) ? null : Number(r.importoConcordato);
}
const hasP = r => importoOf(r) !== null;

/* ---------- banca dati clienti TeamSystem (sola lettura) ---------- */
let clientiTs=null;
async function loadClientiTs(){
  if(clientiTs) return clientiTs;
  clientiTs=[];
  try{
    let from=0;
    for(;;){
      const {data,error}=await sb.from('clienti_ts').select('codice,ragione_sociale,telefono,comune').order('ragione_sociale').range(from,from+999);
      if(error) break;
      clientiTs.push(...(data||[]));
      if(!data || data.length<1000) break;
      from+=1000;
    }
  }catch(e){}
  return clientiTs;
}
const normKey = s => norm(s).replace(/[^a-z0-9]/g,'');
function bindClienteSuggest(){
  const inp=$('#f_cliente'), box=$('#clienteSuggest'), tel=$('#f_telefono'), call=$('#f_chiama');
  if(!inp || !box) return;
  loadClientiTs();
  const updCall=()=>{
    if(!call || !tel) return;
    const num=String(tel.value||'').replace(/[^\d+]/g,'');
    if(num.length>=5){ call.href='tel:'+num; call.hidden=false; } else call.hidden=true;
  };
  if(tel) tel.addEventListener('input',updCall);
  updCall();
  const hide=()=>{ box.hidden=true; box.innerHTML=''; };
  inp.addEventListener('input',()=>{
    const q=normKey(inp.value);
    if(q.length<2 || !clientiTs || !clientiTs.length){ hide(); return; }
    const toks=norm(inp.value).split(/\s+/).filter(t=>t.length>=2);
    const scored=[];
    for(const c of clientiTs){
      const k=normKey(c.ragione_sociale);
      const words=norm(c.ragione_sociale).split(/[^a-z0-9]+/).filter(Boolean);
      let sc=-1;
      if(k===q) sc=0;
      else if(k.startsWith(q)) sc=1;
      else if(words.some(w=>w===q)) sc=2;
      else if(words.some(w=>w.startsWith(q))) sc=3;
      else if(k.includes(q)) sc=4;
      else if(toks.length>1 && toks.every(t=>norm(c.ragione_sociale).includes(t))) sc=5;
      if(sc>=0) scored.push([sc,c]);
    }
    scored.sort((a,b)=>a[0]-b[0] || String(a[1].ragione_sociale).localeCompare(String(b[1].ragione_sociale)));
    const hits=scored.slice(0,8).map(x=>x[1]);
    if(!hits.length){ hide(); return; }
    box.innerHTML=hits.map((c,i)=>`<div class="suggestItem" data-sug="${i}"><b>${esc(up(String(c.ragione_sociale).trim()))}</b><span>${esc(up(c.comune||''))}${c.telefono?' · '+esc(c.telefono):''}</span></div>`).join('');
    box.hidden=false;
    box.querySelectorAll('[data-sug]').forEach(el=>el.addEventListener('mousedown',ev=>{
      ev.preventDefault();
      const c=hits[Number(el.dataset.sug)];
      inp.value=up(String(c.ragione_sociale).trim());
      if(c.telefono && tel){ tel.value=c.telefono; updCall(); }
      hide();
    }));
  });
  inp.addEventListener('blur',()=>setTimeout(hide,150));
}

/* ---------- foto ---------- */
function publicUrl(path){ return sb.storage.from('photos').getPublicUrl(path).data.publicUrl; }
async function listPhotos(record){
  if(photoCache.has(record.id)) return photoCache.get(record.id);
  const found = [];
  const seen = new Set();
  const add = (path,url) => { if(path && !seen.has(path)){ seen.add(path); found.push({path,url:url||publicUrl(path)}); } };
  if(record.image_url){
    const m = String(record.image_url).match(/\/photos\/(.+)$/);
    add(m?decodeURIComponent(m[1]):record.image_url, record.image_url);
  }
  for(const prefix of [`records/${record.id}`, `${record.id}`]){
    try{
      const { data } = await sb.storage.from('photos').list(prefix,{limit:200,sortBy:{column:'name',order:'asc'}});
      for(const f of (data||[])) if(f.name && !f.name.endsWith('/')) add(`${prefix}/${f.name}`);
    }catch(e){}
  }
  try{
    const { data } = await sb.from('photos').select('path,created_at').eq('record_id',String(record.id)).order('created_at');
    for(const p of (data||[])) if(p.path) add(p.path);
  }catch(e){}
  // foto in primo piano per prima
  if(record.image_url){
    const i = found.findIndex(f=>f.url===record.image_url);
    if(i>0){ const [f]=found.splice(i,1); found.unshift(f); }
  }
  photoCache.set(record.id, found);
  return found;
}
function thumbHtml(r){
  if(r.image_url) return `<img class="thumb" loading="lazy" src="${esc(r.image_url)}" data-photo="${esc(r.id)}" alt="">`;
  return `<div class="thumbBlank" data-thumb="${esc(r.id)}"></div>`;
}
async function hydrateThumbs(root){
  for(const el of $$('[data-thumb]', root)){
    const r = recById(el.dataset.thumb); if(!r) continue;
    const photos = await listPhotos(r);
    if(photos.length && el.isConnected){
      const img=document.createElement('img');
      img.className='thumb'; img.loading='lazy'; img.src=photos[0].url; img.alt='';
      img.dataset.photo=r.id; el.replaceWith(img); bindPhotoClicks(root);
    }
  }
}
function bindPhotoClicks(root){
  for(const img of $$('img[data-photo]', root)){
    if(img.dataset.bound) continue; img.dataset.bound='1';
    img.addEventListener('click', async ev=>{
      ev.stopPropagation();
      const r = recById(img.dataset.photo);
      const photos = r ? await listPhotos(r) : [];
      const urls = photos.length ? photos.map(p=>p.url) : [img.src];
      const idx = Math.max(0, urls.indexOf(img.src));
      openViewer(urls[idx], false, urls, idx);
    });
  }
}
/* viewer centrale, doppio clic/tocco pagina intera, zoom con controlli sempre sopra */
let viewerScale=1, viewerX=0, viewerY=0;
const viewerPointers=new Map();
let viewerPinchDist=0, viewerPinchScale=1, viewerLastMid=null;
let viewerDownAt=0, viewerDownX=0, viewerDownY=0, viewerMoved=false;
let viewerLastTapAt=0, viewerLastToggleAt=0;
let viewerPhotos=[], viewerIndex=0;
function updateViewerNav(){
  const multi=viewerPhotos.length>1;
  $('#viewerPrev').classList.toggle('show',multi);
  $('#viewerNext').classList.toggle('show',multi);
  const c=$('#viewerCount');
  c.classList.toggle('show',multi);
  c.textContent=multi ? (viewerIndex+1)+'/'+viewerPhotos.length : '';
}
function showViewerPhoto(i){
  if(!viewerPhotos.length) return;
  viewerIndex=((i%viewerPhotos.length)+viewerPhotos.length)%viewerPhotos.length;
  const img=$('#viewerImg');
  img.onload=()=>fitViewerStage();
  img.src=viewerPhotos[viewerIndex];
  updateViewerNav();
  fitViewerStage();
  resetViewerTransform();
}
function viewerStep(d){ if(viewerPhotos.length>1) showViewerPhoto(viewerIndex+d); }
function applyViewerTransform(){
  const stage=$('#viewerStage'), img=$('#viewerImg');
  if(!stage || !img) return;
  if(viewerScale<=1){ viewerX=0; viewerY=0; }
  else{
    const maxX=Math.max(0,(img.offsetWidth*viewerScale-stage.clientWidth)/2);
    const maxY=Math.max(0,(img.offsetHeight*viewerScale-stage.clientHeight)/2);
    viewerX=Math.max(-maxX,Math.min(maxX,viewerX));
    viewerY=Math.max(-maxY,Math.min(maxY,viewerY));
  }
  img.style.transform=`translate(${viewerX}px,${viewerY}px) scale(${viewerScale})`;
}
function resetViewerTransform(){ viewerScale=1; viewerX=0; viewerY=0; applyViewerTransform(); }
function setViewerScale(next){
  viewerScale=Math.max(0.5,Math.min(4,next));
  applyViewerTransform();
}
function fitViewerStage(){
  const v=$('#viewer'), stage=$('#viewerStage'), img=$('#viewerImg');
  if(!v || !stage || !img || v.classList.contains('full')) return;
  const box=stage.parentElement;
  const width=box ? box.clientWidth : stage.clientWidth;
  const ratio=(img.naturalWidth && img.naturalHeight) ? img.naturalWidth/img.naturalHeight : 4/3;
  const height=Math.max(260,Math.min(window.innerHeight*0.92,width/ratio));
  stage.style.height=height+'px';
  applyViewerTransform();
}
function openViewer(url, full=false, urls=null, index=0){
  const v=$('#viewer');
  viewerPhotos=(urls && urls.length) ? urls.slice() : [url];
  viewerIndex=Math.max(0,Math.min(index||0,viewerPhotos.length-1));
  v.classList.toggle('full', !!full);
  v.classList.add('open');
  showViewerPhoto(viewerIndex);
}
function closeViewer(){
  $('#viewer').classList.remove('open','full');
  viewerPointers.clear();
  resetViewerTransform();
}
function toggleViewerFull(){
  const now=Date.now();
  if(now-viewerLastToggleAt<400) return;
  viewerLastToggleAt=now;
  $('#viewer').classList.toggle('full');
  fitViewerStage();
  resetViewerTransform();
}
window.addEventListener('resize',()=>{ if($('#viewer').classList.contains('open')) fitViewerStage(); });
function bindPreviewViewer(img, urls=null, index=0){
  if(!img) return;
  img.onclick=ev=>{ ev.stopPropagation(); openViewer(img.src,false,urls,index); };
  img.ondblclick=ev=>{ ev.stopPropagation(); openViewer(img.src,true,urls,index); };
}
const sideEl=document.querySelector('.sidebar'), menuTabEl=$('#menuTab'), menuEdgeEl=$('#menuEdge');
if(sideEl && menuTabEl){
  let menuTimer=null;
  const openMenu=()=>{ clearTimeout(menuTimer); sideEl.classList.add('open'); };
  const closeMenuDelayed=()=>{ clearTimeout(menuTimer); menuTimer=setTimeout(()=>sideEl.classList.remove('open'),250); };
  menuTabEl.addEventListener('pointerenter',e=>{ if(e.pointerType==='mouse') openMenu(); });
  if(menuEdgeEl) menuEdgeEl.addEventListener('pointerenter',e=>{ if(e.pointerType==='mouse') openMenu(); });
  sideEl.addEventListener('pointerenter',e=>{ if(e.pointerType==='mouse') openMenu(); });
  sideEl.addEventListener('pointerleave',e=>{ if(e.pointerType==='mouse') closeMenuDelayed(); });
  menuTabEl.addEventListener('pointerleave',e=>{ if(e.pointerType==='mouse') closeMenuDelayed(); });
  let lastPointer='mouse';
  menuTabEl.addEventListener('pointerdown',e=>{ lastPointer=e.pointerType; });
  menuTabEl.addEventListener('click',()=>{ if(lastPointer!=='mouse') sideEl.classList.toggle('open'); });
  sideEl.querySelectorAll('.navBtn').forEach(b=>b.addEventListener('click',()=>sideEl.classList.remove('open')));
}
$('#viewerClose').onclick=ev=>{ ev.stopPropagation(); closeViewer(); };
$('#viewerPlus').onclick=ev=>{ ev.stopPropagation(); setViewerScale(viewerScale+0.25); };
$('#viewerMinus').onclick=ev=>{ ev.stopPropagation(); setViewerScale(viewerScale-0.25); };
$('#viewerPrev').onclick=ev=>{ ev.stopPropagation(); viewerStep(-1); };
$('#viewerNext').onclick=ev=>{ ev.stopPropagation(); viewerStep(1); };
for(const id of ['#viewerClose','#viewerPlus','#viewerMinus','#viewerPrev','#viewerNext']){
  $(id).addEventListener('pointerdown',ev=>ev.stopPropagation());
}
document.addEventListener('keydown',ev=>{
  if(!$('#viewer').classList.contains('open')) return;
  if(ev.key==='ArrowLeft'){ ev.preventDefault(); viewerStep(-1); }
  else if(ev.key==='ArrowRight'){ ev.preventDefault(); viewerStep(1); }
  else if(ev.key==='Escape'){ ev.preventDefault(); closeViewer(); }
});
$('#viewer').addEventListener('click',e=>{ if(e.target.id==='viewer') closeViewer(); });
$('#viewerStage').addEventListener('dblclick',ev=>{ ev.preventDefault(); toggleViewerFull(); });
$('#viewerStage').addEventListener('wheel',ev=>{
  ev.preventDefault();
  setViewerScale(viewerScale+(ev.deltaY<0?0.2:-0.2));
},{passive:false});
$('#viewerImg').addEventListener('dragstart',ev=>ev.preventDefault());
$('#viewerStage').addEventListener('pointerdown',ev=>{
  ev.preventDefault();
  const stage=$('#viewerStage');
  stage.setPointerCapture(ev.pointerId);
  viewerPointers.set(ev.pointerId,{x:ev.clientX,y:ev.clientY});
  if(viewerPointers.size===1){
    viewerDownAt=Date.now(); viewerDownX=ev.clientX; viewerDownY=ev.clientY; viewerMoved=false;
  }
  if(viewerPointers.size===2){
    const p=[...viewerPointers.values()];
    viewerPinchDist=Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y);
    viewerPinchScale=viewerScale;
    viewerLastMid={x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2};
    viewerMoved=true;
  }
});
$('#viewerStage').addEventListener('pointermove',ev=>{
  if(!viewerPointers.has(ev.pointerId)) return;
  ev.preventDefault();
  const prev=viewerPointers.get(ev.pointerId);
  viewerPointers.set(ev.pointerId,{x:ev.clientX,y:ev.clientY});
  if(Math.hypot(ev.clientX-viewerDownX,ev.clientY-viewerDownY)>8) viewerMoved=true;
  if(viewerPointers.size===1 && viewerScale>1){
    viewerX+=ev.clientX-prev.x;
    viewerY+=ev.clientY-prev.y;
    applyViewerTransform();
  }else if(viewerPointers.size===2){
    const p=[...viewerPointers.values()];
    const dist=Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y);
    const mid={x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2};
    if(viewerPinchDist>0) viewerScale=Math.max(0.5,Math.min(4,viewerPinchScale*dist/viewerPinchDist));
    if(viewerLastMid){ viewerX+=mid.x-viewerLastMid.x; viewerY+=mid.y-viewerLastMid.y; }
    viewerLastMid=mid;
    applyViewerTransform();
  }
});
function viewerPointerEnd(ev){
  const wasSingle=viewerPointers.size===1;
  viewerPointers.delete(ev.pointerId);
  if(viewerPointers.size<2){ viewerPinchDist=0; viewerLastMid=null; }
  if(wasSingle && viewerPhotos.length>1 && viewerScale<=1){
    const dx=ev.clientX-viewerDownX, dy=ev.clientY-viewerDownY;
    if(Math.abs(dx)>60 && Math.abs(dx)>Math.abs(dy)*1.5){
      viewerLastTapAt=0;
      viewerStep(dx<0?1:-1);
      return;
    }
  }
  if(wasSingle && !viewerMoved && Date.now()-viewerDownAt<350){
    const now=Date.now();
    if(now-viewerLastTapAt<380){ viewerLastTapAt=0; toggleViewerFull(); }
    else viewerLastTapAt=now;
  }
}
$('#viewerStage').addEventListener('pointerup',viewerPointerEnd);
$('#viewerStage').addEventListener('pointercancel',viewerPointerEnd);

/* ---------- tabelle Home/Ricerca ---------- */
function tableHtml(list){
  if(!list.length) return '<div class="card">Nessuna scheda</div>';
  const rows = list.map(r=>{
    const imp = importoOf(r);
    return `<tr class="row" data-open="${esc(r.id)}">
      <td>${thumbHtml(r)}</td>
      <td><div class="cliente">${esc(up(r.cliente))}${hasP(r)?'<span class="pBadge">P</span>':''}</div>
          <div class="dataIngresso">${esc(fmtDate(r.dataApertura||r.dataArrivo))}</div></td>
      <td>${esc(up(r.descrizione))}</td>
      <td>${esc(up(r.modello))}</td>
      <td class="cassetto">${esc(up(r.cassetto))}</td>
      <td><span class="stato ${statoClass(r.statoPratica)}">${esc(r.statoPratica||'')}</span></td>
      <td>${esc(fmtDate(r.dataScadenza))}</td>
      <td>${esc(fmtDate(r.dataAccettazione))}</td>
      <td><button class="btn small" data-open="${esc(r.id)}">Apri</button></td>
    </tr>`;
  }).join('');
  return `<div class="card"><div class="tableWrap"><table>
    <thead><tr><th>Foto</th><th>Cliente</th><th>Descrizione</th><th>Modello</th><th>Cassetto</th><th>Stato</th><th>Data invio P.</th><th>Data acc.</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>`;
}
function bindRows(root){
  for(const el of $$('[data-open]',root)){
    el.addEventListener('click',ev=>{
      if(ev.target.closest('img')) return;
      openScheda(el.dataset.open);
    });
  }
  bindPhotoClicks(root); hydrateThumbs(root);
}
function paginate(list,page){
  const per=50, pages=Math.max(1,Math.ceil(list.length/per));
  const p=Math.min(Math.max(1,page),pages);
  return { items:list.slice(0,p*per), page:p, pages, total:list.length };
}
function pagerHtml(pg){
  if(pg.page>=pg.pages) return '';
  return `<div class="bar" style="justify-content:center"><button class="btn ghost" id="moreBtn">Mostra altre (${pg.total-pg.items.length})</button></div>`;
}

/* ---------- viste ---------- */
function setNav(name){
  $$('[data-nav]').forEach(b=>b.classList.toggle('active',b.dataset.nav===name));
}
function topbar(title, extra=''){
  const homeBtn = title==='Home' ? '' : '<button class="btn" id="homeBtn">Home</button>';
  return `<div class="topbar"><span class="logoHome"><img src="logo-elip-home.svg?v=1" alt="ELIP TAGLIENTE - MOTORI ELETTRICI"></span>
    <h1>${esc(title)}</h1>${extra}${homeBtn}
    <button class="btn orange" id="newBtn">Nuova scheda</button></div>`;
}
function bindTopbar(){
  const b=$('#newBtn'); if(b) b.onclick=()=>openScheda(null);
  const h=$('#homeBtn'); if(h) h.onclick=()=>navigate('home');
}

function renderHome(){
  view={name:'home',filter:view.filter||'',page:view.page||1}; saveView(); setNav('home');
  const counts={totale:records.length};
  for(const s of STATI) counts[s]=records.filter(r=>r.statoPratica===s).length;
  const list = view.filter ? records.filter(r=>r.statoPratica===view.filter) : records;
  const pg = paginate(list, view.page);
  $('#main').innerHTML = topbar('Home', '<button class="btn" id="homeSearchBtn">Ricerca</button>') + `
    <div class="tiles">
      <button class="tile" data-tile=""><div class="n">${counts.totale}</div><div class="t">Totale schede</div></button>
      ${STATI.map(s=>`<button class="tile" data-tile="${esc(s)}"><div class="n">${counts[s]}</div><div class="t">${esc(s)}</div></button>`).join('')}
    </div>
    ${tableHtml(pg.items)}${pagerHtml(pg)}`;
  bindTopbar(); bindRows($('#main')); const hs=$('#homeSearchBtn'); if(hs) hs.onclick=()=>navigate('ricerca');
  $$('[data-tile]').forEach(t=>t.onclick=()=>{ searchState={q:'',cassetto:'',note:'',tech:{},applied:true,page:1,stato:t.dataset.tile}; renderRicerca(true); });
  const more=$('#moreBtn'); if(more) more.onclick=()=>{ view.page++; renderHome(); };
}

const TECH_FIELDS=[['battCollettore','Batt. collettore'],['lunghezzaAsse','Lunghezza asse'],['lunghezzaPacco','Lunghezza pacco'],['larghezzaPacco','Larghezza pacco'],['punta','Punta'],['numPunte','N. punte']];
function searchRecords(){
  const s=searchState;
  const q=norm(s.q).split(/\s+/).filter(Boolean);
  return records.filter(r=>{
    if(s.stato && r.statoPratica!==s.stato) return false;
    if(s.cassetto && up(r.cassetto)!==up(s.cassetto)) return false;
    if(s.note && !norm(r.note).includes(norm(s.note))) return false;
    for(const [k] of TECH_FIELDS){
      const v=s.tech[k]; if(v===undefined||v==='') continue;
      if(k==='punta'){ if(String(r.punta||'')!==v) return false; }
      else { const a=parseNum(r[k]), b=parseNum(v); if(a===null||Number.isNaN(a)||a!==b) return false; }
    }
    if(q.length){
      const hay=norm([r.cliente,r.descrizione,r.modello,r.telefono,r.email,r.docTrasporto,r.note,r.cassetto,r.statoPratica].join(' '));
      if(!q.every(t=>hay.includes(t))) return false;
    }
    return true;
  });
}
function renderRicerca(keep){
  if(!keep) searchState={q:'',cassetto:'',note:'',tech:{},applied:false,page:1};
  view={name:'ricerca'}; saveView(); setNav('ricerca');
  const s=searchState;
  const hasQuery = s.applied || s.q || s.cassetto || s.note || s.stato || Object.values(s.tech).some(v=>v);
  const results = hasQuery ? searchRecords() : [];
  const pg = paginate(results, s.page||1);
  $('#main').innerHTML = topbar('Ricerca') + `
  <div class="card">
    <div class="searchGrid">
      <div class="field"><label>Cerca</label><input id="sQ" value="${esc(s.q)}" placeholder="Cliente, descrizione, modello, telefono, DDT"></div>
      <div class="field"><label>Cassetto</label><input id="sCassetto" value="${esc(s.cassetto)}" placeholder="A1"></div>
      <div class="field"><label>Note</label><input id="sNote" value="${esc(s.note)}"></div>
    </div>
    <h2 style="margin-top:8px">Filtri tecnici</h2>
    <div class="grid3">
      ${TECH_FIELDS.map(([k,label])=> k==='punta'
        ? `<div class="field"><label>${label}</label><select id="tech_punta">
             ${['','Sinistra','Destra','Dritta'].map(o=>`<option ${s.tech.punta===o?'selected':''} value="${o}">${o}</option>`).join('')}
           </select></div>`
        : `<div class="field"><label>${label}</label><input id="tech_${k}" inputmode="decimal" value="${esc(s.tech[k]||'')}"></div>`).join('')}
    </div>
    <div class="bar">
      <button class="btn" id="sApply">Applica</button>
      <button class="btn ghost" id="sReset">Pulisci</button>
      ${s.stato?`<span class="stato ${statoClass(s.stato)}">${esc(s.stato)}</span>`:''}
    </div>
  </div>
  <div id="searchResults">${hasQuery ? tableHtml(pg.items)+pagerHtml(pg) : ''}</div>`;
  bindTopbar(); bindRows($('#main'));
  const read=()=>{ s.q=$('#sQ').value; s.cassetto=$('#sCassetto').value; s.note=$('#sNote').value;
    for(const [k] of TECH_FIELDS) s.tech[k]=$('#tech_'+k).value; s.applied=true; s.page=1; };
  const updateResults=()=>{
    const box=$('#searchResults'); if(!box) return;
    const hq = s.applied || s.q || s.cassetto || s.note || s.stato || Object.values(s.tech).some(v=>v);
    const res = hq ? searchRecords() : [];
    const p2 = paginate(res, s.page||1);
    box.innerHTML = hq ? tableHtml(p2.items)+pagerHtml(p2) : '';
    bindRows(box);
    const more=$('#moreBtn',box); if(more) more.onclick=()=>{ s.page=(s.page||1)+1; updateResults(); };
  };
  $('#sApply').onclick=()=>{ read(); renderRicerca(true); };
  for(const id of ['sQ','sCassetto','sNote']) $('#'+id).addEventListener('input',()=>{ read(); updateResults(); });
  $('#sReset').onclick=()=>{ searchState={q:'',cassetto:'',note:'',tech:{},applied:false,page:1}; renderRicerca(true); };
  const more=$('#moreBtn'); if(more) more.onclick=()=>{ s.page=(s.page||1)+1; updateResults(); };
}

/* ---------- scheda ---------- */
let currentId = null;
let pendingPhotos = [];
function occupiedDrawers(excludeId){
  const occ=new Map();
  for(const r of records){
    if(String(r.id)===String(excludeId)) continue;
    if(r.cassetto && r.statoPratica!=='Completata') occ.set(up(r.cassetto), r);
  }
  return occ;
}
async function openScheda(id){
  currentId=id; pendingPhotos=[];
  view={name:'scheda',id}; saveView(); setNav('');
  const r = id ? recById(id) : null;
  const isNew = !r;
  const val = (k,d='') => r ? (r[k]??d) : d;
  const imp = r ? importoOf(r) : null;
  const locked = r ? hasPreventivo(r.id) : false;
  const occ = occupiedDrawers(id);
  const selCassetto = up(val('cassetto'));
  $('#main').innerHTML = topbar(isNew?'Nuova scheda':'Modifica scheda') + `
  <form id="schedaForm"><div class="schedaGrid">
    <div>
      <div class="card"><h2>Dati scheda e cliente</h2>
        <div class="field" style="position:relative"><label style="color:var(--red)">Nome / Ragione sociale *</label><input id="f_cliente" value="${esc(up(val('cliente')))}" required autocomplete="off"><div class="suggestBox" id="clienteSuggest" hidden></div></div>
        <div class="grid2">
          <div class="field"><label>Telefono</label><input id="f_telefono" value="${esc(up(val('telefono')))}"><a class="callLink" id="f_chiama" href="#" hidden>Chiama</a></div>
          <div class="field"><label>Email</label><input id="f_email" value="${esc(up(val('email')))}"></div>
        </div>
        <div class="field"><label>Documento Trasporto — Numero / riferimento DDT</label><input id="f_docTrasporto" value="${esc(up(val('docTrasporto')))}"></div>
        <div class="field"><label>Descrizione *</label><input id="f_descrizione" value="${esc(up(val('descrizione')))}" required></div>
        <div class="field"><label>Modello</label><input id="f_modello" value="${esc(up(val('modello')))}"></div>
        <div class="grid2">
          <div class="field"><label>Data apertura</label><input id="f_dataApertura" type="date" value="${esc(String(val('dataApertura',today())).slice(0,10))}"></div>
          <div class="field"><label>Data accettazione</label><input id="f_dataAccettazione" type="date" value="${esc(String(val('dataAccettazione')).slice(0,10))}"></div>
          <div class="field"><label>Data invio P.</label><input id="f_dataScadenza" type="date" value="${esc(String(val('dataScadenza')).slice(0,10))}"></div>
          <div class="field"><label>Data chiusura</label><input id="f_dataChiusura" type="date" value="${esc(String(val('dataChiusura')).slice(0,10))}"></div>
        </div>
        <div class="grid2">
          <div class="field"><label>Stato</label><select id="f_stato">
            ${STATI.map(s=>`<option ${ (r?r.statoPratica:'In lavorazione')===s?'selected':''}>${s}</option>`).join('')}
          </select></div>
          <div class="field"><label>Cassetto</label><input id="f_cassetto" value="${esc(selCassetto)}" style="font-size:28px;font-weight:800">
            <a href="#mappaCassetti">Scegli dalla mappa cassetti</a></div>
        </div>
        <div class="field"><label>Note</label><textarea id="f_note" rows="5">${esc(up(val('note')))}</textarea></div>
      </div>
      <div class="card"><h2>Misura Indotto</h2><div class="grid3">
        ${TECH_FIELDS.map(([k,label])=> k==='punta'
          ? `<div class="field"><label>${label}</label><select id="f_punta">
               ${['','Sinistra','Destra','Dritta'].map(o=>`<option ${val('punta')===o?'selected':''} value="${o}">${o}</option>`).join('')}
             </select></div>`
          : `<div class="field"><label>${label}</label><input id="f_${k}" inputmode="decimal" value="${esc(val(k))}"></div>`).join('')}
      </div></div>
      <div class="card importoBox"><h2>Importo concordato (€)${imp!==null?'<span class="pBadge">P</span>':''}</h2>
        <input id="f_importo" inputmode="decimal" value="${imp===null?'':String(imp).replace('.',',')}" ${locked?'disabled':''}>
      </div>
      <div class="bar">
        <button class="btn orange" type="submit" id="saveBtn">Salva scheda</button>
        <button class="btn ghost" type="button" id="cancelBtn">Annulla</button>
        ${r?'<button class="btn yellow" type="button" id="pvCreateBtn">Crea preventivo</button>':''}
      </div>
      <div class="err" id="schedaErr"></div>
      <div class="card" id="mappaCassetti"><h2>Mappa cassetti</h2>
        <div class="legend"><span><i style="background:#dcf5e6"></i>Liberi</span><span><i style="background:#fde2e2"></i>Occupati</span></div>
        <div class="drawerMap">
          ${Array.from({length:200},(_,i)=>'A'+(i+1)).map(c=>{
            const o=occ.has(c);
            return `<button type="button" class="drawer ${o?'occ':''} ${selCassetto===c?'sel':''}" data-drawer="${c}" ${o?'disabled':''}>${c}</button>`;
          }).join('')}
        </div>
      </div>
      ${r ? preventivoSchedaHtml(r) : ''}
    </div>
    <div class="card photoCard"><h2>Anteprima immagine 4:3</h2>
      <div class="previewBox" id="previewBox"></div>
      <div class="bar">
        <label class="btn" style="margin:0">Aggiungi foto<input id="photoInput" type="file" accept="image/*" multiple hidden></label>
      </div>
      <div class="thumbs" id="thumbs"></div>
    </div>
  </div></form>`;
  bindTopbar();
  bindClienteSuggest();
  const pvUnlockBtn = $('#pvUnlock');
  if(pvUnlockBtn) pvUnlockBtn.onclick = ()=>requireUnlock('Crea preventivo', ()=>openPreventivo(r.id));
  const pvCreateBtn = $('#pvCreateBtn');
  if(pvCreateBtn) pvCreateBtn.onclick = ()=>requireUnlock('Crea preventivo', ()=>openPreventivo(r.id));
  const pvDeleteBtn = $('#pvDelete');
  if(pvDeleteBtn) pvDeleteBtn.onclick = ()=>requireUnlock('Elimina preventivo', ()=>{
    const modal = eliminaModal(`<div style="font-size:19px;font-weight:800;margin-bottom:14px">Eliminare il preventivo di ${esc(up(r.cliente))}?</div>
      <div class="bar"><button class="btn ghost" id="pvDelNo" style="flex:1">Annulla</button>
      <button class="btn danger" id="pvDelYes" style="flex:1">Elimina</button></div>`);
    $('#pvDelNo').onclick = ()=>modal.remove();
    $('#pvDelYes').onclick = async()=>{
      const yesBtn = $('#pvDelYes'); yesBtn.disabled = true;
      try{
        const {data:qs, error:e0} = await sb.from('quotes').select('id,notes').eq('record_id', String(r.id));
        if(e0) throw e0;
        for(const q of (qs||[]).filter(q=>String(q.notes||'').includes('ELIP_PHASE2'))){
          await sb.from('quote_items').delete().eq('quote_id', q.id);
          const {error} = await sb.from('quotes').delete().eq('id', q.id);
          if(error) throw error;
        }
        const {error:e2} = await sb.from('records').update({importoConcordato:null, dataScadenza:null}).eq('id', String(r.id));
        if(e2) throw e2;
        try{ localStorage.removeItem('ELIP_PHASE2_ROWS_'+r.id); }catch(e){}
        await loadData();
        modal.remove();
        const m2 = eliminaModal(`<div style="font-size:19px;font-weight:800;margin-bottom:14px">✓ Preventivo eliminato</div>
          <button class="btn orange" id="pvDelOk" style="width:100%">OK</button>`);
        $('#pvDelOk').onclick = ()=>{ m2.remove(); openScheda(r.id); };
      }catch(e){ yesBtn.disabled = false; yesBtn.textContent = 'Errore — riprova'; }
    };
  });
  const pvClienteBtn = $('#pvCliente');
  if(pvClienteBtn) pvClienteBtn.onclick = ()=>{ const b = phaseBlock(r.id); if(b) downloadPreventivo(r, b.rows); };
  const pvImg = $('#pvPreviewImg');
  if(pvImg){
    (async()=>{
      try{
        const b = phaseBlock(r.id); if(!b) return;
        const blob = await schedaPdfBlob(r, b.rows);
        const url = await renderPdfFirstPage(blob);
        if(url){ pvImg.src = url; pvImg.style.display = 'block'; bindPreviewViewer(pvImg); }
      }catch(e){}
    })();
  }
  if(sessionStorage.getItem('ELIP_SCHEDA_CREATA')==='1'){
    sessionStorage.removeItem('ELIP_SCHEDA_CREATA');
    const modal=document.createElement('div');
    modal.className='savedModal'; modal.id='savedOkModal';
    modal.innerHTML='<div class="box"><div class="msg">✓ Scheda salvata</div><button type="button" class="btn orange" id="savedOkBtn">OK</button></div>';
    document.body.appendChild(modal);
    $('#savedOkBtn').onclick=()=>{ modal.remove(); navigate('home'); };
  }
  $$('[data-drawer]').forEach(b=>b.onclick=()=>{
    $('#f_cassetto').value=b.dataset.drawer;
    $$('[data-drawer]').forEach(x=>x.classList.toggle('sel',x===b));
  });
  $('#cancelBtn').onclick=()=>renderHome();
  $('#f_stato').onchange=e=>{
    if(e.target.value==='Completata' && !$('#f_dataChiusura').value) $('#f_dataChiusura').value=today();
  };
  $('#photoInput').onchange=e=>{
    pendingPhotos=[...pendingPhotos, ...e.target.files];
    renderThumbs(r);
  };
  $('#schedaForm').onsubmit=async e=>{ e.preventDefault(); await saveScheda(r, locked); };
  await renderThumbs(r);
}
async function renderThumbs(r){
  const box=$('#previewBox'), thumbs=$('#thumbs');
  if(!box) return;
  const existing = r ? await listPhotos(r) : [];
  const pending = pendingPhotos.map(f=>({url:URL.createObjectURL(f), pending:true, file:f}));
  const all=[...existing, ...pending];
  const urls=all.map(p=>p.url);
  box.innerHTML = all.length ? `<img id="mainPreview" src="${esc(all[0].url)}" alt="">` : '';
  bindPreviewViewer($('#mainPreview'), urls, 0);
  thumbs.innerHTML = all.map((p,i)=>`
    <div class="thumbItem ${i===0?'main':''}">
      <img src="${esc(p.url)}" data-thumb-idx="${i}" alt="">
      <div class="acts">
        ${!p.pending?`<button type="button" data-main="${esc(p.path)}">Primo piano</button>
        <button type="button" data-del="${esc(p.path)}">Rimuovi</button>`
        :`<button type="button" data-delpending="${i-existing.length}">Rimuovi</button>`}
      </div>
    </div>`).join('');
  $$('[data-thumb-idx]',thumbs).forEach(img=>{
    img.onclick=ev=>{
      ev.stopPropagation();
      const idx=Number(img.dataset.thumbIdx);
      const p=all[idx];
      box.innerHTML=`<img id="mainPreview" src="${esc(p.url)}" alt="">`;
      bindPreviewViewer($('#mainPreview'), urls, idx);
      $$('.thumbItem',thumbs).forEach((t,j)=>t.classList.toggle('main',j===idx));
      openViewer(p.url,false,urls,idx);
    };
    img.ondblclick=ev=>{ ev.stopPropagation(); const idx=Number(img.dataset.thumbIdx); openViewer(all[idx].url,true,urls,idx); };
  });
  $$('[data-main]',thumbs).forEach(b=>b.onclick=async()=>{
    const url=publicUrl(b.dataset.main);
    const {error}=await sb.from('records').update({image_url:url}).eq('id',String(r.id));
    if(error) return alert(error.message);
    r.image_url=url; photoCache.delete(r.id); renderThumbs(r);
  });
  $$('[data-del]',thumbs).forEach(b=>b.onclick=async()=>{
    if(!confirm('Rimuovere questa foto?')) return;
    const path=b.dataset.del;
    await sb.storage.from('photos').remove([path]);
    await sb.from('photos').delete().eq('record_id',String(r.id)).eq('path',path);
    if(r.image_url===publicUrl(path)){ await sb.from('records').update({image_url:null}).eq('id',String(r.id)); r.image_url=null; }
    photoCache.delete(r.id); renderThumbs(r);
  });
  $$('[data-delpending]',thumbs).forEach(b=>b.onclick=()=>{
    pendingPhotos.splice(Number(b.dataset.delpending),1); renderThumbs(r);
  });
}
async function syncQuote(recordId, amount, dataApertura){
  if(amount===null || amount<=0) return;
  const { error } = await sb.rpc('auto_create_rip00_quote',{
    p_record_id:String(recordId), p_amount:amount, p_accepted_at:dataApertura||today()
  });
  if(!error) return;
  // fallback come programma vero: quote AUTO_RIP00, senza toccare quote manuali/Fase 2
  const { data:qs } = await sb.from('quotes').select('*').eq('record_id',String(recordId))
    .order('created_at',{ascending:false}).limit(20);
  const manual=(qs||[]).find(q=>!String(q.notes||'').includes('[AUTO_RIP00]') &&
    (Number(q.subtotal_ex_vat)>0 || q.accepted_at || String(q.notes||'').includes('ELIP_PHASE2')));
  if(manual) return;
  const auto=(qs||[]).find(q=>String(q.notes||'').includes('[AUTO_RIP00]'));
  const vat=Math.round(amount*22)/100;
  const payload={record_id:String(recordId),status:'ACCETTATO',accepted_at:dataApertura||today(),
    sent_at:dataApertura||today(),notes:'[AUTO_RIP00] Creato automaticamente da importo concordato',
    subtotal_ex_vat:amount,vat_rate:22,vat_total:vat,grand_total:amount+vat,progress_percent:0};
  let qid=auto?.id;
  if(qid){ await sb.from('quotes').update(payload).eq('id',qid); }
  else { const {data,error:e2}=await sb.from('quotes').insert(payload).select('id').single(); if(e2) return; qid=data.id; }
  await sb.from('quote_items').delete().eq('quote_id',qid);
  await sb.from('quote_items').insert({quote_id:qid,position:0,rip_code:'RIP00',
    description:'Riparazione come da importo concordato',qty:1,unit_price_ex_vat:amount,
    line_total_ex_vat:amount,line_progress_percent:0,work_status:'DA_FARE'});
}
async function saveScheda(r, locked){
  const errEl=$('#schedaErr'); errEl.textContent='';
  const cliente=up($('#f_cliente').value), descrizione=up($('#f_descrizione').value);
  if(!cliente || !descrizione){ errEl.textContent='Cliente e Descrizione sono obbligatori.'; return; }
  for(const [k,label] of TECH_FIELDS){
    if(k==='punta') continue;
    const v=$('#f_'+k).value.trim();
    if(v && Number.isNaN(parseNum(v))){ errEl.textContent=label+': solo valori numerici.'; return; }
  }
  let cassetto=up($('#f_cassetto').value)||null;
  const stato=$('#f_stato').value;
  let dataChiusura=$('#f_dataChiusura').value||null;
  const wasCassetto=r?up(r.cassetto):'';
  if(cassetto && !/^A([1-9]|[1-9][0-9]|1[0-9][0-9]|200)$/.test(cassetto)){
    errEl.textContent='Cassetto non valido: da A1 a A200.'; return;
  }
  if(cassetto && stato!=='Completata'){
    const occ=occupiedDrawers(r?r.id:null);
    if(occ.has(cassetto)){ errEl.textContent='Cassetto '+cassetto+' già occupato.'; return; }
  }
  let note=up($('#f_note').value);
  const extra={};
  if(stato==='Completata'){
    if(!dataChiusura) dataChiusura=today();
    const liberato=cassetto||wasCassetto;
    if(liberato){
      extra.cassetto_storico=liberato;
      extra.data_liberazione_cassetto=new Date().toISOString();
      extra.cassetto_occupato=false;
      const marker='CASSETTO LIBERATO ALLA CHIUSURA';
      if(!note.includes(marker)) note=(note?note+'\n':'')+marker+' ('+fmtDate(dataChiusura)+'): '+liberato;
    }
    cassetto=null;
  }
  const importo = locked ? importoOf(r) : parseMoney($('#f_importo').value);
  let dataAccettazione=$('#f_dataAccettazione').value||null;
  let dataScadenza=$('#f_dataScadenza').value||null;
  if(importo!==null){
    if(!dataAccettazione) dataAccettazione=today();
    if(!dataScadenza) dataScadenza=dataAccettazione;
  }
  const payload={
    cliente, descrizione, modello:up($('#f_modello').value),
    telefono:up($('#f_telefono').value), email:up($('#f_email').value),
    dataApertura:$('#f_dataApertura').value||today(),
    dataArrivo:$('#f_dataApertura').value||today(),
    dataAccettazione, dataScadenza, dataChiusura,
    statoPratica:stato, cassetto, docTrasporto:up($('#f_docTrasporto').value),
    note, importoConcordato:importo,
    battCollettore:$('#f_battCollettore').value.trim()||null,
    lunghezzaAsse:$('#f_lunghezzaAsse').value.trim()||null,
    lunghezzaPacco:$('#f_lunghezzaPacco').value.trim()||null,
    larghezzaPacco:$('#f_larghezzaPacco').value.trim()||null,
    punta:$('#f_punta').value, numPunte:$('#f_numPunte').value.trim()||null,
    ...extra,
  };
  const btn=$('#saveBtn'); btn.disabled=true;
  try{
    let id=r?r.id:null;
    if(r){
      const {error}=await sb.from('records').update(payload).eq('id',String(id));
      if(error) throw error;
    }else{
      id=crypto.randomUUID();
      const {error}=await sb.from('records').upsert({id,...payload},{onConflict:'id'});
      if(error) throw error;
    }
    for(const f of pendingPhotos){
      const safe=f.name.replace(/[^a-zA-Z0-9_.-]/g,'_');
      const path=`records/${id}/${Date.now()}_${safe}`;
      const {error}=await sb.storage.from('photos').upload(path,f,{upsert:false});
      if(error) throw error;
    }
    pendingPhotos=[];
    if(!locked) await syncQuote(id, importo, payload.dataApertura);
    photoCache.delete(id);
    await loadData();
    sessionStorage.setItem('ELIP_SCHEDA_CREATA','1');
    openScheda(id);
  }catch(e){
    errEl.textContent='Errore: '+(e.message||e);
  }finally{ btn.disabled=false; }
}

/* ---------- password OCR/Avanzamento (lato server) ---------- */
async function lockCall(action,password){
  const { data:{session:s} } = await sb.auth.getSession();
  const res=await fetch(window.SUPABASE_URL+'/functions/v1/officina-lock',{
    method:'POST',
    headers:{'Content-Type':'application/json','apikey':window.SUPABASE_ANON_KEY,
      'Authorization':'Bearer '+(s?s.access_token:'')},
    body:JSON.stringify({action,password}),
  });
  const j=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(j.error||'Errore password');
  return j;
}
async function requireUnlock(title, render){
  if(unlocked){ render(); return; }
  setNav(title==='Ingresso OCR'?'ocr':'avanzamento');
  $('#main').innerHTML=topbar(title)+`<div class="card lockCard">
    <img src="logo-elip.jpg" alt="ELIP TAGLIENTE - MOTORI ELETTRICI">
    <div id="lockBody">Caricamento…</div></div>`;
  bindTopbar();
  let configured=false;
  try{ configured=(await lockCall('status')).configured; }
  catch(e){ $('#lockBody').innerHTML='<div class="err">'+esc(e.message)+'</div>'; return; }
  $('#lockBody').innerHTML = configured ? `
    <div class="field" style="text-align:left"><label>Password</label>
    <input id="lockPw" type="password" autocomplete="current-password"></div>
    <button class="btn orange" id="lockBtn" style="width:100%">Sblocca</button>
    <div class="err" id="lockErr"></div>`
  : `
    <div class="field" style="text-align:left"><label>Imposta password</label>
    <input id="lockPw" type="password" autocomplete="new-password"></div>
    <div class="field" style="text-align:left"><label>Ripeti password</label>
    <input id="lockPw2" type="password" autocomplete="new-password"></div>
    <button class="btn orange" id="lockBtn" style="width:100%">Imposta e sblocca</button>
    <div class="err" id="lockErr"></div>`;
  $('#lockBtn').onclick=async()=>{
    const pw=$('#lockPw').value;
    try{
      if(!configured && pw!==$('#lockPw2').value) throw new Error('Le password non coincidono');
      await lockCall(configured?'unlock':'setup', pw);
      unlocked=true; sessionStorage.setItem('ELIP_UNLOCKED','1');
      render();
    }catch(e){ $('#lockErr').textContent=e.message; }
  };
  $('#lockPw').addEventListener('keydown',e=>{ if(e.key==='Enter') $('#lockBtn').click(); });
}

/* ---------- Ingresso OCR (logica ingresso3/4) ---------- */
function toDataUrl(file){return new Promise((resolve,reject)=>{
  const r=new FileReader();
  r.onerror=()=>reject(r.error||new Error('Lettura foto fallita'));
  r.onload=()=>{const im=new Image();im.onerror=()=>resolve(r.result);
    im.onload=()=>{const max=2200,sc=Math.min(1,max/Math.max(im.width,im.height)),
      w=Math.round(im.width*sc),h=Math.round(im.height*sc),cv=document.createElement('canvas');
      cv.width=w;cv.height=h;cv.getContext('2d').drawImage(im,0,0,w,h);
      resolve(cv.toDataURL('image/jpeg',0.9))};
    im.src=r.result};
  r.readAsDataURL(file)})}
const normCompany=s=>up(s).replace(/\bS\.R\.L\./g,'SRL').replace(/\bS\.P\.A\./g,'SPA').replace(/\s+/g,' ');
function renderOcr(){
  view={name:'ocr'}; saveView(); setNav('ocr');
  $('#main').innerHTML=topbar('Ingresso OCR')+`
  <div class="card"><h2>1. Documento cliente facoltativo</h2>
    <div class="field"><label>Tipo di documento da leggere</label>
      <select id="ocrTipo"><option>Riconoscimento automatico</option></select></div>
    <div class="bar"><label class="btn ghost" style="margin:0">Scatta foto o scegli dalla libreria
      <input id="ocrDoc" type="file" accept="image/*" hidden></label></div>
    <div class="previewBox" id="ocrDocPrev" style="max-width:520px"></div>
    <div class="bar"><button class="btn" id="ocrRead" disabled>LEGGI DOCUMENTO</button></div>
    <div id="ocrMsg"></div>
  </div>
  <div class="card"><h2>2. Dati scheda</h2>
    <div class="grid2">
      <div class="field"><label>Cliente *</label><input id="ocr_cliente"></div>
      <div class="field"><label>Telefono</label><input id="ocr_telefono"></div>
    </div>
    <div class="field"><label>Tipo macchina / ricambio *</label><input id="ocr_descrizione"></div>
    <div class="grid2">
      <div class="field"><label>Data apertura</label><input id="ocr_dataApertura" type="date" value="${today()}"></div>
      <div class="field"><label>Stato</label><select id="ocr_stato">
        ${STATI.map(s=>`<option ${s==='In lavorazione'?'selected':''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label>N. DDT / riferimento</label><input id="ocr_ddt"></div>
      <div class="field"><label>Data DDT</label><input id="ocr_dataDdt"></div>
    </div>
    <div class="field"><label>Note</label><textarea id="ocr_note" rows="4"></textarea></div>
  </div>
  <div class="card"><h2>3. Foto ricambio facoltativa</h2>
    <div class="bar"><label class="btn ghost" style="margin:0">Scatta foto o scegli dalla libreria
      <input id="ocrPart" type="file" accept="image/*" hidden></label></div>
    <div class="previewBox" id="ocrPartPrev" style="max-width:520px"></div>
    <div class="bar"><button class="btn orange" id="ocrCreate">CREA SCHEDA</button></div>
    <div id="ocrCreateMsg"></div>
  </div>`;
  bindTopbar();
  let docFile=null, partFile=null;
  $('#ocrDoc').onchange=e=>{ docFile=e.target.files[0]||null;
    $('#ocrRead').disabled=!docFile;
    if(docFile){ $('#ocrDocPrev').innerHTML=`<img src="${URL.createObjectURL(docFile)}" alt="">`;
      bindPreviewViewer($('#ocrDocPrev img')); } };
  $('#ocrPart').onchange=e=>{ partFile=e.target.files[0]||null;
    if(partFile){ $('#ocrPartPrev').innerHTML=`<img src="${URL.createObjectURL(partFile)}" alt="">`;
      bindPreviewViewer($('#ocrPartPrev img')); } };
  $('#ocrRead').onclick=async()=>{
    const msg=$('#ocrMsg'); msg.className=''; msg.textContent='Lettura documento…';
    $('#ocrRead').disabled=true;
    try{
      const image=await toDataUrl(docFile);
      const {data:{session:s}}=await sb.auth.getSession();
      const headers={'Content-Type':'application/json','apikey':window.SUPABASE_ANON_KEY,
        'Authorization':'Bearer '+(s?s.access_token:'')};
      const ctl=new AbortController(); const timer=setTimeout(()=>ctl.abort(),45000);
      const res=await fetch(window.SUPABASE_URL+'/functions/v1/officina-vision',
        {method:'POST',headers,body:JSON.stringify({image}),signal:ctl.signal})
        .finally(()=>clearTimeout(timer));
      let x=await res.json();
      if(x && x.result) x=x.result;
      if(x.documentType==='DDT' && (!x.cliente||!x.ddt||!x.dataDdt||!/^[0-9][A-Z0-9\/-]*$/i.test(String(x.ddt||'')))){
        try{
          const or=await fetch(window.SUPABASE_URL+'/functions/v1/officina-ocr3',
            {method:'POST',headers,body:JSON.stringify({image})});
          const oj=await or.json(); const t=String(oj.text||'');
          const ls=t.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
          if(!x.cliente){ const co=ls.find(v=>/\b(?:srl|s\.r\.l\.|spa|s\.p\.a\.|snc|sas)\b/i.test(v)&&!/elip\s*tagliente/i.test(v)); if(co)x.cliente=co; }
          if(!x.dataDdt){ const dm=t.match(/\b([0-3]?\d[\/.-][01]?\d[\/.-](?:20)?\d{2})\b/); if(dm)x.dataDdt=dm[1]; }
          if(!x.ddt||!/^[0-9][A-Z0-9\/-]*$/i.test(x.ddt)){
            const ni=ls.findIndex(v=>/^numero$/i.test(v)||/^n(?:um(?:ero)?)?\.?$/i.test(v));
            if(ni>=0&&ls[ni+1]&&/^[A-Z0-9\/-]+$/i.test(ls[ni+1]))x.ddt=ls[ni+1];
          }
        }catch(e){}
      }
      $('#ocr_cliente').value=normCompany(x.cliente||'');
      $('#ocr_telefono').value=x.telefono||'';
      $('#ocr_descrizione').value=up(x.descrizione||'');
      $('#ocr_ddt').value=up(x.ddt||'');
      $('#ocr_dataDdt').value=x.dataDdt||'';
      $('#ocr_note').value=up(x.note||'');
      msg.className='ok'; msg.textContent='Documento letto';
    }catch(e){ msg.className='err'; msg.textContent='Errore: '+(e.message||e); }
    finally{ $('#ocrRead').disabled=false; }
  };
  $('#ocrCreate').onclick=async()=>{
    const msg=$('#ocrCreateMsg');
    const cliente=normCompany($('#ocr_cliente').value);
    const descrizione=up($('#ocr_descrizione').value);
    if(!cliente||!descrizione){ msg.className='err'; msg.textContent='Cliente e Tipo macchina / ricambio sono obbligatori.'; return; }
    $('#ocrCreate').disabled=true; msg.className=''; msg.textContent='Creazione in corso…';
    try{
      const payload={cliente,telefono:up($('#ocr_telefono').value)||null,descrizione,
        dataApertura:$('#ocr_dataApertura').value||today(),
        dataArrivo:$('#ocr_dataApertura').value||today(),
        statoPratica:$('#ocr_stato').value,
        docTrasporto:[up($('#ocr_ddt').value),$('#ocr_dataDdt').value.trim()].filter(Boolean).join(' - ')||null,
        note:up($('#ocr_note').value)||null};
      const {data:r,error}=await sb.from('records').insert(payload).select('id').single();
      if(error) throw error;
      if(partFile){
        const ext=(partFile.name.split('.').pop()||'jpg').toLowerCase();
        const path=r.id+'/'+Date.now()+'.'+ext;
        const upRes=await sb.storage.from('photos').upload(path,partFile,
          {upsert:false,cacheControl:'0',contentType:partFile.type||'image/jpeg'});
        if(upRes.error){ await sb.from('records').delete().eq('id',r.id); throw upRes.error; }
        const ph=await sb.from('photos').insert({record_id:String(r.id),path});
        if(ph.error){ await sb.storage.from('photos').remove([path]);
          await sb.from('records').delete().eq('id',r.id); throw ph.error; }
      }
      await loadData();
      msg.className='ok'; msg.textContent='✓ SCHEDA CREATA';
      sessionStorage.setItem('ELIP_SCHEDA_CREATA','1');
      openScheda(r.id);
    }catch(e){ msg.className='err'; msg.textContent='Errore: '+(e.message||e); }
    finally{ $('#ocrCreate').disabled=false; }
  };
}

/* ---------- Avanzamento lavori ---------- */
const operatori=()=>{ try{return JSON.parse(localStorage.getItem('ELIP_OPERATORI')||'[]');}catch(e){return[];} };
const saveOperatori=list=>localStorage.setItem('ELIP_OPERATORI',JSON.stringify(list));
function phaseStats(rows){
  const active=rows.filter(r=>r.checked);
  const done=active.filter(r=>r.dataUscita).length;
  const pct=active.length?Math.round(done/active.length*100):0;
  const current=active.find(r=>!r.dataUscita)||active[active.length-1]||null;
  let alarm=false;
  if(current && current.dataEntrata && !current.dataUscita){
    const days=(Date.now()-new Date(current.dataEntrata).getTime())/86400000;
    alarm=days>7;
  }
  return {active,done,pct,current,alarm};
}
function renderAvanzamento(){
  view={name:'avanzamento'}; saveView(); setNav('avanzamento');
  const list=records.filter(r=>r.statoPratica==='In lavorazione');
  const cards=list.map(r=>{
    const b=phaseBlock(r.id);
    const rows=b?b.rows:FASI.map(([code,description],i)=>({code,description,position:i,checked:false,ore:'',addetto:'',dataEntrata:'',dataUscita:'',prezzo:''}));
    const st=phaseStats(rows);
    return `<div class="card">
      <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center">
        ${thumbHtml(r)}
        <div style="flex:1;min-width:200px">
          <div class="cliente">${esc(up(r.cliente))}</div>
          <div class="dataIngresso">${esc(fmtDate(r.dataApertura||r.dataArrivo))}</div>
          <div>${esc(up(r.descrizione))} ${esc(up(r.modello))}</div>
        </div>
        <div class="cassetto">${esc(up(r.cassetto))}</div>
        <div style="min-width:170px">
          <div class="progress"><i style="width:${st.pct}%"></i></div>
          <div><b>${st.pct}%</b>${st.current?` — RIP${esc(st.current.code)} ${esc(up(st.current.addetto))}`:''}
          ${st.alarm?'<span class="alarm">Ferma da più di 7 giorni</span>':''}</div>
        </div>
        <button class="btn" data-avanz="${esc(r.id)}">Apri</button>
      </div>
      ${st.active.map(p=>`<div style="margin-top:10px">
          <b>RIP${esc(p.code)}</b> ${esc(p.description)}
          <div class="progress" style="margin-top:4px"><i style="width:${st.pct}%"></i></div>
          <div>Avanzamento scheda ${st.pct}%</div>
        </div>`).join('')}
    </div>`;
  }).join('');
  $('#main').innerHTML=topbar('Avanzamento lavori')+(cards||'<div class="card">Nessuna lavorazione in corso</div>');
  bindTopbar(); bindPhotoClicks($('#main')); hydrateThumbs($('#main'));
  $$('[data-avanz]').forEach(b=>b.onclick=()=>openAvanzamento(b.dataset.avanz));
}
function openAvanzamento(id){
  view={name:'avanzamento-scheda',id}; saveView(); setNav('avanzamento');
  const r=recById(id); if(!r){ renderAvanzamento(); return; }
  const b=phaseBlock(id);
  const rows=b?b.rows:FASI.map(([code,description],i)=>({code,description,position:i,checked:false,ore:'',addetto:'',dataEntrata:'',dataUscita:'',prezzo:''}));
  const ops=operatori();
  const total=phaseTotal(rows);
  $('#main').innerHTML=topbar('Avanzamento lavori')+`
  <div class="card">
    <div class="cliente" style="font-size:20px">${esc(up(r.cliente))}</div>
    <div>${esc(fmtDate(r.dataApertura||r.dataArrivo))} — ${esc(up(r.descrizione))} ${esc(up(r.modello))}</div>
    <div class="cassetto">${esc(up(r.cassetto))}</div>
    <div class="bar">
      <input id="newOperatore" placeholder="Operatore" style="max-width:260px">
      <button class="btn ghost" id="addOperatore">Aggiungi operatore</button>
      ${ops.map(o=>`<span class="stato lavorazione">${esc(o)} <button type="button" data-delop="${esc(o)}" style="border:0;background:none;font-weight:800">×</button></span>`).join('')}
    </div>
    <div class="tableWrap"><table class="phaseTable">
      <thead><tr><th>COD</th><th>Descrizione</th><th>X</th><th>Ore</th><th>Addetto</th><th>Data entrata</th><th>Data uscita</th><th>Prezzo</th></tr></thead>
      <tbody>${rows.map((p,i)=>`<tr>
        <td><b>RIP${esc(p.code)}</b></td>
        <td>${esc(p.description)}</td>
        <td><input type="checkbox" data-f="checked" data-i="${i}" ${p.checked?'checked':''} style="width:auto"></td>
        <td><input data-f="ore" data-i="${i}" value="${esc(p.ore)}" inputmode="decimal"></td>
        <td><input data-f="addetto" data-i="${i}" value="${esc(up(p.addetto))}" list="operatoriList"></td>
        <td><input type="date" data-f="dataEntrata" data-i="${i}" value="${esc(String(p.dataEntrata).slice(0,10))}"></td>
        <td><input type="date" data-f="dataUscita" data-i="${i}" value="${esc(String(p.dataUscita).slice(0,10))}"></td>
        <td><input data-f="prezzo" data-i="${i}" value="${esc(p.prezzo)}" inputmode="decimal"></td>
      </tr>`).join('')}</tbody>
    </table></div>
    <datalist id="operatoriList">${ops.map(o=>`<option value="${esc(o)}">`).join('')}</datalist>
    <div class="bar">
      <b>Totale preventivo: <span id="avTotal">${esc(money(total))}</span></b>
      <button class="btn orange" id="avSave">Salva avanzamento</button>
      <button class="btn ghost" id="avPdf">Scarica preventivo</button>
      <button class="btn ghost" id="avBack">Indietro</button>
    </div>
    <div id="avMsg"></div>
  </div>`;
  bindTopbar();
  const collect=()=>rows.map((p,i)=>{
    const get=f=>$(`[data-f="${f}"][data-i="${i}"]`);
    return {...p, checked:get('checked').checked, ore:get('ore').value.trim(),
      addetto:up(get('addetto').value), dataEntrata:get('dataEntrata').value,
      dataUscita:get('dataUscita').value, prezzo:get('prezzo').value.trim()};
  });
  const refreshTotal=()=>{ $('#avTotal').textContent=money(phaseTotal(collect())); };
  $$('[data-f]').forEach(el=>el.addEventListener('input',refreshTotal));
  $('#addOperatore').onclick=()=>{
    const v=up($('#newOperatore').value); if(!v) return;
    const list=operatori(); if(!list.includes(v)) list.push(v);
    saveOperatori(list); openAvanzamento(id);
  };
  $$('[data-delop]').forEach(b=>b.onclick=()=>{
    saveOperatori(operatori().filter(o=>o!==b.dataset.delop)); openAvanzamento(id);
  });
  $('#avBack').onclick=renderAvanzamento;
  $('#avPdf').onclick=()=>downloadPreventivo(r, collect());
  $('#avSave').onclick=async()=>{
    const msg=$('#avMsg'); msg.className=''; msg.textContent='Salvataggio…';
    $('#avSave').disabled=true;
    try{
      const newRows=collect();
      const tot=phaseTotal(newRows);
      const existing=(quotesByRecord.get(id)||[]);
      let quote=existing.find(q=>String(q.notes||'').includes('ELIP_PHASE2'))||existing[0]||null;
      const vat=Math.round(tot*22)/100;
      if(!quote){
        const {data,error}=await sb.from('quotes').insert({
          record_id:String(id),status:'BOZZA',notes:phase2Notes('',newRows),
          subtotal_ex_vat:tot,vat_rate:22,vat_total:vat,grand_total:tot+vat,progress_percent:0,
        }).select('*').single();
        if(error) throw error; quote=data;
      }else{
        const {error}=await sb.from('quotes').update({
          notes:phase2Notes(quote.notes,newRows),
          subtotal_ex_vat:tot,vat_rate:22,vat_total:vat,grand_total:tot+vat,
        }).eq('id',quote.id);
        if(error) throw error;
      }
      const upd={importoConcordato:tot};
      if(tot>0 || newRows.some(x=>x.checked)){
        if(!r.dataAccettazione) upd.dataAccettazione=today();
        if(!r.dataScadenza) upd.dataScadenza=upd.dataAccettazione||r.dataAccettazione||today();
      }
      const {error:e2}=await sb.from('records').update(upd).eq('id',String(id));
      if(e2) throw e2;
      try{ localStorage.setItem('ELIP_PHASE2_ROWS_'+id,
        btoa(unescape(encodeURIComponent(JSON.stringify({rows:newRows,savedAt:new Date().toISOString()}))))); }catch(e){}
      await loadData();
      msg.className='ok'; msg.textContent='Avanzamento salvato';
      openAvanzamento(id);
    }catch(e){ msg.className='err'; msg.textContent='Errore: '+(e.message||e); }
    finally{ $('#avSave').disabled=false; }
  };
}
async function preventivoPdfBlob(r, rows){
  const selected=rows.filter(p=>p.checked);
  const tot=selected.length?phaseTotal(rows):(Number(r.importoConcordato)||0);
  const iva=Math.round(tot*22)/100;
  const totale=Math.round((tot+iva)*100)/100;
  const fmt=v=>Number(v||0).toLocaleString('it-IT',{minimumFractionDigits:2,maximumFractionDigits:2});
  const cliente=up(r.cliente), telefono=up(r.telefono);
  const descrizione=[up(r.descrizione),up(r.modello)].filter(Boolean).join(' ');
  let logo=null;
  try{
    const res=await fetch('logo-elip.jpg');
    if(res.ok) logo=new Uint8Array(await res.arrayBuffer());
  }catch(e){}
  return buildPreventivoPdf({cliente,telefono,descrizione,selected,tot,iva,totale,fmt,logo,data:fmtDate(today())});
}
let pdfJsPromise=null;
function loadPdfJs(){
  if(window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if(pdfJsPromise) return pdfJsPromise;
  pdfJsPromise=new Promise((res,rej)=>{
    const s=document.createElement('script');
    s.src='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    s.onload=()=>{ window.pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; res(window.pdfjsLib); };
    s.onerror=rej;
    document.head.appendChild(s);
  });
  return pdfJsPromise;
}
async function renderPdfFirstPage(blob){
  const lib=await loadPdfJs();
  const data=await blob.arrayBuffer();
  const pdf=await lib.getDocument({data}).promise;
  const page=await pdf.getPage(1);
  const viewport=page.getViewport({scale:2});
  const canvas=document.createElement('canvas');
  canvas.width=viewport.width; canvas.height=viewport.height;
  await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
  return canvas.toDataURL('image/png');
}
async function downloadPreventivo(r, rows){
  const cliente=up(r.cliente);
  const blob=await preventivoPdfBlob(r, rows);
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download='preventivo-'+(cliente.replace(/[^A-Z0-9]+/g,'-')||'cliente')+'.pdf';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);
}
function buildPreventivoPdf(d){
  const ops=[];
  const num=v=>Number(v).toFixed(2).replace(/\.?0+$/,'');
  const txt=s=>String(s??'').replace(/€/g,'EUR').replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-')
    .replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)')
    .replace(/[^\x20-\x7E]/g,c=>'\\'+c.charCodeAt(0).toString(8).padStart(3,'0'));
  const text=(s,x,y,size=9,bold=false,align='left')=>{
    s=String(s??''); if(!s) return;
    let tx=x; const w=s.length*size*(bold?0.58:0.52);
    if(align==='center') tx=x-w/2; if(align==='right') tx=x-w;
    ops.push(`BT /${bold?'F2':'F1'} ${size} Tf 0 0 0 rg ${num(tx)} ${num(y)} Td (${txt(s)}) Tj ET`);
  };
  const line=(x1,y1,x2,y2,w=0.7)=>ops.push(`${w} w 0 0 0 RG ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  const rect=(x,y,w,h,fill=null,r=0)=>{
    if(fill) ops.push(`${fill} rg`);
    ops.push('0 0 0 RG 0.8 w');
    if(r>0){
      const k=r*0.5523;
      ops.push(`${num(x+r)} ${num(y)} m ${num(x+w-r)} ${num(y)} l ${num(x+w-r+k)} ${num(y)} ${num(x+w)} ${num(y+r-k)} ${num(x+w)} ${num(y+r)} c ${num(x+w)} ${num(y+h-r)} l ${num(x+w)} ${num(y+h-r+k)} ${num(x+w-r+k)} ${num(y+h)} ${num(x+w-r)} ${num(y+h)} c ${num(x+r)} ${num(y+h)} l ${num(x+r-k)} ${num(y+h)} ${num(x)} ${num(y+h-r+k)} ${num(x)} ${num(y+h-r)} c ${num(x)} ${num(y+r)} l ${num(x)} ${num(y+r-k)} ${num(x+r-k)} ${num(y)} ${num(x+r)} ${num(y)} c ${fill?'B':'S'}`);
    }else ops.push(`${num(x)} ${num(y)} ${num(w)} ${num(h)} re ${fill?'B':'S'}`);
  };
  const cell=(x,y,w,h,label,value='',fill=null,vsize=10,bold=false,align='center')=>{
    rect(x,y,w,h,fill,4);
    if(label) text(label,x+3,y+h-8,5.2,false);
    if(value) text(value,align==='center'?x+w/2:x+5,y+6,vsize,bold,align);
  };
  const wrap=(s,max)=>{
    const words=String(s||'').split(/\s+/).filter(Boolean), out=[]; let cur='';
    for(const w of words){
      if((cur+' '+w).trim().length>max && cur){ out.push(cur); cur=w; }
      else cur=(cur+' '+w).trim();
      while(cur.length>max){ out.push(cur.slice(0,max)); cur=cur.slice(max); }
    }
    if(cur) out.push(cur);
    return out.length?out:[''];
  };
  const TEAL='0.85 0.93 0.92';
  /* intestazione — geometria dal preventivo originale TeamSystem */
  if(d.logo) ops.push(`q 258 0 0 57 20 767.8 cm /Im1 Do Q`);
  else { text('ELIP TAGLIENTE',20,775,24,true); text('MOTORI ELETTRICI',20,755,11,true); }
  text('Elip Tagliente Srl',20.4,746.3,11,true);
  text('Via Conchia, 54/E - 70043 Monopoli (BA)',20.4,739.4,8);
  text('Tel. 080.777.090 Fax 080.887.67.56',20.4,732.2,8);
  text('e-mail: info@eliptagliente.it Pec: eliptagliente@pec.it',20.4,725,8);
  text('Sdi:M5UXCR1 Internet: www.eliptagliente.it',20.4,717.8,8);
  text('C.F./P.Iva 04386020723 Reg. imprese BA-04386020723',20.4,710.5,8);
  rect(314.6,722.9,265.9,105.4,null,7);
  text('SPETT.LE',321.3,810,6.5);
  wrap(d.cliente,38).slice(0,3).forEach((l,i)=>text(l,324.5,779.3-i*24,11.5));
  /* dati documento */
  const r1x=[18,96.7,142.7,185,227.5,269.4,377.5,468.2,546.9,580.5];
  const r1l=['COD.CLIENTE','IVA','ZONA','AGENTE','CATEG.','PARTITA IVA','NUMERO DOCUMENTO','DATA DOCUMENTO','PAG.'];
  const r1v=['','','','','','', '',d.data,'1'];
  const r1f=[null,null,null,null,null,null,TEAL,TEAL,null];
  r1l.forEach((l,i)=>{
    const x=r1x[i], w=r1x[i+1]-r1x[i];
    rect(x,679.6,w,23.2,r1f[i],4);
    text(l,x+3.7,695.6,5.5);
    if(r1v[i]) text(r1v[i],x+w/2,683.3,10.5,false,'center');
  });
  rect(18,655.6,235.5,24,null,4); text('CONDIZIONI DI PAGAMENTO',21.7,671.6,5.5);
  rect(253.5,655.6,327,24,null,4); text("BANCA D'APPOGGIO",257.2,671.6,5.5);
  rect(18,632.4,125.4,23.2,null,4); text('TELEFONO',21.7,647.6,5.5);
  if(d.telefono) text(d.telefono,25,636.1,10.5);
  rect(143.4,632.4,118,23.2,null,4); text('CODICE FISCALE',147.1,647.6,5.5);
  rect(261.4,632.4,115.3,23.2,null,4); text('VALUTA',265.1,647.6,5.5); text('Euro',265,636.1,10.5);
  rect(376.7,632.4,203.8,23.2,TEAL,4); text('TIPO DOCUMENTO',380.4,647.6,5.5); text('PREVENTIVO',385,636.1,10.5);
  /* righe */
  const colX=[18.7,116.6,299.2,313.6,377.6,445.7,469.8,493.6,560.9,580.5];
  const heads=['CODICE ARTICOLO','D E S C R I Z I O N E','U.M.',"QUANTITA'",'PREZZO UNITARIO','SC.1%','SC.2%','IMPORTO NETTO','IVA'];
  rect(18.7,269.2,561.8,358.1,null,6);
  colX.forEach((cx,i)=>{ if(i>0) line(cx,269.2,cx,627.3,0.6); });
  const fitText=(s,cx,y,size,maxW)=>{
    let sz=size;
    while(sz>5 && s.length*sz*0.62>maxW) sz-=0.5;
    text(s,cx,y,sz,false,'center');
  };
  heads.forEach((h,i)=>fitText(h,(colX[i]+colX[i+1])/2,613.8,i===1?6.5:7,colX[i+1]-colX[i]-4));
  line(18.7,610.2,580.5,610.2,0.6);
  let y=601.8;
  const drawRow=(code,desc,price)=>{
    const lines=wrap(desc,29);
    if(code) text(code,19.5,y,9,true);
    lines.forEach((l,i)=>text(l,119,y-i*12,9,true));
    text('NR',302.2,y,9,true);
    text('1,000',374,y,9,true,'right');
    if(price!==null && price!==undefined){
      text(d.fmt(price),441,y,9,true,'right');
      text(d.fmt(price),556,y,9,true,'right');
    }
    text('22',579.5,y,9,true,'right');
    y-=Math.max(12,lines.length*12);
  };
  drawRow('',d.descrizione,d.tot);
  if(d.selected.length){ text('DA RIPARARE CON',119,y,9,true); y-=12; }
  for(const p of d.selected) drawRow('RIP'+p.code,String(p.description||'').toUpperCase(),null);
  text('TEMPI DI CONSEGNA 12/15 GG.LAV.',119,y,9,true);
  /* totali */
  rect(18,161.8,209.3,103.5,null,6);
  line(112.3,161.8,112.3,265.3,0.6); line(147.2,161.8,147.2,265.3,0.6);
  text('IMPONIBILE',65.2,259.8,5.5,false,'center');
  text('AL.IVA',129.8,259.8,5.5,false,'center');
  text('IMPORTO IVA',187.3,259.8,5.5,false,'center');
  text(d.fmt(d.tot),97,239.8,11,false,'right');
  text('22',129.8,239.8,10,false,'center');
  text(d.fmt(d.iva),217,239.8,11,false,'right');
  text(d.fmt(d.tot),97,167.8,11,false,'right');
  text('TOT',129.8,167.8,9,false,'center');
  text(d.fmt(d.iva),217,167.8,11,false,'right');
  const tcell=(x,w,label,value=null)=>{
    rect(x,232.3,w,33,null,4);
    if(label) text(label,x+w/2,259.8,5.5,false,'center');
    if(value!==null) text(value,x+w-18.6,239.8,11,false,'right');
  };
  tcell(227.3,98.3,'TOTALE MERCE',d.fmt(d.tot));
  tcell(325.6,59.1,'% SCONTO');
  tcell(384.7,91.1,'IMPORTO SCONTO');
  tcell(475.8,104.7,'NETTO MERCE',d.fmt(d.tot));
  const bcell=(x,w,label)=>{
    rect(x,198.1,w,34.2,null,4);
    if(label) text(label,x+w/2,223.8,5.5,false,'center');
  };
  bcell(227.3,72.2,'BOLLI'); bcell(299.5,69.9,'SPESE INCASSO'); bcell(369.4,67.5,''); bcell(436.9,64.4,'ABBUONO'); bcell(501.3,79.2,'ACCONTO');
  rect(227.3,161.8,175,36.3,TEAL,5);
  text('TOTALE A PAGARE',314.8,186.8,6,true,'center');
  text('EUR',259,167.8,10); text(d.fmt(d.totale),361,167.8,12,true,'right');
  rect(402.3,161.8,178.2,36.3,TEAL,5);
  text('TOTALE FATTURA',491.4,186.8,6,true,'center');
  text('EUR',433,167.8,10); text(d.fmt(d.totale),535,167.8,12,true,'right');
  rect(18,111.5,562.5,45.3,null,6); text('SCADENZE',22,153.8,5.5);
  rect(18,92.9,562.5,18.6,null,5); text('NOTE',22,104.8,5.5);
  text('Firma (per uso interno)',18,67.8,6); line(91,68.4,296,68.4,0.5);
  text('Firma per accettazione merci',282,67.8,6); line(370,68.4,573,68.4,0.5);
  const content=ops.join('\n');
  const enc=new TextEncoder();
  const parts=[]; const offsets=[]; let len=0;
  const push=b=>{ const u=typeof b==='string'?enc.encode(b):b; parts.push(u); len+=u.length; };
  const obj=(n,body)=>{ offsets[n]=len; push(`${n} 0 obj\n`); if(typeof body==='string') push(body); else body(); push('\nendobj\n'); };
  push('%PDF-1.4\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> ${d.logo?'/XObject << /Im1 7 0 R >>':''} >> /Contents 4 0 R >>`);
  obj(4,()=>{ push(`<< /Length ${enc.encode(content).length} >>\nstream\n`); push(content); push('\nendstream'); });
  obj(5,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  obj(6,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  let count=7;
  if(d.logo){
    obj(7,()=>{ push(`<< /Type /XObject /Subtype /Image /Width 1536 /Height 337 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${d.logo.length} >>\nstream\n`); push(d.logo); push('\nendstream'); });
    count=8;
  }
  const xref=len;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for(let i=1;i<count;i++) push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts,{type:'application/pdf'});
}

/* ---------- Stampa scheda riparazione (come il modulo cartaceo) ---------- */
let pdfLibPromise=null, schedaTplPromise=null;
function loadPdfLib(){
  if(window.PDFLib) return Promise.resolve(window.PDFLib);
  if(pdfLibPromise) return pdfLibPromise;
  pdfLibPromise=new Promise((res,rej)=>{
    const s=document.createElement('script');
    s.src='https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
    s.onload=()=>res(window.PDFLib);
    s.onerror=rej;
    document.head.appendChild(s);
  });
  return pdfLibPromise;
}
function loadSchedaTemplate(){
  if(schedaTplPromise) return schedaTplPromise;
  schedaTplPromise=fetch('scheda-template.b64').then(res=>{ if(!res.ok) throw new Error('template'); return res.text(); }).then(txt=>{
    const bin = atob(txt.replace(/\s/g,''));
    const bytes = new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
    return bytes.buffer;
  });
  return schedaTplPromise;
}
/* Grafica = modulo cartaceo originale identico; si scrivono solo i dati nelle celle */
async function buildSchedaPdfTemplate(d){
  const PDFLib = await loadPdfLib();
  const tpl = await loadSchedaTemplate();
  const src = await PDFLib.PDFDocument.load(tpl);
  const doc = await PDFLib.PDFDocument.create();
  const [page] = await doc.copyPages(src, [0]);
  doc.addPage(page);
  const H = 594.63;
  const bold = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
  const ink = PDFLib.rgb(0.07,0.07,0.07);
  const T = (s,x,yTop,size)=>{ s=String(s==null?'':s); if(!s) return; page.drawText(s,{x, y:H-yTop, size, font:bold, color:ink}); };
  const fit = (s,x,yTop,maxW,size)=>{ s=String(s||''); if(!s) return; let z=size; while(z>6 && bold.widthOfTextAtSize(s,z)>maxW) z-=0.5; T(s,x,yTop,z); };
  const right = (s,xRight,yTop,size)=>{ s=String(s||''); if(!s) return; T(s, xRight-bold.widthOfTextAtSize(s,size), yTop, size); };
  fit(d.cliente, 40, 62, 172, 11);
  fit(d.telefono, 255, 62, 72, 10);
  fit(d.data, 353, 62, 50, 9.5);
  fit(d.descrizione, 74, 86, 280, 10.5);
  T('1', 381, 86, 10.5);
  const ROWY = {'05':117.4,'29':142.7,'06':167.9,'07':193.2,'22':218.5,'01':243.7,'08':269.0,'02':294.2,'31':319.5,'32':344.7,'19':370.0,'20':395.2,'21':420.5,'23':445.7,'26':471.0,'30':496.3,'16':521.5};
  const byCode={}; d.rows.forEach(p=>{ byCode[p.code]=p; });
  Object.keys(ROWY).forEach(code=>{
    let p = byCode[code]||{};
    if(code==='01'){
      const a=byCode['01']||{}, b=byCode['01C']||{};
      const pr=(parseMoney(a.prezzo)||0)+(parseMoney(b.prezzo)||0);
      p = {checked:!!(a.checked||b.checked), ore:(b.checked?b.ore:a.ore)||'', testo:(b.checked?b.testo:a.testo)||'', prezzo:pr?String(pr):''};
    }
    const y0 = ROWY[code];
    if(p.checked) T('X', 219.9, y0+10.4, 11);
    if(p.ore){ const s=String(p.ore); T(s, 247.5-bold.widthOfTextAtSize(s,9.5)/2, y0+11, 9.5); }
    if(p.testo){
      const words=String(p.testo).toUpperCase().split(/\s+/); const lines=[]; let cur='';
      words.forEach(w=>{ const t=cur?cur+' '+w:w; if(bold.widthOfTextAtSize(t,8)>98 && cur){ lines.push(cur); cur=w; } else cur=t; });
      if(cur) lines.push(cur);
      lines.slice(0,2).forEach((ln,i)=>T(ln, 267, y0+8.5+i*9.5, 8));
    }
    const pr = parseMoney(p.prezzo);
    if(pr!==null) right(d.fmt(pr), 401, y0+11, 9.5);
  });
  if(d.tot>0) T(d.fmt(d.tot), 58, 559, 11);
  if(d.dataInvio) T(d.dataInvio, 93, 580, 9.5);
  if(d.dataConferma) T(d.dataConferma, 303, 580, 9.5);
  const bytes = await doc.save();
  return new Blob([bytes], {type:'application/pdf'});
}
async function schedaPdfBlob(r, rows){
  const tot = phaseTotal(rows);
  const fmt = v=>Number(v||0).toLocaleString('it-IT',{minimumFractionDigits:2,maximumFractionDigits:2});
  const d = {
    cliente:up(r.cliente), telefono:up(r.telefono), data:fmtDate(r.dataApertura||r.dataArrivo),
    descrizione:[up(r.descrizione), up(r.modello)].filter(Boolean).join(' '),
    rows, tot, fmt,
    dataInvio:fmtDate(r.dataScadenza), dataConferma:fmtDate(r.dataAccettazione),
  };
  try{ return await buildSchedaPdfTemplate(d); }catch(e){}
  let logo = null;
  try{
    const res = await fetch('logo-elip.jpg');
    if(res.ok) logo = new Uint8Array(await res.arrayBuffer());
  }catch(e){}
  return buildSchedaPdf({...d, logo});
}
async function downloadSchedaPdf(r, rows){
  const blob = await schedaPdfBlob(r, rows);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'scheda-riparazione-'+(up(r.cliente).replace(/[^A-Z0-9]+/g,'-')||'cliente')+'.pdf';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href), 4000);
}
function buildSchedaPdf(d){
  const ops = [];
  const num = v=>Number(v).toFixed(2).replace(/\.?0+$/,'');
  const txt = s=>String(s??'').replace(/€/g,'EUR').replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-')
    .replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)')
    .replace(/[^\x20-\x7E]/g,c=>'\\'+c.charCodeAt(0).toString(8).padStart(3,'0'));
  const text = (s,x,y,size=9,bold=false,align='left')=>{
    s = String(s??''); if(!s) return;
    let tx = x; const w = s.length*size*(bold?0.58:0.52);
    if(align==='center') tx = x-w/2; if(align==='right') tx = x-w;
    ops.push(`BT /${bold?'F2':'F1'} ${size} Tf 0 0 0 rg ${num(tx)} ${num(y)} Td (${txt(s)}) Tj ET`);
  };
  const line = (x1,y1,x2,y2,w=0.7)=>ops.push(`${w} w 0 0 0 RG ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  const rect = (x,y,w,h)=>ops.push(`0 0 0 RG 0.8 w ${num(x)} ${num(y)} ${num(w)} ${num(h)} re S`);
  const wrap = (s,max)=>{
    const words = String(s||'').split(/\s+/).filter(Boolean), out = []; let cur = '';
    for(const w of words){
      if((cur+' '+w).trim().length>max && cur){ out.push(cur); cur = w; }
      else cur = (cur+' '+w).trim();
      while(cur.length>max){ out.push(cur.slice(0,max)); cur = cur.slice(max); }
    }
    if(cur) out.push(cur);
    return out.length?out:[''];
  };
  const wrapW = (s,maxW,size)=>{
    const cw = size*0.62;
    const words = String(s||'').split(/\s+/).filter(Boolean), out = []; let cur = '';
    const fits = t=>t.length*cw<=maxW;
    for(const w of words){
      const t = cur?cur+' '+w:w;
      if(fits(t)||!cur) cur = t; else { out.push(cur); cur = w; }
      while(!fits(cur) && cur.length>1){ const n = Math.max(1, Math.floor(maxW/cw)); out.push(cur.slice(0,n)); cur = cur.slice(n); }
    }
    if(cur) out.push(cur);
    return out.length?out:[''];
  };
  const field = (x,y,w,h,label,value,vsize=11)=>{
    rect(x,y,w,h);
    if(label) text(label, x+4, y+h-9, 6);
    if(value) text(value, x+4, y+7, vsize, true);
  };
  /* intestazione */
  if(d.logo) ops.push(`q 258 0 0 57 26 746 cm /Im1 Do Q`);
  else { text('ELIP TAGLIENTE',28,775,24,true); text('MOTORI ELETTRICI',28,755,11,true); }
  text('Via Conchia, 54/E - 70043 Monopoli (BA)', 567, 792, 6.5, false, 'right');
  text('Tel. 080.777.090 - 080.887.67.56', 567, 783, 6.5, false, 'right');
  text('e-mail: info@eliptagliente.it - Pec: eliptagliente@pec.it', 567, 774, 6.5, false, 'right');
  text('Sdi: M5UXCR1 - Internet: www.eliptagliente.it', 567, 765, 6.5, false, 'right');
  /* campi sopra */
  field(28, 664, 302, 36, 'CLIENTE', d.cliente);
  field(330, 664, 128, 36, 'TELEFONO', d.telefono);
  field(458, 664, 109, 36, 'DATA', d.data);
  field(28, 628, 430, 36, 'DESCRIZIONE/TIPO', d.descrizione);
  field(458, 628, 109, 36, 'Q.TA', '1');
  /* tabella lavori — voci e testi identici al modulo cartaceo originale */
  const FORM = [
   ['05','SMONTAGGIO COMPLETO DEL MOTORE SISTEMATICO'],
   ['29','LAVAGGIO COMPONENTI, E TRATTAMENTO TERMICO AVVOLGIMENTI'],
   ['06','VERIFICHE MECCANICHE ALBERI E ALLOGIAMENTO CUSCINETTI E VERIFICHE ELETTRICHE AVVOLGIMENTI'],
   ['07','TORNITURA, SMICATURA ED EQUILIBRATURA ROTORE'],
   ['22','SOSTITUZIONE COLLETTORE CON RECUPERO AVVOLGIMENTO'],
   ['01','AVVOLGIMENTO INDOTTO CON SOSTITUZIONE COLLETTORE'],
   ['08','ISOLAMENTO STATORE'],
   ['02','AVVOLGIMENTO STATORE'],
   ['31','LAVORAZIONI MECCANICHE ALBERO'],
   ['32','LAVORAZIONI MECCANICHE FLANGE'],
   ['19','SOSTITUZIONE SPAZZOLE'],
   ['20','SOSTITUZIONE MOLLE PREMISPAZZOLE'],
   ['21','SOSTITUZIONE CUSCINETTI'],
   ['23','SOSTITUZIONE TENUTA MECCANICA'],
   ['26','SOSTITUZIONE GUARNIZIONI/ PARAOLIO'],
   ['30','MONTAGGIO, COLLAUDO E VERNICIATURA'],
   ['16','RICAMBI VARI'],
  ];
  const byCode = {}; d.rows.forEach(p=>{ byCode[p.code]=p; });
  const formRows = FORM.map(([code,description])=>{
    if(code==='01'){
      const a=byCode['01']||{}, b=byCode['01C']||{};
      const pr=(parseMoney(a.prezzo)||0)+(parseMoney(b.prezzo)||0);
      return {code, description, checked:!!(a.checked||b.checked), ore:(b.checked?b.ore:a.ore)||'', testo:(b.checked?b.testo:a.testo)||'', prezzo:pr?String(pr):''};
    }
    const p=byCode[code]||{};
    return {code, description, checked:!!p.checked, ore:p.ore||'', testo:p.testo||'', prezzo:p.prezzo||''};
  });
  const cols = [28, 62, 276, 300, 342, 480, 567];
  const heads = ['COD','DESCRIZIONE LAVORI','X','ORE','DESCRIZIONE/COD.','PREZZO'];
  const topY = 628, headH = 22, rowH = 20;
  const rowsY = topY-headH, bottomY = rowsY - formRows.length*rowH;
  rect(28, bottomY, 539, topY-bottomY);
  line(28, rowsY, 567, rowsY, 0.8);
  for(let i=1;i<cols.length-1;i++) line(cols[i], bottomY, cols[i], topY, 0.6);
  heads.forEach((h,i)=>text(h, (cols[i]+cols[i+1])/2, rowsY+8, 6.5, false, 'center'));
  formRows.forEach((p,i)=>{
    const yTop = rowsY - i*rowH, yBase = yTop-14;
    if(i>0) line(28, yTop, 567, yTop, 0.5);
    text(p.code, 31, yBase, 8.5, true);
    wrapW(p.description, 203, 8).slice(0,2).forEach((l,j)=>text(l, 65, yTop-9-j*9, 8, false));
    if(p.checked) text('X', (cols[2]+cols[3])/2, yTop-13, 11, true, 'center');
    if(p.ore) text(String(p.ore), (cols[3]+cols[4])/2, yBase, 9, false, 'center');
    wrapW(up(p.testo), 128, 8).slice(0,2).forEach((l,j)=>text(l, 345, yTop-9-j*9, 8, false));
    const pr = parseMoney(p.prezzo);
    if(pr!==null) text(d.fmt(pr), 564, yBase, 9, false, 'right');
  });
  /* fondo */
  const yP = bottomY-34;
  text('PREVENTIVO', 28, yP, 11, true);
  text('EUR '+d.fmt(d.tot), 118, yP, 12, true);
  line(112, yP-3, 300, yP-3, 0.6);
  const yD = yP-34;
  rect(28, yD-2, 9, 9);
  text('INVIATO IN DATA', 42, yD, 9.5, true);
  if(d.dataInvio) text(d.dataInvio, 140, yD, 10, true);
  line(136, yD-3, 280, yD-3, 0.6);
  rect(310, yD-2, 9, 9);
  text('CONFERMATO IN DATA', 324, yD, 9.5, true);
  if(d.dataConferma) text(d.dataConferma, 452, yD, 10, true);
  line(448, yD-3, 567, yD-3, 0.6);
  const content = ops.join('\n');
  const enc = new TextEncoder();
  const parts = []; const offsets = []; let len = 0;
  const push = b=>{ const u = typeof b==='string'?enc.encode(b):b; parts.push(u); len += u.length; };
  const obj = (n,body)=>{ offsets[n]=len; push(`${n} 0 obj\n`); if(typeof body==='string') push(body); else body(); push('\nendobj\n'); };
  push('%PDF-1.4\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> ${d.logo?'/XObject << /Im1 7 0 R >>':''} >> /Contents 4 0 R >>`);
  obj(4,()=>{ push(`<< /Length ${enc.encode(content).length} >>\nstream\n`); push(content); push('\nendstream'); });
  obj(5,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  obj(6,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  let count = 7;
  if(d.logo){
    obj(7,()=>{ push(`<< /Type /XObject /Subtype /Image /Width 1536 /Height 337 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${d.logo.length} >>\nstream\n`); push(d.logo); push('\nendstream'); });
    count = 8;
  }
  const xref = len;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for(let i=1;i<count;i++) push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts,{type:'application/pdf'});
}

/* ---------- Preventivo in scheda (visibile a tutti, modifica con password) ---------- */
function preventivoSchedaHtml(r){
  const b = phaseBlock(r.id);
  if(!b || !b.rows.some(x=>x.checked)) return '';
  const tot = phaseTotal(b.rows);
  return `<div class="card"><h2>Preventivo</h2>
    <img id="pvPreviewImg" alt="" style="display:none;width:100%;cursor:pointer;border:1px solid var(--line);border-radius:8px">
    <div class="bar"><b style="font-size:19px">Totale preventivo: ${esc(money(tot))}</b>
    <button class="btn ghost" type="button" id="pvCliente">Preventivo cliente</button>
    <button class="btn orange" type="button" id="pvUnlock">Sblocca</button>
    <button class="btn danger" type="button" id="pvDelete">Elimina preventivo</button></div>
  </div>`;
}

/* ---------- Crea preventivo (protetta da password) ---------- */
let preventivoQ = '';
function preventivoResults(){
  const q = norm(preventivoQ).split(/\s+/).filter(Boolean);
  if(!q.length) return [];
  return records.filter(r=>{
    const hay = norm([r.cliente, r.descrizione].join(' '));
    return q.every(t=>hay.includes(t));
  });
}
function renderPreventivo(){
  view = {name:'preventivo'}; saveView(); setNav('preventivo');
  $('#main').innerHTML = topbar('Crea preventivo') + `
  <div class="card">
    <div class="field"><label>Cerca scheda</label><input id="pQ" value="${esc(preventivoQ)}" placeholder="Cliente, descrizione"></div>
  </div>
  <div id="preventivoResults"></div>`;
  bindTopbar();
  const draw = ()=>{
    const list = preventivoResults();
    $('#preventivoResults').innerHTML = !preventivoQ.trim() ? '' :
      (!list.length ? '<div class="card">Nessuna scheda</div>' :
      `<div class="card"><div class="tableWrap"><table>
        <thead><tr><th>Foto</th><th>Cliente</th><th>Descrizione</th><th>Data apertura</th><th>Stato</th><th></th></tr></thead>
        <tbody>${list.map(r=>{ const hp = hasPreventivo(r.id); const p = hp || hasP(r); return `<tr>
          <td>${thumbHtml(r)}</td>
          <td><div class="cliente">${esc(up(r.cliente))}${p?'<span class="pBadge">P</span>':''}</div></td>
          <td>${esc(up(r.descrizione))}</td>
          <td>${esc(fmtDate(r.dataApertura||r.dataArrivo))}</td>
          <td><span class="stato ${statoClass(r.statoPratica)}">${esc(r.statoPratica||'')}</span></td>
          <td><button class="btn orange small" data-prev-scheda="${esc(r.id)}">${hp?'Apri preventivo':'Crea preventivo'}</button></td>
        </tr>`; }).join('')}</tbody></table></div></div>`);
    bindPhotoClicks($('#preventivoResults')); hydrateThumbs($('#preventivoResults'));
    $$('[data-prev-scheda]').forEach(b=>b.onclick=()=>openPreventivo(b.dataset.prevScheda));
  };
  $('#pQ').addEventListener('input', e=>{ preventivoQ = e.target.value; draw(); });
  draw();
}
function openPreventivo(id){
  view = {name:'preventivo-scheda', id}; saveView(); setNav('preventivo');
  const r = recById(id); if(!r){ renderPreventivo(); return; }
  const b = phaseBlock(id);
  const rows = b ? b.rows : FASI.map(([code,description],i)=>({code,description,position:i,checked:false,ore:'',addetto:'',dataEntrata:'',dataUscita:'',prezzo:'',testo:''}));
  const total = phaseTotal(rows);
  $('#main').innerHTML = topbar('Crea preventivo') + `
  <div class="card">
    <div class="cliente" style="font-size:20px">${esc(up(r.cliente))}</div>
    <div>${esc(fmtDate(r.dataApertura||r.dataArrivo))} — ${esc(up(r.descrizione))} ${esc(up(r.modello))}</div>
    <div class="cassetto">${esc(up(r.cassetto))}</div>
    <div class="tableWrap"><table class="phaseTable pvEdit">
      <thead><tr><th>X</th><th>COD</th><th>Descrizione</th><th>Ore</th><th>Testo libero</th><th>Prezzo</th></tr></thead>
      <tbody>${rows.map((p,i)=>`<tr>
        <td><input type="checkbox" data-pf="checked" data-i="${i}" ${p.checked?'checked':''} style="width:28px;height:28px"></td>
        <td><b>RIP${esc(p.code)}</b></td>
        <td>${esc(p.description)}</td>
        <td><input data-pf="ore" data-i="${i}" value="${esc(p.ore)}" inputmode="decimal"></td>
        <td><input data-pf="testo" data-i="${i}" value="${esc(up(p.testo))}"></td>
        <td><input data-pf="prezzo" data-i="${i}" value="${esc(pvFmt(p.prezzo))}" inputmode="decimal"></td>
      </tr>`).join('')}</tbody>
    </table></div>
    <div class="bar">
      <b>Totale preventivo: <span id="pvTotal">${esc(fmtEuro0(total))}</span></b>
      <button class="btn orange" id="pvSave">Salva preventivo</button>
      <button class="btn ghost" id="pvPdf">Scarica preventivo</button>
      <label class="btn ghost" style="margin:0"><span id="pvOcrLabel">OCR</span><input id="pvOcr" type="file" accept="image/*" hidden></label>
      <button class="btn ghost" id="pvBack">Indietro</button>
    </div>
    <div id="pvMsg"></div>
  </div>`;
  bindTopbar();
  const collect = ()=>rows.map((p,i)=>{
    const get = f=>$(`[data-pf="${f}"][data-i="${i}"]`);
    return {...p, checked:get('checked').checked, ore:get('ore').value.trim(),
      testo:up(get('testo').value), prezzo:get('prezzo').value.trim()};
  });
  const refreshTotal = ()=>{ $('#pvTotal').textContent = fmtEuro0(phaseTotal(collect())); };
  $$('[data-pf="prezzo"]').forEach(el=>el.addEventListener('blur', ()=>{ if(el.value.trim()) el.value = pvFmt(el.value); }));
  $$('[data-pf]').forEach(el=>el.addEventListener('input', refreshTotal));
  $$('[data-pf="checked"]').forEach(el=>el.addEventListener('change', ()=>{
    if(!el.checked){ const p = $(`[data-pf="prezzo"][data-i="${el.dataset.i}"]`); if(p) p.value=''; }
    refreshTotal();
  }));
  $('#pvOcr').addEventListener('change', async e=>{
    const file = e.target.files[0]; e.target.value='';
    if(!file) return;
    const lbl = $('#pvOcrLabel'); const lbl0 = lbl.textContent;
    lbl.textContent='Lettura in corso…';
    try{
      const image = await toDataUrl(file);
      const {data:{session:s}} = await sb.auth.getSession();
      const headers = {'Content-Type':'application/json','apikey':window.SUPABASE_ANON_KEY,'Authorization':'Bearer '+(s?s.access_token:'')};
      const ctl = new AbortController(); const timer = setTimeout(()=>ctl.abort(), 45000);
      const res = await fetch(window.SUPABASE_URL+'/functions/v1/officina-scheda-ocr', {method:'POST', headers, body:JSON.stringify({image}), signal:ctl.signal}).finally(()=>clearTimeout(timer));
      const j = await res.json();
      const x = (j && j.data) || {};
      const fasi = Array.isArray(x.fasi) ? x.fasi : [];
      if(!fasi.length && !x.totale) throw new Error('vuoto');
      const setF = (i,f,v)=>{ const el = $(`[data-pf="${f}"][data-i="${i}"]`); if(el) el.value = v; };
      const idxOf = cod=>rows.findIndex(r=>r.code===String(cod||'').toUpperCase());
      let anyPrice = false;
      fasi.forEach(f=>{ if(parseMoney(f.prezzo)!==null) anyPrice = true; });
      fasi.forEach(f=>{
        const i = idxOf(f.cod); if(i<0) return;
        const chk = $(`[data-pf="checked"][data-i="${i}"]`);
        if(chk && f.x) chk.checked = true;
        if(f.ore) setF(i,'ore',f.ore);
        if(f.testo) setF(i,'testo',f.testo);
        if(f.prezzo) setF(i,'prezzo',pvFmt(f.prezzo));
      });
      let totNote = '';
      const tot = parseMoney(x.totale);
      if(tot!==null && tot>0 && !anyPrice){
        const checkedIdx = fasi.filter(f=>f.x).map(f=>idxOf(f.cod)).filter(i=>i>=0);
        const target = checkedIdx.length ? Math.max(...checkedIdx) : idxOf('16');
        if(target>=0){
          const chk = $(`[data-pf="checked"][data-i="${target}"]`); if(chk) chk.checked = true;
          setF(target,'prezzo',fmtEuro0(tot));
          totNote = ` — totale ${fmtEuro0(tot)} messo su RIP${rows[target].code}`;
        }
      }
      refreshTotal();
      lbl.textContent = lbl0;
    }catch(err){ lbl.textContent='Lettura non riuscita, riprova'; setTimeout(()=>{ lbl.textContent = lbl0; }, 3500); }
  });
  /* fumetto prezzo: alla X esce il campo importo vicino alla riga */
  const bubble = document.createElement('div');
  bubble.style.cssText = 'position:fixed;z-index:90;background:#fff;border:2px solid var(--orange);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.25);padding:14px;display:none;width:276px';
  document.body.appendChild(bubble);
  let bubbleIdx = null;
  const closeBubble = ()=>{ bubble.style.display='none'; bubbleIdx = null; };
  const openBubble = (i, anchor)=>{
    bubbleIdx = i;
    const p = collect()[i];
    const n0 = parseMoney(p.prezzo);
    bubble.innerHTML = `<div style="font-weight:800;margin-bottom:8px">RIP${esc(p.code)} — Prezzo €</div>
      <div style="display:flex;gap:10px"><input id="pvBubbleInput" inputmode="decimal" value="${n0===null?'':n0.toLocaleString('it-IT')}" style="flex:1;font-size:18px;padding:8px;min-width:0">
      <button class="btn orange" id="pvBubbleOk" type="button" style="min-width:72px">OK</button>
      <button class="btn ghost" id="pvBubbleNo" type="button" style="min-width:72px">No</button></div>`;
    const rc = anchor.getBoundingClientRect();
    bubble.style.display = 'block';
    bubble.style.left = Math.max(8, Math.min(rc.left, window.innerWidth - 284)) + 'px';
    bubble.style.top = (rc.bottom + 108 > window.innerHeight ? Math.max(8, rc.top - 112) : rc.bottom + 8) + 'px';
    const inp = $('#pvBubbleInput');
    inp.focus(); inp.select();
    const apply = ()=>{
      const target = $(`[data-pf="prezzo"][data-i="${i}"]`);
      if(target){ target.value = pvFmt(inp.value); target.dispatchEvent(new Event('input',{bubbles:true})); }
      refreshTotal(); closeBubble();
    };
    $('#pvBubbleOk').onclick = apply;
    $('#pvBubbleNo').onclick = closeBubble;
    inp.onkeydown = e=>{ if(e.key==='Enter'){ e.preventDefault(); apply(); } if(e.key==='Escape') closeBubble(); };
  };
  $$('[data-pf="checked"]').forEach(el=>el.addEventListener('change', ()=>{
    const i = Number(el.dataset.i);
    if(el.checked) openBubble(i, el); else if(bubbleIdx===i) closeBubble();
  }));
  $('#pvBack').onclick = ()=>{ bubble.remove(); renderPreventivo(); };
  $('#pvPdf').onclick = ()=>downloadPreventivo(r, collect());
  $('#pvSave').onclick = async()=>{
    bubble.remove();
    const msg = $('#pvMsg'); msg.className=''; msg.textContent='Salvataggio…';
    $('#pvSave').disabled = true;
    try{
      const newRows = collect();
      const tot = phaseTotal(newRows);
      const existing = (quotesByRecord.get(id)||[]);
      let quote = existing.find(q=>String(q.notes||'').includes('ELIP_PHASE2')) || existing[0] || null;
      const vat = Math.round(tot*22)/100;
      if(!quote){
        const {data,error} = await sb.from('quotes').insert({
          record_id:String(id), status:'BOZZA', notes:phase2Notes('', newRows),
          subtotal_ex_vat:tot, vat_rate:22, vat_total:vat, grand_total:tot+vat, progress_percent:0,
        }).select('*').single();
        if(error) throw error; quote = data;
      }else{
        const {error} = await sb.from('quotes').update({
          notes:phase2Notes(quote.notes, newRows),
          subtotal_ex_vat:tot, vat_rate:22, vat_total:vat, grand_total:tot+vat,
        }).eq('id', quote.id);
        if(error) throw error;
      }
      const upd = {importoConcordato:tot};
      if(tot>0 || newRows.some(x=>x.checked)){
        if(!r.dataAccettazione) upd.dataAccettazione = today();
        if(!r.dataScadenza) upd.dataScadenza = today();
      }
      const {error:e2} = await sb.from('records').update(upd).eq('id', String(id));
      if(e2) throw e2;
      try{ localStorage.setItem('ELIP_PHASE2_ROWS_'+id,
        btoa(unescape(encodeURIComponent(JSON.stringify({rows:newRows, savedAt:new Date().toISOString()}))))); }catch(e){}
      await loadData();
      const modal = eliminaModal(`<div style="font-size:19px;font-weight:800;margin-bottom:14px">✓ Preventivo salvato</div>
        <button class="btn orange" id="pvOk" style="width:100%">OK</button>`);
      $('#pvOk').onclick = ()=>{ modal.remove(); openScheda(id); };
    }catch(e){ msg.className='err'; msg.textContent='Errore: '+(e.message||e); }
    finally{ $('#pvSave').disabled = false; }
  };
}

/* ---------- Elimina scheda (protetta da password) ---------- */
let eliminaQ = '';
function eliminaResults(){
  const q = norm(eliminaQ).split(/\s+/).filter(Boolean);
  if(!q.length) return [];
  return records.filter(r=>{
    const hay = norm([r.cliente, r.descrizione].join(' '));
    return q.every(t=>hay.includes(t));
  });
}
function eliminaTableHtml(list){
  if(!list.length) return '<div class="card">Nessuna scheda</div>';
  const rows = list.map(r=>`<tr>
      <td>${thumbHtml(r)}</td>
      <td><div class="cliente">${esc(up(r.cliente))}</div></td>
      <td>${esc(up(r.descrizione))}</td>
      <td>${esc(fmtDate(r.dataApertura||r.dataArrivo))}</td>
      <td><span class="stato ${statoClass(r.statoPratica)}">${esc(r.statoPratica||'')}</span></td>
      <td><button class="btn danger small" data-del-scheda="${esc(r.id)}">Elimina</button></td>
    </tr>`).join('');
  return `<div class="card"><div class="tableWrap"><table>
    <thead><tr><th>Foto</th><th>Cliente</th><th>Descrizione</th><th>Data apertura</th><th>Stato</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div></div>`;
}
function eliminaModal(html){
  const old = $('#eliminaModal'); if(old) old.remove();
  const modal = document.createElement('div');
  modal.className = 'savedModal'; modal.id = 'eliminaModal';
  modal.innerHTML = `<div class="box">${html}</div>`;
  document.body.appendChild(modal);
  return modal;
}
function renderElimina(){
  view = {name:'elimina'}; saveView(); setNav('elimina');
  $('#main').innerHTML = topbar('Elimina scheda') + `
  <div class="card">
    <div class="field"><label>Cerca</label><input id="eQ" value="${esc(eliminaQ)}" placeholder="Cliente, descrizione"></div>
  </div>
  <div id="eliminaResults"></div>`;
  bindTopbar();
  const update = ()=>{
    const box = $('#eliminaResults'); if(!box) return;
    box.innerHTML = eliminaQ.trim() ? eliminaTableHtml(eliminaResults()) : '';
    hydrateThumbs(box);
    $$('[data-del-scheda]', box).forEach(b=>b.onclick=()=>{
      const r = recById(b.dataset.delScheda); if(r) confirmDeleteScheda(r);
    });
  };
  $('#eQ').addEventListener('input', e=>{ eliminaQ = e.target.value; update(); });
  update();
}
function confirmDeleteScheda(r){
  const modal = eliminaModal(`
    <div class="msg" style="color:var(--red)">Eliminare la scheda di ${esc(up(r.cliente))}?</div>
    <div class="bar" style="justify-content:center;margin:0 0 4px">
      <button type="button" class="btn ghost" id="eCancel">Annulla</button>
      <button type="button" class="btn danger" id="eConfirm">Elimina</button>
    </div>
    <div class="err" id="eErr"></div>`);
  $('#eCancel', modal).onclick = ()=>modal.remove();
  $('#eConfirm', modal).onclick = async ()=>{
    const btn = $('#eConfirm', modal); btn.disabled = true;
    try{
      await deleteScheda(r);
      eliminaModal(`<div class="msg">✓ Scheda eliminata</div><button type="button" class="btn orange" id="eOk">OK</button>`);
      $('#eOk').onclick = ()=>{ const m = $('#eliminaModal'); if(m) m.remove(); renderElimina(); };
    }catch(e){
      $('#eErr', modal).textContent = 'Errore: ' + (e.message || e);
      btn.disabled = false;
    }
  };
}
async function deleteScheda(r){
  const id = String(r.id);
  /* (a) oggetti storage della scheda (stessi prefissi di listPhotos) */
  const paths = new Set();
  for(const prefix of [`records/${id}`, `${id}`]){
    const { data, error } = await sb.storage.from('photos').list(prefix, {limit:200, sortBy:{column:'name', order:'asc'}});
    if(error) throw error;
    for(const f of (data||[])) if(f.name && !f.name.endsWith('/')) paths.add(`${prefix}/${f.name}`);
  }
  const { data:photoRows, error:phErr } = await sb.from('photos').select('path').eq('record_id', id);
  if(phErr) throw phErr;
  for(const p of (photoRows||[])) if(p.path) paths.add(p.path);
  if(paths.size){
    const { error } = await sb.storage.from('photos').remove([...paths]);
    if(error) throw error;
  }
  /* (b) righe foto */
  { const { error } = await sb.from('photos').delete().eq('record_id', id); if(error) throw error; }
  /* (c) preventivi collegati e loro righe */
  const { data:qs, error:qErr } = await sb.from('quotes').select('id').eq('record_id', id);
  if(qErr) throw qErr;
  for(const q of (qs||[])){
    const { error } = await sb.from('quote_items').delete().eq('quote_id', q.id);
    if(error) throw error;
  }
  if(qs && qs.length){
    const { error } = await sb.from('quotes').delete().eq('record_id', id);
    if(error) throw error;
  }
  /* (d) la scheda */
  { const { error } = await sb.from('records').delete().eq('id', id); if(error) throw error; }
  records = records.filter(x=>String(x.id)!==id);
  quotesByRecord.delete(id); quotesByRecord.delete(r.id);
  photoCache.delete(r.id);
}

/* ---------- navigazione e avvio ---------- */
function navigate(name){
  if(name==='home') renderHome();
  else if(name==='ricerca') renderRicerca();
  else if(name==='ocr') requireUnlock('Ingresso OCR', renderOcr);
  else if(name==='avanzamento') requireUnlock('Avanzamento lavori', renderAvanzamento);
  else if(name==='preventivo') requireUnlock('Crea preventivo', renderPreventivo);
  else if(name==='elimina') requireUnlock('Elimina scheda', renderElimina);
}
$$('[data-nav]').forEach(b=>b.onclick=()=>navigate(b.dataset.nav));
async function doLogout(){
  await sb.auth.signOut();
  unlocked=false; sessionStorage.removeItem('ELIP_UNLOCKED');
  location.reload();
}
$('#logoutBtn').onclick=doLogout;
$('#logoutBtnM').onclick=doLogout;
$('#loginForm').onsubmit=async e=>{
  e.preventDefault();
  $('#loginBtn').disabled=true; $('#loginErr').textContent='';
  const {error}=await sb.auth.signInWithPassword({
    email:$('#loginEmail').value.trim(), password:$('#loginPassword').value});
  $('#loginBtn').disabled=false;
  if(error){ $('#loginErr').textContent='Email o password errati.'; return; }
  boot();
};
async function boot(){
  const {data:{session:s}}=await sb.auth.getSession();
  session=s;
  if(!s){ $('#loginView').style.display='flex'; $('#appView').style.display='none'; return; }
  $('#loginView').style.display='none'; $('#appView').style.display='block';
  restoreView();
  $('#main').innerHTML='<div class="card">Caricamento schede…</div>';
  try{ await loadData(); }
  catch(e){ $('#main').innerHTML='<div class="card err">Errore caricamento: '+esc(e.message||e)+'</div>'; return; }
  if(view.name==='scheda' && view.id && recById(view.id)) openScheda(view.id);
  else if(view.name==='ricerca') renderRicerca();
  else if(view.name==='ocr') navigate('ocr');
  else if(view.name==='avanzamento') navigate('avanzamento');
  else if(view.name==='preventivo') navigate('preventivo');
  else if(view.name==='elimina') navigate('elimina');
  else if(view.name==='avanzamento-scheda' && view.id) requireUnlock('Avanzamento lavori',()=>openAvanzamento(view.id));
  else if(view.name==='preventivo-scheda' && view.id) requireUnlock('Crea preventivo',()=>openPreventivo(view.id));
  else renderHome();
}
boot();
