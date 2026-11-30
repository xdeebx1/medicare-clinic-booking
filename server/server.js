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
import { openDb, seed, hashPassword, checkPassword } from './db.js';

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

// ---------------------------------------------------------------- helpers
// CORS is off by default: the Android app is not a browser and does not need it.
// Set CORS_ORIGIN=https://your-site.example to allow exactly one web origin.
const CORS_ORIGIN = process.env.CORS_ORIGIN || '';

const json = (res, status, body, extra = {}) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    ...(CORS_ORIGIN
      ? {
          'access-control-allow-origin': CORS_ORIGIN,
          'vary': 'origin',
          'access-control-allow-headers': 'content-type, authorization',
          'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
        }
      : {}),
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

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let size = 0;
    let tooBig = false;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) tooBig = true; // keep draining, store nothing, answer 413 at the end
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
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, s.token
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token = ? AND s.created_at > datetime('now', '-${SESSION_DAYS} days')`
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

  const booked = new Set(
    db
      .prepare("SELECT starts_at FROM appointments WHERE doctor_id = ? AND status = 'booked' AND starts_at LIKE ?")
      .all(doctorId, `${date}%`)
      .map((r) => r.starts_at)
  );

  const slots = [];
  for (const h of hours) {
    for (let m = toMinutes(h.start_time); m + h.slot_minutes <= toMinutes(h.end_time); m += h.slot_minutes) {
      const starts_at = `${date} ${fromMinutes(m)}`;
      slots.push({
        starts_at,
        ends_at: `${date} ${fromMinutes(m + h.slot_minutes)}`,
        available: !booked.has(starts_at),
      });
    }
  }
  return slots.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

const doctorJson = (row) => ({
  id: row.id,
  name: row.name,
  specialty: row.specialty,
  bio: row.bio,
  fee: row.consultation_fee,
  clinic_id: row.clinic_id,
  clinic_name: row.clinic_name,
  rating: row.rating ?? null,
  reviews_count: row.reviews_count ?? 0,
});

const DOCTOR_SELECT = `
  SELECT d.id, u.full_name AS name, d.specialty, d.bio, d.consultation_fee,
         d.clinic_id, c.name AS clinic_name,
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
  attempts.delete(key);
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
  json(res, 200, { id: user.id, full_name: user.full_name, email: user.email, phone: user.phone, role: user.role });
});

route('GET', /^\/api\/clinics$/, (req, res, url) => {
  const q = (url.searchParams.get('q') || '').trim();
  const rows = q
    ? db.prepare('SELECT * FROM clinics WHERE name LIKE ? OR city LIKE ? ORDER BY name').all(`%${q}%`, `%${q}%`)
    : db.prepare('SELECT * FROM clinics ORDER BY name').all();
  json(res, 200, rows);
});

route('GET', /^\/api\/clinics\/(\d+)\/doctors$/, (req, res, url, id) => {
  const clinic = db.prepare('SELECT * FROM clinics WHERE id = ?').get(id);
  if (!clinic) return json(res, 404, { error: 'Clinic not found' });
  const rows = db.prepare(`${DOCTOR_SELECT} WHERE d.clinic_id = ? ORDER BY u.full_name`).all(id);
  json(res, 200, rows.map(doctorJson));
});

route('GET', /^\/api\/doctors$/, (req, res, url) => {
  const q = (url.searchParams.get('q') || '').trim();
  const specialty = (url.searchParams.get('specialty') || '').trim();
  const rows = db
    .prepare(`${DOCTOR_SELECT} WHERE (? = '' OR d.specialty LIKE ?) AND (? = '' OR u.full_name LIKE ?) ORDER BY u.full_name`)
    .all(specialty, `%${specialty}%`, q, `%${q}%`);
  json(res, 200, rows.map(doctorJson));
});

