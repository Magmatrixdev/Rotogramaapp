/**
 * index.ts — Cloud Functions 2nd gen (Node 20 / TypeScript)
 * Projeto: rotogramas-confianca
 *
 * Funções exportadas:
 *   registerDriver  — cadastra motorista, retorna custom token
 *   loginDriver     — autentica com CPF+PIN, retorna custom token + rate limit
 *   setAdminClaim   — seta custom claim admin=true (requer admin caller)
 *   listarPerfis    — lista usuários e quem é admin (requer admin)
 *   definirAdmin    — liga/desliga admin de um usuário (requer admin)
 *   getDriverCPF    — retorna CPF formatado para admin + auditoria
 *   clearDriverRateLimit — zera bloqueio por tentativas de senha (admin)
 *   changePIN       — motorista autenticado troca o próprio PIN
 *   onNotificationCreated — envia push FCM ao criar aviso em /notifications
 *   calcularTrajeto — KM e trajeto de caminhão entre os pontos de uma rota (OpenRouteService, admin)
 *
 * Secrets (Secret Manager):
 *   HMAC_SECRET  — chave HMAC para deduplicação do CPF (32+ bytes aleatórios)
 *   CPF_ENC_KEY  — chave AES-256-GCM para cifrar CPF (32 bytes → 64 hex chars)
 *   ORS_API_KEY  — chave do OpenRouteService (firebase functions:secrets:set ORS_API_KEY)
 *
 * Como gerar os secrets antes do primeiro deploy:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 *   echo -n "<valor>" | gcloud secrets create HMAC_SECRET --data-file=-
 *   echo -n "<valor>" | gcloud secrets create CPF_ENC_KEY --data-file=-
 */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onValueCreated } from 'firebase-functions/v2/database';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';

import { cleanCPF, validateCPF } from './helpers/cpf';
import { computeHmac, hashPin, verifyPin, encryptData, decryptData } from './helpers/crypto';
import { checkAndIncrementRateLimit, clearRateLimit, WARNING_FROM, RateLimitResult } from './helpers/rateLimit';
import { geoKey, geoOk, resolveLink, hostPermitido, parseCoords } from './helpers/geo';
import { geocodificar, trajetoCaminhao, okCoord, Ponto } from './helpers/ors';

admin.initializeApp();

// Secrets declarados — o SDK injeta automaticamente em runtime, sem necessidade
// de chamar o Secret Manager diretamente no código.
const HMAC_SECRET = defineSecret('HMAC_SECRET');
const CPF_ENC_KEY = defineSecret('CPF_ENC_KEY');
const ORS_API_KEY = defineSecret('ORS_API_KEY');

