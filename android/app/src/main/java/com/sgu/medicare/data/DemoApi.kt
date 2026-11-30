package com.sgu.medicare.data

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import retrofit2.HttpException
import retrofit2.Response
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/**
 * Offline stand-in for the server, used only by the demo build (-Pdemo=true).
 * Everything lives in memory and resets when the app is closed. It follows the same rules as the real server:
 * a booking starts as "pending", only the doctor or the clinic secretary confirm it, a confirmed booking is cancelled
 * through a request, slots have a capacity, and each account only sees its own data.
 * Sign-in is "any password": the token is just "demo-<user id>".
 */
object DemoApi : MediCareApi {
    private val fmt = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")
    private val active = setOf("pending", "booked", "cancel_requested", "arrived", "in_consultation")

    private fun fail(code: Int, message: String): Nothing =
        throw HttpException(Response.error<Any>(code, """{"error":"$message"}""".toResponseBody("application/json".toMediaType())))

    private class DUser(val id: Int, var name: String, val email: String, var phone: String?, val role: String, val clinicId: Int? = null, val doctorId: Int? = null, var photo: ByteArray? = null, var disabled: Boolean = false, var lastLogin: String? = null)
    private class DDoctor(
        val id: Int, val userId: Int, val clinicId: Int, val specialty: String, var bio: String?, var fee: Int,
        var capacity: Int = 1, var discount: Int = 0, val services: MutableList<ServiceItem> = mutableListOf(),
        var hours: List<DayHours> = emptyList(),
    )
    private class Appt(val id: Int, val doctorId: Int, val patientId: Int, val startsAt: String, var status: String, val reason: String?, var reviewed: Boolean = false, var arrivedAt: String? = null)
    private class DVisit(val apptId: Int, var complaint: String?, var diagnosis: String? = null, var notes: String? = null, var tests: String? = null, var followup: String? = null, var meds: List<Medicine> = emptyList(), var sent: Boolean = false)
    private val visits = mutableListOf<DVisit>()
    private val notices = mutableListOf<Pair<Int, Notice>>()
    private var nextNotice = 1
    private fun notify(userId: Int, text: String) { notices += userId to Notice(nextNotice++, text, false) }
    private var clock = 0

    private val users = mutableListOf<DUser>()
    private val clinics = mutableListOf(
        Clinic(1, "عيادة النيل", "12 شارع الحرية، سموحة", "الإسكندرية", "03-555-0111", "باطنة وأسرة وأطفال.", 31.2156, 29.9440),
        Clinic(2, "مركز مرسى للصحة", "5 شارع الجمهورية", "مرسى مطروح", "046-555-0222", "جلدية وعظام وباطنة.", 31.3543, 27.2373),
        Clinic(3, "مجمع الأمل الطبي", "20 شارع مصطفى النحاس، مدينة نصر", "القاهرة", "02-555-0333", "نساء وتوليد وقلب وأطفال.", 30.0626, 31.3300),
        Clinic(4, "مركز السلام التخصصي", "8 شارع خالد بن الوليد، ميامي", "الإسكندرية", "03-555-0444", "أسنان وعيون وجلدية.", 31.2690, 30.0030),
    )
    private val doctors = mutableListOf<DDoctor>()
    private val appts = mutableListOf<Appt>()
    private val reviews = mutableListOf<Pair<Int, Review>>()
    private var nextUser = 1
    private var nextAppt = 1

    private val offers = mapOf(
        "باطنة" to listOf("قياس ضغط وسكر" to 50, "تحليل سكر تراكمي" to 120, "برنامج متابعة مزمنة" to 400),
        "أطفال" to listOf("تطعيمات" to 150, "متابعة نمو وتغذية" to 100, "علاج حساسية صدر" to 180),
        "جلدية" to listOf("جلسة تقشير" to 450, "علاج حب الشباب" to 350, "جلسة ليزر" to 700),
        "عظام" to listOf("أشعة موجهة" to 200, "جلسة علاج طبيعي" to 250, "حقن مفصلية" to 600),
        "نساء" to listOf("سونار" to 250, "باقة متابعة حمل" to 900, "مسحة وفحص دوري" to 300),
        "قلب" to listOf("رسم قلب" to 200, "إيكو على القلب" to 500, "اختبار مجهود" to 650),
        "أسنان" to listOf("تنظيف جير" to 300, "حشو عصب" to 700, "تبييض أسنان" to 1500),
        "عيون" to listOf("قياس نظر" to 120, "فحص قاع العين" to 200, "فحص ليزك" to 450),
    )

