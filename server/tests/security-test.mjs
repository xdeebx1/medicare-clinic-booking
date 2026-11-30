/**
 * Security tests for the MediCare API. Starts the server on a throwaway database and attacks it:
 * missing/forged/expired tokens, role escalation, cross-account access, SQL injection,
 * malformed input, oversized bodies, brute-force logins, CORS and response headers.
 *   node tests/security-test.mjs
 */
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 3101;
const BASE = `http://127.0.0.1:${PORT}`;
const DB = '/tmp/medicare-security.db';
rmSync(DB, { force: true });
const server = spawn(process.execPath, ['server.js'], {
  cwd: join(import.meta.dirname, '..'),
  env: { ...process.env, PORT: String(PORT), DB_PATH: DB },
  stdio: ['ignore', 'pipe', 'inherit'],
});

let passed = 0;
const failures = [];
const check = (name, ok, extra = '') => {
  if (ok) { passed++; console.log(`PASS  ${name}`); }
  else { failures.push(name); console.log(`FAIL  ${name} ${extra}`); }
};
const raw = async (method, path, { body, token, headers = {}, rawBody } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, body: parsed, headers: res.headers };
};
const login = async (email, password = '123456') => (await raw('POST', '/api/auth/login', { body: { email, password } })).body?.token;
const nextWorkday = async (doctorId) => {
  for (let i = 1; i <= 10; i++) {
    const d = new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
    const r = await raw('GET', `/api/doctors/${doctorId}/slots?date=${d}`);
    if (r.body.slots.length) return r.body.slots;
  }
};

