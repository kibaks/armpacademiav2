process.env.APP_ORIGIN = 'https://academia.example.com';
import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import express from 'express';
import { services, authenticate } from '../backend/admin';
import { authRouter } from '../backend/auth';
import { notifyInitiationExpiry, initiationNotificationsRouter } from '../backend/initiationNotifications';
import { INITIATION_WINDOW_MS } from '../shared/initiationAccess';

const { auth, db } = services();
const records = new Map<string, any>();
let progressionReads = 0;
const ref = (key: string): any => ({ key,
  get: async () => ({ exists: records.has(key), data: () => structuredClone(records.get(key)) }),
  set: async (value: any, options?: any) => { records.set(key, structuredClone(options?.merge ? { ...records.get(key), ...value } : value)); },
  update: async (value: any) => { records.set(key, { ...records.get(key), ...value }); },
  delete: async () => { records.delete(key); },
});
mock.method(db, 'collection', (name: string) => ({ doc: (id: string) => ref(`${name}/${id}`), where: (field: string, _operator: string, value: any) => ({ get: async () => { if (name === 'levelTestAttempts') progressionReads++; return ({ docs: [...records.entries()].filter(([key, record]) => key.startsWith(name + '/') && record[field] === value).map(([,record]) => ({ data: () => structuredClone(record) })) }); } }) }));
mock.method(db, 'runTransaction', async (callback: any) => {
  const writes: any[] = [];
  const result = await callback({ get: (r: any) => r.get(), set: (r: any, value: any, options?: any) => writes.push(() => r.set(value, options)), update: (r: any, value: any) => writes.push(() => r.update(value)), delete: (r: any) => writes.push(() => r.delete()) });
  for (const write of writes) await write();
  return result;
});
mock.method(auth, 'getUser', async () => ({ metadata: { creationTime: new Date().toISOString() } }));
let signInTime = Math.floor(Date.now() / 1000);
mock.method(auth, 'verifyIdToken', async (token: string, checkRevoked: boolean) => {
  assert.equal(checkRevoked, true);
  if (token === 'expired') throw Object.assign(new Error(), { code: 'auth/id-token-expired' });
  if (token === 'revoked') throw Object.assign(new Error(), { code: 'auth/id-token-revoked' });
  if (token === 'configuration') throw Object.assign(new Error(), { code: 'app/invalid-credential' });
  return { firebase: { sign_in_provider: token === 'custom-user' ? 'custom' : 'google.com' }, uid: token, appSessionId: token, role: 'particulier', email: `${token}@example.com`, auth_time: signInTime };
});
const originalFetch = globalThis.fetch;
let sentCode = '';
let deliveryOk = true;
let recipient: any;
mock.method(globalThis, 'fetch', async (url: any, options: any) => {
  if (String(url).startsWith('https://api.resend.com/')) {
    const body = JSON.parse(options.body);
    recipient = body.to;
    sentCode = body.text.match(/\d{6}/)?.[0] || '';
    return new Response('{}', { status: deliveryOk ? 200 : 503 });
  }
  return originalFetch(url, options);
});
process.env.RESEND_API_KEY = 'test-key-never-sent';
process.env.INITIATION_ENFORCE_DEADLINE = 'true';
process.env.AUTH_EMAIL_FROM = 'Academia <otp@example.com>';
const app = express(); app.use(express.json()); app.use('/api', initiationNotificationsRouter); app.use('/api', authRouter);
app.get('/api/private', authenticate, (_req, res) => res.json({ ok: true }));
const server = app.listen(0, '127.0.0.1');
await new Promise<void>(resolve => server.once('listening', resolve));
const base = `http://127.0.0.1:${(server.address() as any).port}/api`;
const request = (path: string, token?: string, body?: any) => {
  if (token) records.set(`authSessions/${token}`, { uid: token, role: 'particulier', authTime: signInTime, issuedAt:Date.now(), lastActivityAt:Date.now(), expiresAt: Date.now() + 60000, version: 0 });
  return originalFetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
};
after(() => { server.close(); mock.restoreAll(); delete process.env.RESEND_API_KEY; delete process.env.AUTH_EMAIL_FROM; delete process.env.INITIATION_ENFORCE_DEADLINE; });