    private fun price(p: Int, d: Int) = Math.round(p * (100 - d) / 100.0).toInt()

    private fun addUser(name: String, email: String, phone: String?, role: String, clinicId: Int? = null, doctorId: Int? = null) =
        DUser(nextUser++, name, email, phone, role, clinicId, doctorId).also { users += it }

    private fun addDoctorRow(name: String, email: String, phone: String?, clinic: Int, specialty: String, bio: String?, fee: Int, days: List<Int>, from: String, to: String, slot: Int): DDoctor {
        val u = addUser(name, email, phone, "doctor")
        val d = DDoctor(doctors.size + 1, u.id, clinic, specialty, bio, fee)
        d.hours = (0..6).map { DayHours(it, it in days, from, to, slot) }
        val key = offers.keys.first { specialty.startsWith(it) }
        val withOffer = (d.id - 1) % 3 == 1
        if (withOffer) d.discount = 15
        offers.getValue(key).forEachIndexed { i, (n, p) -> d.services += ServiceItem(n, p, if (withOffer && i == 0) 10 else 0, price(p, if (withOffer && i == 0) 10 else 0)) }
        doctors += d
        return d
    }

    init {
        val patient = addUser("أحمد ديب", "ahmed@example.com", "+201283865399", "patient")
        addUser("الإدارة", "admin@medicare.test", "01000000000", "admin")
        val rows = listOf(
            listOf("سلمى حسن", "salma", 1, "باطنة وأسرة", "أخصائية باطنة وأسرة، متابعة الضغط والسكر والأمراض المزمنة.", 200, "0,1,2,3,4", "09:00", "13:00", 30),
            listOf("هاني فؤاد", "karim", 1, "أطفال", "أطفال من الولادة لحد 12 سنة.", 250, "0,1,2,3,4", "14:00", "18:00", 30),
            listOf("نور عادل", "nour", 2, "جلدية", "الجلد والشعر والأظافر، ومواعيد نفس اليوم في أغلب الأيام.", 300, "0,2,4", "10:00", "14:00", 20),
            listOf("كريم منصور", "karim.m", 2, "عظام", "عظام ومفاصل وإصابات الملاعب.", 280, "1,3,4", "16:00", "20:00", 30),
            listOf("أيمن رشاد", "ayman", 2, "باطنة", "باطنة عامة وجهاز هضمي.", 180, "0,1,2,3", "10:00", "14:00", 30),
            listOf("ياسمين عصام", "yasmin", 3, "نساء وتوليد", "متابعة الحمل والولادة وأمراض النساء.", 350, "0,2,3", "12:00", "17:00", 30),
            listOf("عمر الشريف", "omar", 3, "قلب", "قلب وأوعية دموية، رسم قلب وإيكو.", 400, "1,2,4", "15:00", "19:00", 30),
            listOf("دينا فتحي", "dina", 3, "أطفال", "أطفال وحديثي الولادة، تطعيمات ومتابعة نمو.", 220, "0,1,3,4", "09:00", "13:00", 20),
            listOf("مروة سعيد", "marwa", 4, "أسنان", "حشو وتنظيف وتقويم وزراعة أسنان.", 250, "0,1,2,3", "13:00", "19:00", 30),
            listOf("طارق إبراهيم", "tarek", 4, "عيون", "كشف نظر وقاع عين وتصحيح إبصار.", 300, "1,2,4", "11:00", "15:00", 30),
            listOf("هبة جمال", "heba", 4, "جلدية", "جلدية وليزر وحب شباب.", 320, "0,3,4", "10:00", "14:00", 30),
            listOf("وليد عبد الله", "waleed", 4, "باطنة", "باطنة وسكر وغدد صماء.", 200, "0,2,3,4", "16:00", "20:00", 30),
            listOf("سارة نبيل", "sara", 4, "أطفال", "أطفال وتغذية وحساسية صدر.", 230, "0,1,2", "16:00", "20:00", 20),
            listOf("رامي حلمي", "ramy", 1, "جلدية", "أمراض جلدية وتجميل.", 270, "1,2,3", "12:00", "16:00", 30),
            listOf("أحمد صلاح", "ahmed.salah", 1, "عظام", "عظام وعمود فقري وآلام الظهر.", 300, "0,2,4", "17:00", "21:00", 30),
            listOf("إسلام جابر", "islam", 3, "عظام", "مفاصل وركبة وكتف.", 350, "1,3", "13:00", "18:00", 30),
            listOf("نهى عبد الرحمن", "noha", 1, "نساء وتوليد", "حمل وولادة طبيعية وعقم.", 300, "1,3,4", "10:00", "14:00", 30),
            listOf("ريم الشاذلي", "reem", 4, "نساء وتوليد", "نساء وتوليد وسونار رباعي الأبعاد.", 330, "0,2,4", "14:00", "18:00", 30),
            listOf("محمود سامي", "mahmoud", 1, "قلب", "قلب وضغط وقسطرة تشخيصية.", 380, "0,3", "15:00", "19:00", 30),
            listOf("شيرين فوزي", "sherine", 2, "قلب", "قلب وأمراض الشرايين.", 340, "1,2,4", "11:00", "15:00", 30),
            listOf("كريم أنور", "karim.a", 2, "أسنان", "علاج جذور وحشو وتركيبات.", 220, "0,1,3", "16:00", "21:00", 30),
            listOf("جيهان ماهر", "gehan", 3, "أسنان", "تقويم وتجميل أسنان.", 300, "0,2,4", "12:00", "17:00", 30),
            listOf("هدى زكريا", "hoda", 1, "عيون", "عيون أطفال وحول وكسل العين.", 260, "0,2,3", "10:00", "14:00", 30),
            listOf("باسم ياسر", "basem", 3, "عيون", "مياه بيضاء ومياه زرقاء وليزك.", 360, "1,3,4", "14:00", "18:00", 30),
        )
        for (r in rows) addDoctorRow(r[0] as String, "${r[1]}@medicare.test", null, r[2] as Int, r[3] as String, r[4] as String, r[5] as Int,
            (r[6] as String).split(",").map { it.toInt() }, r[7] as String, r[8] as String, r[9] as Int)
        // One secretary per doctor: sec1@medicare.test works for the first doctor, sec2 for the second...
        val secNames = listOf("منى خالد", "رانيا سمير", "ندى حسام", "إيمان ربيع", "سمر عادل", "هالة منير", "دعاء شريف", "غادة فاروق", "شيماء لطفي", "نجلاء حمدي", "أميرة سعد", "لمياء كمال",
            "فاطمة عوض", "مي حسين", "سلوى رشدي", "عبير نصار", "جيهان مراد", "وفاء شوقي", "رشا عزت", "هدير أمين", "ولاء بدر", "آية جمال", "مريم صابر", "بسمة وجدي")
        doctors.forEachIndexed { i, dr -> addUser(secNames[i % secNames.size], "sec${i + 1}@medicare.test", "0100000${101 + i}", "secretary", dr.clinicId, dr.id) }

        // Sample bookings: one confirmed, one waiting, one with a cancellation request, plus history.
        val now = LocalDateTime.now()
        fun at(days: Long, h: Int, m: Int = 0) = now.plusDays(days).withHour(h).withMinute(m).withSecond(0).withNano(0).format(fmt)
        appts += Appt(nextAppt++, 1, patient.id, at(2, 10), "booked", "متابعة ضغط")
        appts += Appt(nextAppt++, 1, patient.id, at(3, 11), "pending", "تحاليل")
        appts += Appt(nextAppt++, 1, patient.id, at(4, 9, 30), "cancel_requested", "كشف")
        appts += Appt(nextAppt++, 1, patient.id, at(-9, 11), "completed", "كشف")
        appts += Appt(nextAppt++, 2, patient.id, at(-20, 9, 30), "cancelled", null)
        // Today's confirmed patients (the secretary marks them arrived) and one finished visit with a prescription.
        val p2 = addUser("كريم عادل", "karim@example.com", "01011112222", "patient"); val p3 = addUser("منى سعيد", "mona@example.com", "01233334444", "patient")
        appts += Appt(nextAppt++, 1, p2.id, at(0, 17), "booked", "ألم في المعدة")
        appts += Appt(nextAppt++, 1, p3.id, at(0, 17, 30), "booked", "صداع متكرر")
        visits += DVisit(4, "كشف", "التهاب بسيط في الحلق", "شرب سوائل دافئة وراحة", "", at(14, 0).substring(0, 10), listOf(Medicine("أوجمنتين 1 جم", "قرص", 2, 7), Medicine("بنادول كولد فلو", "كيس", 3, 3)), true)
        reviews += 1 to Review(5, "دكتورة محترمة وبتشرح كويس.", "منى س.")
        reviews += 1 to Review(5, "الكشف كان سريع والعيادة نضيفة.", "كريم ع.")
    }

