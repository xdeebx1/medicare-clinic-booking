// End-to-end test in a real (headless) Chrome: builds the site, starts a throwaway MediCare server, and walks through the real flows.
// Run:  cd clinic-web/tests && npm install && node e2e.mjs      (needs Google Chrome; set CHROME=/path/to/chrome if it is not at the default path)
import { spawn, execFileSync } from 'node:child_process';
import { rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = join(import.meta.dirname, '..'), SERVER = join(ROOT, '..', 'server');
const API = 'http://localhost:3210', SITE = 'http://localhost:5210', DB = '/tmp/clinic-web-status.db', SHOTS = process.env.SHOTS || '/tmp/clinic-web-shots';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
rmSync(DB, { force: true }); mkdirSync(SHOTS, { recursive: true });
execFileSync(process.execPath, ['build.mjs'], { cwd: ROOT, env: { ...process.env, API_BASE_URL: API }, stdio: 'inherit' });
const api = spawn(process.execPath, ['server.js'], { cwd: SERVER, env: { ...process.env, PORT: '3210', DB_PATH: DB, CORS_ORIGIN: SITE } });
const web = spawn(process.execPath, ['serve.mjs', '5210'], { cwd: ROOT });
await Promise.all([api, web].map((p) => new Promise((r) => p.stdout.on('data', (d) => /listening|site on/.test(String(d)) && r()))));

let passed = 0; const failed = [];
const check = (n, ok, x = '') => { if (ok) { passed++; console.log('PASS ', n); } else { failed.push(n); console.log('FAIL ', n, x); } };
const call = async (method, path, body, token) => {
  const res = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let data; try { data = JSON.parse(t); } catch { data = t; } return { status: res.status, data };
};
const tokenOf = async (e, p = '123456') => (await call('POST', '/api/auth/login', { email: e, password: p })).data.token;

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--lang=ar'], defaultViewport: { width: 1440, height: 900 } });
const problems = [];
const newPage = async () => {
  const p = await browser.newPage();
  p.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/401/.test(m.text())) problems.push('console: ' + m.text()); });
  p.on('requestfailed', (r) => problems.push('requestfailed: ' + r.url() + ' ' + (r.failure()?.errorText || '')));
  return p;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (p) => p.evaluate(() => document.body.innerText);
