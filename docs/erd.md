# قاعدة البيانات — 7 جداول

القاعدة SQLite، والملف كله `server/schema.sql`. الجداول:

| الجدول | بيعمل إيه | أهم عمود/قاعدة |
|---|---|---|
| `users` | كل الحسابات: مريض، دكتور، أدمن | `email` فريد، و`password_hash` مشفّر بـscrypt |
| `sessions` | صف لكل جهاز مسجّل دخول | حذف الصف = التوكن اتلغى |
| `clinics` | العيادات: الاسم، العنوان، المدينة، التليفون | — |
| `doctors` | دكتور مربوط بحساب (`user_id`) وعيادة | `specialty`، `consultation_fee` بالجنيه |
| `doctor_availability` | مواعيد العمل الأسبوعية للدكتور | `weekday` من 0 (الأحد) لـ6، ومدة الميعاد `slot_minutes` |
| `appointments` | الحجوزات نفسها | `status`: booked / cancelled / completed |
| `reviews` | تقييم بعد الزيارة | `appointment_id` فريد: تقييم واحد لكل زيارة، و`rating` من 1 لـ5 |

## أهم قاعدة في المشروع: منع الحجز المزدوج

```sql
CREATE UNIQUE INDEX ux_appointment_active_slot
  ON appointments(doctor_id, starts_at)
  WHERE status = 'booked';
```

ده **unique index جزئي**: بيطبّق التفرّد على الحجوزات النشطة بس (`status='booked'`).
- حجزين لنفس الدكتور في نفس اللحظة → التاني بيترفض من قاعدة البيانات نفسها (`409`)، حتى لو الطلبين وصلوا في نفس الميلي ثانية.
- لما الحجز يتلغي، حالته تبقى `cancelled`، فبيخرج من الـindex والميعاد يرجع متاح تاني.

السبب إن ده في قاعدة البيانات مش في كود التطبيق: أي تطبيق أو سكربت أو حتى استعلام يدوي بيمشي على نفس القاعدة، فمفيش طريقة يلتف حولها.

## المواعيد الفاضية مش متخزنة

مفيش صف لكل ميعاد فاضي. المواعيد بتتحسب من `doctor_availability`: بنولّد الميعاد كل `slot_minutes` بين `start_time` و`end_time` لليوم المطلوب، وبنشيل اللي محجوز. النتيجة: مفيش ميعاد قديم أو مكرر في الجدول، والقاعدة تفضل صغيرة.

## العلاقات

```
users 1─1 doctors ─* doctor_availability
clinics 1─* doctors
doctors 1─* appointments *─1 users (patient)
appointments 1─1 reviews
users 1─* sessions
```