    private fun userFor(bearer: String): DUser {
        val id = bearer.removePrefix("Bearer ").removePrefix("demo-").toIntOrNull()
        return users.firstOrNull { it.id == id && !it.disabled } ?: fail(401, "Missing or expired token. Log in again.")
    }
    private fun toUser(u: DUser) = User(u.id, u.name, u.email, u.phone, u.role, u.photo != null)
    private fun doctorOf(u: DUser, pick: Int? = null) = when (u.role) {
        "doctor" -> doctors.firstOrNull { it.userId == u.id }
        "secretary" -> doctors.firstOrNull { it.id == u.doctorId }
        else -> null
    }
    private fun nameOf(d: DDoctor) = users.first { it.id == d.userId }.name
    private fun toDoctor(d: DDoctor, detail: Boolean = false): Doctor {
        val c = clinics.first { it.id == d.clinicId }
        val rs = reviews.filter { it.first == d.id }.map { it.second.rating }
        return Doctor(d.id, nameOf(d), d.specialty, d.bio, d.fee, d.clinicId, c.name,
            rs.average().takeIf { !it.isNaN() }?.let { Math.round(it * 10) / 10.0 }, rs.size,
            d.capacity, d.discount, price(d.fee, d.discount), if (detail) d.services.toList() else null, c.address, c.phone)
    }
    private fun canManage(u: DUser, a: Appt): Boolean {
        val d = doctors.first { it.id == a.doctorId }
        return (u.role == "doctor" && d.userId == u.id) || (u.role == "secretary" && u.doctorId == d.id)
    }
    private fun toApi(a: Appt): Appointment {
        val d = doctors.first { it.id == a.doctorId }; val c = clinics.first { it.id == d.clinicId }
        val p = users.first { it.id == a.patientId }
        return Appointment(a.id, a.startsAt, nameOf(d), c.name, a.status, d.specialty, c.address, a.reason, p.name, p.phone, a.arrivedAt)
    }

