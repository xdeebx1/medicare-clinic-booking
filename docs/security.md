# MediCare security notes

What is protected, where it is done in code, and which test proves it (`npm test` in `server/`, 27 + 61 checks).

| Area | What we do | Where |
|---|---|---|
| Passwords | scrypt with a random 16-byte salt per user; stored as `scrypt$salt$hash`; compared with `timingSafeEqual`; 8 to 128 characters | `server/db.js`, register in `server.js` |
| Login timing | a missing account is checked against a dummy hash, so it takes as long as a wrong password; same error text for both | login in `server.js` |
| Brute force | 8 failed logins per address+email in 5 minutes, then 429 with `Retry-After` | `retryAfter`, `recordFail` |
| Sessions | random 256-bit token; only its SHA-256 is stored; expires after 7 days; logout deletes it | `newSession`, `currentUser` |
| Roles | role comes from the database, never from the request; patient / doctor / admin checks on every protected route | each route in `server.js` |
| Ownership | patients see and change only their own visits; a doctor only the visits booked with them | appointments routes |
| SQL injection | every query is a prepared statement with bound values; ids in URLs match `\d+` only | everywhere |
| Input validation | types, lengths and formats checked before use; bad input is a 400, never a 500 | `isString`, `isId`, route bodies |
| Body size | 100 KB limit, 413 beyond it | `readBody` |
| CORS | off unless `CORS_ORIGIN` is set; it is a comma-separated list of exact origins (the website); never `*`; other origins get no header and preflight is refused | `corsFor()`, `tests/cors-test.mjs` |
| Headers | `no-store`, `nosniff`, `DENY` framing, no referrer | `json()` |
| Privacy | public reviews show the patient's first name only | reviews route |
| Android traffic | release builds allow HTTPS only (plus the emulator alias); debug builds allow http for the LAN dev server | `res/xml/network_security_config.xml`, `src/debug/...` |
| Android storage | login token encrypted with an Android Keystore AES-GCM key; backups and device transfer excluded | `TokenCipher.kt`, `data_extraction_rules.xml` |
| Secrets | none in the repo; database files and `local.properties` are git-ignored | `.gitignore` |

## Known limits (honest list)
- Demo accounts all use password `123456`. Start the server with `SEED_DEMO=0` for anything that is not a demo.
- Rate limiting is in memory: it resets when the server restarts and is per process.
- The server speaks plain HTTP. For real use, put it behind an HTTPS reverse proxy (the release app refuses plain http).
- No email verification or password reset yet.
