// Small UI helpers. Everything that comes from the server goes through textContent (never innerHTML).
export const h = (tag, props, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(9)) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return e;
};
export const icon = (name) => {
  const d = { home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    queue: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6M17 5.5a3 3 0 010 5.5M19 14.5c1.7.7 2.8 2.4 2.8 4.5"/>',
    doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6"/>', bldg: '<path d="M4 21V5l8-2v18M12 9h8v12M7 9h2M7 13h2M7 17h2M15 13h2M15 17h2"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>', out: '<path d="M9 21H5V3h4M16 17l5-5-5-5M21 12H9"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', moon: '<path d="M21 13A9 9 0 1111 3a7 7 0 0010 10z"/>' }[name] || '';
  const s = document.createElement('span'); s.className = 'ico';
  s.innerHTML = `<svg viewBox="0 0 24 24">${d}</svg>`; return s;
};
export const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fmtTime = (s) => { const [H, M] = s.split(':').map(Number); return `${H % 12 || 12}:${String(M).padStart(2, '0')} ${H < 12 ? 'ص' : 'م'}`; };
export const timeOf = (startsAt) => fmtTime(startsAt.slice(11, 16));
export const dayOf = (startsAt) => new Date(startsAt.slice(0, 10) + 'T12:00:00').toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
export const longDate = () => new Date().toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const STATUS = {
  pending: ['بانتظار التأكيد', 'am'], booked: ['مؤكد', 'gr'], cancel_requested: ['طلب إلغاء', 'rd'], cancelled: ['اتلغى', 'gr'],
  rejected: ['اترفض', 'gr'], arrived: ['وصل', ''], in_consultation: ['في الكشف', 'so'], completed: ['تمت الزيارة', 'gr'],
};
export const pill = (status) => { const [t, c] = STATUS[status] || [status, 'gr']; return h('span', { class: 'pill ' + c }, t); };
export const btn = (label, onclick, cls = '') => h('button', { class: 'btn ' + cls, type: 'button', onclick }, label);

let toastTimer;
export function toast(msg, kind = '') {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.className = 'show ' + kind; t.textContent = msg;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 3800);
}
/** A confirmation dialog. Resolves true or false. */
export function confirmDialog(title, text, okLabel, danger = false) {
  return new Promise((resolve) => {
    const done = (v) => { ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') done(false); };
    const ov = h('div', { class: 'ov', onclick: (e) => { if (e.target === ov) done(false); } },
      h('div', { class: 'dlg', role: 'dialog', 'aria-modal': 'true' },
        h('h2', {}, title), h('div', { class: 'mu dlgtext' }, text),
        h('div', { class: 'row gap' }, btn(okLabel, () => done(true), danger ? 'rd lg' : 'lg'), btn('رجوع', () => done(false), 'gh lg'))));
    document.addEventListener('keydown', onKey); document.body.append(ov); ov.querySelector('button').focus();
  });
}
export const avatar = (name) => h('div', { class: 'av' }, (name || '؟').replace(/^د\.\s*/, '').trim().charAt(0));
export const skeleton = (n = 3) => h('div', { class: 'card' }, Array.from({ length: n }, () => h('div', { class: 'sk' })));
export const empty = (title, text) => h('div', { class: 'empty' }, h('b', {}, title), text);
export function field(label, input, hint) { return h('div', { class: 'field' }, h('label', {}, label), input, hint ? h('div', { class: 'mu hint' }, hint) : null); }
export function tabs(items, active, onPick) {
  return h('div', { class: 'tabs', role: 'tablist' }, items.map(([k, l]) => h('button', { class: 'tab' + (k === active ? ' on' : ''), type: 'button', role: 'tab', onclick: () => onPick(k) }, l)));
}
