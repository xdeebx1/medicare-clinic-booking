/** Tests for the admin clinic form and the doctor working-hours endpoints. Own throwaway server on port 3103. */
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

const PORT = 3103, BASE = `http://127.0.0.1:${PORT}`, DB = '/tmp/medicare-staff.db';
rmSync(DB, { force: true });
const server = spawn(process.execPath, ['server.js'], { cwd: join(import.meta.dirname, '..'), env: { ...process.env, PORT: String(PORT), DB_PATH: DB }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('listening') && r()));
let passed = 0; const failed = [];
const check = (n, ok, x = '') => { if (ok) { passed++; console.log('PASS ', n); } else { failed.push(n); console.log('FAIL ', n, x); } };
const call = async (method, path, body, token) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await res.text(); let data; try { data = JSON.parse(t); } catch { data = t; } return { status: res.status, data };
};
const login = async (e) => (await call('POST', '/api/auth/login', { email: e, password: '123456' })).data.token;
try {
  const admin = await login('admin@medicare.test'), doc = await login('salma@medicare.test'), pat = await login('ahmed@example.com');
  const c = { name: 'عيادة الشفاء', address: '3 شارع البحر', city: 'مطروح', phone: '046-123456' };
  check('admin adds a clinic', (await call('POST', '/api/admin/clinics', c, admin)).status === 201);
  check('new clinic is listed', (await call('GET', '/api/clinics')).data.some((x) => x.name === 'عيادة الشفاء'));
  const withPos = await call('POST', '/api/admin/clinics', { ...c, name: 'عيادة الموقع', lat: 31.2, lon: 29.9 }, admin);
  check('clinic keeps its position', withPos.status === 201 && withPos.data.lat === 31.2 && withPos.data.lon === 29.9);
  check('seeded clinics have a position', (await call('GET', '/api/clinics')).data.filter((x) => x.lat != null && x.lon != null).length >= 3);
  check('latitude out of range is refused', (await call('POST', '/api/admin/clinics', { ...c, lat: 95, lon: 10 }, admin)).status === 400);
  check('latitude without longitude is refused', (await call('POST', '/api/admin/clinics', { ...c, lat: 30 }, admin)).status === 400);
  check('text position is refused', (await call('POST', '/api/admin/clinics', { ...c, lat: 'x', lon: 'y' }, admin)).status === 400);
  check('patient cannot add a clinic', (await call('POST', '/api/admin/clinics', c, pat)).status === 403);
  check('doctor cannot add a clinic', (await call('POST', '/api/admin/clinics', c, doc)).status === 403);
  check('no token cannot add a clinic', (await call('POST', '/api/admin/clinics', c)).status === 401);
  check('clinic without a name is refused', (await call('POST', '/api/admin/clinics', { ...c, name: '' }, admin)).status === 400);
  check('clinic with bad phone is refused', (await call('POST', '/api/admin/clinics', { ...c, phone: 'abc' }, admin)).status === 400);
  const av = await call('GET', '/api/doctor/availability', undefined, doc);
  check('doctor reads 7 days of hours', av.status === 200 && av.data.length === 7);
  check('patient cannot read doctor hours', (await call('GET', '/api/doctor/availability', undefined, pat)).status === 403);
  const put = await call('PUT', '/api/doctor/availability', { days: [{ weekday: 1, enabled: true, start_time: '10:00', end_time: '12:00', slot_minutes: 30 }, { weekday: 2, enabled: false }] }, doc);
  check('doctor saves hours', put.status === 200, JSON.stringify(put));
  const after = (await call('GET', '/api/doctor/availability', undefined, doc)).data;
  check('saved hours are read back', after[1].enabled && after[1].start_time === '10:00' && !after[2].enabled);
  check('end before start is refused', (await call('PUT', '/api/doctor/availability', { days: [{ weekday: 1, enabled: true, start_time: '12:00', end_time: '10:00', slot_minutes: 30 }] }, doc)).status === 400);
  check('bad time text is refused', (await call('PUT', '/api/doctor/availability', { days: [{ weekday: 1, enabled: true, start_time: '25:00', end_time: '26:00', slot_minutes: 30 }] }, doc)).status === 400);
  check('duplicate weekday is refused', (await call('PUT', '/api/doctor/availability', { days: [{ weekday: 1, enabled: false }, { weekday: 1, enabled: false }] }, doc)).status === 400);
  check('patient cannot save doctor hours', (await call('PUT', '/api/doctor/availability', { days: [] }, pat)).status === 403);
  check('non-list body is refused', (await call('PUT', '/api/doctor/availability', { days: { weekday: 1 } }, doc)).status === 400);
} finally { server.kill(); }
console.log(`\n${passed} passed, ${failed.length} failed`);
if (failed.length) { console.log('Failed:', failed.join(', ')); process.exit(1); }
