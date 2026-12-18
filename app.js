(function(){
"use strict";
/* ============ Configuração ============ */
const APP_VERSION = 3; // ao publicar: aumente aqui, em version.json e VERSAO no sw.js
const CFG = window.TAREFAS_CONFIG || {};
const API = (CFG.supabaseUrl || "").replace(/\/+$/, "");
const KEY = CFG.supabaseKey || "";
const HAS_SYNC = !!(API && KEY);
const DEFAULT_LISTS = {
  cats:["Casa","Golden Planejados","Airbnb"],
  resp:["Cristiano","Raquel"],
  status:["A fazer","Em andamento","Aguardando","Concluída"],
  fim:"Concluída"
};
const PALETA = ["#2f6fd0","#c25a12","#e31c5f","#0d7a5a","#8a4fc7","#4f8a10","#0f8a9c","#b8326a","#a15c00","#5b4bdb"];
const cv = c => c && c.startsWith("--") ? "var("+c+")" : c;
const HEX = /^#[0-9a-f]{6}$/i;
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

const $ = id => document.getElementById(id);
const $$ = sel => [...document.querySelectorAll(sel)];
const store = {
  get(k,d){ try{ const v = localStorage.getItem("tar:"+k); return v ? JSON.parse(v) : d; }catch(e){ return d; } },
  set(k,v){ try{ localStorage.setItem("tar:"+k, JSON.stringify(v)); }catch(e){ toast("Memória do aparelho cheia"); } },
  del(k){ try{ localStorage.removeItem("tar:"+k); }catch(e){} }
};
const pad = n => String(n).padStart(2,"0");
const ymd = d => d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const today = () => ymd(new Date());
function el(tag,cls,txt){ const e=document.createElement(tag); if(cls) e.className=cls; if(txt!=null) e.textContent=txt; return e; }

/* ============ Coleção sincronizada ============ */
const iso = t => new Date(t||Date.now()).toISOString();
const COLS = {
  tar:{ table:"tar_tarefas",
    toRow:d => ({id:d.id, descricao:d.descricao||"", categoria:d.categoria||"", responsavel:d.responsavel||"", data_prevista:d.data||null, status:d.status||"",
      obs:d.obs||"", concluida_em:d.concluidaEm||null, autor:d.autor||"", criado_em:iso(d.criadoEm), excluido:!!d.excluido}),
    fromRow:r => ({id:r.id, descricao:r.descricao||"", categoria:r.categoria||"", responsavel:r.responsavel||"", data:r.data_prevista||"", status:r.status||"",
      obs:r.obs||"", concluidaEm:r.concluida_em||"", autor:r.autor||"", criadoEm:Date.parse(r.criado_em)||0, excluido:!!r.excluido}) }
};
const CK = Object.keys(COLS);

/* ============ Estado ============ */
function normLists(l){
  l = l || {}; const o = {};
  for(const k of ["cats","resp","status"]) o[k] = Array.isArray(l[k]) ? l[k].filter(x=>typeof x==="string") : DEFAULT_LISTS[k].slice();
  o.cores = {};
  for(const k of ["cats","resp"]){ o.cores[k] = {}; const src = l.cores && l.cores[k] && typeof l.cores[k]==="object" ? l.cores[k] : {}; for(const n of Object.keys(src)) if(HEX.test(src[n]) && o[k].includes(n)) o.cores[k][n]=src[n]; }
  o.fim = typeof l.fim==="string" && o.status.includes(l.fim) ? l.fim : (o.status.includes(DEFAULT_LISTS.fim) ? DEFAULT_LISTS.fim : o.status[o.status.length-1]||"");
  return o;
}
const S = {
  month: today().slice(0,7),
  data: {}, dirty: {},
  lastPull: store.get("lastPull",{}),
  lists: normLists(store.get("lists",null)),
  listsDirty: store.get("listsDirty",false),
  session: store.get("session",null),
  nome: store.get("nome",""),
  equipe: store.get("equipe",null), membro: true,
  online: null, syncing: false, tab: "tarefas", wide: false, nova: false,
  f: Object.assign({grupo:"abertas", cat:"", resp:"", status:"", q:""}, store.get("filtro",{}), {q:""}),
  sort: store.get("sort",{k:"data",dir:1}),
  calDay: null, calDone: store.get("calDone",true)
};
for(const c of CK){ S.data[c] = new Map(store.get(c,[]).map(d=>[d.id,d])); S.dirty[c] = new Set(store.get("dirty:"+c,[])); }
function saveLocal(){
  for(const c of CK){ store.set(c,[...S.data[c].values()]); store.set("dirty:"+c,[...S.dirty[c]]); }
  store.set("lastPull",S.lastPull);
}
const dirtyCount = () => CK.reduce((s,c)=>s+S.dirty[c].size,0);
const saveFiltro = () => { const {q,...rest}=S.f; store.set("filtro",rest); store.set("sort",S.sort); };

/* ============ Utilidades ============ */
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2,8);
const monthRange = m => { const [y,mo] = m.split("-").map(Number); const last = new Date(y,mo,0).getDate(); return {start:m+"-01", end:m+"-"+pad(last), days:last}; };
const monthName = m => { const [y,mo] = m.split("-").map(Number); const s = new Date(y,mo-1,1).toLocaleDateString("pt-BR",{month:"long",year:"numeric"}); return s.charAt(0).toUpperCase()+s.slice(1); };
const monthShort = m => { const [y,mo] = m.split("-").map(Number); return new Date(y,mo-1,1).toLocaleDateString("pt-BR",{month:"short"}).replace(".",""); };
const shiftMonth = (m,k) => { const [y,mo] = m.split("-").map(Number); const d = new Date(y,mo-1+k,1); return d.getFullYear()+"-"+pad(d.getMonth()+1); };
const addDays = (s,k) => { const [y,m,d]=s.split("-").map(Number); return ymd(new Date(y,m-1,d+k)); };
const dataBR = s => { if(!s) return ""; const [y,m,d]=s.split("-"); return d+"/"+m+"/"+y; };
const diff = (a,b) => { const [y1,m1,d1]=a.split("-").map(Number), [y2,m2,d2]=b.split("-").map(Number); return Math.round((Date.UTC(y2,m2-1,d2)-Date.UTC(y1,m1-1,d1))/86400000); };
function prazoTxt(s){
  if(!s) return "Sem data";
  const n = diff(today(), s);
  if(n===0) return "Hoje"; if(n===1) return "Amanhã"; if(n===-1) return "Ontem";
  const [y,m,d]=s.split("-").map(Number); const dt=new Date(y,m-1,d);
  if(n>1 && n<7) return dt.toLocaleDateString("pt-BR",{weekday:"long"}).replace("-feira","");
  return dt.toLocaleDateString("pt-BR",{day:"2-digit",month:"short",year: y===new Date().getFullYear()?undefined:"2-digit"}).replace(".","");
}
const alive = () => [...S.data.tar.values()].filter(d => !d.excluido);
const isDone = t => !!t.status && t.status===S.lists.fim;
const isLate = t => !isDone(t) && !!t.data && t.data < today();
function corPadrao(key,n){ const i=S.lists[key].indexOf(n); return i<0 ? null : PALETA[(i+(key==="resp"?3:0))%PALETA.length]; }
const corDe = (key,n) => (n && (S.lists.cores[key][n] || corPadrao(key,n))) || "var(--c9)";
const catCor = n => corDe("cats",n);
const respCor = n => corDe("resp",n);
const firstStatus = () => S.lists.status.find(s=>s!==S.lists.fim) || "";
function autorPadrao(){ return S.nome || (S.session && S.session.user && S.session.user.email ? S.session.user.email.split("@")[0] : ""); }
let toastT; function toast(msg){ const t=$("toast"); t.textContent=msg; t.hidden=false; clearTimeout(toastT); toastT=setTimeout(()=>t.hidden=true,2400); }
function showBanner(msg){ const b=$("banner"); b.textContent=msg||""; b.hidden=!msg; }
function armButton(b,label,armedLabel,fn){
  let armed=false,t;
  b.onclick = () => {
    if(!armed){ armed=true; b.classList.add("armed"); b.textContent=armedLabel; t=setTimeout(()=>{armed=false;b.classList.remove("armed");b.textContent=label;},3500); return; }
    clearTimeout(t); armed=false; b.classList.remove("armed"); b.textContent=label; fn();
  };
}
function chipGroup(box,list,current,onPick,allowNone){
  box.innerHTML=""; const all=[...list]; if(current && !all.includes(current)) all.push(current);
  let cur=current;
  all.forEach(name => { const b=el("button","chip",name); b.type="button"; b.setAttribute("aria-pressed",String(name===cur));
    b.onclick=()=>{ cur = (allowNone && cur===name) ? null : name; [...box.children].forEach(c=>c.setAttribute("aria-pressed",String(c.textContent===cur))); onPick(cur); }; box.appendChild(b); });
}

/* ============ Gravação local ============ */
function putLocal(doc){
  doc.atualizadoLocal = Date.now();
  S.data.tar.set(doc.id, doc); S.dirty.tar.add(doc.id); saveLocal(); render(); sync();
}
function setStatus(t,status){
  const n = Object.assign({}, t, {status});
  if(status===S.lists.fim){ if(!n.concluidaEm) n.concluidaEm = today(); } else n.concluidaEm = "";
  putLocal(n);
}
function toggleDone(id){
  const t = S.data.tar.get(id); if(!t) return;
  if(isDone(t)){ setStatus(t, firstStatus()); toast("Tarefa reaberta"); }
  else { setStatus(t, S.lists.fim); toast("Concluída ✓"); }
}

/* ============ Formulário (Nova e Editar) ============ */
function buildForm(host,opts){
  host.innerHTML="";
  const f=el("form","form"); f.noValidate=true; f.autocomplete="off";
  const P=opts.prefix;
  f.innerHTML=`
    <input class="big-in" id="${P}desc" placeholder="O que precisa ser feito?" aria-label="Descrição da tarefa" enterkeyhint="done" maxlength="300">
    <div><span class="lbl">Categoria</span><div class="chips" id="${P}cats"></div></div>
    <div><span class="lbl">Responsável</span><div class="chips" id="${P}resp"></div></div>
    <div><span class="lbl">Data prevista</span>
      <div class="chips" id="${P}quick" style="margin-bottom:8px"></div>
      <div class="field"><input id="${P}data" type="date" aria-label="Data prevista"></div></div>
    <div><span class="lbl">Status</span><div class="chips" id="${P}status"></div></div>
    <div class="field"><label for="${P}obs">Observações</label><textarea id="${P}obs" placeholder="Detalhes, telefone, endereço…"></textarea></div>
    <p class="hint" id="${P}info" hidden style="margin:0"></p>
    <div class="err" id="${P}err" hidden></div>
    <div class="actions" id="${P}acts"></div>`;
  host.appendChild(f);
  const q = k => f.querySelector("#"+P+k);
  const sel = {cat:null, resp:null, status:null};
  const QUICK = [["Hoje",0],["Amanhã",1],["+7 dias",7],["+30 dias",30],["Sem data",null]];
  function quickChips(){
    const box=q("quick"); box.innerHTML="";
    QUICK.forEach(([n,k]) => { const v = k==null ? "" : addDays(today(),k); const b=el("button","chip sm",n); b.type="button";
      b.setAttribute("aria-pressed",String(q("data").value===v)); b.onclick=()=>{ q("data").value=v; quickChips(); }; box.appendChild(b); });
  }
  q("data").addEventListener("input",quickChips);
  function fill(d){
    d = d||{};
    q("desc").value=d.descricao||""; q("obs").value=d.obs||""; q("data").value=d.data||"";
    sel.cat=d.categoria||null; sel.resp=d.responsavel||null; sel.status=d.status||firstStatus();
    chipGroup(q("cats"),S.lists.cats,sel.cat,v=>sel.cat=v,true);
    chipGroup(q("resp"),S.lists.resp,sel.resp,v=>sel.resp=v,true);
    chipGroup(q("status"),S.lists.status,sel.status,v=>sel.status=v,false);
    quickChips();
    const info=q("info"); const partes=[];
    if(d.criadoEm) partes.push("Criada em "+dataBR(ymd(new Date(d.criadoEm)))+(d.autor?" por "+d.autor:""));
    if(d.concluidaEm) partes.push("concluída em "+dataBR(d.concluidaEm));
    info.textContent=partes.join(", ")+(partes.length?".":""); info.hidden=!partes.length;
    q("err").hidden=true;
  }
  function read(){
    const descricao=q("desc").value.trim();
    if(!descricao) return {error:"Escreva o que precisa ser feito."};
    return {doc:{descricao, categoria:sel.cat||"", responsavel:sel.resp||"", data:q("data").value||"", status:sel.status||firstStatus(), obs:q("obs").value.trim()}};
  }
  const acts=q("acts");
  const save=el("button","btn primary",opts.saveLabel); save.type="submit"; acts.appendChild(save);
  if(opts.onDelete){ const del=el("button","btn danger","Excluir"); del.type="button"; armButton(del,"Excluir","Confirmar exclusão",()=>opts.onDelete()); acts.appendChild(del); }
  f.addEventListener("submit",e=>{ e.preventDefault(); const r=read(); if(r.error){ q("err").textContent=r.error; q("err").hidden=false; q("desc").focus(); return; } opts.onSave(r.doc); });
  return {fill, focus:()=>q("desc").focus(), isEmpty:()=>!q("desc").value.trim() && !q("obs").value.trim(), refresh(){ fill(Object.assign(read().doc||{descricao:q("desc").value, obs:q("obs").value, data:q("data").value}, {categoria:sel.cat, responsavel:sel.resp, status:sel.status})); }};
}

let preset = null;
const quick = buildForm($("quickForm"),{prefix:"q", saveLabel:"Salvar tarefa", onSave(d){
  const id=newId();
  const doc=Object.assign({id, criadoEm:Date.now(), autor:autorPadrao(), excluido:false}, d);
  if(doc.status===S.lists.fim) doc.concluidaEm=today();
  putLocal(doc);
  quick.fill(); toast("Tarefa salva");
  if(S.wide){ closeNova(); } else { quick.focus(); }
}});
quick.fill();

let editing=null;
const editF = buildForm($("editForm"),{prefix:"e", saveLabel:"Salvar alterações", onSave(d){
  const old=S.data.tar.get(editing)||{};
  const n=Object.assign({},old,d);
  if(n.status===S.lists.fim){ if(!n.concluidaEm) n.concluidaEm=today(); } else n.concluidaEm="";
  putLocal(n); closeSheet(); toast("Alterações salvas");
}, onDelete(){ const old=S.data.tar.get(editing); if(old) putLocal(Object.assign({},old,{excluido:true})); closeSheet(); toast("Tarefa excluída"); }});
function openTask(id){ const d=S.data.tar.get(id); if(!d) return; editing=id; editF.fill(d); $("sheet").hidden=false; }
function closeSheet(){ $("sheet").hidden=true; editing=null; }
$("sheetClose").onclick=closeSheet; $("sheet").addEventListener("click",e=>{ if(e.target.id==="sheet") closeSheet(); });
document.addEventListener("keydown",e=>{ if(e.key==="Escape" && !$("sheet").hidden) closeSheet(); });

/* ============ Supabase (REST direto, sem biblioteca) ============ */
function setSession(j){
  S.session = {access_token:j.access_token, refresh_token:j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now()/1000)+(j.expires_in||3600), user:{id:j.user&&j.user.id, email:j.user&&j.user.email}};
  store.set("session",S.session);
}
function endSession(msg){ S.session=null; store.del("session"); showLogin(msg); }
async function passwordLogin(email,senha){
  const r = await fetch(API+"/auth/v1/token?grant_type=password",{method:"POST",headers:{apikey:KEY,"Content-Type":"application/json"},body:JSON.stringify({email,password:senha})});
  if(r.ok){ setSession(await r.json()); return {ok:true}; }
  return {ok:false, status:r.status};
}
async function silentLogin(){
  const c = store.get("cred",null); if(!c) return false;
  try{ const r = await passwordLogin(c.e,c.s); if(r.ok){ $("login").hidden=true; return true; } if(r.status===400) store.del("cred"); }catch(e){}
  return false;
}
let refreshing=null;
function refreshToken(){ if(!refreshing) refreshing = doRefresh().finally(()=>{ refreshing=null; }); return refreshing; }
async function doRefresh(){
  const r = await fetch(API+"/auth/v1/token?grant_type=refresh_token",{method:"POST",headers:{apikey:KEY,"Content-Type":"application/json"},body:JSON.stringify({refresh_token:S.session.refresh_token})});
  if(r.ok){ setSession(await r.json()); return true; }
  if(r.status===400 || r.status===401 || r.status===403){
    if(await silentLogin()) return true;
    endSession("Sua sessão expirou. Entre de novo; suas tarefas continuam guardadas neste aparelho.");
    throw {code:"auth"};
  }
  throw {code:"http", status:r.status};
}
async function api(path,opts,retry){
  opts = opts || {}; if(retry===undefined) retry = true;
  if(!S.session) throw {code:"auth"};
  if(Date.now()/1000 > S.session.expires_at-60) await refreshToken();
  const r = await fetch(API+path, Object.assign({}, opts, {headers:Object.assign({apikey:KEY, Authorization:"Bearer "+S.session.access_token, "Content-Type":"application/json"}, opts.headers||{})}));
  if(r.status===401 && retry){ await refreshToken(); return api(path,opts,false); }
  if(!r.ok){ let msg=""; try{ msg=await r.text(); }catch(e){} throw {code:"http", status:r.status, msg}; }
  return r;
}

