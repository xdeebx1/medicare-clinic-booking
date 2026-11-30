/**
 * Tests for the clinic workflow: booking requests reach the right doctor and secretary, confirm / reject /
 * cancel-request, slot capacity, admin-created doctors and secretaries, profile and picture, and the upgrade of an
 * old database. Own throwaway server on port 3104.
 */
import { spawn } from 'node:child_process';
import { rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 3106, BASE = `http://127.0.0.1:${PORT}`, DB = '/tmp/medicare-visits.db';
rmSync(DB, { force: true });
const server = spawn(process.execPath, ['server.js'], { cwd: join(import.meta.dirname, '..'), env: { ...process.env, PORT: String(PORT), DB_PATH: DB }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('listening') && r()));
let passed = 0; const failed = [];
const check = (n, ok, x = '') => { if (ok) { passed++; console.log('PASS ', n); } else { failed.push(n); console.log('FAIL ', n, x); } };
const call = async (method, path, body, token) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await res.text(); let data; try { data = JSON.parse(t); } catch { data = t; } return { status: res.status, data, res };
};
const login = async (e, p = '123456') => (await call('POST', '/api/auth/login', { email: e, password: p })).data.token;
const register = async (n) => (await call('POST', '/api/auth/register', { full_name: 'Patient ' + n, email: `p${n}${Date.now()}@t.test`, password: 'password123' })).data;

