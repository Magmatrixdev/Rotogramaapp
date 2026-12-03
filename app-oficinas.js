// ═══ SERVIÇOS (tela antes chamada "Oficinas e Lavajato") ═══
// Mockup aprovado "Oficinas e Lavajato — Mockup" (02/12/2026): mesma linguagem da aba Postos
// (hero escuro, chips por tipo, agrupado por UF, botão Lista | Mapa).
// Leitura: todos os usuários logados. Cadastro/edição/exclusão: SOMENTE admin
// (botões só aparecem para admin e as regras do banco recusam escrita de quem não é admin).
// Firebase: /oficinas/{id} = { tipos:'lav,bor', nome?, cidade, uf, ref?, responsavel?, telefone?,
//   descricao?, precos?:[{r,v}], link?, lat?, lng?, geoLink?, geoFonte?, geoFalhou?, criadoEm, ts }
// Mapa: reaproveita o Leaflet/fundo vetorial da aba Postos (_pstCarregarLeaflet, _PST_FUNDOS…).
// Link curto do Maps → Cloud Function resolverLinkMaps (já publicada); a coordenada é
// copiada para a própria oficina e a entrada temporária em /postosGeo é apagada.
var oficinas={};
var _ofcListenerOn=false,_ofcCarregou=false,_ofcNegado=false;
var _ofcFiltro='all';
var _ofcModo=(function(){try{return localStorage.getItem('rotograma_oficinas_modo')==='mapa'?'mapa':'lista';}catch(e){return 'lista';}})();

const OFC_TIPOS={
  lav:{label:'Lavajato',dot:'#3B82F6',bg:'#E8F0FE',fg:'#1D4ED8',ico:'ti-droplet'},
  ofi:{label:'Oficina',dot:'#F59E0B',bg:'#FEF3E2',fg:'#92400E',ico:'ti-tool'},
  soc:{label:'Socorro',dot:'#DC2626',bg:'#FDECEC',fg:'#B91C1C',ico:'ti-lifebuoy'},
  bor:{label:'Borracharia',dot:'#8B5CF6',bg:'#F1EBFE',fg:'#6D28D9',ico:'ti-steering-wheel'}
};
const OFC_UFS=['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

function _ofcIsAdmin(){return !!(typeof adminMode!=='undefined'&&adminMode);}
function _ofcEsc(s){return String(s==null?'':s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));}
function _ofcNorm(s){return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();}
function _ofcTipos(o){return String(o.tipos||'').split(',').map(t=>t.trim()).filter(t=>OFC_TIPOS[t]);}
function _ofcTitulo(o){
  if(o.nome&&String(o.nome).trim())return o.nome;
  const t=_ofcTipos(o)[0];
  return (t?OFC_TIPOS[t].label:'Local')+(o.responsavel?' · '+o.responsavel:'');
}
function _ofcDig(tel){return String(tel||'').replace(/\D/g,'');}
function _ofcTelFmt(tel){
  const d=_ofcDig(tel);if(d.length<10)return String(tel||'');
  const ddd=d.slice(0,2),n=d.slice(2);
  return '('+ddd+') '+(n.length===9?n.slice(0,5)+'-'+n.slice(5):n.slice(0,4)+'-'+n.slice(4));
}
function _ofcValor(v){
  const s=String(v==null?'':v).trim();
  if(!s)return {txt:'a confirmar',pend:true};
  if(/^\d+([.,]\d{1,2})?$/.test(s))return {txt:'R$ '+s.replace('.',','),pend:false};
  return {txt:s,pend:false};
}
// Reserva: enquanto o banco estiver vazio (ou sem permissão publicada), a tela mostra
// os locais da planilha (oficinas-seed.json) só para leitura. Depois da importação o banco manda.
var _ofcSeed=null,_ofcSeedP=null;
function _ofcCarregarSeed(){
  if(_ofcSeed||_ofcSeedP)return;
  _ofcSeedP=fetch('oficinas-seed.json?v='+(typeof APP_VERSION!=='undefined'?APP_VERSION:0))
    .then(r=>r.ok?r.json():null)
    .then(j=>{_ofcSeed=j||null;if(_ofcVisivel())renderOficinas();})
    .catch(()=>{_ofcSeedP=null;});
}
function _ofcUsandoSeed(){return !!(_ofcSeed&&!Object.keys(oficinas||{}).length);}
function _ofcLista(){
  const src=_ofcUsandoSeed()?_ofcSeed:oficinas;
  return Object.entries(src||{}).map(([id,v])=>Object.assign({id},v||{},src===_ofcSeed?{_seed:true}:{}))
    .sort((a,b)=>(a.uf||'').localeCompare(b.uf||'')||(a.cidade||'').localeCompare(b.cidade||'','pt')||_ofcTitulo(a).localeCompare(_ofcTitulo(b),'pt'));
}

// ─── listener (só liga quando a tela é aberta) ───
function initOficinasListener(){
  if(_ofcListenerOn||typeof db==='undefined'||!db)return;
  _ofcListenerOn=true;
  db.ref('oficinas').on('value',snap=>{
    oficinas=snap.val()||{};_ofcCarregou=true;_ofcNegado=false;
    if(_ofcVisivel())renderOficinas();
  },err=>{
    console.warn('oficinas listener:',err&&err.code);
    _ofcListenerOn=false;_ofcNegado=true;_ofcCarregou=true;
    if(_ofcVisivel())renderOficinas();
  });
}
function _ofcVisivel(){return typeof _navStack!=='undefined'&&_navStack[_navStack.length-1]==='screenOficinas';}

// ─── navegação ───
function showOficinas(){
  navPush('screenOficinas');
  initOficinasListener();
  _ofcCarregarSeed();
  _ofcAplicarModo();
  renderOficinas();
  updateBottomNav('Oficinas');
  const l=document.querySelector('#screenOficinas .pst-main');if(l)l.scrollTop=0;
}
function bnavGoOficinas(){
  const top=_navStack[_navStack.length-1];
  if(top==='screenOficinas'){updateBottomNav('Oficinas');return;}
  if(top!=='screenHome'){window._homeInstant=true;try{showHome();}finally{window._homeInstant=false;}}
  showOficinas();
}

