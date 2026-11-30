// Admin pages: overview, users, all bookings, clinics and doctors, secretaries.
import { api } from './api.js';
import { h, btn, pill, timeOf, dayOf, toast, field, tabs, confirmDialog, empty, STATUS } from './ui.js';
import { stat } from './common.js';

const ROLE = { patient: 'مريض', doctor: 'دكتور', secretary: 'سكرتارية', admin: 'أدمن' };
const roleClass = { doctor: 'so', secretary: 'am', admin: 'rd', patient: '' };
const randomPass = () => { const a = new Uint8Array(9); crypto.getRandomValues(a); return Array.from(a, (x) => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('') + '7'; };
const input = (o = {}) => h('input', { class: 'inp', ...o });

export async function adminPages(me) {
  const sub = 'كل العيادات';
  const routes = {
    overview: { title: 'نظرة عامة', sub, live: true, async render(host) {
      const [s, appts] = await Promise.all([api('GET', '/api/admin/stats'), api('GET', '/api/admin/appointments')]);
      const latest = appts.slice(0, 8);
      const counts = {}; appts.forEach((a) => { counts[a.doctor_name] = (counts[a.doctor_name] || 0) + 1; });
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5), max = top[0] ? top[0][1] : 1;
      host.append(h('div', { class: 'stats' }, stat(s.patients, 'مريض'), stat(s.doctors, 'دكتور'), stat(s.secretaries, 'سكرتارية'), stat(s.clinics, 'عيادة')),
        h('div', { class: 'stats' }, stat(s.pending, 'بانتظار التأكيد'), stat(s.booked, 'مؤكدة'), stat(s.completed, 'تمت'), stat(s.cancelled, 'اتلغت')),
        h('div', { class: 'cols' },
          h('div', { class: 'card' }, h('h2', {}, 'آخر الحجوزات'), latest.length ? latest.map((a) => h('div', { class: 'rowi' }, h('div', { class: 't' }, timeOf(a.starts_at), h('small', {}, dayOf(a.starts_at))), h('div', { class: 'grow' }, h('div', { class: 'nm' }, a.patient_name), h('div', { class: 'mu' }, 'د. ' + a.doctor_name.replace(/^د\.\s*/, ''))), pill(a.status))) : empty('مفيش حجوزات', '')),
          h('div', { class: 'card' }, h('h2', {}, 'الأكتر حجزًا'), top.length ? top.map(([n, c]) => h('div', { class: 'rowi' }, h('div', { class: 'nm grow' }, 'د. ' + n.replace(/^د\.\s*/, '')), h('div', { class: 'bar' }, (() => { const i = h('i'); i.style.width = Math.round(c / max * 100) + '%'; return i; })()), h('span', { class: 'mu' }, c))) : h('div', { class: 'mu pad' }, 'لسه مفيش بيانات.'))));
    } },
    users: { title: 'المستخدمين', sub: 'حظر وفك حظر الحسابات', async render(host, ctx) {
      const users = await api('GET', '/api/admin/users');
      const tab = sessionStorage.getItem('mc_utab') || 'all';
      const rows = users.filter((u) => tab === 'all' || u.role === tab);
      const q = input({ type: 'search', placeholder: 'ابحث بالاسم أو الإيميل', 'aria-label': 'بحث' });
      const body = h('tbody');
      const draw = () => { body.innerHTML = ''; const t = q.value.trim().toLowerCase();
        rows.filter((u) => !t || u.full_name.toLowerCase().includes(t) || u.email.toLowerCase().includes(t)).forEach((u) => body.append(h('tr', {},
          h('td', { class: 'nm' }, u.full_name), h('td', { class: 'mu ltr' }, u.email), h('td', {}, h('span', { class: 'pill ' + (u.disabled ? 'rd' : roleClass[u.role]) }, ROLE[u.role] + (u.disabled ? ' (محظور)' : ''))), h('td', { class: 'mu' }, u.last_login_at ? u.last_login_at.slice(0, 16).replace('T', ' ') : 'لسه ما دخلش'), h('td', { class: 'mu' }, u.bookings),
          h('td', {}, u.id === me.id ? null : btn(u.disabled ? 'فك الحظر' : 'حظر', async () => {
            if (!u.disabled && !(await confirmDialog(`حظر ${u.full_name}؟`, 'هيتخرج من كل الأجهزة فورًا ومش هيقدر يدخل لحد ما تفك الحظر.', 'حظر', true))) return;
            try { await api('PATCH', `/api/admin/users/${u.id}/disabled`, { disabled: !u.disabled }); toast(u.disabled ? 'اتفك الحظر' : 'اتحظر الحساب'); await ctx.reload(); } catch (e) { toast(e.message, 'err'); }
          }, u.disabled ? '' : 'gh'))))); };
      q.addEventListener('input', draw); draw();
      host.append(h('div', { class: 'row gap spread' }, tabs([['all', 'الكل'], ['patient', 'مرضى'], ['doctor', 'دكاترة'], ['secretary', 'سكرتارية'], ['admin', 'أدمن']], tab, (k) => { sessionStorage.setItem('mc_utab', k); ctx.reload(); }), h('div', { class: 'searchbox' }, q)),
        h('div', { class: 'card tablecard' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['الاسم', 'الإيميل', 'النوع', 'آخر دخول', 'حجوزات', ''].map((x) => h('th', {}, x)))), body)));
    } },
    bookings: { title: 'الحجوزات', sub: 'كل حجوزات العيادات', live: true, async render(host, ctx) {
      const list = await api('GET', '/api/admin/appointments'); const tab = sessionStorage.getItem('mc_atab') || 'all';
      const rows = list.filter((a) => tab === 'all' || a.status === tab);
      host.append(tabs([['all', 'الكل'], ['pending', 'بانتظار التأكيد'], ['booked', 'مؤكدة'], ['completed', 'تمت'], ['cancel_requested', 'طلب إلغاء'], ['cancelled', 'اتلغت']], tab, (k) => { sessionStorage.setItem('mc_atab', k); ctx.reload(); }),
        h('div', { class: 'card tablecard' }, rows.length ? h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['الميعاد', 'اليوم', 'المريض', 'الدكتور', 'سبب الزيارة', 'الحالة'].map((x) => h('th', {}, x)))),
          h('tbody', {}, rows.slice(0, 200).map((a) => h('tr', {}, h('td', { class: 'nm' }, timeOf(a.starts_at)), h('td', { class: 'mu' }, dayOf(a.starts_at)), h('td', { class: 'nm' }, a.patient_name), h('td', {}, 'د. ' + a.doctor_name.replace(/^د\.\s*/, '')), h('td', { class: 'mu' }, a.reason || '-'), h('td', {}, pill(a.status)))))) : empty('مفيش حجوزات هنا', '')));
    } },
    clinics: { title: 'العيادات والأطباء', sub: 'إضافة عيادة أو دكتور', async render(host, ctx) {
      const [clinics, doctors] = await Promise.all([api('GET', '/api/clinics'), api('GET', '/api/doctors')]);
      const cf = { name: input({ placeholder: 'اسم العيادة' }), address: input({ placeholder: 'العنوان' }), city: input({ placeholder: 'المدينة' }), phone: input({ placeholder: 'تليفون العيادة', dir: 'ltr' }) };
      const df = { full_name: input({ placeholder: 'د. ...' }), email: input({ type: 'email', dir: 'ltr', placeholder: 'doctor@example.com' }), phone: input({ dir: 'ltr', placeholder: '01xxxxxxxxx' }), password: input({ dir: 'ltr', value: randomPass() }), specialty: input({ placeholder: 'باطنة، أطفال...' }), fee: input({ type: 'number', min: 0, value: 200 }),
        clinic_id: h('select', { class: 'inp' }, clinics.map((c) => h('option', { value: c.id }, `${c.name} (${c.city})`))) };
      const addClinic = btn('إضافة العيادة', async () => { try { await api('POST', '/api/admin/clinics', Object.fromEntries(Object.entries(cf).map(([k, v]) => [k, v.value.trim()]))); toast('اتضافت العيادة'); await ctx.reload(); } catch (e) { toast(e.message, 'err'); } });
      const addDoc = btn('إضافة الدكتور', async () => {
        const b = { full_name: df.full_name.value.trim(), email: df.email.value.trim(), phone: df.phone.value.trim(), password: df.password.value, specialty: df.specialty.value.trim(), fee: Number(df.fee.value), clinic_id: Number(df.clinic_id.value) };
        if (b.password.length < 8) return toast('كلمة السر 8 حروف على الأقل', 'err');
        try { await api('POST', '/api/admin/doctors', b); toast('اتضاف الدكتور. اكتب كلمة السر ده للدكتور: ' + b.password); await ctx.reload(); } catch (e) { toast(e.message, 'err'); }
      });
      host.append(h('div', { class: 'cols half' },
        h('div', {}, h('div', { class: 'card' }, h('h2', {}, 'إضافة دكتور'), h('div', { class: 'two' }, field('الاسم', df.full_name), field('الإيميل', df.email), field('التليفون', df.phone), field('كلمة السر', df.password, 'اكتبها للدكتور، ومش هتظهر تاني.'), field('التخصص', df.specialty), field('سعر الكشف', df.fee)), field('العيادة', df.clinic_id), addDoc),
          h('div', { class: 'card mt' }, h('h2', {}, 'إضافة عيادة'), h('div', { class: 'two' }, field('الاسم', cf.name), field('المدينة', cf.city), field('العنوان', cf.address), field('التليفون', cf.phone)), addClinic)),
        h('div', { class: 'card' }, h('h2', {}, `الأطباء (${doctors.length})`), doctors.map((d) => h('div', { class: 'rowi' }, h('div', { class: 'grow' }, h('div', { class: 'nm' }, 'د. ' + d.name.replace(/^د\.\s*/, '')), h('div', { class: 'mu' }, `${d.specialty} · ${d.clinic_name}`)), h('span', { class: 'mu' }, d.fee + ' ج.م'))))));
    } },
    secretaries: { title: 'السكرتارية', sub: 'سكرتير واحد لكل دكتور', async render(host, ctx) {
      const [staff, doctors] = await Promise.all([api('GET', '/api/admin/staff'), api('GET', '/api/doctors')]);
      const taken = new Set(staff.map((s) => s.doctor_id)), free = doctors.filter((d) => !taken.has(d.id));
      const f = { doctor_id: h('select', { class: 'inp' }, free.map((d) => h('option', { value: d.id }, `د. ${d.name.replace(/^د\.\s*/, '')} (${d.clinic_name})`))), full_name: input({ placeholder: 'اسم السكرتير/ة' }), email: input({ type: 'email', dir: 'ltr', placeholder: 'sec@example.com' }), phone: input({ dir: 'ltr' }), password: input({ dir: 'ltr', value: randomPass() }) };
      const add = btn('إضافة السكرتير', async () => {
        const b = { doctor_id: Number(f.doctor_id.value), full_name: f.full_name.value.trim(), email: f.email.value.trim(), phone: f.phone.value.trim(), password: f.password.value };
        if (b.password.length < 8) return toast('كلمة السر 8 حروف على الأقل', 'err');
        try { await api('POST', '/api/admin/staff', b); toast('اتضافت السكرتيرة. اكتب كلمة السر دي ليها: ' + b.password); await ctx.reload(); } catch (e) { toast(e.message, 'err'); }
      });
      host.append(h('div', { class: 'cols half' },
        h('div', { class: 'card' }, h('h2', {}, 'إضافة سكرتير'), free.length ? [field('الدكتور', f.doctor_id), h('div', { class: 'two' }, field('الاسم', f.full_name), field('الإيميل', f.email), field('التليفون', f.phone), field('كلمة السر', f.password, 'اكتبها للسكرتير، ومش هتظهر تاني.')), add] : h('div', { class: 'mu pad' }, 'كل الدكاترة عندهم سكرتير.')),
        h('div', { class: 'card' }, h('h2', {}, `سكرتارية الأطباء (${staff.length})`), staff.map((s) => h('div', { class: 'rowi' }, h('div', { class: 'grow' }, h('div', { class: 'nm' }, s.full_name), h('div', { class: 'mu ltr' }, s.email)), h('span', { class: 'mu' }, 'د. ' + s.doctor_name.replace(/^د\.\s*/, ''))))))); 
    } },
  };
  return { nav: [['overview', 'نظرة عامة', 'chart'], ['users', 'المستخدمين', 'users'], ['bookings', 'الحجوزات', 'cal'], ['clinics', 'العيادات والأطباء', 'bldg'], ['secretaries', 'السكرتارية', 'users']], routes };
}
