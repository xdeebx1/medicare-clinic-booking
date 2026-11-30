/** Doctor pictures: every demo doctor has a placeholder, an uploaded picture replaces it and is what patients get. Port 3109. */
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
const PORT = 3109, BASE = `http://127.0.0.1:${PORT}`, DB = '/tmp/medicare-photos.db';
rmSync(DB, { force: true });
const server = spawn(process.execPath, ['server.js'], { cwd: join(import.meta.dirname, '..'), env: { ...process.env, PORT: String(PORT), DB_PATH: DB }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('listening') && r()));
let passed = 0; const failed = [];
const check = (n, ok, x = '') => { if (ok) { passed++; console.log('PASS ', n); } else { failed.push(n); console.log('FAIL ', n, x); } };
const raw = async (method, path, body, token) => fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
const call = async (m, p, b, t) => { const r = await raw(m, p, b, t); const x = await r.text(); let d; try { d = JSON.parse(x); } catch { d = x; } return { status: r.status, data: d }; };
const login = async (e) => (await call('POST', '/api/auth/login', { email: e, password: '123456' })).data.token;
try {
  const patient = await login('ahmed@example.com');
  const list = (await call('GET', '/api/doctors', null, patient)).data;
  check('24 demo doctors listed', list.length === 24, String(list.length));
  check('every doctor has has_photo=true and a user_id', list.every((d) => d.has_photo === true && Number.isInteger(d.user_id)));
  const one = (await call('GET', '/api/doctors/1')).data;
  check('doctor details carry has_photo and user_id', one.has_photo === true && Number.isInteger(one.user_id));
  let ok = 0, sizes = new Set();
  for (const d of list) { const r = await raw('GET', `/api/doctors/${d.id}/photo`, null, patient); const b = Buffer.from(await r.arrayBuffer()); if (r.status === 200 && r.headers.get('content-type') === 'image/jpeg' && b[0] === 0xff && b[1] === 0xd8 && b.length < 250000) ok++; sizes.add(createHash('sha1').update(b).digest('hex')); }
  check('every doctor photo is a real JPEG under 250 KB', ok === 24, String(ok));
  check('several different placeholder pictures (3 real demo photos + tinted placeholders)', sizes.size >= 8, String(sizes.size));
  check('photo needs a sign-in', (await raw('GET', '/api/doctors/1/photo')).status === 401);
  check('no picture for an unknown doctor', (await raw('GET', '/api/doctors/9999/photo', null, patient)).status === 404);
  // the doctor uploads a new picture: patients get exactly that
  const salma = await login('salma@medicare.test');
  const before = Buffer.from(await (await raw('GET', '/api/doctors/1/photo', null, patient)).arrayBuffer());
  // 1x1 PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
  const up = await call('PUT', '/api/me/photo', { image_base64: png.toString('base64') }, salma);
  check('doctor can upload a new picture', up.status === 200, JSON.stringify(up.data));
  const after = await raw('GET', '/api/doctors/1/photo', null, patient);
  const ab = Buffer.from(await after.arrayBuffer());
  check('patients now get the uploaded picture', after.status === 200 && after.headers.get('content-type') === 'image/png' && ab.equals(png) && !ab.equals(before));
  
  await call('DELETE', '/api/me/photo', null, salma);
  check('after deleting, the doctor has no picture (app shows its fallback)', (await raw('GET', '/api/doctors/1/photo', null, patient)).status === 404 && (await call('GET', '/api/doctors/1')).data.has_photo === false);
} catch (e) { failed.push('crashed ' + e.message); console.log(e.stack); }
server.kill();
console.log(`\n${passed} passed, ${failed.length} failed`); process.exit(failed.length ? 1 : 0);
