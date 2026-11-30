// Records real Chrome video of the web story: patient books (API, as the app does), secretary confirms + checks in, doctor schedule + profile edit.
import { spawn, execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT = join(import.meta.dirname, '..'), SERVER = join(ROOT, '..', 'server');
const API = 'http://localhost:3201', SITE = 'http://localhost:5201', DB = '/tmp/clinic-video.db', OUT = '/downloads/video';
rmSync(DB, { force: true });
execFileSync(process.execPath, ['build.mjs'], { cwd: ROOT, env: { ...process.env, API_BASE_URL: API }, stdio: 'ignore' });
const api = spawn(process.execPath, ['server.js'], { cwd: SERVER, env: { ...process.env, PORT: '3201', DB_PATH: DB, CORS_ORIGIN: SITE } });
const web = spawn(process.execPath, ['serve.mjs', '5201'], { cwd: ROOT });
await Promise.all([api, web].map((p) => new Promise((r) => p.stdout.on('data', (d) => /listening|site on/.test(String(d)) && r()))));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (m, p, b, t) => { const r = await fetch(API + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return r.json(); };
const tok = async (e) => (await call('POST', '/api/auth/login', { email: e, password: '123456' })).token;
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--lang=ar', '--window-size=1280,800'], defaultViewport: { width: 1280, height: 800 } });
const CUR = () => { const d = document.createElement('div'); d.id = 'fakecursor'; d.style.cssText = 'position:fixed;z-index:99999;width:18px;height:18px;border-radius:50%;background:rgba(14,124,107,.55);border:2px solid #fff;box-shadow:0 0 0 2px rgba(14,124,107,.6);pointer-events:none;left:-30px;top:-30px;transition:left .05s,top .05s'; document.documentElement.appendChild(d); addEventListener('mousemove', (e) => { d.style.left = e.clientX - 9 + 'px'; d.style.top = e.clientY - 9 + 'px'; }, true); };
let last = { x: 640, y: 400 };
const moveTo = async (p, x, y) => { const n = 14; for (let i = 1; i <= n; i++) { await p.mouse.move(last.x + (x - last.x) * i / n, last.y + (y - last.y) * i / n); await sleep(18); } last = { x, y }; };
const clickEl = async (p, find, ...args) => {
  const h = await p.evaluateHandle(find, ...args); const el = h.asElement(); if (!el) throw new Error('not found ' + arg);
  await el.evaluate((e) => e.scrollIntoView({ block: 'center' })); await sleep(250);
  const b = await el.boundingBox(); await moveTo(p, b.x + b.width / 2, b.y + b.height / 2); await sleep(250); await p.mouse.down(); await sleep(90); await p.mouse.up(); await sleep(700);
  if (!/دخول|إدخال/.test(await el.evaluate((e) => e.textContent)) && (await el.evaluate((e) => e.isConnected)) && (await el.evaluate((e) => e.offsetParent !== null))) { await el.evaluate((e) => e.click()); await sleep(700); }
};
const btn = (p, label, nth = 0, scope = 'button, a.nav, .tab') => clickEl(p, (l, n, sc) => [...document.querySelectorAll(sc)].filter((e) => e.textContent.trim() === l && e.offsetParent !== null)[n], label, nth, scope).catch(async () => { throw new Error('btn ' + label); });
const rowBtn = (p, rowText, label) => clickEl(p, (r, l) => { const row = [...document.querySelectorAll('.rowi')].find((x) => x.textContent.includes(r)); return row && [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === l); }, rowText, label);
const waitText = (p, t) => p.waitForFunction((s) => document.body.innerText.includes(s), { timeout: 10000 }, t);
const newPage = async () => { const p = await browser.newPage(); await p.evaluateOnNewDocument(() => { sessionStorage.setItem('mc_splash_seen', '1'); localStorage.setItem('mc_theme', 'light'); addEventListener('DOMContentLoaded', () => (window.__cur ||= 1)); }); await p.evaluateOnNewDocument(`(${CUR.toString()})(); `.replace('(()', '(()')); return p; };
const login = async (p, email) => { await p.goto(SITE + '/', { waitUntil: 'networkidle0' }); await sleep(600); await clickEl(p, () => document.querySelector('input[type=email]')); await p.keyboard.type(email, { delay: 45 }); await clickEl(p, () => document.querySelector('input[type=password]')); await p.keyboard.type('123456', { delay: 70 }); await btn(p, 'دخول'); await sleep(1500); };
const record = async (name, fn) => { const p = await newPage(); await p.goto('about:blank'); const rec = await p.screencast({ path: `${OUT}/${name}.webm` }); try { await fn(p); await sleep(1200); } catch (e) { await p.screenshot({ path: '/tmp/dbg.png' }); console.log(e.message, (await p.evaluate(() => document.body.innerText)).slice(0,200).replace(/\n/g,'|')); throw e; } finally { await rec.stop(); await p.close(); } console.log('recorded', name); };

// story data: patient Ahmed books a visit with Dr Salma through the API (the same call the app makes)
const patient = await tok('ahmed@example.com');
let booked = null;
for (let d = 2; d <= 10 && !booked; d++) { const date = new Date(Date.now() + d * 864e5).toISOString().slice(0, 10); const s = (await call('GET', `/api/doctors/1/slots?date=${date}`)).slots?.filter((x) => x.available) || []; if (s.length) booked = await call('POST', '/api/appointments', { doctor_id: 1, starts_at: s[1 % s.length].starts_at, reason: 'ألم في المعدة بعد الأكل' }, patient); }
console.log('booked', booked?.id, booked?.starts_at);
try {
  await record('web-1-secretary', async (s) => {
    await login(s, 'sec1@medicare.test'); await waitText(s, 'طلبات جديدة'); await sleep(2500);
    await rowBtn(s, 'ألم في المعدة', 'تأكيد'); await sleep(1800);
    await btn(s, 'وصول المرضى'); await waitText(s, 'مستنيين عند الدكتور'); await sleep(2000);
    await clickEl(s, () => [...document.querySelectorAll('.rowi button')].find((b) => b.textContent.trim() === 'وصل')); await sleep(2200);
  });
  await record('web-2-doctor', async (d) => {
    await login(d, 'salma@medicare.test'); await waitText(d, 'الطابور دلوقتي'); await sleep(2500);
    await clickEl(d, () => [...document.querySelectorAll('a.nav, .tab, button')].find((e) => e.offsetParent !== null && e.textContent.trim().startsWith('الحجوزات'))); await sleep(1500); await btn(d, 'كل الحجوزات'); await sleep(2500);
    await btn(d, 'الجدول والخدمات'); await waitText(d, 'الخدمات والأسعار'); await sleep(2500);
    await clickEl(d, () => [...document.querySelectorAll('.card')].find((c) => c.querySelector('h2')?.textContent === 'الكشف والنبذة').querySelector('input'));
    await d.keyboard.down('Control'); await d.keyboard.press('a'); await d.keyboard.up('Control'); await d.keyboard.type('250', { delay: 120 }); await sleep(600);
    await clickEl(d, () => [...document.querySelectorAll('.card')].find((c) => c.querySelector('h2')?.textContent === 'الكشف والنبذة').querySelector('button')); await sleep(2500);
  });
} catch (e) { console.log('FAILED', e.stack); }
await browser.close(); api.kill(); web.kill(); process.exit(0);
