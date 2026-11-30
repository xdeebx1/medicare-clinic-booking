// Build step for Vercel (and for local use): copies src/ to dist/ and writes the two things that depend on the environment.
//   API_BASE_URL  the MediCare server, e.g. https://medicare-api.onrender.com  (required in production)
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = import.meta.dirname, src = join(root, 'src'), dist = join(root, 'dist');
const raw = (process.env.API_BASE_URL || '').trim().replace(/\/+$/, '');
const onVercelProd = process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production';
if (!raw && onVercelProd) { console.error('API_BASE_URL is not set. Add it in Vercel > Project > Settings > Environment Variables, then redeploy.'); process.exit(1); }
const api = raw || 'http://localhost:3000';
let origin;
try { const u = new URL(api); if (!/^https?:$/.test(u.protocol)) throw new Error('protocol'); origin = u.origin; }
catch { console.error(`API_BASE_URL is not a valid http(s) URL: ${api}`); process.exit(1); }
if (onVercelProd && !origin.startsWith('https://')) { console.error('API_BASE_URL must be https:// in production (the site itself is https, the browser blocks http calls).'); process.exit(1); }

rmSync(dist, { recursive: true, force: true }); mkdirSync(dist, { recursive: true });
cpSync(src, dist, { recursive: true });
writeFileSync(join(dist, 'config.js'), `window.MEDICARE_API_URL = ${JSON.stringify(api)};\n`);
const csp = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'", `connect-src 'self' ${origin}`, "base-uri 'none'", "form-action 'none'", "object-src 'none'"].join('; ');
const html = readFileSync(join(dist, 'index.html'), 'utf8').replace('__CSP__', csp);
writeFileSync(join(dist, 'index.html'), html);
console.log(`built dist/ for API ${api}`);
