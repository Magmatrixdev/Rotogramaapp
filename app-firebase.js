// ═══ FIREBASE INIT ═══
function initFirebase(){
  _loadNotifsFromLocal();renderNotifBadge();
  try{
    firebase.initializeApp(FIREBASE_CONFIG);
    db=firebase.database();
    if(firebase.storage)storage=firebase.storage();
    // Persistência LOCAL explícita: mantém a sessão após recarregar a página
    try{firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(()=>{});}catch(e){}

    // ═══ AUTH STATE ═══
    firebase.auth().onAuthStateChanged(async function(user){
      if(!USE_NEW_AUTH){
        // Legado: derruba qualquer sessão Firebase Auth que não seja do admin
        if(user&&!adminMode){firebase.auth().signOut().catch(()=>{});}
        _attachDataListeners(adminMode);
        return;
      }
      // ── USE_NEW_AUTH = true ────────────────────────────────────────────
      if(!user){
        // Sessão encerrada — limpa motorista; admin gerencia próprio estado
        _detachDataListeners();
        if(typeof _perfisUnwatch==='function')_perfisUnwatch();
        if(!adminMode){
          currentDriver=null;
          if(typeof _authDeactivate==='function')_authDeactivate();
          // Sem usuário: garante a tela de login (corrige o modo "home otimista")
          if(_navStack.length&&_navStack[_navStack.length-1]!=='screenDriverLogin'){navReset('screenDriverLogin');}
        }
        return;
      }
      // Sessão restaurada após refresh: se passou de 30 min de inatividade, encerra
      if(typeof _authIsIdle==='function'&&_authIsIdle()){
        if(typeof _authDeactivate==='function')_authDeactivate();
        currentDriver=null;adminMode=false;
        firebase.auth().signOut().catch(()=>{});
        navReset('screenDriverLogin');
        if(typeof showToast==='function')showToast('Sessão expirada por inatividade. Faça login novamente.','#c2410c');
        return;
      }
      // Verifica claim admin com o token em cache (sem ida ao servidor). Só força a
      // renovação se o app espera admin e o claim não veio — antes o refresh forçado
      // atrasava a ligação dos listeners de rotas/informativos em toda abertura.
      let tok=await user.getIdTokenResult().catch(()=>null);
      if(!tok?.claims?.admin&&adminMode){tok=await user.getIdTokenResult(true).catch(()=>tok);}
      if(tok?.claims?.admin){
        adminMode=true; // já setado em doAdminLogin, mas garante aqui
        if(typeof _perfisWatchSelf==='function')_perfisWatchSelf(user.uid);
        // Serviços pode ter sido desenhada antes do modo admin ligar (sem lápis) — redesenha
        if(typeof _ofcVisivel==='function'&&_ofcVisivel()&&typeof renderOficinas==='function')renderOficinas();
        if(typeof _restoreDesktopIfNeeded==='function')_restoreDesktopIfNeeded();
        _attachDataListeners(true);
        if(typeof _authActivate==='function')_authActivate();
        if(typeof initPushMessaging==='function')initPushMessaging();
        // Após refresh o admin cai na tela de login — leva para a home para não ficar preso
        if(!_navStack.length||_navStack[_navStack.length-1]==='screenDriverLogin'){showHome();}
        // Restaura a tela Admin se era onde ele estava antes do refresh (não cair no modo comum)
        if(localStorage.getItem('last_screen')==='screenAdmin'&&_navStack[_navStack.length-1]!=='screenAdmin'){
          if(typeof showAdmin==='function')showAdmin();
        }
        return;
      }
      // ── Motorista autenticado via custom token ─────────────────────────
      currentDriver={uid:user.uid,nome:user.displayName||''};
      _attachDataListeners(false);
      if(typeof _perfisWatchSelf==='function')_perfisWatchSelf(user.uid);
      // Motorista promovido a admin (aba Perfis) com a sessão já aberta: o token em cache
      // ainda não tem o claim admin. Renova em segundo plano (não atrasa os listeners) e,
      // se virou admin, recarrega — não depende só do aviso em /perfisRev.
      user.getIdTokenResult(true).then(t=>{
        if(!t?.claims?.admin||firebase.auth().currentUser?.uid!==user.uid)return;
        if(typeof showToast==='function')showToast('Você recebeu acesso de Admin. Atualizando…','#3a3a3f');
        setTimeout(()=>location.reload(),1200);
      }).catch(()=>{});
      if(typeof _authActivate==='function')_authActivate();
      if(db){
        // Ouve apenas o próprio nó — não acessa a coleção inteira
        db.ref('motoristas/'+user.uid).on('value',snap=>{
          const d=snap.val();
          if(d)currentDriver={uid:user.uid,...d};
        });
      }
      // Registra o aparelho no FCM para receber push com o app fechado
      if(typeof initPushMessaging==='function')initPushMessaging();
      // Navega para home se ainda estiver na tela de login
      if(!_navStack.length||_navStack[_navStack.length-1]==='screenDriverLogin'){showHome();}
    });

    // ═══ VERIFICAÇÃO DE VERSÃO (força update em iOS e todos os devices) ═══
    db.ref('config/appVersion').once('value').then(snap=>{
      const remoteVersion=snap.val();
      if(remoteVersion===null||remoteVersion<APP_VERSION){
        // Só escreve se autenticado — regras exigem auth para escrever /config
        const u=firebase.auth().currentUser;
        if(u){db.ref('config/appVersion').set(APP_VERSION).catch(()=>{});}
      } else if(remoteVersion>APP_VERSION){
        console.log('🔄 Nova versão detectada:',remoteVersion,'> local:',APP_VERSION);
        _forceCleanReload();
      }
    }).catch(()=>{});

    // Listener em tempo real: se admin mudar a versão, todos os apps abertos atualizam
    db.ref('config/appVersion').on('value',snap=>{
      const v=snap.val();
      if(v&&v>APP_VERSION){
        console.log('🔄 Update ao vivo:',v);
        _forceCleanReload();
      }
    });

    // Listeners que exigem auth são ligados em _attachDataListeners(), chamado
    // pelo onAuthStateChanged depois do login. Antes disso, mostra o cache local.
    if(!firebase.auth().currentUser){loadLocal();setSyncStatus('off','Aguardando login');}

  }catch(e){setSyncStatus('err','Erro Firebase');loadLocal();}
}

