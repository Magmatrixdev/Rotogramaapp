// ═══ EDITOR ═══
let editingRouteIndex=-1; // alias legacy (o índice ativo é editingIndex em app-state.js)

function saveDraft(){captureEditorFields();localStorage.setItem('rotograma_draft',JSON.stringify({index:editingIndex,data:editData}));}
function clearDraft(){localStorage.removeItem('rotograma_draft')}
function loadDraft(){try{const d=JSON.parse(localStorage.getItem('rotograma_draft'));if(d&&d.data&&d.data.nome)return d}catch(e){}return null}

function captureEditorFields(){
  const v=k=>document.getElementById(k)?.value;
  if(v('ed_nome')!==undefined){
    editData.nome=v('ed_nome')||editData.nome;editData.numero=v('ed_numero')||editData.numero;
    editData.regiao=v('ed_regiao')||editData.regiao;editData.estados=v('ed_estados')||editData.estados;
    editData.distancia=v('ed_distancia')||editData.distancia;editData.tempo=v('ed_tempo')||editData.tempo;
    editData.linkRota=v('ed_linkRota')||editData.linkRota;editData.observacao=v('ed_observacao')||'';editData.retorno=v('ed_retorno')||'';
    const orig=editData.paradas.find(p=>p.tipo==='origem');
    if(orig){orig.nome=v('ed_orig_nome')||orig.nome;orig.cidade=v('ed_orig_cidade')||orig.cidade;orig.detalhe=v('ed_orig_detalhe')||orig.detalhe}
    const dest=editData.paradas.find(p=>p.tipo==='destino');
    if(dest){dest.nome=v('ed_dest_nome')||dest.nome;dest.cidade=v('ed_dest_cidade')||dest.cidade;dest.km=v('ed_dest_km')||dest.km}
  }
}

function editRoute(i,copyFrom){
  isEditing=true;editingIndex=i;
  const draft=(copyFrom>=0)?null:loadDraft();
  if(copyFrom>=0&&routes[copyFrom]){editData=JSON.parse(JSON.stringify(routes[copyFrom]));editData.id='';editData.numero=_edNextNumero();document.getElementById('editorTitle').textContent='Nova Rota (cópia)';}
  else if(draft&&draft.index===i){editData=draft.data;document.getElementById('editorTitle').textContent=i>=0?'Editar Rota (rascunho)':'Nova Rota (rascunho)';}
  else if(i>=0){editData=JSON.parse(JSON.stringify(routes[i]));document.getElementById('editorTitle').textContent='Editar Rota';}
  else{editData={id:'',nome:'',estados:'',numero:_edNextNumero(),regiao:'Centro-Oeste',subtitulo:'',linkRota:'',distancia:'',tempo:'',paradas:[{ordem:0,tipo:'origem',nome:'',cidade:'',km:'0',detalhe:''},{ordem:1,tipo:'destino',nome:'',cidade:'',km:''}]};document.getElementById('editorTitle').textContent='Nova Rota';}
  _edAutoInit();_edMoreOpen={};_edTraj=null;
  {const ehRasc=editingIndex<0||!!editData.rascunho;const db_=document.getElementById('edDraftBtn'),sb=document.getElementById('edSaveBtn');
   if(db_)db_.style.display=ehRasc?'':'none';if(sb)sb.textContent=ehRasc?'Publicar rota':'Salvar Rota';}
  if(typeof hideBottomNav==='function')hideBottomNav();
  renderEditor();navPush('screenEditor');
  if(window._draftInterval)clearInterval(window._draftInterval);
  window._draftInterval=setInterval(saveDraft,3000);
}

function renderEditor(){
  const d=editData;const fs=d.paradas.filter(p=>p.tipo!=='origem'&&p.tipo!=='destino');const orig=d.paradas.find(p=>p.tipo==='origem')||{};const dest=d.paradas.find(p=>p.tipo==='destino')||{};
  let h=`<div class="editor-section"><div class="editor-section-title"><span class="bar"></span>Dados da Rota</div>
  <div class="field"><label>Nome da rota</label><input id="ed_nome" value="${esc(d.nome)}" placeholder="Preenchido pela origem e destino"></div>
  <div class="field-row"><div class="field"><label>Número</label><input id="ed_numero" value="${esc(d.numero)}" placeholder="01"></div><div class="field"><label>Região</label><select id="ed_regiao" onchange="_edAuto.regManual=true">${REGION_ORDER.map(r=>`<option${d.regiao===r?' selected':''}>${r}</option>`).join('')}</select></div></div>
  <div class="field"><label>Estados</label><input id="ed_estados" value="${esc(d.estados)}" placeholder="Preenchido pelas cidades (GO → BA → SE)"></div>
  <div class="field-row"><div class="field"><label>Distância</label><input id="ed_distancia" value="${esc(d.distancia)}" placeholder="~900 km"></div><div class="field"><label>Tempo</label><input id="ed_tempo" value="${esc(d.tempo)}" placeholder="~12h"></div></div>
  <div class="field"><label>Link rota Google Maps</label><input id="ed_linkRota" value="${esc(d.linkRota)}" placeholder="https://maps.app.goo.gl/..."></div>
  <div class="field"><label>⚠️ Observação / Alerta</label><textarea id="ed_observacao" placeholder="Ex: BR-242 com obra no km 380">${esc(d.observacao||'')}</textarea></div>
  <div class="field"><label>🔄 Informações da volta</label><input id="ed_retorno" value="${esc(d.retorno||'')}" placeholder="Ex: Na volta, abastecer no Posto XYZ"></div></div>`;
  h+=`<div class="editor-section"><div class="editor-section-title"><span class="bar"></span>Origem</div>
  <div class="field"><label>Local</label><input id="ed_orig_nome" value="${esc(orig.nome)}" placeholder="Goiânia — GO" oninput="_edAutoApply()"></div>
  <div class="field"><label>Descrição</label><input id="ed_orig_cidade" value="${esc(orig.cidade)}" placeholder="Saída da garagem"></div>
  <div class="field"><label>BRs / Rodovias</label><input id="ed_orig_detalhe" value="${esc(orig.detalhe||'')}" placeholder="BR-153 → BR-020"></div></div>`;
  h+=`<div class="editor-section"><div class="editor-section-title"><span class="bar"></span>Postos de Abastecimento</div>`;
  fs.forEach((s,si)=>{h+=renderStopEditor(s,si)});
  h+=`<button class="add-stop-btn" onclick="addStop()">＋ Adicionar Posto</button>`;
  h+=`<div class="ed-traj"><button type="button" class="ed-traj-btn" id="edTrajBtn" onclick="edCalcularTrajeto()"><i class="ti ti-route" aria-hidden="true"></i> Calcular KM e trajeto (caminhão)</button><div class="ed-traj-st" id="edTrajSt" role="status"></div><div class="ed-traj-map" id="edTrajMapa" hidden></div><div id="edTrajRes"></div></div></div>`;
  h+=`<div class="editor-section"><div class="editor-section-title"><span class="bar"></span>Destino</div>
  <div class="field"><label>Local</label><input id="ed_dest_nome" value="${esc(dest.nome)}" placeholder="Cabedelo — PB" oninput="_edAutoApply()"></div>
  <div class="field"><label>Descrição</label><input id="ed_dest_cidade" value="${esc(dest.cidade)}" placeholder="Chegada ao destino"></div>
  <div class="field"><label>KM total</label><input id="ed_dest_km" value="${esc(dest.km)}" placeholder="2.450"></div></div>`;
  h+=`<datalist id="edMarcasList">${_edMarcasConhecidas().map(m=>`<option value="${esc(m)}">`).join('')}</datalist>`;
  document.getElementById('editorContent').innerHTML=h;
  initStopDrag();
  _edTrajRestaurar();
}