// ─────────────────────────────────────────────────────────────────────────────
// registerDriver
// Callable: { nome: string, cpf: string, pin: string }
// Retorna:  { token: string }
// ─────────────────────────────────────────────────────────────────────────────
export const registerDriver = onCall(
  { secrets: [HMAC_SECRET, CPF_ENC_KEY], region: 'us-central1' },
  async (request) => {
    const { nome, cpf, pin } = request.data as {
      nome?: string;
      cpf?: string;
      pin?: string;
    };

    // ── Validações ──────────────────────────────────────────────────────────
    const nomeTrimmed = (nome ?? '').trim();
    if (!nomeTrimmed || nomeTrimmed.length < 2 || nomeTrimmed.length > 100) {
      throw new HttpsError('invalid-argument', 'Nome inválido (mínimo 2, máximo 100 caracteres).');
    }

    const cpfClean = cleanCPF(cpf ?? '');
    if (!validateCPF(cpfClean)) {
      throw new HttpsError('invalid-argument', 'CPF inválido. Verifique os dígitos.');
    }

    if (!pin || !/^\d{4}$/.test(pin)) {
      throw new HttpsError('invalid-argument', 'PIN deve ter exatamente 4 dígitos numéricos.');
    }

    // ── Deduplicação por HMAC ─────────────────────────────────────────────
    const db = admin.database();
    const cpfHmac = computeHmac(cpfClean, HMAC_SECRET.value());

    const dupSnap = await db
      .ref('motoristas')
      .orderByChild('cpfHmac')
      .equalTo(cpfHmac)
      .once('value');

    if (dupSnap.exists()) {
      throw new HttpsError('already-exists', 'CPF já cadastrado. Faça login na aba Entrar.');
    }

    // ── Hash do PIN ───────────────────────────────────────────────────────
    const { hash: pinHash, salt: pinSalt } = await hashPin(pin);

    // ── Criar usuário no Firebase Auth (sem e-mail) ───────────────────────
    const userRecord = await admin.auth().createUser({
      displayName: nomeTrimmed,
    });
    const uid = userRecord.uid;

    // ── Gravar no RTDB (CPF nunca em claro neste nó) ─────────────────────
    const now = Date.now();
    await db.ref(`motoristas/${uid}`).set({
      nome: nomeTrimmed,
      cpfHmac,       // apenas para busca — não reverte ao CPF
      pinHash,
      pinSalt,
      pinResetRequired: false,
      bloqueado: false,
      criadoEm: now,
      ultimoAcesso: now,
    });

    // ── CPF cifrado — nó separado, acesso restrito a Cloud Functions ─────
    const cpfEnc = encryptData(cpfClean, CPF_ENC_KEY.value());
    await db.ref(`motoristas-secure/${uid}`).set({ cpfEnc });

    // ── Custom token para signInWithCustomToken no cliente ────────────────
    const token = await admin.auth().createCustomToken(uid);
    return { token };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// loginDriver
// Callable: { cpf: string, pin: string }
// Retorna:  { token: string, pinResetRequired: boolean }
// ─────────────────────────────────────────────────────────────────────────────
export const loginDriver = onCall(
  { secrets: [HMAC_SECRET], region: 'us-central1' },
  async (request) => {
    const { cpf, pin } = request.data as { cpf?: string; pin?: string };

    // Validação mínima — mensagem genérica para não revelar qual campo falhou
    const cpfClean = cleanCPF(cpf ?? '');
    if (!validateCPF(cpfClean) || !pin || !/^\d{4}$/.test(pin)) {
      throw new HttpsError('unauthenticated', 'CPF ou PIN incorretos.');
    }

    const cpfHmac = computeHmac(cpfClean, HMAC_SECRET.value());

    // ── Rate limit — incrementa ANTES da consulta ao banco ───────────────
    let rlResult: RateLimitResult;
    try {
      rlResult = await checkAndIncrementRateLimit(cpfHmac);
    } catch (e: unknown) {
      const msg = (e as Error).message ?? '';
      if (msg.startsWith('RATE_LIMIT:')) {
        const min = msg.split(':')[1] ?? '15';
        throw new HttpsError(
          'resource-exhausted',
          `Conta bloqueada por excesso de tentativas. Aguarde ${min} minuto(s) e tente novamente.`
        );
      }
      throw e;
    }

    // ── Buscar motorista pelo cpfHmac (requer .indexOn: ["cpfHmac"]) ────
    const db = admin.database();
    const snap = await db
      .ref('motoristas')
      .orderByChild('cpfHmac')
      .equalTo(cpfHmac)
      .once('value');

    // CPF não encontrado — rate limit já foi incrementado acima
    if (!snap.exists()) {
      throw new HttpsError('not-found', 'CPF não cadastrado. Acesse a aba Criar conta para se registrar.');
    }

    // Extrair primeiro (e único esperado) resultado
    let uid = '';
    let driver: Record<string, unknown> = {};
    snap.forEach((child) => {
      uid = child.key ?? '';
      driver = (child.val() as Record<string, unknown>) ?? {};
    });

    if (driver['bloqueado']) {
      throw new HttpsError('permission-denied', 'Conta bloqueada. Contate o administrador.');
    }

    // ── Verificar PIN em tempo constante ──────────────────────────────────
    const pinOk = await verifyPin(
      pin,
      driver['pinHash'] as string,
      driver['pinSalt'] as string
    );

    if (!pinOk) {
      // Rate limit já foi incrementado — gera aviso progressivo a partir de WARNING_FROM
      if (rlResult.attemptsUsed >= WARNING_FROM) {
        const rem = rlResult.attemptsRemaining;
        if (rem === 0) {
          throw new HttpsError(
            'unauthenticated',
            'PIN incorreto. Esta foi sua última tentativa — qualquer nova tentativa bloqueará o acesso por 15 minutos.'
          );
        }
        throw new HttpsError(
          'unauthenticated',
          `PIN incorreto. Você ainda tem ${rem} tentativa${rem > 1 ? 's' : ''} antes do bloqueio de 15 minutos.`
        );
      }
      throw new HttpsError('unauthenticated', 'CPF ou PIN incorretos.');
    }

    // ── Sucesso: limpar rate limit e atualizar último acesso ─────────────
    await clearRateLimit(cpfHmac);
    await db.ref(`motoristas/${uid}/ultimoAcesso`).set(Date.now());

    const token = await admin.auth().createCustomToken(uid);
    return {
      token,
      pinResetRequired: Boolean(driver['pinResetRequired']),
    };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// setAdminClaim
// Callable: { uid: string }
// Requer: caller com custom claim admin===true
// Retorna: { success: true }
// ─────────────────────────────────────────────────────────────────────────────
export const setAdminClaim = onCall(
  { region: 'us-central1' },
  async (request) => {
    if (!request.auth?.token?.['admin']) {
      throw new HttpsError(
        'permission-denied',
        'Apenas administradores podem definir claims admin.'
      );
    }

    const { uid } = request.data as { uid?: string };
    if (!uid || typeof uid !== 'string' || uid.trim().length === 0) {
      throw new HttpsError('invalid-argument', 'UID inválido.');
    }

    // Verificar que o uid existe no Auth antes de setar claim
    try {
      await admin.auth().getUser(uid);
    } catch {
      throw new HttpsError('not-found', 'Usuário não encontrado no Firebase Auth.');
    }

    await admin.auth().setCustomUserClaims(uid, { admin: true });

    // Auditoria
    await admin.database().ref(`audit/${uid}`).push({
      action: 'setAdminClaim',
      byUid: request.auth.uid,
      ts: Date.now(),
    });

    return { success: true };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Perfis — listar usuários e ligar/desligar admin
// ─────────────────────────────────────────────────────────────────────────────

async function _todosUsuariosAuth(): Promise<admin.auth.UserRecord[]> {
  const out: admin.auth.UserRecord[] = [];
  let pageToken: string | undefined = undefined;
  do {
    const res: admin.auth.ListUsersResult = await admin.auth().listUsers(1000, pageToken);
    out.push(...res.users);
    pageToken = res.pageToken;
  } while (pageToken);
  return out;
}

// listarPerfis
// Callable: {}  — Requer admin
// Retorna: { perfis: [...], ultimaMudanca: { ts, byNome, alvoNome, admin } | null }
export const listarPerfis = onCall(
  { region: 'us-central1' },
  async (request) => {
    if (!request.auth?.token?.['admin']) {
      throw new HttpsError('permission-denied', 'Requer claim admin.');
    }
    const db = admin.database();
    const [users, motSnap, revSnap] = await Promise.all([
      _todosUsuariosAuth(),
      db.ref('motoristas').once('value'),
      db.ref('perfisRev').once('value'),
    ]);
    const mot = (motSnap.val() || {}) as Record<string, any>;
    const rev = (revSnap.val() || {}) as Record<string, any>;
    const perfis: any[] = [];
    const vistos = new Set<string>();

    for (const u of users) {
      vistos.add(u.uid);
      const m = mot[u.uid];
      const temSenha = u.providerData.some((p) => p.providerId === 'password');
      perfis.push({
        uid: u.uid,
        nome: (m && m.nome) || u.displayName || (u.email ? u.email.split('@')[0] : 'Sem nome'),
        email: u.email || null,
        tipo: temSenha ? 'email' : (m ? 'cpf' : 'outro'),
        admin: u.customClaims?.['admin'] === true,
        ultimoAcesso: (m && m.ultimoAcesso) || (u.metadata.lastSignInTime ? Date.parse(u.metadata.lastSignInTime) : null),
        bloqueado: !!(m && m.bloqueado) || u.disabled,
      });
    }
    // Motoristas que ainda não têm conta no Auth (nunca entraram no novo login)
    for (const uid of Object.keys(mot)) {
      if (vistos.has(uid)) continue;
      const m = mot[uid] || {};
      perfis.push({
        uid, nome: m.nome || 'Sem nome', email: null, tipo: 'cpf', admin: false,
        ultimoAcesso: m.ultimoAcesso || null, bloqueado: !!m.bloqueado,
      });
    }

    let ultimaMudanca: any = null;
    for (const [uid, r] of Object.entries(rev)) {
      if (r && typeof r.ts === 'number' && (!ultimaMudanca || r.ts > ultimaMudanca.ts)) {
        const alvo = perfis.find((p) => p.uid === uid);
        const por = perfis.find((p) => p.uid === r.by);
        ultimaMudanca = { ts: r.ts, admin: !!r.admin, alvoNome: alvo?.nome || null, byNome: por?.nome || null };
      }
    }
    return { perfis, ultimaMudanca };
  }
);

// definirAdmin
// Callable: { uid: string, admin: boolean }  — Requer admin
// Travas: não altera o próprio admin; não deixa o app sem nenhum admin.
// Grava /perfisRev/{uid} (o app do usuário renova o acesso sozinho) e /audit/{uid}.
export const definirAdmin = onCall(
  { region: 'us-central1' },
  async (request) => {
    if (!request.auth?.token?.['admin']) {
      throw new HttpsError('permission-denied', 'Requer claim admin.');
    }
    const { uid, admin: tornarAdmin } = request.data as { uid?: string; admin?: boolean };
    if (!uid || typeof uid !== 'string' || uid.length > 128) {
      throw new HttpsError('invalid-argument', 'UID inválido.');
    }
    if (typeof tornarAdmin !== 'boolean') {
      throw new HttpsError('invalid-argument', 'Informe admin true ou false.');
    }
    if (uid === request.auth.uid) {
      throw new HttpsError('failed-precondition', 'Você não pode alterar o seu próprio admin.');
    }

    let user: admin.auth.UserRecord;
    try {
      user = await admin.auth().getUser(uid);
    } catch {
      // Motorista que ainda não entrou no novo login: cria a conta com o mesmo uid
      const m = (await admin.database().ref(`motoristas/${uid}`).once('value')).val();
      if (!m) throw new HttpsError('not-found', 'Usuário não encontrado.');
      user = await admin.auth().createUser({ uid, displayName: m.nome || undefined });
    }

    const claims = { ...(user.customClaims || {}) } as Record<string, unknown>;
    const jaEra = claims['admin'] === true;
    if (jaEra === tornarAdmin) return { success: true, admin: tornarAdmin };

    if (!tornarAdmin) {
      const todos = await _todosUsuariosAuth();
      const admins = todos.filter((u) => u.customClaims?.['admin'] === true && u.uid !== uid);
      if (admins.length < 1) {
        throw new HttpsError('failed-precondition', 'O app precisa ter pelo menos 1 admin.');
      }
      delete claims['admin'];
    } else {
      claims['admin'] = true;
    }
    await admin.auth().setCustomUserClaims(uid, claims);

    const ts = Date.now();
    await Promise.all([
      admin.database().ref(`perfisRev/${uid}`).set({ ts, admin: tornarAdmin, by: request.auth.uid }),
      admin.database().ref(`audit/${uid}`).push({
        action: tornarAdmin ? 'definirAdmin:on' : 'definirAdmin:off',
        byUid: request.auth.uid,
        ts,
      }),
    ]);
    return { success: true, admin: tornarAdmin };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// getDriverCPF
// Callable: { uid: string }
// Requer: caller com custom claim admin===true
// Retorna: { cpf: string }  — formatado "000.000.000-00"
// Registra auditoria em /audit/$uid
// ─────────────────────────────────────────────────────────────────────────────
export const getDriverCPF = onCall(
  { secrets: [CPF_ENC_KEY], region: 'us-central1' },
  async (request) => {
    if (!request.auth?.token?.['admin']) {
      throw new HttpsError('permission-denied', 'Requer claim admin.');
    }

    const { uid } = request.data as { uid?: string };
    if (!uid || typeof uid !== 'string') {
      throw new HttpsError('invalid-argument', 'UID inválido.');
    }

    const db = admin.database();
    const snap = await db.ref(`motoristas-secure/${uid}`).once('value');

    if (!snap.exists()) {
      throw new HttpsError('not-found', 'CPF não encontrado para este motorista.');
    }

    const { cpfEnc } = snap.val() as { cpfEnc: string };

    let cpfClean: string;
    try {
      cpfClean = decryptData(cpfEnc, CPF_ENC_KEY.value());
    } catch {
      throw new HttpsError('internal', 'Erro ao decifrar CPF. Contate o suporte.');
    }

    // Formatar: 000.000.000-00
    const formatted = [
      cpfClean.slice(0, 3),
      '.',
      cpfClean.slice(3, 6),
      '.',
      cpfClean.slice(6, 9),
      '-',
      cpfClean.slice(9),
    ].join('');

    // Auditoria — quem pediu o CPF, quando, de qual motorista
    await db.ref(`audit/${uid}`).push({
      action: 'getDriverCPF',
      byUid: request.auth.uid,
      ts: Date.now(),
    });

    return { cpf: formatted };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// clearDriverRateLimit
// Callable: { uid: string }
// Requer: caller com custom claim admin===true
// Remove o no /rateLimits/$cpfHmac do motorista (busca o cpfHmac em
// motoristas/$uid/cpfHmac), liberando novas tentativas de login apos
// bloqueio por excesso de tentativas. Registra auditoria em /audit/$uid.
// ─────────────────────────────────────────────────────────────────────────────
export const clearDriverRateLimit = onCall(
  { region: 'us-central1' },
  async (request) => {
    if (!request.auth?.token?.['admin']) {
      throw new HttpsError('permission-denied', 'Requer claim admin.');
    }

    const { uid } = request.data as { uid?: string };
    if (!uid || typeof uid !== 'string') {
      throw new HttpsError('invalid-argument', 'UID invalido.');
    }

    const db = admin.database();
    const snap = await db.ref(`motoristas/${uid}/cpfHmac`).once('value');
    if (!snap.exists()) {
      throw new HttpsError('not-found', 'Motorista nao encontrado ou sem cpfHmac.');
    }
    const cpfHmac = snap.val() as string;

    await db.ref(`rateLimits/${cpfHmac}`).remove();

    await db.ref(`audit/${uid}`).push({
      action: 'clearDriverRateLimit',
      byUid: request.auth.uid,
      ts: Date.now(),
    });

    return { success: true };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// adminSetDriverPIN
// Callable: { uid: string, pinNovo: string }
// Requer: caller com custom claim admin===true
// Redefine (reseta) o PIN de um motorista pelo admin, sem exigir o PIN atual.
// Gera pinHash (scrypt, 128) + pinSalt (32) via Admin SDK e grava em
// motoristas/$uid. Registra auditoria em /audit/$uid.
// ─────────────────────────────────────────────────────────────────────────────
export const adminSetDriverPIN = onCall(
  { region: 'us-central1' },
  async (request) => {
    if (!request.auth?.token?.['admin']) {
      throw new HttpsError('permission-denied', 'Requer claim admin.');
    }

    const { uid, pinNovo, exigirTroca } = request.data as { uid?: string; pinNovo?: string; exigirTroca?: boolean };
    if (!uid || typeof uid !== 'string') {
      throw new HttpsError('invalid-argument', 'UID invalido.');
    }
    if (!pinNovo || !/^\d{4}$/.test(pinNovo)) {
      throw new HttpsError(
        'invalid-argument',
        'Novo PIN deve ter exatamente 4 digitos numericos.'
      );
    }

    const db = admin.database();
    const snap = await db.ref(`motoristas/${uid}`).once('value');
    if (!snap.exists()) {
      throw new HttpsError('not-found', 'Motorista nao encontrado.');
    }

    const { hash: pinHash, salt: pinSalt } = await hashPin(pinNovo);
    await db.ref(`motoristas/${uid}`).update({
      pinHash,
      pinSalt,
      pinResetRequired: exigirTroca === true,
      updatedAt: Date.now(),
    });

    await db.ref(`audit/${uid}`).push({
      action: 'adminSetDriverPIN',
      byUid: request.auth.uid,
      ts: Date.now(),
    });

    return { success: true };
  }
);


// ─────────────────────────────────────────────────────────────────────────────
// changePIN
// Callable: { pinAtual: string, pinNovo: string }
// Requer: motorista autenticado (request.auth != null)
// Retorna: { success: true }
// ─────────────────────────────────────────────────────────────────────────────
export const changePIN = onCall(
  { region: 'us-central1' },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Login necessário.');
    }

    const { pinAtual, pinNovo } = request.data as {
      pinAtual?: string;
      pinNovo?: string;
    };

    if (!pinAtual || !pinNovo) {
      throw new HttpsError('invalid-argument', 'PINs obrigatórios.');
    }
    if (!/^\d{4}$/.test(pinNovo)) {
      throw new HttpsError(
        'invalid-argument',
        'Novo PIN deve ter exatamente 4 dígitos numéricos.'
      );
    }
    if (pinAtual === pinNovo) {
      throw new HttpsError('invalid-argument', 'O novo PIN deve ser diferente do atual.');
    }

    const uid = request.auth.uid;
    const db = admin.database();
    const snap = await db.ref(`motoristas/${uid}`).once('value');

    if (!snap.exists()) {
      throw new HttpsError('not-found', 'Motorista não encontrado.');
    }

    const driver = snap.val() as { pinHash: string; pinSalt: string };

    const pinOk = await verifyPin(pinAtual, driver.pinHash, driver.pinSalt);
    if (!pinOk) {
      throw new HttpsError('unauthenticated', 'PIN atual incorreto.');
    }

    const { hash: newHash, salt: newSalt } = await hashPin(pinNovo);
    await db.ref(`motoristas/${uid}`).update({
      pinHash: newHash,
      pinSalt: newSalt,
      pinResetRequired: false,
      updatedAt: Date.now(),
    });

    return { success: true };
  }
);


// ─────────────────────────────────────────────────────────────────────────────
// bootstrapAdminClaim
// Callable: {} (sem parâmetros)
// Requer: caller autenticado com email === ADMIN_EMAIL
// Seta admin=true no próprio UID — idempotente, seguro para chamar múltiplas vezes
// ─────────────────────────────────────────────────────────────────────────────
const ADMIN_EMAIL = 'pedrosgj@gmail.com';

export const bootstrapAdminClaim = onCall(
  { region: 'us-central1' },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Login necessário.');
    }

    const email = request.auth.token['email'] as string | undefined;
    if (email !== ADMIN_EMAIL) {
      throw new HttpsError('permission-denied', 'Não autorizado.');
    }

    const uid = request.auth.uid;

    // Idempotente: se claim já existe, apenas confirma
    const userRecord = await admin.auth().getUser(uid);
    if ((userRecord.customClaims as Record<string, unknown> | null)?.['admin']) {
      return { success: true, alreadySet: true };
    }

    await admin.auth().setCustomUserClaims(uid, { admin: true });

    // Auditoria
    await admin.database().ref(`audit/${uid}`).push({
      action: 'bootstrapAdminClaim',
      byUid: uid,
      ts: Date.now(),
    });

    return { success: true, alreadySet: false };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// onNotificationCreated
// Gatilho: criação de nó em /notifications/{notifId}
// Envia push via FCM para os tokens em /fcmTokens, permitindo que o aviso
// chegue ao motorista mesmo com o app fechado.
// Payload data-only: quem monta a notificação é o Service Worker (sw.js),
// garantindo tag/ícone/deep-link consistentes.
// ─────────────────────────────────────────────────────────────────────────────
export const onNotificationCreated = onValueCreated(
  { ref: '/notifications/{notifId}', region: 'us-central1' },
  async (event) => {
    const n = event.data.val() as Record<string, unknown> | null;
    if (!n) return;

    const notifId = event.params['notifId'];
    const ts = typeof n['ts'] === 'number' ? (n['ts'] as number) : Date.now();

    // Ignora entradas antigas (backfill/migração) — evita avalanche de push
    if (Date.now() - ts > 10 * 60 * 1000) return;

    const titulo = String(n['titulo'] ?? n['route'] ?? 'Rotogramas — Confiança').slice(0, 100);
    const mensagem = String(n['mensagem'] ?? n['msg'] ?? '').slice(0, 300);
    const tipo = String(n['tipo'] ?? n['type'] ?? '');
    const destinatarioId = n['destinatarioId'] ? String(n['destinatarioId']) : null;
    const rota = n['rotaId'] ? String(n['rotaId']) : '';

    const db = admin.database();

    // ── Coleta de tokens ────────────────────────────────────────────────────
    // Com destinatarioId: só aquele motorista. Sem: todos os aparelhos.
    const snap = destinatarioId
      ? await db.ref(`fcmTokens/${destinatarioId}`).once('value')
      : await db.ref('fcmTokens').once('value');

    if (!snap.exists()) return;

    type Entry = { path: string; token: string };
    const entries: Entry[] = [];

    if (destinatarioId) {
      snap.forEach((child) => {
        const t = child.val()?.token;
        if (typeof t === 'string' && t.length > 20) {
          entries.push({ path: `fcmTokens/${destinatarioId}/${child.key}`, token: t });
        }
        return false;
      });
    } else {
      snap.forEach((userNode) => {
        userNode.forEach((child) => {
          const t = child.val()?.token;
          if (typeof t === 'string' && t.length > 20) {
            entries.push({ path: `fcmTokens/${userNode.key}/${child.key}`, token: t });
          }
          return false;
        });
        return false;
      });
    }

    if (entries.length === 0) return;

    // Deduplica: o mesmo token pode ter sido salvo sob uids diferentes se o
    // motorista trocou de login no mesmo aparelho.
    const vistos = new Set<string>();
    const unicos = entries.filter((e) => {
      if (vistos.has(e.token)) return false;
      vistos.add(e.token);
      return true;
    });

    const data = {
      id: String(notifId),
      titulo,
      mensagem,
      tipo,
      rota,
      ts: String(ts),
    };

    // ── Envio em lotes de 500 (limite do sendEachForMulticast) ──────────────
    const invalidos: string[] = [];
    const messaging = admin.messaging();

    for (let i = 0; i < unicos.length; i += 500) {
      const lote = unicos.slice(i, i + 500);
      const resp = await messaging.sendEachForMulticast({
        tokens: lote.map((e) => e.token),
        data,
        webpush: {
          headers: { Urgency: 'high', TTL: '86400' },
        },
        android: { priority: 'high' },
      });

      resp.responses.forEach((r, idx) => {
        if (r.success) return;
        const code = r.error?.code ?? '';
        if (
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token' ||
          code === 'messaging/invalid-argument'
        ) {
          invalidos.push(lote[idx].path);
        }
      });
    }

    // ── Limpeza de tokens mortos ────────────────────────────────────────────
    // Sem isso a lista só cresce e cada envio fica mais lento.
    if (invalidos.length > 0) {
      const updates: Record<string, null> = {};
      invalidos.forEach((p) => { updates[p] = null; });
      await db.ref().update(updates).catch(() => undefined);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// resolverLinkMaps
// Callable: { nome: string, link: string, manual?: boolean }
// Requer: admin. Lê a coordenada de um link do Google Maps (inclusive link curto
// maps.app.goo.gl, que o app não consegue abrir sozinho) e grava em
// /postosGeo/{chave do posto}. Usado pelo Mapa de Postos.
// Retorna: { lat, lng } ou { lat: null, lng: null } quando o link não traz ponto.
// ─────────────────────────────────────────────────────────────────────────────
export const resolverLinkMaps = onCall(
  { region: 'us-central1', timeoutSeconds: 30, memory: '256MiB' },
  async (request) => {
    const tok = request.auth?.token;
    if (!tok || !(tok['admin'] === true || tok['email'] === 'pedrosgj@gmail.com')) {
      throw new HttpsError('permission-denied', 'Requer admin.');
    }
    const { nome, link, manual } = (request.data || {}) as { nome?: string; link?: string; manual?: boolean };
    if (!nome || typeof nome !== 'string' || nome.length > 200) {
      throw new HttpsError('invalid-argument', 'Nome do posto inválido.');
    }
    const lk = String(link || '').trim();
    if (!lk || lk.length > 500 || (!parseCoords(lk) && !hostPermitido(lk))) {
      throw new HttpsError('invalid-argument', 'Use um link do Google Maps.');
    }

    let c = null;
    try { c = await resolveLink(lk); }
    catch (e) { console.warn('resolverLinkMaps: falha ao seguir link', lk, e); }

    const ref = admin.database().ref(`postosGeo/${geoKey(nome)}`);
    if (c && geoOk(c.lat, c.lng)) {
      await ref.set({ nome, lat: c.lat, lng: c.lng, link: lk, fonte: manual ? 'manual' : 'link', data: Date.now() });
      return { lat: c.lat, lng: c.lng };
    }
    // Marca a tentativa para o app não repetir o mesmo link a cada abertura do mapa
    // (não sobrescreve uma coordenada já definida à mão)
    if (!manual) {
      const atual = (await ref.once('value')).val();
      if (!atual || atual.fonte !== 'manual') {
        await ref.set({ nome, link: lk, falhou: true, data: Date.now() });
      }
    }
    return { lat: null, lng: null };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// calcularTrajeto
// Callable: { pontos: Array<{lat,lng} | {texto}> }  (origem, postos e destino, na ordem; 2 a 40)
// Requer: admin. Pontos com "texto" (cidade — UF) são localizados pelo OpenRouteService.
// Retorna: { pontos:[{lat,lng}], segmentos:[{m,s}], total:{m,s}, linha:[[lat,lng]] }
//   m = metros, s = segundos (perfil caminhão: driving-hgv)
// ─────────────────────────────────────────────────────────────────────────────
export const calcularTrajeto = onCall(
  { secrets: [ORS_API_KEY], region: 'us-central1', timeoutSeconds: 60, memory: '256MiB' },
  async (request) => {
    if (request.auth?.token?.['admin'] !== true) {
      throw new HttpsError('permission-denied', 'Requer admin.');
    }
    const entrada = (request.data || {}) as { pontos?: unknown };
    const lista = Array.isArray(entrada.pontos) ? entrada.pontos : [];
    if (lista.length < 2 || lista.length > 40) {
      throw new HttpsError('invalid-argument', 'Informe de 2 a 40 pontos.');
    }
    const key = ORS_API_KEY.value();
    if (!key) throw new HttpsError('failed-precondition', 'Chave do OpenRouteService não configurada.');

    const pontos: Ponto[] = [];
    for (let i = 0; i < lista.length; i++) {
      const p = (lista[i] || {}) as { lat?: unknown; lng?: unknown; texto?: unknown };
      if (okCoord(p.lat, p.lng)) { pontos.push({ lat: p.lat as number, lng: p.lng as number }); continue; }
      const texto = typeof p.texto === 'string' ? p.texto.trim().slice(0, 150) : '';
      if (!texto) throw new HttpsError('invalid-argument', `Ponto ${i + 1} sem localização.`);
      let g: Ponto | null = null;
      try { g = await geocodificar(texto, key); } catch (e) { console.warn('calcularTrajeto: geocodificar', texto, e); }
      if (!g) throw new HttpsError('not-found', `Não encontrei a cidade "${texto}".`, { ponto: i });
      pontos.push(g);
    }

    try {
      const t = await trajetoCaminhao(pontos, key);
      return { pontos, ...t };
    } catch (e) {
      console.warn('calcularTrajeto: ORS', e);
      throw new HttpsError('unavailable', 'Não foi possível calcular o trajeto: ' + String((e as Error)?.message || e).slice(0, 200));
    }
  }
);
