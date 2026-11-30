// Doctor pages: home, bookings, waiting queue, visits and prescriptions, schedule and services.
import { api } from './api.js';
import { h, btn, pill, ymd, timeOf, dayOf, fmtTime, toast, field, tabs, confirmDialog, avatar, empty } from './ui.js';
import { getAppointments, todayOnly, byTime, queueOrder, stat, bookingAction, rejectWithDialog, apptRow, availabilityCard, capacityCard, emptyCard } from './common.js';

export async function doctorPages(me) {
  const doc = await api('GET', '/api/doctor/me');
  const sub = `${doc.specialty} · ${doc.clinic_name}`;
  const badge = (list) => ({ bookings: list.filter((a) => a.status === 'pending' || a.status === 'cancel_requested').length });
  const startVisit = async (a, ctx) => {
    try { await api('PATCH', `/api/appointments/${a.id}/start`); location.hash = '#/visit/' + a.id; }
    catch (e) { toast(e.message, 'err'); await ctx.reload(); }
  };
  const queueRows = (queue, ctx) => queue.map((a) => apptRow(a, [a.status === 'in_consultation'
    ? btn('فتح الزيارة', () => { location.hash = '#/visit/' + a.id; })
    : btn('بدء الكشف', () => startVisit(a, ctx), 'gh')]));
  const routes = {
    home: { title: 'أهلاً يا دكتور ' + me.full_name.replace(/^د\.\s*/, '').split(' ')[0], live: true, async render(host, ctx) {
      const list = await getAppointments(), td = todayOnly(list, ymd()).sort(byTime);
      const queue = td.filter((a) => a.status === 'arrived' || a.status === 'in_consultation').sort(queueOrder);
      const next = td.filter((a) => a.status === 'booked' || a.status === 'pending');
      host.append(h('div', { class: 'stats' }, stat(td.length, 'حجوزات النهاردة'), stat(td.filter((a) => a.status === 'arrived').length, 'في الطابور'), stat(td.filter((a) => a.status === 'in_consultation').length, 'في الكشف دلوقتي'), stat(list.filter((a) => a.status === 'pending').length, 'بانتظار تأكيد السكرتارية')),
        h('div', { class: 'cols' },
          h('div', { class: 'card' }, h('h2', {}, 'الطابور دلوقتي'), queue.length ? queueRows(queue, ctx) : empty('مفيش حد في الطابور', 'أول ما السكرتارية تسجّل وصول مريض هيظهر هنا.')),
          h('div', { class: 'card' }, h('h2', {}, 'الجاي بعد كده'), next.length ? next.map((a) => apptRow(a)) : h('div', { class: 'mu pad' }, 'مفيش حجوزات تانية النهاردة.'))));
      return { sub: `عندك ${td.length} ${td.length === 1 ? 'مريض' : 'مرضى'} النهاردة`, badges: badge(list) };
    } },
    bookings: { title: 'الحجوزات', sub: 'كل حجوزات عيادتك', live: true, async render(host, ctx) {
      const list = await getAppointments(), today = ymd();
      const tab = sessionStorage.getItem('mc_btab') || 'today';
      const pick = (k) => { sessionStorage.setItem('mc_btab', k); ctx.reload(); };
      const rows = list.filter((a) => tab === 'today' ? a.starts_at.startsWith(today) && !['cancelled', 'rejected'].includes(a.status)
        : tab === 'upcoming' ? a.starts_at.slice(0, 10) > today && !['cancelled', 'rejected'].includes(a.status)
        : tab === 'closed' ? ['cancelled', 'rejected'].includes(a.status) : true).sort((a, b) => (tab === 'all' || tab === 'closed' ? b.starts_at.localeCompare(a.starts_at) : byTime(a, b)));
      const open = (a) => ['in_consultation', 'completed'].includes(a.status) ? btn('فتح', () => { location.hash = '#/visit/' + a.id; }, 'gh')
        : a.status === 'arrived' ? btn('بدء الكشف', () => startVisit(a, ctx), 'gh')
        : a.status === 'pending' ? h('span', { class: 'act' }, btn('تأكيد', () => bookingAction(a.id, 'confirm', ctx, 'اتأكد الحجز')), btn('رفض', () => rejectWithDialog(a, ctx), 'rd')) : null;
      host.append(tabs([['today', 'النهاردة'], ['upcoming', 'الجاية'], ['all', 'كل الحجوزات'], ['closed', 'اتلغت أو اترفضت']], tab, pick),
        h('div', { class: 'card tablecard' }, rows.length ? h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['الميعاد', 'اليوم', 'المريض', 'التليفون', 'سبب الزيارة', 'الحالة', ''].map((x) => h('th', {}, x)))),
          h('tbody', {}, rows.map((a) => h('tr', {}, h('td', { class: 'nm' }, timeOf(a.starts_at)), h('td', { class: 'mu' }, dayOf(a.starts_at)), h('td', { class: 'nm' }, a.patient_name), h('td', { class: 'mu ltr' }, a.patient_phone || '-'), h('td', { class: 'mu' }, a.reason || '-'), h('td', {}, pill(a.status)), h('td', {}, open(a)))))) : empty('مفيش حجوزات هنا', 'جرّب تبويب تاني.')));
      return { badges: badge(list) };
    } },
    queue: { title: 'طابور الانتظار', sub: 'النهاردة', live: true, async render(host, ctx) {
      const list = await getAppointments(), queue = todayOnly(list, ymd()).filter((a) => a.status === 'arrived' || a.status === 'in_consultation').sort(queueOrder);
      host.append(h('div', { class: 'card' }, queue.length ? queueRows(queue, ctx) : empty('مفيش حد في الطابور', 'أول ما السكرتارية تسجّل وصول مريض هيظهر هنا.')));
      return { badges: badge(list) };
    } },
    visits: { title: 'الزيارات والروشتات', sub: 'الزيارات الجارية والمنتهية', async render(host, ctx) {
      const list = await getAppointments();
      const rows = list.filter((a) => ['in_consultation', 'completed'].includes(a.status)).sort((a, b) => b.starts_at.localeCompare(a.starts_at));
      host.append(h('div', { class: 'card' }, rows.length ? rows.map((a) => h('div', { class: 'rowi' }, h('div', { class: 't' }, timeOf(a.starts_at), h('small', {}, dayOf(a.starts_at))), h('div', { class: 'grow' }, h('div', { class: 'nm' }, a.patient_name), h('div', { class: 'mu' }, a.reason || 'كشف')), pill(a.status), h('div', { class: 'act' }, btn(a.status === 'completed' ? 'عرض الروشتة' : 'كمّل الزيارة', () => { location.hash = '#/visit/' + a.id; }, 'gh')))) : empty('لسه مفيش زيارات', 'الزيارات اللي بتبدأها بتظهر هنا.')));
      return { badges: badge(list) };
    } },
    visit: { title: 'الزيارة', parent: 'visits', sub: 'التشخيص والروشتة', async render(host, ctx) { return visitPage(host, ctx, ctx.args[0]); } },
    schedule: { title: 'الجدول والخدمات', sub: 'مواعيد العمل والأسعار', async render(host, ctx) {
      const d = await api('GET', '/api/doctor/me');
      host.append(h('div', { class: 'cols' }, await availabilityCard(ctx), h('div', {}, servicesCard(d), profileCard(d), capacityCard(d.id, d.capacity))));
    } },
  };
  return { nav: [['home', 'الرئيسية', 'home'], ['bookings', 'الحجوزات', 'cal', true], ['queue', 'طابور الانتظار', 'queue'], ['visits', 'الزيارات والروشتات', 'doc'], ['schedule', 'الجدول والخدمات', 'clock']], routes };
}