// ─── lista ───
function setOficinasFiltro(f){_ofcFiltro=f;renderOficinas();}

function _ofcFiltradas(){
  const q=_ofcNorm(document.getElementById('ofcSearch')?.value||'').trim();
  return _ofcLista().filter(o=>{
    if(_ofcFiltro!=='all'&&_ofcTipos(o).indexOf(_ofcFiltro)<0)return false;
    if(!q)return true;
    const txt=_ofcNorm([_ofcTitulo(o),o.cidade,o.uf,(typeof _UF_NOMES!=='undefined'?_UF_NOMES[o.uf]:''),o.responsavel,o.ref,o.descricao,
      _ofcTipos(o).map(t=>OFC_TIPOS[t].label).join(' '),(o.precos||[]).map(p=>p&&p.r).join(' ')].join(' '));
    return txt.indexOf(q)>=0;
  });
}

function renderOficinas(){
  const cont=document.getElementById('ofcListContainer');
  if(!cont)return;
  initOficinasListener(); // tenta de novo se o banco não estava pronto ao abrir a tela
  _ofcCarregarSeed();
  const todos=_ofcLista();
  const vis=_ofcFiltradas();
  const adm=_ofcIsAdmin();

  // estatísticas
  const st=document.getElementById('ofcStats');
  if(st){
    const ufs=new Set(todos.map(o=>o.uf).filter(Boolean)).size;
    const maps=todos.filter(o=>o.link||_ofcCoord(o)).length;
    const s=(n,l)=>`<div class="pst-stat"><div class="pst-stat-n">${n}</div><div class="pst-stat-l">${l}</div></div>`;
    st.innerHTML=s(todos.length,'LOCAIS')+s(ufs,'ESTADOS')+s(maps,'COM MAPS');
  }
  // chips
  const fl=document.getElementById('ofcFilters');
  if(fl){
    const chips=[{id:'all',label:'Todos',dot:'#1c1c1c'}].concat(Object.keys(OFC_TIPOS).map(k=>Object.assign({id:k},OFC_TIPOS[k])));
    fl.innerHTML=chips.map(c=>{
      const n=c.id==='all'?todos.length:todos.filter(o=>_ofcTipos(o).indexOf(c.id)>=0).length;
      const on=_ofcFiltro===c.id;
      return `<button type="button" class="pst-chip${on?' active':''}" aria-pressed="${on}" onclick="setOficinasFiltro('${c.id}')"><span class="pst-chip-dot" style="background:${on&&c.id==='all'?'#fff':c.dot}"></span>${c.label}<span class="pst-chip-n">${n}</span></button>`;
    }).join('');
  }

  if(_ofcModo==='mapa'){_ofcMapaDesenhar(vis,todos);return;}

  let html='';
  if(adm){
    html+=`<div class="pst-admin-bar"><div class="pst-sec-label">GERENCIAR LOCAIS</div><button type="button" class="pst-add" onclick="showOficinaForm()"><i class="ti ti-plus" aria-hidden="true"></i><span>Adicionar local</span></button></div>`;
  }
  if(_ofcUsandoSeed()&&adm){
    html+=`<div class="ofc-seed-aviso"><b>Dados da planilha (ainda não salvos no banco)</b><span>${_ofcNegado?'Publique as regras do banco (<b>firebase deploy --only database</b>) e depois importe para poder editar e ver no mapa.':'Importe para poder editar, excluir e ver os locais no mapa.'}</span>${_ofcNegado?'':`<button type="button" class="ofc-import" onclick="ofcImportarPlanilha(this)"><i class="ti ti-file-import" aria-hidden="true"></i>Importar ${todos.length} locais da planilha</button>`}</div>`;
  }
  if(_ofcNegado&&!_ofcUsandoSeed()){
    html+=`<div class="pst-empty"><i class="ti ti-lock" aria-hidden="true"></i><div class="pst-empty-t">Lista indisponível</div><div class="pst-empty-s">${adm?'As regras do banco ainda não foram publicadas (nó oficinas). Rode <b>firebase deploy --only database</b>.':'Tente de novo em alguns minutos.'}</div></div>`;
    cont.innerHTML=html;return;
  }
  if(!_ofcCarregou&&!_ofcUsandoSeed()){
    cont.innerHTML=html+`<div class="pst-empty"><i class="ti ti-loader-2 pst-spin" aria-hidden="true"></i><div class="pst-empty-t">Carregando…</div></div>`;return;
  }
  if(!todos.length){
    html+=`<div class="pst-empty"><i class="ti ti-tool" aria-hidden="true"></i><div class="pst-empty-t">Nenhum local cadastrado</div><div class="pst-empty-s">${adm?'Importe a planilha ou adicione um local.':'Em breve aparecem aqui oficinas, lavajatos e socorro.'}</div>`
      +(adm?`<button type="button" class="ofc-import" onclick="ofcImportarPlanilha(this)"><i class="ti ti-file-import" aria-hidden="true"></i>Importar 23 locais da planilha</button>`:'')+`</div>`;
    cont.innerHTML=html;return;
  }
  if(!vis.length){
    html+=`<div class="pst-empty"><i class="ti ti-search" aria-hidden="true"></i><div class="pst-empty-t">Nenhum local encontrado</div><div class="pst-empty-s">Tente outra cidade ou limpe o filtro.</div></div>`;
    cont.innerHTML=html;return;
  }
  const grupos={};
  vis.forEach(o=>{(grupos[o.uf||'—']=grupos[o.uf||'—']||[]).push(o);});
  Object.keys(grupos).sort().forEach(uf=>{
    const nomeUF=(typeof _UF_NOMES!=='undefined'&&_UF_NOMES[uf])?_UF_NOMES[uf].toUpperCase()+' · '+uf:uf;
    const itens=grupos[uf];
    html+=`<section class="pst-group"><div class="pst-group-head"><div class="pst-sec-label">${_ofcEsc(nomeUF)}</div><div class="pst-group-line"></div><div class="pst-group-n">${itens.length}</div></div><div class="pst-group-list">${itens.map(buildOficinaCard).join('')}</div></section>`;
  });
  cont.innerHTML=html;
}