const waitText = async (p, t, ms = 8000) => { try { await p.waitForFunction((s) => document.body.innerText.includes(s), { timeout: ms }, t); return true; } catch { return false; } };
const clickBtn = async (p, label, nth = 0, scope = 'button, a.nav, .tab') => {
  const ok = await p.evaluate((l, n, sc) => { const els = [...document.querySelectorAll(sc)].filter((e) => e.textContent.trim() === l && e.offsetParent !== null); if (!els[n]) return false; els[n].click(); return true; }, label, nth, scope);
  await sleep(350); return ok;
};
const fill = (el, v) => el.evaluate((e, x) => { e.focus(); e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const rowBtn = async (p, rowText, label) => { const ok = await p.evaluate((r, l) => { const row = [...document.querySelectorAll('.rowi')].find((x) => x.textContent.includes(r)); const b = row && [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === l); if (!b) return false; b.click(); return true; }, rowText, label); await sleep(500); return ok; };
const shot = (p, name) => p.screenshot({ path: `${SHOTS}/${name}.png` });
const login = async (p, email, pw = '123456') => {
  await p.goto(SITE + '/', { waitUntil: 'networkidle0' });
  await p.evaluate(() => sessionStorage.clear());
  await p.evaluate(() => { sessionStorage.setItem('mc_splash_seen', '1'); });
  await p.reload({ waitUntil: 'networkidle0' });
  await p.type('input[type=email]', email); await p.type('input[type=password]', pw); await clickBtn(p, 'دخول'); await sleep(1200);
};

try {
  const patient = await tokenOf('ahmed@example.com');
  const future = []; // two bookings on later days + remember a "today" one
  for (const d of [3, 4, 5, 6, 7, 8]) {
    const date = new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
    const s = (await call('GET', `/api/doctors/1/slots?date=${date}`)).data.slots?.filter((x) => x.available) || [];
    if (s.length >= 2) { for (const slot of s.slice(0, 2)) future.push((await call('POST', '/api/appointments', { doctor_id: 1, starts_at: slot.starts_at, reason: 'حجز مستقبلي ' + future.length }, patient)).data); break; }
  }
  check('patient made 2 bookings on a later day', future.length === 2 && future.every((b) => b.id));
  const s = await newPage();
  await login(s, 'sec1@medicare.test');
  const stats = async () => s.$$eval('.stat', (els) => Object.fromEntries(els.map((e) => [e.querySelector('span').textContent, Number(e.querySelector('b').textContent)])));
  const before = await stats();
  check('stat cards are shown', Object.keys(before).length === 4, JSON.stringify(before));
  const rowBtn = async (rowText, label) => s.evaluate((r, l) => { const row = [...document.querySelectorAll('.rowi')].find((x) => x.textContent.includes(r)); const b = row && [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === l); if (!b) return false; b.click(); return true; }, rowText, label);
  check('confirm the first future booking', await rowBtn('حجز مستقبلي 0', 'تأكيد')); await sleep(1200);
  const after = await stats();
  const confirmedKey = Object.keys(after).find((k) => k.includes('مؤكدة'));
  check('the confirmed-counter went up by one after confirming a future booking', after[confirmedKey] === before[confirmedKey] + 1, JSON.stringify({ before, after }));
  check('the confirmed booking is still visible on the page for the secretary', (await text(s)).includes('حجز مستقبلي 0'), 'it vanished from the page');
  await shot(s, '40-secretary-after-confirm');
  check('pending counter went down by one', after['بانتظار تأكيدك'] === before['بانتظار تأكيدك'] - 1);
  // a booking for today: confirm + counter
  const today = new Date().toISOString().slice(0, 10);
  const seeded = (await call('GET', '/api/appointments', null, patient)).data.filter((a) => a.starts_at.startsWith(today));
  console.log('today bookings of the patient:', seeded.map((a) => a.status).join(','));
  await s.close();
  // Same flow for doctor 2 (Hany Fouad) and his own secretary sec2 (Rania Samir), booking for tomorrow like in the user's report.
  let b2;
  for (const d of [1, 2, 3, 4, 5, 6]) {
    const date = new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
    const sl = (await call('GET', `/api/doctors/2/slots?date=${date}`)).data.slots?.filter((x) => x.available) || [];
    if (sl.length) { b2 = (await call('POST', '/api/appointments', { doctor_id: 2, starts_at: sl[0].starts_at, reason: 'حجز د. هاني' }, patient)).data; break; }
  }
  check('patient booked doctor 2 for a coming day', !!b2?.id, JSON.stringify(b2));
  const s2 = await newPage();
  await login(s2, 'sec2@medicare.test');
  check('sec2 is linked to Dr Hany and sees the request', (await text(s2)).includes('هاني') && (await text(s2)).includes('حجز د. هاني'));
  await s2.evaluate(() => { const row = [...document.querySelectorAll('.rowi')].find((x) => x.textContent.includes('حجز د. هاني')); [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === 'تأكيد').click(); }); await sleep(1200);
  check('after confirming, the booking stays visible for sec2 and the confirmed counter counts it', (await text(s2)).includes('حجز د. هاني') && (await s2.$$eval('.stat', (e) => e.some((x) => x.textContent.includes('مؤكدة') && Number(x.querySelector('b').textContent) >= 1))));
  check('the patient sees it as booked in the app API', (await call('GET', '/api/appointments', null, patient)).data.find((a) => a.id === b2.id)?.status === 'booked');
  // the patient asks to cancel: the secretary must see the cancel request
  check('patient can request cancellation', (await call('PATCH', `/api/appointments/${b2.id}/cancel`, {}, patient)).status === 200);
  await s2.evaluate(() => { location.reload(); }); await sleep(1500);
  const t2 = await text(s2);
  check('cancel request shows in "طلبات إلغاء" for sec2', t2.includes('حجز د. هاني') && (await s2.$$eval('.stat', (e) => e.some((x) => x.textContent.includes('طلب إلغاء') && Number(x.querySelector('b').textContent) >= 1))));
  await shot(s2, '41-sec2-cancel-request');
  await s2.close();
} catch (err) { failed.push('crashed: ' + err.message); console.log('CRASH', err.stack); }
await browser.close(); api.kill(); web.kill();
console.log(`\n${passed} passed, ${failed.length} failed`); if (failed.length) { console.log('Failed:', failed.join(' | ')); process.exit(1); }