function profileCard(d) {
  const fee = h('input', { class: 'inp', type: 'number', min: 0, max: 100000, value: d.fee }), disc = h('input', { class: 'inp', type: 'number', min: 0, max: 90, value: d.discount_percent || 0 });
  const bio = h('textarea', { class: 'inp ta', maxlength: 500 }); bio.value = d.bio || '';
  return h('div', { class: 'card mt' }, h('h2', {}, 'الكشف والنبذة'), h('div', { class: 'two' }, field('سعر الكشف (ج.م)', fee), field('خصم الكشف %', disc)), field('نبذة عن الدكتور', bio),
    btn('حفظ', async () => {
      const f = Number(fee.value), x = Number(disc.value);
      if (!Number.isInteger(f) || f < 0) return toast('سعر الكشف لازم يبقى رقم صحيح', 'err');
      if (!Number.isInteger(x) || x < 0 || x > 90) return toast('الخصم من 0 لـ90', 'err');
      try { await api('PUT', '/api/doctor/profile', { bio: bio.value.trim(), fee: f, discount_percent: x }); toast('اتحفظ'); } catch (e) { toast(e.message, 'err'); }
    }));
}
function servicesCard(d) {
  const box = h('div', {});
  const rows = [];
  const add = (s = { name: '', price: 0, discount_percent: 0 }) => {
    const name = h('input', { class: 'inp', value: s.name, placeholder: 'اسم الخدمة', maxlength: 60 }), price = h('input', { class: 'inp', type: 'number', min: 0, value: s.price }), disc = h('input', { class: 'inp', type: 'number', min: 0, max: 90, value: s.discount_percent || 0, title: 'خصم %' });
    const row = { name, price, disc }; rows.push(row);
    row.el = h('div', { class: 'svrow' }, name, price, disc, h('button', { class: 'x', type: 'button', 'aria-label': 'مسح الخدمة', onclick: () => { rows.splice(rows.indexOf(row), 1); row.el.remove(); } }, '×')); box.append(row.el);
  };
  (d.services || []).forEach(add);
  return h('div', { class: 'card' }, h('h2', {}, 'الخدمات والأسعار'), h('div', { class: 'svrow head mu' }, h('span', {}, 'الخدمة'), h('span', {}, 'السعر'), h('span', {}, 'خصم %'), h('span', {})), box,
    h('div', { class: 'mt row gap' }, btn('+ إضافة خدمة', () => { if (rows.length < 15) add(); }, 'gh'), btn('حفظ الخدمات', async () => {
      const services = rows.map((r) => ({ name: r.name.value.trim(), price: Number(r.price.value), discount_percent: Number(r.disc.value || 0) }));
      for (const s of services) if (s.name.length < 2 || !Number.isInteger(s.price) || s.price < 0) return toast('كل خدمة محتاجة اسم وسعر رقم صحيح', 'err');
      try { await api('PUT', '/api/doctor/services', { services }); toast('اتحفظت الخدمات'); } catch (e) { toast(e.message, 'err'); }
    })));
}