    override suspend fun login(body: LoginBody): AuthResponse {
        val u = users.firstOrNull { it.email.equals(body.email.trim(), true) } ?: fail(401, "Wrong email or password")
        if (u.disabled) fail(403, "This account is disabled. Contact the clinic admin.")
        u.lastLogin = LocalDateTime.now().format(fmt)
        return AuthResponse("demo-${u.id}", toUser(u))
    }
    override suspend fun register(body: RegisterBody): AuthResponse {
        if (users.any { it.email.equals(body.email.trim(), true) }) fail(409, "This email is already registered")
        val u = addUser(body.fullName, body.email.trim(), body.phone, "patient")
        return AuthResponse("demo-${u.id}", toUser(u))
    }
    override suspend fun logout(bearer: String) {}
    override suspend fun me(bearer: String): User = toUser(userFor(bearer))
    override suspend fun updateMe(bearer: String, body: UpdateMeBody): User {
        val u = userFor(bearer)
        if (body.fullName.trim().length < 2) fail(400, "full_name is required")
        u.name = body.fullName.trim(); u.phone = body.phone?.ifBlank { null }
        return toUser(u)
    }
    override suspend fun uploadPhoto(bearer: String, body: PhotoBody): Ok {
        userFor(bearer).photo = android.util.Base64.decode(body.imageBase64, android.util.Base64.DEFAULT); return Ok(true)
    }
    override suspend fun removePhoto(bearer: String): Ok { userFor(bearer).photo = null; return Ok(true) }
    override suspend fun doctorPhoto(bearer: String, doctorId: Int): ResponseBody = fail(404, "No picture")
    override suspend fun photo(bearer: String, userId: Int): ResponseBody {
        val bytes = users.firstOrNull { it.id == userId }?.photo ?: fail(404, "No picture")
        return bytes.toResponseBody("image/jpeg".toMediaType())
    }
    override suspend fun clinics(query: String?) = clinics.filter { query.isNullOrBlank() || it.name.contains(query) || it.city.contains(query) }
    override suspend fun clinicDoctors(clinicId: Int) = doctors.filter { it.clinicId == clinicId }.map { toDoctor(it) }
    override suspend fun doctors(query: String?, specialty: String?) = doctors.map { toDoctor(it) }.filter {
        (query.isNullOrBlank() || it.name.contains(query) || it.specialty.contains(query) || it.clinicName.contains(query)) &&
            (specialty.isNullOrBlank() || it.specialty.contains(specialty))
    }
    override suspend fun doctor(doctorId: Int): Doctor = toDoctor(doctors.firstOrNull { it.id == doctorId } ?: fail(404, "Doctor not found"), detail = true)