function _ofcPills(o,cls){
  return _ofcTipos(o).map(t=>{const c=OFC_TIPOS[t];return `<span class="pst-pill${cls||''}" style="background:${c.bg};color:${c.fg}"><span class="pst-pill-dot" style="background:${c.dot}"></span>${c.label}</span>`;}).join('');
}
function _ofcPrecosHTML(o){
  const ps=(Array.isArray(o.precos)?o.precos:Object.values(o.precos||{})).filter(p=>p&&p.r);
  if(!ps.length)return '';
  return `<div class="ofc-precos">${ps.map(p=>{const v=_ofcValor(p.v);return `<div class="ofc-preco"><div class="ofc-preco-l">${_ofcEsc(p.r)}</div><div class="ofc-preco-v${v.pend?' ofc-preco-v--pend':''}">${_ofcEsc(v.txt)}</div></div>`;}).join('')}</div>`;
}

function buildOficinaCard(o){
  const tipos=_ofcTipos(o),t0=OFC_TIPOS[tipos[0]]||OFC_TIPOS.ofi;
  const adm=_ofcIsAdmin();
  const dig=_ofcDig(o.telefone);
  const telCurto=dig&&dig.length<11;
  const contato=(o.responsavel||dig)
    ?`<div class="ofc-contato"><i class="ti ti-user" aria-hidden="true"></i><span>${_ofcEsc(o.responsavel||'Sem responsável')}</span>${dig?`<span aria-hidden="true">·</span><b>${_ofcEsc(_ofcTelFmt(o.telefone))}</b>`:''}${telCurto&&adm?'<span class="ofc-warn">conferir nº</span>':''}</div>`:'';
  const go=o.link
    ?`<a class="pst-go" href="${_ofcEsc(o.link)}" target="_blank" rel="noopener"><i class="ti ti-navigation" aria-hidden="true"></i>Como chegar</a>`
    :(dig?`<a class="pst-go ofc-go-call" href="tel:+55${dig}"><i class="ti ti-phone" aria-hidden="true"></i>Ligar agora</a>`
      :`<div class="pst-go pst-go--off"><i class="ti ti-map-pin-off" aria-hidden="true"></i>Sem localização</div>`);
  let acoes=go;
  if(dig&&o.link)acoes+=`<a class="pst-ico" href="tel:+55${dig}" aria-label="Ligar para ${_ofcEsc(_ofcTitulo(o))}"><i class="ti ti-phone" aria-hidden="true"></i></a>`;
  if(dig)acoes+=`<a class="pst-ico ofc-wa" href="https://wa.me/55${dig}" target="_blank" rel="noopener" aria-label="WhatsApp de ${_ofcEsc(_ofcTitulo(o))}"><i class="ti ti-brand-whatsapp" aria-hidden="true"></i></a>`;
  if(adm&&!o._seed)acoes+=`<button type="button" class="pst-ico" onclick="showOficinaForm('${o.id}')" aria-label="Editar ${_ofcEsc(_ofcTitulo(o))}"><i class="ti ti-pencil" aria-hidden="true"></i></button>`;
  return `<article class="pst-card ofc-card" data-id="${o.id}">
    <div class="pst-head">
      <div class="pst-pump"><i class="ti ${t0.ico}" aria-hidden="true"></i></div>
      <div class="pst-head-txt">
        <div class="ofc-tags">${_ofcPills(o)}${adm&&!o.nome?'<span class="ofc-warn">sem nome</span>':''}</div>
        <h2 class="pst-name">${_ofcEsc(_ofcTitulo(o))}</h2>
        <div class="pst-city"><i class="ti ti-map-pin" aria-hidden="true"></i>${_ofcEsc(o.cidade||'—')}${o.uf?' · '+_ofcEsc(o.uf):''}</div>
        ${o.ref?`<div class="ofc-ref">${_ofcEsc(o.ref)}</div>`:''}
      </div>
    </div>
    ${_ofcPrecosHTML(o)}
    ${o.descricao?`<div class="ofc-desc">${_ofcEsc(o.descricao)}</div>`:''}
    ${contato}
    <div class="pst-actions">${acoes}</div>
  </article>`;
}

// ─── admin: importar planilha (só com a lista vazia) ───
async function ofcImportarPlanilha(btn){
  if(!_ofcIsAdmin()||!db)return;
  if(Object.keys(oficinas||{}).length){alert('A lista já tem locais cadastrados.');return;}
  if(btn){btn.disabled=true;btn.lastChild.textContent='Importando…';}
  try{
    const r=await fetch('oficinas-seed.json?v='+(typeof APP_VERSION!=='undefined'?APP_VERSION:0));
    if(!r.ok)throw new Error('arquivo não encontrado');
    const seed=await r.json();
    const agora=Date.now(),upd={};
    Object.entries(seed).forEach(([id,v])=>{upd[id]=Object.assign({},v,{criadoEm:agora,ts:agora});});
    await db.ref('oficinas').update(upd);
    if(typeof showToast==='function')showToast(Object.keys(upd).length+' locais importados','#1a7f37');
  }catch(e){
    if(btn){btn.disabled=false;btn.lastChild.textContent='Importar locais da planilha';}
    alert('Erro ao importar: '+((e&&e.message)||e));
  }
}

