/**
 * MediCare REST API - one file, no npm packages.
 * Runs on Node 22 (it uses the built-in SQLite driver and the built-in HTTP server).
 *
 *   node server.js            -> http://localhost:3000
 *
 * Every endpoint is listed in docs/api.md.
 */
import { createServer } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { openDb, seed, ensureAdmin, applyDemoPhotos, hashPassword, checkPassword } from './db.js';

const PORT = Number(process.env.PORT || 3000);
// Behind a proxy (Render) every request arrives from the proxy's address. With TRUST_PROXY=1 the limiter uses
// the LAST address in X-Forwarded-For, the one added by the proxy closest to us. A client cannot forge that one.
const clientIp = (req) => {
  if (process.env.TRUST_PROXY === '1') {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1];
  }
  return req.socket.remoteAddress;
};
const db = openDb();
// Demo accounts all use the password 123456. Set SEED_DEMO=0 to start with an empty database in production.
if (process.env.SEED_DEMO !== '0' && seed(db)) {
  console.log('Seeded DEMO data. Demo password is DEMO_PASSWORD, or 123456 when it is not set (never do that on the internet).');
}
if (process.env.SEED_DEMO !== '0') applyDemoPhotos(db);
ensureAdmin(db); // after seeding, so a ready database and an empty one both end with the configured admin password

// ---------------------------------------------------------------- helpers
// CORS is off by default: the Android app is not a browser and does not need it.
// Set CORS_ORIGIN=https://your-site.vercel.app to allow that web origin. Several origins: separate them with commas.
// Only an exact match is answered; there is never a wildcard. The site sends its token in the Authorization header, not in cookies.
const CORS_ORIGINS = (process.env.CORS_ORIGIN || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);
const corsFor = (req, res) => {
  const origin = req.headers.origin;
  if (!origin || !CORS_ORIGINS.includes(origin)) return false;
  res.setHeader('access-control-allow-origin', origin);
  res.setHeader('vary', 'origin');
  res.setHeader('access-control-allow-headers', 'content-type, authorization');
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('access-control-max-age', '600');
  return true;
};

const json = (res, status, body, extra = {}) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    ...extra,
  });
  res.end(payload);
};

/** An error a handler can throw to answer with a specific status. */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const MAX_BODY = 100_000; // bytes. Real requests here are under 1 KB.

const readBody = (req, maxBytes = MAX_BODY) =>
  new Promise((resolve, reject) => {
    let size = 0;
    let tooBig = false;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) tooBig = true; // keep draining, store nothing, answer 413 at the end
      else chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooBig) return reject(new HttpError(413, 'Request body is too large'));
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        const value = JSON.parse(text);
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
          return reject(new HttpError(400, 'Body must be a JSON object'));
        }
        resolve(value);
      } catch {
        reject(new HttpError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });

// ---------------------------------------------------------------- validation
const isString = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[0-9+\-\s()]{6,20}$/;
const isId = (v) => Number.isInteger(v) && v > 0;
const bad = (message) => {
  throw new HttpError(400, message);
};

// ---------------------------------------------------------------- rate limiting
// In memory, per client address + email. 8 failed logins in 5 minutes -> 429 for the rest of the window.
const attempts = new Map();
const WINDOW_MS = 5 * 60_000;
const MAX_FAILS = 8;
const limiterKey = (req, email) => `${clientIp(req)}|${String(email).toLowerCase()}`;
function retryAfter(key) {
  const entry = attempts.get(key);
  if (!entry) return 0;
  if (Date.now() - entry.first > WINDOW_MS) { attempts.delete(key); return 0; }
  return entry.fails >= MAX_FAILS ? Math.ceil((WINDOW_MS - (Date.now() - entry.first)) / 1000) : 0;
}
function recordFail(key) {
  const entry = attempts.get(key);
  if (!entry || Date.now() - entry.first > WINDOW_MS) attempts.set(key, { first: Date.now(), fails: 1 });
  else entry.fails++;
}
// Per-address limits so one machine cannot spray many emails or flood registrations.
const ipFails = new Map();   // address -> { first, n }   failed logins across all emails
const ipRegs = new Map();    // address -> { first, n }   registrations
const IP_FAILS_MAX = Number(process.env.FAIL_LIMIT) || 30, IP_FAILS_WINDOW = 5 * 60_000;
const IP_REGS_MAX = Number(process.env.REG_LIMIT) || 20, IP_REGS_WINDOW = 60 * 60_000;
function bump(map, addr, windowMs) {
  const now = Date.now(); const e = map.get(addr);
  if (!e || now - e.first > windowMs) { map.set(addr, { first: now, n: 1 }); return 1; }
  return ++e.n;
}
function over(map, addr, windowMs, max) {
  const e = map.get(addr);
  return !!e && Date.now() - e.first <= windowMs && e.n >= max;
}
setInterval(() => {
  for (const [k, e] of ipFails) if (Date.now() - e.first > IP_FAILS_WINDOW) ipFails.delete(k);
  for (const [k, e] of ipRegs) if (Date.now() - e.first > IP_REGS_WINDOW) ipRegs.delete(k);
  for (const [k, e] of attempts) if (Date.now() - e.first > WINDOW_MS) attempts.delete(k);
}, 60_000).unref();

// ---------------------------------------------------------------- sessions
// Tokens are random 256-bit values. Only their SHA-256 is stored, so a leaked database
// file does not leak usable tokens. A token lives 7 days.
const SESSION_DAYS = 7;
const hashToken = (token) => createHash('sha256').update(token).digest('hex');
function newSession(userId) {
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(hashToken(token), userId);
  db.prepare(`DELETE FROM sessions WHERE created_at < datetime('now', '-${SESSION_DAYS} days')`).run();
  return token;
}

// Statuses that occupy a place in a time slot.
const ACTIVE = "('pending', 'booked', 'cancel_requested', 'arrived', 'in_consultation')";

/** A short in-app notice for one user. */
const notify = (userId, text) => db.prepare('INSERT INTO notifications (user_id, text) VALUES (?, ?)').run(userId, text);

const pad = (n) => String(n).padStart(2, '0');
const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const fromMinutes = (total) => `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;

/** The user behind the "Authorization: Bearer <token>" header, or null. */
function currentUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token || /\s/.test(token)) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, (u.photo IS NOT NULL) AS has_photo, s.token
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token = ? AND u.disabled = 0 AND s.created_at > datetime('now', '-${SESSION_DAYS} days')`
    )
    .get(hashToken(token));
  return row || null;
}

function requireUser(req, res) {
  const user = currentUser(req);
  if (!user) {
    json(res, 401, { error: 'Missing or expired token. Log in again.' });
    return null;
  }
  return user;
}

/**
 * Build the bookable slots of one doctor on one date.
 * Weekly hours (doctor_availability) -> slots -> mark the ones already booked.
 * Nothing is stored: the list is computed every time, so it can never go stale.
 */