async function sync(){
  if(!HAS_SYNC || !S.session || S.syncing) { renderSync(); return; }
  S.syncing = true; renderSync();
  try{
    // 0) confere se este e-mail tem acesso
    const rf = await api("/rest/v1/tar_equipe?select=email,admin&order=email");
    S.equipe = await rf.json(); store.set("equipe",S.equipe);
    const eu = (S.session.user.email || "").toLowerCase();
    S.membro = S.equipe.some(f => f.email===eu);
    if(!S.membro){
      S.online = true;
      showBanner("Seu e-mail ("+(S.session.user.email||"")+") ainda não tem acesso às Tarefas. Peça para o administrador adicionar você em Ajustes → Quem tem acesso. O que você cadastrar fica guardado aqui até lá.");
      return;
    }
    let mudou = false;
    for(const c of CK){
      const C = COLS[c];
      // 1) envia o que foi feito neste aparelho
      const ids = [...S.dirty[c]];
      for(let i=0;i<ids.length;i+=200){
        const chunk = ids.slice(i,i+200).map(id => S.data[c].get(id)).filter(Boolean);
        const marks = chunk.map(d => d.atualizadoLocal);
        if(chunk.length) await api("/rest/v1/"+C.table+"?on_conflict=id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(chunk.map(C.toRow))});
        chunk.forEach((d,k) => { const cur=S.data[c].get(d.id); if(!cur || cur.atualizadoLocal===marks[k]) S.dirty[c].delete(d.id); });
        saveLocal();
      }
      // 2) recebe o que os outros aparelhos gravaram (com 5 min de folga para não perder nada)
      const last = S.lastPull[c];
      let desde = last ? new Date(Date.parse(last)-5*60*1000).toISOString() : "1970-01-01T00:00:00Z";
      for(let guard=0; guard<50; guard++){
        const r = await api("/rest/v1/"+C.table+"?select=*&atualizado_em=gt."+encodeURIComponent(desde)+"&order=atualizado_em.asc&limit=1000");
        const rows = await r.json();
        for(const row of rows){ if(!S.dirty[c].has(row.id)){ S.data[c].set(row.id, C.fromRow(row)); mudou = true; } }
        if(rows.length){ desde = rows[rows.length-1].atualizado_em; if(!S.lastPull[c] || Date.parse(desde)>Date.parse(S.lastPull[c])) S.lastPull[c] = desde; }
        if(rows.length<1000) break;
      }
      saveLocal();
    }
    if(S.listsDirty){
      await api("/rest/v1/tar_config?on_conflict=id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify([{id:"listas", valor:S.lists}])});
      S.listsDirty=false; store.set("listsDirty",false);
    }else{
      const rc = await api("/rest/v1/tar_config?select=valor&id=eq.listas");
      const cfg = (await rc.json())[0];
      if(cfg && cfg.valor && typeof cfg.valor==="object"){
        const novo = normLists(cfg.valor);
        if(JSON.stringify(novo)!==JSON.stringify(S.lists)){ S.lists=novo; store.set("lists",S.lists); renderLists(); mudou = true; }
      }
    }
    if(mudou && !editing) quick.refresh();
    S.online = true; showBanner(""); if(S.tab==="ajustes") renderAccount();
  }catch(e){
    S.online = false;
    if(e && e.code==="http"){
      if(e.status===401 || e.status===403) showBanner("O banco recusou o acesso. Confira se as regras do banco foram criadas (arquivo supabase.sql).");
      else if(e.status===404) showBanner("Tabelas das Tarefas não encontradas no banco. Rode o arquivo supabase.sql no Supabase.");
      else showBanner("Erro ao sincronizar ("+e.status+"). Tudo continua guardado neste aparelho.");
    }
  }finally{
    S.syncing = false; renderSync(); render();
  }
}
setInterval(() => { if(!document.hidden) sync(); }, 30000);
window.addEventListener("online", sync);
document.addEventListener("visibilitychange", () => { if(!document.hidden) sync(); });
$("sync").onclick = () => sync();

/* ============ Login ============ */
let signupMode=false;
function setMode(m){
  signupMode=m;
  $("lTitle").textContent = m ? "Primeiro acesso" : "Tarefas";
  $("lSub").textContent = m ? "Use o e-mail que foi liberado no app e crie sua senha (mínimo 6 caracteres)." : "Entre com seu e-mail e senha. É o mesmo login do Caixa da Família.";
  $("lSenha2Box").hidden = !m; $("lBtn").textContent = m ? "Criar senha e entrar" : "Entrar";
  $("lMode").textContent = m ? "Já tenho senha. Entrar" : "Primeiro acesso? Criar minha senha";
  $("lSenha").autocomplete = m ? "new-password" : "current-password"; $("lErr").hidden=true;
}
$("lMode").onclick = () => setMode(!signupMode);
function showLogin(msg){ setMode(signupMode); const le=store.get("lastEmail",""); if(le && !$("lEmail").value) $("lEmail").value=le; $("login").hidden=false; const e=$("lErr"); e.textContent=msg||""; e.hidden=!msg; }
$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const email=$("lEmail").value.trim(), senha=$("lSenha").value, err=$("lErr"), btn=$("lBtn");
  err.hidden=true;
  if(!email || !senha){ err.textContent="Preencha e-mail e senha."; err.hidden=false; return; }
  if(signupMode && senha!==$("lSenha2").value){ err.textContent="As duas senhas não são iguais."; err.hidden=false; return; }
  if(signupMode && senha.length<6){ err.textContent="A senha precisa ter pelo menos 6 caracteres."; err.hidden=false; return; }
  const label = btn.textContent; btn.disabled=true; btn.textContent = signupMode ? "Criando…" : "Entrando…";
  try{
    if(signupMode){
      const rs = await fetch(API+"/auth/v1/signup",{method:"POST",headers:{apikey:KEY,"Content-Type":"application/json"},body:JSON.stringify({email,password:senha})});
      let j={}; try{ j=await rs.json(); }catch(x){}
      const m = String(j.msg||j.message||j.error_description||j.error_code||"").toLowerCase();
      if(!rs.ok){
        err.textContent = m.includes("already") ? "Esse e-mail já tem senha (do Caixa da Família ou de outro app). Toque em “Já tenho senha. Entrar”."
          : m.includes("signup") && m.includes("disabled") || m.includes("not allowed") ? "O cadastro está desligado no Supabase. Peça para o Cristiano ligar “Allow new users to sign up”."
          : m.includes("password") ? "Senha fraca. Use pelo menos 6 caracteres."
          : "Não foi possível criar a senha ("+rs.status+").";
        err.hidden=false; return;
      }
      if(!j.access_token){ err.textContent="Conta criada, mas o Supabase pediu confirmação por e-mail. Abra o e-mail de confirmação e depois entre aqui."; err.hidden=false; setMode(false); return; }
    }
    const r = await passwordLogin(email,senha);
    if(!r.ok){ err.textContent = r.status===400 ? "E-mail ou senha incorretos." : "Não foi possível entrar ("+r.status+")."; err.hidden=false; return; }
    if($("lKeep").checked) store.set("cred",{e:email,s:senha}); else store.del("cred");
    store.set("lastEmail",email);
    $("login").hidden=true; $("lSenha").value="";
    for(const d of S.data.tar.values()) if(!d.autor){ d.autor=autorPadrao(); d.atualizadoLocal=Date.now(); S.dirty.tar.add(d.id); }
    saveLocal(); renderAccount(); sync();
  }catch(ex){ err.textContent="Sem internet. Conecte-se para entrar pela primeira vez."; err.hidden=false; }
  finally{ btn.disabled=false; btn.textContent=label; if($("login").hidden){ setMode(false); $("lSenha2").value=""; } }
});
armButton($("logout"),"Sair desta conta","Confirmar saída",()=>{
  if(dirtyCount() && !confirmSair){ confirmSair=true; toast("Há "+dirtyCount()+" alterações não enviadas. Toque de novo para sair mesmo assim."); setTimeout(()=>confirmSair=false,5000); return; }
  CK.forEach(c=>{ store.del(c); store.del("dirty:"+c); S.data[c]=new Map(); S.dirty[c]=new Set(); });
  ["lastPull","listsDirty","cred","equipe"].forEach(store.del);
  S.lastPull={}; S.equipe=null; S.membro=true;
  endSession(""); render();
});
let confirmSair=false;

