-- MediCare schema (SQLite). Every table, column and rule here is explained in docs/erd.md.

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name     TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE,
  phone         TEXT,
  password_hash TEXT    NOT NULL,          -- scrypt$<salt>$<hash>, never the raw password
  role          TEXT    NOT NULL DEFAULT 'patient'
                        CHECK (role IN ('patient', 'doctor', 'admin')),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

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
  consultation_fee INTEGER NOT NULL DEFAULT 0             -- in EGP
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
  status     TEXT    NOT NULL DEFAULT 'booked'
                     CHECK (status IN ('booked', 'cancelled', 'completed')),
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- THE important rule of this project: two active appointments can never share
-- the same doctor and start time. The database refuses the second INSERT, so
-- two phones booking at the same moment cannot both win.
CREATE UNIQUE INDEX IF NOT EXISTS ux_appointment_active_slot
  ON appointments(doctor_id, starts_at)
  WHERE status = 'booked';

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