function buildSlots(doctorId, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return null;
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const hours = db
    .prepare('SELECT start_time, end_time, slot_minutes FROM doctor_availability WHERE doctor_id = ? AND weekday = ?')
    .all(doctorId, weekday);

  // Pending, booked and cancel_requested bookings all occupy a place in the slot.
  const capacity = db.prepare('SELECT slot_capacity FROM doctors WHERE id = ?').get(doctorId)?.slot_capacity ?? 1;
  const taken = new Map();
  for (const r of db
    .prepare(`SELECT starts_at FROM appointments WHERE doctor_id = ? AND status IN ${ACTIVE} AND starts_at LIKE ?`)
    .all(doctorId, `${date}%`)) taken.set(r.starts_at, (taken.get(r.starts_at) || 0) + 1);

  const slots = [];
  for (const h of hours) {
    for (let m = toMinutes(h.start_time); m + h.slot_minutes <= toMinutes(h.end_time); m += h.slot_minutes) {
      const starts_at = `${date} ${fromMinutes(m)}`;
      slots.push({
        starts_at,
        ends_at: `${date} ${fromMinutes(m + h.slot_minutes)}`,
        available: (taken.get(starts_at) || 0) < capacity,
        remaining: Math.max(0, capacity - (taken.get(starts_at) || 0)),
      });
    }
  }
  return slots.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

const servicesOf = (doctorId) =>
  db.prepare('SELECT id, name, price, discount_percent, ROUND(price * (100 - discount_percent) / 100.0) AS final_price FROM doctor_services WHERE doctor_id = ? ORDER BY id').all(doctorId);

const doctorJson = (row) => ({
  id: row.id,
  user_id: row.user_id,
  has_photo: !!row.has_photo,
  name: row.name,
  specialty: row.specialty,
  bio: row.bio,
  fee: row.consultation_fee,
  clinic_id: row.clinic_id,
  clinic_name: row.clinic_name,
  rating: row.rating ?? null,
  reviews_count: row.reviews_count ?? 0,
  capacity: row.slot_capacity ?? 1,
  discount_percent: row.discount_percent ?? 0,
  final_fee: Math.round(row.consultation_fee * (100 - (row.discount_percent ?? 0)) / 100),
});

const DOCTOR_SELECT = `
  SELECT d.id, d.user_id, u.photo IS NOT NULL AS has_photo, u.full_name AS name, d.specialty, d.bio, d.consultation_fee, d.slot_capacity, d.discount_percent,
         d.clinic_id, c.name AS clinic_name, c.address AS clinic_address, c.phone AS clinic_phone,
         (SELECT ROUND(AVG(rating), 1) FROM reviews r WHERE r.doctor_id = d.id) AS rating,
         (SELECT COUNT(*) FROM reviews r WHERE r.doctor_id = d.id) AS reviews_count
    FROM doctors d
    JOIN users u   ON u.id = d.user_id
    JOIN clinics c ON c.id = d.clinic_id`;

// ---------------------------------------------------------------- routes
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

route('GET', /^\/api\/health$/, (req, res) => json(res, 200, { ok: true, time: new Date().toISOString() }));

route('POST', /^\/api\/auth\/register$/, async (req, res) => {
  if (over(ipRegs, clientIp(req), IP_REGS_WINDOW, IP_REGS_MAX)) {
    return json(res, 429, { error: 'Too many registrations from this address. Try again later.' }, { 'retry-after': '3600' });
  }
  const { full_name, email, password, phone } = await readBody(req);
  if (!isString(full_name, 2, 100)) bad('full_name is required (2 to 100 characters)');
  if (!isString(email, 5, 254) || !EMAIL.test(email.trim())) bad('A valid email is required');
  if (typeof password !== 'string' || password.length < 8) bad('Password must be at least 8 characters');
  if (password.length > 128) bad('Password must be at most 128 characters');
  if (phone !== undefined && phone !== null && (typeof phone !== 'string' || !PHONE.test(phone))) bad('phone looks invalid');

  const mail = email.trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(mail);
  if (exists) return json(res, 409, { error: 'This email is already registered' });

  // The role is never read from the request: every self-registered account is a patient.
  const name = full_name.trim();
  const info = db
    .prepare("INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, 'patient')")
    .run(name, mail, phone || null, hashPassword(password));
  bump(ipRegs, clientIp(req), IP_REGS_WINDOW);
  const token = newSession(info.lastInsertRowid);
  return json(res, 201, {
    token,
    user: { id: Number(info.lastInsertRowid), full_name: name, email: mail, phone: phone || null, role: 'patient' },
  });
});

// A fixed hash to compare against when the email does not exist, so a missing account
// takes as long as a wrong password and cannot be told apart by timing.
const DUMMY_HASH = hashPassword('dummy-password-for-timing');

route('POST', /^\/api\/auth\/login$/, async (req, res) => {
  const { email, password } = await readBody(req);
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return json(res, 400, { error: 'email and password are required' });
  }
  if (email.length > 254 || password.length > 128) return json(res, 401, { error: 'Wrong email or password' });

  if (over(ipFails, clientIp(req), IP_FAILS_WINDOW, IP_FAILS_MAX)) {
    return json(res, 429, { error: 'Too many attempts. Try again later.' }, { 'retry-after': '300' });
  }
  const key = limiterKey(req, email);
  const wait = retryAfter(key);
  if (wait) return json(res, 429, { error: 'Too many attempts. Try again later.' }, { 'retry-after': String(wait) });

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase());
  const ok = checkPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    recordFail(key);
    bump(ipFails, clientIp(req), IP_FAILS_WINDOW);
    return json(res, 401, { error: 'Wrong email or password' });
  }
  if (user.disabled) return json(res, 403, { error: 'This account is disabled. Contact the clinic admin.' });
  attempts.delete(key);
  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);
  const token = newSession(user.id);
  return json(res, 200, {
    token,
    user: { id: user.id, full_name: user.full_name, email: user.email, phone: user.phone, role: user.role },
  });
});

route('POST', /^\/api\/auth\/logout$/, (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(user.token); // user.token is already the stored hash
  json(res, 200, { ok: true });
});

route('GET', /^\/api\/me$/, (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  json(res, 200, { id: user.id, full_name: user.full_name, email: user.email, phone: user.phone, role: user.role, has_photo: !!user.has_photo });
});

route('GET', /^\/api\/clinics$/, (req, res, url) => {
  const q = norm(url.searchParams.get('q'));
  const rows = db.prepare('SELECT * FROM clinics ORDER BY name').all()
    .filter((c) => !q || [c.name, c.city].some((f) => norm(f).includes(q)));
  json(res, 200, rows);
});

route('GET', /^\/api\/clinics\/(\d+)\/doctors$/, (req, res, url, id) => {
  const clinic = db.prepare('SELECT * FROM clinics WHERE id = ?').get(id);
  if (!clinic) return json(res, 404, { error: 'Clinic not found' });
  const rows = db.prepare(`${DOCTOR_SELECT} WHERE d.clinic_id = ? ORDER BY u.full_name`).all(id);
  json(res, 200, rows.map(doctorJson));
});