function renderStopEditor(s,si){
  const hasAlt=!!s.alternativa;const a=s.alternativa||{};let mh='';
  if(s.marcas&&s.marcas.length){s.marcas.forEach((m,mi)=>{mh+=`<div class="marca-row"><div class="field" style="margin:0"><input value="${esc(m.marca)}" list="edMarcasList" oninput="editData.paradas.filter(p=>p.tipo!=='origem'&&p.tipo!=='destino')[${si}].marcas[${mi}].marca=this.value" placeholder="Marca"></div><div class="field" style="margin:0;display:flex;gap:4px"><input value="${esc(m.litros)}" oninput="editData.paradas.filter(p=>p.tipo!=='origem'&&p.tipo!=='destino')[${si}].marcas[${mi}].litros=this.value" placeholder="Litros"><button style="background:#fe2627;color:#fff;border:none;border-radius:6px;width:32px;cursor:pointer;font-size:16px" onclick="removeMarca(${si},${mi})">✕</button></div></div>`})}
  return `<div class="stop-editor" data-si="${si}"><div class="stop-editor-head"><span class="stop-drag-handle" title="Reordenar">⠿</span><span class="stop-editor-num">${si+1}º Posto</span><button class="stop-editor-del" onclick="removeStop(${si})">✕</button></div>
  <div class="field stop-ac-wrap"><label>Nome do posto</label><input id="stop_nome_${si}" value="${esc(s.nome)}" autocomplete="off" oninput="updateStop(${si},'nome',this.value);stopNameInput(${si},this.value)" onblur="setTimeout(()=>closeStopAC(${si}),200)"><div class="stop-ac-drop" id="stop_ac_${si}"></div></div>
  <div class="field"><label>Cidade — UF</label><input value="${esc(s.cidade)}" oninput="updateStop(${si},'cidade',this.value);_edAutoApply()"></div>
  <div class="field-row"><div class="field"><label>Tipo</label><select onchange="updateStop(${si},'tipo',this.value)"><option value="completa"${s.tipo==='completa'?' selected':''}>Completa</option><option value="parcial"${s.tipo==='parcial'?' selected':''}>Parcial</option></select></div><div class="field"><label>KM</label><input value="${esc(s.km)}" oninput="updateStop(${si},'km',this.value)"></div></div>
  <div class="field-row"><div class="field"><label>Litragem</label><input id="stop_lit_${si}" value="${esc(s.litragem)}" oninput="updateStop(${si},'litragem',this.value)"></div><div class="field"><label>Tipo de pagamento</label><select onchange="updateStop(${si},'cartao',this.value)"><option value="truckpag"${s.cartao==='truckpag'?' selected':''}>TruckPag</option><option value="shell"${s.cartao==='shell'?' selected':''}>Shell</option><option value="shell_expers"${s.cartao==='shell_expers'?' selected':''}>Shell Expers</option><option value="redefrota"${_edIsFrota(s.cartao)?' selected':''}>Rede Frota</option><option value="compra_antecipada"${s.cartao==='compra_antecipada'?' selected':''}>Compra Antecipada</option></select></div></div>
  ${_edLitChips(s.litragem,`_edSetLit(${si},this.dataset.v)`)}
  <div class="field"><label>Link Google Maps</label><input value="${esc(s.link||'')}" oninput="updateStop(${si},'link',this.value)"></div>
  <details class="ed-more"${_edMoreAberto(s,si)?' open':''} ontoggle="_edMoreOpen[${si}]=this.open"><summary>Mais detalhes <small>nota, marcas, alternativo, razão social</small></summary>
  <div class="field"><label>Nota / Estratégia</label><textarea oninput="updateStop(${si},'nota',this.value)">${esc(s.nota||'')}</textarea></div>
  <div class="field"><label>Razão social</label><input value="${esc(s.razaoSocial||'')}" oninput="updateStop(${si},'razaoSocial',this.value)" placeholder="Se for diferente do nome do posto"></div>
  <div class="field"><label>Vantagem</label><input value="${esc(s.vantagem||'')}" oninput="updateStop(${si},'vantagem',this.value)" placeholder="Ex: Diesel mais barato em Sergipe"></div>
  <div class="field"><label>Litragem por marca</label>${mh}<button class="add-marca-btn" onclick="addMarca(${si})">＋ Adicionar marca</button></div>
  <button class="alt-toggle" onclick="toggleAlt(${si})"><span class="red">OU</span> ${hasAlt?'Remover alternativo':'Adicionar alternativo'}</button>
  ${hasAlt?`<div class="alt-box"><div class="field stop-ac-wrap"><label>Nome</label><input id="alt_nome_${si}" value="${esc(a.nome)}" autocomplete="off" oninput="updateAlt(${si},'nome',this.value);altNameInput(${si},this.value)" onblur="setTimeout(()=>closeAltAC(${si}),200)"><div class="stop-ac-drop" id="alt_ac_${si}"></div></div><div class="field"><label>Cidade</label><input value="${esc(a.cidade)}" oninput="updateAlt(${si},'cidade',this.value)"></div><div class="field-row"><div class="field"><label>Litragem</label><input id="alt_lit_${si}" value="${esc(a.litragem)}" oninput="updateAlt(${si},'litragem',this.value)"></div><div class="field"><label>KM</label><input value="${esc(a.km)}" oninput="updateAlt(${si},'km',this.value)"></div></div>${_edLitChips(a.litragem,`_edSetAltLit(${si},this.dataset.v)`)}<div class="field"><label>Tipo de pagamento</label><select onchange="updateAlt(${si},'cartao',this.value)"><option value="truckpag"${a.cartao==='truckpag'?' selected':''}>TruckPag</option><option value="shell"${a.cartao==='shell'?' selected':''}>Shell</option><option value="shell_expers"${a.cartao==='shell_expers'?' selected':''}>Shell Expers</option><option value="redefrota"${_edIsFrota(a.cartao)?' selected':''}>Rede Frota</option><option value="compra_antecipada"${a.cartao==='compra_antecipada'?' selected':''}>Compra Antecipada</option></select></div><div class="field"><label>Link Maps</label><input value="${esc(a.link||'')}" oninput="updateAlt(${si},'link',this.value)"></div><div class="field"><label>Nota</label><input value="${esc(a.nota||'')}" oninput="updateAlt(${si},'nota',this.value)"></div></div>`:''}</details></div>`
}

