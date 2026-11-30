/** Tests for admin monitoring (users, sign-ins, all bookings, disabling accounts), the secretary working on a chosen doctor, and the ADMIN_PASSWORD setting. Port 3105. */
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

const PORT = 3105, BASE = `http://127.0.0.1:${PORT}`, DB = '/tmp/medicare-admin.db';
rmSync(DB, { force: true });
const server = spawn(process.execPath, ['server.js'], { cwd: join(import.meta.dirname, '..'), env: { ...process.env, PORT: String(PORT), DB_PATH: DB, ADMIN_PASSWORD: 'Admin-Secret-9' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('listening') && r()));
let passed = 0; const failed = [];
const check = (n, ok, x = '') => { if (ok) { passed++; console.log('PASS ', n); } else { failed.push(n); console.log('FAIL ', n, x); } };
const call = async (method, path, body, token) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await res.text(); let data; try { data = JSON.parse(t); } catch { data = t; } return { status: res.status, data };
};
const loginRes = (e, p = '123456') => call('POST', '/api/auth/login', { email: e, password: p });
const login = async (e, p) => (await loginRes(e, p)).data.token;
try {
  check('admin password comes from ADMIN_PASSWORD', (await loginRes('dyba8561@gmail.com', 'Admin-Secret-9')).status === 200);
  check('the dev password does not open the admin account', (await loginRes('dyba8561@gmail.com', '123456')).status === 401);
  const admin = await login('dyba8561@gmail.com', 'Admin-Secret-9');
  const ahmed = await login('ahmed@example.com'), sec1 = await login('sec1@medicare.test'), salma = await login('salma@medicare.test');

  const users = await call('GET', '/api/admin/users', undefined, admin);
  check('admin lists every user with role and booking count', users.status === 200 && users.data.length > 25 && users.data.every((u) => 'role' in u && 'bookings' in u && 'disabled' in u));
  const me = users.data.find((u) => u.email === 'ahmed@example.com');
  check('last sign-in is recorded', !!me.last_login_at && me.bookings >= 1);
  check('role filter works', (await call('GET', '/api/admin/users?role=secretary', undefined, admin)).data.length === 24);
  check('users list hides password hashes', !JSON.stringify(users.data).includes('scrypt'));
  check('patients cannot list users', (await call('GET', '/api/admin/users', undefined, ahmed)).status === 403);
  check('secretaries cannot list users', (await call('GET', '/api/admin/users', undefined, sec1)).status === 403);
  const all = await call('GET', '/api/admin/appointments', undefined, admin);
  check('admin sees bookings of every clinic', all.status === 200 && all.data.length >= 3 && all.data[0].patient_name && all.data[0].clinic_name);
  check('patients cannot list all bookings', (await call('GET', '/api/admin/appointments', undefined, ahmed)).status === 403);

  check('admin cannot disable himself', (await call('PATCH', `/api/admin/users/${users.data.find((u) => u.role === 'admin').id}/disabled`, { disabled: true }, admin)).status === 400);
  check('disabled needs a true/false value', (await call('PATCH', `/api/admin/users/${me.id}/disabled`, { disabled: 'yes' }, admin)).status === 400);
  check('unknown user is 404', (await call('PATCH', '/api/admin/users/99999/disabled', { disabled: true }, admin)).status === 404);
  check('patients cannot disable anyone', (await call('PATCH', `/api/admin/users/${me.id}/disabled`, { disabled: true }, ahmed)).status === 403);
  check('admin disables a patient', (await call('PATCH', `/api/admin/users/${me.id}/disabled`, { disabled: true }, admin)).status === 200);
  check('the disabled patient is signed out at once', (await call('GET', '/api/me', undefined, ahmed)).status === 401);
  const blocked = await loginRes('ahmed@example.com');
  check('the disabled patient cannot sign in', blocked.status === 403);
  check('admin enables the account again', (await call('PATCH', `/api/admin/users/${me.id}/disabled`, { disabled: false }, admin)).status === 200 && (await loginRes('ahmed@example.com')).status === 200);

  // One dashboard for doctor and secretary: each secretary is linked to exactly ONE doctor (sec1 -> doctor 1).
  const own = await call('GET', '/api/doctor/me', undefined, sec1);
  check('secretary opens the dashboard data of her own doctor', own.status === 200 && own.data.id === 1);
  check('a doctor_id in the request cannot redirect her to another doctor', (await call('GET', '/api/doctor/me?doctor_id=3', undefined, sec1)).data.id === 1);
  const prof = await call('PUT', '/api/doctor/profile', { bio: 'Updated by the secretary', fee: 210, discount_percent: 10 }, sec1);
  check('secretary edits the doctor profile and offer', prof.status === 200 && prof.data.fee === 210 && prof.data.discount_percent === 10);
  check('secretary edits services', (await call('PUT', '/api/doctor/services', { services: [{ name: 'Test service', price: 100, discount_percent: 5 }] }, sec1)).status === 200);
  check('secretary edits working hours', (await call('PUT', '/api/doctor/availability', { days: [{ weekday: 1, enabled: true, start_time: '09:00', end_time: '12:00', slot_minutes: 30 }] }, sec1)).status === 200);
  await call('PUT', '/api/doctor/profile?doctor_id=3', { bio: 'x', fee: 1, discount_percent: 0 }, sec1);
  check('another doctor was not touched', (await call('GET', '/api/doctors/3')).data.fee === 300);
  check('the other doctor of the same clinic is not hers', (await call('GET', '/api/doctor/me', undefined, await login('sec2@medicare.test'))).data.id === 2);
  check('a doctor cannot use doctor_id to reach a colleague', (await call('GET', '/api/doctor/me?doctor_id=2', undefined, salma)).data.id === 1);
  check('patients cannot use the doctor dashboard', (await call('GET', '/api/doctor/me', undefined, await login('ahmed@example.com'))).status === 403);
  // Admin links a new secretary to one doctor; a doctor has at most one secretary.
  const mk = (doctor_id, email) => call('POST', '/api/admin/staff', { full_name: 'New Secretary', email, password: 'password123', doctor_id }, admin);
  check('a doctor with a secretary cannot get a second one', (await mk(1, 'second@t.test')).status === 409);
  check('admin must name a real doctor', (await mk(9999, 'ghost@t.test')).status === 400);
} finally { server.kill(); }
console.log(`\n${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