// Arabic-friendly matching: same letter shapes, no diacritics, case-insensitive ("نسا" finds "نساء وتوليد").
const norm = (s) => String(s || '').toLowerCase()
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/\s+/g, ' ').trim();
route('GET', /^\/api\/doctors$/, (req, res, url) => {
  const q = norm(url.searchParams.get('q'));
  const specialty = norm(url.searchParams.get('specialty'));
  const rows = db.prepare(`${DOCTOR_SELECT} ORDER BY u.full_name`).all().filter((r) =>
    (!specialty || norm(r.specialty).includes(specialty)) &&
    (!q || [r.name, r.specialty, r.clinic_name].some((f) => norm(f).includes(q))));
  json(res, 200, rows.map(doctorJson));
});

route('GET', /^\/api\/doctors\/(\d+)$/, (req, res, url, id) => {
  const row = db.prepare(`${DOCTOR_SELECT} WHERE d.id = ?`).get(id);
  if (!row) return json(res, 404, { error: 'Doctor not found' });
  const hours = db
    .prepare('SELECT weekday, start_time, end_time, slot_minutes FROM doctor_availability WHERE doctor_id = ? ORDER BY weekday, start_time')
    .all(id);
  json(res, 200, { ...doctorJson(row), hours, services: servicesOf(id), clinic_address: row.clinic_address, clinic_phone: row.clinic_phone });
});

route('GET', /^\/api\/doctors\/(\d+)\/slots$/, (req, res, url, id) => {
  const doctor = db.prepare('SELECT id FROM doctors WHERE id = ?').get(id);
  if (!doctor) return json(res, 404, { error: 'Doctor not found' });
  const slots = buildSlots(id, url.searchParams.get('date'));
  if (!slots) return json(res, 400, { error: 'date is required as YYYY-MM-DD' });
  json(res, 200, { doctor_id: Number(id), date: url.searchParams.get('date'), slots });
});

route('GET', /^\/api\/doctors\/(\d+)\/reviews$/, (req, res, url, id) => {
  const rows = db
    .prepare(
      `SELECT r.rating, r.comment, r.created_at, substr(u.full_name, 1, instr(u.full_name || ' ', ' ') - 1) AS patient_name
         FROM reviews r JOIN users u ON u.id = r.patient_id
        WHERE r.doctor_id = ? ORDER BY r.created_at DESC`
    )
    .all(id);
  const avg = rows.length ? rows.reduce((s, r) => s + r.rating, 0) / rows.length : null;
  json(res, 200, { doctor_id: Number(id), average: avg, count: rows.length, reviews: rows });
});

route('POST', /^\/api\/appointments$/, async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (user.role !== 'patient') return json(res, 403, { error: 'Only patients can book appointments' });

  const { doctor_id, starts_at, reason } = await readBody(req);
  if (!isId(doctor_id) || typeof starts_at !== 'string') return json(res, 400, { error: 'doctor_id and starts_at are required' });
  if (reason !== undefined && reason !== null && (typeof reason !== 'string' || reason.length > 500)) {
    return json(res, 400, { error: 'reason must be text up to 500 characters' });
  }
  if (!db.prepare('SELECT id FROM doctors WHERE id = ?').get(doctor_id)) return json(res, 404, { error: 'Doctor not found' });
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(starts_at)) {
    return json(res, 400, { error: 'starts_at must look like 2026-12-01 09:30' });
  }

  // The slot must exist in the doctor's weekly hours, and it must not be in the past.
  const date = starts_at.slice(0, 10);
  const slot = (buildSlots(doctor_id, date) || []).find((s) => s.starts_at === starts_at);
  if (!slot) return json(res, 400, { error: 'This time is outside the doctor working hours' });
  if (new Date(starts_at.replace(' ', 'T') + ':00') <= new Date()) {
    return json(res, 400, { error: 'You cannot book a time in the past' });
  }
  if (new Date(starts_at.replace(' ', 'T') + ':00') > new Date(Date.now() + 90 * 86400_000)) {
    return json(res, 400, { error: 'You can book up to 90 days ahead' });
  }
  const active = db.prepare(`SELECT COUNT(*) AS n FROM appointments WHERE patient_id = ? AND status IN ${ACTIVE} AND starts_at > ?`).get(user.id, new Date().toISOString().slice(0, 16).replace('T', ' ')).n;
  if (active >= 5) return json(res, 409, { error: 'You already have 5 upcoming appointments. Cancel one first.' });

  // One person cannot be in two places at once: no other active booking at the same time, with any doctor.
  if (db.prepare(`SELECT 1 FROM appointments WHERE patient_id = ? AND starts_at = ? AND status IN ${ACTIVE}`).get(user.id, starts_at)) {
    return json(res, 409, { error: 'You already have a booking at this time' });
  }

  try {
    // The new booking starts as 'pending': it waits for the clinic secretary (or the doctor) to confirm it.
    // The trigger in schema.sql refuses the INSERT when the slot is already full.
    const info = db
      .prepare("INSERT INTO appointments (doctor_id, patient_id, starts_at, ends_at, reason, status) VALUES (?, ?, ?, ?, ?, 'pending')")
      .run(doctor_id, user.id, starts_at, slot.ends_at, reason || null);
    const row = db
      .prepare(
        `SELECT a.*, u.full_name AS doctor_name, c.name AS clinic_name
           FROM appointments a
           JOIN doctors d ON d.id = a.doctor_id
           JOIN users u   ON u.id = d.user_id
           JOIN clinics c ON c.id = d.clinic_id
          WHERE a.id = ?`
      )
      .get(info.lastInsertRowid);
    return json(res, 201, row);
  } catch (err) {
    if (String(err.message).includes('SLOT_FULL')) {
      return json(res, 409, { error: 'This slot was just booked by someone else. Pick another time.' });
    }
    if (String(err.message).includes('UNIQUE')) {
      return json(res, 409, { error: 'You already have a booking at this time' });
    }
    throw err;
  }
});