// ─── admin: cadastrar / editar / excluir ───
let _ofcEditId=null;
function showOficinaForm(id){
  if(!_ofcIsAdmin())return;
  closeOficinaForm();
  _ofcEditId=(id&&oficinas&&oficinas[id])?id:null;
  const o=_ofcEditId?oficinas[_ofcEditId]:{tipos:_ofcFiltro!=='all'?_ofcFiltro:'lav',uf:'GO'};
  const v=k=>_ofcEsc(o[k]||'');
  const tipos=_ofcTipos(o);
  const precos=(Array.isArray(o.precos)?o.precos:Object.values(o.precos||{})).filter(p=>p&&p.r);
  const ov=document.createElement('div');
  ov.className='postos-form-ov ofc-form-ov';
  ov.onclick=e=>{if(e.target===ov)closeOficinaForm();};
  ov.innerHTML=`<form class="postos-form-box ofc-form" onsubmit="event.preventDefault();saveOficina()">
    <div class="postos-form-title">${_ofcEditId?'Editar local':'Novo local'}</div>
    <fieldset class="ofc-tipos-fs"><legend>Tipo de serviço</legend>
      <div class="ofc-tipos-opts">${Object.keys(OFC_TIPOS).map(k=>`<label class="ofc-tipo-opt"><input type="checkbox" name="ofcTipo" value="${k}"${tipos.indexOf(k)>=0?' checked':''}><span><i style="background:${OFC_TIPOS[k].dot}"></i>${OFC_TIPOS[k].label}</span></label>`).join('')}</div>
    </fieldset>
    <div class="postos-form-field"><label for="ofNome">Nome</label><input id="ofNome" value="${v('nome')}" maxlength="120" placeholder="Ex.: Caxuxa Matriz"></div>
    <div class="ofc-form-row">
      <div class="postos-form-field" style="flex:1"><label for="ofCidade">Cidade</label><input id="ofCidade" value="${v('cidade')}" maxlength="100" placeholder="Ex.: Uberaba" required></div>
      <div class="postos-form-field" style="width:86px"><label for="ofUF">UF</label><select id="ofUF">${OFC_UFS.map(u=>`<option${o.uf===u?' selected':''}>${u}</option>`).join('')}</select></div>
    </div>
    <div class="postos-form-field"><label for="ofRef">Referência (posto, rodovia…)</label><input id="ofRef" value="${v('ref')}" maxlength="200" placeholder="Ex.: Posto Dom Pedro · Santo Estevão"></div>
    <div class="ofc-form-row">
      <div class="postos-form-field" style="flex:1"><label for="ofResp">Responsável</label><input id="ofResp" value="${v('responsavel')}" maxlength="100" placeholder="Nome do contato"></div>
      <div class="postos-form-field" style="flex:1"><label for="ofTel">Telefone / WhatsApp</label><input id="ofTel" type="tel" value="${v('telefone')}" maxlength="30" placeholder="62 99999-9999"></div>
    </div>
    <div class="postos-form-field"><label for="ofLink">Link do Google Maps ou coordenadas</label><input id="ofLink" value="${v('link')}" maxlength="500" placeholder="https://maps.app.goo.gl/… ou -16.82, -49.24"></div>
    <div class="postos-form-field"><label for="ofDesc">Serviços / observações</label><textarea id="ofDesc" rows="2" maxlength="1000" placeholder="Ex.: Motor, freio e suspensão">${v('descricao')}</textarea></div>
    <div class="postos-form-field"><span class="ofc-lbl">Preços <small>(valor em branco = a confirmar)</small></span>
      <div id="ofPrecos" class="ofc-precos-ed">${precos.map(p=>_ofcPrecoRow(p.r,p.v)).join('')}</div>
      <button type="button" class="ofc-add-preco" onclick="_ofcAddPreco()"><i class="ti ti-plus" aria-hidden="true"></i>Adicionar preço</button>
    </div>
    <div class="postos-form-err" id="ofError" style="display:none"></div>
    <div class="postos-form-btns">
      ${_ofcEditId?`<button type="button" class="ofc-del" onclick="deleteOficina('${_ofcEditId}')" aria-label="Excluir local"><i class="ti ti-trash" aria-hidden="true"></i></button>`:''}
      <button type="button" class="postos-form-cancel" onclick="closeOficinaForm()">Cancelar</button>
      <button type="submit" class="postos-form-save" id="ofSave">Salvar</button>
    </div>
  </form>`;
  document.body.appendChild(ov);
  setTimeout(()=>document.getElementById('ofNome')?.focus(),100);
}
function _ofcPrecoRow(r,v){
  return `<div class="ofc-preco-row"><input class="ofc-pr-r" aria-label="Serviço" value="${_ofcEsc(r||'')}" maxlength="60" placeholder="Ex.: 9 eixos"><span class="ofc-pr-rs">R$</span><input class="ofc-pr-v" aria-label="Valor" value="${_ofcEsc(v||'')}" maxlength="40" inputmode="decimal" placeholder="a confirmar"><button type="button" class="ofc-pr-x" onclick="this.parentNode.remove()" aria-label="Remover preço"><i class="ti ti-x" aria-hidden="true"></i></button></div>`;
}
function _ofcAddPreco(){
  const box=document.getElementById('ofPrecos');if(!box)return;
  box.insertAdjacentHTML('beforeend',_ofcPrecoRow('',''));
  const ins=box.querySelectorAll('.ofc-pr-r');ins[ins.length-1]?.focus();
}
function closeOficinaForm(){document.querySelector('.ofc-form-ov')?.remove();}

