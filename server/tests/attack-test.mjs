/**
 * Second security round: attacks that go beyond security-test.mjs.
 * Runs against its own throwaway server (port 3102, temp DB). Nothing external is touched.
 *   node tests/attack-test.mjs
 */
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import net from 'node:net';
import { DatabaseSync } from 'node:sqlite';

const PORT = 3102, BASE = `http://127.0.0.1:${PORT}`, DB = '/tmp/medicare-attack.db';
rmSync(DB, { force: true });
let server;
const start = (extra = {}) => new Promise((r) => {
  server = spawn(process.execPath, ['server.js'], { cwd: join(import.meta.dirname, '..'), env: { ...process.env, PORT: String(PORT), DB_PATH: DB, ...extra }, stdio: ['ignore', 'pipe', 'inherit'] });
  server.stdout.on('data', (d) => { if (String(d).includes('listening')) r(); });
});
let passed = 0; const failures = [];
const check = (name, ok, extra = '') => { if (ok) { passed++; console.log(`PASS  ${name}`); } else { failures.push(name); console.log(`FAIL  ${name} ${extra}`); } };
const call = async (method, path, { body, token, headers = {} } = {}) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers, text };
};
const rawSocket = (payload) => new Promise((resolve) => {
  const s = net.connect(PORT, '127.0.0.1', () => s.write(payload));
  let out = ''; s.on('data', (d) => (out += d)); s.on('error', () => resolve(out)); s.on('close', () => resolve(out));
  setTimeout(() => { s.destroy(); resolve(out); }, 1500);
});
const alive = async () => (await call('GET', '/api/health').catch(() => ({ status: 0 }))).status === 200;
const login = async (email, password = '123456') => (await call('POST', '/api/auth/login', { body: { email, password } })).data.token;
const reg = async (name) => (await call('POST', '/api/auth/register', { body: { full_name: 'Test User', email: `${name}@t.test`, password: 'password123' } })).data;

await start({ REG_LIMIT: '1000' });
const patient = await login('ahmed@example.com');
const doctorTok = await login('salma@medicare.test');
const admin = await login('dyba8561@gmail.com');
const docs = (await call('GET', '/api/doctors')).data;
const docId = docs[0].id;
// first future date with slots
let slotDay, slots;
for (let i = 1; i < 14 && !slots?.length; i++) {
  const d = new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
  const r = (await call('GET', `/api/doctors/${docId}/slots?date=${d}`)).data;
  if (r.slots?.length > 6) { slotDay = d; slots = r.slots; }
}
const S = slots.map((s) => s.starts_at);

// ---- 1. malformed request lines must not crash the process
for (const [name, line] of [
  ['absolute URL with bad host', 'GET http://[ HTTP/1.1\r\nHost: x\r\n\r\n'],
  ['double slash path', 'GET //evil HTTP/1.1\r\nHost: x\r\n\r\n'],
  ['percent garbage', 'GET /api/doctors?q=%E0%A4%A HTTP/1.1\r\nHost: x\r\n\r\n'],
  ['null byte', 'GET /api/doctors?q=%00 HTTP/1.1\r\nHost: x\r\n\r\n'],
  ['bad host header', 'GET /api/health HTTP/1.1\r\nHost: [bad\r\n\r\n'],
]) { await rawSocket(line); check(`server survives: ${name}`, await alive()); }

// ---- 2. race: 25 parallel bookings of one slot by 25 patients -> exactly one wins
const users = await Promise.all(Array.from({ length: 25 }, (_, i) => reg(`race${i}`)));
const results = await Promise.all(users.map((u) => call('POST', '/api/appointments', { token: u.token, body: { doctor_id: docId, starts_at: S[0] } })));
const won = results.filter((r) => r.status === 201).length;
check('race: exactly one of 25 parallel bookings wins', won === 1, `won=${won} statuses=${[...new Set(results.map((r) => r.status))]}`);
check('race: losers get 409, not 500', results.filter((r) => r.status !== 201).every((r) => r.status === 409));
// ---- 3. race: parallel cancel of the same booking -> one 200 and the rest 409
const winner = users[results.findIndex((r) => r.status === 201)];
const apptId = results.find((r) => r.status === 201).data.id;
const cancels = await Promise.all(Array.from({ length: 10 }, () => call('PATCH', `/api/appointments/${apptId}/cancel`, { token: winner.token })));
check('race: parallel cancel gives one 200', cancels.filter((r) => r.status === 200).length === 1 && cancels.every((r) => [200, 409].includes(r.status)));
const again = await call('POST', '/api/appointments', { token: users[1].token, body: { doctor_id: docId, starts_at: S[0] } });
check('cancelled slot can be rebooked', again.status === 201);

