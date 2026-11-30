// Pieces shared by the doctor, secretary and admin pages.
import { api } from './api.js';
import { h, btn, pill, timeOf, dayOf, DAYS, field, toast, confirmDialog, empty } from './ui.js';

export const getAppointments = () => api('GET', '/api/appointments');
export const todayOnly = (list, today) => list.filter((a) => a.starts_at.startsWith(today) && !['cancelled', 'rejected'].includes(a.status));
export const byTime = (a, b) => a.starts_at.localeCompare(b.starts_at);
export const queueOrder = (a, b) => (a.status === b.status ? String(a.arrived_at || '').localeCompare(String(b.arrived_at || '')) : a.status === 'in_consultation' ? -1 : 1);
export const stat = (n, label) => h('div', { class: 'stat' }, h('b', {}, String(n)), h('span', {}, label));

/** Runs one booking action (confirm, reject, arrive...) then refreshes. */
export async function bookingAction(id, action, ctx, okMsg) {
  try { await api('PATCH', `/api/appointments/${id}/${action}`); toast(okMsg); await ctx.reload(); }
  catch (e) { toast(e.message, 'err'); await ctx.reload(); }
}
export async function rejectWithDialog(a, ctx) {
  if (await confirmDialog(`رفض حجز ${a.patient_name}؟`, 'هيوصل للمريض إشعار في التطبيق إن العيادة اعتذرت، والميعاد هيرجع متاح.', 'رفض الحجز', true)) await bookingAction(a.id, 'reject', ctx, 'اترفض الحجز');
}

/** One line in a list of bookings: time, patient, reason, status and action buttons. */
export function apptRow(a, actions = [], opts = {}) {
  return h('div', { class: 'rowi' },
    h('div', { class: 't' }, timeOf(a.starts_at), h('small', {}, opts.showDay ? dayOf(a.starts_at) : '')),
    h('div', { class: 'grow' }, h('div', { class: 'nm' }, a.patient_name), h('div', { class: 'mu' }, a.reason || 'كشف')),
    opts.pill === false ? null : pill(a.status), h('div', { class: 'act' }, actions));
}

const WEEK = [0, 1, 2, 3, 4, 5, 6];
/** Weekly working hours: one row per weekday. Saves the whole week at once. */
export async function availabilityCard(ctx, note) {
  const days = await api('GET', '/api/doctor/availability');
  const rows = WEEK.map((i) => {
    const d = days.find((x) => x.weekday === i);
    const on = h('input', { type: 'checkbox', checked: d.enabled, 'aria-label': 'شغّال يوم ' + DAYS[i] });
    const from = h('input', { class: 'inp', type: 'time', value: d.start_time }), to = h('input', { class: 'inp', type: 'time', value: d.end_time });
    const slot = h('select', { class: 'inp' }, [15, 20, 30, 45, 60].map((m) => h('option', { value: m, selected: m === d.slot_minutes }, m + ' د')));
    const sync = () => { for (const x of [from, to, slot]) x.disabled = !on.checked; }; on.addEventListener('change', sync); sync();
    return { i, on, from, to, slot, el: h('div', { class: 'wk' }, h('label', { class: 'sw' }, on, h('span', { class: 'swtrack' }), h('b', {}, DAYS[i])), from, to, slot) };
  });
  const save = btn('حفظ المواعيد', async () => {
    const body = rows.map((r) => ({ weekday: r.i, enabled: r.on.checked, start_time: r.from.value || '09:00', end_time: r.to.value || '13:00', slot_minutes: Number(r.slot.value) }));
    for (const d of body) if (d.enabled && d.start_time >= d.end_time) return toast(`وقت النهاية لازم يبقى بعد البداية يوم ${DAYS[d.weekday]}`, 'err');
    try { await api('PUT', '/api/doctor/availability', { days: body }); toast('اتحفظت مواعيد العمل'); } catch (e) { toast(e.message, 'err'); }
  });
  return h('div', { class: 'card' }, h('h2', {}, 'مواعيد العمل'), h('div', { class: 'wk head' }, h('span', {}), h('span', { class: 'mu' }, 'من'), h('span', { class: 'mu' }, 'إلى'), h('span', { class: 'mu' }, 'مدة الميعاد')), rows.map((r) => r.el), note ? h('div', { class: 'mu hint' }, note) : null, h('div', { class: 'mt' }, save));
}
export function capacityCard(doctorId, capacity) {
  const sel = h('select', { class: 'inp', 'aria-label': 'عدد المرضى في الميعاد' }, [1, 2, 3, 4, 5].map((n) => h('option', { value: n, selected: n === capacity }, n)));
  return h('div', { class: 'card' }, h('h2', {}, 'عدد المرضى في الميعاد'), field('السعة', sel, 'لو زودتها، أكتر من مريض يقدر يحجز نفس الميعاد.'),
    btn('حفظ', async () => { try { await api('PUT', `/api/staff/doctors/${doctorId}/capacity`, { capacity: Number(sel.value) }); toast('اتحفظ'); } catch (e) { toast(e.message, 'err'); } }));
}
export const emptyCard = (t, s) => h('div', { class: 'card' }, empty(t, s));
