# واجهة الـAPI — MediCare

كل الطلبات والردود JSON. المسارات اللي محتاجة تسجيل دخول بتبعت هيدر `Authorization: Bearer <token>`.

| Method | المسار | بيعمل إيه | محتاج توكن |
|---|---|---|---|
| GET | `/api/health` | فحص إن السيرفر شغال | لا |
| POST | `/api/auth/register` | إنشاء حساب مريض جديد | لا |
| POST | `/api/auth/login` | تسجيل الدخول وإرجاع توكن | لا |
| POST | `/api/auth/logout` | تسجيل الخروج وإلغاء التوكن | نعم |
| GET | `/api/me` | بيانات المستخدم الحالي | نعم |
| GET | `/api/clinics` | كل العيادات (بحث بالاسم أو المدينة) | لا |
| GET | `/api/clinics/(\d+)/doctors` | دكاترة عيادة معينة | لا |
| GET | `/api/doctors` | كل الدكاترة (بحث بالتخصص) | لا |
| GET | `/api/doctors/(\d+)` | بروفايل دكتور + متوسط التقييم | لا |
| GET | `/api/doctors/(\d+)/slots` | المواعيد الفاضية في يوم معين | لا |
| GET | `/api/doctors/(\d+)/reviews` | تقييمات الدكتور | لا |
| POST | `/api/appointments` | حجز ميعاد (منع التعارض من قاعدة البيانات) | نعم |
| GET | `/api/appointments` | مواعيدي (مريض) أو حجوزاتي (دكتور) | نعم |
| PATCH | `/api/appointments/(\d+)/cancel` | إلغاء حجز وإرجاع الميعاد متاح | نعم |
| POST | `/api/appointments/(\d+)/review` | تقييم زيارة بعد انتهائها | نعم |

## أمثلة

```bash
# حجز ميعاد
curl -X POST http://localhost:3000/api/appointments \
  -H "authorization: Bearer $TOKEN" -H "content-type: application/json" \
  -d '{"doctor_id":1,"starts_at":"2026-12-06 10:00","reason":"Check-up"}'
```

لو الميعاد محجوز، الرد بيكون `409` مع `{"error":"Slot already booked"}`. القرار جاي من قاعدة البيانات نفسها، مش من التطبيق.
