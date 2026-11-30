/** Search and specialty chips: the home tiles send the specialty as q; it must find doctors (Arabic letter variants too). Port 3110. */
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
const PORT = 3110, BASE = `http://127.0.0.1:${PORT}`, DB = '/tmp/medicare-search.db';
rmSync(DB, { force: true });
const server = spawn(process.execPath, ['server.js'], { cwd: join(import.meta.dirname, '..'), env: { ...process.env, PORT: String(PORT), DB_PATH: DB }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('listening') && r()));
let passed = 0; const failed = [];
const check = (n, ok, x = '') => { if (ok) { passed++; console.log('PASS ', n); } else { failed.push(n); console.log('FAIL ', n, x); } };
const raw = async (method, path, body, token) => fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
const call = async (m, p, b, t) => { const r = await raw(m, p, b, t); const x = await r.text(); let d; try { d = JSON.parse(x); } catch { d = x; } return { status: r.status, data: d }; };
const login = async (e) => (await call('POST', '/api/auth/login', { email: e, password: '123456' })).data.token;
try {
  const p = await login('ahmed@example.com');
  const find = async (q) => (await call('GET', '/api/doctors?q=' + encodeURIComponent(q), null, p)).data;
  const chips = { 'باطنة': ['باطنة'], 'أطفال': ['أطفال'], 'جلدية': ['جلدية'], 'أسنان': ['أسنان'], 'نسا': ['نساء وتوليد'], 'قلب': ['قلب'], 'عظام': ['عظام'], 'عيون': ['عيون'] };
  for (const [chip, specs] of Object.entries(chips)) {
    const r = await find(chip);
    check(`chip "${chip}" finds doctors of that specialty`, r.length > 0 && r.every((d) => specs.some((s) => d.specialty.includes(s))), String(r.length));
  }
  check('باطنة finds 3 internists', (await find('باطنة')).length === 3, String((await find('باطنة')).length));
  check('hamza variants match (اطفال = أطفال)', (await find('اطفال')).length === (await find('أطفال')).length && (await find('اطفال')).length > 0);
  check('ta marbuta variants match (جلديه = جلدية)', (await find('جلديه')).length === (await find('جلدية')).length && (await find('جلديه')).length > 0);
  check('doctor name still works', (await find('سلمى')).some((d) => d.name.includes('سلمى')));
  const clinic = (await call('GET', '/api/clinics', null, p)).data[0];
  check('clinic name finds its doctors', (await find(clinic.name)).length > 0);
  check('clinics search still works', (await call('GET', '/api/clinics?q=' + encodeURIComponent(clinic.name), null, p)).data.length >= 1);
  check('empty q lists all 24', (await find('')).length === 24);
  check('unknown word finds nothing', (await find('xyzqq')).length === 0);
} catch (e) { failed.push('crashed ' + e.message); console.log(e.stack); }
server.kill();
console.log(`\n${passed} passed, ${failed.length} failed`); process.exit(failed.length ? 1 : 0);