/* ============ Telas ============ */
function renderSync(){
  const p=$("sync"), t=$("syncTxt"); p.className="pill";
  const n = dirtyCount();
  if(!HAS_SYNC){ p.classList.add("wait"); t.textContent="Só neste aparelho"; return; }
  if(S.syncing){ t.textContent = "Sincronizando…"; return; }
  if(n){ p.classList.add("wait"); t.textContent = n+" aguardando envio"; return; }
  if(S.online){ p.classList.add("ok"); t.textContent="Sincronizado"; return; }
  t.textContent = S.online===false ? "Sem internet" : "Iniciando…";
}
function render(){
  $$(".mLabel").forEach(e => e.textContent = monthName(S.month));
  const late = alive().filter(isLate).length;
  $("tabT").textContent = late ? "Tarefas ("+late+")" : "Tarefas";
  if(S.tab==="tarefas") renderTarefas();
  if(S.tab==="agenda") renderAgenda();
  if(S.tab==="graficos") renderGraficos();
  renderSync();
}

/* ---- Lista de tarefas ---- */
const GRUPOS = [
  ["abertas","Abertas", t=>!isDone(t)],
  ["atrasadas","Atrasadas", isLate],
  ["semana","Próx. 7 dias", t=>!isDone(t) && !!t.data && t.data>=today() && t.data<=addDays(today(),7)],
  ["semdata","Sem data", t=>!isDone(t) && !t.data],
  ["concluidas","Concluídas", isDone],
  ["todas","Todas", ()=>true]
];
function fillSelect(sel,label,list,cur,vazio){
  sel.innerHTML=""; sel.appendChild(new Option(label,""));
  const all=[...list]; if(cur && cur!=="__vazio" && !all.includes(cur)) all.push(cur);
  all.forEach(n=>sel.appendChild(new Option(n,n)));
  if(vazio) sel.appendChild(new Option(vazio,"__vazio"));
  sel.value = cur || ""; sel.classList.toggle("on", !!cur);
}
function filtrar(){
  const g = GRUPOS.find(x=>x[0]===S.f.grupo) || GRUPOS[0];
  const q = S.f.q.toLowerCase();
  const match = (v,f) => !f || (f==="__vazio" ? !v : v===f);
  return alive().filter(t => g[2](t) && match(t.categoria,S.f.cat) && match(t.responsavel,S.f.resp) && match(t.status,S.f.status)
    && (!q || [t.descricao,t.obs,t.categoria,t.responsavel,t.status].join(" ").toLowerCase().includes(q)));
}
function ordenar(rows){
  const {k,dir} = S.sort;
  const idx = (list,v) => { const i=list.indexOf(v); return i<0 ? 999 : i; };
  const val = t => k==="data" ? (t.data || "9999-99-99")
    : k==="status" ? idx(S.lists.status,t.status)
    : k==="categoria" ? (t.categoria ? t.categoria.toLowerCase() : "￿")
    : k==="responsavel" ? (t.responsavel ? t.responsavel.toLowerCase() : "￿")
    : (t.descricao||"").toLowerCase();
  return rows.slice().sort((x,y)=>{ const a=val(x), b=val(y); const c = typeof a==="number" ? a-b : a.localeCompare(b,"pt-BR"); return c*dir || (x.data||"9999").localeCompare(y.data||"9999") || (x.criadoEm||0)-(y.criadoEm||0); });
}
function colorTag(txt,c){ const s=el("span","tag cat",txt); s.style.background="color-mix(in srgb,"+c+" 18%,var(--surface))"; s.style.boxShadow="inset 3px 0 0 "+c; return s; }
function catTag(t){ const s=el("span","tag cat",t.categoria); const c=catCor(t.categoria); s.style.background="color-mix(in srgb,"+c+" 18%,var(--surface))"; return s; }
function prazoTag(t){
  if(!t.data) return null;
  const s=el("span","tag",prazoTxt(t.data));
  if(isDone(t)) return s;
  if(isLate(t)){ s.className="tag late"; s.textContent="Atrasada · "+prazoTxt(t.data); }
  else if(t.data===today()) s.className="tag today";
  return s;
}
function statusTag(t){ if(!t.status) return null; return el("span","tag"+(isDone(t)?" ok":(t.status===firstStatus()?"":" acc")),t.status); }
function taskCard(t){
  const w=el("div","task"+(isDone(t)?" done":"")); w.style.borderLeftColor=catCor(t.categoria);
  const ck=el("button","ck"); ck.type="button"; ck.innerHTML=CHECK; ck.setAttribute("aria-label",isDone(t)?"Reabrir tarefa":"Marcar como concluída"); ck.onclick=()=>toggleDone(t.id);
  const b=el("button","body"); b.type="button"; b.onclick=()=>openTask(t.id);
  b.appendChild(el("div","d",t.descricao||"Sem descrição"));
  const m=el("div","meta");
  const p=prazoTag(t); if(p) m.appendChild(p);
  if(t.categoria) m.appendChild(catTag(t));
  if(t.responsavel) m.appendChild(colorTag("👤 "+t.responsavel,respCor(t.responsavel)));
  const st=statusTag(t); if(st && !isDone(t) && t.status!==firstStatus()) m.appendChild(st);
  if(HAS_SYNC && S.dirty.tar.has(t.id)) m.appendChild(el("span","tag","Não enviado"));
  b.appendChild(m); w.append(ck,b);
  return w;
}
function grupoData(t){
  if(!t.data) return "Sem data";
  const n=diff(today(),t.data);
  if(isDone(t)) return monthName(t.data.slice(0,7));
  if(n<0) return "Atrasadas"; if(n===0) return "Hoje"; if(n===1) return "Amanhã"; if(n<=7) return "Próximos 7 dias";
  if(t.data.slice(0,7)===today().slice(0,7)) return "Ainda este mês";
  return monthName(t.data.slice(0,7));
}
function renderTarefas(){
  // grupos
  const gb=$("grupos"); gb.innerHTML="";
  const base = alive();
  GRUPOS.forEach(([k,n,fn]) => { const c=base.filter(fn).length; const b=el("button","chip sm",n+(k==="todas"||k==="concluidas"?"":" ("+c+")")); b.type="button"; b.setAttribute("aria-pressed",String(S.f.grupo===k));
    if(k==="atrasadas" && c && S.f.grupo!==k){ b.style.borderColor="var(--neg)"; b.style.color="var(--neg)"; }
    b.onclick=()=>{ S.f.grupo=k; saveFiltro(); render(); }; gb.appendChild(b); });
  fillSelect($("fCat"),"Categoria",S.lists.cats,S.f.cat,"(sem categoria)");
  fillSelect($("fResp"),"Responsável",S.lists.resp,S.f.resp,"(sem responsável)");
  fillSelect($("fStatus"),"Status",S.lists.status,S.f.status);
  $("ordem").value=S.sort.k; $("ordemDir").textContent=S.sort.dir>0?"↑":"↓";
  const rows = ordenar(filtrar());
  const filt = S.f.cat||S.f.resp||S.f.status||S.f.q;
  $("tCnt").textContent = rows.length+(rows.length===1?" tarefa":" tarefas")+(filt?" com os filtros":"");
  const box=$("tList"); box.innerHTML="";
  const tb=$("tTable"); tb.innerHTML="";
  if(!rows.length){
    const msg = !base.length ? "Nenhuma tarefa ainda. Toque em “Nova” para cadastrar a primeira." : S.f.grupo==="atrasadas" && !filt ? "Nada atrasado. 👏" : "Nenhuma tarefa neste filtro.";
    box.appendChild(el("div","empty",msg)); tb.appendChild(el("div","empty",msg)); return;
  }
  if(S.wide){ renderTable(tb,rows); return; }
  let last=null;
  const agrupa = S.sort.k==="data" ? grupoData : S.sort.k==="categoria" ? (t=>t.categoria||"Sem categoria") : S.sort.k==="responsavel" ? (t=>t.responsavel||"Sem responsável") : S.sort.k==="status" ? (t=>t.status||"Sem status") : null;
  rows.forEach(t => {
    if(agrupa){ const g=agrupa(t); if(g!==last){ last=g; const n=rows.filter(x=>agrupa(x)===g).length; const h=el("div","grp"); h.append(el("span",null,g),el("span",null,String(n))); if(g==="Atrasadas") h.style.color="var(--neg)"; box.appendChild(h); } }
    box.appendChild(taskCard(t));
  });
}
function renderTable(box,rows){
  const cols=[["ck","",""],["descricao","Tarefa"],["categoria","Categoria"],["responsavel","Responsável"],["data","Data prevista"],["status","Status"]];
  const w=el("div","tblwrap"); const t=el("table","tbl");
  const th=el("thead"); const hr=el("tr");
  cols.forEach(([k,n]) => { const x=el("th",k==="ck"?"ckc":null); if(k!=="ck"){ const bt=el("button",null,n+(k===S.sort.k?(S.sort.dir>0?" ▲":" ▼"):"")); bt.type="button";
    x.setAttribute("aria-sort",k===S.sort.k?(S.sort.dir>0?"ascending":"descending"):"none");
    bt.onclick=()=>{ S.sort={k, dir: k===S.sort.k ? -S.sort.dir : 1}; saveFiltro(); render(); }; x.appendChild(bt); } hr.appendChild(x); });
  th.appendChild(hr); t.appendChild(th);
  const tb=el("tbody");
  rows.forEach(d => {
    const tr=el("tr","row"+(isDone(d)?" done":"")); tr.tabIndex=0;
    tr.onclick=()=>openTask(d.id); tr.onkeydown=e=>{ if(e.target===tr && (e.key==="Enter"||e.key===" ")){ e.preventDefault(); openTask(d.id); } };
    const c0=el("td","ckc"); const ck=el("button","ck"); ck.type="button"; ck.innerHTML=CHECK; ck.setAttribute("aria-label",isDone(d)?"Reabrir":"Concluir"); ck.onclick=e=>{ e.stopPropagation(); toggleDone(d.id); }; c0.appendChild(ck);
    const c1=el("td","desc",d.descricao||"Sem descrição"); if(d.obs) c1.title=d.obs;
    if(HAS_SYNC && S.dirty.tar.has(d.id)){ c1.append(" "); c1.appendChild(el("span","tag","Não enviado")); }
    const c2=el("td"); if(d.categoria){ const dot=el("i","dot-i"); dot.style.background=catCor(d.categoria); dot.style.marginRight="6px"; c2.append(dot,d.categoria); } else { c2.className="faint"; c2.textContent="—"; }
    const c3=el("td"); if(d.responsavel){ const dot=el("i","dot-i"); dot.style.background=respCor(d.responsavel); dot.style.marginRight="6px"; c3.append(dot,d.responsavel); } else { c3.className="faint"; c3.textContent="—"; }
    const c4=el("td","num"); if(d.data){ c4.append(dataBR(d.data)+" "); if(!isDone(d) && (isLate(d)||d.data===today())) c4.appendChild(el("span",isLate(d)?"tag late":"tag today",isLate(d)?"Atrasada":"Hoje")); } else { c4.className="faint"; c4.textContent="—"; }
    const c5=el("td"); const st=statusTag(d); if(st) c5.appendChild(st); else { c5.className="faint"; c5.textContent="—"; }
    tr.append(c0,c1,c2,c3,c4,c5); tb.appendChild(tr);
  });
  t.appendChild(tb); w.appendChild(t); box.appendChild(w);
}
$("fCat").onchange=e=>{ S.f.cat=e.target.value; saveFiltro(); render(); };
$("fResp").onchange=e=>{ S.f.resp=e.target.value; saveFiltro(); render(); };
$("fStatus").onchange=e=>{ S.f.status=e.target.value; saveFiltro(); render(); };
$("busca").addEventListener("input",()=>{ S.f.q=$("busca").value.trim(); render(); });
$("ordem").onchange=e=>{ S.sort={k:e.target.value, dir:1}; saveFiltro(); render(); };
$("ordemDir").onclick=()=>{ S.sort.dir=-S.sort.dir; saveFiltro(); render(); };