    override suspend fun myAppointments(bearer: String): List<Appointment> {
        val u = userFor(bearer)
        val list = when (u.role) {
            "doctor" -> appts.filter { it.doctorId == doctorOf(u)?.id }
            "secretary" -> appts.filter { it.doctorId == u.doctorId }
            "patient" -> appts.filter { it.patientId == u.id }
            else -> fail(403, "Not available")
        }
        return list.sortedByDescending { it.startsAt }.map { toApi(it) }
    }
    override suspend fun cancel(bearer: String, id: Int): Appointment {
        val u = userFor(bearer)
        val a = appts.firstOrNull { it.id == id } ?: fail(404, "Appointment not found")
        if (a.patientId == u.id) {
            a.status = when (a.status) { "pending" -> "cancelled"; "booked" -> "cancel_requested"; else -> fail(409, "Appointment is already ${a.status}") }
            return toApi(a)
        }
        if (!canManage(u, a)) fail(403, "This appointment belongs to someone else")
        if (a.status !in active) fail(409, "Appointment is already ${a.status}")
        a.status = "cancelled"; return toApi(a)
    }
    private fun move(bearer: String, id: Int, from: String, to: String, notice: String? = null): Appointment {
        val u = userFor(bearer)
        val a = appts.firstOrNull { it.id == id } ?: fail(404, "Appointment not found")
        if (!canManage(u, a)) fail(403, "Only the doctor or the clinic secretary can do this")
        if (a.status != from) fail(409, "Appointment is already ${a.status}")
        a.status = to
        if (to == "arrived") a.arrivedAt = "%s %05d".format(LocalDateTime.now().format(fmt), clock++)
        notice?.let { notify(a.patientId, it) }
        return toApi(a)
    }
    override suspend fun confirm(bearer: String, id: Int) = move(bearer, id, "pending", "booked", "تم تأكيد حجزك")
    override suspend fun arrive(bearer: String, id: Int) = move(bearer, id, "booked", "arrived", "سجّلنا وصولك، هتدخل للدكتور بالدور")
    override suspend fun reject(bearer: String, id: Int) = move(bearer, id, "pending", "rejected", "العيادة اعتذرت عن طلب الحجز")
    override suspend fun approveCancel(bearer: String, id: Int) = move(bearer, id, "cancel_requested", "cancelled", "تمت الموافقة على إلغاء حجزك")
    override suspend fun declineCancel(bearer: String, id: Int) = move(bearer, id, "cancel_requested", "booked", "العيادة رفضت الإلغاء، الحجز لسه مؤكد")

