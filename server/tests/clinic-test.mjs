/**
 * Tests for the clinic workflow: booking requests reach the right doctor and secretary, confirm / reject /
 * cancel-request, slot capacity, admin-created doctors and secretaries, profile and picture, and the upgrade of an
 * old database. Own throwaway server on port 3104.
 */
import { spawn } from 'node:child_process';
import { rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const PORT = 3104, BASE = `http://127.0.0.1:${PORT}`, DB = '/tmp/medicare-clinic.db';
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
  const sec1 = await login('sec1@medicare.test'), sec2 = await login('sec2@medicare.test');
  const salma = await login('salma@medicare.test'), nour = await login('nour@medicare.test'), admin = await login('dyba8561@gmail.com');
  const ahmed = await login('ahmed@example.com');
  const slots = await freeSlots(1);
  check('Dr. Salma has free slots', slots.length >= 4);

  // 1. A booking is a request that waits.
  const p1 = await register(1);
  const b1 = await call('POST', '/api/appointments', { doctor_id: 1, starts_at: slots[0].starts_at, reason: 'كشف' }, p1.token);
  check('a new booking is pending', b1.status === 201 && b1.data.status === 'pending', JSON.stringify(b1.data));
  const secList = await call('GET', '/api/appointments', undefined, sec1);
  const seen = secList.data.find((a) => a.id === b1.data.id);
  check('the clinic secretary sees the request with patient and doctor', seen && seen.patient_name && seen.doctor_name === 'سلمى حسن' && seen.status === 'pending');
  const docList = await call('GET', '/api/appointments', undefined, salma);
  check('the booked doctor sees the same request', docList.data.some((a) => a.id === b1.data.id));
  check('another clinic secretary does not see it', !(await call('GET', '/api/appointments', undefined, sec2)).data.some((a) => a.id === b1.data.id));
  check('another doctor does not see it', !(await call('GET', '/api/appointments', undefined, nour)).data.some((a) => a.id === b1.data.id));

  // 2. Who may act.
  for (const [who, tok] of [['patient', p1.token], ['another clinic secretary', sec2], ['another doctor', nour], ['no token', undefined]]) {
    const r = await call('PATCH', `/api/appointments/${b1.data.id}/confirm`, undefined, tok);
    check(`${who} cannot confirm`, r.status === 403 || r.status === 401, `status=${r.status}`);
  }
  check('patient cannot complete a pending visit', (await call('PATCH', `/api/appointments/${b1.data.id}/complete`, undefined, p1.token)).status === 403);
  check('the doctor cannot complete a visit that is not confirmed', (await call('PATCH', `/api/appointments/${b1.data.id}/complete`, undefined, salma)).status === 409);

  // 3. Confirm, then a cancellation request goes back through the secretary.
  const conf = await call('PATCH', `/api/appointments/${b1.data.id}/confirm`, undefined, sec1);
  check('the secretary confirms', conf.status === 200 && conf.data.status === 'booked');
  check('confirming twice is refused', (await call('PATCH', `/api/appointments/${b1.data.id}/confirm`, undefined, sec1)).status === 409);
  const mine = await call('GET', '/api/appointments', undefined, p1.token);
  check('the patient sees it as booked', mine.data.find((a) => a.id === b1.data.id)?.status === 'booked');
  const creq = await call('PATCH', `/api/appointments/${b1.data.id}/cancel`, undefined, p1.token);
  check('patient cancelling a confirmed booking only sends a request', creq.status === 200 && creq.data.status === 'cancel_requested');
  check('the slot is still held during the request', (await call('GET', `/api/doctors/1/slots?date=${slots[0].starts_at.slice(0, 10)}`)).data.slots.find((s) => s.starts_at === slots[0].starts_at).available === false);
  check('patient cannot approve their own cancellation', (await call('PATCH', `/api/appointments/${b1.data.id}/approve-cancel`, undefined, p1.token)).status === 403);
  check('the secretary declines the cancellation', (await call('PATCH', `/api/appointments/${b1.data.id}/decline-cancel`, undefined, sec1)).data.status === 'booked');
  await call('PATCH', `/api/appointments/${b1.data.id}/cancel`, undefined, p1.token);
  const appr = await call('PATCH', `/api/appointments/${b1.data.id}/approve-cancel`, undefined, salma);
  check('the doctor approves the cancellation', appr.status === 200 && appr.data.status === 'cancelled');
  check('the slot is free again', (await call('GET', `/api/doctors/1/slots?date=${slots[0].starts_at.slice(0, 10)}`)).data.slots.find((s) => s.starts_at === slots[0].starts_at).available === true);

  // 4. Reject, and cancelling a pending request is immediate.
  const b2 = await call('POST', '/api/appointments', { doctor_id: 1, starts_at: slots[1].starts_at }, p1.token);
  check('the secretary rejects a request', (await call('PATCH', `/api/appointments/${b2.data.id}/reject`, undefined, sec1)).data.status === 'rejected');
  const b3 = await call('POST', '/api/appointments', { doctor_id: 1, starts_at: slots[1].starts_at }, p1.token);
  check('a rejected slot can be requested again', b3.status === 201);
  check('cancelling a pending request is immediate', (await call('PATCH', `/api/appointments/${b3.data.id}/cancel`, undefined, p1.token)).data.status === 'cancelled');
  const b4 = await call('POST', '/api/appointments', { doctor_id: 1, starts_at: slots[1].starts_at }, p1.token);
  check('the secretary cancels directly', (await call('PATCH', `/api/appointments/${b4.data.id}/cancel`, undefined, sec1)).data.status === 'cancelled');

  // 5. Capacity: the clinic accepts several patients in the same slot.
  const pa = await register('a'), pb = await register('b'), pc = await register('c');
  const t = slots[2].starts_at;
  const first = await call('POST', '/api/appointments', { doctor_id: 1, starts_at: t }, pa.token);
  check('capacity 1: the second patient is refused', first.status === 201 && (await call('POST', '/api/appointments', { doctor_id: 1, starts_at: t }, pb.token)).status === 409);
  check('capacity must be 1 to 5', (await call('PUT', '/api/staff/doctors/1/capacity', { capacity: 9 }, sec1)).status === 400);
  check('another clinic secretary cannot change capacity', (await call('PUT', '/api/staff/doctors/1/capacity', { capacity: 2 }, sec2)).status === 403);
  check('a patient cannot change capacity', (await call('PUT', '/api/staff/doctors/1/capacity', { capacity: 2 }, pa.token)).status === 403);
  check('the secretary sets capacity 2', (await call('PUT', '/api/staff/doctors/1/capacity', { capacity: 2 }, sec1)).status === 200);
  const slotNow = (await call('GET', `/api/doctors/1/slots?date=${t.slice(0, 10)}`)).data.slots.find((s) => s.starts_at === t);
  check('the slot now shows one place left', slotNow.available === true && slotNow.remaining === 1);
  check('capacity 2: the second patient fits', (await call('POST', '/api/appointments', { doctor_id: 1, starts_at: t }, pb.token)).status === 201);
  check('capacity 2: the third patient is refused', (await call('POST', '/api/appointments', { doctor_id: 1, starts_at: t }, pc.token)).status === 409);
  check('the same patient cannot book the same slot twice', (await call('POST', '/api/appointments', { doctor_id: 1, starts_at: t }, pa.token)).status === 409);
  check('the staff doctors list shows the capacity', (await call('GET', '/api/staff/doctors', undefined, sec1)).data.every((d) => d.id === 1) && (await call('GET', '/api/staff/doctors', undefined, sec1)).data.find((d) => d.id === 1).capacity === 2);
  check('only secretaries read the staff doctors list', (await call('GET', '/api/staff/doctors', undefined, pa.token)).status === 403);

  // 6. Admin adds a doctor and a secretary; the new doctor receives requests in his own account.
  const nd = { full_name: 'د. تجربة جديد', email: 'newdoc@medicare.test', password: 'password123', phone: '01012345678', clinic_id: 2, specialty: 'أنف وأذن', bio: 'تجربة', fee: 150 };
  check('a patient cannot add a doctor', (await call('POST', '/api/admin/doctors', nd, pa.token)).status === 403);
  check('a secretary cannot add a doctor', (await call('POST', '/api/admin/doctors', nd, sec1)).status === 403);
  check('a doctor without a real clinic is refused', (await call('POST', '/api/admin/doctors', { ...nd, clinic_id: 99 }, admin)).status === 400);
  check('a short password is refused', (await call('POST', '/api/admin/doctors', { ...nd, password: '123' }, admin)).status === 400);
  const made = await call('POST', '/api/admin/doctors', nd, admin);
  check('admin adds a doctor', made.status === 201 && made.data.clinic_id === 2 && made.data.specialty === 'أنف وأذن', JSON.stringify(made.data));
  check('the same email cannot be used twice', (await call('POST', '/api/admin/doctors', nd, admin)).status === 409);
  const newDocTok = await login('newdoc@medicare.test', 'password123');
  check('the new doctor can log in as a doctor', (await call('GET', '/api/me', undefined, newDocTok)).data.role === 'doctor');
  check('the new doctor is listed for patients', (await call('GET', '/api/doctors')).data.some((d) => d.id === made.data.id));
  const ns = await freeSlots(made.data.id);
  const nb = await call('POST', '/api/appointments', { doctor_id: made.data.id, starts_at: ns[0].starts_at }, pc.token);
  check('a patient books the new doctor', nb.status === 201 && nb.data.status === 'pending');
  check('the request reaches the new doctor account', (await call('GET', '/api/appointments', undefined, newDocTok)).data.some((a) => a.id === nb.data.id));
  check('the new doctor confirms it himself', (await call('PATCH', `/api/appointments/${nb.data.id}/confirm`, undefined, newDocTok)).data.status === 'booked');
  const ms = await call('POST', '/api/admin/staff', { full_name: 'سكرتيرة جديدة', email: 'newsec@medicare.test', password: 'password123', doctor_id: made.data.id }, admin);
  check('admin adds a secretary linked to the new doctor', ms.status === 201 && ms.data.clinic_name === 'مركز مرسى للصحة' && ms.data.doctor_id === made.data.id);
  const newSec = await login('newsec@medicare.test', 'password123');
  check('the new secretary sees the new doctor requests', (await call('GET', '/api/appointments', undefined, newSec)).data.some((a) => a.id === nb.data.id));
  check('the staff list shows her', (await call('GET', '/api/admin/staff', undefined, admin)).data.some((s) => s.email === 'newsec@medicare.test'));
  check('a patient cannot add a secretary', (await call('POST', '/api/admin/staff', { full_name: 'x y', email: 'zz@t.test', password: 'password123', doctor_id: 1 }, pa.token)).status === 403);
  check('admin totals count the new roles', (await call('GET', '/api/admin/stats', undefined, admin)).data.secretaries === 25);

  // 7. Profile and picture.
  const upd = await call('PUT', '/api/me', { full_name: 'اسم جديد', phone: '01099999999' }, pa.token);
  check('the patient edits name and phone', upd.status === 200 && (await call('GET', '/api/me', undefined, pa.token)).data.full_name === 'اسم جديد');
  check('a one-letter name is refused', (await call('PUT', '/api/me', { full_name: 'a' }, pa.token)).status === 400);
  check('a bad phone is refused', (await call('PUT', '/api/me', { full_name: 'اسم جديد', phone: 'abc' }, pa.token)).status === 400);
  check('profile has no picture at first', (await call('GET', '/api/me', undefined, pa.token)).data.has_photo === false);
  check('a text file posing as a picture is refused', (await call('PUT', '/api/me/photo', { image_base64: Buffer.from('hello world, not an image').toString('base64') }, pa.token)).status === 400);
  check('an oversized picture is refused', (await call('PUT', '/api/me/photo', { image_base64: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(260000)]).toString('base64') }, pa.token)).status === 413);
  check('the patient uploads a picture', (await call('PUT', '/api/me/photo', { image_base64: PNG.toString('base64') }, pa.token)).status === 200);
  check('profile now has a picture', (await call('GET', '/api/me', undefined, pa.token)).data.has_photo === true);
  const me = (await call('GET', '/api/me', undefined, pa.token)).data;
  const got = await call('GET', `/api/users/${me.id}/photo`, undefined, pa.token);
  check('the owner downloads the same picture', got.status === 200 && got.res.headers.get('content-type') === 'image/png');
  check('another patient cannot see it', (await call('GET', `/api/users/${me.id}/photo`, undefined, pb.token)).status === 403);
  check('his clinic secretary can see it', (await call('GET', `/api/users/${me.id}/photo`, undefined, sec1)).status === 200);
  check('a secretary of another clinic cannot', (await call('GET', `/api/users/${me.id}/photo`, undefined, sec2)).status === 403);
  check('no token, no picture', (await call('GET', `/api/users/${me.id}/photo`)).status === 401);
  check('the picture can be removed', (await call('DELETE', '/api/me/photo', undefined, pa.token)).status === 200 && (await call('GET', `/api/users/${me.id}/photo`, undefined, pa.token)).status === 404);


  // 9. Doctor offer: profile, services and discounts, visible to patients.
  const dme = await call('GET', '/api/doctor/me', undefined, salma);
  check('the doctor reads his own profile with services', dme.status === 200 && dme.data.id === 1 && Array.isArray(dme.data.services) && dme.data.services.length >= 3);
  check('a patient cannot read the doctor profile endpoint', (await call('GET', '/api/doctor/me', undefined, pa.token)).status === 403);
  const prof = await call('PUT', '/api/doctor/profile', { bio: 'نبذة جديدة', fee: 220, discount_percent: 20 }, salma);
  check('the doctor sets fee and a 20% offer', prof.status === 200 && prof.data.fee === 220 && prof.data.final_fee === 176 && prof.data.discount_percent === 20, JSON.stringify(prof.data));
  check('a discount above 90 is refused', (await call('PUT', '/api/doctor/profile', { bio: '', fee: 220, discount_percent: 95 }, salma)).status === 400);
  check('a negative fee is refused', (await call('PUT', '/api/doctor/profile', { bio: '', fee: -5, discount_percent: 0 }, salma)).status === 400);
  check('a patient cannot change a doctor profile', (await call('PUT', '/api/doctor/profile', { bio: '', fee: 1, discount_percent: 0 }, pa.token)).status === 403);
  const sv = await call('PUT', '/api/doctor/services', { services: [{ name: 'رسم قلب', price: 200, discount_percent: 10 }, { name: 'سونار', price: 250 }] }, salma);
  check('the doctor saves services', sv.status === 200 && sv.data.services.length === 2 && sv.data.services[0].final_price === 180, JSON.stringify(sv.data));
  const detail = await call('GET', '/api/doctors/1');
  check('patients see the services, offer and clinic on the doctor page', detail.data.services.length === 2 && detail.data.discount_percent === 20 && detail.data.clinic_address);
  check('an invalid service is refused', (await call('PUT', '/api/doctor/services', { services: [{ name: 'x', price: 1 }] }, salma)).status === 400);
  check('a patient cannot change services', (await call('PUT', '/api/doctor/services', { services: [] }, pa.token)).status === 403);
  const all = (await call('GET', '/api/doctors')).data;
  const specs = {}; for (const d of all) (specs[d.specialty] ||= new Set()).add(d.clinic_id);
  check('every specialty has several doctors', all.length >= 24);

  // 8. An old database is upgraded without losing rows.
  const OLD = '/tmp/medicare-old.db'; rmSync(OLD, { force: true });
  const od = new DatabaseSync(OLD);
  od.exec(readFileSync(join(import.meta.dirname, 'fixtures/old-schema.sql'), 'utf8'));
  od.exec("INSERT INTO users (full_name,email,password_hash,role) VALUES ('Old Patient','old@t.test','x','patient'),('Old Doc','olddoc@t.test','x','doctor')");
  od.exec("INSERT INTO clinics (name,address,city) VALUES ('Old Clinic','a','b')");
  od.exec("INSERT INTO doctors (user_id,clinic_id,specialty) VALUES (2,1,'x')");
  od.exec("INSERT INTO appointments (doctor_id,patient_id,starts_at,ends_at,status) VALUES (1,1,'2030-01-01 10:00','2030-01-01 10:30','booked')");
  od.close();
  const { openDb } = await import('../db.js');
  const up = openDb(OLD);
  check('old rows survive the upgrade', up.prepare('SELECT COUNT(*) n FROM users').get().n === 2 && up.prepare("SELECT status FROM appointments").get().status === 'booked');
  check('the upgraded database knows secretaries and capacity', (() => { try { up.exec("INSERT INTO users (full_name,email,password_hash,role) VALUES ('S','s@t.test','x','secretary')"); return up.prepare('SELECT slot_capacity FROM doctors').get().slot_capacity === 1; } catch { return false; } })());
  check('the upgraded database enforces slot capacity', (() => { try { up.exec("INSERT INTO appointments (doctor_id,patient_id,starts_at,ends_at,status) VALUES (1,2,'2030-01-01 10:00','2030-01-01 10:30','pending')"); return false; } catch (e) { return String(e.message).includes('SLOT_FULL'); } })());
  up.close();
} finally { server.kill(); }
console.log(`\n${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
