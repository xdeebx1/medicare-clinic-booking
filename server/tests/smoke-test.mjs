import { DatabaseSync } from 'node:sqlite';
/**
 * End-to-end test of the MediCare API. Starts the server on a throwaway database,
 * walks through the whole patient journey, and checks every answer.
 *   node smoke-test.mjs
 */
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';

const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;
const DB = '/tmp/medicare-smoke.db';
rmSync(DB, { force: true });

const server = spawn(process.execPath, ['server.js'], {
  cwd: join(import.meta.dirname, '..'),
  env: { ...process.env, PORT: String(PORT), DB_PATH: DB },
  stdio: ['ignore', 'pipe', 'inherit'],
});

let passed = 0;
const failures = [];
const check = (name, ok, extra = '') => {
  if (ok) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL  ${name} ${extra}`);
  }
};

const call = async (method, path, body, token) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};

const waitForServer = async () => {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not start');
};

try {
  await waitForServer();

  const health = await call('GET', '/api/health');
  check('health responds', health.status === 200 && health.body.ok === true);

  const clinics = await call('GET', '/api/clinics');
  check('four demo clinics are seeded', clinics.status === 200 && clinics.body.length === 4, JSON.stringify(clinics.body));

  const doctors = await call('GET', '/api/clinics/1/doctors');
  check('clinic 1 has doctors', doctors.status === 200 && doctors.body.length >= 2);

  const badLogin = await call('POST', '/api/auth/login', { email: 'ahmed@example.com', password: 'wrong' });
  check('wrong password is refused', badLogin.status === 401);

  const login = await call('POST', '/api/auth/login', { email: 'ahmed@example.com', password: '123456' });
  check('demo patient can log in', login.status === 200 && typeof login.body.token === 'string');

  const reg = await call('POST', '/api/auth/register', {
    full_name: 'Second Patient', email: 'second@example.com', password: 'secret123', phone: '+201000000000',
  });
  check('a new patient can register', reg.status === 201 && typeof reg.body.token === 'string');

  const duplicate = await call('POST', '/api/auth/register', {
    full_name: 'Second Patient', email: 'second@example.com', password: 'secret123',
  });
  check('duplicate email is refused', duplicate.status === 409);

  const noAuth = await call('GET', '/api/appointments');
  check('appointments need a token', noAuth.status === 401);

  // Pick the next working day that has free slots.
  const doctorId = doctors.body.find((d) => d.name === 'سلمى حسن').id; // Dr. Salma, whose login is salma@medicare.test
  let date = null;
  let slots = [];
  for (let i = 1; i <= 10 && slots.length === 0; i++) {
    const d = new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
    const r = await call('GET', `/api/doctors/${doctorId}/slots?date=${d}`);
    if (r.status === 200 && r.body.slots.some((s) => s.available)) {
      date = d;
      slots = r.body.slots;
    }
  }
  check('the doctor has free slots on a working day', Boolean(date) && slots.length > 0);

  const free = slots.find((s) => s.available);
  const booking = await call('POST', '/api/appointments',
    { doctor_id: doctorId, starts_at: free.starts_at, reason: 'Headache' }, login.body.token);
  check('booking a free slot works and waits for confirmation', booking.status === 201 && booking.body.status === 'pending', JSON.stringify(booking.body));

  const clash = await call('POST', '/api/appointments',
    { doctor_id: doctorId, starts_at: free.starts_at, reason: 'Same time' }, reg.body.token);
  check('the same slot cannot be booked twice', clash.status === 409, JSON.stringify(clash.body));

  const afterBooking = await call('GET', `/api/doctors/${doctorId}/slots?date=${date}`);
  const sameSlot = afterBooking.body.slots.find((s) => s.starts_at === free.starts_at);
  check('the booked slot shows as unavailable', sameSlot && sameSlot.available === false);

  const mine = await call('GET', '/api/appointments', null, login.body.token);
  check('the patient sees their appointment', mine.status === 200 && mine.body.some((a) => a.id === booking.body.id));

  const notMine = await call('PATCH', `/api/appointments/${booking.body.id}/cancel`, null, reg.body.token);
  check('another patient cannot cancel it', notMine.status === 403);

  const cancelled = await call('PATCH', `/api/appointments/${booking.body.id}/cancel`, null, login.body.token);
  check('the owner can cancel', cancelled.status === 200 && cancelled.body.status === 'cancelled');

  const rebook = await call('POST', '/api/appointments',
    { doctor_id: doctorId, starts_at: free.starts_at, reason: 'Retry' }, reg.body.token);
  check('cancelling frees the slot for someone else', rebook.status === 201);

  const outside = await call('POST', '/api/appointments',
    { doctor_id: doctorId, starts_at: `${date} 03:15`, reason: 'Late night' }, login.body.token);
  check('times outside working hours are refused', outside.status === 400);

  const past = await call('POST', '/api/appointments',
    { doctor_id: doctorId, starts_at: '2020-01-01 09:00', reason: 'Past' }, login.body.token);
  check('past times are refused', past.status === 400);

  const badDate = await call('GET', `/api/doctors/${doctorId}/slots?date=nonsense`);
  check('a malformed date is refused', badDate.status === 400);
  // doctor + admin + review flow (the re-booked visit belongs to the second patient, reg)
  let docToken = null;
  let docList = null;
  for (const email of ['salma', 'hany', 'nour']) {
    const l = await call('POST', '/api/auth/login', { email: `${email}@medicare.test`, password: '123456' });
    const list = await call('GET', '/api/appointments', null, l.body.token);
    if (list.body.some((a) => a.id === rebook.body.id)) { docToken = l.body.token; docList = list; }
  }
  check('doctor sees the visit with the patient name', docList && docList.body.some((a) => a.id === rebook.body.id && a.patient_name));
  const confirmed = await call('PATCH', `/api/appointments/${rebook.body.id}/confirm`, null, docToken);
  check('the doctor confirms the request', confirmed.status === 200 && confirmed.body.status === 'booked');
  const early = await call('POST', `/api/appointments/${rebook.body.id}/review`, { rating: 5 }, reg.body.token);
  check('review is refused before the visit is completed', early.status === 409);
  const patientComplete = await call('PATCH', `/api/appointments/${rebook.body.id}/complete`, null, reg.body.token);
  check('a patient cannot complete a visit', patientComplete.status === 403);
  // The server refuses to complete a visit that has not started, so move this one into the past.
  { const d = new DatabaseSync(DB); d.prepare("UPDATE appointments SET starts_at = '2020-01-01 09:00' WHERE id = ?").run(rebook.body.id); d.close(); }
  const done = await call('PATCH', `/api/appointments/${rebook.body.id}/complete`, null, docToken);
  check('the doctor completes the visit', done.status === 200 && done.body.status === 'completed');
  const rev = await call('POST', `/api/appointments/${rebook.body.id}/review`, { rating: 5, comment: 'Great' }, reg.body.token);
  check('review works after completion', rev.status === 201);
  const dup = await call('POST', `/api/appointments/${rebook.body.id}/review`, { rating: 4 }, reg.body.token);
  check('a second review of the same visit is refused', dup.status === 409);
  const adminLogin = await call('POST', '/api/auth/login', { email: 'dyba8561@gmail.com', password: '123456' });
  const stats = await call('GET', '/api/admin/stats', null, adminLogin.body.token);
  check('admin sees totals', stats.status === 200 && stats.body.completed >= 1 && stats.body.doctors === 24);
  const noStats = await call('GET', '/api/admin/stats', null, login.body.token);
  check('patients cannot see admin totals', noStats.status === 403);
} catch (err) {
  failures.push(`crashed: ${err.message}`);
  console.log(`FAIL  ${err.stack}`);
} finally {
  server.kill();
  rmSync(DB, { force: true });
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('Failed: ' + failures.join(', '));
  process.exit(1);
}