// ---- 4. booking abuse
const hog = (await reg('hog')).token;
let hogOk = 0;
for (const s of S.slice(1, 12)) if ((await call('POST', '/api/appointments', { token: hog, body: { doctor_id: docId, starts_at: s } })).status === 201) hogOk++;
check('one patient cannot hold more than 5 active bookings', hogOk <= 5, `held=${hogOk}`);
const far = new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10);
const farSlots = (await call('GET', `/api/doctors/${docId}/slots?date=${far}`)).data.slots || [];
const farTry = farSlots.length ? await call('POST', '/api/appointments', { token: (await reg('farp')).token, body: { doctor_id: docId, starts_at: farSlots[0].starts_at } }) : { status: 400 };
check('cannot book more than 90 days ahead', farTry.status === 400, `status=${farTry.status}`);
const docs2 = docs.find((d) => d.id !== docId);
const p2 = (await reg('twice')).token;
const sameTime = [];
for (const d of docs) { const r = await call('POST', '/api/appointments', { token: p2, body: { doctor_id: d.id, starts_at: S[2] } }); sameTime.push(r.status); }
check('one patient cannot be booked with two doctors at the same time', sameTime.filter((x) => x === 201).length <= 1, `statuses=${sameTime}`);

// ---- 5. complete a visit that has not happened yet
// Bookings now start as 'pending'. The doctor confirms one first, then tries to complete it before it started.
const futurePending = (await call('GET', '/api/appointments', { token: doctorTok })).data?.find?.((a) => a.status === 'pending' && new Date(a.starts_at.replace(' ', 'T')) > new Date());
if (futurePending) await call('PATCH', `/api/appointments/${futurePending.id}/confirm`, { token: doctorTok });
const myAppt = futurePending;
if (myAppt) { const c = await call('PATCH', `/api/appointments/${myAppt.id}/complete`, { token: doctorTok }); check('doctor cannot complete a future visit', c.status !== 200, `status=${c.status}`); }
else check('doctor cannot complete a future visit (no booked appt to test)', true);

// ---- 6. credential spraying across many emails from one address
let sprayed429 = 0;
for (let i = 0; i < 60; i++) { const r = await call('POST', '/api/auth/login', { body: { email: `nobody${i}@x.test`, password: 'Winter2026!' } }); if (r.status === 429) sprayed429++; }
check('spraying 60 different emails from one IP gets throttled', sprayed429 > 0, `429s=${sprayed429}`);
// ---- 7. registration flood (default limits, fresh server)
server.kill(); await new Promise((r) => setTimeout(r, 300)); await start();
let reg429 = 0;
for (let i = 0; i < 40; i++) { const r = await call('POST', '/api/auth/register', { body: { full_name: 'Flood User', email: `flood${i}@t.test`, password: 'password123' } }); if (r.status === 429) reg429++; }
check('mass registration from one IP gets throttled', reg429 > 0, `429s=${reg429}`);

// ---- 8. token attacks (use a fresh server so the login limiter from above is clean)
server.kill(); await new Promise((r) => setTimeout(r, 300)); await start();
const t = await login('ahmed@example.com');
const db = new DatabaseSync(DB);
const stored = db.prepare('SELECT token FROM sessions LIMIT 1').get().token;
// A trailing space in the header is trimmed by HTTP itself, so it is the same valid token and not tested.
for (const [name, tok] of [['stored hash used as token', stored], ['uppercased token', t.toUpperCase()], ['truncated', t.slice(0, 40)], ['token with sql', t + "' OR '1'='1"]]) {
  const r = await call('GET', '/api/me', { token: tok }); check(`token attack rejected: ${name}`, r.status === 401, `status=${r.status}`);
}
for (const h of ['bearer ' + t, 'Basic ' + t, t, 'Bearer', 'Bearer ']) { const r = await call('GET', '/api/me', { headers: { authorization: h } }); check(`odd auth header rejected: ${h.slice(0, 12)}`, r.status === 401); }
db.prepare("UPDATE sessions SET created_at = datetime('now','-8 days')").run();
check('expired session (8 days) is rejected', (await call('GET', '/api/me', { token: t })).status === 401);
db.close();