route('GET', /^\/api\/appointments$/, (req, res, url) => {
  const user = requireUser(req, res);
  if (!user) return;
  const status = url.searchParams.get('status') || '';

  // A secretary sees the bookings of the doctor she works for.
  if (user.role === 'secretary') {
    const linked = staffDoctorId(user);
    if (!linked) return json(res, 200, []);
    const rows = db
      .prepare(
        `SELECT a.*, p.full_name AS patient_name, p.phone AS patient_phone,
                du.full_name AS doctor_name, d.specialty, c.name AS clinic_name, c.address
           FROM appointments a
           JOIN users p   ON p.id = a.patient_id
           JOIN doctors d ON d.id = a.doctor_id
           JOIN users du  ON du.id = d.user_id
           JOIN clinics c ON c.id = d.clinic_id
          WHERE d.id = ? AND (? = '' OR a.status = ?)
          ORDER BY a.starts_at DESC LIMIT 500`
      )
      .all(linked, status, status);
    return json(res, 200, rows);
  }

  if (user.role === 'doctor') {
    const doctor = db.prepare('SELECT id FROM doctors WHERE user_id = ?').get(user.id);
    if (!doctor) return json(res, 200, []);
    const rows = db
      .prepare(
        `SELECT a.*, u.full_name AS patient_name, u.phone AS patient_phone, c.name AS clinic_name, du.full_name AS doctor_name, d.specialty
           FROM appointments a JOIN users u ON u.id = a.patient_id
           JOIN doctors d ON d.id = a.doctor_id JOIN users du ON du.id = d.user_id JOIN clinics c ON c.id = d.clinic_id
          WHERE a.doctor_id = ? AND (? = '' OR a.status = ?)
          ORDER BY a.starts_at DESC`
      )
      .all(doctor.id, status, status);
    return json(res, 200, rows);
  }

  const rows = db
    .prepare(
      `SELECT a.*, du.full_name AS doctor_name, d.specialty, c.name AS clinic_name, c.address
         FROM appointments a
         JOIN doctors d  ON d.id = a.doctor_id
         JOIN users du   ON du.id = d.user_id
         JOIN clinics c  ON c.id = d.clinic_id
        WHERE a.patient_id = ? AND (? = '' OR a.status = ?)
        ORDER BY a.starts_at DESC`
    )
    .all(user.id, status, status);
  json(res, 200, rows);
});

/** The one doctor a secretary works for (null if the account is not linked to a doctor). */
const staffDoctorId = (user) => db.prepare('SELECT doctor_id FROM clinic_staff WHERE user_id = ?').get(user.id)?.doctor_id ?? null;

/** Who may manage a booking: the doctor it is with, or the secretary linked to that doctor. */
function canManage(user, appt) {
  const d = db.prepare('SELECT user_id, clinic_id FROM doctors WHERE id = ?').get(appt.doctor_id);
  if (!d) return false;
  if (user.role === 'doctor') return d.user_id === user.id;
  if (user.role === 'secretary') return staffDoctorId(user) === appt.doctor_id;
  return false;
}

/** Common shape of every booking action: load, check who is asking, check the current status, change it. */
function bookingAction(path, { from, to, notice, stamp }) {
  route('PATCH', new RegExp(`^\\/api\\/appointments\\/(\\d+)\\/${path}$`), async (req, res, url, id) => {
    const user = requireUser(req, res);
    if (!user) return;
    const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
    if (!appt) return json(res, 404, { error: 'Appointment not found' });
    if (!canManage(user, appt)) return json(res, 403, { error: 'Only the doctor or the clinic secretary can do this' });
    if (!from.includes(appt.status)) return json(res, 409, { error: `Appointment is already ${appt.status}` });
    db.prepare(`UPDATE appointments SET status = ?${stamp ? ", arrived_at = datetime('now')" : ''} WHERE id = ?`).run(to, id);
    if (notice) notify(appt.patient_id, notice);
    json(res, 200, { ...appt, status: to });
  });
}
bookingAction('confirm', { from: ['pending'], to: 'booked', notice: 'تم تأكيد حجزك' });
bookingAction('arrive', { from: ['booked'], to: 'arrived', stamp: true, notice: 'سجّلنا وصولك، هتدخل للدكتور بالدور' });
bookingAction('reject', { from: ['pending'], to: 'rejected', notice: 'العيادة اعتذرت عن طلب الحجز' });
bookingAction('approve-cancel', { from: ['cancel_requested'], to: 'cancelled', notice: 'تمت الموافقة على إلغاء حجزك' });
bookingAction('decline-cancel', { from: ['cancel_requested'], to: 'booked', notice: 'العيادة رفضت الإلغاء، الحجز لسه مؤكد' });

// Cancel. A patient cancelling a waiting request cancels it at once; cancelling a confirmed booking only
// sends a request that the secretary must approve. The doctor or secretary can cancel directly.
route('PATCH', /^\/api\/appointments\/(\d+)\/cancel$/, async (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!appt) return json(res, 404, { error: 'Appointment not found' });

  if (appt.patient_id === user.id) {
    if (appt.status === 'pending') {
      db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(id);
      return json(res, 200, { ...appt, status: 'cancelled' });
    }
    if (appt.status === 'booked') {
      db.prepare("UPDATE appointments SET status = 'cancel_requested' WHERE id = ?").run(id);
      return json(res, 200, { ...appt, status: 'cancel_requested' });
    }
    return json(res, 409, { error: `Appointment is already ${appt.status}` });
  }
  if (!canManage(user, appt)) return json(res, 403, { error: 'This appointment belongs to someone else' });
  if (!['pending', 'booked', 'cancel_requested'].includes(appt.status)) return json(res, 409, { error: `Appointment is already ${appt.status}` });
  db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(id);
  json(res, 200, { ...appt, status: 'cancelled' });
});

// Only the doctor who owns the visit (or the secretary of his clinic, using the same dashboard) can mark it completed; that unlocks the patient's review.
route('PATCH', /^\/api\/appointments\/(\d+)\/complete$/, async (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!appt) return json(res, 404, { error: 'Appointment not found' });
  if (!canManage(user, appt)) return json(res, 403, { error: 'Only the treating doctor or the clinic secretary can complete a visit' });
  if (appt.status !== 'booked') return json(res, 409, { error: `Appointment is already ${appt.status}` });
  if (new Date(appt.starts_at.replace(' ', 'T') + ':00') > new Date()) return json(res, 409, { error: 'The visit has not started yet' });
  db.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?").run(id);
  json(res, 200, { ...appt, status: 'completed' });
});

// Admin overview: totals for the dashboard.
route('GET', /^\/api\/admin\/stats$/, (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (user.role !== 'admin') return json(res, 403, { error: 'Admins only' });
  const count = (sql) => db.prepare(sql).get().n;
  json(res, 200, {
    patients: count("SELECT COUNT(*) AS n FROM users WHERE role = 'patient'"),
    doctors: count('SELECT COUNT(*) AS n FROM doctors'),
    clinics: count('SELECT COUNT(*) AS n FROM clinics'),
    secretaries: count("SELECT COUNT(*) AS n FROM users WHERE role = 'secretary'"),
    pending: count("SELECT COUNT(*) AS n FROM appointments WHERE status IN ('pending', 'cancel_requested')"),
    booked: count("SELECT COUNT(*) AS n FROM appointments WHERE status = 'booked'"),
    completed: count("SELECT COUNT(*) AS n FROM appointments WHERE status = 'completed'"),
    cancelled: count("SELECT COUNT(*) AS n FROM appointments WHERE status = 'cancelled'"),
  });
});