test('the countdown uses registration even without email configuration and never trusts editable joinDate', async () => {
  const registeredAt = Date.now() - 2 * 86400000;
  records.set('users/pending', { id: 'pending', role: 'particulier', joinDate: new Date().toISOString() });
  records.set('authAccounts/pending', { registeredAt, initiationExpiresAt: Date.now() + INITIATION_WINDOW_MS });
  delete process.env.AUTH_EMAIL_FROM;
  delete process.env.RESEND_API_KEY;
  try {
    const response = await request('/auth/session', 'pending');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).initiation.expiresAt, registeredAt + INITIATION_WINDOW_MS);
    assert.equal(records.get('authAccounts/pending').initiationStartedAt, registeredAt);
    assert.equal(records.get('authAccounts/pending').initiationExpiresAt, undefined);
  } finally { process.env.AUTH_EMAIL_FROM = 'Academia <otp@example.com>'; process.env.RESEND_API_KEY = 'test-key-never-sent'; }
});
test('countdown-only mode keeps expired learners connected and preserves credentials', async () => {
  process.env.INITIATION_ENFORCE_DEADLINE = 'false';
  const registeredAt = Date.now() - INITIATION_WINDOW_MS - 1000;
  records.set('users/countdown', { id: 'countdown', role: 'particulier' });
  records.set('authAccounts/countdown', { registeredAt, initiationExpiresAt: registeredAt + INITIATION_WINDOW_MS, passwordHash: 'preserve' });
  try {
    const response = await request('/auth/session', 'countdown');
    assert.equal(response.status, 200);
    const access = (await response.json()).initiation;
    assert.equal(access.expiresAt, registeredAt + INITIATION_WINDOW_MS);
    assert.equal(access.expired, false);
    assert.equal(access.enforced, false);
    assert.equal(records.get('authAccounts/countdown').initiationExpiresAt, undefined);
    assert.equal(records.get('authAccounts/countdown').passwordHash, 'preserve');
  } finally { process.env.INITIATION_ENFORCE_DEADLINE = 'true'; }
});
test('a legacy account derives its immutable registration date from Firebase metadata', async () => {
  const registeredAt = Date.now() - 3 * 86400000;
  records.set('users/legacy', { id: 'legacy', role: 'particulier', joinDate: new Date().toISOString() });
  const getUser = auth.getUser;
  const temporary = mock.method(auth, 'getUser', async () => ({ metadata: { creationTime: new Date(registeredAt).toISOString() } }));
  try {
    const response = await request('/auth/session', 'legacy');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).initiation.expiresAt, registeredAt + INITIATION_WINDOW_MS);
  } finally { temporary.mock.restore(); }
});

test('five-day initiation deadline survives login, blocks access and renews only with a delivered one-use OTP', async () => {
  records.set('users/learner', { id: 'learner', role: 'particulier', twoFactorEnabled: false, completedLessonsByCourse: { 'INIT-01': [0,1] } });
  records.set('authAccounts/learner', { passwordHash: 'preserve-me', version: 0 });
  const before = Date.now();
  assert.equal((await request('/auth/session', 'learner')).status, 200);
  const first = records.get('authAccounts/learner');
  assert.ok(first.initiationExpiresAt >= before + INITIATION_WINDOW_MS);
  assert.equal(first.passwordHash, 'preserve-me');
  signInTime++;
  await request('/auth/session', 'learner');
  assert.equal(records.get('authAccounts/learner').initiationExpiresAt, first.initiationExpiresAt);
  records.set('authAccounts/learner', { ...first, registeredAt: Date.now() - INITIATION_WINDOW_MS - 1000 });
  const blocked = await request('/private', 'learner');
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).reason, 'INITIATION_EXPIRED');
  assert.equal((await request('/2fa/send', 'learner', { enroll: false })).status, 200);
  const code = sentCode;
  assert.equal((await request('/2fa/verify', 'learner', { code: '000000' })).status, 400);
  assert.equal((await request('/private', 'learner')).status, 403);
  assert.equal((await request('/2fa/verify', 'learner', { code })).status, 200);
  assert.equal((await request('/2fa/verify', 'learner', { code })).status, 400);
  assert.equal((await request('/private', 'learner')).status, 200);
  assert.ok(records.get('authAccounts/learner').initiationExpiresAt >= Date.now() + INITIATION_WINDOW_MS - 2000);
  assert.equal(records.get('users/learner').twoFactorEnabled, false);
  assert.deepEqual(records.get('users/learner').completedLessonsByCourse, { 'INIT-01': [0,1] });
  assert.equal(records.get('authAccounts/learner').passwordHash, 'preserve-me');
});
test('a verified passing attempt removes the initiation deadline; editable profile levels do not', async () => {
  records.set('users/graduate', { id: 'graduate', role: 'particulier', niveauValidation: 'Avancé' });
  records.set('authAccounts/graduate', { registeredAt: Date.now() - INITIATION_WINDOW_MS - 1000 });
  assert.equal((await request('/private', 'graduate')).status, 403);
  records.set('levelTestAttempts/pass', { profileId: 'graduate', level: 'Initiation', passed: true });
  assert.equal((await request('/private', 'graduate')).status, 200);
  assert.equal(records.get('authAccounts/graduate').initiationComplete, true);
});