route('GET', /^\/api\/doctors\/(\d+)$/, (req, res, url, id) => {
  const row = db.prepare(`${DOCTOR_SELECT} WHERE d.id = ?`).get(id);
  if (!row) return json(res, 404, { error: 'Doctor not found' });
  const hours = db
    .prepare('SELECT weekday, start_time, end_time, slot_minutes FROM doctor_availability WHERE doctor_id = ? ORDER BY weekday, start_time')
    .all(id);
  json(res, 200, { ...doctorJson(row), hours });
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
  const active = db.prepare("SELECT COUNT(*) AS n FROM appointments WHERE patient_id = ? AND status = 'booked' AND starts_at > ?").get(user.id, new Date().toISOString().slice(0, 16).replace('T', ' ')).n;
  if (active >= 5) return json(res, 409, { error: 'You already have 5 upcoming appointments. Cancel one first.' });

  try {
    db.exec('BEGIN IMMEDIATE');
    const info = db
      .prepare('INSERT INTO appointments (doctor_id, patient_id, starts_at, ends_at, reason) VALUES (?, ?, ?, ?, ?)')
      .run(doctor_id, user.id, starts_at, slot.ends_at, reason || null);
    db.exec('COMMIT');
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
    db.exec('ROLLBACK');
    // The partial unique index fires here when somebody else took the slot first.
    if (String(err.message).includes('UNIQUE')) {
      return json(res, 409, { error: 'This slot was just booked by someone else. Pick another time.' });
    }
    throw err;
  }
});

route('GET', /^\/api\/appointments$/, (req, res, url) => {
  const user = requireUser(req, res);
  if (!user) return;
  const status = url.searchParams.get('status') || '';

  if (user.role === 'doctor') {
    const doctor = db.prepare('SELECT id FROM doctors WHERE user_id = ?').get(user.id);
    if (!doctor) return json(res, 200, []);
    const rows = db
      .prepare(
        `SELECT a.*, u.full_name AS patient_name, u.phone AS patient_phone
           FROM appointments a JOIN users u ON u.id = a.patient_id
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

route('PATCH', /^\/api\/appointments\/(\d+)\/cancel$/, async (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!appt) return json(res, 404, { error: 'Appointment not found' });

  const doctor = db.prepare('SELECT id FROM doctors WHERE user_id = ?').get(user.id);
  const isOwner = appt.patient_id === user.id || (doctor && appt.doctor_id === doctor.id);
  if (!isOwner) return json(res, 403, { error: 'This appointment belongs to someone else' });
  if (appt.status !== 'booked') return json(res, 409, { error: `Appointment is already ${appt.status}` });

  db.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(id);
  json(res, 200, { ...appt, status: 'cancelled' });
});

// Only the doctor who owns the visit can mark it completed; that unlocks the patient's review.
route('PATCH', /^\/api\/appointments\/(\d+)\/complete$/, async (req, res, url, id) => {
  const user = requireUser(req, res);
  if (!user) return;
  const appt = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!appt) return json(res, 404, { error: 'Appointment not found' });
  const doctor = db.prepare('SELECT id FROM doctors WHERE user_id = ?').get(user.id);
  if (!doctor || doctor.id !== appt.doctor_id) return json(res, 403, { error: 'Only the treating doctor can complete a visit' });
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
    booked: count("SELECT COUNT(*) AS n FROM appointments WHERE status = 'booked'"),
    completed: count("SELECT COUNT(*) AS n FROM appointments WHERE status = 'completed'"),
    cancelled: count("SELECT COUNT(*) AS n FROM appointments WHERE status = 'cancelled'"),
  });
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
const doctorOf = (user) => db.prepare('SELECT id FROM doctors WHERE user_id = ?').get(user.id);
route('GET', /^\/api\/doctor\/availability$/, (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const doc = doctorOf(user);
  if (!doc) return json(res, 403, { error: 'Doctors only' });
  const rows = db.prepare('SELECT weekday, start_time, end_time, slot_minutes FROM doctor_availability WHERE doctor_id = ? ORDER BY weekday, start_time').all(doc.id);
  json(res, 200, Array.from({ length: 7 }, (_, d) => {
    const r = rows.find((x) => x.weekday === d);
    return r ? { weekday: d, enabled: true, start_time: r.start_time, end_time: r.end_time, slot_minutes: r.slot_minutes } : { weekday: d, enabled: false, start_time: '09:00', end_time: '13:00', slot_minutes: 30 };
  }));
});
route('PUT', /^\/api\/doctor\/availability$/, async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const doc = doctorOf(user);
  if (!doc) return json(res, 403, { error: 'Doctors only' });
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
  if (req.method === 'OPTIONS') return json(res, CORS_ORIGIN ? 204 : 404, CORS_ORIGIN ? {} : { error: 'CORS is not enabled' });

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
