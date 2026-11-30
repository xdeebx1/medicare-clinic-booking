import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const here = (name) => new URL(name, import.meta.url);

/** Open (or create) the database and make sure every table exists. */
export function openDb(path = process.env.DB_PATH || 'medicare.db') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(readFileSync(here('./schema.sql'), 'utf8'));
  // Older databases were created before clinics had a position: add the columns once.
  const cols = db.prepare('PRAGMA table_info(clinics)').all().map((c) => c.name);
  if (!cols.includes('lat')) db.exec('ALTER TABLE clinics ADD COLUMN lat REAL');
  if (!cols.includes('lon')) db.exec('ALTER TABLE clinics ADD COLUMN lon REAL');
  return db;
}

/** Hash a password: scrypt + a random salt per user. Stored as scrypt$salt$hash. */
export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

/** Compare a typed password with the stored hash without leaking timing. */
export function checkPassword(password, stored) {
  const [scheme, salt, hash] = String(stored).split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

const DEMO_PASSWORD = process.env.DEMO_PASSWORD || '123456';

/** Demo data: two clinics, four doctors, weekly hours, one patient, one booking. */
export function seed(db) {
  const already = db.prepare('SELECT COUNT(*) AS n FROM clinics').get().n;
  if (already > 0) return false;

  const insertClinic = db.prepare(
    'INSERT INTO clinics (name, address, city, phone, description, lat, lon) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const insertUser = db.prepare(
    'INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)'
  );
  const insertDoctor = db.prepare(
    'INSERT INTO doctors (user_id, clinic_id, specialty, bio, consultation_fee) VALUES (?, ?, ?, ?, ?)'
  );
  const insertHours = db.prepare(
    'INSERT INTO doctor_availability (doctor_id, weekday, start_time, end_time, slot_minutes) VALUES (?, ?, ?, ?, ?)'
  );

  insertClinic.run('عيادة النيل', '12 شارع الحرية، سموحة', 'الإسكندرية', '03-555-0111',
    'باطنة وأسرة وأطفال.', 31.2156, 29.9440);
  insertClinic.run('مركز مرسى للصحة', '5 شارع الجمهورية', 'مرسى مطروح', '046-555-0222',
    'جلدية وعظام، الكشف بدون حجز مرحب بيه.', 31.3543, 27.2373);

  const patient = insertUser.run('أحمد ديب', 'ahmed@example.com', '+201283865399',
    hashPassword(DEMO_PASSWORD), 'patient');
  insertUser.run('الإدارة', 'admin@medicare.test', '01000000000', hashPassword(DEMO_PASSWORD), 'admin');
  const doctorUser1 = insertUser.run('سلمى حسن', 'salma@medicare.test', '01000000001',
    hashPassword(DEMO_PASSWORD), 'doctor');
  const doctorUser2 = insertUser.run('هاني فؤاد', 'karim@medicare.test', '01000000002',
    hashPassword(DEMO_PASSWORD), 'doctor');
  const doctorUser3 = insertUser.run('نور عادل', 'nour@medicare.test', '01000000003',
    hashPassword(DEMO_PASSWORD), 'doctor');

  const d1 = insertDoctor.run(doctorUser1.lastInsertRowid, 1, 'باطنة وأسرة',
    'أخصائية باطنة وأسرة، متابعة الضغط والسكر والأمراض المزمنة، وبتتكلم عربي وإنجليزي.', 200);
  const d2 = insertDoctor.run(doctorUser2.lastInsertRowid, 1, 'أطفال',
    'أطفال من الولادة لحد 12 سنة.', 250);
  const d3 = insertDoctor.run(doctorUser3.lastInsertRowid, 2, 'جلدية',
    'الجلد والشعر والأظافر. مواعيد نفس اليوم في أغلب الأيام.', 300);

  // Sunday(0) to Thursday(4) are working days in Egypt.
  for (const weekday of [0, 1, 2, 3, 4]) {
    insertHours.run(d1.lastInsertRowid, weekday, '09:00', '13:00', 30);
    insertHours.run(d2.lastInsertRowid, weekday, '14:00', '18:00', 30);
  }
  for (const weekday of [0, 2, 4]) {
    insertHours.run(d3.lastInsertRowid, weekday, '10:00', '14:00', 20);
  }

  // One existing booking so the app has something to show on first run.
  const today = new Date();
  const date = today.toISOString().slice(0, 10);
  db.prepare(
    'INSERT INTO appointments (doctor_id, patient_id, starts_at, ends_at, reason) VALUES (?, ?, ?, ?, ?)'
  ).run(d1.lastInsertRowid, patient.lastInsertRowid, `${date} 09:00`, `${date} 09:30`, 'كشف');

  return true;
}