// ---- Admin: watch everyone. Users with their last sign-in and booking counts, every booking, and a switch to block an account.
route('GET', /^\/api\/admin\/users$/, (req, res, url) => {
  if (!adminOnly(req, res)) return;
  const role = url.searchParams.get('role') || '';
  json(res, 200, db.prepare(
    `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.disabled, u.last_login_at, u.created_at,
            (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = u.id) AS bookings
       FROM users u WHERE (? = '' OR u.role = ?) ORDER BY COALESCE(u.last_login_at, u.created_at) DESC LIMIT 500`).all(role, role)
    .map((r) => ({ ...r, disabled: !!r.disabled })));
});
route('PATCH', /^\/api\/admin\/users\/(\d+)\/disabled$/, async (req, res, url, id) => {
  const admin = adminOnly(req, res);
  if (!admin) return;
  const { disabled } = await readBody(req);
  if (typeof disabled !== 'boolean') bad('disabled must be true or false');
  if (Number(id) === admin.id) bad('You cannot disable your own account');
  const target = db.prepare('SELECT id, role FROM users WHERE id = ?').get(Number(id));
  if (!target) throw new HttpError(404, 'User not found');
  if (target.role === 'admin') bad('Admin accounts cannot be disabled here');
  db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(disabled ? 1 : 0, target.id);
  if (disabled) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id); // signs the person out at once
  json(res, 200, { ok: true });
});
route('GET', /^\/api\/admin\/appointments$/, (req, res) => {
  if (!adminOnly(req, res)) return;
  json(res, 200, db.prepare(
    `SELECT a.*, p.full_name AS patient_name, p.phone AS patient_phone, du.full_name AS doctor_name, d.specialty, c.name AS clinic_name, c.address
       FROM appointments a JOIN users p ON p.id = a.patient_id JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id JOIN clinics c ON c.id = d.clinic_id
      ORDER BY a.starts_at DESC LIMIT 500`).all());
});

// ---- Admin: add a clinic.
route('POST', /^\/api\/admin\/clinics$/, async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (user.role !== 'admin') return json(res, 403, { error: 'Admins only' });
  const body = await readBody(req);
  const { name, address, city, phone, description } = body;
  if (!isString(name, 2, 100)) bad('name is required (2 to 100 characters)');
  if (!isString(address, 2, 200)) bad('address is required (2 to 200 characters)');
  if (!isString(city, 2, 100)) bad('city is required (2 to 100 characters)');
  if (phone !== undefined && phone !== null && (typeof phone !== 'string' || !PHONE.test(phone))) bad('phone looks invalid');
  if (description !== undefined && description !== null && (typeof description !== 'string' || description.length > 500)) bad('description must be text up to 500 characters');
  const { lat, lon } = body;
  const hasPos = lat !== undefined && lat !== null || lon !== undefined && lon !== null;
  if (hasPos && (typeof lat !== 'number' || typeof lon !== 'number' || !(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180))) bad('lat and lon must be numbers (lat -90..90, lon -180..180)');
  const info = db
    .prepare('INSERT INTO clinics (name, address, city, phone, description, lat, lon) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(name.trim(), address.trim(), city.trim(), phone || null, description || null, hasPos ? lat : null, hasPos ? lon : null);
  json(res, 201, { id: Number(info.lastInsertRowid), name: name.trim(), address: address.trim(), city: city.trim(), phone: phone || null, description: description || null, lat: hasPos ? lat : null, lon: hasPos ? lon : null });
});

// ---- Doctor: weekly working hours. weekday 0 = Sunday. One block per day (the app edits one block per day).
// A doctor works on his own record. A secretary works on the record of the ONE doctor she is linked to:
// that is how a single dashboard serves both roles.
const doctorOf = (user) => {
  if (user.role === 'doctor') return db.prepare('SELECT id FROM doctors WHERE user_id = ?').get(user.id);
  if (user.role === 'secretary') { const id = staffDoctorId(user); return id ? db.prepare('SELECT id FROM doctors WHERE id = ?').get(id) : undefined; }
  return undefined;
};
route('GET', /^\/api\/doctor\/availability$/, (req, res, url) => {
  const user = requireUser(req, res);
  if (!user) return;
  const doc = doctorOf(user);
  if (!doc) return json(res, 403, { error: 'Doctors and clinic staff only' });
  const rows = db.prepare('SELECT weekday, start_time, end_time, slot_minutes FROM doctor_availability WHERE doctor_id = ? ORDER BY weekday, start_time').all(doc.id);
  json(res, 200, Array.from({ length: 7 }, (_, d) => {
    const r = rows.find((x) => x.weekday === d);
    return r ? { weekday: d, enabled: true, start_time: r.start_time, end_time: r.end_time, slot_minutes: r.slot_minutes } : { weekday: d, enabled: false, start_time: '09:00', end_time: '13:00', slot_minutes: 30 };
  }));
});
route('PUT', /^\/api\/doctor\/availability$/, async (req, res, url) => {
  const user = requireUser(req, res);
  if (!user) return;
  const doc = doctorOf(user);
  if (!doc) return json(res, 403, { error: 'Doctors and clinic staff only' });
  const { days } = await readBody(req);
  if (!Array.isArray(days) || days.length > 7) bad('send a list of up to 7 days');
  const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  const seen = new Set();
  for (const d of days) {
    if (!d || typeof d !== 'object' || !Number.isInteger(d.weekday) || d.weekday < 0 || d.weekday > 6 || seen.has(d.weekday)) bad('each day needs a different weekday from 0 to 6');
    seen.add(d.weekday);
    if (typeof d.enabled !== 'boolean') bad('enabled must be true or false');
    if (d.enabled) {
      if (!TIME.test(d.start_time || '') || !TIME.test(d.end_time || '')) bad('times must look like 09:00');
      if (toMinutes(d.start_time) >= toMinutes(d.end_time)) bad('end time must be after start time');
      if (![15, 20, 30, 45, 60].includes(d.slot_minutes)) bad('slot_minutes must be 15, 20, 30, 45 or 60');
    }
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const d of days) {
      db.prepare('DELETE FROM doctor_availability WHERE doctor_id = ? AND weekday = ?').run(doc.id, d.weekday);
      if (d.enabled) db.prepare('INSERT INTO doctor_availability (doctor_id, weekday, start_time, end_time, slot_minutes) VALUES (?, ?, ?, ?, ?)').run(doc.id, d.weekday, d.start_time, d.end_time, d.slot_minutes);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  json(res, 200, { ok: true });
});

// ---- Profile: every signed-in user edits their own name and phone and sets a picture.
route('PUT', /^\/api\/me$/, async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { full_name, phone } = await readBody(req);
  if (!isString(full_name, 2, 100)) bad('full_name is required (2 to 100 characters)');
  if (phone !== undefined && phone !== null && phone !== '' && (typeof phone !== 'string' || !PHONE.test(phone))) bad('phone looks invalid');
  db.prepare('UPDATE users SET full_name = ?, phone = ? WHERE id = ?').run(full_name.trim(), phone || null, user.id);
  json(res, 200, { id: user.id, full_name: full_name.trim(), email: user.email, phone: phone || null, role: user.role, has_photo: !!user.has_photo });
});