function getFuelStops(){return editData.paradas.filter(p=>p.tipo!=='origem'&&p.tipo!=='destino')}
function updateStop(si,k,v){getFuelStops()[si][k]=v}
function updateAlt(si,k,v){const s=getFuelStops()[si];if(s.alternativa)s.alternativa[k]=v}
function toggleAlt(si){captureEditorFields();const s=getFuelStops()[si];if(s.alternativa)delete s.alternativa;else s.alternativa={nome:'',cidade:'',litragem:'',cartao:s.cartao,km:'',nota:'',link:''};renderEditor()}
function addMarca(si){captureEditorFields();const s=getFuelStops()[si];if(!s.marcas)s.marcas=[];s.marcas.push({marca:'',litros:''});renderEditor()}
function removeMarca(si,mi){captureEditorFields();getFuelStops()[si].marcas.splice(mi,1);renderEditor()}
function addStop(){captureEditorFields();const fs=getFuelStops();const o=fs.length?Math.max(...fs.map(s=>s.ordem))+1:1;editData.paradas.splice(editData.paradas.length-1,0,{ordem:o,tipo:'completa',nome:'',cidade:'',litragem:'Completa o tanque',cartao:'truckpag',km:'',link:''});renderEditor()}
function removeStop(si){captureEditorFields();const s=getFuelStops()[si];editData.paradas.splice(editData.paradas.indexOf(s),1);renderEditor()}

function _diffRoute(oldR,newR){
  const msgs=[];
  const oldStops=(oldR.paradas||[]).filter(p=>p.tipo!=='origem'&&p.tipo!=='destino');
  const newStops=(newR.paradas||[]).filter(p=>p.tipo!=='origem'&&p.tipo!=='destino');
  const key=p=>(p.nome||'').trim()+'|'+(p.cidade||'').trim();
  oldStops.forEach(os=>{if(!newStops.some(ns=>key(ns)===key(os)))msgs.push({type:'alert',msg:'Posto removido: '+(os.nome||os.cidade||'#'+os.ordem)});});
  newStops.forEach(ns=>{if(!oldStops.some(os=>key(os)===key(ns)))msgs.push({type:'new',msg:'Posto adicionado: '+(ns.nome||ns.cidade||'#'+ns.ordem)});});
  oldStops.forEach(os=>{
    const ns=newStops.find(s=>key(s)===key(os));if(!ns)return;
    if(['litragem','cartao','km','nota','link'].some(f=>os[f]!==ns[f]))msgs.push({type:'edit',msg:'Posto alterado: '+(os.nome||os.cidade)});
  });
  if(['nome','distancia','tempo','estados','observacao'].some(f=>oldR[f]!==newR[f]))msgs.push({type:'edit',msg:'Dados gerais da rota atualizados'});
  return msgs;
}