async function saveOficina(){
  if(!_ofcIsAdmin())return;
  const err=document.getElementById('ofError'),btn=document.getElementById('ofSave');
  const fail=m=>{err.textContent=m;err.style.display='block';};
  err.style.display='none';
  const val=id=>(document.getElementById(id)?.value||'').trim();
  const tipos=[...document.querySelectorAll('input[name="ofcTipo"]:checked')].map(i=>i.value);
  const nome=val('ofNome'),cidade=val('ofCidade'),uf=val('ofUF'),ref=val('ofRef'),responsavel=val('ofResp'),telefone=val('ofTel'),link=val('ofLink'),descricao=val('ofDesc');
  if(!tipos.length)return fail('Escolha pelo menos um tipo de serviço.');
  if(!nome&&!responsavel)return fail('Informe o nome do local ou o responsável.');
  if(!cidade)return fail('Informe a cidade.');
  if(link&&!/^https?:\/\//i.test(link)&&!_geoParse(link))return fail('Localização inválida: cole o link do Google Maps ou as coordenadas (ex.: -16.82, -49.24).');
  if(!db||!firebaseReady)return fail('Sem conexão com o servidor. Tente novamente.');
  const precos=[...document.querySelectorAll('#ofPrecos .ofc-preco-row')].map(r=>({r:r.querySelector('.ofc-pr-r').value.trim(),v:r.querySelector('.ofc-pr-v').value.trim().replace(/^R\$\s*/i,'')})).filter(p=>p.r);

  const id=_ofcEditId;
  const ant=id&&oficinas[id]?oficinas[id]:null;
  const agora=Date.now();
  const rec={tipos:tipos.join(','),cidade,uf,ts:agora,criadoEm:(ant&&ant.criadoEm)||agora};
  if(nome)rec.nome=nome;if(ref)rec.ref=ref;if(responsavel)rec.responsavel=responsavel;
  if(telefone)rec.telefone=telefone;if(descricao)rec.descricao=descricao;
  if(precos.length)rec.precos=precos;
  // localização: coordenada digitada (manual) → link longo → link curto (resolvido depois pela função)
  let resolver=false;
  if(link){
    const ehLink=/^https?:\/\//i.test(link);
    rec.link=ehLink?link:('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(link.replace(/\s+/g,'')));
    const c=_geoParse(link);
    if(c){rec.lat=c.lat;rec.lng=c.lng;rec.geoLink=rec.link;rec.geoFonte=ehLink?'link':'manual';}
    else if(ant&&ant.link===link&&_geoOk(ant.lat,ant.lng)){rec.lat=ant.lat;rec.lng=ant.lng;rec.geoLink=ant.geoLink||link;if(ant.geoFonte)rec.geoFonte=ant.geoFonte;}
    else if(_geoLinkCurto(link))resolver=true;
  }
  btn.disabled=true;btn.textContent='Salvando…';
  try{
    let novoId=id;
    if(id)await db.ref('oficinas/'+id).set(rec);
    else{const r=db.ref('oficinas').push();novoId=r.key;await r.set(rec);}
    closeOficinaForm();
    if(typeof showToast==='function')showToast(id?'Local atualizado':'Local cadastrado','#1a7f37');
    if(resolver)_ofcResolver(novoId,rec.link);
    _ofcEditId=null;
  }catch(e){
    btn.disabled=false;btn.textContent='Salvar';
    fail('Erro ao salvar: '+((e&&e.message)||e));
  }
}

function deleteOficina(id){
  if(!_ofcIsAdmin()||!id||!oficinas[id])return;
  if(!confirm('Excluir "'+_ofcTitulo(oficinas[id])+'"? Esta ação não pode ser desfeita.'))return;
  db.ref('oficinas/'+id).remove()
    .then(()=>{closeOficinaForm();_ofcSel=null;if(typeof showToast==='function')showToast('Local excluído','#1a7f37');})
    .catch(e=>alert('Erro ao excluir: '+((e&&e.message)||e)));
}

// ═══ MAPA ═══
var _ofcMapa=null,_ofcCluster=null,_ofcCamada=null,_ofcFundoIdx=0,_ofcEu=null;
var _ofcPontos=[],_ofcSel=null,_ofcAjustou=false,_ofcAssin=null,_ofcSegueT=null;
var _ofcResolvendo={},_ofcFnOff=false;

function _ofcCoord(o){
  if(_geoOk(o.lat,o.lng)&&(o.geoFonte==='manual'||!o.link||o.geoLink===o.link))return {lat:o.lat,lng:o.lng};
  const c=_geoParse(o.link);
  if(c)return c;
  return _ofcCoordSeed(o);
}
// Coordenadas já lidas dos links da planilha (oficinas-seed.json), válidas enquanto o link for o mesmo
function _ofcCoordSeed(o){
  const z=_ofcSeed&&o&&_ofcSeed[o.id];
  if(z&&z.link&&z.link===o.link&&_geoOk(z.lat,z.lng))return {lat:z.lat,lng:z.lng};
  return null;
}
// Admin com o mapa aberto: grava no banco as coordenadas da planilha que ainda faltam
var _ofcCopiouSeed=false;
function _ofcCopiarCoordSeed(todos){
  if(_ofcCopiouSeed||!_ofcSeed||!db)return;
  const upd={};
  todos.forEach(o=>{
    if(o._seed||(_geoOk(o.lat,o.lng)&&o.geoLink===o.link))return;
    const c=_ofcCoordSeed(o);
    if(c){upd[o.id+'/lat']=c.lat;upd[o.id+'/lng']=c.lng;upd[o.id+'/geoLink']=o.link;upd[o.id+'/geoFonte']='link';upd[o.id+'/geoFalhou']=null;}
  });
  _ofcCopiouSeed=true;
  if(Object.keys(upd).length)db.ref('oficinas').update(upd).catch(e=>{_ofcCopiouSeed=false;console.warn('oficinas coord:',e&&e.code);});
}
function setOficinasModo(m){
  _ofcModo=m==='mapa'?'mapa':'lista';
  try{localStorage.setItem('rotograma_oficinas_modo',_ofcModo);}catch(e){}
  _ofcAplicarModo();
  renderOficinas();
}
function _ofcAplicarModo(){
  const scr=document.getElementById('screenOficinas');
  if(scr)scr.classList.toggle('pst-modo-mapa',_ofcModo==='mapa');
  const w=document.getElementById('ofcMapWrap');if(w)w.hidden=_ofcModo!=='mapa';
  document.querySelectorAll('#screenOficinas .pst-view-btn').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.modo===_ofcModo)));
  if(_ofcModo==='mapa'&&_ofcMapa)setTimeout(()=>_ofcMapa&&_ofcMapa.invalidateSize(),60);
}

