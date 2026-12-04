
const hasValue = v => !['', '-', '–', '—'].includes(String(v ?? '').trim());
const changeCodes = v => [...new Set(String(v ?? '').split(',').map(c=>c.trim()).filter(hasValue))];
const accountValues = v => String(v ?? '').split(',').map(x=>x.trim()).filter(hasValue);
const inOld = r => hasValue(r['บัญชีย่อยเดิม']) && r['บัญชีย่อยเดิม'].trim() !== 'เพิ่ม';
const inNew = r => hasValue(r['บัญชีย่อยใหม่']) && !['ตัดออก','ออก'].includes(r['บัญชีย่อยใหม่'].trim());
const changed = r => changeCodes(r.change_code).some(c=>!['SAME','S'].includes(c));
function readStorage(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return Array.isArray(v) ? v.filter(x=>typeof x==='string') : fallback; }
  catch { return fallback; }
}
function writeStorage(key, value) { try { localStorage.setItem(key, value); } catch {} }
function getTheme() { try { return localStorage.getItem('nlem-theme')==='light'?'light':'dark'; } catch { return 'dark'; } }
const state = {
  data: [],
  filtered: [],
  q: '',
  view: 'all',
  filters: { group:'', sub1:'', dosage:'', change:[], oldAccount:'', newAccount:'', hasCondition:false, hasWarning:false, favOnly:false },
  favorites: readStorage('nlem-favorites', []),
  recent: readStorage('nlem-recent', []),
  theme: getTheme(),
  meta: {}
};

const els = {
  search: document.getElementById('searchInput'),
  suggestions: document.getElementById('suggestions'),
  results: document.getElementById('results'),
  empty: document.getElementById('emptyState'),
  activeChips: document.getElementById('activeChips'),
  resultsInfo: document.getElementById('resultsInfo'),
  statAll: document.getElementById('statAll'),
  statShown: document.getElementById('statShown'),
  statDate: document.getElementById('statDate'),
  recent: document.getElementById('recentSearches'),
  viewMode: document.getElementById('viewMode'),
  groupFilter: document.getElementById('groupFilter'),
  sub1Filter: document.getElementById('sub1Filter'),
  dosageFilter: document.getElementById('dosageFilter'),
  changeFilter: document.getElementById('changeFilter'),
  oldAccountFilter: document.getElementById('oldAccountFilter'),
  newAccountFilter: document.getElementById('newAccountFilter'),
  hasCondition: document.getElementById('hasCondition'),
  hasWarning: document.getElementById('hasWarning'),
  favOnly: document.getElementById('favOnly'),
  clearBtn: document.getElementById('clearBtn'),
  exportBtn: document.getElementById('exportBtn'),
  dialog: document.getElementById('detailDialog'),
  detailTitle: document.getElementById('detailTitle'),
  detailBody: document.getElementById('detailBody'),
  closeDetail: document.getElementById('closeDetail'),
  themeToggle: document.getElementById('themeToggle'),
};

const thaiMap = {'เเ':'แ'};
const synonyms = {
  'tab':'tablet','tabs':'tablet','ยาเม็ด':'tablet','เม็ด':'tablet',
  'cap':'capsule','caps':'capsule','แคปซูล':'capsule',
  'inj':'injection','ฉีด':'injection','ยาฉีด':'injection',
  'syr':'syrup','น้ำ':'solution','susp':'suspension','พารา':'paracetamol','พาราเซตามอล':'paracetamol',
  'old':'บัญชีเดิม','new':'บัญชีใหม่','same':'same','warn':'คำเตือน'
};

