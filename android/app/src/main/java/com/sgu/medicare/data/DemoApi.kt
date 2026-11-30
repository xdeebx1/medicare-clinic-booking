package com.sgu.medicare.data

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import retrofit2.HttpException
import retrofit2.Response
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/**
 * Offline stand-in for the server, used only by the demo build (-Pdemo=true).
 * Everything lives in memory: it resets when the app is closed. Same rules as the real server
 * for the parts the screens use (working hours, no double booking, only the doctor completes a visit,
 * reviews only after a completed visit).
 */
object DemoApi : MediCareApi {
    private val fmt = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")

    private fun fail(code: Int, message: String): Nothing =
        throw HttpException(Response.error<Any>(code, """{"error":"$message"}""".toResponseBody("application/json".toMediaType())))

    private val users = mutableListOf(
        User(1, "أحمد ديب", "ahmed@example.com", "+201283865399", "patient"),
        User(2, "سلمى حسن", "salma@medicare.test", "01000000001", "doctor"),
        User(3, "الإدارة", "admin@medicare.test", "01000000000", "admin"),
    )
    private val clinics = mutableListOf(
        Clinic(1, "عيادة النيل", "12 شارع الحرية، سموحة", "الإسكندرية", "03-555-0111", "باطنة وأسرة وأطفال.", 31.2156, 29.9440),
        Clinic(2, "مركز مرسى للصحة", "5 شارع الجمهورية", "مرسى مطروح", "046-555-0222", "جلدية وعظام.", 31.3543, 27.2373),
    )
    private val doctors = listOf(
        Doctor(1, "سلمى حسن", "باطنة وأسرة", "استشارية باطنة وأسرة، متابعة السكر والضغط والفحص الدوري.", 200, 1, "عيادة النيل", 4.8, 2),
        Doctor(2, "هاني فؤاد", "أطفال", "أطفال من الولادة لحد 12 سنة.", 250, 1, "عيادة النيل", null, 0),
        Doctor(3, "نور عادل", "جلدية", "جلدية وتجميل، علاج حب الشباب والحساسية.", 300, 2, "مركز مرسى للصحة", null, 0),
    )
    private data class Appt(val id: Int, val doctorId: Int, val patientId: Int, val startsAt: String, var status: String, val reason: String?, var reviewed: Boolean = false)

    private var nextId = 4
    private val appts = mutableListOf<Appt>().also {
        val soon = LocalDateTime.now().plusDays(2).withHour(10).withMinute(0).withSecond(0).withNano(0)
        it += Appt(1, 1, 1, soon.format(fmt), "booked", "متابعة ضغط")
        it += Appt(2, 1, 1, LocalDateTime.now().minusDays(9).withHour(11).withMinute(0).format(fmt), "completed", "كشف")
        it += Appt(3, 2, 1, LocalDateTime.now().minusDays(20).withHour(9).withMinute(30).format(fmt), "cancelled", null)
    }
    private val reviews = mutableListOf(
        1 to Review(5, "دكتورة محترمة وبتشرح كويس.", "منى س."),
        1 to Review(5, "الكشف كان سريع والعيادة نضيفة.", "كريم ع."),
    )

    private fun role(bearer: String) = bearer.removePrefix("Bearer ").removePrefix("demo-")
    private fun userFor(bearer: String) = users.firstOrNull { it.role == role(bearer) } ?: fail(401, "Not signed in")
    private fun docName(id: Int) = doctors.first { it.id == id }
    private fun toApi(a: Appt, withPatient: Boolean = false): Appointment {
        val d = docName(a.doctorId); val c = clinics.first { it.id == d.clinicId }
        val p = users.first { it.id == a.patientId }
        return Appointment(a.id, a.startsAt, d.name, d.clinicName, a.status, d.specialty, c.address, a.reason,
            if (withPatient) p.fullName else null, if (withPatient) p.phone else null)
    }

    override suspend fun login(body: LoginBody): AuthResponse {
        val u = users.firstOrNull { it.email.equals(body.email.trim(), true) } ?: fail(401, "Wrong email or password")
        return AuthResponse("demo-${u.role}", u)
    }
    override suspend fun register(body: RegisterBody): AuthResponse {
        if (users.any { it.email.equals(body.email.trim(), true) }) fail(409, "This email is already registered")
        val u = User(users.size + 1, body.fullName, body.email.trim(), body.phone, "patient")
        // In the demo every new patient shares the demo patient's data.
        return AuthResponse("demo-patient", u)
    }
    override suspend fun logout(bearer: String) {}
    override suspend fun me(bearer: String): User = userFor(bearer)
    override suspend fun clinics(query: String?) = clinics.filter { query.isNullOrBlank() || it.name.contains(query) }
    override suspend fun clinicDoctors(clinicId: Int) = doctors.filter { it.clinicId == clinicId }
    override suspend fun doctors(query: String?, specialty: String?) = doctors.filter {
        (query.isNullOrBlank() || it.name.contains(query) || it.specialty.contains(query) || it.clinicName.contains(query)) &&
            (specialty.isNullOrBlank() || it.specialty.contains(specialty))
    }.map { d -> d.copy(rating = reviews.filter { it.first == d.id }.map { it.second.rating }.average().takeIf { !it.isNaN() }, reviewsCount = reviews.count { it.first == d.id }) }

