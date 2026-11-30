/** CORS: only the exact origins in CORS_ORIGIN are allowed (comma-separated list); default is no CORS at all. Ports 3107 and 3108. */
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
let passed = 0; const failed = [];
const check = (n, ok, x = '') => { if (ok) { passed++; console.log('PASS ', n); } else { failed.push(n); console.log('FAIL ', n, x); } };
async function run(port, cors, fn) {
  const db = `/tmp/medicare-cors-${port}.db`; rmSync(db, { force: true });
  const env = { ...process.env, PORT: String(port), DB_PATH: db }; delete env.CORS_ORIGIN; if (cors) env.CORS_ORIGIN = cors;
  const s = spawn(process.execPath, ['server.js'], { cwd: join(import.meta.dirname, '..'), env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => s.stdout.on('data', (d) => String(d).includes('listening') && r()));
  try { await fn(`http://127.0.0.1:${port}`); } finally { s.kill(); }
}
const A = 'https://clinic.vercel.app', B = 'http://localhost:5173', EVIL = 'https://evil.example';
await run(3107, `${A}, ${B}`, async (base) => {
  const get = (o) => fetch(base + '/api/health', { headers: o ? { origin: o } : {} });
  check('listed origin A is allowed', (await get(A)).headers.get('access-control-allow-origin') === A);
  check('listed origin B is allowed', (await get(B)).headers.get('access-control-allow-origin') === B);
  check('unlisted origin gets no CORS header', !(await get(EVIL)).headers.get('access-control-allow-origin'));
  check('a look-alike origin is refused', !(await get(A + '.evil.example')).headers.get('access-control-allow-origin'));
  check('never a wildcard', (await get(EVIL)).headers.get('access-control-allow-origin') !== '*');
  const pre = await fetch(base + '/api/appointments', { method: 'OPTIONS', headers: { origin: A, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' } });
  check('preflight from the allowed origin is 204 with headers', pre.status === 204 && /authorization/i.test(pre.headers.get('access-control-allow-headers') || '') && /POST/.test(pre.headers.get('access-control-allow-methods') || ''));
  const bad = await fetch(base + '/api/appointments', { method: 'OPTIONS', headers: { origin: EVIL, 'access-control-request-method': 'POST' } });
  check('preflight from another origin is not allowed', bad.status !== 204 && !bad.headers.get('access-control-allow-origin'));
  check('same-origin / no Origin header still works', (await get()).status === 200);
});
await run(3108, '', async (base) => {
  const r = await fetch(base + '/api/health', { headers: { origin: A } });
  check('default (no CORS_ORIGIN): no CORS header at all', !r.headers.get('access-control-allow-origin'));
});
console.log(`\n${passed} passed, ${failed.length} failed`); process.exit(failed.length ? 1 : 0);