function normalize(s=''){
  s = String(s).toLowerCase().trim();
  Object.entries(thaiMap).forEach(([a,b])=>s=s.split(a).join(b));
  s = s.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s./()-]/gu, ' ');
  Object.entries(synonyms).forEach(([a,b])=>{ s = s.replace(new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])(${escapeRx(a)})(?=$|[^\\p{L}\\p{M}\\p{N}])`,'gu'), (_,prefix)=>prefix+b); });
  return s.replace(/\s+/g,' ').trim();
}
function escapeRx(s){ return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function levenshtein(a,b){
  if (a===b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const m = Array.from({length:b.length+1},(_,i)=>[i]);
  for(let j=0;j<=a.length;j++) m[0][j]=j;
  for(let i=1;i<=b.length;i++){
    for(let j=1;j<=a.length;j++){
      m[i][j] = b[i-1]===a[j-1] ? m[i-1][j-1] : Math.min(m[i-1][j-1]+1,m[i][j-1]+1,m[i-1][j]+1);
    }
  }
  return m[b.length][a.length];
}
function scoreRecord(rec, nq){
  if (!nq) return 1;
  if (rec._name === nq) return 500;
  if (rec._name.startsWith(nq)) return 400;
  if (rec._name.includes(nq)) return 300;
  if (rec._ntext.includes(nq)) return 150;
  let score=0;
  for (const term of nq.split(' ').filter(Boolean)){
    if (rec._tokens.has(term)) { score+=40; continue; }
    if (term.length>=2 && [...rec._tokens].some(t=>t.startsWith(term))) { score+=24; continue; }
    if (term.length<4 || /[0-9]/.test(term)) return 0;
    let best=0;
    for (const t of rec._nameTokens){
      const limit=term.length>=7?2:1;
      if (Math.abs(t.length-term.length)>limit) continue;
      const d=levenshtein(term,t);
      if(d<=limit) best=Math.max(best,14-d*4);
    }
    if(!best) return 0;
    score+=best;
  }
  return score;
}
function highlight(text, query){
  if (!query) return esc(text || '-');
  let out = esc(text || '-');
  const terms = [...new Set(normalize(query).split(' ').filter(t=>t.length>1))].slice(0,5);
  terms.forEach(t=>{
    const rx = new RegExp(`(${escapeRx(t)})`, 'ig');
    out = out.replace(rx,'<mark>$1</mark>');
  });
  return out;
}
function esc(s){ return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
function saveRecent(q){
  if (!q) return;
  state.recent = [q, ...state.recent.filter(x=>x!==q)].slice(0,8);
  writeStorage('nlem-recent', JSON.stringify(state.recent));
}
function toggleFav(id){
  state.favorites = state.favorites.includes(id) ? state.favorites.filter(x=>x!==id) : [...state.favorites, id];
  writeStorage('nlem-favorites', JSON.stringify(state.favorites));
  applyFilters();
}
function buildOptions(){
  const addOpt=(el, items, placeholder)=>{
    el.innerHTML = `<option value="">${placeholder}</option>` + items.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
  };
  const uniq=(key)=> [...new Set(state.data.map(x=>x[key]).filter(hasValue))].sort((a,b)=>a.localeCompare(b,'th'));
  addOpt(els.groupFilter, uniq('group_name'),'ทั้งหมด');
  addOpt(els.sub1Filter, uniq('subgroup1_name'),'ทั้งหมด');
  addOpt(els.dosageFilter, uniq('dosage'),'ทั้งหมด');
  els.changeFilter.innerHTML = [...new Set(state.data.flatMap(r=>changeCodes(r.change_code)))].sort().map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('');
  addOpt(els.oldAccountFilter, [...new Set(state.data.filter(inOld).flatMap(r=>accountValues(r['บัญชีย่อยเดิม'])))].sort(),'ทั้งหมด');
  addOpt(els.newAccountFilter, [...new Set(state.data.filter(inNew).flatMap(r=>accountValues(r['บัญชีย่อยใหม่'])))].sort(),'ทั้งหมด');
}
function applyViewFilter(rec){
  const oldV = inOld(rec), newV = inNew(rec);
  if (state.view==='old') return oldV;
  if (state.view==='new') return newV;
  if (state.view==='changed') return changed(rec);
  return true;
}
function applyFilters(){
  const nq = normalize(state.q);
  const f = state.filters;
  const results = state.data.filter(rec=>{
    if (!applyViewFilter(rec)) return false;
    if (f.group && rec.group_name !== f.group) return false;
    if (f.sub1 && rec.subgroup1_name !== f.sub1) return false;
    if (f.dosage && rec.dosage !== f.dosage) return false;
    if (f.change.length && !f.change.some(c=>changeCodes(rec.change_code).includes(c))) return false;
    if (f.oldAccount && (!inOld(rec) || !accountValues(rec['บัญชีย่อยเดิม']).includes(f.oldAccount))) return false;
    if (f.newAccount && (!inNew(rec) || !accountValues(rec['บัญชีย่อยใหม่']).includes(f.newAccount))) return false;
    if (f.hasCondition && !hasValue(rec['เงื่อนไข'])) return false;
    if (f.hasWarning && !hasValue(rec['คำเตือน/ข้อควรระวัง'])) return false;
    if (f.favOnly && !state.favorites.includes(rec.id)) return false;
    rec._score = scoreRecord(rec, nq);
    return nq ? rec._score > 0 : true;
  }).sort((a,b)=>(b._score||0)-(a._score||0) || a.generic_name.localeCompare(b.generic_name,'th'));
  state.filtered = results;
  render();
}
function render(){
  els.statAll.textContent = state.data.length.toLocaleString();
  els.statShown.textContent = state.filtered.length.toLocaleString();
  els.resultsInfo.textContent = `แสดง ${state.filtered.length.toLocaleString()} รายการ`;
  els.empty.classList.toggle('hidden', state.filtered.length !== 0);
  els.results.innerHTML = state.filtered.map(rec=>{
    const favorite = state.favorites.includes(rec.id);
    const badges = [
      inOld(rec) ? `<span class="badge">เดิม: ${esc(rec['บัญชีย่อยเดิม'])}</span>` : '',
      inNew(rec) ? `<span class="badge accent">ใหม่: ${esc(rec['บัญชีย่อยใหม่'])}</span>` : '',
      rec.change_code ? `<span class="badge ${changed(rec)?'warn':''}">${esc(rec.change_code)}</span>` : '',
    ].join('');
    return `<article class="card">
      <h3 class="card-title">${highlight(rec.generic_name, state.q)}</h3>
      <div class="meta">${badges}</div>
      <p>${highlight([rec.dosage, rec.strength_salt].filter(Boolean).join(' • '), state.q)}</p>
      <p style="margin-top:10px">${highlight([rec.group_name, rec.subgroup1_name].filter(Boolean).join(' / '), state.q)}</p>
      <div class="card-actions">
        <button class="icon-btn" data-action="detail" data-id="${esc(rec.id)}">ดูรายละเอียด</button>
        <button class="icon-btn" data-action="fav" data-id="${esc(rec.id)}">${favorite ? '★ โปรด' : '☆ โปรด'}</button>
      </div>
    </article>`;
  }).join('');
  renderChips();
  renderRecent();
  renderSuggestions();
}
function renderChips(){
  const chips = [];
  if (state.q) chips.push(['ค้นหา', state.q, ()=>{state.q=''; els.search.value=''; applyFilters();}]);
  const map = [['group','หมวดใหญ่','groupFilter'],['sub1','หมวดย่อย 1','sub1Filter'],['dosage','รูปแบบยา','dosageFilter'],['oldAccount','บัญชีเดิม','oldAccountFilter'],['newAccount','บัญชีใหม่','newAccountFilter']];
  map.forEach(([k,label,el])=>{ if(state.filters[k]) chips.push([label,state.filters[k],()=>{state.filters[k]='';els[el].value='';applyFilters();}]); });
  for(const c of state.filters.change) chips.push(['Code',c,()=>{state.filters.change=state.filters.change.filter(x=>x!==c); for(const o of els.changeFilter.options)o.selected=state.filters.change.includes(o.value);applyFilters();}]);
  if (state.filters.hasCondition) chips.push(['มีเงื่อนไข','ใช่', ()=>{state.filters.hasCondition=false; els.hasCondition.checked=false; applyFilters();}]);
  if (state.filters.hasWarning) chips.push(['มีคำเตือน','ใช่', ()=>{state.filters.hasWarning=false; els.hasWarning.checked=false; applyFilters();}]);
  if (state.filters.favOnly) chips.push(['รายการโปรด','ใช่', ()=>{state.filters.favOnly=false; els.favOnly.checked=false; applyFilters();}]);
  els.activeChips.innerHTML = chips.map((c,i)=>`<span class="chip">${esc(c[0])}: ${esc(c[1])} <button data-chip="${i}">×</button></span>`).join('');
  [...els.activeChips.querySelectorAll('[data-chip]')].forEach((btn,i)=>btn.onclick=chips[i][2]);
}
function renderRecent(){
  els.recent.innerHTML = state.recent.map(q=>`<button class="suggestion" data-recent="${esc(q)}">${esc(q)}</button>`).join('');
  els.recent.querySelectorAll('[data-recent]').forEach(btn=>btn.onclick=()=>{ state.q = btn.dataset.recent; els.search.value=state.q; applyFilters(); });
}
function renderSuggestions(){
  const q = normalize(state.q);
  const defaults = ['บัญชีใหม่','บัญชีเดิม','ยาฉีด','tablet','capsule','C4','มีคำเตือน','มีเงื่อนไข'];
  let suggestions = defaults;
  if (q){
    const pool = state.data.flatMap(r=>[r.generic_name, r.dosage, ...changeCodes(r.change_code), r.group_name]).filter(Boolean);
    suggestions = [...new Set(pool.filter(v=>normalize(v).includes(q)).slice(0,8))];
    if (!suggestions.length) suggestions = defaults.filter(v=>normalize(v).includes(q) || q.includes(normalize(v)));
  }
  els.suggestions.innerHTML = suggestions.slice(0,8).map(s=>`<button class="suggestion" data-suggest="${esc(s)}">${esc(s)}</button>`).join('');
  els.suggestions.querySelectorAll('[data-suggest]').forEach(btn=>btn.onclick=()=>{ state.q=btn.dataset.suggest; els.search.value=state.q; saveRecent(state.q); applyFilters(); });
}
function showDetail(id){
  const rec = state.data.find(x=>x.id===id);
  if (!rec) return;
  els.detailTitle.textContent = rec.generic_name || '-';
  const blocks = [
    ['รูปแบบยา', [rec.dosage, rec.strength_salt].filter(Boolean).join(' • ') || '-'],
    ['หมวดหมู่', [rec.group_name, rec.subgroup1_name, rec.subgroup2_name, rec.subgroup3_name].filter(Boolean).join(' / ') || '-'],
    ['บัญชีเก่า / ใหม่', `เดิม: ${rec['บัญชีย่อยเดิม']||'-'}\nใหม่: ${rec['บัญชีย่อยใหม่']||'-'}`],
    ['Change', [rec.change_code, rec.change_label, rec.change_meaning].filter(Boolean).join(' • ') || '-'],
    ['เงื่อนไข', hasValue(rec['เงื่อนไข'])?rec['เงื่อนไข']:'-'],
    ['คำเตือน/ข้อควรระวัง', hasValue(rec['คำเตือน/ข้อควรระวัง'])?rec['คำเตือน/ข้อควรระวัง']:'-'],
    ['หมายเหตุ', [rec['หมายเหตุ'], rec['อื่นๆ'], rec.change_detail].filter(hasValue).join('\n') || '-'],
    ['ประกาศราชกิจจาฯ', rec['ประกาศราชกิจจาฯ'] || '-']
  ];
  els.detailBody.innerHTML = `<div class="detail-grid">${blocks.map(([h,v])=>`<section class="detail-block"><h4>${esc(h)}</h4><p>${esc(v).replace(/\n/g,'<br>')}</p></section>`).join('')}</div>`;
  els.dialog.showModal();
}
function exportCSV(){
  const headers = ['id','generic_name','dosage','strength_salt','group_name','subgroup1_name','subgroup2_name','subgroup3_name','บัญชีย่อยเดิม','บัญชีย่อยใหม่','change_code','change_meaning','change_detail','เงื่อนไข','คำเตือน/ข้อควรระวัง','หมายเหตุ','อื่นๆ','ประกาศราชกิจจาฯ','dataset_version'];
  const rows = [headers.join(',')].concat(state.filtered.map(r=>headers.map(h=>`"${String(h==='dataset_version'?state.meta.dataset_version:(r[h]??'')).replace(/^[\s]*[=+@-](?=.)/,m=>"'"+m).replace(/"/g,'""')}"`).join(',')));
  const blob = new Blob(["\ufeff"+rows.join('\n')], {type:'text/csv;charset=utf-8;'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'nlem_filtered_results.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}
function setTheme(theme){
  state.theme = theme;
  document.body.classList.toggle('light', theme==='light');
  writeStorage('nlem-theme', theme);
}
async function init(){
  const [dataRes, metaRes, codeRes] = await Promise.all(['data/nlem.json','data/meta.json','data/code-map.json'].map(url=>fetch(url,{cache:'no-cache'})));
  if(![dataRes,metaRes,codeRes].every(r=>r.ok)) throw Error('Data fetch failed');
  state.data = await dataRes.json();
  state.meta = await metaRes.json();
  const codeMap = await codeRes.json();
  if(!Array.isArray(state.data) || state.meta.record_count!==state.data.length || new Set(state.data.map(r=>r.id)).size!==state.data.length) throw Error('Dataset integrity check failed');
  state.data.forEach(rec=>{
    const codes = changeCodes(rec.change_code);
    rec.change_label = codes.map(c=>codeMap[c]?.name||c).join(', ');
    rec.change_meaning = codes.map(c=>codeMap[c]?.meaning||'').filter(hasValue).join('; ');
    rec._name=normalize(rec.generic_name);
    rec._nameTokens=new Set(rec._name.split(' ').filter(Boolean));
    rec._ntext = normalize([rec.generic_name,rec.dosage,rec.strength_salt,rec.group_name,rec.group_desc,rec.subgroup1_name,rec.subgroup1_desc,rec.subgroup2_name,rec.subgroup2_desc,rec.subgroup3_name,rec.subgroup3_desc,rec['บัญชีย่อยเดิม'],rec['บัญชีย่อยใหม่'],rec['เงื่อนไข'],rec['คำเตือน/ข้อควรระวัง'],rec['หมายเหตุ'],rec['อื่นๆ'],rec.change_code,rec.change_label,rec.change_meaning,rec.change_detail,inOld(rec)?'บัญชีเดิม':'',inNew(rec)?'บัญชีใหม่':'',hasValue(rec['เงื่อนไข'])?'มีเงื่อนไข':'',hasValue(rec['คำเตือน/ข้อควรระวัง'])?'มีคำเตือน':''].filter(hasValue).join(' '));
    rec._tokens = new Set(rec._ntext.split(' ').filter(Boolean));
  });
  els.statDate.textContent = state.meta.dataset_version || '-';
  buildOptions();
  setTheme(state.theme);

  let searchTimer;
  els.search.addEventListener('input', e=>{ state.q=e.target.value; clearTimeout(searchTimer); searchTimer=setTimeout(applyFilters,120); });
  els.search.addEventListener('change', ()=>saveRecent(state.q));
  els.viewMode.querySelectorAll('.seg').forEach(btn=>btn.onclick=()=>{
    els.viewMode.querySelectorAll('.seg').forEach(x=>x.classList.remove('active'));
    btn.classList.add('active'); state.view=btn.dataset.view; applyFilters();
  });
  els.groupFilter.onchange=e=>{state.filters.group=e.target.value; applyFilters();};
  els.sub1Filter.onchange=e=>{state.filters.sub1=e.target.value; applyFilters();};
  els.dosageFilter.onchange=e=>{state.filters.dosage=e.target.value; applyFilters();};
  els.changeFilter.onchange=e=>{state.filters.change=Array.from(e.target.selectedOptions,o=>o.value);applyFilters();};
  els.oldAccountFilter.onchange=e=>{state.filters.oldAccount=e.target.value;applyFilters();};
  els.newAccountFilter.onchange=e=>{state.filters.newAccount=e.target.value;applyFilters();};
  els.hasCondition.onchange=e=>{state.filters.hasCondition=e.target.checked; applyFilters();};
  els.hasWarning.onchange=e=>{state.filters.hasWarning=e.target.checked; applyFilters();};
  els.favOnly.onchange=e=>{state.filters.favOnly=e.target.checked; applyFilters();};
  els.clearBtn.onclick=()=>{ state.q=''; els.search.value=''; state.filters={group:'',sub1:'',dosage:'',change:[],oldAccount:'',newAccount:'',hasCondition:false,hasWarning:false,favOnly:false}; ['groupFilter','sub1Filter','dosageFilter','oldAccountFilter','newAccountFilter'].forEach(k=>els[k].value=''); for(const o of els.changeFilter.options)o.selected=false; ['hasCondition','hasWarning','favOnly'].forEach(k=>els[k].checked=false); state.view='all'; els.viewMode.querySelectorAll('.seg').forEach((x,i)=>x.classList.toggle('active', i===0)); applyFilters(); };
  els.exportBtn.onclick=exportCSV;
  els.closeDetail.onclick=()=>els.dialog.close();
  els.themeToggle.onclick=()=>setTheme(state.theme==='light'?'dark':'light');
  els.results.addEventListener('click', e=>{
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    if (btn.dataset.action==='detail') showDetail(btn.dataset.id);
    if (btn.dataset.action==='fav') toggleFav(btn.dataset.id);
  });
  applyFilters();
}
init().catch(err=>{
  console.error(err);
  els.resultsInfo.textContent='ไม่สามารถโหลดข้อมูลได้';
});