/* ---- Calendário ---- */
function renderAgenda(){
  const {start,end,days} = monthRange(S.month);
  const [y,mo] = S.month.split("-").map(Number); const first = new Date(y,mo-1,1).getDay();
  if(!S.calDay || S.calDay.slice(0,7)!==S.month) S.calDay = today().slice(0,7)===S.month ? today() : null;
  const fb=$("calFiltros"); fb.innerHTML="";
  const bd=el("button","chip sm","Mostrar concluídas"); bd.type="button"; bd.setAttribute("aria-pressed",String(S.calDone)); bd.onclick=()=>{ S.calDone=!S.calDone; store.set("calDone",S.calDone); render(); }; fb.appendChild(bd);
  const fr=el("select","sel"); fr.style.width="auto"; fr.setAttribute("aria-label","Responsável"); fillSelect(fr,"Responsável: todos",S.lists.resp,S.f.resp,"(sem responsável)"); fr.onchange=()=>{ S.f.resp=fr.value; saveFiltro(); render(); }; fb.appendChild(fr);
  const fc=el("select","sel"); fc.style.width="auto"; fc.setAttribute("aria-label","Categoria"); fillSelect(fc,"Categoria: todas",S.lists.cats,S.f.cat,"(sem categoria)"); fc.onchange=()=>{ S.f.cat=fc.value; saveFiltro(); render(); }; fb.appendChild(fc);
  const match = (v,f) => !f || (f==="__vazio" ? !v : v===f);
  const ts = alive().filter(t => t.data && t.data>=start && t.data<=end && (S.calDone || !isDone(t)) && match(t.categoria,S.f.cat) && match(t.responsavel,S.f.resp))
    .sort((a,b)=>isDone(a)-isDone(b) || (a.descricao||"").localeCompare(b.descricao||"","pt-BR"));
  const grid=$("calGrid"); grid.innerHTML="";
  for(let i=0;i<first;i++) grid.appendChild(el("div","d out"));
  for(let d=1; d<=days; d++){
    const key = S.month+"-"+pad(d);
    const c = el("button","d"+(key===today()?" hoje":"")); c.type="button"; c.setAttribute("aria-pressed",String(key===S.calDay));
    c.appendChild(el("span","n",String(d)));
    const doDia = ts.filter(t=>t.data===key);
    const dots=el("div","dots");
    doDia.slice(0,6).forEach(t => { const i=el("i"); i.style.background=catCor(t.categoria); if(isDone(t)) i.style.opacity=".35"; if(isLate(t)) i.style.boxShadow="0 0 0 1.5px var(--neg)"; dots.appendChild(i); });
    if(doDia.length) c.appendChild(dots);
    doDia.slice(0,4).forEach(t => { const v=el("span","v"+(isDone(t)?" done":"")+(isLate(t)?" late":""),t.descricao); const cor=catCor(t.categoria);
      v.style.background="color-mix(in srgb,"+cor+" 20%,var(--surface))"; v.style.borderLeft="3px solid "+cor; v.title=t.descricao+(t.responsavel?" · "+t.responsavel:""); c.appendChild(v); });
    if(doDia.length>4){ const mm=el("span","more","+"+(doDia.length-4)+" mais"); mm.style.display=S.wide?"block":"none"; c.appendChild(mm); }
    c.setAttribute("aria-label",d+": "+doDia.length+(doDia.length===1?" tarefa":" tarefas"));
    c.onclick = () => { S.calDay = key; renderAgenda(); };
    grid.appendChild(c);
  }
  const rest = (7 - (first+days)%7)%7; for(let i=0;i<rest;i++) grid.appendChild(el("div","d out"));
  const lg=$("calLegend"); lg.innerHTML="";
  S.lists.cats.forEach(n => { const s=el("span"); const q=el("i"); q.style.background=catCor(n); s.append(q, document.createTextNode(n)); lg.appendChild(s); });
  { const s=el("span"); const q=el("i"); q.style.background="var(--c9)"; s.append(q, document.createTextNode("Sem categoria")); lg.appendChild(s); }
  const info=$("dayInfo"); info.innerHTML="";
  if(!S.calDay){ info.appendChild(el("p","hint","Toque em um dia para ver as tarefas.")); }
  else{
    const [yy,mm,dd] = S.calDay.split("-").map(Number);
    const tt = new Date(yy,mm-1,dd).toLocaleDateString("pt-BR",{weekday:"long",day:"2-digit",month:"long"});
    info.appendChild(el("h3",null,tt.charAt(0).toUpperCase()+tt.slice(1)));
    const doDia = ts.filter(t=>t.data===S.calDay);
    if(!doDia.length) info.appendChild(el("p","hint","Nenhuma tarefa prevista para este dia."));
    doDia.forEach(t=>info.appendChild(taskCard(t)));
    const acts=el("div","actions"); acts.style.marginTop="8px";
    const b=el("button","btn sm","+ Tarefa neste dia"); b.type="button"; const k=S.calDay; b.onclick=()=>openNova({data:k}); acts.appendChild(b); info.appendChild(acts);
  }
  const semData = alive().filter(t=>!t.data && !isDone(t)).length;
  if(semData){ const p=el("p","hint",semData+(semData===1?" tarefa aberta sem data prevista não aparece":" tarefas abertas sem data prevista não aparecem")+" no calendário. "); const a=el("button","linkbtn","Ver"); a.type="button"; a.style.cssText="border:0;background:none;color:var(--accent);font-weight:700;padding:0"; a.onclick=()=>{ S.f.grupo="semdata"; saveFiltro(); selectTab("tarefas"); }; p.appendChild(a); info.appendChild(p); }
}

