// ═══════════════════════════════════════════════════════════
// ADMIN — PERFIS (ligar/desligar admin)
// Lista via Cloud Function listarPerfis; muda via definirAdmin.
// Travas no servidor: não altera o próprio admin; nunca fica sem admin.
// O app de quem teve o acesso alterado renova o token sozinho
// (nó /perfisRev/{uid}, ver _perfisWatchSelf).
// ═══════════════════════════════════════════════════════════
let _perfis=[], _perfisUlt=null, _perfisFiltro='todos', _perfisBusca='', _perfisCarregando=false, _perfisErro='', _perfisSalvando={};

const _PF_TIPO={email:{t:'E-mail e senha',i:'ti-mail'},cpf:{t:'CPF e PIN',i:'ti-id'},outro:{t:'Outro',i:'ti-user'}};

async function renderAdminPerfis(){
  const el=document.getElementById('adminPerfisList');if(!el)return;
  el.innerHTML=`<div class="ar-head"><div><div class="ar-crumb">Administração / Perfis</div><h2 class="ar-title">Perfis de acesso</h2><p class="ap-intro">Ligue ou desligue o acesso de Admin. A mudança vale na hora, sem a pessoa sair do app.</p></div><div class="ar-head-actions"><button class="ar-btn ar-btn-ghost" onclick="_perfisCarregar()"><i class="ti ti-refresh" aria-hidden="true"></i> Atualizar</button></div></div>`
   +`<div class="ar-kpis ap-kpis" id="perfisStats"></div>`
   +`<div class="ar-panel"><div class="ar-panel-top"><div class="admin-search ar-search"><i class="ti ti-search admin-search-icon" aria-hidden="true"></i><input id="perfisSearch" type="text" aria-label="Buscar usuário" placeholder="Buscar por nome ou e-mail…" value="${_amAttr(_perfisBusca)}" oninput="_perfisBusca=this.value;_perfisRenderLista()"></div><div class="ar-chips" id="perfisChips" role="group" aria-label="Filtrar perfis"></div></div>`
   +`<div class="ap-thead" aria-hidden="true"><span>Usuário</span><span>Tipo de login</span><span>Último acesso</span><span>Perfil</span><span>Admin</span></div>`
   +`<div id="perfisLista"></div><div class="ar-foot" id="perfisFoot"></div></div>`
   +`<p class="ap-nota"><i class="ti ti-shield-lock" aria-hidden="true"></i> Proteções: você não pode tirar o seu próprio admin, e o app nunca fica sem nenhum admin. Toda mudança fica registrada (quem mudou e quando).</p>`;
  _perfisRenderTudo();
  await _perfisCarregar();
}

async function _perfisCarregar(){
  if(_perfisCarregando)return;
  _perfisCarregando=true;_perfisErro='';_perfisRenderTudo();
  try{
    const r=await _callFn('listarPerfis')({});
    const d=(r&&r.data)||{};
    _perfis=Array.isArray(d.perfis)?d.perfis:[];
    _perfisUlt=d.ultimaMudanca||null;
  }catch(e){
    console.warn('listarPerfis',e);
    _perfisErro=(e&&e.message)||'Não foi possível carregar os perfis.';
  }
  _perfisCarregando=false;_perfisRenderTudo();
}

function _perfisRenderTudo(){_perfisRenderStats();_perfisRenderLista();}