test('expired and revoked JWTs produce 401; configuration failures produce 503', async () => {
  assert.equal((await request('/private')).status, 401);
  assert.equal((await request('/private', 'expired')).status, 401);
  assert.equal((await request('/private', 'revoked')).status, 401);
  const failure = await request('/private', 'configuration');
  assert.equal(failure.status, 503);
  assert.equal((await failure.json()).code, 'AUTH_UNAVAILABLE');
});
test('signed custom bridge tokens work only with their matching live application session', async () => {
  assert.equal((await request('/private', 'custom-user')).status, 200);
  records.set('authSessions/custom-user', { uid: 'someone-else', role: 'particulier', authTime: signInTime, expiresAt: Date.now() + 60000, version: 0 });
  assert.equal((await originalFetch(base + '/private', { headers: { Authorization: 'Bearer custom-user' } })).status, 401);
});
test('MFA is enforced before private access, including restoration of a Firebase session', async () => {
  records.set('users/alice', { twoFactorEnabled: true });
  assert.equal((await request('/auth/session', 'alice')).status, 403);
  assert.equal((await request('/private', 'alice')).status, 403);
  assert.equal((await request('/2fa/send', undefined, {})).status, 401);
});
test('challenge uses JWT email, hides the code, limits resend, verifies once and binds to sign-in', async () => {
  const send = await request('/2fa/send', 'alice', { email: 'attacker@example.com' });
  assert.equal(send.status, 200);
  assert.deepEqual(recipient, ['alice@example.com']);
  assert.deepEqual(await send.json(), { ok: true });
  assert.equal('code' in records.get('mfaChallenges/alice'), false);
  assert.equal((await request('/2fa/send', 'alice', {})).status, 429);
  const wrong = sentCode === '000000' ? '111111' : '000000';
  assert.equal((await request('/2fa/verify', 'alice', { code: wrong })).status, 400);
  assert.equal((await request('/2fa/verify', 'bob', { code: sentCode })).status, 400);
  assert.equal((await request('/2fa/verify', 'alice', { code: sentCode })).status, 200);
  assert.equal((await request('/private', 'alice')).status, 200);
  assert.equal((await request('/2fa/verify', 'alice', { code: sentCode })).status, 400);
  signInTime++;
  assert.equal((await request('/private', 'alice')).status, 403);
});
test('five failed attempts and expired challenges cannot be verified', async () => {
  records.set('users/carol', { twoFactorEnabled: true });
  await request('/2fa/send', 'carol', {});
  const code = sentCode;
  for (let n = 0; n < 5; n++) assert.equal((await request('/2fa/verify', 'carol', { code: '000000' })).status, 400);
  assert.equal((await request('/2fa/verify', 'carol', { code })).status, 400);
  const challenge = records.get('mfaChallenges/carol');
  records.set('mfaChallenges/carol', { ...challenge, attempts: 0, expiresAt: Date.now() - 1 });
  assert.equal((await request('/2fa/verify', 'carol', { code })).status, 400);
});
test('delivery failures cannot activate MFA or leave a usable challenge', async () => {
  records.set('users/dan', { twoFactorEnabled: false });
  deliveryOk = false;
  assert.equal((await request('/2fa/send', 'dan', { enroll: true })).status, 503);
  assert.equal(records.has('mfaChallenges/dan'), false);
  assert.equal(records.get('users/dan').twoFactorEnabled, false);
  deliveryOk = true;
});
test('MFA enrollment only activates after a delivered code is confirmed; disabling requires verified session', async () => {
  records.set('users/eve', { twoFactorEnabled: false });
  assert.equal((await request('/2fa/send', 'eve', { enroll: true })).status, 200);
  assert.equal(records.get('users/eve').twoFactorEnabled, false);
  assert.equal((await request('/2fa/verify', 'eve', { code: sentCode })).status, 200);
  assert.equal(records.get('users/eve').twoFactorEnabled, true);
  records.delete('mfaSessions/eve');
  assert.equal((await request('/auth/mfa', 'eve', { enabled: false })).status, 403);
  records.set('mfaSessions/eve', { authTime: signInTime, expiresAt: Date.now() + 10000 });
  assert.equal((await request('/auth/mfa', 'eve', { enabled: false })).status, 200);
  assert.equal(records.get('users/eve').twoFactorEnabled, false);
});
test('enrollment requires recent sign-in; MFA proof expires independently of the JWT', async () => {
  records.set('users/frank', { twoFactorEnabled: false });
  const recent = signInTime; signInTime -= 600;
  assert.equal((await request('/2fa/send', 'frank', { enroll: true })).status, 401);
  signInTime = recent;
  records.set('users/frank', { twoFactorEnabled: true });
  records.set('mfaSessions/frank', { authTime: signInTime, expiresAt: Date.now() - 1 });
  assert.equal((await request('/private', 'frank')).status, 403);
});

