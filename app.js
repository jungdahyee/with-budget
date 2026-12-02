const PREF_KEY = 'sharedLedgerV4Prefs';
const CACHE_KEY = 'sharedLedgerV4Cache';
const V3_KEY = 'sharedLedgerV3';
const CURRENCIES = ['NZD','KRW','JPY','IDR','USD','AUD','EUR'];
const BASE_CATEGORIES = ['항공','숙소','식비','교통','쇼핑','관광·액티비티','통신','보험','의료·약국','생활용품','수수료','환전·현금인출','기타'];
const EXCHANGE_CAT = '환전·현금인출';

const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)+Date.now().toString(36));
const today = () => new Date().toISOString().slice(0,10);
const nowIso = () => new Date().toISOString();
const esc = s => String(s ?? '').replace(/[&<>'"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[m]));
const num = v => Number(String(v ?? '').replace(/,/g,'')) || 0;
const fmtNum = (n, max=2) => Number(n||0).toLocaleString('ko-KR',{maximumFractionDigits:max});
const symbol = c => ({KRW:'₩',NZD:'NZ$',JPY:'¥',IDR:'Rp',USD:'US$',AUD:'A$',EUR:'€'}[c] || `${c} `);
const money = (n,c) => `${symbol(c)}${fmtNum(n, ['KRW','JPY','IDR'].includes(c)?0:2)}${['KRW','JPY','IDR'].includes(c)?` ${c}`:''}`;
const dateLabel = d => { const x=new Date(`${d}T00:00:00`); return `${x.getMonth()+1}월 ${x.getDate()}일 ${['일','월','화','수','목','금','토'][x.getDay()]}요일`; };
const timeLabel = iso => { const d=new Date(iso); return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; };

function defaultPrefs(){ return {cloud:null,activeLedgerId:null,view:'ledgers',tab:'home',profileByLedger:{},dirtyLedgerIds:[]}; }
function loadPrefs(){ try{return {...defaultPrefs(),...(JSON.parse(localStorage.getItem(PREF_KEY))||{})};}catch{return defaultPrefs();} }
function savePrefs(){ localStorage.setItem(PREF_KEY,JSON.stringify(prefs)); }
function loadCache(){ try{return JSON.parse(localStorage.getItem(CACHE_KEY))||[];}catch{return [];} }
function saveCache(){ localStorage.setItem(CACHE_KEY,JSON.stringify(state.ledgers)); }

let prefs = loadPrefs();
let state = {ledgers:loadCache()};
let sb = null;
let authUser = null;
let realtimeChannel = null;
let syncStatus = 'connecting';
let syncMessage = '';
let pendingJoinCode = null;
let booting = false;

function visibleTransactions(l){ return (l.transactions||[]).filter(t=>!t.deletedAt); }
function participant(l,id){ return (l.participants||[]).find(p=>p.id===id); }
function activeLedger(){ return state.ledgers.find(l=>l.id===prefs.activeLedgerId); }
function myParticipantId(l){
  const saved=prefs.profileByLedger[l.id];
  if(saved && participant(l,saved)) return saved;
  const linked=(l.participants||[]).find(p=>p.linkedUserId===authUser?.id);
  if(linked){ prefs.profileByLedger[l.id]=linked.id; savePrefs(); return linked.id; }
  return l.participants?.[0]?.id || null;
}
function toast(msg){ const t=$('#toast'); if(!t)return; t.textContent=msg;t.classList.add('show');clearTimeout(window.__toast);window.__toast=setTimeout(()=>t.classList.remove('show'),1900); }
function cloudPill(){
  const cls=syncStatus==='synced'?'':syncStatus==='error'?'error':'offline';
  const text={synced:'동기화됨',syncing:'동기화 중',offline:'오프라인 저장',error:'동기화 오류',connecting:'연결 중'}[syncStatus]||syncStatus;
  return `<span class="cloud-pill ${cls}"><span class="cloud-dot"></span>${text}</span>`;
}
function setSyncStatus(status,msg=''){ syncStatus=status;syncMessage=msg; const el=$('#cloudStatus'); if(el) el.innerHTML=cloudPill(); }

function applyHashConfig(){
  if(!location.hash) return;
  const q=new URLSearchParams(location.hash.slice(1));
  const u=q.get('sburl'), k=q.get('sbkey'), j=q.get('join');
  if(u&&k){ prefs.cloud={url:u,key:k}; savePrefs(); }
  if(j) pendingJoinCode=j.toUpperCase();
  if(u||k||j) history.replaceState(null,'',location.pathname+location.search);
}

function renderSetup(error=''){
  const app=$('#app');
  app.innerHTML=`<div class="setup-wrap"><div class="setup-logo">💸</div><h1 class="setup-title">같이가계부</h1><div class="setup-sub">실시간 공유를 사용하려면 한 번만 클라우드 DB를 연결해 주세요.<br>같은 앱을 쓰는 사람들은 초대링크만 열면 됩니다.</div>
  ${error?`<div class="note warnnote" style="margin-bottom:14px">${esc(error)}</div>`:''}
  <div class="card stack"><div><b>Supabase 연결</b><div class="tiny" style="margin-top:4px">README의 1회 설정 후 Project URL과 Publishable key를 입력하세요.</div></div>
    <div class="field"><label>Project URL</label><input id="sbUrl" placeholder="https://xxxxx.supabase.co" value="${esc(prefs.cloud?.url||'')}"></div>
    <div class="field"><label>Publishable key</label><textarea id="sbKey" rows="3" placeholder="sb_publishable_... 또는 anon key">${esc(prefs.cloud?.key||'')}</textarea></div>
    <button class="btn full" id="connectCloud">클라우드 연결하기</button>
  </div>
  <div class="card" style="margin-top:12px"><b>왜 한 번 연결해야 하나요?</b><div class="small muted" style="margin-top:7px;line-height:1.55">가계부 데이터는 앱 파일과 분리해서 DB에 저장됩니다. 그래서 나중에 V5, V6로 앱을 업데이트해도 기존 가계부와 내역은 그대로 유지할 수 있어요.</div></div></div>`;
  $('#connectCloud').onclick=async()=>{
    const url=$('#sbUrl').value.trim(), key=$('#sbKey').value.trim();
    if(!url||!key){toast('URL과 key를 입력해주세요');return;}
    prefs.cloud={url,key};savePrefs();await boot(true);
  };
}

async function connectCloud(){
  if(!prefs.cloud?.url||!prefs.cloud?.key) return false;
  if(!window.supabase?.createClient){renderSetup('Supabase 라이브러리를 불러오지 못했어요. 인터넷 연결을 확인해주세요.');return false;}
  try{
    sb=window.supabase.createClient(prefs.cloud.url,prefs.cloud.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
    let {data:{session},error}=await sb.auth.getSession();
    if(error) throw error;
    if(!session){
      const res=await sb.auth.signInAnonymously();
      if(res.error) throw res.error;
      session=res.data.session;
    }
    authUser=session.user;
    setSyncStatus('synced');
    return true;
  }catch(e){
    sb=null;authUser=null;setSyncStatus('error',e.message);
    renderSetup(`연결하지 못했어요: ${e.message}\nAnonymous Sign-Ins가 켜져 있는지도 확인해주세요.`);
    return false;
  }
}

function normalizeLedgerRow(row){
  const d={...(row.data||{})};
  d.id=row.id;
  d.version=4;
  d.participants=Array.isArray(d.participants)?d.participants:[];
  d.categories=Array.isArray(d.categories)&&d.categories.length?d.categories:[...BASE_CATEGORIES];
  d.transactions=Array.isArray(d.transactions)?d.transactions:[];
  d.__inviteCode=row.invite_code;
  d.__revision=Number(row.revision||1);
  d.__ownerId=row.owner_id;
  d.__updatedAt=row.updated_at;
  return d;
}
function cleanLedger(l){
  const out={...l};
  Object.keys(out).filter(k=>k.startsWith('__')).forEach(k=>delete out[k]);
  delete out.currentUserId;
  out.version=4;
  return out;
}
function replaceLedger(next){
  const i=state.ledgers.findIndex(x=>x.id===next.id);
  if(i>=0) state.ledgers[i]=next; else state.ledgers.unshift(next);
  saveCache();
}

async function loadLedgers(){
  if(!sb) return;
  setSyncStatus('syncing');
  const {data,error}=await sb.from('ledgers').select('id,invite_code,owner_id,data,revision,updated_at').order('updated_at',{ascending:false});
  if(error){ setSyncStatus(navigator.onLine?'error':'offline',error.message); return; }
  state.ledgers=(data||[]).map(normalizeLedgerRow);
  saveCache();
  setSyncStatus('synced');
  subscribeRealtime();
}
function subscribeRealtime(){
  if(!sb||!authUser) return;
  if(realtimeChannel) sb.removeChannel(realtimeChannel);
  realtimeChannel=sb.channel(`ledger-changes-${authUser.id}`)
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'ledgers'},payload=>{
      const exists=state.ledgers.some(x=>x.id===payload.new.id); if(!exists) return;
      const incoming=normalizeLedgerRow(payload.new);
      const local=activeLedger();
      if(local?.id===incoming.id && (prefs.dirtyLedgerIds||[]).includes(incoming.id)) return;
      replaceLedger(incoming);
      if(!$('#modalBack')) render();
    })
    .on('postgres_changes',{event:'DELETE',schema:'public',table:'ledgers'},payload=>{
      state.ledgers=state.ledgers.filter(x=>x.id!==payload.old.id);saveCache();
      if(prefs.activeLedgerId===payload.old.id){prefs.activeLedgerId=null;prefs.view='ledgers';savePrefs();}
      render();
    }).subscribe();
}

function txStamp(t){ return t.updatedAt||t.deletedAt||t.createdAt||''; }
function mergeLedgers(remote,local){
  const pickSettings = (local.settingsUpdatedAt||'') >= (remote.settingsUpdatedAt||'') ? local : remote;
  const pmap=new Map((remote.participants||[]).map(p=>[p.id,p]));
  for(const p of local.participants||[]) pmap.set(p.id,{...(pmap.get(p.id)||{}),...p});
  const tmap=new Map((remote.transactions||[]).map(t=>[t.id,t]));
  for(const t of local.transactions||[]){ const old=tmap.get(t.id); if(!old||txStamp(t)>=txStamp(old)) tmap.set(t.id,t); }
  return {
    ...remote,
    name:pickSettings.name,
    emoji:pickSettings.emoji,
    defaultCurrency:pickSettings.defaultCurrency,
    settingsUpdatedAt:pickSettings.settingsUpdatedAt,
    participants:[...pmap.values()],
    categories:[...new Set([...(remote.categories||[]),...(local.categories||[])])],
    transactions:[...tmap.values()]
  };
}
function markDirty(id){ if(!prefs.dirtyLedgerIds.includes(id)) prefs.dirtyLedgerIds.push(id); savePrefs(); }
function clearDirty(id){ prefs.dirtyLedgerIds=prefs.dirtyLedgerIds.filter(x=>x!==id);savePrefs(); }

async function syncLedger(l,attempt=0){
  if(!sb||!navigator.onLine){setSyncStatus('offline');return;}
  markDirty(l.id);setSyncStatus('syncing');
  const expected=Number(l.__revision||1), sent=cleanLedger(l);
  const {data,error}=await sb.from('ledgers')
    .update({data:sent,revision:expected+1,updated_at:nowIso()})
    .eq('id',l.id).eq('revision',expected)
    .select('id,invite_code,owner_id,data,revision,updated_at');
  if(error){ setSyncStatus('error',error.message); return; }
  if(!data?.length){
    if(attempt>=2){setSyncStatus('error','다른 기기와 동시에 수정되어 자동 병합에 실패했어요.');return;}
    const {data:row,error:fetchErr}=await sb.from('ledgers').select('id,invite_code,owner_id,data,revision,updated_at').eq('id',l.id).single();
    if(fetchErr){setSyncStatus('error',fetchErr.message);return;}
    const remote=normalizeLedgerRow(row), merged=mergeLedgers(remote,l);
    replaceLedger(merged);
    return syncLedger(merged,attempt+1);
  }
  const synced=normalizeLedgerRow(data[0]);replaceLedger(synced);clearDirty(l.id);setSyncStatus('synced');
  if(!$('#modalBack')) render();
}
function saveLedger(l){ saveCache(); markDirty(l.id); syncLedger(l); }
async function flushDirty(){
  if(!navigator.onLine||!sb)return;
  for(const id of [...prefs.dirtyLedgerIds]){ const l=state.ledgers.find(x=>x.id===id); if(l) await syncLedger(l); }
}
window.addEventListener('online',()=>{setSyncStatus('syncing');flushDirty();});
window.addEventListener('offline',()=>setSyncStatus('offline'));

function cashWallet(l){
  const bal={},acquired={},spent={};
  for(const t of visibleTransactions(l)){
    if(t.category===EXCHANGE_CAT&&t.receivedAmount&&t.receivedCurrency){
      bal[t.receivedCurrency]=(bal[t.receivedCurrency]||0)+num(t.receivedAmount);
      acquired[t.receivedCurrency]=(acquired[t.receivedCurrency]||0)+num(t.receivedAmount);
    }
    if(t.paymentMethod==='wallet'){
      bal[t.currency]=(bal[t.currency]||0)-num(t.amount);
      spent[t.currency]=(spent[t.currency]||0)+num(t.amount);
    }
  }
  return {bal,acquired,spent};
}
function settlementForCurrency(l,currency){
  const paid={},used={};(l.participants||[]).forEach(p=>{paid[p.id]=0;used[p.id]=0;});
  for(const t of visibleTransactions(l)){
    if(!t.settlementIncluded||t.currency!==currency||t.paymentMethod==='wallet') continue;
    const amt=num(t.amount);if(!amt)continue;
    if(t.payerId&&paid[t.payerId]!==undefined) paid[t.payerId]+=amt;
    const ids=(t.burdenIds||[]).filter(id=>used[id]!==undefined);if(!ids.length)continue;
    const share=amt/ids.length;ids.forEach(id=>used[id]+=share);
  }
  const balances={};l.participants.forEach(p=>balances[p.id]=(paid[p.id]||0)-(used[p.id]||0));
  const creditors=l.participants.map(p=>({id:p.id,amt:balances[p.id]})).filter(x=>x.amt>0.005).sort((a,b)=>b.amt-a.amt);
  const debtors=l.participants.map(p=>({id:p.id,amt:-balances[p.id]})).filter(x=>x.amt>0.005).sort((a,b)=>b.amt-a.amt);
  const transfers=[];let i=0,j=0;
  while(i<debtors.length&&j<creditors.length){const x=Math.min(debtors[i].amt,creditors[j].amt);if(x>0.005)transfers.push({from:debtors[i].id,to:creditors[j].id,amount:x});debtors[i].amt-=x;creditors[j].amt-=x;if(debtors[i].amt<=0.005)i++;if(creditors[j].amt<=0.005)j++;}
  return {paid,used,balances,transfers};
}
function settlementCurrencies(l){ return [...new Set(visibleTransactions(l).filter(t=>t.settlementIncluded&&t.paymentMethod!=='wallet').map(t=>t.currency))]; }
function summaryByCurrency(l){const out={};for(const t of visibleTransactions(l)){if(t.paymentMethod==='wallet')continue;out[t.currency]=(out[t.currency]||0)+num(t.amount);}return out;}

function render(){
  if(!prefs.cloud){renderSetup();return;}
  const app=$('#app');
  if(prefs.view==='ledgers'||!prefs.activeLedgerId){app.innerHTML=ledgerListHTML();bindLedgerList();return;}
  const l=activeLedger();if(!l){prefs.view='ledgers';prefs.activeLedgerId=null;savePrefs();return render();}
  app.innerHTML=ledgerShellHTML(l);bindLedgerShell(l);
}
function ledgerListHTML(){
  const hasV3=!!localStorage.getItem(V3_KEY);
  return `<div class="shell"><div class="topbar"><div class="grow"><h1>같이가계부</h1><div class="sub"><span id="cloudStatus">${cloudPill()}</span></div></div><button class="iconbtn" id="cloudCfg">☁︎</button><button class="iconbtn" id="newLedgerBtn">＋</button></div>
  <div class="content stack">
    ${state.ledgers.length?`<div class="ledger-list">${state.ledgers.map(l=>`<div class="card ledger-card" data-open="${l.id}"><div class="emoji">${esc(l.emoji||'💸')}</div><div><div class="name">${esc(l.name)}</div><div class="tiny">참여자 ${l.participants.length}명 · 기본 ${l.defaultCurrency} · 공유</div></div><div class="chev">›</div></div>`).join('')}</div>`:`<div class="card empty"><div class="emoji-big">🧾</div><b>아직 공유 가계부가 없어요</b><div class="small" style="margin-top:6px">새로 만들거나 초대코드로 참여하세요.</div><div class="empty-actions"><button class="btn sm" id="emptyNew">+ 만들기</button><button class="btn sm secondary" id="emptyJoin">초대코드 참여</button></div></div>`}
    <div class="row"><button class="btn full grow" id="newLedgerBtn2">+ 새 가계부</button><button class="btn secondary full grow" id="joinLedgerBtn">초대코드 참여</button></div>
    ${hasV3?`<button class="btn secondary full" id="importV3">이 기기의 V3 가계부 가져오기</button>`:''}
    ${syncMessage?`<div class="tiny dangertext">${esc(syncMessage)}</div>`:''}
  </div></div>`;
}
function bindLedgerList(){
  ['#newLedgerBtn','#newLedgerBtn2','#emptyNew'].forEach(s=>$(s)?.addEventListener('click',openLedgerModal));
  ['#joinLedgerBtn','#emptyJoin'].forEach(s=>$(s)?.addEventListener('click',()=>openJoinModal()));
  $('#cloudCfg')?.addEventListener('click',openCloudSettings);
  $('#importV3')?.addEventListener('click',importV3Ledgers);
  $$('[data-open]').forEach(el=>el.onclick=()=>{prefs.activeLedgerId=el.dataset.open;prefs.view='ledger';prefs.tab='home';savePrefs();render();});
}
function ledgerShellHTML(l){
  return `<div class="shell"><div class="topbar"><button class="iconbtn" id="backLedgers">‹</button><div class="grow" style="padding-left:10px"><h1>${esc(l.emoji||'💸')} ${esc(l.name)}</h1><div class="sub"><span id="cloudStatus">${cloudPill()}</span> · ${l.defaultCurrency} · ${l.participants.length}명</div></div><button class="iconbtn" id="settingsBtn">⚙︎</button></div>
  <div class="content">${tabHTML(l)}</div><nav class="bottomnav"><div class="inner">${navBtn('home','⌂','홈')}${navBtn('history','≡','내역')}<button class="navbtn add" id="addTx"><span class="i">＋</span><span>지출</span></button>${navBtn('cash','¤','현금')}${navBtn('settlement','⇄','정산')}</div></nav></div>`;
}
function navBtn(id,icon,label){return `<button class="navbtn ${prefs.tab===id?'active':''}" data-tab="${id}"><span class="i">${icon}</span><span>${label}</span></button>`;}
function bindLedgerShell(l){
  $('#backLedgers').onclick=()=>{prefs.view='ledgers';prefs.activeLedgerId=null;savePrefs();render();};
  $('#settingsBtn').onclick=()=>openSettings(l);
  $('#addTx').onclick=()=>openTxModal(l);
  $$('[data-tab]').forEach(b=>b.onclick=()=>{prefs.tab=b.dataset.tab;savePrefs();render();});
  if(prefs.tab==='history') bindHistory(l);
  if(prefs.tab==='home'||prefs.tab==='cash') $$('[data-edit]').forEach(x=>x.onclick=()=>openTxModal(l,x.dataset.edit));
}
function tabHTML(l){if(prefs.tab==='history')return historyHTML(l);if(prefs.tab==='cash')return cashHTML(l);if(prefs.tab==='settlement')return settlementHTML(l);return homeHTML(l);}

function homeHTML(l){
  const sums=summaryByCurrency(l),cw=cashWallet(l);const recent=[...visibleTransactions(l)].sort((a,b)=>(b.date+b.createdAt).localeCompare(a.date+a.createdAt)).slice(0,5);
  return `<div class="stack"><div class="card hero"><div class="muted small">정산 기준 누적 지출</div><div style="margin-top:10px" class="currency-block">${Object.keys(sums).length?Object.entries(sums).map(([c,v])=>`<div class="currency-line"><span>${c}</span><b>${money(v,c)}</b></div>`).join(''):`<div class="big">0</div>`}</div></div>
  <div class="grid2"><div class="metric"><div class="label">참여자</div><div class="value">${l.participants.length}명</div></div><div class="metric"><div class="label">기록 수</div><div class="value">${visibleTransactions(l).length}건</div></div></div>
  <div class="card"><div class="row between"><h3>현금지갑</h3><span class="tiny">환전·인출 → 현금 사용</span></div>${Object.keys(cw.bal).length?Object.entries(cw.bal).map(([c,v])=>`<div class="currency-line"><span>${c}</span><b class="${v<0?'dangertext':''}">${money(v,c)}</b></div>`).join(''):`<div class="muted small">아직 현금지갑 기록이 없어요.</div>`}</div>
  <div><div class="section-title">최근 내역</div><div class="card">${recent.length?recent.map(t=>txRow(l,t,true)).join(''):`<div class="empty">지출을 추가해보세요.</div>`}</div></div></div>`;
}
function txRow(l,t,editable=false){
  const payer=participant(l,t.payerId)?.name||'-';
  const burdenIds=t.burdenIds||[];
  let burdenLabel='-';
  if(burdenIds.length===l.participants.length&&l.participants.length>1) burdenLabel='전체 엔빵';
  else if(burdenIds.length===1) burdenLabel=participant(l,burdenIds[0])?.name||'-';
  else if(burdenIds.length>1) burdenLabel=burdenIds.map(id=>participant(l,id)?.name).filter(Boolean).join(', ');
  const exchange=t.category===EXCHANGE_CAT&&t.receivedAmount?`<div class="small" style="margin-top:4px">${money(t.amount,t.currency)} → <b>${money(t.receivedAmount,t.receivedCurrency)}</b></div>`:'';
  const memo=t.memo?.trim()?`<div class="tx-memo">${esc(t.memo.trim())}</div>`:'';
  return `<div class="tx" ${editable?`data-edit="${t.id}"`:''}><div class="row between"><div class="grow"><div class="tx-title">${esc(t.title||t.category)}</div>${exchange}<div class="meta"><span>${esc(t.category)}</span><span>· ${t.paymentMethod==='wallet'?'현금지갑':t.paymentMethod==='cash'?'개인현금':'카드·계좌'}</span>${!t.settlementIncluded?'<span class="tag off">정산 제외</span>':''}${t.paymentMethod==='wallet'?'<span class="tag cash">현금</span>':''}</div><div class="tx-detail"><span><b>결제</b> ${esc(payer)}</span><span><b>부담</b> ${esc(burdenLabel)}</span></div>${memo}</div><div class="amount">${money(t.amount,t.currency)}</div></div></div>`;
}

function historyHTML(l){
  return `<div><input id="histSearch" class="search" placeholder="검색: 오셔닉, 울월스, 피자…"/><div class="filters"><select class="filter-select" id="fCat"><option value="">카테고리 전체</option>${l.categories.map(c=>`<option>${esc(c)}</option>`).join('')}</select><select class="filter-select" id="fPayer"><option value="">결제자 전체</option>${l.participants.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select><select class="filter-select" id="fMethod"><option value="">결제수단 전체</option><option value="card">카드·계좌</option><option value="cash">개인현금</option><option value="wallet">현금지갑</option></select><select class="filter-select" id="fSettle"><option value="">정산 전체</option><option value="on">정산 포함</option><option value="off">정산 제외</option></select></div><div id="historyTotal"></div><div id="historyList"></div></div>`;
}
function bindHistory(l){['#histSearch','#fCat','#fPayer','#fMethod','#fSettle'].forEach(s=>$(s).addEventListener('input',()=>renderHistoryList(l)));renderHistoryList(l);}
function renderHistoryList(l){
  const q=$('#histSearch').value.trim().toLowerCase(),cat=$('#fCat').value,payer=$('#fPayer').value,method=$('#fMethod').value,settle=$('#fSettle').value;
  let list=visibleTransactions(l).filter(t=>(!q||`${t.title} ${t.memo} ${t.category}`.toLowerCase().includes(q))&&(!cat||t.category===cat)&&(!payer||t.payerId===payer)&&(!method||t.paymentMethod===method)&&(!settle||(settle==='on'?t.settlementIncluded:!t.settlementIncluded)));

  const totals={};
  list.forEach(t=>{ totals[t.currency]=(totals[t.currency]||0)+num(t.amount); });
  const totalEntries=Object.entries(totals);
  $('#historyTotal').innerHTML=`<div class="history-total card"><div><div class="history-total-label">총 지출</div><div class="tiny">${list.length}건 · 현재 검색/필터 기준</div></div><div class="history-total-values">${totalEntries.length?totalEntries.map(([c,v])=>`<div>${money(v,c)}</div>`).join(''):`<div>${money(0,l.defaultCurrency)}</div>`}</div></div>`;

  list.sort((a,b)=>(b.date+b.createdAt).localeCompare(a.date+a.createdAt));const groups={};list.forEach(t=>(groups[t.date]??=[]).push(t));
  $('#historyList').innerHTML=Object.keys(groups).length?Object.entries(groups).map(([d,arr])=>`<div class="date-head">${dateLabel(d)}</div><div class="card">${arr.map(t=>txRow(l,t,true)).join('')}</div>`).join(''):`<div class="card empty">조건에 맞는 내역이 없어요.</div>`;
  $$('[data-edit]',$('#historyList')).forEach(x=>x.onclick=()=>openTxModal(l,x.dataset.edit));
}
function cashHTML(l){
  const cw=cashWallet(l);const currencies=[...new Set([...Object.keys(cw.bal),...Object.keys(cw.acquired),...Object.keys(cw.spent)])];
  const txs=visibleTransactions(l).filter(t=>t.paymentMethod==='wallet'||t.category===EXCHANGE_CAT).sort((a,b)=>(b.date+b.createdAt).localeCompare(a.date+a.createdAt));
  return `<div class="stack">${currencies.length?currencies.map(c=>`<div class="card"><div class="row between"><div><div class="tiny">${c} 현금지갑</div><div style="font-size:26px;font-weight:900;margin-top:4px">${money(cw.bal[c]||0,c)}</div></div><div class="right tiny">총 확보 ${money(cw.acquired[c]||0,c)}<br>총 사용 ${money(cw.spent[c]||0,c)}</div></div></div>`).join(''):`<div class="card empty"><div class="emoji-big">💵</div>환전·현금인출을 기록하면<br>현금지갑이 생겨요.</div>`}<div><div class="section-title">현금 흐름</div><div class="card">${txs.length?txs.map(t=>txRow(l,t,true)).join(''):`<div class="empty">현금 관련 내역이 없어요.</div>`}</div></div></div>`;
}
function settlementHTML(l){
  const currencies=settlementCurrencies(l),cw=cashWallet(l);
  return `<div class="stack">${currencies.length?currencies.map(c=>{const s=settlementForCurrency(l,c);return `<div class="card"><div class="row between"><h3>${c} 정산</h3><span class="tiny">정산 포함 내역 기준</span></div><div class="stack">${l.participants.map(p=>`<div class="person-card"><div class="person-name">${esc(p.name)}</div><div class="person-stats"><div class="statbox"><div class="k">결제금액</div><div class="v">${money(s.paid[p.id]||0,c)}</div></div><div class="statbox"><div class="k">총 사용금액</div><div class="v">${money(s.used[p.id]||0,c)}</div></div></div></div>`).join('')}</div><div class="hr"></div><h3>최종 송금</h3>${s.transfers.length?s.transfers.map(tr=>`<div class="transfer"><div><b>${esc(participant(l,tr.from)?.name)}</b><span class="arrow">→</span><b>${esc(participant(l,tr.to)?.name)}</b></div><div class="amount">${money(tr.amount,c)}</div></div>`).join(''):`<div class="muted small">서로 정산할 금액이 없어요.</div>`}</div>`;}).join(''):`<div class="card empty">정산 포함 내역이 아직 없어요.</div>`}${Object.keys(cw.bal).length?`<div class="card"><h3>참고 · 현금지갑 잔액</h3>${Object.entries(cw.bal).map(([c,v])=>`<div class="currency-line"><span>${c}</span><b>${money(v,c)}</b></div>`).join('')}<div class="tiny" style="margin-top:9px">현금지갑 지출은 환전·현금인출 때 이미 정산된 것으로 보고 최종 송금 계산에서는 제외합니다.</div></div>`:''}</div>`;
}

function modal(inner){const back=document.createElement('div');back.className='modal-back';back.id='modalBack';back.innerHTML=`<div class="modal">${inner}</div>`;document.body.appendChild(back);$('[data-close]',back)?.addEventListener('click',closeModal);back.addEventListener('click',e=>{if(e.target===back)closeModal();});}
function closeModal(){ $('#modalBack')?.remove(); }

function openLedgerModal(){
  modal(`<div class="modal-head"><h2>새 공유 가계부</h2><button class="close" data-close>✕</button></div><form class="form" id="ledgerForm"><div class="field"><label>가계부 이름</label><input name="name" required placeholder="예: 일본 여행, 1월 생활비"></div><div class="grid2"><div class="field"><label>아이콘</label><input name="emoji" value="💸"></div><div class="field"><label>기본 통화</label><select name="currency">${CURRENCIES.map(c=>`<option>${c}</option>`).join('')}</select></div></div><div class="field"><label>내 이름</label><input name="myName" required placeholder="예: 다해"></div><div class="field"><label>미리 추가할 참여자 (선택)</label><input name="others" placeholder="멤피스, 친구A"><div class="tiny">초대받을 사람을 미리 넣어둘 수 있어요. 쉼표로 구분합니다.</div></div><button class="btn full">가계부 만들기</button></form>`);
  $('#ledgerForm').onsubmit=async e=>{
    e.preventDefault();const fd=new FormData(e.currentTarget);const myName=String(fd.get('myName')).trim();
    const me={id:uid(),name:myName,linkedUserId:authUser.id};
    const others=String(fd.get('others')||'').split(',').map(x=>x.trim()).filter(Boolean).filter(x=>x!==myName).map(name=>({id:uid(),name}));
    const l={version:4,name:String(fd.get('name')).trim(),emoji:String(fd.get('emoji')||'💸'),defaultCurrency:fd.get('currency'),participants:[me,...others],categories:[...BASE_CATEGORIES],transactions:[],createdAt:nowIso(),settingsUpdatedAt:nowIso()};
    setSyncStatus('syncing');
    const {data,error}=await sb.rpc('create_shared_ledger',{p_data:l,p_display_name:myName});
    if(error){setSyncStatus('error',error.message);toast(`생성 실패: ${error.message}`);return;}
    const row=Array.isArray(data)?data[0]:data; if(!row?.ledger_id){toast('가계부 ID를 받지 못했어요');return;}
    prefs.profileByLedger[row.ledger_id]=me.id;prefs.activeLedgerId=row.ledger_id;prefs.view='ledger';prefs.tab='home';savePrefs();closeModal();await loadLedgers();render();toast('공유 가계부를 만들었어요');
  };
}
function openJoinModal(prefill=''){
  modal(`<div class="modal-head"><h2>가계부 참여</h2><button class="close" data-close>✕</button></div><form class="form" id="joinForm"><div class="field"><label>초대코드</label><input name="code" required value="${esc(prefill)}" placeholder="예: A1B2C3D4" style="text-transform:uppercase"></div><div class="field"><label>내 이름</label><input name="name" required placeholder="가계부에 표시될 이름"></div><button class="btn full">참여하기</button></form>`);
  $('#joinForm').onsubmit=async e=>{
    e.preventDefault();const fd=new FormData(e.currentTarget),code=String(fd.get('code')).trim().toUpperCase(),name=String(fd.get('name')).trim();setSyncStatus('syncing');
    const {data,error}=await sb.rpc('join_shared_ledger',{p_invite_code:code,p_display_name:name});
    if(error){setSyncStatus('error',error.message);toast('초대코드를 확인해주세요');return;}
    const ledgerId=data;await loadLedgers();let l=state.ledgers.find(x=>x.id===ledgerId);if(!l){toast('가계부를 불러오지 못했어요');return;}
    let p=l.participants.find(x=>x.linkedUserId===authUser.id);
    if(!p){p=l.participants.find(x=>x.name===name);if(p)p.linkedUserId=authUser.id;else{p={id:uid(),name,linkedUserId:authUser.id};l.participants.push(p);}l.settingsUpdatedAt=nowIso();replaceLedger(l);await syncLedger(l);}
    prefs.profileByLedger[l.id]=p.id;prefs.activeLedgerId=l.id;prefs.view='ledger';prefs.tab='home';savePrefs();closeModal();render();toast('가계부에 참여했어요');
  };
}

function openTxModal(l,txId=null){
  const t=txId?visibleTransactions(l).find(x=>x.id===txId):null,isEdit=!!t,meId=myParticipantId(l);
  const init={date:t?.date||today(),title:t?.title||'',category:t?.category||'식비',amount:t?.amount||'',currency:t?.currency||l.defaultCurrency,payerId:t?.payerId||meId||l.participants[0]?.id,paymentMethod:t?.paymentMethod||'card',burdenIds:t?.burdenIds?.length?t.burdenIds:l.participants.map(p=>p.id),settlementIncluded:t?.settlementIncluded??true,receivedAmount:t?.receivedAmount||'',receivedCurrency:t?.receivedCurrency||l.defaultCurrency,memo:t?.memo||''};
  modal(`<div class="modal-head"><h2>${isEdit?'내역 수정':'지출 추가'}</h2><button class="close" data-close>✕</button></div><form class="form" id="txForm"><div class="grid2"><div class="field"><label>날짜</label><input type="date" name="date" value="${init.date}"></div><div class="field"><label>카테고리</label><select name="category" id="txCategory">${l.categories.map(c=>`<option ${c===init.category?'selected':''}>${esc(c)}</option>`).join('')}</select></div></div><div class="field"><label>항목명</label><input name="title" value="${esc(init.title)}" placeholder="예: 울월스 장보기"></div><div class="grid2"><div class="field"><label>지출 금액</label><input name="amount" inputmode="decimal" value="${init.amount}" required placeholder="0"></div><div class="field"><label>통화</label><select name="currency">${CURRENCIES.map(c=>`<option ${c===init.currency?'selected':''}>${c}</option>`).join('')}</select></div></div><div id="exchangeFields" style="display:none"><div class="note" style="margin-bottom:10px">환전·현금인출은 <b>실제로 빠져나간 돈</b>과 <b>받은 현금</b>을 함께 기록합니다.</div><div class="grid2"><div class="field"><label>받은 현금</label><input name="receivedAmount" inputmode="decimal" value="${init.receivedAmount}" placeholder="0"></div><div class="field"><label>받은 통화</label><select name="receivedCurrency">${CURRENCIES.map(c=>`<option ${c===init.receivedCurrency?'selected':''}>${c}</option>`).join('')}</select></div></div></div><div class="field"><label>결제수단</label><div class="segment" id="methodSeg"><button type="button" data-method="card">카드·계좌</button><button type="button" data-method="cash">개인현금</button><button type="button" data-method="wallet">현금지갑</button></div><input type="hidden" name="paymentMethod" value="${init.paymentMethod}"><div id="walletNote" class="note warnnote" style="display:none">현금지갑은 환전·인출할 때 이미 정산되므로 <b>정산 제외</b>로 자동 설정됩니다.</div></div><div class="field"><label id="payerLabel">결제자</label><div class="chips" id="payerChips">${l.participants.map(p=>`<button type="button" class="chip ${p.id===init.payerId?'active':''}" data-payer="${p.id}">${esc(p.name)}</button>`).join('')}</div><input type="hidden" name="payerId" value="${init.payerId}"></div><div class="field"><label>부담자</label><div class="segment" id="burdenMode"><button type="button" data-bmode="all">전체 엔빵</button><button type="button" data-bmode="me">나만</button><button type="button" data-bmode="custom">직접 선택</button></div><div class="chips" id="burdenChips" style="margin-top:8px">${l.participants.map(p=>`<button type="button" class="chip ${init.burdenIds.includes(p.id)?'active':''}" data-burden="${p.id}">${esc(p.name)}</button>`).join('')}</div></div><div class="switchrow"><div><b class="small">정산에 포함</b><div class="tiny">끄면 내역에는 남고 최종 정산에서는 빠져요.</div></div><div class="switch ${init.settlementIncluded?'on':''}" id="settleSwitch"></div><input type="hidden" name="settlementIncluded" value="${init.settlementIncluded?'1':'0'}"></div><div class="field"><label>메모</label><textarea name="memo" placeholder="선택사항">${esc(init.memo)}</textarea></div><div class="row">${isEdit?'<button type="button" class="btn danger grow" id="deleteTx">삭제</button>':''}<button class="btn grow">${isEdit?'저장':'추가'}</button></div></form>`);
  const form=$('#txForm');const updateCategory=()=>{$('#exchangeFields').style.display=$('#txCategory').value===EXCHANGE_CAT?'block':'none';};updateCategory();$('#txCategory').onchange=updateCategory;
  function setSettlement(on,lock=false){form.settlementIncluded.value=on?'1':'0';$('#settleSwitch').classList.toggle('on',on);$('#settleSwitch').style.pointerEvents=lock?'none':'auto';}
  function setMethod(m){form.paymentMethod.value=m;$$('[data-method]').forEach(b=>b.classList.toggle('active',b.dataset.method===m));const wallet=m==='wallet';$('#walletNote').style.display=wallet?'block':'none';$('#payerLabel').textContent=wallet?'사용한 사람':'결제자';if(wallet)setSettlement(false,true);else $('#settleSwitch').style.pointerEvents='auto';}
  setMethod(init.paymentMethod);$$('[data-method]').forEach(b=>b.onclick=()=>setMethod(b.dataset.method));$('#settleSwitch').onclick=()=>{if(form.paymentMethod.value==='wallet')return;setSettlement(form.settlementIncluded.value!=='1');};
  $$('[data-payer]').forEach(b=>b.onclick=()=>{form.payerId.value=b.dataset.payer;$$('[data-payer]').forEach(x=>x.classList.toggle('active',x===b));});
  let bmode='custom';const allIds=l.participants.map(p=>p.id);if(init.burdenIds.length===allIds.length&&allIds.every(id=>init.burdenIds.includes(id)))bmode='all';else if(init.burdenIds.length===1&&init.burdenIds[0]===meId)bmode='me';
  function applyBMode(mode){bmode=mode;$$('[data-bmode]').forEach(b=>b.classList.toggle('active',b.dataset.bmode===mode));if(mode==='all')$$('[data-burden]').forEach(b=>b.classList.add('active'));if(mode==='me')$$('[data-burden]').forEach(b=>b.classList.toggle('active',b.dataset.burden===meId));$('#burdenChips').style.display=mode==='custom'?'flex':'none';}
  applyBMode(bmode);$$('[data-bmode]').forEach(b=>b.onclick=()=>applyBMode(b.dataset.bmode));$$('[data-burden]').forEach(b=>b.onclick=()=>{b.classList.toggle('active');applyBMode('custom');});
  form.onsubmit=e=>{e.preventDefault();const fd=new FormData(form),burdenIds=$$('[data-burden].active').map(b=>b.dataset.burden);if(!burdenIds.length){toast('부담자를 한 명 이상 선택해주세요');return;}const tx={id:t?.id||uid(),date:fd.get('date'),title:fd.get('title')||fd.get('category'),category:fd.get('category'),amount:num(fd.get('amount')),currency:fd.get('currency'),payerId:fd.get('payerId'),paymentMethod:fd.get('paymentMethod'),burdenIds,settlementIncluded:fd.get('settlementIncluded')==='1',receivedAmount:fd.get('category')===EXCHANGE_CAT?num(fd.get('receivedAmount')):0,receivedCurrency:fd.get('category')===EXCHANGE_CAT?fd.get('receivedCurrency'):null,memo:fd.get('memo'),createdBy:t?.createdBy||meId||l.participants[0]?.id,createdAt:t?.createdAt||nowIso(),updatedAt:nowIso()};if(tx.category===EXCHANGE_CAT&&!tx.receivedAmount){toast('받은 현금 금액을 입력해주세요');return;}if(isEdit){const i=l.transactions.findIndex(x=>x.id===t.id);l.transactions[i]=tx;}else l.transactions.push(tx);saveLedger(l);closeModal();render();toast(isEdit?'수정했어요':'추가했어요');};
  if(isEdit)$('#deleteTx').onclick=()=>{if(confirm('이 내역을 삭제할까요?')){const x=l.transactions.find(z=>z.id===t.id);x.deletedAt=nowIso();x.updatedAt=x.deletedAt;saveLedger(l);closeModal();render();toast('삭제했어요');}};
}

function openSettings(l){
  const me=myParticipantId(l),isOwner=l.__ownerId===authUser?.id;
  modal(`<div class="modal-head"><h2>가계부 설정</h2><button class="close" data-close>✕</button></div><div class="stack"><div class="card"><div class="field"><label>가계부 이름</label><input id="setName" value="${esc(l.name)}"></div><div class="grid2" style="margin-top:10px"><div class="field"><label>아이콘</label><input id="setEmoji" value="${esc(l.emoji||'💸')}"></div><div class="field"><label>기본 통화</label><select id="setCurrency">${CURRENCIES.map(c=>`<option ${c===l.defaultCurrency?'selected':''}>${c}</option>`).join('')}</select></div></div><button class="btn full" id="saveBasic" style="margin-top:12px">기본 설정 저장</button></div>
  <div class="card"><h3>이 기기에서 나는 누구?</h3><select id="currentUserSel">${l.participants.map(p=>`<option value="${p.id}" ${p.id===me?'selected':''}>${esc(p.name)}</option>`).join('')}</select><div class="tiny" style="margin-top:6px">내역의 등록자와 ‘나만’ 부담을 정할 때 사용합니다.</div></div>
  <div class="card"><div class="row between"><h3>참여자</h3><button class="btn sm secondary" id="addPerson">+ 추가</button></div><div class="settings-list">${l.participants.map(p=>`<div class="setting-row"><div class="row"><div class="avatar">${esc(p.name.slice(0,1))}</div><div><b>${esc(p.name)}</b>${p.linkedUserId?'<div class="tiny">앱 사용자 연결됨</div>':''}</div></div><button class="btn sm danger" data-del-person="${p.id}">삭제</button></div>`).join('')}</div></div>
  <div class="card"><div class="row between"><h3>카테고리</h3><button class="btn sm secondary" id="addCategory">+ 추가</button></div><div class="chips">${l.categories.map(c=>`<span class="chip">${esc(c)}</span>`).join('')}</div></div>
  <div class="card"><h3>공유</h3><div class="tiny">초대코드</div><div class="codebox invite-code" style="margin:8px 0 10px">${esc(l.__inviteCode||'')}</div><div class="row"><button class="btn secondary grow" id="copyCode">코드 복사</button><button class="btn grow" id="copyLink">초대링크 복사</button></div><div class="tiny" style="margin-top:8px">초대링크에는 이 앱의 공개 연결정보와 초대코드가 포함됩니다. 비밀키는 사용하지 않습니다.</div></div>
  <div class="card"><h3>백업</h3><button class="btn secondary full" id="exportLedger">JSON 백업 다운로드</button></div>
  ${isOwner?'<button class="btn danger full" id="deleteLedger">가계부 삭제</button>':'<div class="note">이 가계부의 삭제는 만든 사람만 할 수 있어요.</div>'}</div>`);
  $('#saveBasic').onclick=()=>{l.name=$('#setName').value.trim()||l.name;l.emoji=$('#setEmoji').value.trim()||'💸';l.defaultCurrency=$('#setCurrency').value;l.settingsUpdatedAt=nowIso();saveLedger(l);closeModal();render();toast('저장했어요');};
  $('#currentUserSel').onchange=e=>{const id=e.target.value;prefs.profileByLedger[l.id]=id;l.participants.forEach(p=>{if(p.linkedUserId===authUser.id&&p.id!==id)delete p.linkedUserId;});const p=participant(l,id);if(p)p.linkedUserId=authUser.id;savePrefs();saveLedger(l);};
  $('#addPerson').onclick=()=>{const name=prompt('참여자 이름');if(!name?.trim())return;l.participants.push({id:uid(),name:name.trim()});l.settingsUpdatedAt=nowIso();saveLedger(l);closeModal();openSettings(l);};
  $$('[data-del-person]').forEach(b=>b.onclick=()=>{const id=b.dataset.delPerson;if(visibleTransactions(l).some(t=>t.payerId===id||(t.burdenIds||[]).includes(id)||t.createdBy===id)){alert('이 참여자가 사용된 내역이 있어 삭제할 수 없어요.');return;}if(l.participants.length<=1){alert('참여자는 최소 1명 필요해요.');return;}if(confirm('이 참여자를 삭제할까요?')){l.participants=l.participants.filter(p=>p.id!==id);if(prefs.profileByLedger[l.id]===id)delete prefs.profileByLedger[l.id];savePrefs();l.settingsUpdatedAt=nowIso();saveLedger(l);closeModal();openSettings(l);}});
  $('#addCategory').onclick=()=>{const name=prompt('새 카테고리 이름');if(!name?.trim()||l.categories.includes(name.trim()))return;l.categories.push(name.trim());l.settingsUpdatedAt=nowIso();saveLedger(l);closeModal();openSettings(l);};
  $('#copyCode').onclick=()=>copyText(l.__inviteCode,'초대코드를 복사했어요');
  $('#copyLink').onclick=()=>copyText(makeInviteLink(l),'초대링크를 복사했어요');
  $('#exportLedger').onclick=()=>{const blob=new Blob([JSON.stringify(cleanLedger(l),null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`${l.name.replace(/\s+/g,'_')}_backup.json`;a.click();URL.revokeObjectURL(a.href);};
  $('#deleteLedger')?.addEventListener('click',async()=>{if(!confirm(`“${l.name}” 가계부를 정말 삭제할까요?\n공유 중인 모든 사람에게서 사라집니다.`))return;const {error}=await sb.from('ledgers').delete().eq('id',l.id);if(error){toast(`삭제 실패: ${error.message}`);return;}state.ledgers=state.ledgers.filter(x=>x.id!==l.id);prefs.activeLedgerId=null;prefs.view='ledgers';savePrefs();saveCache();closeModal();render();});
}
function makeInviteLink(l){
  const base=location.href.split('#')[0];
  const q=new URLSearchParams({join:l.__inviteCode||'',sburl:prefs.cloud.url,sbkey:prefs.cloud.key});
  return `${base}#${q.toString()}`;
}
async function copyText(text,msg){try{await navigator.clipboard.writeText(text);toast(msg);}catch{prompt('복사해서 보내주세요',text);}}

function openCloudSettings(){
  modal(`<div class="modal-head"><h2>클라우드 연결</h2><button class="close" data-close>✕</button></div><div class="stack"><div class="card"><div class="status-row"><b>현재 상태</b><span>${cloudPill()}</span></div><div class="tiny" style="margin-top:8px">데이터는 Supabase DB에 저장되고 이 기기에는 오프라인용 사본도 남습니다.</div></div><div class="card"><div class="field"><label>Project URL</label><input id="cfgUrl" value="${esc(prefs.cloud?.url||'')}"></div><div class="field"><label>Publishable key</label><textarea id="cfgKey" rows="3">${esc(prefs.cloud?.key||'')}</textarea></div><button class="btn full" id="saveCloudCfg">연결정보 변경</button></div><button class="btn danger full" id="resetCloud">이 기기의 연결정보 초기화</button></div>`);
  $('#saveCloudCfg').onclick=()=>{prefs.cloud={url:$('#cfgUrl').value.trim(),key:$('#cfgKey').value.trim()};savePrefs();location.reload();};
  $('#resetCloud').onclick=()=>{if(confirm('가계부 데이터는 클라우드에 그대로 있지만, 이 기기에서 다시 연결해야 합니다. 초기화할까요?')){prefs.cloud=null;prefs.activeLedgerId=null;prefs.view='ledgers';savePrefs();location.reload();}};
}

async function importV3Ledgers(){
  let v3;try{v3=JSON.parse(localStorage.getItem(V3_KEY));}catch{return toast('V3 데이터를 읽지 못했어요');}
  if(!v3?.ledgers?.length)return toast('가져올 V3 가계부가 없어요');
  if(!confirm(`${v3.ledgers.length}개의 V3 가계부를 클라우드로 가져올까요?`))return;
  setSyncStatus('syncing');
  for(const old of v3.ledgers){
    const l=JSON.parse(JSON.stringify(old));delete l.id;delete l.currentUserId;l.version=4;l.settingsUpdatedAt=l.settingsUpdatedAt||nowIso();
    l.participants=l.participants||[];let me=l.participants.find(p=>p.id===old.currentUserId)||l.participants[0];if(!me){me={id:uid(),name:'나'};l.participants=[me];}me.linkedUserId=authUser.id;
    l.transactions=(l.transactions||[]).map(t=>({...t,updatedAt:t.updatedAt||t.createdAt||nowIso()}));
    const {error}=await sb.rpc('create_shared_ledger',{p_data:l,p_display_name:me.name});if(error){toast(`가져오기 중 오류: ${error.message}`);break;}
  }
  await loadLedgers();render();toast('V3 가계부를 가져왔어요');
}

async function boot(force=false){
  if(booting&&!force)return;booting=true;applyHashConfig();
  if(!prefs.cloud){booting=false;renderSetup();return;}
  const ok=await connectCloud();if(!ok){booting=false;return;}
  await loadLedgers();
  if(prefs.activeLedgerId&&!state.ledgers.some(l=>l.id===prefs.activeLedgerId)){prefs.activeLedgerId=null;prefs.view='ledgers';savePrefs();}
  render();
  if(pendingJoinCode){const code=pendingJoinCode;pendingJoinCode=null;const existing=state.ledgers.find(l=>(l.__inviteCode||'').toUpperCase()===code);if(existing){prefs.activeLedgerId=existing.id;prefs.view='ledger';savePrefs();render();}else setTimeout(()=>openJoinModal(code),60);}
  await flushDirty();booting=false;
}

if('serviceWorker' in navigator&&location.protocol.startsWith('http')) navigator.serviceWorker.register('./sw.js?v=4.2',{updateViaCache:'none'}).then(r=>r.update()).catch(()=>{});
boot();
