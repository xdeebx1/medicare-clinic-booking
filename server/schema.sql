-- MediCare schema (SQLite). Every table, column and rule here is explained in docs/erd.md.

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE,
  phone         TEXT,
  password_hash TEXT    NOT NULL,          -- scrypt$<salt>$<hash>, never the raw password
  role          TEXT    NOT NULL DEFAULT 'patient'
                        CHECK (role IN ('patient', 'doctor', 'admin', 'secretary')),
  photo         BLOB,                      -- profile picture (JPEG or PNG bytes, up to 250 KB), optional
  disabled      INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),  -- 1 = the admin blocked this account
  last_login_at TEXT,                      -- last successful sign-in, shown to the admin
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- A secretary works for exactly one clinic and manages the bookings of every doctor in it.
CREATE TABLE IF NOT EXISTS clinic_staff (
  user_id   INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  doctor_id INTEGER REFERENCES doctors(id)   -- the ONE doctor this secretary works for (each doctor has at most one)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_doctor ON clinic_staff(doctor_id);

-- One row per logged-in device. Logging out deletes the row, which kills the token.
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS clinics (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  address     TEXT    NOT NULL,
  city        TEXT    NOT NULL,
  phone       TEXT,
  description TEXT,
  lat         REAL,   -- clinic position, used for the app's "nearest to you" section
  lon         REAL
);

CREATE TABLE IF NOT EXISTS doctors (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER UNIQUE REFERENCES users(id),  -- the doctor's login account
  clinic_id        INTEGER NOT NULL REFERENCES clinics(id),
  specialty        TEXT    NOT NULL,
  bio              TEXT,
  consultation_fee INTEGER NOT NULL DEFAULT 0,            -- in EGP
  slot_capacity    INTEGER NOT NULL DEFAULT 1 CHECK (slot_capacity BETWEEN 1 AND 5), -- patients the clinic accepts at the same time
  discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 90) -- offer on the consultation fee
);

-- Extra things a doctor offers (ECG, cleaning, ultrasound...), each with its own price and optional discount.
CREATE TABLE IF NOT EXISTS doctor_services (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id        INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  name             TEXT    NOT NULL,
  price            INTEGER NOT NULL CHECK (price >= 0),          -- in EGP
  discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 90)
);

-- The weekly working hours of a doctor. Real bookable slots are computed from this,
-- so the database never has to store thousands of empty rows.
CREATE TABLE IF NOT EXISTS doctor_availability (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id    INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  weekday      INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = Sunday
  start_time   TEXT    NOT NULL,   -- 'HH:MM'
  end_time     TEXT    NOT NULL,   -- 'HH:MM'
  slot_minutes INTEGER NOT NULL DEFAULT 30
);

CREATE TABLE IF NOT EXISTS appointments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id  INTEGER NOT NULL REFERENCES doctors(id),
  patient_id INTEGER NOT NULL REFERENCES users(id),
  starts_at  TEXT    NOT NULL,   -- 'YYYY-MM-DD HH:MM' local clinic time
  ends_at    TEXT    NOT NULL,
  reason     TEXT,
  status     TEXT    NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'booked', 'cancel_requested', 'cancelled', 'rejected', 'arrived', 'in_consultation', 'completed')),
  arrived_at TEXT,               -- when the secretary marked the patient as arrived: the waiting queue is ordered by it
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
-- Life of a booking:
--   patient books            -> pending            (waits for the clinic secretary)
--   secretary confirms       -> booked
--   secretary rejects        -> rejected
--   patient cancels pending  -> cancelled
--   patient cancels booked   -> cancel_requested   (the secretary approves -> cancelled, or declines -> booked)
--   doctor finishes the visit-> completed

-- THE important rule of this project: a time slot never holds more active bookings than the doctor's
-- slot_capacity (1 by default). The database itself refuses the extra INSERT, so two phones booking at the
-- same moment cannot both win. "Active" means pending, booked or cancel_requested: they all occupy the slot.
DROP TRIGGER IF EXISTS trg_slot_capacity;
CREATE TRIGGER trg_slot_capacity
BEFORE INSERT ON appointments
WHEN NEW.status IN ('pending', 'booked', 'cancel_requested', 'arrived', 'in_consultation')
BEGIN
  SELECT RAISE(ABORT, 'SLOT_FULL')
   WHERE (SELECT COUNT(*) FROM appointments
           WHERE doctor_id = NEW.doctor_id AND starts_at = NEW.starts_at
             AND status IN ('pending', 'booked', 'cancel_requested', 'arrived', 'in_consultation'))
         >= (SELECT slot_capacity FROM doctors WHERE id = NEW.doctor_id);
END;

-- The same patient cannot hold two active bookings in the same slot.
CREATE UNIQUE INDEX IF NOT EXISTS ux_appointment_patient_slot
  ON appointments(doctor_id, patient_id, starts_at)
  WHERE status IN ('pending', 'booked', 'cancel_requested');

CREATE TABLE IF NOT EXISTS reviews (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(id),
  patient_id     INTEGER NOT NULL REFERENCES users(id),
  doctor_id      INTEGER NOT NULL REFERENCES doctors(id),
  rating         INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment        TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS ix_appointments_patient ON appointments(patient_id, starts_at);
CREATE INDEX IF NOT EXISTS ix_appointments_doctor  ON appointments(doctor_id, starts_at);

-- The medical record of one visit. PRIVATE: only the treating doctor and that patient can read it (never the secretary or the admin).
CREATE TABLE IF NOT EXISTS visits (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_id INTEGER NOT NULL UNIQUE REFERENCES appointments(id),
  doctor_id      INTEGER NOT NULL REFERENCES doctors(id),
  patient_id     INTEGER NOT NULL REFERENCES users(id),
  complaint      TEXT,
  diagnosis      TEXT,
  notes          TEXT,
  tests          TEXT,                    -- optional tests / imaging the doctor asks for
  followup_date  TEXT,                    -- optional 'YYYY-MM-DD'
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent')),  -- 'sent' = the patient can see the prescription
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  sent_at        TEXT
);
CREATE TABLE IF NOT EXISTS prescription_items (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  visit_id      INTEGER NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  medicine      TEXT    NOT NULL,
  dose          TEXT,
  times_per_day INTEGER NOT NULL CHECK (times_per_day BETWEEN 1 AND 12),
  duration_days INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 365)
);

-- Short in-app notices for a user ("your booking was confirmed").
CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text       TEXT    NOT NULL,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
