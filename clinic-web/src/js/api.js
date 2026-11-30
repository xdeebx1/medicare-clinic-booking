// Talks to the MediCare server (the same one the Android app uses). Base URL comes from config.js, set at build time.
const BASE = String(window.MEDICARE_API_URL || '').replace(/\/+$/, '');
const KEY = 'mc_token';
export const session = {
  get token() { return sessionStorage.getItem(KEY) || ''; },
  set token(t) { if (t) sessionStorage.setItem(KEY, t); else sessionStorage.removeItem(KEY); },
};
export class ApiError extends Error { constructor(status, message, raw) { super(message); this.status = status; this.raw = raw; } }
const KNOWN = {
  'Wrong email or password': 'الإيميل أو كلمة السر غلط',
  'This account is disabled': 'الحساب ده موقوف، كلّم الإدارة',
  'Appointment is already booked': 'الحجز حالته اتغيّرت، حدّث الصفحة',
  'This email is already registered': 'الإيميل ده مسجّل قبل كده',
  'This doctor already has a secretary': 'الدكتور ده عنده سكرتير بالفعل',
  'write a diagnosis before sending the prescription': 'اكتب التشخيص قبل ما تبعت الروشتة',
  'The visit is not open': 'الزيارة مش مفتوحة، ابدأ الكشف الأول',
};
export async function api(method, path, body) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (session.token) headers.authorization = 'Bearer ' + session.token;
  let res;
  try { res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new ApiError(0, 'مش قادر أوصل للسيرفر. اتأكد من الإنترنت وإن السيرفر شغال.'); }
  let data = null; const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (res.ok) return data;
  const raw = data && data.error ? String(data.error) : '';
  let msg = KNOWN[raw];
  if (!msg) {
    if (res.status === 401) msg = 'الجلسة خلصت، سجّل دخولك تاني';
    else if (res.status === 403) msg = 'مش مسموحلك بالحاجة دي';
    else if (res.status === 429) msg = 'محاولات كتير، استنى شوية وجرّب تاني';
    else if (res.status === 404) msg = 'مش موجود';
    else if (res.status === 409) msg = 'الحالة اتغيّرت، حدّث الصفحة';
    else if (res.status === 400) msg = 'في بيانات مش مظبوطة' + (raw ? ': ' + raw : '');
    else msg = 'حصلت مشكلة في السيرفر';
  }
  if (res.status === 401 && session.token && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event('mc-expired'));
  throw new ApiError(res.status, msg, raw);
}
export const apiBase = BASE;