    override suspend fun myAppointments(bearer: String): List<Appointment> {
        val u = userFor(bearer)
        return when (u.role) {
            "doctor" -> appts.filter { it.doctorId == 1 }.sortedByDescending { it.startsAt }.map { toApi(it, true) }
            "patient" -> appts.filter { it.patientId == 1 }.sortedByDescending { it.startsAt }.map { toApi(it) }
            else -> fail(403, "Not available")
        }
    }
    override suspend fun cancel(bearer: String, id: Int): Appointment {
        val a = appts.firstOrNull { it.id == id } ?: fail(404, "Appointment not found")
        if (a.status != "booked") fail(409, "Appointment is already ${a.status}")
        a.status = "cancelled"; return toApi(a)
    }
    override suspend fun complete(bearer: String, id: Int): Appointment {
        if (role(bearer) != "doctor") fail(403, "Only the treating doctor can complete a visit")
        val a = appts.firstOrNull { it.id == id } ?: fail(404, "Appointment not found")
        if (a.status != "booked") fail(409, "Appointment is already ${a.status}")
        a.status = "completed"; return toApi(a, true)
    }
    override suspend fun stats(bearer: String): Stats {
        if (role(bearer) != "admin") fail(403, "Admins only")
        return Stats(1, doctors.size, clinics.size, appts.count { it.status == "booked" }, appts.count { it.status == "completed" }, appts.count { it.status == "cancelled" })
    }
    override suspend fun addClinic(bearer: String, body: ClinicBody): Clinic {
        if (role(bearer) != "admin") fail(403, "Admins only")
        if (body.name.trim().length < 2 || body.address.trim().length < 2 || body.city.trim().length < 2) fail(400, "name, address and city are required")
        val c = Clinic((clinics.maxOfOrNull { it.id } ?: 0) + 1, body.name.trim(), body.address.trim(), body.city.trim(), body.phone, body.description)
        clinics += c; return c
    }
    private var hours = (0..6).map { DayHours(it, it != 5, "14:00", "18:00", 30) }
    override suspend fun myHours(bearer: String): List<DayHours> {
        if (role(bearer) != "doctor") fail(403, "Doctors only")
        return hours
    }
    override suspend fun saveHours(bearer: String, body: HoursBody): Ok {
        if (role(bearer) != "doctor") fail(403, "Doctors only")
        for (d in body.days) if (d.enabled && d.startTime >= d.endTime) fail(400, "end time must be after start time")
        hours = hours.map { h -> body.days.firstOrNull { it.weekday == h.weekday } ?: h }
        return Ok(true)
    }
    override suspend fun review(bearer: String, id: Int, body: ReviewBody): Ok {
        val a = appts.firstOrNull { it.id == id } ?: fail(404, "Appointment not found")
        if (a.status != "completed") fail(409, "You can review a visit only after it is completed")
        if (a.reviewed) fail(409, "You already reviewed this visit")
        a.reviewed = true; reviews += a.doctorId to Review(body.rating, body.comment, "أحمد د."); return Ok(true)
    }
    override suspend fun book(bearer: String, body: BookBody): Appointment {
        if (role(bearer) != "patient") fail(403, "Only patients can book appointments")
        if (appts.any { it.doctorId == body.doctorId && it.startsAt == body.startsAt && it.status == "booked" }) fail(409, "This slot was just booked by someone else. Pick another time.")
        val a = Appt(nextId++, body.doctorId, 1, body.startsAt, "booked", body.reason)
        appts += a; return toApi(a)
    }
    override suspend fun reviews(doctorId: Int): ReviewList {
        val list = reviews.filter { it.first == doctorId }.map { it.second }
        return ReviewList(list.map { it.rating }.average().takeIf { !it.isNaN() }, list.size, list)
    }
    override suspend fun slots(doctorId: Int, date: String): SlotDay {
        val day = LocalDate.parse(date)
        val out = mutableListOf<Slot>()
        if (day.dayOfWeek != java.time.DayOfWeek.FRIDAY) {
            var t = day.atTime(14, 0)
            if (doctorId != 1) t = day.atTime(14, 0)
            while (t.hour < 18) {
                val s = t.format(fmt); val e = t.plusMinutes(30).format(fmt)
                val taken = appts.any { it.doctorId == doctorId && it.startsAt == s && it.status == "booked" }
                out += Slot(s, e, !taken && t.isAfter(LocalDateTime.now()))
                t = t.plusMinutes(30)
            }
        }
        return SlotDay(doctorId, date, out)
    }
}
