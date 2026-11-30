// End-to-end test in a real (headless) Chrome: builds the site, starts a throwaway MediCare server, and walks through the real flows.
// Run:  cd clinic-web/tests && npm install && node e2e.mjs      (needs Google Chrome; set CHROME=/path/to/chrome if it is not at the default path)
import { spawn, execFileSync } from 'node:child_process';
import { rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = join(import.meta.dirname, '..'), SERVER = join(ROOT, '..', 'server');
const API = 'http://localhost:3220', SITE = 'http://localhost:5220', DB = '/tmp/clinic-web-sweep.db', SHOTS = process.env.SHOTS || '/tmp/clinic-web-shots';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
rmSync(DB, { force: true }); mkdirSync(SHOTS, { recursive: true });
execFileSync(process.execPath, ['build.mjs'], { cwd: ROOT, env: { ...process.env, API_BASE_URL: API }, stdio: 'inherit' });
const api = spawn(process.execPath, ['server.js'], { cwd: SERVER, env: { ...process.env, PORT: '3220', DB_PATH: DB, CORS_ORIGIN: SITE } });
const web = spawn(process.execPath, ['serve.mjs', '5220'], { cwd: ROOT });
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
  const roles = [['salma@medicare.test', 'doctor'], ['sec1@medicare.test', 'secretary'], ['dyba8561@gmail.com', 'admin']];
  for (const [email, role] of roles.filter((r) => !process.env.ROLE || r[1] === process.env.ROLE)) {
    for (const [w, h, label] of [[1440, 900, 'desktop'], [390, 844, 'phone'], [820, 1100, 'tablet']]) {
      for (const theme of ['light', 'dark']) {
        const p = await newPage(); await p.setViewport({ width: w, height: h });
        await p.goto(SITE + '/', { waitUntil: 'networkidle0' });
        await p.evaluate((t) => { sessionStorage.clear(); sessionStorage.setItem('mc_splash_seen', '1'); localStorage.setItem('mc_theme', t); }, theme);
        await p.reload({ waitUntil: 'networkidle0' });
        await p.type('input[type=email]', email); await p.type('input[type=password]', '123456'); await clickBtn(p, 'دخول'); await sleep(1200);
        const links = await p.$$eval('a.nav', (a) => a.map((x) => x.getAttribute('href')));
        check(`${role}/${label}/${theme}: sidebar has links`, links.length >= 3, String(links));
        for (const href of links) {
          await p.evaluate((x) => { location.hash = x; }, href); await sleep(900);
          const m = await p.evaluate(() => ({ ow: document.documentElement.scrollWidth - window.innerWidth, bg: getComputedStyle(document.body).backgroundColor, empty: document.querySelector('main, .content, #view')?.innerText.trim().length === 0, errs: [...document.querySelectorAll('.err')].map((e) => e.textContent) }));
          check(`${role}/${label}/${theme} ${href}: no sideways scroll`, m.ow <= 1, 'overflow ' + m.ow);
          check(`${role}/${label}/${theme} ${href}: theme colour right`, theme === 'dark' ? m.bg === 'rgb(10, 22, 19)' : m.bg !== 'rgb(10, 22, 19)', m.bg);
          check(`${role}/${label}/${theme} ${href}: page has content, no error box`, !m.empty && m.errs.length === 0, JSON.stringify(m.errs));
          if (theme === 'light' && label === 'phone') await shot(p, `sweep-${role}-phone-${href.replace(/[^a-z]/g, '')}`);
        }
        // unknown route, back/forward
        await p.evaluate(() => { location.hash = '#/does-not-exist'; }); await sleep(600);
        check(`${role}/${label}/${theme}: unknown route does not crash`, (await text(p)).length > 20);
        await p.close();
      }
    }
  }
  check('no page error, failed request or console error in the sweep', problems.length === 0, '\n' + problems.slice(0, 8).join('\n'));
} catch (err) { failed.push('crashed: ' + err.message); console.log('CRASH', err.stack); }
await browser.close(); api.kill(); web.kill();
console.log(`\n${passed} passed, ${failed.length} failed`); if (failed.length) { console.log('Failed:', failed.slice(0, 40).join(' | ')); process.exit(1); }