async function visitPage(host, ctx, id) {
  const v = await api('GET', `/api/visits/${Number(id)}`);
  const appts = await getAppointments(); const a = appts.find((x) => String(x.id) === String(id)) || {};
  const patient = h('div', { class: 'card' }, h('div', { class: 'row gap' }, avatar(v.patient_name), h('div', {}, h('div', { class: 'nm big' }, v.patient_name), h('div', { class: 'mu' }, `${dayOf(v.starts_at)} · ${timeOf(v.starts_at)}`))), h('div', { class: 'mt' }, pill(v.status)),
    h('div', { class: 'mt' }, h('label', {}, 'سبب الزيارة (من المريض)'), h('div', { class: 'nm' }, a.reason || '-')), a.patient_phone ? h('div', { class: 'mt' }, h('label', {}, 'رقم التليفون'), h('div', { class: 'nm ltr' }, a.patient_phone)) : null);
  const note = h('div', { class: 'note mt' }, 'الروشتة بتظهر للمريض في التطبيق أول ما تضغط "إنهاء وإرسال". السكرتارية مش بتشوف التشخيص ولا الروشتة.');
  if (v.status === 'arrived') {
    host.append(h('div', { class: 'cols side320' }, h('div', {}, patient), h('div', { class: 'card' }, empty('المريض وصل ومستنيك', 'ابدأ الكشف عشان تكتب التشخيص والروشتة.'), h('div', { class: 'center' }, btn('بدء الكشف', async () => { try { await api('PATCH', `/api/appointments/${id}/start`); await ctx.reload(); } catch (e) { toast(e.message, 'err'); } }, 'lg')))));
    return;
  }
  if (!['in_consultation', 'completed'].includes(v.status)) { host.append(h('div', { class: 'card' }, empty('الزيارة لسه ما بدأتش', 'الزيارة بتتفتح بعد ما السكرتارية تسجّل وصول المريض.'), h('div', { class: 'center' }, btn('رجوع للحجوزات', () => { location.hash = '#/bookings'; })))); return; }
  const done = v.status === 'completed';
  const txt = (val, ph, rows = 2) => { const t = h('textarea', { class: 'inp ta', rows, placeholder: ph, disabled: done, maxlength: 1000 }); t.value = val || ''; return t; };
  const complaint = txt(v.complaint, 'اكتب الشكوى'), diagnosis = txt(v.diagnosis, 'اكتب التشخيص', 2), notes = txt(v.notes, 'ملاحظات وتعليمات للمريض (اختياري)', 2), tests = txt(v.tests, 'تحاليل وأشعة (اختياري)', 2);
  const follow = h('input', { class: 'inp', type: 'date', value: v.followup_date || '', disabled: done });
  const meds = []; const medBox = h('div', {});
  const addMed = (m = { medicine: '', dose: '', times_per_day: 3, duration_days: 5 }) => {
    const r = { medicine: h('input', { class: 'inp', value: m.medicine, placeholder: 'اسم الدواء', disabled: done, maxlength: 80 }), dose: h('input', { class: 'inp', value: m.dose || '', placeholder: 'قرص', disabled: done, maxlength: 60 }),
      times: h('input', { class: 'inp', type: 'number', min: 1, max: 12, value: m.times_per_day, disabled: done }), days: h('input', { class: 'inp', type: 'number', min: 1, max: 365, value: m.duration_days, disabled: done }) };
    meds.push(r);
    r.el = h('div', { class: 'med' }, h('div', {}, h('label', {}, 'الدواء'), r.medicine), h('div', {}, h('label', {}, 'الجرعة'), r.dose), h('div', {}, h('label', {}, 'مرات في اليوم'), r.times), h('div', {}, h('label', {}, 'المدة (أيام)'), r.days),
      done ? h('span') : h('button', { class: 'x', type: 'button', 'aria-label': 'مسح الدواء', onclick: () => { meds.splice(meds.indexOf(r), 1); r.el.remove(); } }, '×'));
    medBox.append(r.el);
  };
  (v.medicines.length ? v.medicines : (done ? [] : [undefined])).forEach((m) => addMed(m));
  const collect = () => ({ complaint: complaint.value.trim(), diagnosis: diagnosis.value.trim(), notes: notes.value.trim(), tests: tests.value.trim(), followup_date: follow.value || null,
    medicines: meds.filter((r) => r.medicine.value.trim()).map((r) => ({ medicine: r.medicine.value.trim(), dose: r.dose.value.trim(), times_per_day: Number(r.times.value), duration_days: Number(r.days.value) })) });
  const check = (b, forSend) => {
    if (forSend && !b.diagnosis) return 'اكتب التشخيص الأول';
    for (const m of b.medicines) if (!Number.isInteger(m.times_per_day) || m.times_per_day < 1 || m.times_per_day > 12 || !Number.isInteger(m.duration_days) || m.duration_days < 1 || m.duration_days > 365) return `راجع جرعة ومدة ${m.medicine}`;
    return '';
  };
  const actions = done ? h('div', { class: 'note' }, 'الروشتة اتبعتت للمريض ومتاحة في التطبيق، ومينفعش تتعدّل.')
    : h('div', { class: 'row gap mt' },
      btn('إنهاء وإرسال الروشتة', async () => {
        const b = collect(), bad = check(b, true); if (bad) return toast(bad, 'err');
        if (!(await confirmDialog('إرسال الروشتة؟', `الروشتة هتظهر لـ${v.patient_name} في التطبيق وتنتهي الزيارة. مينفعش تتعدّل بعد كده.`, 'إنهاء وإرسال'))) return;
        try { await api('POST', `/api/visits/${id}/finish`, b); toast('اتبعتت الروشتة للمريض'); location.hash = '#/visits'; } catch (e) { toast(e.message, 'err'); }
      }, 'lg'),
      btn('حفظ مسودة', async () => { const b = collect(), bad = check(b, false); if (bad) return toast(bad, 'err'); try { await api('PUT', `/api/visits/${id}`, b); toast('اتحفظت المسودة'); } catch (e) { toast(e.message, 'err'); } }, 'gh lg'));
  host.append(h('div', { class: 'cols side320' }, h('div', {}, patient, note),
    h('div', { class: 'card' }, field('الشكوى', complaint), field('التشخيص', diagnosis), h('h2', {}, 'الأدوية'), medBox, done ? null : h('div', { class: 'mb' }, btn('+ إضافة دواء', () => { if (meds.length < 15) addMed(); }, 'gh')),
      h('div', { class: 'two' }, field('تحاليل وأشعة', tests), field('ميعاد المتابعة', follow)), field('ملاحظات للمريض', notes), actions)));
}