// ─── Drag-to-reorder postos ───
function initStopDrag(){
  if(!document.getElementById('_sdStyle')){
    const st=document.createElement('style');st.id='_sdStyle';
    st.textContent='.stop-drag-handle{display:inline-flex;align-items:center;cursor:grab;font-size:20px;color:#c8c5bf;padding:0 10px 0 0;user-select:none;touch-action:none;-webkit-touch-callout:none;line-height:1}.stop-drag-handle:active{cursor:grabbing;color:#888}.stop-editor.sd-drop-above{outline:2px solid #fe2627;outline-offset:-2px;border-radius:12px}.stop-editor.sd-drop-below{outline:2px solid #fe2627;outline-offset:-2px;border-radius:12px}.stop-editor.sd-dragging{opacity:.25}';
    document.head.appendChild(st);
  }
  const items=Array.from(document.querySelectorAll('#editorContent .stop-editor[data-si]'));
  if(items.length<2)return;
  let srcSi=-1,clone=null,offsetY=0,tgtSi=-1;

  function getItemAt(y){
    let bestSi=-1,bestDist=Infinity;
    items.forEach(it=>{
      const si=parseInt(it.dataset.si);
      if(si===srcSi)return;
      const r=it.getBoundingClientRect();
      const mid=(r.top+r.bottom)/2;
      const dist=Math.abs(y-mid);
      // aceita se y está dentro da bbox vertical do card (com margem de 8px)
      if(y>=r.top-8&&y<=r.bottom+8&&dist<bestDist){bestDist=dist;bestSi=si;}
    });
    return bestSi;
  }

  function cleanup(){
    if(clone){clone.remove();clone=null;}
    items.forEach(it=>it.classList.remove('sd-dragging','sd-drop-above','sd-drop-below'));
    srcSi=-1;tgtSi=-1;
  }

  items.forEach(item=>{
    const handle=item.querySelector('.stop-drag-handle');
    if(!handle)return;

    handle.addEventListener('pointerdown',e=>{
      e.preventDefault();
      srcSi=parseInt(item.dataset.si);
      const rect=item.getBoundingClientRect();
      offsetY=e.clientY-rect.top;
      clone=item.cloneNode(true);
      Object.assign(clone.style,{position:'fixed',left:rect.left+'px',top:rect.top+'px',
        width:rect.width+'px',opacity:'.9',zIndex:'9999',pointerEvents:'none',
        borderRadius:'12px',boxShadow:'0 8px 32px rgba(0,0,0,.28)',transform:'scale(1.02)',display:''});
      document.body.appendChild(clone);
      item.classList.add('sd-dragging');
      handle.setPointerCapture(e.pointerId);
      tgtSi=-1;
    },{passive:false});

    handle.addEventListener('pointermove',e=>{
      if(srcSi<0||!clone)return;
      e.preventDefault();
      clone.style.top=(e.clientY-offsetY)+'px';
      items.forEach(it=>it.classList.remove('sd-drop-above','sd-drop-below'));
      tgtSi=getItemAt(e.clientY);
      if(tgtSi>=0){
        const tgtItem=items.find(it=>parseInt(it.dataset.si)===tgtSi);
        if(tgtItem)tgtItem.classList.add(tgtSi>srcSi?'sd-drop-below':'sd-drop-above');
      }
    },{passive:false});

    handle.addEventListener('pointerup',()=>{
      const s=srcSi,t=tgtSi;
      cleanup();
      if(t<0||t===s)return;
      captureEditorFields();
      const fs=getFuelStops();
      const[moved]=fs.splice(s,1);
      fs.splice(t,0,moved);
      const orig=editData.paradas.find(p=>p.tipo==='origem');
      const dest=editData.paradas.find(p=>p.tipo==='destino');
      editData.paradas=[...(orig?[orig]:[]),...fs,...(dest?[dest]:[])];
      renderEditor();
    });

    handle.addEventListener('pointercancel',cleanup);
  });
}

function saveRoute(asDraft){
  try{captureEditorFields();}catch(e){console.error('[saveRoute] captureEditorFields:',e);}
  if(asDraft===true){_saveRouteNow(true);return;}
  let avisos=[];
  try{avisos=_edCheckRoute(editData);}catch(e){console.error('[saveRoute] checagem:',e);}
  if(!avisos.length){_saveRouteNow();return;}
  const ov=document.createElement('div');ov.className='confirm-overlay';
  ov.innerHTML=`<div class="confirm-box ed-check-box"><h3>Confira antes de salvar</h3><ul class="ed-check-list">${avisos.slice(0,8).map(a=>`<li>${esc(a)}</li>`).join('')}${avisos.length>8?`<li>e mais ${avisos.length-8} aviso(s)</li>`:''}</ul><div class="btns"><button style="background:#eae8e3;color:#1c1c1c" onclick="this.closest('.confirm-overlay').remove()">Corrigir</button><button style="background:#fe2627;color:#fff" onclick="this.closest('.confirm-overlay').remove();_saveRouteNow()">Salvar assim</button></div></div>`;
  document.body.appendChild(ov);
}

function _saveRouteNow(asDraft){
  try{captureEditorFields();}catch(e){console.error('[saveRoute] captureEditorFields:',e);}
  try{
    editData.subtitulo='Rota '+editData.numero;
    editData.id=(editData.nome||'rota').toLowerCase().replace(/[^a-z0-9]/g,'-').replace(/-+/g,'-')||('rota-'+Date.now());
    {const base=editData.id;let n=2;while(routes.some((r,ri)=>ri!==editingIndex&&r&&r.id===editData.id))editData.id=base+'-'+(n++);}
    let ord=1;editData.paradas.forEach(p=>{if(p.tipo!=='origem'&&p.tipo!=='destino')p.ordem=ord++;});
  }catch(e){console.error('[saveRoute] prep:',e);}
  const isNew=editingIndex<0;
  const wasDraft=!isNew&&!!(routes[editingIndex]&&routes[editingIndex].rascunho);
  if(asDraft===true)editData.rascunho=true;else delete editData.rascunho;
  let oldRoute=null;
  try{oldRoute=(!isNew&&editingIndex>=0)?JSON.parse(JSON.stringify(routes[editingIndex])):null;}catch(e){console.error('[saveRoute] oldRoute:',e);}
  if(editingIndex>=0)routes[editingIndex]=editData;else routes.push(editData);
  clearDraft();isEditing=false;if(window._draftInterval)clearInterval(window._draftInterval);
  saveToFirebase();
  try{if(!isNew&&oldRoute)_checkPostoPropagation(oldRoute,editData);}catch(e){console.error('[saveRoute] propagation:',e);}
  try{
    if(asDraft===true){showToast('📝 Rascunho salvo — só admins veem esta rota');}
    else if(isNew||wasDraft){pushNotification('new',editData.nome,'Nova rota adicionada');}
    else if(oldRoute){
      const diffs=_diffRoute(oldRoute,editData);
      if(diffs.length>0){diffs.forEach(d=>pushNotification(d.type,editData.nome,d.msg));}
      else{pushNotification('edit',editData.nome,'Rota atualizada');}
    }
  }catch(e){console.error('[saveRoute] notification:',e);}
  navPop(()=>renderAdmin());
}

