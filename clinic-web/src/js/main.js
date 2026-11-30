import { api, session, ApiError, apiBase } from './api.js';
import { h, icon, toast, btn, field, longDate, skeleton, empty } from './ui.js';
import { logoSvg } from './logo.js';
import { runSplash } from './splash.js';
import { doctorPages } from './doctor.js';
import { secretaryPages } from './secretary.js';
import { adminPages } from './admin.js';

const app = document.getElementById('app');
const ROLES = { doctor: doctorPages, secretary: secretaryPages, admin: adminPages };
let me = null, pages = null, current = null, pollTimer = 0;

// ---- theme: light or dark, remembered on this browser
const theme = localStorage.getItem('mc_theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const setTheme = (t) => { document.documentElement.dataset.theme = t; localStorage.setItem('mc_theme', t); };
setTheme(theme);

function logoBox(size) { const d = h('div', { class: 'logobox' }); d.innerHTML = logoSvg(size); return d; }

// ---- login (doctor, secretary and admin only)
function loginView(message = '') {
  stopPoll(); app.innerHTML = '';
  const email = h('input', { class: 'inp', type: 'email', autocomplete: 'username', dir: 'ltr', placeholder: 'name@example.com', required: true });
  const pass = h('input', { class: 'inp', type: 'password', autocomplete: 'current-password', dir: 'ltr', placeholder: '••••••••', required: true });
  const err = h('div', { class: 'err', hidden: !message, role: 'alert' }, message);
  const go = h('button', { class: 'btn lg', type: 'submit' }, 'دخول');
  const form = h('form', { class: 'card logincard', novalidate: true,
    onsubmit: async (e) => {
      e.preventDefault(); err.hidden = true;
      if (!email.value.trim() || !pass.value) { err.textContent = 'اكتب الإيميل وكلمة السر'; err.hidden = false; return; }
      go.disabled = true; go.textContent = 'ثانية واحدة...';
      try {
        const r = await api('POST', '/api/auth/login', { email: email.value.trim(), password: pass.value });
        if (!ROLES[r.user.role]) {
          session.token = r.token;
          try { await api('POST', '/api/auth/logout'); } catch { /* the token is dropped below anyway */ }
          session.token = '';
          err.textContent = 'الموقع ده للدكتور والسكرتارية بس. لو إنت مريض، استخدم تطبيق MediCare على موبايلك.'; err.hidden = false;
        } else { session.token = r.token; await boot(); return; }
      } catch (x) { err.textContent = x.message; err.hidden = false; }
      go.disabled = false; go.textContent = 'دخول';
    } },
    h('h2', { class: 'logintitle' }, 'أهلاً بيك تاني'), h('div', { class: 'mu loginsub' }, 'سجّل دخولك بحساب الدكتور أو السكرتارية أو الإدارة'),
    err, field('الإيميل', email), field('كلمة السر', pass), go);
  app.append(h('div', { class: 'login' },
    h('div', { class: 'lf' }, form),
    h('div', { class: 'lh' }, h('div', { class: 'lbox' }, logoBox(66)), h('h1', { dir: 'ltr' }, 'MediCare'), h('p', {}, 'سجّل دخولك وكل مواعيدك مستنياك.'), h('p', { class: 'small' }, 'موقع الدكتور والسكرتارية والإدارة')),
    h('button', { class: 'themebtn floating', type: 'button', 'aria-label': 'تبديل الوضع', onclick: toggleTheme }, icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'))));
  email.focus();
}
function toggleTheme() { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); if (me) render(); else loginView(); }

// ---- shell
function shell(content, title, sub) {
  const nav = pages.nav.map(([route, label, ic, badge]) => h('a', { class: 'nav' + (current === route ? ' on' : ''), href: '#/' + route }, icon(ic), h('span', {}, label), badge ? h('span', { class: 'cnt', id: 'badge-' + route }, '') : null));
  const who = { doctor: 'دكتور', secretary: 'سكرتارية', admin: 'أدمن' }[me.role];
  return h('div', { class: 'appwrap' },
    h('aside', { class: 'side' },
      h('div', { class: 'brand' }, logoBox(44), h('div', {}, h('b', { dir: 'ltr' }, 'MediCare'), h('small', {}, 'موقع العيادة'))),
      h('nav', {}, nav),
      h('div', { class: 'me' }, h('div', { class: 'av' }, me.full_name.replace(/^د\.\s*/, '').charAt(0)), h('div', {}, h('b', {}, me.full_name), h('small', {}, who))),
      h('button', { class: 'nav logout', type: 'button', onclick: logout }, icon('out'), h('span', {}, 'تسجيل الخروج'))),
    h('div', { class: 'main' },
      h('header', { class: 'top' }, h('div', {}, h('h1', {}, title), h('small', {}, sub || '')), h('div', { class: 'sp' }),
        h('div', { class: 'chip datechip' }, longDate()),
        h('button', { class: 'themebtn', type: 'button', 'aria-label': 'تبديل الوضع فاتح أو داكن', onclick: toggleTheme }, icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon'))),
      h('div', { class: 'content', id: 'content' }, content)));
}
async function logout() {
  stopPoll();
  try { await api('POST', '/api/auth/logout'); } catch { /* leaving anyway */ }
  session.token = ''; me = null; location.hash = ''; loginView();
}

// ---- router
const route = () => (location.hash.replace(/^#\//, '') || '').split('?')[0];
async function render(silent = false) {
  if (!me) return;
  const full = route() || pages.nav[0][0];
  const [name, ...args] = full.split('/');
  const page = pages.routes[name];
  if (!page) { location.hash = '#/' + pages.nav[0][0]; return; }
  current = name;
  const parent = pages.nav.find((n) => n[0] === name || (page.parent && n[0] === page.parent));
  if (!silent) {
    app.innerHTML = ''; app.append(shell(skeleton(4), page.title, ''));
  }
  const host = document.createElement('div'); host.className = 'pagehost';
  try {
    const sub = await page.render(host, { me, args, reload: () => render(true), toast });
    const old = document.getElementById('content');
    const scroll = old ? old.scrollTop : 0;
    app.innerHTML = ''; current = page.parent || name;
    app.append(shell(host, page.title, (sub && sub.sub) || page.sub || ''));
    document.getElementById('content').scrollTop = silent ? scroll : 0;
    if (sub && sub.badges) for (const [r, n] of Object.entries(sub.badges)) { const b = document.getElementById('badge-' + r); if (b) { b.textContent = n; b.hidden = !n; } }
    startPoll(page.live ? () => render(true) : null);
  } catch (x) {
    if (x instanceof ApiError && x.status === 401) return expired();
    if (silent) return;
    app.innerHTML = ''; app.append(shell(h('div', { class: 'card' }, empty('حصلت مشكلة', x.message), h('div', { class: 'center' }, btn('حاول تاني', () => render()))), page.title, ''));
  }
}
function startPoll(fn) {
  stopPoll(); if (!fn) return;
  pollTimer = setInterval(() => {
    // Refresh quietly every 20s, but never while a dialog is open or someone is typing in a field.
    if (document.hidden || document.querySelector('.ov') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
    fn();
  }, 20000);
}
function stopPoll() { clearInterval(pollTimer); pollTimer = 0; }
function expired() { stopPoll(); session.token = ''; me = null; loginView('الجلسة خلصت، سجّل دخولك تاني'); }
window.addEventListener('mc-expired', expired);
window.addEventListener('hashchange', () => { if (me) render(); });

async function boot() {
  if (!session.token) return loginView();
  try {
    me = await api('GET', '/api/me');
    if (!ROLES[me.role]) { session.token = ''; me = null; return loginView('الموقع ده للدكتور والسكرتارية بس.'); }
    pages = await ROLES[me.role](me);
    if (!location.hash || !pages.routes[route().split('/')[0]]) location.hash = '#/' + pages.nav[0][0];
    await render();
  } catch (x) { me = null; if (x.status === 401) { session.token = ''; loginView(); } else loginView(x.message); }
}

(async () => {
  document.title = 'MediCare | موقع العيادة';
  if (!sessionStorage.getItem('mc_splash_seen')) { sessionStorage.setItem('mc_splash_seen', '1'); const p = boot(); await runSplash(); await p; } else await boot();
})();