function _perfisRenderStats(){
  const el=document.getElementById('perfisStats');if(!el)return;
  const total=_perfis.length, admins=_perfis.filter(p=>p.admin).length;
  let ult='—',ultSub='Nenhuma mudança registrada';
  if(_perfisUlt&&_perfisUlt.ts){
    ult=_amRel(_perfisUlt.ts);
    ultSub=`${_perfisUlt.admin?'Admin liberado para':'Admin removido de'} ${_perfisUlt.alvoNome||'usuário'}${_perfisUlt.byNome?' · por '+_perfisUlt.byNome:''}`;
  }
  el.innerHTML=`<div class="ar-kpi"><div class="ar-kpi-lbl">Usuários</div><div class="ar-kpi-val">${_perfisCarregando&&!total?'…':total}</div><div class="ar-kpi-sub">Contas de e-mail e motoristas</div></div>`
   +`<div class="ar-kpi"><div class="ar-kpi-lbl">Admins</div><div class="ar-kpi-val am-v-blk">${_perfisCarregando&&!total?'…':admins}</div><div class="ar-kpi-sub">Podem abrir o painel Admin</div></div>`
   +`<div class="ar-kpi ap-kpi-wide"><div class="ar-kpi-lbl">Última mudança</div><div class="ar-kpi-val apx-kpi-txt">${_amAttr(ult)}</div><div class="ar-kpi-sub">${_amAttr(ultSub)}</div></div>`;
}

function _perfisSetFiltro(k){_perfisFiltro=k;_perfisRenderLista();}

function _perfisRenderLista(){
  const box=document.getElementById('perfisLista');if(!box)return;
  const chips=document.getElementById('perfisChips');
  const ct={todos:_perfis.length,admins:_perfis.filter(p=>p.admin).length};ct.usuarios=ct.todos-ct.admins;
  if(chips)chips.innerHTML=[['todos','Todos'],['admins','Admins'],['usuarios','Usuários']].map(([k,l])=>{const on=_perfisFiltro===k;return `<button class="ar-chip${on?' on':''}" aria-pressed="${on}" onclick="_perfisSetFiltro('${k}')">${l}<span class="ar-chip-ct">${ct[k]}</span></button>`}).join('');
  const foot=document.getElementById('perfisFoot');
  if(_perfisErro){box.innerHTML=`<div class="admin-no-results"><i class="ti ti-alert-triangle" aria-hidden="true"></i>${_amAttr(_perfisErro)}<br><button class="ar-btn ar-btn-ghost" style="margin-top:10px" onclick="_perfisCarregar()">Tentar de novo</button></div>`;if(foot)foot.innerHTML='';return;}
  if(_perfisCarregando&&!_perfis.length){box.innerHTML=`<div class="admin-no-results"><i class="ti ti-loader-2" aria-hidden="true"></i>Carregando perfis…</div>`;if(foot)foot.innerHTML='';return;}
  const me=firebase.auth().currentUser?.uid;
  const admins=ct.admins;
  const q=_amNorm(_perfisBusca);
  let list=_perfis.filter(p=>(_perfisFiltro==='todos'||(_perfisFiltro==='admins'?p.admin:!p.admin))&&(!q||_amNorm(p.nome).includes(q)||_amNorm(p.email).includes(q)));
  list.sort((a,b)=>(b.admin-a.admin)||String(a.nome).localeCompare(String(b.nome),'pt'));
  if(foot)foot.innerHTML=`<span>Mostrando ${list.length} de ${_perfis.length} usuário${_perfis.length===1?'':'s'}</span><span>Admins primeiro, depois por nome</span>`;
  if(!list.length){box.innerHTML=`<div class="admin-no-results"><i class="ti ti-search" aria-hidden="true"></i>Nenhum usuário encontrado para esse filtro.</div>`;return;}
  let h='';
  for(const p of list){
    const self=p.uid===me, ultimo=p.admin&&admins<=1, travado=self||ultimo, salvando=!!_perfisSalvando[p.uid];
    const T=_PF_TIPO[p.tipo]||_PF_TIPO.outro;
    const ini=String(p.nome||'?').trim().split(/\s+/).slice(0,2).map(n=>n[0]||'').join('').toUpperCase();
    const sub=p.email?p.email:(p.tipo==='cpf'?'CPF ***.***.***-**':'');
    const dica=self?'Sua conta':(ultimo?'Último admin':'');
    const nome=_amAttr(p.nome);
    h+=`<div class="ap-row${p.admin?' ap-is-admin':''}">
      <div class="am-who"><div class="am-av">${_amAttr(ini)}</div><div class="am-who-txt"><div class="am-name">${nome}${self?' <span class="ap-voce">Você</span>':''}</div><div class="am-sub">${_amAttr(sub)}</div></div></div>
      <div class="ap-col-tipo"><i class="ti ${T.i}" aria-hidden="true"></i> ${T.t}</div>
      <div class="ap-col-acc">${p.ultimoAcesso?_amAttr(_amRel(p.ultimoAcesso)):'Nunca acessou'}</div>
      <div class="ap-col-perfil"><span class="ar-badge ${p.admin?'ap-b-admin':'ap-b-user'}">${p.admin?'Admin':'Usuário'}</span></div>
      <div class="ap-col-sw">${dica?`<span class="ap-dica">${dica}</span>`:''}<button type="button" role="switch" class="ap-sw${p.admin?' on':''}${travado?' lock':''}${salvando?' busy':''}" aria-checked="${p.admin?'true':'false'}" aria-label="Admin para ${nome}" ${salvando?'disabled':''} onclick="_perfisToggle('${_amAttr(p.uid)}')"><span></span></button></div>
    </div>`;
  }
  box.innerHTML=h;
}