/* ---- Gráficos ---- */
function bars(host,rows,vazio){
  host.innerHTML="";
  if(!rows.length){ host.appendChild(el("div","hint",vazio)); return; }
  const max = Math.max(...rows.map(r=>r.total))||1;
  rows.forEach(r => {
    const b=el("div","bar"); const n=el("span","n"); if(r.cor){ const d=el("i","dot-i"); d.style.background=cv(r.cor); n.appendChild(d); } n.appendChild(document.createTextNode(r.nome));
    const t=el("span","t num",r.label||String(r.total));
    const tr=el("div","track"); const inner=el("div"); inner.style.cssText="display:flex;height:100%;border-radius:5px;overflow:hidden;width:"+Math.max(r.total?2:0,r.total/max*100)+"%";
    (r.partes||[[r.total,r.cor||"--accent"]]).forEach(([v,c]) => { if(!v) return; const f=el("div","fill"); f.style.width=(v/r.total*100)+"%"; f.style.background=cv(c); inner.appendChild(f); });
    tr.appendChild(inner);
    if(r.onclick){ b.style.cursor="pointer"; b.onclick=r.onclick; b.title="Ver estas tarefas"; }
    b.append(n,t,tr); host.appendChild(b);
  });
}
function irPara(f){ Object.assign(S.f,{grupo:"abertas",cat:"",resp:"",status:""},f); saveFiltro(); selectTab("tarefas"); window.scrollTo(0,0); }
function barPath(x,y,w,h,r){ if(h<=0) return ""; r=Math.min(r,w/2,h); return "M"+x+","+(y+h)+"V"+(y+r)+"Q"+x+","+y+" "+(x+r)+","+y+"H"+(x+w-r)+"Q"+(x+w)+","+y+" "+(x+w)+","+(y+r)+"V"+(y+h)+"Z"; }
function niceMax(v){ const st=Math.max(1,Math.ceil(v/4)); const p=Math.pow(10,Math.floor(Math.log10(st))); const n=st/p; return (n<=1?1:n<=2?2:n<=5?5:10)*p*4; }
function chart12(host){
  host.innerHTML="";
  const all=alive(); const meses=[]; const cur=today().slice(0,7); for(let i=11;i>=0;i--) meses.push(shiftMonth(cur,-i));
  const dados=meses.map(m=>({m, cri:all.filter(t=>t.criadoEm && ymd(new Date(t.criadoEm)).slice(0,7)===m).length, con:all.filter(t=>isDone(t) && (t.concluidaEm||"").slice(0,7)===m).length}));
  const NS="http://www.w3.org/2000/svg"; const mk=(t,a)=>{ const e=document.createElementNS(NS,t); for(const k in a) e.setAttribute(k,a[k]); return e; };
  const lg=el("div","legend"); lg.style.margin="0 0 8px";
  [["Criadas","--accent"],["Concluídas","--pos"]].forEach(([n,c])=>{ const s=el("span"); const i=el("i"); i.style.background="var("+c+")"; s.append(i,document.createTextNode(n)); lg.appendChild(s); });
  host.appendChild(lg);
  const W=Math.max(300,Math.min(1100,Math.round(host.clientWidth||640))),H=200,L=30,R=4,T=10,B=26, pw=W-L-R, ph=H-T-B;
  const max=niceMax(Math.max(...dados.map(d=>Math.max(d.cri,d.con))));
  const svg=mk("svg",{viewBox:"0 0 "+W+" "+H,role:"img","aria-label":"Tarefas criadas e concluídas por mês nos últimos 12 meses"});
  for(let i=0;i<=4;i++){ const y=T+ph-ph*i/4; svg.appendChild(mk("line",{x1:L,x2:W-R,y1:y,y2:y,class:"grid"})); const t=mk("text",{x:L-6,y:y+4,"text-anchor":"end",class:"ax"}); t.textContent=String(Math.round(max*i/4)); svg.appendChild(t); }
  const gw=pw/12, bw=Math.min(16,gw*0.34);
  const tip=el("div","tip"); tip.hidden=true; const hits=[];
  dados.forEach((d,i)=>{
    const gx=L+gw*i, cx=gx+gw/2;
    const h1=d.cri/max*ph, h2=d.con/max*ph;
    svg.appendChild(mk("path",{d:barPath(cx-bw-1,T+ph-h1,bw,h1,4),fill:"var(--accent)"}));
    svg.appendChild(mk("path",{d:barPath(cx+1,T+ph-h2,bw,h2,4),fill:"var(--pos)"}));
    const lb=mk("text",{x:cx,y:H-8,"text-anchor":"middle",class:"ax"}); lb.textContent=monthShort(d.m); if(d.m===cur){ lb.setAttribute("font-weight","800"); lb.style.fill="var(--fg)"; } svg.appendChild(lb);
    const bg=mk("rect",{x:gx+1,y:T,width:gw-2,height:ph,class:"hl",rx:6}); svg.insertBefore(bg,svg.firstChild);
    const hit=mk("rect",{x:gx,y:T,width:gw,height:H-T,class:"hit"}); hits.push([hit,bg]);
    const show=()=>{ tip.innerHTML=""; tip.append(el("b",null,monthName(d.m)), el("br"));
      [["Criadas",d.cri,"--accent"],["Concluídas",d.con,"--pos"]].forEach(([n,v,c],j)=>{ const ic=el("i"); ic.style.background="var("+c+")"; tip.append(ic, document.createTextNode(n+": "+v)); if(!j) tip.append(el("br")); });
      tip.hidden=false; const box=host.getBoundingClientRect(), sb=svg.getBoundingClientRect(); const px=(cx/W)*sb.width + (sb.left-box.left);
      tip.style.top=(sb.top-box.top+8)+"px"; tip.style.left=Math.max(0,Math.min(box.width-tip.offsetWidth, px-tip.offsetWidth/2))+"px"; };
    hit.addEventListener("pointerenter",()=>{ hits.forEach(([,b])=>b.classList.remove("on")); bg.classList.add("on"); show(); }); hit.addEventListener("click",show);
  });
  hits.forEach(([h])=>svg.appendChild(h));
  svg.addEventListener("pointerleave",()=>{ tip.hidden=true; hits.forEach(([,b])=>b.classList.remove("on")); });
  host.append(svg,tip);
  const det=el("details"); det.appendChild(el("summary",null,"Ver tabela"));
  const w=el("div","tblwrap"); w.style.marginTop="8px"; const t=el("table","tbl small");
  t.innerHTML="<thead><tr><th style='padding:8px'>Mês</th><th style='padding:8px;text-align:right'>Criadas</th><th style='padding:8px;text-align:right'>Concluídas</th></tr></thead>";
  const tb=el("tbody"); dados.slice().reverse().forEach(d=>{ const tr=el("tr"); const a=el("td","num",String(d.cri)), b=el("td","num",String(d.con)); a.style.textAlign=b.style.textAlign="right"; tr.append(el("td",null,monthName(d.m)),a,b); tb.appendChild(tr); });
  t.appendChild(tb); w.appendChild(t); det.appendChild(w); host.appendChild(det);
}
function renderGraficos(){
  const all=alive(); const ab=all.filter(t=>!isDone(t)); const at=ab.filter(isLate);
  const sem=ab.filter(t=>t.data && t.data>=today() && t.data<=addDays(today(),7));
  const mes=today().slice(0,7);
  $("kAb").textContent=String(ab.length); $("kAt").textContent=String(at.length); $("kSem").textContent=String(sem.length);
  $("kCo").textContent=String(all.filter(t=>isDone(t) && (t.concluidaEm||"").slice(0,7)===mes).length);
  chart12($("ch12"));
  // por status
  const stList=[...S.lists.status]; all.forEach(t=>{ if(t.status && !stList.includes(t.status)) stList.push(t.status); });
  const stCor = s => s===S.lists.fim ? "--pos" : s===firstStatus() ? "--c9" : "--accent";
  bars($("chStatus"), stList.map(s=>({nome:s, total:all.filter(t=>t.status===s).length, cor:stCor(s), onclick:()=>irPara({grupo:"todas",status:s})})).filter(r=>r.total),"Nenhuma tarefa ainda.");
  // abertas por categoria (atrasadas em vermelho)
  const grp = (key,list,vazioNome) => { const ks=[...list]; ab.forEach(t=>{ const v=t[key]||""; if(!ks.includes(v)) ks.push(v); });
    return ks.map(k=>{ const ts=ab.filter(t=>(t[key]||"")===k); const l=ts.filter(isLate).length; return {k, nome:k||vazioNome, total:ts.length, late:l}; }).filter(r=>r.total).sort((a,b)=>b.total-a.total); };
  bars($("chCat"), grp("categoria",S.lists.cats,"Sem categoria").map(r=>({nome:r.nome,total:r.total,cor:catCor(r.k),label:r.total+(r.late?" · "+r.late+" atrasada"+(r.late>1?"s":""):""),partes:[[r.late,"--neg"],[r.total-r.late,catCor(r.k)]],onclick:()=>irPara({cat:r.k||"__vazio"})})),"Nenhuma tarefa aberta.");
  bars($("chResp"), grp("responsavel",S.lists.resp,"Sem responsável").map(r=>({nome:r.nome,total:r.total,cor:r.k?respCor(r.k):"--c9",label:r.total+(r.late?" · "+r.late+" atrasada"+(r.late>1?"s":""):""),partes:[[r.late,"--neg"],[r.total-r.late,r.k?respCor(r.k):"--c9"]],onclick:()=>irPara({resp:r.k||"__vazio"})})),"Nenhuma tarefa aberta.");
  // prazo
  const hj=today(), s7=addDays(hj,7), s30=addDays(hj,30);
  const faixas=[["Atrasadas",t=>t.data && t.data<hj,"--neg","atrasadas"],["Hoje",t=>t.data===hj,"--warn","semana"],["Próximos 7 dias",t=>t.data>hj && t.data<=s7,"--accent","semana"],["8 a 30 dias",t=>t.data>s7 && t.data<=s30,"--c1","abertas"],["Mais de 30 dias",t=>t.data>s30,"--c7","abertas"],["Sem data",t=>!t.data,"--c9","semdata"]];
  bars($("chPrazo"), faixas.map(([n,fn,c,g])=>({nome:n,total:ab.filter(fn).length,cor:c,onclick:()=>irPara({grupo:g})})).filter(r=>r.total),"Nenhuma tarefa aberta.");
}
$$("#v-graficos .kpi").forEach(b=>b.onclick=()=>irPara({grupo:b.dataset.g}));