    // ---- Visits: private to the treating doctor and that patient.
    private fun ownAppt(u: DUser, id: Int): Appt {
        val a = appts.firstOrNull { it.id == id } ?: fail(404, "Visit not found")
        val d = doctors.first { it.id == a.doctorId }
        if (u.role != "doctor" || d.userId != u.id) fail(403, "The medical record is private to the doctor and the patient")
        return a
    }
    private fun toVisit(a: Appt): Visit {
        val d = doctors.first { it.id == a.doctorId }; val c = clinics.first { it.id == d.clinicId }; val v = visits.firstOrNull { it.apptId == a.id }
        return Visit(a.id, a.startsAt, a.status, nameOf(d), d.specialty, c.name, users.first { it.id == a.patientId }.name, if (v == null) null else if (v.sent) "sent" else "draft",
            v?.complaint.orEmpty(), v?.diagnosis.orEmpty(), v?.notes.orEmpty(), v?.tests.orEmpty(), v?.followup, v?.meds ?: emptyList())
    }
    override suspend fun prescriptions(bearer: String): List<Visit> {
        val u = userFor(bearer); if (u.role != "patient") fail(403, "Patients only")
        return visits.filter { it.sent }.mapNotNull { v -> appts.firstOrNull { it.id == v.apptId && it.patientId == u.id } }.sortedByDescending { it.startsAt }.map { toVisit(it) }
    }
    override suspend fun notices(bearer: String): List<Notice> { val u = userFor(bearer); return notices.filter { it.first == u.id }.map { it.second }.sortedByDescending { it.id } }
    override suspend fun readNotices(bearer: String): Ok { val u = userFor(bearer); for (i in notices.indices) if (notices[i].first == u.id) notices[i] = u.id to notices[i].second.copy(isRead = true); return Ok(true) }
    override suspend fun complete(bearer: String, id: Int): Appointment {
        val u = userFor(bearer)
        val a = appts.firstOrNull { it.id == id } ?: fail(404, "Appointment not found")
        if (!canManage(u, a)) fail(403, "Only the treating doctor or the clinic secretary can complete a visit")
        if (a.status != "booked") fail(409, "Appointment is already ${a.status}")
        a.status = "completed"; return toApi(a)
    }
    override suspend fun stats(bearer: String): Stats {
        if (userFor(bearer).role != "admin") fail(403, "Admins only")
        return Stats(users.count { it.role == "patient" }, doctors.size, clinics.size, appts.count { it.status == "booked" }, appts.count { it.status == "completed" },
            appts.count { it.status == "cancelled" }, users.count { it.role == "secretary" }, appts.count { it.status == "pending" || it.status == "cancel_requested" })
    }
    override suspend fun adminUsers(bearer: String, role: String?): List<AdminUser> {
        if (userFor(bearer).role != "admin") fail(403, "Admins only")
        return users.filter { role.isNullOrBlank() || it.role == role }.map { u ->
            AdminUser(u.id, u.name, u.email, u.phone, u.role, u.disabled, u.lastLogin, null, appts.count { it.patientId == u.id })
        }.sortedByDescending { it.lastLoginAt ?: "" }
    }
    override suspend fun setDisabled(bearer: String, id: Int, body: DisabledBody): Ok {
        val me = userFor(bearer); if (me.role != "admin") fail(403, "Admins only")
        val t = users.firstOrNull { it.id == id } ?: fail(404, "User not found")
        if (t.id == me.id) fail(400, "You cannot disable your own account")
        if (t.role == "admin") fail(400, "Admin accounts cannot be disabled here")
        t.disabled = body.disabled; return Ok(true)
    }
    override suspend fun adminAppointments(bearer: String): List<Appointment> {
        if (userFor(bearer).role != "admin") fail(403, "Admins only")
        return appts.sortedByDescending { it.startsAt }.map { toApi(it) }
    }
    override suspend fun addClinic(bearer: String, body: ClinicBody): Clinic {
        if (userFor(bearer).role != "admin") fail(403, "Admins only")
        if (body.name.trim().length < 2 || body.address.trim().length < 2 || body.city.trim().length < 2) fail(400, "name, address and city are required")
        val c = Clinic((clinics.maxOfOrNull { it.id } ?: 0) + 1, body.name.trim(), body.address.trim(), body.city.trim(), body.phone, body.description)
        clinics += c; return c
    }
    override suspend fun addDoctor(bearer: String, body: NewDoctorBody): Doctor {
        if (userFor(bearer).role != "admin") fail(403, "Admins only")
        if (body.fullName.trim().length < 2 || body.specialty.trim().length < 2) fail(400, "full_name is required")
        if (body.password.length < 8) fail(400, "Password must be at least 8 characters")
        if (users.any { it.email.equals(body.email.trim(), true) }) fail(409, "This email is already registered")
        if (clinics.none { it.id == body.clinicId }) fail(400, "clinic_id must be an existing clinic")
        val d = addDoctorRow(body.fullName.trim(), body.email.trim(), body.phone, body.clinicId, body.specialty.trim(), body.bio, body.fee, listOf(0, 1, 2, 3, 4), "10:00", "14:00", 30)
        d.services.clear(); d.discount = 0
        return toDoctor(d, true)
    }
    override suspend fun addStaff(bearer: String, body: NewStaffBody): StaffMember {
        if (userFor(bearer).role != "admin") fail(403, "Admins only")
        if (body.password.length < 8) fail(400, "Password must be at least 8 characters")
        if (users.any { it.email.equals(body.email.trim(), true) }) fail(409, "This email is already registered")
        val dr = doctors.firstOrNull { it.id == body.doctorId } ?: fail(400, "doctor_id must be an existing doctor")
        if (users.any { it.role == "secretary" && it.doctorId == dr.id }) fail(409, "This doctor already has a secretary")
        val c = clinics.first { it.id == dr.clinicId }
        val u = addUser(body.fullName.trim(), body.email.trim(), body.phone, "secretary", c.id, dr.id)
        return StaffMember(u.id, u.name, u.email, u.phone, c.id, c.name, dr.id, nameOf(dr))
    }
    override suspend fun staffList(bearer: String): List<StaffMember> {
        if (userFor(bearer).role != "admin") fail(403, "Admins only")
        return users.filter { it.role == "secretary" }.map { u -> val dr = doctors.first { it.id == u.doctorId }; StaffMember(u.id, u.name, u.email, u.phone, dr.clinicId, clinics.first { it.id == dr.clinicId }.name, dr.id, nameOf(dr)) }
    }
    override suspend fun myHours(bearer: String, doctorId: Int?): List<DayHours> {
        val d = doctorOf(userFor(bearer), doctorId) ?: fail(403, "Doctors only"); return d.hours
    }
    override suspend fun saveHours(bearer: String, body: HoursBody, doctorId: Int?): Ok {
        val d = doctorOf(userFor(bearer), doctorId) ?: fail(403, "Doctors only")
        for (x in body.days) if (x.enabled && x.startTime >= x.endTime) fail(400, "end time must be after start time")
        d.hours = d.hours.map { h -> body.days.firstOrNull { it.weekday == h.weekday } ?: h }
        return Ok(true)
    }
    override suspend fun doctorMe(bearer: String, doctorId: Int?): Doctor = toDoctor(doctorOf(userFor(bearer), doctorId) ?: fail(403, "Doctors only"), true)
    override suspend fun saveProfile(bearer: String, body: ProfileBody, doctorId: Int?): Doctor {
        val d = doctorOf(userFor(bearer), doctorId) ?: fail(403, "Doctors only")
        if (body.fee < 0 || body.discountPercent !in 0..90) fail(400, "discount_percent must be 0 to 90")
        d.bio = body.bio; d.fee = body.fee; d.discount = body.discountPercent
        return toDoctor(d)
    }
    override suspend fun saveServices(bearer: String, body: ServicesBody, doctorId: Int?): ServicesResult {
        val d = doctorOf(userFor(bearer), doctorId) ?: fail(403, "Doctors only")
        for (s in body.services) if (s.name.trim().length < 2 || s.price < 0 || s.discountPercent !in 0..90) fail(400, "each service needs a name (2 to 60 characters)")
        d.services.clear(); d.services += body.services.map { it.copy(name = it.name.trim(), finalPrice = price(it.price, it.discountPercent)) }
        return ServicesResult(d.services.toList())
    }
    override suspend fun staffDoctors(bearer: String): List<Doctor> {
        val u = userFor(bearer); if (u.role != "secretary") fail(403, "Clinic staff only")
        return doctors.filter { it.id == u.doctorId }.map { toDoctor(it) }
    }
    override suspend fun setCapacity(bearer: String, doctorId: Int, body: CapacityBody): Ok {
        val u = userFor(bearer); val d = doctors.firstOrNull { it.id == doctorId } ?: fail(404, "Doctor not found")
        if (body.capacity !in 1..5) fail(400, "capacity must be a whole number from 1 to 5")
        if (!((u.role == "doctor" && d.userId == u.id) || (u.role == "secretary" && u.doctorId == d.id))) fail(403, "Only this doctor or the clinic secretary can change this")
        d.capacity = body.capacity; return Ok(true)
    }
    override suspend fun review(bearer: String, id: Int, body: ReviewBody): Ok {
        val u = userFor(bearer)
        val a = appts.firstOrNull { it.id == id } ?: fail(404, "Appointment not found")
        if (a.status != "completed") fail(409, "You can review a visit only after it is completed")
        if (a.reviewed) fail(409, "You already reviewed this visit")
        a.reviewed = true; reviews += a.doctorId to Review(body.rating, body.comment, u.name.take(8)); return Ok(true)
    }
    override suspend fun book(bearer: String, body: BookBody): Appointment {
        val u = userFor(bearer)
        if (u.role != "patient") fail(403, "Only patients can book appointments")
        val d = doctors.firstOrNull { it.id == body.doctorId } ?: fail(404, "Doctor not found")
        if (appts.any { it.patientId == u.id && it.startsAt == body.startsAt && it.status in active }) fail(409, "You already have a booking at this time")
        if (appts.count { it.doctorId == d.id && it.startsAt == body.startsAt && it.status in active } >= d.capacity) fail(409, "This slot was just booked by someone else. Pick another time.")
        val a = Appt(nextAppt++, d.id, u.id, body.startsAt, "pending", body.reason)
        appts += a; return toApi(a)
    }
    override suspend fun reviews(doctorId: Int): ReviewList {
        val list = reviews.filter { it.first == doctorId }.map { it.second }
        return ReviewList(list.map { it.rating }.average().takeIf { !it.isNaN() }, list.size, list)
    }
    override suspend fun slots(doctorId: Int, date: String): SlotDay {
        val d = doctors.firstOrNull { it.id == doctorId } ?: fail(404, "Doctor not found")
        val day = LocalDate.parse(date)
        val out = mutableListOf<Slot>()
        val h = d.hours.firstOrNull { it.weekday == day.dayOfWeek.value % 7 && it.enabled }
        if (h != null) {
            var t = LocalDateTime.of(day, java.time.LocalTime.parse(h.startTime))
            val end = LocalDateTime.of(day, java.time.LocalTime.parse(h.endTime))
            while (!t.plusMinutes(h.slotMinutes.toLong()).isAfter(end)) {
                val s = t.format(fmt)
                val left = d.capacity - appts.count { it.doctorId == d.id && it.startsAt == s && it.status in active }
                out += Slot(s, t.plusMinutes(h.slotMinutes.toLong()).format(fmt), left > 0 && t.isAfter(LocalDateTime.now()), maxOf(0, left))
                t = t.plusMinutes(h.slotMinutes.toLong())
            }
        }
        return SlotDay(doctorId, date, out)
    }
}
