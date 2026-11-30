import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const here = (name) => new URL(name, import.meta.url);

/**
 * Older databases were created before secretaries, pending bookings and slot capacity existed.
 * SQLite cannot change a CHECK rule in place, so for the two tables whose rules changed
 * (users, appointments) we rename the old table, let schema.sql create the new one,
 * copy every row across and drop the old copy. Nothing is lost; new databases skip all of this.
 */
function upgradeOldTables(db, schema) {
  const sqlOf = (t) => db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)?.sql || '';
  const stale = [];
  if (sqlOf('users') && !sqlOf('users').includes("'secretary'")) stale.push('users');
  if (sqlOf('appointments') && !sqlOf('appointments').includes('in_consultation')) stale.push('appointments');
  if (!stale.length) return;
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('PRAGMA legacy_alter_table = ON'); // keep other tables pointing at the NAME users / appointments
  db.exec('BEGIN');
  try {
    for (const t of stale) db.exec(`ALTER TABLE ${t} RENAME TO ${t}_old`);
    db.exec(schema); // creates the new tables (index names still taken by the old ones are skipped)
    for (const t of stale) {
      const oldCols = db.prepare(`PRAGMA table_info(${t}_old)`).all().map((c) => c.name);
      const newCols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
      const common = oldCols.filter((c) => newCols.includes(c)).join(', ');
      db.exec(`INSERT INTO ${t} (${common}) SELECT ${common} FROM ${t}_old`);
      db.exec(`DROP TABLE ${t}_old`);
    }
    db.exec(schema); // now create the indexes and trigger that were skipped
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA legacy_alter_table = OFF');
    db.exec('PRAGMA foreign_keys = ON');
  }
}

/** Open (or create) the database and make sure every table exists. */
export function openDb(path = process.env.DB_PATH || 'medicare.db') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  const schema = readFileSync(here('./schema.sql'), 'utf8');
  // Old databases may lack single columns: add them once (before the upgrade, which copies rows through a trigger that reads them).
  const addColumn = (table, name, ddl) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (cols.length && !cols.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  };
  addColumn('users', 'disabled', 'disabled INTEGER NOT NULL DEFAULT 0');
  addColumn('users', 'last_login_at', 'last_login_at TEXT');
  addColumn('appointments', 'arrived_at', 'arrived_at TEXT');
  addColumn('clinic_staff', 'doctor_id', 'doctor_id INTEGER REFERENCES doctors(id)');
  addColumn('clinics', 'lat', 'lat REAL');
  addColumn('clinics', 'lon', 'lon REAL');
  addColumn('doctors', 'slot_capacity', 'slot_capacity INTEGER NOT NULL DEFAULT 1 CHECK (slot_capacity BETWEEN 1 AND 5)');
  upgradeOldTables(db, schema);
  addColumn('doctors', 'discount_percent', 'discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 90)');
  db.exec(schema);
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

/** Demo data: four clinics, eleven doctors in different specialties, one secretary per clinic, one patient. */
/** The one admin account. Its password comes from the ADMIN_PASSWORD environment variable; 123456 is only the local-dev fallback. */
export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'dyba8561@gmail.com').toLowerCase();

/**
 * Runs at every start. When ADMIN_PASSWORD is set, the admin account exists with that password
 * (created, or its password and role refreshed), so a deployed server never keeps the dev password.
 */
