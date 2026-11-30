// Secretary pages: bookings, patient arrivals and the doctor's schedule. This role never reads a visit, diagnosis or prescription.
import { api } from './api.js';
import { h, btn, pill, ymd, timeOf, dayOf, toast } from './ui.js';
import { getAppointments, todayOnly, byTime, queueOrder, stat, bookingAction, rejectWithDialog, apptRow, availabilityCard, capacityCard, emptyCard } from './common.js';

export async function secretaryPages(me) {
  const doctors = await api('GET', '/api/staff/doctors');
  const doctor = doctors[0];
  const sub = doctor ? `عيادة د. ${doctor.name.replace(/^د\.\s*/, '')}` : 'مفيش دكتور مربوط بحسابك';
  const noDoctor = (host) => { host.append(emptyCard('حسابك مش مربوط بدكتور', 'كلّم الإدارة عشان تربطك بدكتور.')); return { sub }; };
  const badge = (list) => ({ bookings: list.filter((a) => a.status === 'pending' || a.status === 'cancel_requested').length });
  const confirmBtn = (a, ctx) => btn('تأكيد', () => bookingAction(a.id, 'confirm', ctx, 'اتأكد الحجز'));
  const arrivedBtn = (a, ctx) => btn('وصل', () => bookingAction(a.id, 'arrive', ctx, 'اتسجّل وصول ' + a.patient_name));
  const routes = {
    bookings: { title: 'الحجوزات', live: true, async render(host, ctx) {
      if (!doctor) return noDoctor(host);
      const list = await getAppointments(), today = ymd();
      const pending = list.filter((a) => a.status === 'pending' && a.starts_at.slice(0, 10) >= today).sort(byTime);
      const cancels = list.filter((a) => a.status === 'cancel_requested').sort(byTime);
      const td = todayOnly(list, today).sort(byTime);
      const later = list.filter((a) => a.status === 'booked' && a.starts_at.slice(0, 10) > today).sort(byTime);
      const confirmedAll = list.filter((a) => a.status === 'booked' && a.starts_at.slice(0, 10) >= today).length;
      host.append(h('div', { class: 'stats' }, stat(pending.length, 'بانتظار تأكيدك'), stat(cancels.length, 'طلب إلغاء'), stat(confirmedAll, 'مؤكدة (النهاردة وجاي)'), stat(td.filter((a) => a.status === 'arrived').length, 'وصل ومستني')),
        h('div', { class: 'cols half' },
          h('div', {}, h('div', { class: 'card' }, h('h2', {}, 'طلبات جديدة'), pending.length ? pending.map((a) => apptRow(a, [confirmBtn(a, ctx), btn('رفض', () => rejectWithDialog(a, ctx), 'rd')], { showDay: true, pill: false })) : h('div', { class: 'mu pad' }, 'مفيش طلبات جديدة.')),
            h('div', { class: 'card mt' }, h('h2', {}, 'طلبات إلغاء'), cancels.length ? cancels.map((a) => apptRow(a, [btn('موافقة', () => bookingAction(a.id, 'approve-cancel', ctx, 'اتلغى الحجز'), 'gh'), btn('رفض الإلغاء', () => bookingAction(a.id, 'decline-cancel', ctx, 'فضل الحجز زي ما هو'), 'gh')], { showDay: true, pill: false })) : h('div', { class: 'mu pad' }, 'مفيش طلبات إلغاء.'))),
          h('div', {}, h('div', { class: 'card' }, h('h2', {}, 'النهاردة'), td.length ? td.map((a) => apptRow(a, a.status === 'booked' ? [arrivedBtn(a, ctx)] : [])) : h('div', { class: 'mu pad' }, 'مفيش حجوزات النهاردة.')), h('div', { class: 'card mt' }, h('h2', {}, 'مؤكدة في أيام جاية'), later.length ? later.map((a) => apptRow(a, [], { showDay: true })) : h('div', { class: 'mu pad' }, 'مفيش حجوزات مؤكدة في أيام جاية.')))));
      return { sub, badges: badge(list) };
    } },
    arrivals: { title: 'وصول المرضى', live: true, async render(host, ctx) {
      if (!doctor) return noDoctor(host);
      const list = await getAppointments(), td = todayOnly(list, ymd()).sort(byTime);
      const waiting = td.filter((a) => a.status === 'arrived' || a.status === 'in_consultation').sort(queueOrder);
      const expected = td.filter((a) => a.status === 'booked');
      host.append(h('div', { class: 'cols half' },
        h('div', { class: 'card' }, h('h2', {}, 'مستنيين عند الدكتور'), waiting.length ? waiting.map((a) => apptRow(a)) : h('div', { class: 'mu pad' }, 'مفيش حد مستني دلوقتي.')),
        h('div', { class: 'card' }, h('h2', {}, 'لسه موصلوش'), expected.length ? expected.map((a) => apptRow(a, [arrivedBtn(a, ctx)], { pill: false })) : h('div', { class: 'mu pad' }, 'كل المؤكدين وصلوا.'))));
      return { sub, badges: badge(list) };
    } },
    schedule: { title: 'الجدول', async render(host, ctx) {
      if (!doctor) return noDoctor(host);
      host.append(h('div', { class: 'cols' }, await availabilityCard(ctx), h('div', {}, capacityCard(doctor.id, doctor.capacity), h('div', { class: 'note mt' }, 'السكرتارية بتدير الحجوزات والجدول بس. التشخيص والروشتات للدكتور فقط.'))));
      return { sub };
    } },
  };
  return { nav: [['bookings', 'الحجوزات', 'cal', true], ['arrivals', 'وصول المرضى', 'queue'], ['schedule', 'الجدول', 'clock']], routes };
}