async function _perfisToggle(uid){
  const p=_perfis.find(x=>x.uid===uid);if(!p||_perfisSalvando[uid])return;
  const me=firebase.auth().currentUser?.uid;
  const admins=_perfis.filter(x=>x.admin).length;
  if(uid===me){showToast('Você não pode tirar o seu próprio admin.','#c2410c');return;}
  if(p.admin&&admins<=1){showToast('O app precisa ter pelo menos 1 admin.','#c2410c');return;}
  const novo=!p.admin;
  _perfisSalvando[uid]=true;_perfisRenderLista();
  try{
    await _callFn('definirAdmin')({uid,admin:novo});
    p.admin=novo;
    _perfisUlt={ts:Date.now(),admin:novo,alvoNome:p.nome,byNome:(_perfis.find(x=>x.uid===me)||{}).nome||null};
    showToast((novo?'Admin liberado para ':'Admin removido de ')+p.nome+'.',novo?'#1f6b4a':'#3a3a3f');
  }catch(e){
    console.warn('definirAdmin',e);
    showToast((e&&e.message)||'Não foi possível alterar o admin.','#b3161b');
  }
  delete _perfisSalvando[uid];
  _perfisRenderTudo();
}

// ─── Renovação automática do próprio acesso ─────────────────
// Quando um admin liga/desliga o admin de alguém, a função grava
// /perfisRev/{uid}. O app dessa pessoa percebe, renova o token e recarrega.
let _perfisWatchUid=null;
function _perfisWatchSelf(uid){
  if(!db||!uid||_perfisWatchUid===uid)return;
  _perfisUnwatch();
  _perfisWatchUid=uid;
  db.ref('perfisRev/'+uid).on('value',async snap=>{
    const r=snap.val();if(!r||typeof r.ts!=='number')return;
    const u=firebase.auth().currentUser;if(!u||u.uid!==uid)return;
    try{
      const tok=await u.getIdTokenResult();
      const temAdmin=tok?.claims?.admin===true;
      const emitido=Date.parse(tok.issuedAtTime)||0;
      if(temAdmin===!!r.admin||r.ts<emitido-5000)return;
      await u.getIdToken(true);
      if(typeof showToast==='function')showToast(r.admin?'Você recebeu acesso de Admin. Atualizando…':'Seu acesso de Admin foi removido. Atualizando…','#3a3a3f');
      if(!r.admin){try{adminMode=false;}catch(_){}}
      setTimeout(()=>location.reload(),1500);
    }catch(e){console.warn('perfisRev',e);}
  },()=>{});
}
function _perfisUnwatch(){
  if(_perfisWatchUid&&db){try{db.ref('perfisRev/'+_perfisWatchUid).off();}catch(_){}}
  _perfisWatchUid=null;
}
