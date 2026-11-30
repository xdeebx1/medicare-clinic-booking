// End-to-end test in a real (headless) Chrome: builds the site, starts a throwaway MediCare server, and walks through the real flows.
// Run:  cd clinic-web/tests && npm install && node e2e.mjs      (needs Google Chrome; set CHROME=/path/to/chrome if it is not at the default path)
import { spawn, execFileSync } from 'node:child_process';
import { rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = join(import.meta.dirname, '..'), SERVER = join(ROOT, '..', 'server');
const API = 'http://localhost:3200', SITE = 'http://localhost:5200', DB = '/tmp/clinic-web-e2e.db', SHOTS = process.env.SHOTS || '/tmp/clinic-web-shots';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
rmSync(DB, { force: true }); mkdirSync(SHOTS, { recursive: true });
execFileSync(process.execPath, ['build.mjs'], { cwd: ROOT, env: { ...process.env, API_BASE_URL: API }, stdio: 'inherit' });
const api = spawn(process.execPath, ['server.js'], { cwd: SERVER, env: { ...process.env, PORT: '3200', DB_PATH: DB, CORS_ORIGIN: SITE } });
const web = spawn(process.execPath, ['serve.mjs', '5200'], { cwd: ROOT });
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
  // ---------- A. splash, login page, wrong password, theme
  const p = await newPage();
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  check('splash shows on first load', await p.waitForSelector('#splash.splash', { timeout: 3000 }).then(() => true).catch(() => false));
  await sleep(1800); await shot(p, '00-splash-drawing');
  await sleep(2200); await shot(p, '00-splash-filled');
  await p.click('#splash').catch(() => {}); await sleep(700);
  check('splash can be skipped and the login page appears', await waitText(p, 'أهلاً بيك تاني') && !(await p.$('#splash.splash')));
  check('page title and name are MediCare', (await p.title()).includes('MediCare') && (await text(p)).includes('MediCare'));
  await shot(p, '01-login-light');
  await p.type('input[type=email]', 'salma@medicare.test'); await p.type('input[type=password]', 'wrong-pass'); await clickBtn(p, 'دخول');
  check('wrong password shows an Arabic error', await waitText(p, 'الإيميل أو كلمة السر غلط'));
  await p.click('.themebtn.floating'); await sleep(300);
  check('dark mode switches', await p.evaluate(() => document.documentElement.dataset.theme) === 'dark');
  await shot(p, '01-login-dark');
  check('dark mode is remembered after reload', (await p.reload({ waitUntil: 'networkidle0' }), await p.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  await p.evaluate(() => localStorage.setItem('mc_theme', 'light'));

  // ---------- B. a patient cannot sign in on the website, and the token is revoked
  await p.reload({ waitUntil: 'networkidle0' });
  await p.type('input[type=email]', 'ahmed@example.com'); await p.type('input[type=password]', '123456'); await clickBtn(p, 'دخول');
  check('patient is blocked with the app message', await waitText(p, 'الموقع ده للدكتور والسكرتارية بس'));
  await shot(p, '01-login-patient-blocked');
  check('no token is kept for the patient', await p.evaluate(() => !sessionStorage.getItem('mc_token')));

  // ---------- C. secretary: confirm, reject, arrived (the whole booking life is driven from the site)
  const patient = await tokenOf('ahmed@example.com');
  const slots = (await call('GET', '/api/doctors/1/slots?date=' + new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10))).data;
  const booked = [];
  for (const d of [4, 5, 6, 7, 8, 9, 10]) {
    const date = new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
    const s = (await call('GET', `/api/doctors/1/slots?date=${date}`)).data.slots?.filter((x) => x.available) || [];
    if (s.length >= 2) { for (const slot of s.slice(0, 2)) booked.push((await call('POST', '/api/appointments', { doctor_id: 1, starts_at: slot.starts_at, reason: 'اختبار حجز ' + booked.length }, patient)).data); break; }
  }
  check('two test bookings were made by the patient (API)', booked.length === 2 && booked.every((b) => b.id), JSON.stringify(booked));
  const s = await newPage();
  await login(s, 'sec1@medicare.test');
  check('secretary lands on Bookings', await waitText(s, 'طلبات جديدة') && await waitText(s, 'منى خالد'));
  await shot(s, '10-secretary-bookings-light');
  check('secretary sees the new requests', (await text(s)).includes('اختبار حجز 0'));
  check('confirm button found on the right row', await rowBtn(s, 'اختبار حجز 0', 'تأكيد')); await sleep(600);
  const afterConfirm = (await call('GET', '/api/appointments', null, patient)).data;
  check('confirm on the site changes the booking for the patient (app side)', afterConfirm.find((a) => a.id === booked[0].id)?.status === 'booked', JSON.stringify(afterConfirm.map((a) => a.status)));
  const notices = (await call('GET', '/api/notifications', null, patient)).data;
  check('the patient got a notice in the app feed', JSON.stringify(notices).includes('تأكيد'));
  await rowBtn(s, 'اختبار حجز 1', 'رفض'); check('reject asks for confirmation', await waitText(s, 'رفض حجز')); await shot(s, '11-secretary-reject-dialog');
  await clickBtn(s, 'رجوع'); check('cancelling the dialog changes nothing', (await call('GET', '/api/appointments', null, patient)).data.filter((a) => a.status === 'rejected').length === 0);
  await rowBtn(s, 'اختبار حجز 1', 'رفض'); await sleep(200); await clickBtn(s, 'رفض الحجز'); await sleep(900);
  check('reject goes through and reaches the patient', (await call('GET', '/api/appointments', null, patient)).data.some((a) => a.status === 'rejected'));
  // the seeded "today" booking of the patient: mark arrived
  await clickBtn(s, 'وصول المرضى'); await waitText(s, 'مستنيين عند الدكتور');
  await shot(s, '12-secretary-arrivals-light');
  const todayBookedBefore = (await call('GET', '/api/appointments', null, patient)).data.find((a) => a.status === 'booked' && a.starts_at.startsWith(new Date().toISOString().slice(0, 10)));
  check('a booking for today exists to be marked as arrived', !!todayBookedBefore);
  await clickBtn(s, 'وصل', 0, '.rowi button'); await sleep(900);
  check('arrived on the site reaches the patient', (await call('GET', '/api/appointments', null, patient)).data.some((a) => a.status === 'arrived'));
  await clickBtn(s, 'الجدول'); await waitText(s, 'مواعيد العمل'); await shot(s, '13-secretary-schedule-light');
  check('schedule loads the 7 days', await s.$$eval('.wk', (r) => r.length) >= 7);
  let secAll = await text(s); await clickBtn(s, 'الحجوزات'); await sleep(500); secAll += await text(s); await clickBtn(s, 'وصول المرضى'); await sleep(500); secAll += await text(s);
  const leak = secAll.replace(/[^\n]*(بتشوف|للدكتور فقط)[^\n]*/g, '').match(/التشخيص|الروشتة|diagnosis/); check('secretary pages show no diagnosis or prescription', !leak, String(leak));
  const secTok = await s.evaluate(() => sessionStorage.getItem('mc_token'));
  check('server refuses the secretary the visit record (403)', (await call('GET', `/api/visits/${todayBookedBefore.id}`, null, secTok)).status === 403);
  await s.close();

  // ---------- D. doctor: queue, start, write, save draft, finish and send
  const d = await newPage();
  await login(d, 'salma@medicare.test');
  check('doctor lands on Home', await waitText(d, 'الطابور دلوقتي'));
  check('the arrived patient is in the queue', (await text(d)).includes('أحمد ديب') && (await text(d)).includes('بدء الكشف'));
  await shot(d, '20-doctor-home-light');
  await clickBtn(d, 'بدء الكشف'); check('start opens the visit page', await waitText(d, 'الأدوية') && await waitText(d, 'أحمد ديب'));
  check('appointment is now in consultation', (await call('GET', '/api/appointments', null, patient)).data.some((a) => a.status === 'in_consultation'));
  await shot(d, '21-doctor-visit-empty-light');
  await clickBtn(d, 'إنهاء وإرسال الروشتة'); check('sending without a diagnosis is refused on the page', await waitText(d, 'اكتب التشخيص الأول'));
  const tas = await d.$$('textarea');
  await fill(tas[0], 'ألم في المعدة بعد الأكل'); await fill(tas[1], 'التهاب معدة بسيط');
  const inputs = await d.$$('.med input');
  await fill(inputs[0], 'موتيليوم 10 مجم'); await fill(inputs[1], 'قرص');
  await clickBtn(d, '+ إضافة دواء'); const inputs2 = await d.$$('.med input');
  await fill(inputs2[4], 'نكسيوم 20 مجم'); await fill(inputs2[5], 'قرص'); await fill(inputs2[6], '1'); await fill(inputs2[7], '14');
  await clickBtn(d, 'حفظ مسودة'); await sleep(700);
  const apptId = (await call('GET', '/api/appointments', null, patient)).data.find((a) => a.status === 'in_consultation').id;
  const draft = (await call('GET', `/api/visits/${apptId}`, null, await tokenOf('salma@medicare.test'))).data;
  check('draft is saved on the server with 2 medicines', draft.diagnosis === 'التهاب معدة بسيط' && draft.medicines.length === 2 && draft.medicines[1].duration_days === 14 && draft.medicines[1].times_per_day === 1, JSON.stringify(draft));
  check('the patient cannot read an unsent draft', (await call('GET', `/api/visits/${apptId}`, null, patient)).status === 403);
  await shot(d, '22-doctor-visit-filled-light');
  await clickBtn(d, 'إنهاء وإرسال الروشتة'); check('sending asks for confirmation', await waitText(d, 'إرسال الروشتة؟')); await shot(d, '23-doctor-send-dialog');
  await clickBtn(d, 'إنهاء وإرسال', 0, '.dlg button'); await sleep(1200);
  const rx = (await call('GET', '/api/prescriptions', null, patient)).data;
  check('the prescription written on the site shows up for the patient in the app', rx.length >= 1 && JSON.stringify(rx).includes('التهاب معدة بسيط') && JSON.stringify(rx).includes('نكسيوم'), JSON.stringify(rx).slice(0, 300));
  check('the doctor lands on the visits list after sending', await waitText(d, 'الزيارات والروشتات') && await waitText(d, 'تمت الزيارة'));
  await shot(d, '24-doctor-visits-light');
  await clickBtn(d, 'عرض الروشتة'); check('a sent prescription opens read-only', await waitText(d, 'اتبعتت للمريض') && await d.$$eval('textarea', (t) => t.every((x) => x.disabled)));
  await clickBtn(d, 'الحجوزات'); await waitText(d, 'كل الحجوزات'); await shot(d, '25-doctor-bookings-light');
  check('doctor bookings table lists patients', (await d.$$eval('.tbl tbody tr', (r) => r.length)) >= 1);
  await clickBtn(d, 'كل الحجوزات'); await sleep(400);
  check('"all" tab lists more rows', (await d.$$eval('.tbl tbody tr', (r) => r.length)) >= 3);
  await clickBtn(d, 'طابور الانتظار'); check('queue page shows the empty state', await waitText(d, 'مفيش حد في الطابور')); await shot(d, '26-doctor-queue-empty-light');
  await clickBtn(d, 'الجدول والخدمات'); await waitText(d, 'الخدمات والأسعار'); await shot(d, '27-doctor-schedule-light');
  // edit the fee and one weekday, save, verify on the server
  const before = (await call('GET', '/api/doctor/me', null, await tokenOf('salma@medicare.test'))).data;
  await d.evaluate(() => { const c = [...document.querySelectorAll('.card')].find((c) => c.querySelector('h2')?.textContent === 'الكشف والنبذة'); const i = c.querySelector('input'); i.value = '250'; i.dispatchEvent(new Event('input', { bubbles: true })); c.querySelector('button').click(); }); await sleep(900);
  const after = (await call('GET', '/api/doctor/me', null, await tokenOf('salma@medicare.test'))).data;
  check('fee edited on the site is saved (200 to 250)', before.fee === 200 && after.fee === 250, `${before.fee} -> ${after.fee}`);
  const avBefore = (await call('GET', '/api/doctor/availability', null, await tokenOf('salma@medicare.test'))).data;
  await d.evaluate(() => { const w = document.querySelectorAll('.wk')[1]; w.querySelector('input[type=checkbox]').click(); });
  await d.evaluate(() => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'حفظ المواعيد').click(); }); await sleep(800);
  const av = (await call('GET', '/api/doctor/availability', null, await tokenOf('salma@medicare.test'))).data;
  check('turning a weekday off on the site is saved', av.filter((x) => !x.enabled).length === avBefore.filter((x) => !x.enabled).length + 1, JSON.stringify(av[1]));
  await d.evaluate(() => { document.querySelectorAll('.wk')[1].querySelector('input[type=checkbox]').click(); [...document.querySelectorAll('button')].find((b) => b.textContent === 'حفظ المواعيد').click(); }); await sleep(800);
  check('and back on', (await call('GET', '/api/doctor/availability', null, await tokenOf('salma@medicare.test'))).data.every((x, i) => x.enabled === avBefore[i].enabled));
  await d.close();

  // ---------- E. admin
  const a = await newPage();
  await login(a, 'dyba8561@gmail.com');
  check('admin lands on the overview with stats', await waitText(a, 'نظرة عامة') && await waitText(a, 'دكتور'));
  await shot(a, '30-admin-overview-light');
  await clickBtn(a, 'المستخدمين'); await waitText(a, 'آخر دخول'); await shot(a, '31-admin-users-light');
  check('users table lists the 50 seeded accounts and more', (await a.$$eval('.tbl tbody tr', (r) => r.length)) >= 50);
  await a.type('input[type=search]', 'hany'); await sleep(300);
  check('user search filters the table', (await a.$$eval('.tbl tbody tr', (r) => r.length)) === 1);
  await clickBtn(a, 'حظر'); check('blocking asks for confirmation', await waitText(a, 'هيتخرج من كل الأجهزة')); await clickBtn(a, 'حظر', 0, '.dlg button'); await sleep(900);
  check('blocked doctor cannot log in any more', (await call('POST', '/api/auth/login', { email: 'hany@medicare.test', password: '123456' })).status !== 200);
  await clickBtn(a, 'فك الحظر'); await sleep(900);
  check('unblocked doctor logs in again', (await call('POST', '/api/auth/login', { email: 'hany@medicare.test', password: '123456' })).status === 200);
  await clickBtn(a, 'الحجوزات'); await waitText(a, 'كل حجوزات العيادات'); await shot(a, '32-admin-bookings-light');
  await clickBtn(a, 'العيادات والأطباء'); await waitText(a, 'إضافة دكتور'); await shot(a, '33-admin-clinics-light');
  const fillCard = async (title, vals) => a.evaluate((t, v) => { const c = [...document.querySelectorAll('.card')].find((x) => x.querySelector('h2')?.textContent === t); const ins = c.querySelectorAll('input.inp'); v.forEach((x, i) => { if (x == null) return; ins[i].focus(); ins[i].value = x; ins[i].dispatchEvent(new Event('input', { bubbles: true })); }); }, title, vals);
  await fillCard('إضافة عيادة', ['عيادة الاختبار', 'مرسى مطروح', 'شارع الاختبار 1', '046-111111']);
  await a.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'إضافة العيادة').click()); await sleep(900);
  check('clinic added from the site is listed by the public API', (await call('GET', '/api/clinics')).data.some((c) => c.name === 'عيادة الاختبار'));
  await clickBtn(a, 'العيادات والأطباء'); await waitText(a, 'إضافة دكتور');
  await fillCard('إضافة دكتور', ['د. اختبار الموقع', 'webdoc@medicare.test', '01099999999', 'secretpass1', 'باطنة', '210']);
  await a.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'إضافة الدكتور').click()); await sleep(1000);
  check('doctor added from the site can log in', (await call('POST', '/api/auth/login', { email: 'webdoc@medicare.test', password: 'secretpass1' })).status === 200);
  await clickBtn(a, 'السكرتارية'); await waitText(a, 'سكرتير واحد لكل دكتور'); await shot(a, '34-admin-secretaries-light');
  await a.evaluate(() => { const sel = document.querySelector('select'); sel.selectedIndex = [...sel.options].findIndex((o) => o.textContent.includes('اختبار الموقع')); });
  await fillCard('إضافة سكرتير', [null, 'سكرتيرة الاختبار', 'websec@medicare.test', '', 'secretpass2'].slice(1));
  await a.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'إضافة السكرتير').click()); await sleep(1000);
  check('secretary added from the site can log in', (await call('POST', '/api/auth/login', { email: 'websec@medicare.test', password: 'secretpass2' })).status === 200);
  // dark mode screens
  await a.click('.themebtn'); await sleep(300);
  for (const [lbl, name] of [['نظرة عامة', '30-admin-overview-dark'], ['المستخدمين', '31-admin-users-dark'], ['العيادات والأطباء', '33-admin-clinics-dark']]) { await clickBtn(a, lbl); await sleep(900); await shot(a, name); }
  check('dark theme applies', await a.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(10, 22, 19)');
  await clickBtn(a, 'تسجيل الخروج'); check('logout returns to the login page and clears the token', await waitText(a, 'أهلاً بيك تاني') && await a.evaluate(() => !sessionStorage.getItem('mc_token')));
  await a.close();

  // ---------- F. expired token, CORS, security headers
  const e = await newPage();
  await login(e, 'sec1@medicare.test');
  await e.evaluate(() => sessionStorage.setItem('mc_token', 'expired-or-fake'));
  await clickBtn(e, 'الجدول'); await sleep(1200);
  check('an expired session returns to login with a message', await waitText(e, 'الجلسة خلصت'));
  await e.close();
  const pre = await fetch(API + '/api/appointments', { method: 'OPTIONS', headers: { origin: SITE, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' } });
  check('CORS preflight is answered for the site origin only', pre.status === 204 && pre.headers.get('access-control-allow-origin') === SITE);
  const bad = await fetch(API + '/api/appointments', { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' } });
  check('CORS is refused for any other origin', !bad.headers.get('access-control-allow-origin'));
  const home = await fetch(SITE + '/');
  const html = await home.text();
  check('site is served with CSP restricted to self and the API', /connect-src 'self' http:\/\/localhost:3200/.test(html) && home.headers.get('x-frame-options') === 'DENY');
  check('no page error, failed request or console error in the whole run', problems.length === 0, '\n' + problems.slice(0, 8).join('\n'));
} catch (err) { failed.push('crashed: ' + err.message); console.log('CRASH', err.stack); }
await browser.close(); api.kill(); web.kill();
console.log(`\n${passed} passed, ${failed.length} failed`); if (failed.length) { console.log('Failed:', failed.join(' | ')); process.exit(1); }