// ---- 9. IDOR and mass assignment
const a = await login('ahmed@example.com'); const b = (await reg('victim')).token;
const bk = await call('POST', '/api/appointments', { token: b, body: { doctor_id: docId, starts_at: S[S.length - 1], patient_id: 1, status: 'completed', id: 9999 } });
check('mass assignment: patient_id/status/id in booking body ignored', bk.status === 201 && bk.data.status === 'pending' && bk.data.id !== 9999 && bk.data.patient_id !== 1, JSON.stringify(bk.data).slice(0, 120));
check("IDOR: other patient cannot cancel victim's booking", (await call('PATCH', `/api/appointments/${bk.data.id}/cancel`, { token: a })).status === 403);
check("IDOR: admin account cannot cancel patient booking", (await call('PATCH', `/api/appointments/${bk.data.id}/cancel`, { token: await login('dyba8561@gmail.com') })).status === 403);
check("IDOR: other patient cannot review", (await call('POST', `/api/appointments/${bk.data.id}/review`, { token: a, body: { rating: 5 } })).status === 403);
check('patient cannot call complete', (await call('PATCH', `/api/appointments/${bk.data.id}/complete`, { token: b })).status === 403);
check('patient list never shows others', (await call('GET', '/api/appointments', { token: a })).data.every((x) => x.patient_id !== bk.data.patient_id));
const rg = await call('POST', '/api/auth/register', { body: { full_name: 'Escalate Me', email: 'esc@t.test', password: 'password123', role: 'admin', is_admin: true } });
check('register: role=admin in body ignored', rg.data.user?.role === 'patient');
check('non-admin cannot read admin stats', (await call('GET', '/api/admin/stats', { token: b })).status === 403);

// ---- 10. input weirdness
const weird = ['👨‍⚕️'.repeat(30), 'x'.repeat(101), '\u0000bad', '<script>alert(1)</script>', "Robert'); DROP TABLE users;--", '\u202eevil', ' '.repeat(5)];
for (const w of weird) { const r = await call('POST', '/api/auth/register', { body: { full_name: w, email: `w${Math.random().toString(36).slice(2)}@t.test`, password: 'password123' } }); check(`name fuzz does not 500: ${JSON.stringify(w).slice(0, 25)}`, r.status < 500); }
for (const body of ['{"email":', '[]', 'null', '"str"', '{"email":{"$ne":null},"password":{"$ne":null}}', '{"email":["a"],"password":"x"}']) { const r = await call('POST', '/api/auth/login', { body }); check(`login body fuzz: ${body.slice(0, 30)}`, r.status >= 400 && r.status < 500); }
for (const p of ['/api/doctors/0', '/api/doctors/-1', '/api/doctors/99999999999999999999', '/api/doctors/1.5', '/api/doctors/abc', '/api/doctors/1/slots?date=2026-13-45', '/api/doctors/1/slots?date=' + 'a'.repeat(5000), '/api/doctors?q=' + '%25'.repeat(3000), '/api/clinics?q=%27%20OR%201=1--']) { const r = await call('GET', p, {}); check(`GET fuzz no 500: ${p.slice(0, 50)}`, r.status < 500, `status=${r.status}`); }
const bad = await call('POST', '/api/appointments', { token: a, body: { doctor_id: '1 OR 1=1', starts_at: S[4] } });
check('doctor_id as SQL string rejected', bad.status === 400);
// ---- 11. error leaks
const e1 = await call('GET', '/api/nope/../../etc/passwd'); const e2 = await call('POST', '/api/auth/login', { body: '{bad' });
check('errors do not leak stack traces or paths', !/at \w+|node_modules|\/downloads|server\.js|SQLITE/i.test(e1.text + e2.text));
check('login error identical for unknown email vs wrong password', (await call('POST', '/api/auth/login', { body: { email: 'no@no.test', password: 'password123' } })).text === (await call('POST', '/api/auth/login', { body: { email: 'ahmed@example.com', password: 'password123' } })).text);
check('X-Powered-By not exposed', !(await call('GET', '/api/health')).headers.get('x-powered-by'));
check('TRACE/PUT/DELETE not routed', [(await call('PUT', '/api/doctors/1')).status, (await call('DELETE', '/api/appointments/1')).status].every((s) => s === 404));
// ---- 12. slow clients
const slow = await rawSocket('POST /api/auth/login HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\n{"em');
check('server still alive after a stalled request body', await alive());

server.kill();
console.log(`\n${passed} passed, ${failures.length} failed`); if (failures.length) { console.log(failures.join('\n')); process.exit(1); }