function _ofcUsarFundo(i){
  if(!_ofcMapa)return;
  if(_ofcCamada)_ofcMapa.removeLayer(_ofcCamada);
  _ofcCamada=null;
  const f=_PST_FUNDOS[i];
  const prox=()=>{if(i<_PST_FUNDOS.length-1&&_ofcFundoIdx===i)_ofcUsarFundo(_ofcFundoIdx=i+1);};
  if(f.vetor){
    if(!_pstTemWebGL()){prox();return;}
    if(!(L.maplibreGL&&window.maplibregl)){
      _pstCarregarVetor().then(ok=>{if(_ofcFundoIdx!==i||!_ofcMapa)return;if(ok)_ofcUsarFundo(i);else prox();});
      return;
    }
    let ok=false;
    try{
      _ofcCamada=L.maplibreGL({style:f.vetor,attribution:f.opt.attribution}).addTo(_ofcMapa);
      const gl=_ofcCamada.getMaplibreMap&&_ofcCamada.getMaplibreMap();
      if(gl){gl.on('load',()=>{ok=true;});gl.on('error',()=>{if(!ok)prox();});}
      setTimeout(()=>{if(!ok)prox();},20000);
    }catch(e){prox();}
    return;
  }
  let erros=0,ok=false;
  _ofcCamada=L.tileLayer(f.url,f.opt);
  _ofcCamada.on('tileload',()=>{ok=true;});
  _ofcCamada.on('tileerror',()=>{if(!ok&&++erros>=4)prox();});
  _ofcCamada.addTo(_ofcMapa);
}
function _ofcCriarMapa(){
  const el=document.getElementById('ofcMap');
  if(!el||_ofcMapa)return;
  const web=typeof IS_DESKTOP==='function'&&IS_DESKTOP();
  // maxZoom é obrigatório com markercluster (sem ele o cluster entra em laço e congela a página)
  _ofcMapa=L.map(el,{zoomControl:false,attributionControl:true,worldCopyJump:true,minZoom:3,maxZoom:19}).setView([-16.7,-49.3],5);
  _ofcMapa.attributionControl.setPrefix(false);
  if(web)L.control.zoom({position:'topright'}).addTo(_ofcMapa);
  _ofcUsarFundo(0);
  _ofcCluster=L.markerClusterGroup({showCoverageOnHover:false,maxClusterRadius:45,spiderfyOnMaxZoom:true,
    iconCreateFunction:c=>{const n=c.getChildCount();const sz=n<10?34:n<100?40:46;
      return L.divIcon({className:'pst-clu',html:'<div style="width:'+sz+'px;height:'+sz+'px">'+n+'</div>',iconSize:[sz+6,sz+6]});}});
  _ofcMapa.addLayer(_ofcCluster);
  _ofcMapa.on('moveend',_ofcListaLateral);
  _ofcMapa.on('click',()=>_ofcFecharFicha());
  if(window.ResizeObserver)new ResizeObserver(()=>_ofcMapa&&_ofcMapa.invalidateSize()).observe(el);
}
function _ofcIcone(p){
  if(_ofcSel===p.id){
    const ts=OFC_TIPOS[_ofcTipos(p)[0]]||OFC_TIPOS.ofi;
    return L.divIcon({className:'pst-pin-sel ofc-pin-sel',iconSize:[34,42],iconAnchor:[17,41],
      html:'<span class="pst-pin-lbl">'+_ofcEsc(_ofcTitulo(p))+'</span><svg width="34" height="42" viewBox="0 0 34 42" aria-hidden="true"><path d="M17 41C17 41 32 25.5 32 16A15 15 0 0 0 2 16C2 25.5 17 41 17 41Z" fill="'+ts.dot+'" stroke="#fff" stroke-width="3"/></svg><i class="ti '+ts.ico+' ofc-pin-sel-ico" aria-hidden="true"></i>'});
  }
  // Pino com o ícone do tipo de serviço (o 1º tipo define cor e ícone; "+N" quando o local tem mais de um)
  const tps=_ofcTipos(p),t=OFC_TIPOS[tps[0]]||OFC_TIPOS.ofi;
  const extra=tps.length>1?'<span class="ofc-pin-n">+'+(tps.length-1)+'</span>':'';
  return L.divIcon({className:'',iconSize:[30,30],iconAnchor:[15,15],html:'<div class="ofc-pin" style="background:'+t.dot+'"><i class="ti '+t.ico+'" aria-hidden="true"></i>'+extra+'</div>'});
}