function cancelEdit(){
  saveDraft();
  const ov=document.createElement('div');ov.className='confirm-overlay';
  ov.innerHTML=`<div class="confirm-box"><h3>Sair da edição?</h3><p>Seu rascunho foi salvo automaticamente.</p><div class="btns"><button style="background:#eae8e3;color:#1c1c1c" onclick="clearDraft();this.closest('.confirm-overlay').remove();navPop(()=>renderAdmin())">Descartar</button><button style="background:#fe2627;color:#fff" onclick="this.closest('.confirm-overlay').remove();navPop(()=>renderAdmin())">Manter rascunho</button></div></div>`;
  document.body.appendChild(ov);
}


// ─── Cadastro simplificado: cópia, campos automáticos, litragem em botões, checagem ───
function copyRoute(i){if(routes[i])editRoute(-1,i)}

// "Mais detalhes" do posto: aberto quando já tem conteúdo ou quando o admin abriu
let _edMoreOpen={};
function _edMoreAberto(s,si){
  if(_edMoreOpen[si]!==undefined)return _edMoreOpen[si];
  return !!(s.nota||s.razaoSocial||s.vantagem||s.alternativa||(s.marcas&&s.marcas.length));
}

function _edNextNumero(){
  const ns=routes.map(r=>parseInt(String(r&&r.numero||'').replace(/\D/g,''),10)).filter(n=>n>0);
  return String((ns.length?Math.max(...ns):0)+1).padStart(2,'0');
}
function _edIsFrota(c){return c==='redefrota'||c==='rede_frota'}

// "Goiânia — GO" → {c:'Goiânia',uf:'GO'}
function _edCityUf(t){
  const s=String(t||'').trim();if(!s)return{c:'',uf:''};
  const m=s.match(/^(.*?)\s*(?:[—–\-\/,]\s*)?\b([A-Z]{2})\s*$/);
  if(m&&m[2] in _ED_UF_REG&&m[1])return{c:m[1].replace(/\s*[—–\-\/,]\s*$/,'').trim(),uf:m[2]};
  return{c:s.split(/\s+[—–-]\s+/)[0].trim(),uf:''};
}
const _ED_UF_REG={GO:'Centro-Oeste',MT:'Centro-Oeste',MS:'Centro-Oeste',DF:'Centro-Oeste',
  BA:'Nordeste',SE:'Nordeste',AL:'Nordeste',PE:'Nordeste',PB:'Nordeste',RN:'Nordeste',CE:'Nordeste',PI:'Nordeste',MA:'Nordeste',
  SP:'Sudeste',RJ:'Sudeste',MG:'Sudeste',ES:'Sudeste',PR:'Sul',SC:'Sul',RS:'Sul',
  AC:'',AM:'',AP:'',PA:'',RO:'',RR:'',TO:''};

function _edAutoValues(soDados){
  const v=id=>{if(soDados)return null;const el=document.getElementById(id);return el?el.value:null};
  const orig=editData.paradas.find(p=>p.tipo==='origem')||{},dest=editData.paradas.find(p=>p.tipo==='destino')||{};
  const on=v('ed_orig_nome')??orig.nome,dn=v('ed_dest_nome')??dest.nome;
  const o=_edCityUf(on),d=_edCityUf(dn);
  const nome=(o.c&&d.c)?o.c+' → '+d.c:'';
  const ufs=[];const add=u=>{if(u&&ufs[ufs.length-1]!==u)ufs.push(u)};
  add(o.uf);getFuelStops().forEach(s=>add(_edCityUf(s.cidade).uf));add(d.uf);
  return{nome,estados:ufs.length>1?ufs.join(' → '):'',regiao:_ED_UF_REG[o.uf]||''};
}
// Guarda o último valor automático: o campo só é atualizado enquanto o admin não digitou outro valor nele
let _edAuto={nome:'',estados:'',regManual:false};
function _edAutoInit(){
  const a=_edAutoValues(true);
  _edAuto={nome:a.nome,estados:a.estados,regManual:editingIndex>=0};
  if(!editData.nome&&a.nome)editData.nome=a.nome;
  if(!editData.estados&&a.estados)editData.estados=a.estados;
}
function _edAutoApply(){
  const a=_edAutoValues();
  [['ed_nome','nome'],['ed_estados','estados']].forEach(([id,k])=>{
    const el=document.getElementById(id);if(!el)return;
    if((!el.value||el.value===_edAuto[k])&&a[k]){el.value=a[k];editData[k]=a[k];}
    _edAuto[k]=a[k];
  });
  const reg=document.getElementById('ed_regiao');
  if(reg&&!_edAuto.regManual&&a.regiao&&REGION_ORDER.includes(a.regiao)){reg.value=a.regiao;editData.regiao=a.regiao;}
}

// Litragem em botões: "Completa o tanque" + as litragens mais usadas nas rotas
function _edLitOpcoes(){
  const ct={};
  routes.forEach(r=>(r&&r.paradas||[]).forEach(p=>{[p,p.alternativa].forEach(o=>{const l=String(o&&o.litragem||'').trim();if(l)ct[l]=(ct[l]||0)+1;});}));
  const top=Object.entries(ct).sort((a,b)=>b[1]-a[1]).map(x=>x[0]).filter(l=>l.length<=30);
  return['Completa o tanque',...top.filter(l=>l!=='Completa o tanque')].slice(0,6);
}
function _edLitChips(atual,onclk){
  return `<div class="ed-lit-chips">${_edLitOpcoes().map(l=>`<button type="button" class="ed-lit-chip${String(atual||'').trim()===l?' on':''}" data-v="${esc(l)}" onclick="${onclk}">${esc(l)}</button>`).join('')}</div>`;
}
function _edSetLit(si,v){updateStop(si,'litragem',v);const el=document.getElementById('stop_lit_'+si);if(el){el.value=v;_edMarkChips(el,v);}}
function _edSetAltLit(si,v){updateAlt(si,'litragem',v);const el=document.getElementById('alt_lit_'+si);if(el){el.value=v;_edMarkChips(el,v);}}
function _edMarkChips(inp,v){
  const box=inp.closest('.stop-editor,.alt-box');if(!box)return;
  const own=inp.closest('.alt-box')?box.querySelectorAll('.ed-lit-chip'):[...box.querySelectorAll('.ed-lit-chip')].filter(b=>!b.closest('.alt-box'));
  own.forEach(b=>b.classList.toggle('on',b.dataset.v===v));
}
function _edMarcasConhecidas(){
  const set=new Set();
  routes.forEach(r=>(r&&r.paradas||[]).forEach(p=>(p.marcas||[]).forEach(m=>{const t=String(m&&m.marca||'').trim();if(t)set.add(t);})));
  return[...set].sort((a,b)=>a.localeCompare(b,'pt'));
}