/* ---- Ajustes ---- */
function renderLists(){
  [["catsEdit","cats"],["respEdit","resp"]].forEach(([hid,key]) => {
    const box=$(hid); box.innerHTML="";
    S.lists[key].forEach((name,i) => {
      const c=el("span","chip");
      const cor=el("input","cor"); cor.type="color"; cor.value=corDe(key,name); cor.title="Trocar a cor de "+name; cor.setAttribute("aria-label","Cor de "+name);
      cor.onchange=()=>{ S.lists.cores[key][name]=cor.value; saveLists(); }; c.appendChild(cor);
      const x=el("button",null,"×"); x.type="button"; x.setAttribute("aria-label","Remover "+name);
      x.onclick=()=>{ S.lists[key]=S.lists[key].filter((_,j)=>j!==i); delete S.lists.cores[key][name]; saveLists(); };
      c.append(el("span",null,name),x); box.appendChild(c);
    });
  });
  const box=$("statusEdit"); box.innerHTML="";
  S.lists.status.forEach((name,i) => {
    const fim = name===S.lists.fim;
    const c=el("span","chip"+(fim?" fim":""));
    const nm=el("button",null,(fim?"✓ ":"")+name); nm.type="button"; nm.style.cssText="font-weight:700;color:inherit;font-size:14px";
    nm.title = fim ? "Este status conclui a tarefa" : "Usar este status para concluir tarefas";
    nm.onclick=()=>{ if(fim) return; S.lists.fim=name; saveLists(); toast("“"+name+"” agora conclui a tarefa"); };
    c.appendChild(nm);
    if(i>0){ const up=el("button",null,"‹"); up.type="button"; up.setAttribute("aria-label","Mover "+name+" para antes"); up.onclick=()=>{ const l=S.lists.status; [l[i-1],l[i]]=[l[i],l[i-1]]; saveLists(); }; c.appendChild(up); }
    if(i<S.lists.status.length-1){ const dn=el("button",null,"›"); dn.type="button"; dn.setAttribute("aria-label","Mover "+name+" para depois"); dn.onclick=()=>{ const l=S.lists.status; [l[i+1],l[i]]=[l[i],l[i+1]]; saveLists(); }; c.appendChild(dn); }
    if(!fim){ const x=el("button",null,"×"); x.type="button"; x.setAttribute("aria-label","Remover "+name); x.onclick=()=>{ S.lists.status=S.lists.status.filter((_,j)=>j!==i); saveLists(); }; c.appendChild(x); }
    box.appendChild(c);
  });
}
function saveLists(){ S.lists=normLists(S.lists); store.set("lists",S.lists); S.listsDirty=true; store.set("listsDirty",true); renderLists(); if(!editing) quick.refresh(); render(); sync(); }
function addTo(key){ const inp=$(key+"New"); const v=inp.value.trim(); if(!v) return; if(!S.lists[key].some(x=>x.toLowerCase()===v.toLowerCase())){ S.lists[key]=S.lists[key].concat(v); if(key==="status"){ const l=S.lists.status; const fi=l.indexOf(S.lists.fim); if(fi>=0 && fi<l.length-1){ l.splice(l.length-1,1); l.splice(fi,0,v); } } saveLists(); } inp.value=""; }
["cats","resp","status"].forEach(k => { $(k+"Add").onclick=()=>addTo(k); $(k+"New").addEventListener("keydown",e=>{ if(e.key==="Enter") addTo(k); }); });