try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }

  // ---- 1. authentication required everywhere it should be
  const protectedCalls = [
    ['GET', '/api/me'], ['GET', '/api/appointments'], ['POST', '/api/appointments'],
    ['PATCH', '/api/appointments/1/cancel'], ['PATCH', '/api/appointments/1/complete'],
    ['POST', '/api/appointments/1/review'], ['GET', '/api/admin/stats'], ['POST', '/api/auth/logout'],
  ];
  for (const [m, p] of protectedCalls) {
    const r = await raw(m, p, m === 'GET' ? {} : { body: {} });
    check(`no token -> 401 on ${m} ${p}`, r.status === 401, `got ${r.status}`);
  }
  for (const t of ['abc', '0'.repeat(64), "' OR 1=1 --"]) {
    const r = await raw('GET', '/api/me', { token: t });
    check(`forged token "${t.slice(0, 12)}" -> 401`, r.status === 401);
  }
  const badScheme = await raw('GET', '/api/me', { headers: { authorization: 'Basic abc' } });
  check('wrong auth scheme -> 401', badScheme.status === 401);

  // ---- 2. passwords and tokens at rest
  const ahmed = await login('ahmed@example.com');
  check('demo patient can log in', typeof ahmed === 'string');
  const db = new DatabaseSync(DB);
  const hashes = db.prepare('SELECT password_hash FROM users').all().map((r) => r.password_hash);
  check('passwords are stored as salted scrypt hashes', hashes.every((h) => /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/.test(h)));
  check('no two users share a hash (random salt)', new Set(hashes).size === hashes.length);
  const stored = db.prepare('SELECT token FROM sessions').all().map((r) => r.token);
  check('session tokens are not stored in clear text', !stored.includes(ahmed));
  check('tokens have 256 bits of randomness', /^[0-9a-f]{64}$/.test(ahmed));

  // ---- 3. token expiry and logout
  db.prepare("UPDATE sessions SET created_at = datetime('now', '-8 days')").run();
  const expired = await raw('GET', '/api/me', { token: ahmed });
  check('a token older than 7 days is rejected', expired.status === 401, `got ${expired.status}`);
  const fresh = await login('ahmed@example.com');
  check('logging in again works after expiry', (await raw('GET', '/api/me', { token: fresh })).status === 200);
  await raw('POST', '/api/auth/logout', { token: fresh });
  check('logout kills the token', (await raw('GET', '/api/me', { token: fresh })).status === 401);

  // ---- 4. role escalation and cross-account access
  const evil = await raw('POST', '/api/auth/register', { body: { full_name: 'Eve Adams', email: 'eve@test.com', password: 'password1', role: 'admin' } });
  check('register ignores a requested role', evil.status === 201 && evil.body.user.role === 'patient');
  const eve = evil.body.token;
  const bob = (await raw('POST', '/api/auth/register', { body: { full_name: 'Bob', email: 'bob@test.com', password: 'password2' } })).body.token;
  const salma = await login('salma@medicare.test');
  const karim = await login('karim@medicare.test');
  const admin = await login('admin@medicare.test');
  const doctors = (await raw('GET', '/api/doctors')).body;
  const salmaDoc = doctors.find((d) => d.name.includes('سلمى'));
  const slots = await nextWorkday(salmaDoc.id);
  const booked = await raw('POST', '/api/appointments', { token: eve, body: { doctor_id: salmaDoc.id, starts_at: slots[0].starts_at, reason: 'x' } });
  check('patient can book', booked.status === 201);
  const apptId = booked.body.id;
  check("another patient does not see Eve's appointment", !(await raw('GET', '/api/appointments', { token: bob })).body.some((a) => a.id === apptId));
  check("another patient cannot cancel Eve's appointment", (await raw('PATCH', `/api/appointments/${apptId}/cancel`, { token: bob })).status === 403);
  check("another doctor cannot see Eve's appointment", !(await raw('GET', '/api/appointments', { token: karim })).body.some((a) => a.id === apptId));
  check("another doctor cannot cancel it", (await raw('PATCH', `/api/appointments/${apptId}/cancel`, { token: karim })).status === 403);
  check("another doctor cannot complete it", (await raw('PATCH', `/api/appointments/${apptId}/complete`, { token: karim })).status === 403);
  check('patient cannot complete it', (await raw('PATCH', `/api/appointments/${apptId}/complete`, { token: eve })).status === 403);
  check('admin cannot complete it', (await raw('PATCH', `/api/appointments/${apptId}/complete`, { token: admin })).status === 403);
  check('doctors cannot book', (await raw('POST', '/api/appointments', { token: salma, body: { doctor_id: salmaDoc.id, starts_at: slots[1].starts_at } })).status === 403);
  check('admins cannot book', (await raw('POST', '/api/appointments', { token: admin, body: { doctor_id: salmaDoc.id, starts_at: slots[1].starts_at } })).status === 403);
  check('patients cannot read admin stats', (await raw('GET', '/api/admin/stats', { token: eve })).status === 403);
  check('doctors cannot read admin stats', (await raw('GET', '/api/admin/stats', { token: salma })).status === 403);
  { const d = new DatabaseSync(DB); d.prepare("UPDATE appointments SET starts_at = '2020-01-01 09:00' WHERE id = ?").run(apptId); d.close(); }
  await raw('PATCH', `/api/appointments/${apptId}/complete`, { token: salma });
  check("another patient cannot review Eve's visit", (await raw('POST', `/api/appointments/${apptId}/review`, { token: bob, body: { rating: 1 } })).status === 403);
  const revs = await raw('GET', `/api/doctors/${salmaDoc.id}/reviews`);
  await raw('POST', `/api/appointments/${apptId}/review`, { token: eve, body: { rating: 5, comment: 'ok' } });
  const revs2 = await raw('GET', `/api/doctors/${salmaDoc.id}/reviews`);
  check('public reviews do not expose full patient names', revs2.body.reviews.every((r) => !String(r.patient_name).includes(' ')), JSON.stringify(revs2.body.reviews));

  // ---- 5. SQL injection
  const sqli1 = await raw('POST', '/api/auth/login', { body: { email: "' OR 1=1 --", password: 'x' } });
  check('SQL injection in login email fails', sqli1.status === 401 || sqli1.status === 400);
  const sqli2 = await raw('GET', `/api/doctors?q=${encodeURIComponent("' OR '1'='1")}`);
  check('SQL injection in doctor search returns nothing extra', sqli2.status === 200 && sqli2.body.length === 0);
  const sqli3 = await raw('GET', `/api/clinics?q=${encodeURIComponent("'; DROP TABLE users; --")}`);
  const stillThere = await login('ahmed@example.com');
  check('DROP TABLE injection did nothing', sqli3.status === 200 && typeof stillThere === 'string');
  const sqli4 = await raw('POST', '/api/appointments', { token: bob, body: { doctor_id: '1 OR 1=1', starts_at: slots[2].starts_at } });
  check('non-numeric doctor_id is a 400, not a 500', sqli4.status === 400, `got ${sqli4.status}`);
  const sqli5 = await raw('GET', "/api/doctors/1%20OR%201=1/slots");
  check('non-numeric id in path is not routed', sqli5.status === 404);

  // ---- 6. input validation
  const v = async (name, body, expect = 400) => {
    const r = await raw('POST', '/api/auth/register', { body });
    check(`register rejects ${name}`, r.status === expect, `got ${r.status}`);
  };
  await v('a password under 8 characters', { full_name: 'A', email: 'a1@test.com', password: '1234567' });
  await v('a non-string password', { full_name: 'A', email: 'a2@test.com', password: { a: 1 } });
  await v('a 100k character password (scrypt DoS)', { full_name: 'A', email: 'a3@test.com', password: 'x'.repeat(100000) }, 413);
  await v('a 200 character password', { full_name: 'A', email: 'a3b@test.com', password: 'x'.repeat(200) });
  await v('a malformed email', { full_name: 'A', email: 'not-an-email', password: 'password1' });
  await v('an over-long name', { full_name: 'A'.repeat(500), email: 'a4@test.com', password: 'password1' });
  await v('a non-string name', { full_name: ['a'], email: 'a5@test.com', password: 'password1' });
  await v('an over-long phone', { full_name: 'A', email: 'a6@test.com', password: 'password1', phone: '1'.repeat(80) });
  const badJson = await raw('POST', '/api/auth/login', { rawBody: '{not json' });
  check('invalid JSON is a 400', badJson.status === 400, `got ${badJson.status}`);
  const huge = await raw('POST', '/api/auth/login', { rawBody: JSON.stringify({ email: 'a@b.com', password: 'x'.repeat(2_000_000) }) }).catch(() => ({ status: 413 }));
  check('a 2 MB body is refused (413)', huge.status === 413, `got ${huge.status}`);
  check('server still alive after the huge body', (await raw('GET', '/api/health')).status === 200);
  const rate = await raw('POST', `/api/appointments/${apptId}/review`, { token: eve, body: { rating: 6 } });
  check('rating 6 is refused', rate.status === 400 || rate.status === 409);
  const longReason = await raw('POST', '/api/appointments', { token: bob, body: { doctor_id: salmaDoc.id, starts_at: slots[3].starts_at, reason: 'r'.repeat(5000) } });
  check('a 5000 character reason is refused', longReason.status === 400, `got ${longReason.status}`);
  const emailCase = await raw('POST', '/api/auth/register', { body: { full_name: 'Dup', email: 'BOB@TEST.COM', password: 'password3' } });
  check('email uniqueness ignores case', emailCase.status === 409);

  // ---- 7. login hardening
  const unknown = await raw('POST', '/api/auth/login', { body: { email: 'nobody@test.com', password: 'whatever1' } });
  const wrongPw = await raw('POST', '/api/auth/login', { body: { email: 'bob@test.com', password: 'whatever1' } });
  check('same error for unknown email and wrong password', unknown.status === 401 && wrongPw.status === 401 && unknown.body.error === wrongPw.body.error);
  let limited = false;
  for (let i = 0; i < 15; i++) {
    const r = await raw('POST', '/api/auth/login', { body: { email: 'victim@test.com', password: `guess${i}` } });
    if (r.status === 429) { limited = true; break; }
  }
  check('brute-force logins get 429', limited);
  const right = await raw('POST', '/api/auth/login', { body: { email: 'victim@test.com', password: 'guess0' } });
  check('429 carries a Retry-After header', right.status === 429 && right.headers.get('retry-after') !== null, `got ${right.status}`);

  // ---- 8. headers and CORS
  const h = await raw('GET', '/api/clinics', { headers: { origin: 'https://evil.example' } });
  check('no wildcard CORS by default', h.headers.get('access-control-allow-origin') !== '*');
  check('nosniff header is set', h.headers.get('x-content-type-options') === 'nosniff');
  check('no server banner / x-powered-by', !h.headers.get('x-powered-by'));
  check('responses are not cached', /no-store/.test(h.headers.get('cache-control') || ''));
} catch (err) {
  failures.push(`crashed: ${err.message}`);
  console.log(`FAIL  ${err.stack}`);
} finally {
  server.kill();
  rmSync(DB, { force: true });
}
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) { console.log('Failed: ' + failures.join(' | ')); process.exit(1); }