// The picture arrives as base64 inside JSON (the app shrinks it to about 400 px first). We accept only real
// JPEG or PNG bytes (checked by their first bytes, not by what the client claims) and at most 250 KB.
const MAX_PHOTO = 250_000;
const imageType = (input) => {
  const buf = Buffer.from(input);
  return buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? 'image/jpeg'
  : buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png'
  : null;
};
route('PUT', /^\/api\/me\/photo$/, async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { image_base64 } = await readBody(req, 400_000);
  if (typeof image_base64 !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(image_base64)) bad('image_base64 is required');
  const bytes = Buffer.from(image_base64, 'base64');
  if (bytes.length > MAX_PHOTO) return json(res, 413, { error: 'The picture is too large (250 KB at most)' });
  if (!imageType(bytes)) bad('The picture must be a JPEG or PNG image');
  db.prepare('UPDATE users SET photo = ? WHERE id = ?').run(bytes, user.id);
  json(res, 200, { ok: true });
});
route('DELETE', /^\/api\/me\/photo$/, (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  db.prepare('UPDATE users SET photo = NULL WHERE id = ?').run(user.id);
  json(res, 200, { ok: true });
});
// A doctor's picture by doctor id (what the patient app shows in the doctor list, page and bookings). Signed-in users only.
route('GET', /^\/api\/doctors\/(\d+)\/photo$/, (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const row = db.prepare('SELECT u.photo FROM doctors d JOIN users u ON u.id = d.user_id WHERE d.id = ?').get(id);
  if (!row || !row.photo) return json(res, 404, { error: 'No picture' });
  res.writeHead(200, { 'content-type': imageType(row.photo), 'content-length': row.photo.length, 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' });
  res.end(Buffer.from(row.photo));
});
// Who may see a picture: its owner, an admin, anyone for a doctor's picture, and a doctor or secretary
// for the patients who booked with them.
route('GET', /^\/api\/users\/(\d+)\/photo$/, (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const owner = db.prepare('SELECT id, role, photo FROM users WHERE id = ?').get(id);
  if (!owner || !owner.photo) return json(res, 404, { error: 'No picture' });
  let allowed = owner.id === user.id || user.role === 'admin' || owner.role === 'doctor';
  if (!allowed && owner.role === 'patient' && (user.role === 'doctor' || user.role === 'secretary')) {
    const rows = db.prepare('SELECT doctor_id FROM appointments WHERE patient_id = ?').all(owner.id);
    allowed = rows.some((r) => canManage(user, { doctor_id: r.doctor_id }));
  }
  if (!allowed) return json(res, 403, { error: 'Not allowed' });
  res.writeHead(200, { 'content-type': imageType(owner.photo), 'content-length': owner.photo.length, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  res.end(Buffer.from(owner.photo));
});

// ---- Admin: add a doctor (a login account + the doctor record + default working hours) and a clinic secretary.
function newAccount(body, role) {
  const { full_name, email, password, phone } = body;
  if (!isString(full_name, 2, 100)) bad('full_name is required (2 to 100 characters)');
  if (!isString(email, 5, 254) || !EMAIL.test(email.trim())) bad('A valid email is required');
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) bad('Password must be 8 to 128 characters');
  if (phone !== undefined && phone !== null && phone !== '' && (typeof phone !== 'string' || !PHONE.test(phone))) bad('phone looks invalid');
  const mail = email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(mail)) throw new HttpError(409, 'This email is already registered');
  return db.prepare('INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)')
    .run(full_name.trim(), mail, phone || null, hashPassword(password), role).lastInsertRowid;
}
const adminOnly = (req, res) => {
  const user = requireUser(req, res);
  if (!user) return null;
  if (user.role !== 'admin') { json(res, 403, { error: 'Admins only' }); return null; }
  return user;
};
route('POST', /^\/api\/admin\/doctors$/, async (req, res) => {
  if (!adminOnly(req, res)) return;
  const body = await readBody(req);
  const { clinic_id, specialty, bio, fee } = body;
  if (!isId(clinic_id) || !db.prepare('SELECT id FROM clinics WHERE id = ?').get(clinic_id)) bad('clinic_id must be an existing clinic');
  if (!isString(specialty, 2, 60)) bad('specialty is required (2 to 60 characters)');
  if (bio !== undefined && bio !== null && (typeof bio !== 'string' || bio.length > 500)) bad('bio must be text up to 500 characters');
  if (!Number.isInteger(fee) || fee < 0 || fee > 100000) bad('fee must be a whole number of pounds');
  db.exec('BEGIN IMMEDIATE');
  try {
    const userId = newAccount(body, 'doctor');
    const doc = db.prepare('INSERT INTO doctors (user_id, clinic_id, specialty, bio, consultation_fee) VALUES (?, ?, ?, ?, ?)')
      .run(userId, clinic_id, specialty.trim(), bio || null, fee);
    // Default hours Sunday to Thursday, 10:00 to 14:00. The doctor changes them from "مواعيد العمل".
    for (const weekday of [0, 1, 2, 3, 4]) {
      db.prepare('INSERT INTO doctor_availability (doctor_id, weekday, start_time, end_time, slot_minutes) VALUES (?, ?, ?, ?, ?)').run(doc.lastInsertRowid, weekday, '10:00', '14:00', 30);
    }
    db.exec('COMMIT');
    const row = db.prepare(`${DOCTOR_SELECT} WHERE d.id = ?`).get(doc.lastInsertRowid);
    json(res, 201, doctorJson(row));
  } catch (e) { db.exec('ROLLBACK'); throw e; }
});
route('POST', /^\/api\/admin\/staff$/, async (req, res) => {
  if (!adminOnly(req, res)) return;
  const body = await readBody(req);
  const { doctor_id } = body;
  const doc = isId(doctor_id) ? db.prepare('SELECT d.id, d.clinic_id, u.full_name AS doctor_name, c.name AS clinic_name FROM doctors d JOIN users u ON u.id = d.user_id JOIN clinics c ON c.id = d.clinic_id WHERE d.id = ?').get(doctor_id) : null;
  if (!doc) bad('doctor_id must be an existing doctor');
  if (db.prepare('SELECT 1 FROM clinic_staff WHERE doctor_id = ?').get(doc.id)) throw new HttpError(409, 'This doctor already has a secretary');
  db.exec('BEGIN IMMEDIATE');
  try {
    const userId = newAccount(body, 'secretary');
    db.prepare('INSERT INTO clinic_staff (user_id, clinic_id, doctor_id) VALUES (?, ?, ?)').run(userId, doc.clinic_id, doc.id);
    db.exec('COMMIT');
    json(res, 201, { id: Number(userId), full_name: body.full_name.trim(), email: body.email.trim().toLowerCase(), clinic_id: doc.clinic_id, clinic_name: doc.clinic_name, doctor_id: doc.id, doctor_name: doc.doctor_name });
  } catch (e) { db.exec('ROLLBACK'); throw e; }
});
route('GET', /^\/api\/admin\/staff$/, (req, res) => {
  if (!adminOnly(req, res)) return;
  json(res, 200, db.prepare(
    `SELECT u.id, u.full_name, u.email, u.phone, c.id AS clinic_id, c.name AS clinic_name, s.doctor_id, du.full_name AS doctor_name
       FROM clinic_staff s JOIN users u ON u.id = s.user_id JOIN clinics c ON c.id = s.clinic_id
       LEFT JOIN doctors d ON d.id = s.doctor_id LEFT JOIN users du ON du.id = d.user_id ORDER BY c.name, du.full_name`).all());
});

// ---- Secretary: the doctor she works for, and how many patients he accepts at the same time.
route('GET', /^\/api\/staff\/doctors$/, (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (user.role !== 'secretary') return json(res, 403, { error: 'Clinic staff only' });
  const linked = staffDoctorId(user);
  json(res, 200, linked ? db.prepare(`${DOCTOR_SELECT} WHERE d.id = ?`).all(linked).map(doctorJson) : []);
});
route('PUT', /^\/api\/staff\/doctors\/(\d+)\/capacity$/, async (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { capacity } = await readBody(req);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 5) bad('capacity must be a whole number from 1 to 5');
  const d = db.prepare('SELECT id, user_id, clinic_id FROM doctors WHERE id = ?').get(id);
  if (!d) return json(res, 404, { error: 'Doctor not found' });
  const ok = (user.role === 'doctor' && d.user_id === user.id) || (user.role === 'secretary' && staffDoctorId(user) === d.id);
  if (!ok) return json(res, 403, { error: 'Only this doctor or his secretary can change this' });
  db.prepare('UPDATE doctors SET slot_capacity = ? WHERE id = ?').run(capacity, id);
  json(res, 200, { ok: true, capacity });
});

// ---- Doctor: his own profile, offer and services. The doctor account is linked to one doctor row.
route('GET', /^\/api\/doctor\/me$/, (req, res, url) => {
  const user = requireUser(req, res);
  if (!user) return;
  const doc = doctorOf(user);
  if (!doc) return json(res, 403, { error: 'Doctors and clinic staff only' });
  const row = db.prepare(`${DOCTOR_SELECT} WHERE d.id = ?`).get(doc.id);
  json(res, 200, { ...doctorJson(row), services: servicesOf(doc.id) });
});
route('PUT', /^\/api\/doctor\/profile$/, async (req, res, url) => {
  const user = requireUser(req, res);
  if (!user) return;
  const doc = doctorOf(user);
  if (!doc) return json(res, 403, { error: 'Doctors and clinic staff only' });
  const { bio, fee, discount_percent } = await readBody(req);
  if (bio !== undefined && bio !== null && (typeof bio !== 'string' || bio.length > 500)) bad('bio must be text up to 500 characters');
  if (!Number.isInteger(fee) || fee < 0 || fee > 100000) bad('fee must be a whole number of pounds');
  if (!Number.isInteger(discount_percent) || discount_percent < 0 || discount_percent > 90) bad('discount_percent must be 0 to 90');
  db.prepare('UPDATE doctors SET bio = ?, consultation_fee = ?, discount_percent = ? WHERE id = ?').run(bio || null, fee, discount_percent, doc.id);
  json(res, 200, doctorJson(db.prepare(`${DOCTOR_SELECT} WHERE d.id = ?`).get(doc.id)));
});
// The whole list is replaced at once, so the app sends exactly what it shows.
route('PUT', /^\/api\/doctor\/services$/, async (req, res, url) => {
  const user = requireUser(req, res);
  if (!user) return;
  const doc = doctorOf(user);
  if (!doc) return json(res, 403, { error: 'Doctors and clinic staff only' });
  const { services } = await readBody(req);
  if (!Array.isArray(services) || services.length > 15) bad('send a list of up to 15 services');
  for (const s of services) {
    if (!s || typeof s !== 'object' || !isString(s.name, 2, 60)) bad('each service needs a name (2 to 60 characters)');
    if (!Number.isInteger(s.price) || s.price < 0 || s.price > 1_000_000) bad('each service needs a price in whole pounds');
    if (!Number.isInteger(s.discount_percent ?? 0) || (s.discount_percent ?? 0) < 0 || (s.discount_percent ?? 0) > 90) bad('discount_percent must be 0 to 90');
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM doctor_services WHERE doctor_id = ?').run(doc.id);
    for (const s of services) db.prepare('INSERT INTO doctor_services (doctor_id, name, price, discount_percent) VALUES (?, ?, ?, ?)').run(doc.id, s.name.trim(), s.price, s.discount_percent ?? 0);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  json(res, 200, { services: servicesOf(doc.id) });
});


// ---- Visits and prescriptions. The medical record is private: the treating DOCTOR and that PATIENT only.
// The secretary can mark a patient as arrived (above) but can neither start the visit nor read what the doctor wrote.
const doctorRowOf = (user) => (user.role === 'doctor' ? db.prepare('SELECT id FROM doctors WHERE user_id = ?').get(user.id) : null);
const ownVisitAppt = (user, id) => {
  const doc = doctorRowOf(user);
  const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  return doc && appt && appt.doctor_id === doc.id ? appt : null;
};
const itemsOf = (visitId) => db.prepare('SELECT medicine, dose, times_per_day, duration_days FROM prescription_items WHERE visit_id = ? ORDER BY id').all(visitId);
const visitJson = (appt) => {
  const v = db.prepare('SELECT * FROM visits WHERE appointment_id = ?').get(appt.id);
  const info = db.prepare(`SELECT du.full_name AS doctor_name, d.specialty, c.name AS clinic_name, p.full_name AS patient_name
      FROM doctors d JOIN users du ON du.id = d.user_id JOIN clinics c ON c.id = d.clinic_id JOIN users p ON p.id = ? WHERE d.id = ?`).get(appt.patient_id, appt.doctor_id);
  return { appointment_id: appt.id, starts_at: appt.starts_at, status: appt.status, ...info, visit_status: v?.status ?? null,
    complaint: v?.complaint ?? '', diagnosis: v?.diagnosis ?? '', notes: v?.notes ?? '', tests: v?.tests ?? '', followup_date: v?.followup_date ?? null,
    sent_at: v?.sent_at ?? null, medicines: v ? itemsOf(v.id) : [] };
};
function readVisitBody(body) {
  const text = (x, max, name) => { if (x === undefined || x === null || x === '') return null; if (typeof x !== 'string' || x.length > max) bad(`${name} must be text up to ${max} characters`); return x.trim() || null; };
  const complaint = text(body.complaint, 1000, 'complaint'), diagnosis = text(body.diagnosis, 1000, 'diagnosis'), notes = text(body.notes, 2000, 'notes'), tests = text(body.tests, 1000, 'tests');
  const followup = body.followup_date ?? null;
  if (followup !== null && (typeof followup !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(followup))) bad('followup_date must look like 2026-12-31');
  const meds = body.medicines ?? [];
  if (!Array.isArray(meds) || meds.length > 15) bad('send a list of up to 15 medicines');
  for (const m of meds) {
    if (!m || typeof m !== 'object' || !isString(m.medicine, 2, 80)) bad('each medicine needs a name (2 to 80 characters)');
    if (m.dose !== undefined && m.dose !== null && (typeof m.dose !== 'string' || m.dose.length > 60)) bad('dose must be short text');
    if (!Number.isInteger(m.times_per_day) || m.times_per_day < 1 || m.times_per_day > 12) bad('times_per_day must be 1 to 12');
    if (!Number.isInteger(m.duration_days) || m.duration_days < 1 || m.duration_days > 365) bad('duration_days must be 1 to 365');
  }
  return { complaint, diagnosis, notes, tests, followup, meds };
}
function saveVisit(appt, f, send) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const v = db.prepare('SELECT id FROM visits WHERE appointment_id = ?').get(appt.id);
    db.prepare('UPDATE visits SET complaint = ?, diagnosis = ?, notes = ?, tests = ?, followup_date = ? WHERE id = ?').run(f.complaint, f.diagnosis, f.notes, f.tests, f.followup, v.id);
    db.prepare('DELETE FROM prescription_items WHERE visit_id = ?').run(v.id);
    for (const m of f.meds) db.prepare('INSERT INTO prescription_items (visit_id, medicine, dose, times_per_day, duration_days) VALUES (?, ?, ?, ?, ?)').run(v.id, m.medicine.trim(), m.dose?.trim() || null, m.times_per_day, m.duration_days);
    if (send) {
      db.prepare("UPDATE visits SET status = 'sent', sent_at = datetime('now') WHERE id = ?").run(v.id);
      db.prepare("UPDATE appointments SET status = 'completed' WHERE id = ?").run(appt.id);
      notify(appt.patient_id, 'الروشتة بتاعتك جاهزة في "روشتاتي"');
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Doctor only: take the next arrived patient into the room. Opens an empty visit record.
route('PATCH', /^\/api\/appointments\/(\d+)\/start$/, async (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const appt = ownVisitAppt(user, id);
  if (!appt) return json(res, 403, { error: 'Only the treating doctor can start a visit' });
  if (appt.status !== 'arrived') return json(res, 409, { error: `Appointment is already ${appt.status}` });
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare("UPDATE appointments SET status = 'in_consultation' WHERE id = ?").run(appt.id);
    db.prepare('INSERT OR IGNORE INTO visits (appointment_id, doctor_id, patient_id, complaint) VALUES (?, ?, ?, ?)').run(appt.id, appt.doctor_id, appt.patient_id, appt.reason);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  json(res, 200, visitJson({ ...appt, status: 'in_consultation' }));
});
// The doctor's visit page (draft included) or the patient's own SENT prescription. Nobody else.
route('GET', /^\/api\/visits\/(\d+)$/, (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!appt) return json(res, 404, { error: 'Visit not found' });
  if (ownVisitAppt(user, id)) return json(res, 200, visitJson(appt));
  if (user.role === 'patient' && appt.patient_id === user.id) {
    const v = db.prepare("SELECT 1 FROM visits WHERE appointment_id = ? AND status = 'sent'").get(appt.id);
    if (v) return json(res, 200, visitJson(appt));
  }
  json(res, 403, { error: 'The medical record is private to the doctor and the patient' });
});
route('PUT', /^\/api\/visits\/(\d+)$/, async (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const appt = ownVisitAppt(user, id);
  if (!appt) return json(res, 403, { error: 'Only the treating doctor can write the visit' });
  if (appt.status !== 'in_consultation') return json(res, 409, { error: 'The visit is not open' });
  saveVisit(appt, readVisitBody(await readBody(req)), false);
  json(res, 200, visitJson(appt));
});
route('POST', /^\/api\/visits\/(\d+)\/finish$/, async (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const appt = ownVisitAppt(user, id);
  if (!appt) return json(res, 403, { error: 'Only the treating doctor can finish the visit' });
  if (appt.status !== 'in_consultation') return json(res, 409, { error: 'The visit is not open' });
  const f = readVisitBody(await readBody(req));
  if (!f.diagnosis) bad('write a diagnosis before sending the prescription');
  saveVisit(appt, f, true);
  json(res, 200, visitJson({ ...appt, status: 'completed' }));
});
// The patient's "My prescriptions": only visits the doctor finished and sent.
route('GET', /^\/api\/prescriptions$/, (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (user.role !== 'patient') return json(res, 403, { error: 'Patients only' });
  const rows = db.prepare("SELECT a.* FROM appointments a JOIN visits v ON v.appointment_id = a.id WHERE a.patient_id = ? AND v.status = 'sent' ORDER BY v.sent_at DESC, a.id DESC").all(user.id);
  json(res, 200, rows.map(visitJson));
});
// In-app notices.
route('GET', /^\/api\/notifications$/, (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  json(res, 200, db.prepare('SELECT id, text, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(user.id).map((n) => ({ ...n, is_read: !!n.is_read })));
});
route('POST', /^\/api\/notifications\/read$/, (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(user.id);
  json(res, 200, { ok: true });
});

route('POST', /^\/api\/appointments\/(\d+)\/review$/, async (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const { rating, comment } = await readBody(req);
  const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!appt) return json(res, 404, { error: 'Appointment not found' });
  if (appt.patient_id !== user.id) return json(res, 403, { error: 'You can only review your own visit' });
  if (appt.status !== 'completed') return json(res, 409, { error: 'You can review a visit only after it is completed' });
  const n = rating;
  if (!Number.isInteger(n) || n < 1 || n > 5) return json(res, 400, { error: 'rating must be 1 to 5' });
  if (comment !== undefined && comment !== null && (typeof comment !== 'string' || comment.length > 500)) {
    return json(res, 400, { error: 'comment must be text up to 500 characters' });
  }
  try {
    db.prepare('INSERT INTO reviews (appointment_id, patient_id, doctor_id, rating, comment) VALUES (?, ?, ?, ?, ?)')
      .run(id, user.id, appt.doctor_id, n, comment || null);
    json(res, 201, { ok: true });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) return json(res, 409, { error: 'You already reviewed this visit' });
    throw err;
  }
});

// ---------------------------------------------------------------- server
const server = createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, `http://localhost:${PORT}`); } catch { return json(res, 400, { error: 'Bad request URL' }); }
  const corsOk = corsFor(req, res);
  if (req.method === 'OPTIONS') {
    if (corsOk) { res.writeHead(204); return res.end(); }
    return json(res, 404, { error: 'CORS is not enabled for this origin' });
  }

  for (const r of routes) {
    if (r.method !== req.method) continue;
    const match = r.pattern.exec(url.pathname);
    if (!match) continue;
    try {
      await r.handler(req, res, url, ...match.slice(1));
    } catch (err) {
      if (err instanceof HttpError) {
        if (!res.headersSent) json(res, err.status, { error: err.message }, {});
      } else {
        console.error(err);
        if (!res.headersSent) json(res, 500, { error: 'Server error' });
      }
    }
    return;
  }
  json(res, 404, { error: `No route for ${req.method} ${url.pathname}` });
});

server.requestTimeout = 15_000; server.headersTimeout = 10_000;
server.listen(PORT, () => console.log(`MediCare API listening on http://localhost:${PORT}`));