function renderAccount(){
  $("nome").value = S.nome;
  $("nome").placeholder = autorPadrao() || "Como aparece nas tarefas";
  $("contaInfo").textContent = !HAS_SYNC ? "Sincronização ainda não configurada: as tarefas ficam só neste aparelho."
    : S.session ? "Conectado como "+(S.session.user.email||"")+"." : "";
  $("logout").hidden = !(HAS_SYNC && S.session); $("senhaCard").hidden = !(HAS_SYNC && S.session);
  renderEquipe();
}
function renderEquipe(){
  const card=$("eqCard"); const eq=S.equipe;
  card.hidden = !(HAS_SYNC && S.session && Array.isArray(eq) && S.membro);
  if(card.hidden) return;
  const eu=(S.session.user.email||"").toLowerCase(); const souAdmin = eq.some(f=>f.email===eu && f.admin);
  const box=$("eqList"); box.innerHTML="";
  const wrap=el("div","listedit");
  eq.forEach(f => {
    const c=el("span","chip"); const t=el("span",null,f.email+(f.admin?" (admin)":"")+(f.email===eu?" · você":"")); c.appendChild(t);
    if(souAdmin && f.email!==eu){
      const x=el("button",null,"×"); x.type="button"; x.setAttribute("aria-label","Remover "+f.email);
      let armed=false; x.onclick=async()=>{ if(!armed){ armed=true; t.textContent="Remover "+f.email+"? Toque no × de novo"; setTimeout(()=>{armed=false;renderEquipe();},3500); return; }
        try{ await api("/rest/v1/tar_equipe?email=eq."+encodeURIComponent(f.email),{method:"DELETE"}); S.equipe=S.equipe.filter(z=>z.email!==f.email); store.set("equipe",S.equipe); toast("Acesso removido"); }catch(e){ toast("Sem internet. Tente de novo."); }
        renderEquipe(); };
      c.appendChild(x);
    }
    wrap.appendChild(c);
  });
  box.appendChild(wrap);
  $("eqAdmin").hidden = !souAdmin;
}
async function addEquipe(){
  const v=$("eqNew").value.trim().toLowerCase(); if(!v) return;
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)){ toast("E-mail inválido"); return; }
  if((S.equipe||[]).some(f=>f.email===v)){ toast("Já tem acesso"); return; }
  try{ await api("/rest/v1/tar_equipe",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{email:v,admin:false}])});
    S.equipe=(S.equipe||[]).concat({email:v,admin:false}).sort((a,b)=>a.email.localeCompare(b.email)); store.set("equipe",S.equipe); $("eqNew").value=""; toast("Adicionado. Avise a pessoa para entrar no app."); renderEquipe(); }
  catch(e){ toast(e && e.code==="http" ? "Não foi possível adicionar ("+e.status+")" : "Sem internet. Tente de novo."); }
}
$("eqAdd").onclick=addEquipe; $("eqNew").addEventListener("keydown",e=>{ if(e.key==="Enter") addEquipe(); });
$("trocaSenha").onclick = async () => {
  const v=$("novaSenha").value;
  if(v.length<6){ toast("Use pelo menos 6 caracteres"); return; }
  try{ await api("/auth/v1/user",{method:"PUT",body:JSON.stringify({password:v})});
    const c=store.get("cred",null); if(c) store.set("cred",{e:c.e,s:v});
    $("novaSenha").value=""; toast("Senha trocada"); }
  catch(e){ toast(e && e.code==="http" ? "Não foi possível trocar ("+e.status+")" : "Sem internet. Tente de novo."); }
};
$("nome").addEventListener("change", () => { S.nome=$("nome").value.trim(); store.set("nome",S.nome); toast("Nome salvo"); });

