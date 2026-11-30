# قاعدة البيانات — 11 جدول

SQLite، والملف `server/schema.sql`. كل جدول:

| الجدول | بيعمل إيه | أهم قاعدة |
|---|---|---|
| `users` | كل الحسابات | `email` فريد، `password_hash` بـscrypt، `role` من 4 أدوار، `disabled` للحظر |
| `sessions` | جلسة لكل جهاز | حذف الصف = التوكن اتلغى، وبتنتهي بعد 7 أيام |
| `clinics` | العيادات | — |
| `clinic_staff` | ربط السكرتير بدكتور | `UNIQUE(doctor_id)`: لكل دكتور سكرتير واحد |
| `doctors` | دكتور مربوط بحساب وعيادة | `consultation_fee`، `slot_capacity` |
| `doctor_services` | خدمات الدكتور وأسعارها | — |
| `doctor_availability` | مواعيد العمل الأسبوعية | `weekday` و`slot_minutes` |
| `appointments` | الحجوزات | `status` من 8 حالات، و`arrived_at` لترتيب الطابور |
| `reviews` | تقييم بعد الزيارة | تقييم واحد لكل حجز، من 1 لـ5 |
| `visits` | زيارة الدكتور: الشكوى والتشخيص والتحاليل | `appointment_id` فريد، `status` مسودة/مُرسلة |
| `prescription_items` | أدوية الروشتة | الجرعات من 1 لـ12 والمدة من 1 لـ365 يوم |
| `notifications` | إشعارات للمستخدم | `is_read` |

## أهم قاعدة: منع الحجز المزدوج

`trg_slot_capacity` عبارة عن trigger قبل الإدخال: لو عدد الحجوزات النشطة (pending, booked, cancel_requested, arrived, in_consultation) في نفس الميعاد وصل لـ`slot_capacity` الدكتور (1 افتراضي)، القاعدة نفسها بترفض (`SLOT_FULL` ← `409`). وفوقه `ux_appointment_patient_slot` بيمنع نفس المريض يحجز نفس الميعاد مرتين.

لما الحجز يتلغي أو يترفض بيخرج من الحالات النشطة والميعاد يرجع متاح. المواعيد الفاضية مش متخزنة: بتتحسب من `doctor_availability` وبنشيل المحجوز.

## حياة الحجز

```
pending ─confirm→ booked ─arrive→ arrived ─start→ in_consultation ─finish→ completed
pending ─reject→ rejected          booked ─(مريض يلغي)→ cancel_requested ─approve→ cancelled / decline→ booked
pending ─(مريض يلغي)→ cancelled
```

## الخصوصية

الزيارة والروشتة (`visits`, `prescription_items`) بيقراها الدكتور المعالج والمريض صاحبها بس، والمسودة للدكتور بس. السكرتير والأدمن ممنوعين (403).

## العلاقات

```
users 1─1 doctors ─* doctor_availability, doctor_services
clinics 1─* doctors 1─1 clinic_staff *─1 users (secretary)
doctors 1─* appointments *─1 users (patient)
appointments 1─1 reviews, 1─1 visits 1─* prescription_items
users 1─* sessions, 1─* notifications
```