// Checagem antes de salvar: devolve a lista de avisos (vazia = tudo certo)
function _edCheckRoute(d){
  const av=[];
  const orig=d.paradas.find(p=>p.tipo==='origem')||{},dest=d.paradas.find(p=>p.tipo==='destino')||{};
  if(!String(d.nome||'').trim())av.push('A rota está sem nome.');
  if(!String(orig.nome||'').trim())av.push('Origem sem local.');
  if(!String(dest.nome||'').trim())av.push('Destino sem local.');
  const fs=d.paradas.filter(p=>p.tipo!=='origem'&&p.tipo!=='destino');
  if(!fs.length)av.push('Nenhum posto de abastecimento.');
  const km=x=>{const n=parseFloat(String(x||'').replace(/\./g,'').replace(',','.').replace(/[^\d.]/g,''));return isFinite(n)?n:null};
  let ult=null;
  fs.forEach((s,i)=>{
    const n=(i+1)+'º posto'+(s.nome?' ('+s.nome+')':'');
    if(!String(s.nome||'').trim())av.push((i+1)+'º posto sem nome.');
    if(!String(s.link||'').trim())av.push(n+': sem link do Google Maps.');
    if(!String(s.litragem||'').trim())av.push(n+': sem litragem.');
    if(!String(s.km||'').trim())av.push(n+': sem KM.');
    const k=km(s.km);
    if(k!==null&&ult!==null&&k<ult)av.push(n+': KM '+s.km+' menor que o do posto anterior.');
    if(k!==null)ult=k;
    if(s.alternativa){
      if(!String(s.alternativa.nome||'').trim())av.push(n+': alternativo sem nome.');
      else if(!String(s.alternativa.link||'').trim())av.push(n+': alternativo sem link do Google Maps.');
    }
  });
  const kd=km(dest.km);
  if(kd!==null&&ult!==null&&kd<ult)av.push('KM total do destino menor que o KM do último posto.');
  return av;
}

// ─── KM e trajeto automáticos (Cloud Function calcularTrajeto → OpenRouteService, perfil caminhão) ───
// O trajeto aparece só aqui no editor (não é salvo na rota). Os KM entram nos campos só quando o admin confirma.
let _edTraj=null,_edTrajMapaObj=null;
function _edTrajAssin(){
  const orig=editData.paradas.find(p=>p.tipo==='origem')||{},dest=editData.paradas.find(p=>p.tipo==='destino')||{};
  return JSON.stringify([orig.nome,dest.nome,...getFuelStops().map(s=>[s.nome,s.link])]);
}
function _edTrajSt(msg,erro){const el=document.getElementById('edTrajSt');if(el){el.textContent=msg||'';el.classList.toggle('err',!!erro);}}
function _edFmtKm(m){return Math.round(m/1000).toLocaleString('pt-BR')}
function _edFmtTempo(s){const h=s/3600;return h<1?'~'+Math.max(1,Math.round(s/60))+'min':'~'+Math.round(h)+'h'}

async function edCalcularTrajeto(){
  captureEditorFields();
  const btn=document.getElementById('edTrajBtn');
  const orig=editData.paradas.find(p=>p.tipo==='origem')||{},dest=editData.paradas.find(p=>p.tipo==='destino')||{};
  const fs=getFuelStops();
  if(!String(orig.nome||'').trim()||!String(dest.nome||'').trim()){_edTrajSt('Preencha a origem e o destino (cidade — UF) primeiro.',true);return;}
  if(typeof _callFn!=='function'){_edTrajSt('Sem conexão com o servidor.',true);return;}
  if(btn)btn.disabled=true;
  try{
    _edTrajSt('Buscando a localização dos postos…');
    if(typeof db!=='undefined'&&db&&typeof _postosGeo!=='undefined'){
      try{const snap=await db.ref('postosGeo').once('value');_postosGeo=snap.val()||{};}catch(e){console.warn('[trajeto] postosGeo:',e&&e.code);}
    }
    const pontos=[{texto:String(orig.nome).trim()}],sem=[];
    for(let i=0;i<fs.length;i++){
      const s=fs[i];
      let c=(typeof _pstCoord==='function')?_pstCoord({nome:s.nome,link:s.link}):null;
      if(!c&&s.link&&typeof _geoLinkCurto==='function'&&_geoLinkCurto(s.link)){
        try{const r=await _pstResolverLink(s.nome,s.link,false);if(r&&_geoOk(r.lat,r.lng))c={lat:r.lat,lng:r.lng};}catch(e){console.warn('[trajeto] link:',e&&e.code);}
      }
      if(c)pontos.push({lat:c.lat,lng:c.lng});
      else sem.push((i+1)+'º '+(s.nome||'posto'));
    }
    if(sem.length){_edTrajSt('Sem localização: '+sem.join(', ')+'. Confira o link do Google Maps desses postos.',true);return;}
    pontos.push({texto:String(dest.nome).trim()});
    _edTrajSt('Calculando o trajeto de caminhão…');
    const r=await _callFn('calcularTrajeto')({pontos});
    const d=r&&r.data;
    if(!d||!Array.isArray(d.segmentos)||d.segmentos.length!==pontos.length-1)throw new Error('Resposta inesperada do servidor.');
    let acc=0;const kms=fs.map((s,i)=>{acc+=d.segmentos[i].m;return acc;});
    _edTraj={assin:_edTrajAssin(),pontos:d.pontos,linha:d.linha||[],kms,total:d.total};
    _edTrajSt('');
    _edTrajRestaurar();
  }catch(e){
    const c=String(e&&e.code||'');
    let msg=(e&&e.message)||'Erro ao calcular.';
    if(/not-found/.test(c)&&!/cidade/.test(msg))msg='O cálculo de trajeto ainda não está publicado no servidor.';
    if(/permission-denied/.test(c))msg='Só o admin pode calcular o trajeto.';
    if(/internal|unimplemented/.test(c)&&/^internal$/i.test(msg))msg='O cálculo de trajeto ainda não está publicado no servidor.';
    _edTrajSt(msg,true);console.warn('[trajeto]',c,e);
  }finally{if(btn)btn.disabled=false;}
}

