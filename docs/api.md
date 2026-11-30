# واجهة الـAPI — MediCare

كل الطلبات والردود JSON. المسارات اللي محتاجة تسجيل دخول بتبعت هيدر `Authorization: Bearer <token>` (التوكن صالح 7 أيام).
نفس الـAPI بيستخدمه تطبيق المريض، وهيستخدمه موقع الدكتور والسكرتارية في المرحلة الجاية.

الأدوار: `patient` (مريض)، `doctor` (دكتور)، `secretary` (سكرتير/ة، واحدة لكل دكتور)، `admin` (أدمن).

## الحسابات

| Method | المسار | بيعمل إيه | مين |
|---|---|---|---|
| POST | `/api/auth/register` | إنشاء حساب مريض | أي حد |
| POST | `/api/auth/login` | دخول وإرجاع توكن | أي حد |
| POST | `/api/auth/logout` | إلغاء التوكن | مسجّل |
| GET | `/api/me` | بياناتي | مسجّل |
| PUT | `/api/me` | تعديل الاسم والتليفون | مسجّل |
| PUT / DELETE | `/api/me/photo` | رفع / حذف صورتي | مسجّل |
| GET | `/api/users/:id/photo` | صورة مستخدم | مسجّل |

## العيادات والدكاترة (قراءة عامة)

| GET | `/api/clinics` | العيادات (بحث) |
|---|---|---|
| GET | `/api/clinics/:id/doctors` | دكاترة عيادة |
| GET | `/api/doctors` | كل الدكاترة (بحث بالتخصص) |
| GET | `/api/doctors/:id` | بروفايل دكتور، الخدمات، متوسط التقييم |
| GET | `/api/doctors/:id/slots?date=` | المواعيد الفاضية في يوم |
| GET | `/api/doctors/:id/reviews` | تقييمات الدكتور |

## الحجوزات

حالات الحجز: `pending` ← `booked` ← `arrived` ← `in_consultation` ← `completed`، وكمان `cancel_requested` و`cancelled` و`rejected`.

| Method | المسار | بيعمل إيه | مين |
|---|---|---|---|
| POST | `/api/appointments` | حجز (بيبقى `pending`) | مريض |
| GET | `/api/appointments` | حجوزاتي (مريض) أو حجوزات الدكتور/عيادته | مسجّل |
| PATCH | `/api/appointments/:id/cancel` | إلغاء (المعلّق يتلغي، المؤكد يبقى `cancel_requested`) | مريض |
| PATCH | `/api/appointments/:id/confirm` | تأكيد | سكرتير/دكتور |
| PATCH | `/api/appointments/:id/reject` | رفض الطلب | سكرتير/دكتور |
| PATCH | `/api/appointments/:id/approve-cancel` | الموافقة على الإلغاء | سكرتير/دكتور |
| PATCH | `/api/appointments/:id/decline-cancel` | رفض الإلغاء | سكرتير/دكتور |
| PATCH | `/api/appointments/:id/arrive` | المريض وصل (بيدخل الطابور) | سكرتير/دكتور |
| PATCH | `/api/appointments/:id/start` | بدء الكشف | الدكتور المعالج بس |
| PATCH | `/api/appointments/:id/complete` | تمت الزيارة | الدكتور |
| POST | `/api/appointments/:id/review` | تقييم بعد الزيارة | مريض |

## الزيارة والروشتة (سرية)

| GET | `/api/visits/:id` | الزيارة: الشكوى، التشخيص، الأدوية | الدكتور المعالج والمريض بس (المسودة للدكتور بس) |
|---|---|---|---|
| PUT | `/api/visits/:id` | حفظ مسودة | الدكتور المعالج |
| POST | `/api/visits/:id/finish` | إرسال الروشتة وإنهاء الزيارة | الدكتور المعالج |
| GET | `/api/prescriptions` | روشتاتي | مريض |

السكرتير والأدمن ودكاترة تانيين ومرضى تانيين بياخدوا `403` على أي زيارة مش بتاعتهم. ده متغطّى باختبارات.

## الإشعارات

| GET | `/api/notifications` | إشعاراتي (تأكيد، رفض، وصول، روشتة جاهزة) |
|---|---|---|
| POST | `/api/notifications/read` | تعليمها مقروءة |

## الدكتور والسكرتارية

| GET | `/api/doctor/me` | بيانات الدكتور (الكشف، الخدمات) |
|---|---|---|
| PUT | `/api/doctor/profile` | تعديل البروفايل والكشف |
| PUT | `/api/doctor/services` | الخدمات والخصومات |
| GET / PUT | `/api/doctor/availability` | مواعيد العمل |
| GET | `/api/staff/doctors` | دكتور السكرتير/ة |
| PUT | `/api/staff/doctors/:id/capacity` | عدد المرضى في الميعاد |

## الأدمن

| GET | `/api/admin/stats` | إحصائيات |
|---|---|---|
| GET | `/api/admin/users` | المستخدمين |
| PATCH | `/api/admin/users/:id/disabled` | حظر / فك حظر (بيقفل الجلسات فورًا) |
| GET | `/api/admin/appointments` | كل الحجوزات |
| POST | `/api/admin/clinics` | إضافة عيادة |
| POST | `/api/admin/doctors` | إضافة دكتور |
| GET / POST | `/api/admin/staff` | السكرتارية: عرض وإضافة |

## مثال

```bash
curl -X POST http://localhost:3000/api/appointments \
  -H "authorization: Bearer $TOKEN" -H "content-type: application/json" \
  -d '{"doctor_id":1,"starts_at":"2026-12-06 10:00","reason":"كشف"}'
```

لو الميعاد اتملا: `409`. القرار من قاعدة البيانات نفسها (trigger)، مش من التطبيق.