export function ensureAdmin(db) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return false;
  const row = db.prepare('SELECT id FROM users WHERE email = ?').get(ADMIN_EMAIL);
  if (row) db.prepare("UPDATE users SET password_hash = ?, role = 'admin', disabled = 0 WHERE id = ?").run(hashPassword(password), row.id);
  else db.prepare("INSERT INTO users (full_name, email, phone, password_hash, role) VALUES ('الإدارة', ?, NULL, ?, 'admin')").run(ADMIN_EMAIL, hashPassword(password));
  return true;
}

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
  const insertStaff = db.prepare('INSERT INTO clinic_staff (user_id, clinic_id, doctor_id) VALUES (?, ?, ?)');
  const pw = () => hashPassword(DEMO_PASSWORD); // every account gets its own random salt

  insertClinic.run('عيادة النيل', '12 شارع الحرية، سموحة', 'الإسكندرية', '03-555-0111',
    'باطنة وأسرة وأطفال.', 31.2156, 29.9440);
  insertClinic.run('مركز مرسى للصحة', '5 شارع الجمهورية', 'مرسى مطروح', '046-555-0222',
    'جلدية وعظام وباطنة، الكشف بدون حجز مرحب بيه.', 31.3543, 27.2373);
  insertClinic.run('مجمع الأمل الطبي', '20 شارع مصطفى النحاس، مدينة نصر', 'القاهرة', '02-555-0333',
    'نساء وتوليد وقلب وأطفال.', 30.0626, 31.3300);
  insertClinic.run('مركز السلام التخصصي', '8 شارع خالد بن الوليد، ميامي', 'الإسكندرية', '03-555-0444',
    'أسنان وعيون وجلدية.', 31.2690, 30.0030);

  const patient = insertUser.run('أحمد ديب', 'ahmed@example.com', '+201283865399', pw(), 'patient');
  insertUser.run('الإدارة', ADMIN_EMAIL, '01000000000', process.env.ADMIN_PASSWORD ? hashPassword(process.env.ADMIN_PASSWORD) : pw(), 'admin');

  // [name, email, phone, clinic, specialty, bio, fee, working weekdays (0 = Sunday), from, to, slot minutes]
  const doctors = [
    ['سلمى حسن', 'salma@medicare.test', '01000000001', 1, 'باطنة وأسرة', 'أخصائية باطنة وأسرة، متابعة الضغط والسكر والأمراض المزمنة، وبتتكلم عربي وإنجليزي.', 200, [0, 1, 2, 3, 4], '09:00', '13:00', 30],
    ['هاني فؤاد', 'hany@medicare.test', '01000000002', 1, 'أطفال', 'أطفال من الولادة لحد 12 سنة.', 250, [0, 1, 2, 3, 4], '14:00', '18:00', 30],
    ['نور عادل', 'nour@medicare.test', '01000000003', 2, 'جلدية', 'الجلد والشعر والأظافر. مواعيد نفس اليوم في أغلب الأيام.', 300, [0, 2, 4], '10:00', '14:00', 20],
    ['كريم منصور', 'karim.m@medicare.test', '01000000004', 2, 'عظام', 'عظام ومفاصل وإصابات الملاعب، وعلاج طبيعي بعد الكسور.', 280, [1, 3, 4], '16:00', '20:00', 30],
    ['أيمن رشاد', 'ayman@medicare.test', '01000000005', 2, 'باطنة', 'باطنة عامة وجهاز هضمي، كشف وتحاليل ومتابعة.', 180, [0, 1, 2, 3], '10:00', '14:00', 30],
    ['ياسمين عصام', 'yasmin@medicare.test', '01000000006', 3, 'نساء وتوليد', 'متابعة الحمل والولادة وأمراض النساء، ومتابعة بالسونار.', 350, [0, 2, 3], '12:00', '17:00', 30],
    ['عمر الشريف', 'omar@medicare.test', '01000000007', 3, 'قلب', 'قلب وأوعية دموية، رسم قلب وإيكو وضغط.', 400, [1, 2, 4], '15:00', '19:00', 30],
    ['دينا فتحي', 'dina@medicare.test', '01000000008', 3, 'أطفال', 'أطفال وحديثي الولادة، تطعيمات ومتابعة نمو.', 220, [0, 1, 3, 4], '09:00', '13:00', 20],
    ['مروة سعيد', 'marwa@medicare.test', '01000000009', 4, 'أسنان', 'حشو وتنظيف وتقويم وزراعة أسنان.', 250, [0, 1, 2, 3], '13:00', '19:00', 30],
    ['طارق إبراهيم', 'tarek@medicare.test', '01000000010', 4, 'عيون', 'كشف نظر وقاع عين وتصحيح إبصار.', 300, [1, 2, 4], '11:00', '15:00', 30],
    ['هبة جمال', 'heba@medicare.test', '01000000011', 4, 'جلدية', 'جلدية وليزر وحب شباب.', 320, [0, 3, 4], '10:00', '14:00', 30],
    ['وليد عبد الله', 'waleed@medicare.test', '01000000012', 4, 'باطنة', 'باطنة وسكر وغدد صماء، متابعة دورية للمرضى المزمنين.', 200, [0, 2, 3, 4], '16:00', '20:00', 30],
    ['سارة نبيل', 'sara@medicare.test', '01000000013', 4, 'أطفال', 'أطفال وتغذية وحساسية صدر.', 230, [0, 1, 2], '16:00', '20:00', 20],
    ['رامي حلمي', 'ramy@medicare.test', '01000000014', 1, 'جلدية', 'أمراض جلدية وتناسلية وتجميل.', 270, [1, 2, 3], '12:00', '16:00', 30],
    ['أحمد صلاح', 'ahmed.salah@medicare.test', '01000000015', 1, 'عظام', 'عظام وعمود فقري وآلام الظهر.', 300, [0, 2, 4], '17:00', '21:00', 30],
    ['إسلام جابر', 'islam@medicare.test', '01000000016', 3, 'عظام', 'مفاصل وركبة وكتف، ومناظير.', 350, [1, 3], '13:00', '18:00', 30],
    ['نهى عبد الرحمن', 'noha@medicare.test', '01000000017', 1, 'نساء وتوليد', 'حمل وولادة طبيعية وعقم.', 300, [1, 3, 4], '10:00', '14:00', 30],
    ['ريم الشاذلي', 'reem@medicare.test', '01000000018', 4, 'نساء وتوليد', 'نساء وتوليد وسونار رباعي الأبعاد.', 330, [0, 2, 4], '14:00', '18:00', 30],
    ['محمود سامي', 'mahmoud@medicare.test', '01000000019', 1, 'قلب', 'قلب وضغط وقسطرة تشخيصية.', 380, [0, 3], '15:00', '19:00', 30],
    ['شيرين فوزي', 'sherine@medicare.test', '01000000020', 2, 'قلب', 'قلب وأمراض الشرايين، متابعة بعد الجراحة.', 340, [1, 2, 4], '11:00', '15:00', 30],
    ['كريم أنور', 'karim.a@medicare.test', '01000000021', 2, 'أسنان', 'علاج جذور وحشو وتركيبات.', 220, [0, 1, 3], '16:00', '21:00', 30],
    ['جيهان ماهر', 'gehan@medicare.test', '01000000022', 3, 'أسنان', 'تقويم وتجميل أسنان وابتسامة هوليوود.', 300, [0, 2, 4], '12:00', '17:00', 30],
    ['هدى زكريا', 'hoda@medicare.test', '01000000023', 1, 'عيون', 'عيون أطفال وحول وكسل العين.', 260, [0, 2, 3], '10:00', '14:00', 30],
    ['باسم ياسر', 'basem@medicare.test', '01000000024', 3, 'عيون', 'مياه بيضاء ومياه زرقاء وليزك.', 360, [1, 3, 4], '14:00', '18:00', 30],
  ];
  // What each specialty offers besides the consultation: [name, price in EGP].
  const offers = {
    'باطنة': [['قياس ضغط وسكر', 50], ['تحليل سكر تراكمي', 120], ['برنامج متابعة مزمنة', 400]],
    'أطفال': [['تطعيمات', 150], ['متابعة نمو وتغذية', 100], ['علاج حساسية صدر', 180]],
    'جلدية': [['جلسة تقشير', 450], ['علاج حب الشباب', 350], ['جلسة ليزر', 700]],
    'عظام': [['أشعة موجهة', 200], ['جلسة علاج طبيعي', 250], ['حقن مفصلية', 600]],
    'نساء وتوليد': [['سونار', 250], ['باقة متابعة حمل', 900], ['مسحة وفحص دوري', 300]],
    'قلب': [['رسم قلب', 200], ['إيكو على القلب', 500], ['اختبار مجهود', 650]],
    'أسنان': [['تنظيف جير', 300], ['حشو عصب', 700], ['تبييض أسنان', 1500]],
    'عيون': [['قياس نظر', 120], ['فحص قاع العين', 200], ['فحص ليزك', 450]],
  };
  const insertService = db.prepare('INSERT INTO doctor_services (doctor_id, name, price, discount_percent) VALUES (?, ?, ?, ?)');
  const setDiscount = db.prepare('UPDATE doctors SET discount_percent = ? WHERE id = ?');
  const doctorIds = [];
  for (const [name, email, phone, clinic, specialty, bio, fee, days, from, to, slot] of doctors) {
    const u = insertUser.run(name, email, phone, pw(), 'doctor');
    const d = insertDoctor.run(u.lastInsertRowid, clinic, specialty, bio, fee);
    doctorIds.push(Number(d.lastInsertRowid));
    for (const weekday of days) insertHours.run(d.lastInsertRowid, weekday, from, to, slot);
    // Every third doctor has an offer: 15% off the consultation and 10% off one service.
    const offerIndex = doctorIds.length - 1;
    if (offerIndex % 3 === 1) setDiscount.run(15, d.lastInsertRowid);
    (offers[Object.keys(offers).find((k) => specialty.startsWith(k.split(' ')[0]))] || []).forEach(([sname, price], i) =>
      insertService.run(d.lastInsertRowid, sname, price, offerIndex % 3 === 1 && i === 0 ? 10 : 0));
  }

  // One secretary per doctor: sec1@medicare.test works for the first doctor, sec2 for the second, and so on.
  // She sees only that doctor's bookings and works inside his dashboard.
  const secNames = ['منى خالد', 'رانيا سمير', 'ندى حسام', 'إيمان ربيع', 'سمر عادل', 'هالة منير', 'دعاء شريف', 'غادة فاروق', 'شيماء لطفي', 'نجلاء حمدي', 'أميرة سعد', 'لمياء كمال',
    'فاطمة عوض', 'مي حسين', 'سلوى رشدي', 'عبير نصار', 'جيهان مراد', 'وفاء شوقي', 'رشا عزت', 'هدير أمين', 'ولاء بدر', 'آية جمال', 'مريم صابر', 'بسمة وجدي'];
  const allDoctors = db.prepare('SELECT id, clinic_id FROM doctors ORDER BY id').all();
  allDoctors.forEach((dr, i) => {
    const u = insertUser.run(secNames[i % secNames.length], `sec${i + 1}@medicare.test`, `0100000${String(101 + i).padStart(4, '0')}`, pw(), 'secretary');
    insertStaff.run(u.lastInsertRowid, dr.clinic_id, dr.id);
  });

  // Sample bookings so every account has something to show on first run.
  const insertAppt = db.prepare(
    'INSERT INTO appointments (doctor_id, patient_id, starts_at, ends_at, reason, status) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const date = new Date().toISOString().slice(0, 10);
  insertAppt.run(doctorIds[0], patient.lastInsertRowid, `${date} 09:00`, `${date} 09:30`, 'كشف', 'booked');
  // A waiting request and a cancellation request, 3 days from now, at a time Dr. Salma works (09:00 to 13:00).
  const later = new Date(Date.now() + 3 * 86400_000);
  while ([5, 6].includes(later.getUTCDay())) later.setUTCDate(later.getUTCDate() + 1); // skip Friday and Saturday
  const day = later.toISOString().slice(0, 10);
  insertAppt.run(doctorIds[0], patient.lastInsertRowid, `${day} 10:00`, `${day} 10:30`, 'متابعة ضغط', 'pending');
  insertAppt.run(doctorIds[0], patient.lastInsertRowid, `${day} 11:00`, `${day} 11:30`, 'تحاليل', 'cancel_requested');

  return true;
}

/**
 * Placeholder pictures for the demo doctors (seed-photos/<email prefix>.jpg). Only fills doctors that have no picture
 * yet, so an uploaded picture is never replaced. Safe to run on every start.
 */
export function applyDemoPhotos(db) {
  const dir = fileURLToPath(here('./seed-photos'));
  if (!existsSync(dir)) return 0;
  const set = db.prepare("UPDATE users SET photo = ? WHERE email = ? AND role = 'doctor' AND photo IS NULL");
  let n = 0;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.jpg')) continue;
    n += Number(set.run(readFileSync(`${dir}/${f}`), `${f.slice(0, -4)}@medicare.test`).changes);
  }
  return n;
}
