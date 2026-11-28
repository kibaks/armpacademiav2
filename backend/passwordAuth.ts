import { authenticationServices, authStorageHealth } from './authStore.js';
import { sessionIdleExpired } from './sessionIdle.js';
import { authEmailConfigured, sendAppEmail } from './authEmail.js';
import { passwordEmail } from './emailTemplates.js';
import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { services } from './services.js';
import { clearSession, emailKey, hashToken, issueSession, nativeIdentity, passwordHash, passwordMatches, resetLink } from './nativeSession.js';

export const passwordRouter = Router();
export function allowedOrigin(req: any) {
  if (!req.headers.origin) return req.headers['sec-fetch-site'] !== 'cross-site';
  const expected = process.env.APP_ORIGIN || (process.env.NODE_ENV !== 'production' ? `http://${req.headers.host}` : '');
  return expected && req.headers.origin === new URL(expected).origin;
}
passwordRouter.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && !allowedOrigin(req)) return res.status(403).json({ error: 'Origine de la requête refusée.' });
  next();
});
const wrap = (fn: (req: any, res: any) => Promise<any>) => (req: any, res: any, next: any) => { fn(req, res).catch(next); };
passwordRouter.get('/auth/storage-health',wrap(async(_req,res)=>{const health=await authStorageHealth();res.status(health.ready?200:503).json(health);}));
const email = (value: unknown) => typeof value === 'string' && value.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value.trim().toLowerCase() : null;
const validPassword = (value: unknown): value is string => typeof value === 'string' && value.length >= 12 && Buffer.byteLength(value) <= 1024;
// Persistent limits work across Vercel instances. Increment before expensive password verification.
async function limit(req: any, action: string, address: string) {
  const db = authenticationServices().db;
  const keys = [`${action}:ip:${req.ip}`, `${action}:email:${address}`];
  return db.runTransaction(async tx => {
    const refs = keys.map(key => db.collection('authRateLimits').doc(emailKey(key)));
    const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));
    const now = Date.now();
    if (snapshots.some((s, i) => s.data()?.expiresAt > now && s.data()?.count >= (i === 0 ? 100 : 10))) return false;
    snapshots.forEach((s, i) => tx.set(refs[i], { count: s.data()?.expiresAt > now ? s.data()!.count + 1 : 1, expiresAt: s.data()?.expiresAt > now ? s.data()!.expiresAt : now + 15 * 60000 }));
    return true;
  });
}
function profileDetails(details: any = {}) {
  const safe: Record<string, string> = {};
  for (const key of ['phone', 'institution', 'roleTitle', 'matricule', 'province', 'location', 'bio', 'nom', 'postnom', 'prenom', 'sexe', 'civilite', 'dateNaissance', 'lieuNaissance', 'nationalite', 'etatCivil', 'pieceIdentite', 'adressePhysique', 'whatsapp', 'subCategory', 'specialty', 'legalForm', 'secondaryIdNumber']) if (typeof details[key] === 'string') safe[key] = details[key].slice(0, 2000);
  return safe;
}
passwordRouter.post('/auth/profile', wrap(async (req, res) => {
  req.accountStage = 'profile.verify-session';
  const identity = await nativeIdentity(req);
  const role = req.body?.role;
  const name = String(req.body?.name || '').trim();
  if (!name || name.length > 120 || !['ac_agent', 'pme', 'grande_entreprise', 'societe_civile', 'independant', 'particulier'].includes(role)) return res.status(400).json({ error: 'Nom et rôle public valides requis.' });
  const { auth, db } = authenticationServices();
  const ref = db.collection('users').doc(identity.uid);
  const registeredAt = Date.now();
  req.accountStage = 'profile.save';
  const created = await db.runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return false;
    const accountRef = db.collection('authAccounts').doc(identity.uid);
    const account = (await tx.get(accountRef)).data();
    tx.set(accountRef, { ...account, registeredAt, version: account?.version || 0 });
    tx.set(ref, { ...profileDetails(req.body.details), id: identity.uid, email: identity.email, name, role, twoFactorEnabled: false, level: 'Non évalué', completedModulesCount: 0, certificationsCount: 0, offlineDownloads: [], joinDate: new Date(registeredAt).toISOString() });
    return true;
  });
  if (!created) return res.status(409).json({ error: 'Le profil existe déjà.' });
  req.accountStage = 'profile.assign-role';
  await auth.setCustomUserClaims(identity.uid, { ...(await auth.getUser(identity.uid)).customClaims, role });
  req.accountStage = 'profile.issue-session';
  res.json(await issueSession(identity.uid, 'google', res));
}));
passwordRouter.post('/auth/login', wrap(async (req, res) => {
  const address = email(req.body?.email);
  const password = req.body?.password;
  if (!address || typeof password !== 'string' || !password || Buffer.byteLength(password) > 1024) return res.status(400).json({ error: 'Email et mot de passe requis.' });
  if (!(await limit(req, 'login', address))) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quinze minutes.' });
  const { auth, db } = authenticationServices();
  let user;
  try { user = await auth.getUserByEmail(address); } catch (error: any) { if (error.code !== 'auth/user-not-found') throw error; }
  const account = user ? (await db.collection('authAccounts').doc(user.uid).get()).data() : null;
  // Identical expensive work for unknown accounts limits timing-based enumeration.
  const dummy = `${'0'.repeat(64)}:${'0'.repeat(128)}`;
  const matches = await passwordMatches(password, account?.passwordHash || dummy);
  if (!user || user.disabled || !account?.passwordHash || (account?.demoExpiresAt && account.demoExpiresAt <= Date.now()) || !matches) return res.status(401).json({ code: 'LOGIN_INVALID', error: 'Votre email ou votre mot de passe est incorrect. Vérifiez-les ou choisissez « Mot de passe oublié ».' });
  res.json(await issueSession(user.uid, 'password', res));
}));
passwordRouter.post('/auth/register', wrap(async (req, res) => {
  const address = email(req.body?.email);
  const name = String(req.body?.name || '').trim();
  const role = req.body?.role;
  if (!address || !validPassword(req.body?.password) || !name || name.length > 120 || !['ac_agent', 'pme', 'grande_entreprise', 'societe_civile', 'independant', 'particulier'].includes(role)) return res.status(400).json({ error: 'Nom, email, rôle public et mot de passe de douze caractères minimum requis.' });
  if (!(await limit(req, 'register', address))) return res.status(429).json({ error: 'Trop de demandes. Réessayez plus tard.' });
  const { auth, db } = authenticationServices();
  const password = await passwordHash(req.body.password);
  const user = await auth.createUser({ email: address, displayName: name });
  try {
    await auth.setCustomUserClaims(user.uid, { role });
    const safe = profileDetails(req.body.details);
    const registeredAt = Date.now();
    await db.runTransaction(async tx => {
      tx.set(db.collection('authAccounts').doc(user.uid), { passwordHash: password, version: 1, registeredAt });
      tx.set(db.collection('users').doc(user.uid), { ...safe, id: user.uid, email: address, name, role, twoFactorEnabled: false, level: 'Non évalué', completedModulesCount: 0, certificationsCount: 0, offlineDownloads: [], joinDate: new Date(registeredAt).toISOString() });
    });
  } catch (error) { await auth.deleteUser(user.uid); throw error; }
  res.status(201).json(await issueSession(user.uid, 'password', res));
}));
passwordRouter.post('/auth/google', wrap(async (req, res) => {
  const started=Date.now();
  const stage=(name:string)=>{req.accountStage=name;console.info('[Account Google]',{stage:name,elapsedMs:Date.now()-started});};
  stage('google.verify');
  if (typeof req.body?.idToken !== 'string') return res.status(400).json({ error: 'Identité Google requise.' });
  let identity;
  try { identity = await authenticationServices().auth.verifyIdToken(req.body.idToken, true); }
  catch (error: any) {
    if (['auth/id-token-expired', 'auth/id-token-revoked', 'auth/invalid-id-token', 'auth/argument-error'].includes(error.code)) return res.status(401).json({ error: 'Connexion Google invalide.' });
    throw error;
  }
  if (identity.firebase?.sign_in_provider !== 'google.com' || !identity.email_verified || Math.abs(Date.now() / 1000 - identity.auth_time) > 300) return res.status(401).json({ error: 'Une connexion Google récente et vérifiée est requise.' });
  res.json(await issueSession(identity.uid, 'google', res, stage));
}));
passwordRouter.post('/auth/bridge', wrap(async (req, res) => {
  let identity;
  try { identity = await nativeIdentity(req); } catch (error: any) { if (error.code?.startsWith('auth/')) return res.status(401).json({ code: 'SESSION_INVALID', error: 'Reconnectez-vous.' }); throw error; }
  const bridgeToken = await authenticationServices().auth.createCustomToken(identity.uid, { role: identity.role, appSessionId: identity.appSessionId, appAuthTime: identity.auth_time });
  res.json({ uid: identity.uid, bridgeToken, appSessionId: identity.appSessionId, role: identity.role });
}));
// Only an explicit user-activity request extends the idle deadline.
passwordRouter.post('/auth/activity', wrap(async (req, res) => {
  let identity;
  try { identity = await nativeIdentity(req); }
  catch (error: any) {
    if (error.code?.startsWith('auth/')) return res.status(401).json({code:'SESSION_INVALID'});
    throw error;
  }
  const db = authenticationServices().db;
  const ref = db.collection('authSessions').doc(identity.appSessionId);
  const valid = await db.runTransaction(async tx => {
    const session = (await tx.get(ref)).data();
    const now = Date.now();
    if (!session || sessionIdleExpired(session, now) || session.expiresAt <= now) return false;
    tx.update(ref, {lastActivityAt: now});
    return true;
  });
  return res.status(valid ? 204 : 401).json(valid ? undefined : {code:'SESSION_INVALID'});
}));
passwordRouter.post('/auth/logout', wrap(async (req, res) => {
  try {
    const identity = await nativeIdentity(req);
    await authenticationServices().db.collection('authSessions').doc(identity.appSessionId).delete();
  } catch (error: any) { if (!error.code?.startsWith('auth/')) throw error; }
  clearSession(res); res.json({ ok: true });
}));
passwordRouter.post('/auth/password/request', wrap(async (req, res) => {
  const address = email(req.body?.email);
  if (!address) return res.status(400).json({ error: 'Email valide requis.' });
  if (!(await limit(req, 'reset', address))) return res.status(429).json({ error: 'Trop de demandes. Réessayez plus tard.' });
  if (!authEmailConfigured()) return res.status(503).json({ error: 'Le lien ne peut pas être envoyé pour le moment. Réessayez plus tard.' });
  let user;
  try { user = await authenticationServices().auth.getUserByEmail(address); } catch (error: any) { if (error.code !== 'auth/user-not-found') throw error; }
  if (user && !user.disabled) {
    const link = await resetLink(user.uid);
    await sendAppEmail(address, passwordEmail(link, user.displayName));
  }
  res.json({ ok: true });
}));
passwordRouter.post('/auth/password/confirm', wrap(async (req, res) => {
  const token = req.body?.token;
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token) || !validPassword(req.body?.password)) return res.status(400).json({ error: 'Lien valide et mot de passe de douze caractères minimum requis.' });
  if (!(await limit(req, 'confirm', hashToken(token)))) return res.status(429).json({ error: 'Trop de tentatives. Réessayez plus tard.' });
  const db = authenticationServices().db;
  const ref = db.collection('passwordResets').doc(hashToken(token));
  const preliminary = (await ref.get()).data();
  if (!preliminary || preliminary.expiresAt <= Date.now()) return res.status(400).json({ error: 'Lien expiré ou déjà utilisé.' });
  const password = await passwordHash(req.body.password);
  const ok = await db.runTransaction(async tx => {
    const reset = (await tx.get(ref)).data();
    if (!reset || reset.expiresAt <= Date.now()) return false;
    const account = db.collection('authAccounts').doc(reset.uid);
    const existing = (await tx.get(account)).data();
    if ((existing?.version || 0) !== reset.version) { tx.delete(ref); return false; }
    tx.set(account, { ...existing, passwordHash: password, version: (existing?.version || 0) + 1 });
    tx.delete(ref);
    return true;
  });
  res.status(ok ? 200 : 400).json(ok ? { ok: true } : { error: 'Lien expiré ou déjà utilisé.' });
}));
passwordRouter.use((error: any, _req: any, res: any, _next: any) => {
  const safeTag = (value: unknown) => typeof value === 'string' && /^[\w./:-]{1,100}$/.test(value) ? value : 'unavailable';
  const frame = typeof error?.stack === 'string' ? error.stack.split('\n').slice(1).find((line: string) => /(?:api\.mjs|passwordAuth\.|nativeSession\.)/.test(line))?.trim() : undefined;
  console.error('[Account API]', { stage: safeTag(_req.accountStage), code: safeTag(error?.code), type: safeTag(error?.name), ...(frame ? { frame } : {}) });
  if (error.code === 'app/invalid-service-account-config') return res.status(503).json({ code: 'AUTH_CONFIGURATION_INVALID', error: 'La configuration du service de connexion est invalide. Contactez l’administrateur.' });
  const exists = error.code === 'auth/email-already-exists';
  res.status(exists ? 409 : ['auth/invalid-id-token', 'auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled', 'auth/user-not-found'].includes(error.code) ? 401 : 503).json({ error: exists ? 'Cette adresse possède déjà un compte. Utilisez la connexion ou « Mot de passe oublié ».' : 'La connexion est momentanément indisponible. Réessayez plus tard.' });
});