function _ofcMapaDesenhar(vis,todos){
  _ofcAplicarModo();
  _ofcPontos=[];
  vis.forEach(o=>{const c=_ofcCoord(o);if(c)_ofcPontos.push(Object.assign({},o,{_lat:c.lat,_lng:c.lng}));});
  const sem=todos.filter(o=>!_ofcCoord(o));
  const bs=document.getElementById('ofcMapSem');
  if(bs){
    const web=typeof IS_DESKTOP==='function'&&IS_DESKTOP();
    bs.hidden=!sem.length||web;
    bs.innerHTML='<i class="ti ti-map-pin-off" aria-hidden="true"></i>'+sem.length+' fora do mapa';
  }
  if(_ofcIsAdmin()&&!_ofcUsandoSeed()){_ofcCopiarCoordSeed(todos);_ofcAutoResolver(todos);}

  const msg=document.getElementById('ofcMapMsg');
  if(!window.L||!L.markerClusterGroup){
    if(msg){msg.hidden=false;msg.innerHTML='<i class="ti ti-loader-2 pst-spin" aria-hidden="true"></i><span>Carregando mapa…</span>';}
    _pstCarregarLeaflet().then(()=>{if(msg)msg.hidden=true;if(_ofcModo==='mapa'&&_ofcVisivel())renderOficinas();})
      .catch(()=>{if(msg){msg.hidden=false;msg.innerHTML='<i class="ti ti-wifi-off" aria-hidden="true"></i><span>O mapa precisa de internet para carregar. Tente de novo quando tiver sinal.</span><button type="button" onclick="renderOficinas()">Tentar de novo</button>';}});
    return;
  }
  if(msg)msg.hidden=true;
  _ofcCriarMapa();
  if(!_ofcMapa)return;
  setTimeout(()=>_ofcMapa&&_ofcMapa.invalidateSize(),30);
  _ofcCluster.clearLayers();
  _ofcCluster.addLayers(_ofcPontos.map(p=>{
    const m=L.marker([p._lat,p._lng],{icon:_ofcIcone(p),title:_ofcTitulo(p),keyboard:true,zIndexOffset:_ofcSel===p.id?1000:0});
    m._ofcId=p.id;
    m.on('click',ev=>{L.DomEvent.stopPropagation(ev);_ofcSelecionar(p.id,false);});
    return m;
  }));
  const sel=_ofcPontos.find(p=>p.id===_ofcSel);
  if(sel)_ofcFicha(sel);else{_ofcSel=null;_ofcEsconderFicha();}
  if(!_ofcAjustou&&_ofcPontos.length){_ofcAjustou=true;_ofcVerTodos(false);}
  // mapa acompanha a busca/filtro: ao mudar o texto ou o tipo, enquadra os locais que sobraram
  const assin=(document.getElementById('ofcSearch')?.value||'').trim().toLowerCase()+'|'+_ofcFiltro;
  if(_ofcAssin!==null&&assin!==_ofcAssin){
    clearTimeout(_ofcSegueT);
    _ofcSegueT=setTimeout(()=>{if(_ofcMapa&&_ofcPontos.length)_ofcVerTodos(true);},350);
  }
  _ofcAssin=assin;
  _ofcListaLateral();
}
function _ofcVerTodos(animar){
  if(!_ofcMapa)return;
  const pts=_ofcPontos.map(p=>[p._lat,p._lng]);
  if(!pts.length)return;
  if(pts.length===1)_ofcMapa.setView(pts[0],14,{animate:animar!==false});
  else _ofcMapa.fitBounds(L.latLngBounds(pts).pad(0.08),{animate:animar!==false,maxZoom:13});
}
function _ofcMinhaLocal(){
  if(!navigator.geolocation){if(typeof showToast==='function')showToast('Localização indisponível neste aparelho');return;}
  navigator.geolocation.getCurrentPosition(pos=>{
    const ll=[pos.coords.latitude,pos.coords.longitude];
    if(!_ofcMapa)return;
    if(_ofcEu)_ofcMapa.removeLayer(_ofcEu);
    _ofcEu=L.marker(ll,{icon:L.divIcon({className:'',iconSize:[18,18],iconAnchor:[9,9],html:'<div class="pst-eu"></div>'}),interactive:false}).addTo(_ofcMapa);
    _ofcMapa.flyTo(ll,Math.max(_ofcMapa.getZoom(),9),{duration:.9});
  },()=>{if(typeof showToast==='function')showToast('Não foi possível pegar sua localização','#5a5856');},{enableHighAccuracy:true,timeout:10000,maximumAge:60000});
}
function _ofcSelecionar(id,voar){
  _ofcSel=id;
  const p=_ofcPontos.find(x=>x.id===id);if(!p)return;
  _ofcCluster.eachLayer(m=>{const q=_ofcPontos.find(x=>x.id===m._ofcId);if(q){m.setIcon(_ofcIcone(q));m.setZIndexOffset(q.id===id?1000:0);}});
  if(voar){
    const m=_ofcCluster.getLayers().find(x=>x._ofcId===id);
    if(m)_ofcCluster.zoomToShowLayer(m,()=>{});else _ofcMapa.flyTo([p._lat,p._lng],Math.max(_ofcMapa.getZoom(),12));
  }
  _ofcFicha(p);
  _ofcListaLateral();
  if(!voar&&!(typeof IS_DESKTOP==='function'&&IS_DESKTOP())){
    const sh=document.getElementById('ofcMapSheet'),hMap=_ofcMapa.getSize().y,hSh=sh?sh.offsetHeight:0;
    const pt=_ofcMapa.latLngToContainerPoint([p._lat,p._lng]),livre=hMap-hSh;
    if(pt.y>livre-40||pt.y<40)_ofcMapa.panBy([0,pt.y-livre/2],{animate:true});
  }
}
function _ofcFicha(p){
  const box=document.getElementById('ofcMapSheet');if(!box)return;
  const t0=OFC_TIPOS[_ofcTipos(p)[0]]||OFC_TIPOS.ofi;
  const dig=_ofcDig(p.telefone);
  const href=p.link||('https://www.google.com/maps/dir/?api=1&destination='+p._lat+','+p._lng);
  box.innerHTML='<span class="pst-ms-alca" aria-hidden="true"></span>'
    +'<button type="button" class="pst-ms-x" onclick="_ofcFecharFicha()" aria-label="Fechar"><i class="ti ti-x" aria-hidden="true"></i></button>'
    +'<div class="pst-ms-top"><div class="pst-ms-foto pst-ms-foto--off"><i class="ti '+t0.ico+'" aria-hidden="true"></i></div><div class="pst-ms-txt">'
      +'<div class="pst-ms-nome">'+_ofcEsc(_ofcTitulo(p))+'</div>'
      +'<div class="pst-ms-loc"><i class="ti ti-map-pin" aria-hidden="true"></i>'+_ofcEsc(p.cidade||'—')+(p.uf?' · '+_ofcEsc(p.uf):'')+'</div>'
      +'<div class="pst-ms-tags">'+_ofcPills(p)+'</div>'
    +'</div></div>'
    +(p.ref?'<div class="pst-ms-rotas">'+_ofcEsc(p.ref)+'</div>':'')
    +_ofcPrecosHTML(p)
    +(p.descricao?'<div class="pst-ms-rotas">'+_ofcEsc(p.descricao)+'</div>':'')
    +((p.responsavel||dig)?'<div class="pst-ms-rotas"><b>Contato:</b> '+_ofcEsc(p.responsavel||'')+(dig?' · '+_ofcEsc(_ofcTelFmt(p.telefone)):'')+'</div>':'')
    +'<div class="pst-ms-acoes"><a class="pst-go" href="'+_ofcEsc(href)+'" target="_blank" rel="noopener"><i class="ti ti-navigation" aria-hidden="true"></i>Como chegar</a>'
    +(dig?'<a class="pst-ico" href="tel:+55'+dig+'" aria-label="Ligar"><i class="ti ti-phone" aria-hidden="true"></i></a><a class="pst-ico ofc-wa" href="https://wa.me/55'+dig+'" target="_blank" rel="noopener" aria-label="WhatsApp"><i class="ti ti-brand-whatsapp" aria-hidden="true"></i></a>':'')
    +(_ofcIsAdmin()&&!p._seed?'<button type="button" class="pst-ico" onclick="showOficinaForm(\''+p.id+'\')" aria-label="Editar"><i class="ti ti-pencil" aria-hidden="true"></i></button>':'')
    +'</div>';
  box.hidden=false;
  document.getElementById('ofcMapWrap')?.classList.add('pst-com-ficha');
}
function _ofcEsconderFicha(){
  const b=document.getElementById('ofcMapSheet');if(b)b.hidden=true;
  document.getElementById('ofcMapWrap')?.classList.remove('pst-com-ficha');
}
function _ofcFecharFicha(){
  _ofcEsconderFicha();
  if(!_ofcSel)return;
  const k=_ofcSel;_ofcSel=null;
  if(_ofcCluster)_ofcCluster.eachLayer(m=>{if(m._ofcId===k){const q=_ofcPontos.find(x=>x.id===k);if(q){m.setIcon(_ofcIcone(q));m.setZIndexOffset(0);}}});
  _ofcListaLateral();
}
// Botão "fora do mapa": volta para a lista (lá aparecem todos, inclusive sem localização)
function _ofcSemClick(){setOficinasModo('lista');}