function _edTrajRestaurar(){
  const res=document.getElementById('edTrajRes'),mapEl=document.getElementById('edTrajMapa');
  if(_edTrajMapaObj){try{_edTrajMapaObj.remove();}catch(e){}_edTrajMapaObj=null;}
  if(!res||!mapEl)return;
  if(!_edTraj){res.innerHTML='';mapEl.hidden=true;return;}
  if(_edTraj.assin!==_edTrajAssin()){
    _edTraj=null;res.innerHTML='';mapEl.hidden=true;
    _edTrajSt('Os postos mudaram: calcule de novo para atualizar os KM.');return;
  }
  const fs=getFuelStops(),dest=editData.paradas.find(p=>p.tipo==='destino')||{};
  const linhas=fs.map((s,i)=>`<li><span>${i+1}º ${esc(s.nome||'Posto')}</span><b>KM ${_edFmtKm(_edTraj.kms[i])}</b>${s.km?`<small>atual ${esc(s.km)}</small>`:''}</li>`).join('')
    +`<li class="fim"><span>Chegada: ${esc(dest.nome||'destino')}</span><b>KM ${_edFmtKm(_edTraj.total.m)}</b>${dest.km?`<small>atual ${esc(dest.km)}</small>`:''}</li>`;
  res.innerHTML=`<div class="ed-traj-res"><div class="ed-traj-tot"><b>${_edFmtKm(_edTraj.total.m)} km</b> · ${_edFmtTempo(_edTraj.total.s)} de direção (estimativa para caminhão)</div><ul>${linhas}</ul><button type="button" class="ed-traj-apl" onclick="edAplicarTrajeto()">Usar estes KM, distância e tempo</button><div class="ed-traj-obs">Confira a linha no mapa: o caminho é o sugerido para caminhão e pode diferir do que vocês usam.</div></div>`;
  mapEl.hidden=false;
  if(typeof _pstCarregarLeaflet!=='function')return;
  _pstCarregarLeaflet().then(()=>{
    if(!_edTraj||!document.body.contains(mapEl)||_edTrajMapaObj)return;
    const m=L.map(mapEl,{zoomControl:true,attributionControl:true,minZoom:3,maxZoom:18});
    m.attributionControl.setPrefix(false);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',{maxZoom:18,attribution:'&copy; Esri, OpenStreetMap'}).addTo(m);
    const linha=L.polyline(_edTraj.linha,{color:'#fe2627',weight:4,opacity:.9}).addTo(m);
    const nomes=[(editData.paradas.find(p=>p.tipo==='origem')||{}).nome||'Origem',...fs.map((s,i)=>(i+1)+'º '+(s.nome||'Posto')),dest.nome||'Destino'];
    (_edTraj.pontos||[]).forEach((p,i)=>{
      const ponta=i===0||i===_edTraj.pontos.length-1;
      L.circleMarker([p.lat,p.lng],{radius:ponta?7:6,color:'#fff',weight:2,fillColor:ponta?'#1c1c1c':'#fe2627',fillOpacity:1}).addTo(m).bindTooltip(esc(nomes[i]||''));
    });
    _edTrajMapaObj=m;
    setTimeout(()=>{m.invalidateSize();m.fitBounds(linha.getBounds().pad(0.08));},50);
  }).catch(e=>{console.warn('[trajeto] mapa:',e);mapEl.hidden=true;});
}

function edAplicarTrajeto(){
  if(!_edTraj)return;
  captureEditorFields();
  const fs=getFuelStops(),dest=editData.paradas.find(p=>p.tipo==='destino');
  fs.forEach((s,i)=>{s.km=_edFmtKm(_edTraj.kms[i]);});
  if(dest)dest.km=_edFmtKm(_edTraj.total.m);
  editData.distancia='~'+_edFmtKm(_edTraj.total.m)+' km';
  editData.tempo=_edFmtTempo(_edTraj.total.s);
  renderEditor();
  showToast('✅ KM, distância e tempo preenchidos — confira antes de salvar');
}

// ─── Autocomplete de postos ───
let _currentACSuggestions={};

function getAllKnownPostos(){
  const map={};
  routes.forEach(rota=>{
    (rota.paradas||[]).forEach(p=>{
      if(p.tipo==='origem'||p.tipo==='destino')return;
      const k=(p.nome||'').trim()+'|'+(p.cidade||'').trim();
      if(!map[k]&&p.nome)map[k]={nome:p.nome,cidade:p.cidade||'',cartao:p.cartao||'truckpag',link:p.link||'',razaoSocial:p.razaoSocial||''};
      else if(map[k]&&!map[k].razaoSocial&&p.razaoSocial)map[k].razaoSocial=p.razaoSocial;
    });
  });
  Object.values(typeof postosAvulsos!=='undefined'?postosAvulsos:{}).forEach(p=>{
    const k=(p.nome||'').trim()+'|'+(p.cidade||'').trim();
    if(!map[k]&&p.nome)map[k]={nome:p.nome,cidade:p.cidade||'',cartao:p.cartao||'truckpag',link:p.link||''};
  });
  return Object.values(map).sort((a,b)=>(a.nome||'').localeCompare(b.nome||'','pt'));
}