function saveToFirebase(){if(db&&firebaseReady){db.ref('rotogramas').set(routes).then(()=>setSyncStatus('on','Salvo e sincronizado')).catch(()=>setSyncStatus('err','Erro ao salvar'))}else{localStorage.setItem('rotogramas_data',JSON.stringify(routes))}}

function loadLocal(){const c=localStorage.getItem('rotogramas_cache'),m=localStorage.getItem('rotogramas_data'),s=c||m;if(s){try{routes=JSON.parse(s);renderHome();return}catch(e){}}routes=JSON.parse(JSON.stringify(DEFAULTS));renderHome();}

function setSyncStatus(t,txt){const el=document.getElementById('syncBar');if(!el)return;el.className='sync-bar'+(t==='on'?' on':t==='off'?' off':' err');el.textContent=txt;if(IS_DESKTOP())setTimeout(dUpdateTopbar,50);}

// ═══ LISTENERS DE DADOS (exigem login) ═══
// Ligados só depois do onAuthStateChanged confirmar o usuário. Antes, as rules
// (auth !== null) recusavam a leitura e o RTDB cancelava o listener para sempre —
// por isso no 1º login aparecia "Erro Firebase — dados locais" até reabrir o app.
let _dataListenersOn=false,_dataListenersAdmin=false,_notifReadUid=null;
const _DATA_PATHS=['rotogramas','motoristas','postos','informativos','notifications'];
function _detachDataListeners(){
  if(!db)return;
  _DATA_PATHS.forEach(p=>{try{db.ref(p).off();}catch(e){}});
  try{db.ref('notifications').limitToLast(30).off();}catch(e){}
  if(_notifReadUid){try{db.ref('notifRead/'+_notifReadUid).off();}catch(e){}_notifReadUid=null;}
  if(typeof _resetRemoteRead==='function')_resetRemoteRead();
  if(typeof simDetachListeners==='function')simDetachListeners();
  _dataListenersOn=false;_dataListenersAdmin=false;
}
function _attachDataListeners(isAdmin){
  if(!db)return;
  isAdmin=!!isAdmin;
  if(_dataListenersOn&&_dataListenersAdmin===isAdmin)return;
  _detachDataListeners();
  _dataListenersOn=true;_dataListenersAdmin=isAdmin;
  setSyncStatus('off','Sincronizando...');
    db.ref('rotogramas').on('value',snap=>{
      const data=snap.val();
      if(data&&Array.isArray(data)){routes=data;firebaseReady=true;localStorage.setItem('rotogramas_cache',JSON.stringify(routes));setSyncStatus('on','Sincronizado');if(!isEditing)renderHome();if(typeof renderPostosList==='function'&&document.getElementById('screenPostos')?.classList.contains('active'))renderPostosList();_handleDeepLink();if(typeof _restoreDesktopIfNeeded==='function')_restoreDesktopIfNeeded();if(typeof simOnData==='function')simOnData();}
      else if(!data&&firebase.auth().currentUser){db.ref('rotogramas').set(DEFAULTS).then(()=>{routes=DEFAULTS;firebaseReady=true;setSyncStatus('on','Sincronizado');renderHome()}).catch(()=>{})}
    },err=>{console.warn('rotogramas listener err:',err);setSyncStatus('err','Erro Firebase — dados locais');loadLocal();_dataListenersOn=false;});

    if(isAdmin){
    db.ref('motoristas').on('value',snap=>{
      // USE_NEW_AUTH: motoristas não-admin não têm acesso à coleção inteira
      if(USE_NEW_AUTH&&!adminMode)return;
      const fbData=snap.val()||{};
      const localPending=JSON.parse(localStorage.getItem('drivers_local')||'{}');
      drivers={...fbData};
      Object.values(localPending).forEach(d=>{if(!fbData[d.id]){db.ref('motoristas/'+d.id).set(d).then(()=>{const lp=JSON.parse(localStorage.getItem('drivers_local')||'{}');delete lp[d.id];localStorage.setItem('drivers_local',JSON.stringify(lp));}).catch(()=>{});}else{const lp=JSON.parse(localStorage.getItem('drivers_local')||'{}');delete lp[d.id];localStorage.setItem('drivers_local',JSON.stringify(lp));}});
      drivers={...fbData,...localPending};
      Object.keys(drivers).forEach(k=>{const dr=drivers[k];if(dr&&typeof dr==='object'&&!dr.id)dr.id=k;});
      if(adminMode)renderDriverManager();
    });
    // Simulação (só admin): preços dos postos e placas
    if(typeof simAttachListeners==='function')simAttachListeners();

    }
    db.ref('postos').on('value',snap=>{postosAvulsos=snap.val()||{};if(typeof renderPostosList==='function'&&(typeof _postosVisivel!=='function'||_postosVisivel()))renderPostosList();if(adminMode&&typeof renderAdminPostoCards==='function'&&document.getElementById('adminTabPostos')?.classList.contains('active'))renderAdminPostoCards();if(typeof _aprOnData==='function')_aprOnData();});
    db.ref('informativos').on('value',snap=>{informativos=snap.val()||{};if(typeof renderInformativos==='function')renderInformativos();if(typeof renderHomeInf==='function')renderHomeInf();});

    // ═══ NOTIFICATIONS LISTENER ═══
    const _notifListenerStart=Date.now();
    db.ref('notifications').limitToLast(30).on('value',snap=>{
      const d=snap.val();
      const fbNotifs=d?Object.entries(d).map(([k,v])=>({id:k,type:v.tipo??v.type,route:v.titulo??v.route,msg:v.mensagem??v.msg,ts:v.ts})).sort((a,b)=>(b.ts||0)-(a.ts||0)):[];
      // IDs já conhecidos antes de mesclar (para detectar entradas realmente novas)
      const prevIds=new Set(notifications.filter(n=>!n._local).map(n=>n.id));
      const localOnly=notifications.filter(n=>n._local&&!fbNotifs.some(fb=>Math.abs((fb.ts||0)-(n.ts||0))<5000));
      notifications=[...localOnly,...fbNotifs].sort((a,b)=>(b.ts||0)-(a.ts||0));
      _syncNotifsToLocal();renderNotifBadge();
      if(notifPanelOpen)renderNotifList();
      // Mostrar notificação nativa para itens novos e recentes (criados após o listener iniciar)
      if(typeof _maybeShowNative==='function'){
        fbNotifs.forEach(n=>{
          if(!prevIds.has(n.id)&&(n.ts||0)>_notifListenerStart)_maybeShowNative(n);
        });
      }
    },err=>{console.warn('Notif listener err:',err);});

    // ═══ LIDAS DO USUÁRIO (persistem entre logins/aparelhos) ═══
    const _nu=firebase.auth().currentUser;
    if(_nu){
      _notifReadUid=_nu.uid;
      db.ref('notifRead/'+_nu.uid).on('value',snap=>{
        if(typeof _onRemoteRead==='function')_onRemoteRead(snap.val()||{});
      },err=>{console.warn('notifRead listener err:',err);});
    }

}
