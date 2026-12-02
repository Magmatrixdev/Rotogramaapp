# Rotogramaapp — instruções para o Claude

App (PWA) de rotogramas, postos e motoristas da Rodoviário Confiança.
Dono e desenvolvedor: Pedro. Responder sempre em português do Brasil.

## Como trabalhar com o Pedro

- Antes de mudar qualquer coisa, explicar: quais arquivos vão mudar, por quê e qual a solução.
- Mudança visual (tela nova ou redesenho): fazer mockup para aprovação antes de implementar.
- Edição cirúrgica: trocar só o trecho necessário, nunca reescrever o arquivo inteiro.
- Ao terminar: commitar, subir para o GitHub e dizer o que o Pedro precisa testar.
- Avisar quando a conversa estiver ficando grande e sugerir abrir uma nova.

## Stack

- HTML/CSS/JS puro (sem framework, sem build no front). Arquivos `app-*.js` + `app.css` + `index.html`.
- Firebase: Realtime Database, Auth, Storage, Cloud Functions (TypeScript em `functions/src/`).
- Projeto Firebase: `rotogramas-confianca`. Região das functions: `us-central1`.
- Hospedagem: GitHub Pages em `magmatrixdev.github.io/Rotogramaapp`, servido do branch `main`.
- Mapas: Leaflet + markercluster + fundo vetorial OpenFreeMap (maplibre), carregados sob demanda.

## Git — regras

- O branch local é `master`; o Pages serve do `main`. Subir SEMPRE com:
  `git push origin master:main`
  (`git push origin master` cria um branch errado; se acontecer: `git push origin --delete master`.)
- Antes de editar: `git fetch origin main` e conferir se o `master` está atrás. Se só estiver atrás: `git merge --ff-only FETCH_HEAD`. Não usar `git reset --hard`.
- Nunca commitar `serviceAccountKey.json`, `service-account*.json`, `backup-fotos/` (já estão no `.gitignore`; o GitHub bloqueia o push com chave).
- Não ler, imprimir nem alterar o token embutido na URL do `origin`.

## Versão e cache — obrigatório a cada mudança

- Todo JS alterado: aumentar `APP_VERSION` em `app-config.js` (força o reload em todos os aparelhos)
  e aumentar o `?v=N` daquele script no `index.html`.
- Todo CSS alterado: aumentar o `?v=N` do `<link>` correspondente no `index.html`.
- Arquivo JS/CSS novo: incluir no `index.html` com `?v=` igual ao `APP_VERSION` novo.
- O Service Worker (`sw.js`) serve JS/CSS com `?v=` do cache: sem o bump, o aparelho fica na versão velha.
- O SW não pode interceptar requisições de outros domínios (`if(url.origin !== self.location.origin) return`).
- Conferir o `APP_VERSION` real no arquivo antes de dar o bump.

## Validar antes de commitar

- JS: `node --check arquivo.js`.
- Functions: `cd functions && npm run build` (precisa compilar sem erro).
- `database.rules.json` aceita comentários `//`; conferir que continua JSON válido sem eles.

## Deploy do Firebase

- Regras do banco NÃO sobem com o git: `firebase deploy --only database`. Fazer `git pull` antes, senão publica a versão velha.
- Functions: sempre `cd functions && npm run build` antes; depois na raiz (onde está o `firebase.json`): `firebase deploy --only functions`. Sem o build o CLI diz "No changes detected" e não publica.
- Se o build der `Cannot find module ...typescript\bin\tsc`: o `npm install` pulou as devDependencies. Correção: apagar `functions/node_modules` e rodar `npm install --include=dev` (conferir com `npx tsc -v`).
- Avisos `EBADENGINE`, `deprecated uuid` e `protobufjs postinstall` são inofensivos.
- `functions/package.json` usa `engines.node` "22".
- Não atualizar `firebase-functions`/`firebase-admin` sem o Pedro pedir: pode quebrar o login dos motoristas.
- `C:\Users\user\Desktop\functions-draft` NÃO é a pasta de deploy (não tem `package.json` nem git).

## Arquitetura — pontos que pegam

- Login novo ativo (`USE_NEW_AUTH = true` em `app-config.js`): motoristas entram com CPF + PIN via Cloud Functions
  (`registerDriver`/`loginDriver` + `signInWithCustomToken`). Motoristas ficam em `motoristas/{uid}`.
- Admin = custom claim `admin: true` no Firebase Auth. Liga/desliga pela aba Admin → Perfis
  (functions `listarPerfis`/`definirAdmin`, nó `/perfisRev/{uid}`). O admin entra com e-mail e senha.
- Admin SDK v12+: imports modulares (`firebase-admin/database`, `firebase-admin/auth`).
- Nomes de campos gravados pelo app precisam bater com os `.validate` das regras, senão dá `PERMISSION_DENIED` silencioso.
- `L.markerClusterGroup` exige `maxZoom` no `L.map` (sem isso a página congela).
- Navegação: `_navStack` com `navPush`/`navPop`/`navReset`; no modo desktop a `screenHome` nunca é escondida.
- Visual do admin: classes `ar-*` (base), `am-*`/`apx-*` (Motoristas/Postos), `ap-*` (Perfis). Celular em cartões, web (`body.desktop-mode`) em tabela.

## Segurança

- Nunca mostrar CPF completo na tela nem em exportações.
- Segredos `HMAC_SECRET` e `CPF_ENC_KEY` ficam no Secret Manager do Google Cloud — nunca no código.