function stopNameInput(si,val){
  const drop=document.getElementById('stop_ac_'+si);
  if(!drop)return;
  const q=(val||'').trim().toLowerCase();
  if(q.length<2){drop.innerHTML='';drop.style.display='none';return;}
  const results=getAllKnownPostos().filter(p=>(p.nome||'').toLowerCase().includes(q)).slice(0,8);
  if(!results.length){drop.innerHTML='';drop.style.display='none';return;}
  _currentACSuggestions[si]=results;
  drop.innerHTML=results.map((p,i)=>`<div class="stop-ac-item" onmousedown="selectPostoSuggestion(${si},${i})"><div class="stop-ac-nome">${esc(p.nome)}</div><div class="stop-ac-cidade">${esc(p.cidade)}</div></div>`).join('');
  drop.style.display='block';
}

function closeStopAC(si){
  const drop=document.getElementById('stop_ac_'+si);
  if(drop){drop.innerHTML='';drop.style.display='none';}
}

function selectPostoSuggestion(si,idx){
  const posto=(_currentACSuggestions[si]||[])[idx];
  if(!posto)return;
  const fs=getFuelStops();
  if(!fs[si])return;
  fs[si].nome=posto.nome;
  fs[si].cidade=posto.cidade;
  fs[si].cartao=posto.cartao;
  fs[si].link=posto.link||'';
  if(posto.razaoSocial&&!fs[si].razaoSocial)fs[si].razaoSocial=posto.razaoSocial;
  renderEditor();
  setTimeout(()=>{
    const inp=document.getElementById('stop_nome_'+si);
    if(inp){inp.focus();inp.setSelectionRange(inp.value.length,inp.value.length);}
  },50);
}

function altNameInput(si,val){
  const drop=document.getElementById('alt_ac_'+si);
  if(!drop)return;
  const q=(val||'').trim().toLowerCase();
  if(q.length<2){drop.innerHTML='';drop.style.display='none';return;}
  const results=getAllKnownPostos().filter(p=>(p.nome||'').toLowerCase().includes(q)).slice(0,8);
  if(!results.length){drop.innerHTML='';drop.style.display='none';return;}
  _currentACSuggestions['a'+si]=results;
  drop.innerHTML=results.map((p,i)=>`<div class="stop-ac-item" onmousedown="selectAltSuggestion(${si},${i})"><div class="stop-ac-nome">${esc(p.nome)}</div><div class="stop-ac-cidade">${esc(p.cidade)}</div></div>`).join('');
  drop.style.display='block';
}

function closeAltAC(si){
  const drop=document.getElementById('alt_ac_'+si);
  if(drop){drop.innerHTML='';drop.style.display='none';}
}

function selectAltSuggestion(si,idx){
  const posto=(_currentACSuggestions['a'+si]||[])[idx];
  if(!posto)return;
  const fs=getFuelStops();
  if(!fs[si]||!fs[si].alternativa)return;
  fs[si].alternativa.nome=posto.nome;
  fs[si].alternativa.cidade=posto.cidade;
  fs[si].alternativa.cartao=posto.cartao;
  fs[si].alternativa.link=posto.link||'';
  renderEditor();
  setTimeout(()=>{
    const inp=document.getElementById('alt_nome_'+si);
    if(inp){inp.focus();inp.setSelectionRange(inp.value.length,inp.value.length);}
  },50);
}

// ─── Propagação de alterações entre rotas ───
let _pendingPropagation=null;

function _checkPostoPropagation(oldRoute,newRoute){
  const oldStops=(oldRoute.paradas||[]).filter(p=>p.tipo!=='origem'&&p.tipo!=='destino');
  const newStops=(newRoute.paradas||[]).filter(p=>p.tipo!=='origem'&&p.tipo!=='destino');
  const changed=[];
  newStops.forEach(ns=>{
    const key=(ns.nome||'').trim()+'|'+(ns.cidade||'').trim();
    if(!key.replace('|','').trim())return;
    const os=oldStops.find(s=>((s.nome||'').trim()+'|'+(s.cidade||'').trim())===key);
    if(os&&(os.cartao!==ns.cartao||os.link!==ns.link))changed.push({key,cartao:ns.cartao,link:ns.link||''});
  });
  if(!changed.length)return;
  const affected=new Set();
  routes.forEach((r,ri)=>{
    if(ri===editingIndex)return;
    (r.paradas||[]).forEach(p=>{
      if(p.tipo==='origem'||p.tipo==='destino')return;
      const pk=(p.nome||'').trim()+'|'+(p.cidade||'').trim();
      if(changed.some(c=>c.key===pk))affected.add(ri);
    });
  });
  if(!affected.size)return;
  _pendingPropagation={changed,affectedIdxs:[...affected]};
  const ov=document.createElement('div');ov.className='confirm-overlay';
  ov.innerHTML=`<div class="confirm-box"><h3>Propagar alterações?</h3><p>${changed.length} posto(s) com dados atualizados aparecem em <strong>${affected.size} outra(s) rota(s)</strong>. Deseja atualizar cartão e link nessas rotas também?</p><div class="btns"><button style="background:#eae8e3;color:#1c1c1c;flex:1;padding:12px;border-radius:10px;border:none;font-weight:700;cursor:pointer" onclick="this.closest('.confirm-overlay').remove()">Não</button><button style="background:#1c1c1c;color:#fff;flex:1;padding:12px;border-radius:10px;border:none;font-weight:700;cursor:pointer" onclick="applyPropagation();this.closest('.confirm-overlay').remove()">Atualizar tudo</button></div></div>`;
  document.body.appendChild(ov);
}

function applyPropagation(){
  if(!_pendingPropagation)return;
  const{changed,affectedIdxs}=_pendingPropagation;
  _pendingPropagation=null;
  affectedIdxs.forEach(ri=>{
    (routes[ri].paradas||[]).forEach(p=>{
      if(p.tipo==='origem'||p.tipo==='destino')return;
      const pk=(p.nome||'').trim()+'|'+(p.cidade||'').trim();
      const upd=changed.find(c=>c.key===pk);
      if(upd){p.cartao=upd.cartao;p.link=upd.link;}
    });
  });
  saveToFirebase();
  showToast('✅ '+affectedIdxs.length+' rota(s) atualizada(s) com os novos dados dos postos');
}




