# موقع MediCare للعيادة (دكتور / سكرتارية / أدمن)

موقع ثابت (HTML + JS من غير أي مكتبات) بيكلّم نفس سيرفر MediCare ونفس قاعدة البيانات بتاعة التطبيق.
المريض بيستخدم التطبيق بس. الموقع بيرفض دخول أي مريض.

## 1) رفع الملفات على GitHub
أسهل حاجة: ارفع فولدر `clinic-web` جوه نفس الريبو `xdeebx1/medicare-clinic-booking` جنب `server` و `android`:

```
medicare-clinic-booking/
  android/
  server/          <- السيرفر (Node)
  clinic-web/      <- الموقع (ده اللي هيترفع على Vercel)
    build.mjs  vercel.json  package.json  serve.mjs
    src/ (index.html, style.css, logo.svg, fonts/, js/)
    tests/ (اختبار المتصفح، اختياري)
  render.yaml
```
ماترفعش فولدر `dist` ولا `node_modules` (متتجاهلين في `.gitignore`).

## 2) السيرفر على Render (الأول)
1. Render > New > Blueprint > اختار الريبو (بيقرا `render.yaml`).
2. اكتب القيم دي في الـ Dashboard:
   - `DEMO_PASSWORD` : 10 حروف على الأقل (مش 123456).
   - `ADMIN_PASSWORD` : باسورد الأدمن.
   - `CORS_ORIGIN` : عنوان الموقع على Vercel بالظبط، من غير `/` في الآخر، مثلاً `https://medicare-clinic.vercel.app`. (ممكن أكتر من عنوان بفاصلة.)
3. بعد ما يشتغل افتح `https://اسم-السيرفر.onrender.com/api/health` لازم يرجّع ok.
4. **مهم:** النسخة المجانية على Render بتمسح الملفات لما السيرفر يعيد التشغيل، يعني قاعدة SQLite بتتمسح. تنفع للتجربة بس. للبيانات الدايمة محتاج هوست فيه Disk دايم (Render مدفوع + Disk، أو Railway Volume، أو Fly Volume، أو VPS).

## 3) الموقع على Vercel
1. Vercel > Add New > Project > اختار نفس الريبو.
2. الإعدادات:
   - Root Directory: `clinic-web`
   - Framework Preset: `Other`
   - Build Command: `node build.mjs`
   - Output Directory: `dist`
   - Install Command: سيبه (مفيش مكتبات)
3. Environment Variables: `API_BASE_URL` = عنوان سيرفر Render (https، من غير `/` في الآخر).
   لو نسيته الـ Build بيفشل برسالة واضحة، وده مقصود.
4. Deploy. بعدين ارجع لـ Render وحط عنوان Vercel في `CORS_ORIGIN` وأعد التشغيل.

## 4) تجربة محلية
```
cd server && node server.js                       # السيرفر على 3000 (CORS_ORIGIN=http://localhost:5173 عشان الموقع)
cd clinic-web && API_BASE_URL=http://localhost:3000 node build.mjs && node serve.mjs   # الموقع على 5173
```
حسابات التجربة: salma@medicare.test (دكتور)، sec1@medicare.test (سكرتارية)، الأدمن dyba8561@gmail.com، والباسورد 123456 للتجربة بس.

## ملاحظات
- السكرتارية مش بتشوف التشخيص ولا الروشتات (السيرفر بيرجّع 403).
- الـ Token بيتخزن في sessionStorage وبيتمسح لما تقفل التبويب.
- Vercel بيستضيف الموقع بس. السيرفر (Node + SQLite) مش بيشتغل على Vercel لأنه سيرفر شغّال طول الوقت ومحتاج ملف دايم.