/* ---- Abas e “Nova tarefa” ---- */
function openNova(p){
  if(p) quick.fill(Object.assign({}, p));
  if(!S.wide){ selectTab("nova"); quick.focus(); return; }
  S.nova=true; $("novaBk").hidden=false; $("v-nova").hidden=false; quick.focus();
}
function closeNova(){ const ae=document.activeElement; if(ae && $("v-nova").contains(ae)) ae.blur(); S.nova=false; $("novaBk").hidden=true; if(S.wide) $("v-nova").hidden=true; }
$("novaClose").onclick=()=>{ if(S.wide) closeNova(); else selectTab("tarefas"); }; $("novaBk").onclick=closeNova;
document.addEventListener("keydown", e => {
  if(!S.wide) return;
  if(e.key==="Escape" && S.nova){ closeNova(); return; }
  const tag=(e.target && e.target.tagName)||"";
  if(!S.nova && $("sheet").hidden && $("login").hidden && !/INPUT|TEXTAREA|SELECT/.test(tag) && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key==="n"||e.key==="N")){ e.preventDefault(); openNova(); }
});
const TABS = ["tarefas","nova","agenda","graficos","ajustes"];
function selectTab(tab){
  if(S.wide && tab==="nova"){ tab = S.tab==="nova" ? "tarefas" : S.tab; openNova(); }
  S.tab=tab;
  $$("nav.tabs button").forEach(x=>x.setAttribute("aria-selected",String(x.dataset.tab===tab)));
  TABS.forEach(t => $("v-"+t).hidden = S.wide && t==="nova" ? !S.nova : t!==tab);
  if(tab==="ajustes") renderAccount();
  render();
}
$$("nav.tabs button").forEach(b => b.onclick = () => { if(b.dataset.tab==="nova" && !S.wide){ selectTab("nova"); quick.focus(); } else selectTab(b.dataset.tab); window.scrollTo(0,0); });
const WIDE = window.matchMedia("(min-width: 1000px)");
function onWide(){ S.wide = WIDE.matches; if(!S.wide){ S.nova=false; $("novaBk").hidden=true; } selectTab(S.tab); }
if(WIDE.addEventListener) WIDE.addEventListener("change",onWide); else if(WIDE.addListener) WIDE.addListener(onWide);
$$(".prevM").forEach(b => b.onclick=()=>{ S.month=shiftMonth(S.month,-1); render(); });
$$(".nextM").forEach(b => b.onclick=()=>{ S.month=shiftMonth(S.month,1); render(); });
let lastDay=today(); setInterval(()=>{ if(today()!==lastDay){ lastDay=today(); render(); } },60000);

/* ============ Atualização do app ============ */
let swReg=null, recarregando=false;
async function versaoPublicada(){
  try{ const r=await fetch("version.json?t="+Date.now(),{cache:"no-store"}); if(!r.ok) return null; const j=await r.json(); return Number(j.v)||null; }catch(e){ return null; }
}
function podeRecarregarSozinho(){ return quick.isEmpty() && $("sheet").hidden && !S.nova && document.activeElement===document.body; }
function aplicarAtualizacao(){
  if(recarregando) return; recarregando=true;
  if(swReg && swReg.waiting) swReg.waiting.postMessage("pular-espera");
  location.reload();
}
function avisarAtualizacao(){
  if(podeRecarregarSozinho()){ aplicarAtualizacao(); return; }
  const b=$("updBanner"); b.innerHTML=""; b.hidden=false;
  b.append(document.createTextNode("Há uma versão nova do app. "));
  const bt=el("button","btn","Atualizar agora"); bt.type="button"; bt.style.height="34px"; bt.style.marginLeft="6px"; bt.onclick=aplicarAtualizacao; b.appendChild(bt);
}
async function limparCopias(){ try{ const ks=await caches.keys(); await Promise.all(ks.map(k=>caches.delete(k))); }catch(e){} }
async function verificarAtualizacao(manual){
  const info=$("updInfo");
  if(manual) info.textContent="Verificando…";
  try{ if(swReg) await swReg.update(); }catch(e){}
  const v=await versaoPublicada();
  if(v==null){ if(manual) info.textContent="Sem internet. Tente de novo com conexão."; return; }
  if(v>APP_VERSION){
    if(manual){ info.textContent="Atualizando para a versão "+v+"…"; await limparCopias(); aplicarAtualizacao(); }
    else avisarAtualizacao();
  } else if(manual) info.textContent="Você já está na versão mais nova ("+APP_VERSION+").";
}
if("serviceWorker" in navigator && location.protocol!=="file:"){
  navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(r => { swReg=r; verificarAtualizacao(false); }).catch(()=>{});
  let tinhaControle = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if(tinhaControle) avisarAtualizacao(); tinhaControle=true; });
}
document.addEventListener("visibilitychange", () => { if(!document.hidden) verificarAtualizacao(false); });
setInterval(() => { if(!document.hidden) verificarAtualizacao(false); }, 30*60*1000);
$("updBtn").onclick=()=>verificarAtualizacao(true);
$("appVer").textContent=String(APP_VERSION);

/* ============ Início ============ */
renderLists(); renderAccount(); onWide();
if(HAS_SYNC){
  if(S.session) sync();
  else silentLogin().then(ok => { if(ok){ renderAccount(); sync(); } else showLogin(""); });
}else{
  showBanner("Sincronização ainda não configurada: por enquanto as tarefas ficam só neste aparelho.");
}
})();