test('expiry email is sent once per deadline, retries failures and skips disabled identities', async () => {
  const userMock = mock.method(auth, 'getUser', async (uid: string) => ({ email: uid + '@example.com', disabled: uid === 'disabled-expiry', metadata: { creationTime: new Date().toISOString() } }));
  try {
    for (const uid of ['expiry-email', 'disabled-expiry', 'retry-expiry']) {
      records.set('users/' + uid, { role: 'particulier', name: '<Learner>' });
      records.set('authAccounts/' + uid, { registeredAt: Date.now() - INITIATION_WINDOW_MS - 1000 });
    }
    assert.equal(await notifyInitiationExpiry('expiry-email', 'particulier'), true);
    const account = records.get('authAccounts/expiry-email');
    assert.equal(account.initiationNotifiedExpiresAt, account.initiationExpiresAt);
    assert.equal(await notifyInitiationExpiry('expiry-email', 'particulier'), false);
    assert.equal(await notifyInitiationExpiry('disabled-expiry', 'particulier'), false);
    assert.equal(await notifyInitiationExpiry('expiry-email', 'super_admin'), false);
    deliveryOk = false;
    await assert.rejects(notifyInitiationExpiry('retry-expiry', 'particulier'));
    assert.equal(records.get('authAccounts/retry-expiry').initiationNotifiedExpiresAt, undefined);
    deliveryOk = true;
    records.get('authAccounts/retry-expiry').initiationNotificationLeaseUntil = 0;
    assert.equal(await notifyInitiationExpiry('retry-expiry', 'particulier'), true);
  } finally { userMock.mock.restore(); deliveryOk = true; }
});
test('expiry scan requires its dedicated scheduler credential', async () => {
  assert.equal((await request('/internal/initiation-expiry', undefined, {})).status, 401);
});
test('Gmail configuration enforces the deadline without Resend', async () => {
  delete process.env.RESEND_API_KEY;
  process.env.GMAIL_SMTP_USER = 'test@example.com'; process.env.GMAIL_APP_PASSWORD = 'test-only';
  records.set('users/gmail-expired', { role: 'particulier' });
  records.set('authAccounts/gmail-expired', { registeredAt: Date.now() - INITIATION_WINDOW_MS - 1000 });
  try { assert.equal((await request('/private', 'gmail-expired')).status, 403); }
  finally { delete process.env.GMAIL_SMTP_USER; delete process.env.GMAIL_APP_PASSWORD; process.env.RESEND_API_KEY = 'test-key-never-sent'; }
});

test('a second expiry renews from verification time and cannot restore the previous deadline', async () => {
  const uid = 'repeat-renewal';
  const oldDeadline = Date.now() - 1000;
  records.set('users/' + uid, { role: 'particulier', completedLessonsByCourse: { 'INIT-01': [0] } });
  records.set('authAccounts/' + uid, { registeredAt: oldDeadline - 2 * INITIATION_WINDOW_MS,
    initiationRenewedAt: oldDeadline - INITIATION_WINDOW_MS, initiationRenewalExpiresAt: oldDeadline, initiationExpiresAt: oldDeadline });
  assert.equal((await request('/private', uid)).status, 403);
  assert.equal((await request('/2fa/send', uid, { enroll: false })).status, 200);
  const code = sentCode;
  assert.equal((await request('/2fa/send', uid, { enroll: false })).status, 429);
  assert.equal((await request('/2fa/verify', uid, { code })).status, 200);
  for (let i = 0; i < 3; i++) {
    const response = await request('/auth/session', uid);
    assert.equal(response.status, 200);
    const access = (await response.json()).initiation;
    assert.equal(access.expired, false);
    const account = records.get('authAccounts/' + uid);
    assert.equal(access.expiresAt, account.initiationRenewalExpiresAt);
    assert.equal(access.expiresAt, account.initiationRenewedAt + INITIATION_WINDOW_MS);
  }
});

test('session reuses only its own authenticated progression check without a second database query', async () => {
  for (const uid of ['stage-cache-a', 'stage-cache-b']) {
    records.set('users/' + uid, { role: 'particulier' });
    records.set('authAccounts/' + uid, { registeredAt: Date.now() });
  }
  records.set('levelTestAttempts/stage-cache-b-pass', { profileId: 'stage-cache-b', level: 'Initiation', passed: true });
  progressionReads = 0;
  const first = await request('/auth/session', 'stage-cache-a');
  assert.equal((await first.json()).initiation.stage, 'Initiation');
  assert.equal(progressionReads, 1);
  const second = await request('/auth/session', 'stage-cache-b');
  assert.equal((await second.json()).initiation.stage, 'Approfondi');
  assert.equal(progressionReads, 2);
});