// Free slots of doctor 1 (Dr. Salma, clinic 1) on a working day about two weeks ahead.
async function freeSlots(doctorId) {
  for (let i = 10; i < 40; i++) {
    const d = new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
    const r = await call('GET', `/api/doctors/${doctorId}/slots?date=${d}`);
    const free = (r.data.slots || []).filter((s) => s.available);
    if (free.length >= 4) return free;
  }
  return [];
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

try {
  const sec1 = await login('sec1@medicare.test'), salma = await login('salma@medicare.test'), nour = await login('nour@medicare.test'), admin = await login('dyba8561@gmail.com');
  const p1 = await register(1), p2 = await register(2);
  const slots = await freeSlots(1);
  const b = await call('POST', '/api/appointments', { doctor_id: 1, starts_at: slots[0].starts_at, reason: 'صداع' }, p1.token);
  const id = b.data.id;
  check('patient books (pending)', b.status === 201 && b.data.status === 'pending');
  check('secretary confirms and the patient gets a notice', (await call('PATCH', `/api/appointments/${id}/confirm`, undefined, sec1)).status === 200 && (await call('GET', '/api/notifications', undefined, p1.token)).data.some((n) => n.text.includes('تأكيد')));
  check('the doctor cannot start a visit before the patient arrives', (await call('PATCH', `/api/appointments/${id}/start`, undefined, salma)).status === 409);
  check('a patient cannot mark himself arrived', (await call('PATCH', `/api/appointments/${id}/arrive`, undefined, p1.token)).status === 403);
  check('another doctor secretary cannot mark arrival', (await call('PATCH', `/api/appointments/${id}/arrive`, undefined, await login('sec2@medicare.test'))).status === 403);
  check('secretary marks arrived', (await call('PATCH', `/api/appointments/${id}/arrive`, undefined, sec1)).data.status === 'arrived');
  check('arrival sends the patient a notice', (await call('GET', '/api/notifications', undefined, p1.token)).data.length >= 2);
  check('the secretary cannot start the visit', (await call('PATCH', `/api/appointments/${id}/start`, undefined, sec1)).status === 403);
  check('another doctor cannot start it', (await call('PATCH', `/api/appointments/${id}/start`, undefined, nour)).status === 403);
  check('the doctor starts: in consultation', (await call('PATCH', `/api/appointments/${id}/start`, undefined, salma)).data.status === 'in_consultation');
  // privacy while the visit is open
  const form = { complaint: 'صداع', diagnosis: 'إجهاد', notes: 'راحة', tests: 'تحليل دم', followup_date: '2026-12-30', medicines: [{ medicine: 'Panadol', dose: '500mg', times_per_day: 3, duration_days: 5 }] };
  check('doctor saves a draft', (await call('PUT', `/api/visits/${id}`, form, salma)).status === 200);
  check('PRIVACY: secretary cannot read the visit', (await call('GET', `/api/visits/${id}`, undefined, sec1)).status === 403);
  check('PRIVACY: another doctor cannot read it', (await call('GET', `/api/visits/${id}`, undefined, nour)).status === 403);
  check('PRIVACY: admin cannot read it', (await call('GET', `/api/visits/${id}`, undefined, admin)).status === 403);
  check('PRIVACY: another patient cannot read it', (await call('GET', `/api/visits/${id}`, undefined, p2.token)).status === 403);
  check('PRIVACY: the patient cannot read an unsent draft', (await call('GET', `/api/visits/${id}`, undefined, p1.token)).status === 403);
  check('secretary cannot write the visit', (await call('PUT', `/api/visits/${id}`, form, sec1)).status === 403);
  check('the doctor reads his draft', (await call('GET', `/api/visits/${id}`, undefined, salma)).data.diagnosis === 'إجهاد');
  check('the secretary appointments list does not leak the diagnosis', !JSON.stringify((await call('GET', '/api/appointments', undefined, sec1)).data).includes('إجهاد'));
  check('bad medicine is rejected', (await call('PUT', `/api/visits/${id}`, { ...form, medicines: [{ medicine: 'x', times_per_day: 0, duration_days: 1 }] }, salma)).status === 400);
  check('a diagnosis is required to finish', (await call('POST', `/api/visits/${id}/finish`, { ...form, diagnosis: '' }, salma)).status === 400);
  check('secretary cannot finish', (await call('POST', `/api/visits/${id}/finish`, form, sec1)).status === 403);
  const fin = await call('POST', `/api/visits/${id}/finish`, form, salma);
  check('doctor finishes: done and prescription sent', fin.status === 200 && fin.data.status === 'completed' && fin.data.medicines.length === 1);
  check('finishing twice is refused', (await call('POST', `/api/visits/${id}/finish`, form, salma)).status === 409);
  const mine = await call('GET', '/api/prescriptions', undefined, p1.token);
  check('the patient sees the prescription in My prescriptions', mine.data.length === 1 && mine.data[0].medicines[0].medicine === 'Panadol' && mine.data[0].doctor_name);
  check('the patient reads his own sent visit', (await call('GET', `/api/visits/${id}`, undefined, p1.token)).status === 200);
  check('PRIVACY: another patient has no prescriptions', (await call('GET', '/api/prescriptions', undefined, p2.token)).data.length === 0);
  check('PRIVACY: another patient still cannot read it', (await call('GET', `/api/visits/${id}`, undefined, p2.token)).status === 403);
  check('PRIVACY: secretary and doctor have no prescriptions list', (await call('GET', '/api/prescriptions', undefined, sec1)).status === 403);
  check('PRIVACY: secretary still cannot read it after sending', (await call('GET', `/api/visits/${id}`, undefined, sec1)).status === 403);
  check('the patient got the prescription notice', (await call('GET', '/api/notifications', undefined, p1.token)).data.some((n) => n.text.includes('روشتاتي')));
  check('notices need a sign-in', (await call('GET', '/api/notifications')).status === 401);
  // queue order: arrival order, not booking order
  const bA = (await call('POST', '/api/appointments', { doctor_id: 1, starts_at: slots[1].starts_at }, p1.token)).data.id;
  const bB = (await call('POST', '/api/appointments', { doctor_id: 1, starts_at: slots[2].starts_at }, p2.token)).data.id;
  for (const x of [bA, bB]) await call('PATCH', `/api/appointments/${x}/confirm`, undefined, sec1);
  await call('PATCH', `/api/appointments/${bB}/arrive`, undefined, sec1);
  await new Promise((r) => setTimeout(r, 1100));
  await call('PATCH', `/api/appointments/${bA}/arrive`, undefined, sec1);
  const q = (await call('GET', '/api/appointments', undefined, salma)).data.filter((a) => a.status === 'arrived').sort((a, b) => a.arrived_at.localeCompare(b.arrived_at));
  check('waiting queue follows arrival order', q.length === 2 && q[0].id === bB && q[1].id === bA);
} finally { server.kill(); }
console.log(`\n${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