function _ofcListaLateral(){
  const side=document.getElementById('ofcMapSide');
  if(!side||!_ofcMapa)return;
  if(!(typeof IS_DESKTOP==='function'&&IS_DESKTOP())){side.innerHTML='';return;}
  const b=_ofcMapa.getBounds();
  const vis=_ofcPontos.filter(p=>b.contains([p._lat,p._lng])).sort((a,c)=>_ofcTitulo(a).localeCompare(_ofcTitulo(c),'pt'));
  const sem=_ofcLista().filter(o=>!_ofcCoord(o));
  side.innerHTML='<div class="pst-side-head">NA ÁREA VISÍVEL · '+vis.length+'</div>'
    +(vis.map(p=>{
      const t=OFC_TIPOS[_ofcTipos(p)[0]]||OFC_TIPOS.ofi;
      return '<button type="button" class="pst-side-it'+(p.id===_ofcSel?' sel':'')+'" onclick="_ofcSelecionar(\''+p.id+'\',true)">'
        +'<span class="pst-side-dot" style="background:'+t.dot+'"></span>'
        +'<span class="pst-side-txt"><span class="pst-side-nome">'+_ofcEsc(_ofcTitulo(p))+'</span>'
        +'<span class="pst-side-sub">'+_ofcEsc(p.cidade||'—')+' · '+_ofcTipos(p).map(k=>OFC_TIPOS[k].label).join(' + ')+'</span></span></button>';
    }).join('')||'<div class="pst-side-vazio">Nenhum local nesta parte do mapa. Afaste o zoom ou use “Ver todos”.</div>')
    +(sem.length?'<button type="button" class="pst-side-sem" onclick="_ofcSemClick()"><b>'+sem.length+(sem.length===1?' local fora do mapa':' locais fora do mapa')+'</b><span>Sem link do Maps ou aguardando leitura. Aparecem na Lista'+(_ofcIsAdmin()?' — edite para colar o link ou as coordenadas':'')+'.</span></button>':'');
}

// ─── link curto → coordenada (Cloud Function resolverLinkMaps, admin) ───
async function _ofcResolver(id,link){
  if(!id||!link||typeof _callFn!=='function'||_ofcResolvendo[id])return;
  _ofcResolvendo[id]=1;
  const tmp='oficina '+id; // chave temporária em /postosGeo (a função grava lá)
  try{
    const r=await _callFn('resolverLinkMaps')({nome:tmp,link,manual:false});
    const d=r&&r.data;
    if(!oficinas[id]||oficinas[id].link!==link)return; // mudou enquanto resolvia
    if(d&&_geoOk(d.lat,d.lng))await db.ref('oficinas/'+id).update({lat:d.lat,lng:d.lng,geoLink:link,geoFonte:'link',geoFalhou:null});
    else await db.ref('oficinas/'+id).update({geoLink:link,geoFalhou:true});
  }catch(e){
    const c=String(e&&e.code||'');
    if(/not-found|unavailable|unimplemented|permission-denied|internal/.test(c)){_ofcFnOff=true;console.warn('resolverLinkMaps indisponível:',c);}
  }finally{
    delete _ofcResolvendo[id];
    db.ref('postosGeo/'+_geoKey(tmp)).remove().catch(()=>{});
  }
}
// Admin com o mapa aberto: lê sozinho os links curtos ainda sem coordenada (2 por vez)
function _ofcAutoResolver(todos){
  if(_ofcFnOff)return;
  const fila=todos.filter(o=>o.link&&_geoLinkCurto(o.link)&&!_geoParse(o.link)&&!_ofcCoord(o)
    &&!(o.geoFalhou&&o.geoLink===o.link)&&!_ofcResolvendo[o.id]);
  if(!fila.length)return;
  let i=0;
  const prox=async()=>{while(i<fila.length&&!_ofcFnOff){const o=fila[i++];await _ofcResolver(o.id,o.link);}};
  prox();prox();
}

document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.querySelector('.ofc-form-ov'))closeOficinaForm();});
