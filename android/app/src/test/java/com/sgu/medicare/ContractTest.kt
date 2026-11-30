package com.sgu.medicare

import com.sgu.medicare.data.*
import kotlinx.coroutines.runBlocking
import org.junit.*
import java.io.File
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * End-to-end check of the app's REAL network layer (the same Retrofit interface and models the screens use)
 * against the real Node server, for every role. If a field name or a rule differs between app and server, it fails here.
 * Run on the live build (not the offline demo).
 */
class ContractTest {
    companion object {
        var server: Process? = null
        @BeforeClass @JvmStatic fun up() {
            File("/tmp/contract.db").delete()
            server = ProcessBuilder("node", "server.js").directory(File("/downloads/medicare-app/server"))
                .redirectErrorStream(true).redirectOutput(File("/tmp/contract.log"))
                .also { it.environment()["DB_PATH"] = "/tmp/contract.db"; it.environment()["PORT"] = "3000" }.start()
            repeat(60) { if (try { java.net.Socket("127.0.0.1", 3000).close(); false } catch (e: Exception) { true }) Thread.sleep(250) }
            Api.useServer("http://127.0.0.1:3000/")
        }
        @AfterClass @JvmStatic fun down() { server?.destroy() }
    }

    private fun <T> ok(r: ApiResult<T>): T = when (r) { is ApiResult.Ok -> r.value; is ApiResult.Failed -> throw AssertionError("server refused: ${r.message}") }
    private suspend fun login(email: String, pw: String = "123456"): String = "Bearer " + ok(Api.call { Api.service.login(LoginBody(email, pw)) }).token

    /** The doctor writes visits on the WEB site, so the test talks to those endpoints with plain HTTP, exactly like the site's script does. */
    private fun web(method: String, path: String, token: String, body: String? = null): Pair<Int, String> {
        val rb = (body ?: "").toRequestBody("application/json".toMediaType())
        val rq = okhttp3.Request.Builder().url("http://127.0.0.1:3000$path").header("Authorization", token).method(method, if (method == "GET") null else rb).build()
        okhttp3.OkHttpClient().newCall(rq).execute().use { return it.code to it.body!!.string() }
    }
    @Test fun every_role_end_to_end() = runBlocking {
        val patient = login("ahmed@example.com"); val sec = login("sec1@medicare.test"); val doc = login("salma@medicare.test"); val admin = login("dyba8561@gmail.com")

        // patient: browse, doctor detail with services, slots, book
        val docs = ok(Api.call { Api.service.doctors(null, null) })
        Assert.assertEquals(24, docs.size)
        val d1 = ok(Api.call { Api.service.doctor(1) })
        Assert.assertTrue("services come back", !d1.services.isNullOrEmpty())
        var slot: Slot? = null
        for (i in 8..30) {
            val date = java.time.LocalDate.now().plusDays(i.toLong()).toString()
            slot = ok(Api.call { Api.service.slots(1, date) }).slots.firstOrNull { it.available }
            if (slot != null) break
        }
        Assert.assertNotNull("a free slot exists", slot)
        val booked = ok(Api.call { Api.service.book(patient, BookBody(1, slot!!.startsAt, "QA test")) })
        Assert.assertEquals("pending", booked.status)

        // secretary and doctor both see it; secretary confirms
        Assert.assertTrue(ok(Api.call { Api.service.myAppointments(sec) }).any { it.id == booked.id })
        Assert.assertTrue(ok(Api.call { Api.service.myAppointments(doc) }).any { it.id == booked.id })
        Assert.assertEquals("booked", ok(Api.call { Api.service.confirm(sec, booked.id) }).status)

        // patient asks to cancel; the doctor declines, then the request again, secretary approves
        Assert.assertEquals("cancel_requested", ok(Api.call { Api.service.cancel(patient, booked.id) }).status)
        Assert.assertEquals("booked", ok(Api.call { Api.service.declineCancel(doc, booked.id) }).status)
        Api.call { Api.service.cancel(patient, booked.id) }
        Assert.assertEquals("cancelled", ok(Api.call { Api.service.approveCancel(sec, booked.id) }).status)

        // patient profile
        val me = ok(Api.call { Api.service.updateMe(patient, UpdateMeBody("أحمد ديب QA", "01011112222")) })
        Assert.assertEquals("أحمد ديب QA", me.fullName)
        val png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
        ok(Api.call { Api.service.uploadPhoto(patient, PhotoBody(png)) })
        Assert.assertTrue(ok(Api.call { Api.service.me(patient) }).hasPhoto)
        Assert.assertTrue(ok(Api.call { Api.service.photo(patient, me.id) }).bytes().isNotEmpty())
        ok(Api.call { Api.service.removePhoto(patient) })

        // secretary works inside the doctor's dashboard
        val dm = ok(Api.call { Api.service.doctorMe(sec) })
        Assert.assertEquals(1, dm.id)
        ok(Api.call { Api.service.saveProfile(sec, ProfileBody("QA bio", 210, 10)) })
        val sv = ok(Api.call { Api.service.saveServices(sec, ServicesBody(listOf(ServiceItem("QA service", 100, 20)))) })
        Assert.assertEquals(80, sv.services.first().finalPrice)
        Assert.assertEquals(189, ok(Api.call { Api.service.doctor(1) }).payable)
        Assert.assertEquals(7, ok(Api.call { Api.service.myHours(sec) }).size)
        ok(Api.call { Api.service.setCapacity(sec, 1, CapacityBody(2)) })
        Assert.assertEquals(listOf(1), ok(Api.call { Api.service.staffDoctors(sec) }).map { it.id })

        // admin monitoring
        val users = ok(Api.call { Api.service.adminUsers(admin, null) })
        Assert.assertTrue(users.any { it.email == "ahmed@example.com" && it.lastLoginAt != null })
        val target = users.first { it.email == "ahmed@example.com" }
        ok(Api.call { Api.service.setDisabled(admin, target.id, DisabledBody(true)) })
        Assert.assertTrue("disabled account is refused", Api.call { Api.service.login(LoginBody("ahmed@example.com", "123456")) } is ApiResult.Failed)
        ok(Api.call { Api.service.setDisabled(admin, target.id, DisabledBody(false)) })
        Assert.assertTrue(ok(Api.call { Api.service.adminAppointments(admin) }).any { it.id == booked.id })
        val st = ok(Api.call { Api.service.stats(admin) })
        Assert.assertEquals(24, st.secretaries)
        Assert.assertTrue("a doctor with a secretary cannot get another", Api.call { Api.service.addStaff(admin, NewStaffBody("QA", "qa@t.test", "password123", null, 3)) } is ApiResult.Failed)
        val nd = ok(Api.call { Api.service.addDoctor(admin, NewDoctorBody("د. QA", "qadoc@t.test", "password123", null, 2, "أنف وأذن", null, 150)) })
        val st2 = ok(Api.call { Api.service.addStaff(admin, NewStaffBody("QA", "qa@t.test", "password123", null, nd.id)) })
        Assert.assertEquals(nd.id, st2.doctorId)
        Assert.assertEquals(25, ok(Api.call { Api.service.staffList(admin) }).size)

        // visit + prescription: secretary marks arrival, doctor sees the queue, writes and sends; only doctor and patient can read it
        val patient2 = login("ahmed@example.com") // the admin step above signed the patient out
        val day = ok(Api.call { Api.service.slots(1, slot!!.startsAt.take(10)) })
        val free = day.slots.first { it.available && it.startsAt != slot!!.startsAt }
        val visitAppt = ok(Api.call { Api.service.book(patient2, BookBody(1, free.startsAt, "زيارة")) })
        ok(Api.call { Api.service.confirm(sec, visitAppt.id) })
        val queueBefore = ok(Api.call { Api.service.myAppointments(doc) }).count { it.status == "arrived" }
        Assert.assertEquals("arrived", ok(Api.call { Api.service.arrive(sec, visitAppt.id) }).status)
        val q = ok(Api.call { Api.service.myAppointments(doc) }).filter { it.status == "arrived" }
        Assert.assertEquals(queueBefore + 1, q.size); Assert.assertNotNull(q.first { it.id == visitAppt.id }.arrivedAt)
        Assert.assertEquals("secretary cannot start", 403, web("PATCH", "/api/appointments/${visitAppt.id}/start", sec).first)
        Assert.assertEquals(200, web("PATCH", "/api/appointments/${visitAppt.id}/start", doc).first)
        val form = """{"complaint":"صداع","diagnosis":"إجهاد","notes":"راحة","tests":"تحليل دم","followup_date":"2030-01-10","medicines":[{"medicine":"Panadol","dose":"500mg","times_per_day":3,"duration_days":5}]}"""
        Assert.assertEquals(200, web("PUT", "/api/visits/${visitAppt.id}", doc, form).first)
        Assert.assertEquals("secretary cannot read the record", 403, web("GET", "/api/visits/${visitAppt.id}", sec).first)
        Assert.assertEquals("admin cannot read the record", 403, web("GET", "/api/visits/${visitAppt.id}", admin).first)
        Assert.assertEquals("patient cannot read an unsent draft", 403, web("GET", "/api/visits/${visitAppt.id}", patient2).first)
        val sent = web("POST", "/api/visits/${visitAppt.id}/finish", doc, form)
        Assert.assertEquals(200, sent.first); Assert.assertTrue(sent.second.contains("\"completed\"") && sent.second.contains("Panadol"))
        val mine = ok(Api.call { Api.service.prescriptions(patient2) })
        Assert.assertEquals("إجهاد", mine.first { it.appointmentId == visitAppt.id }.diagnosis)
        Assert.assertTrue(ok(Api.call { Api.service.notices(patient2) }).any { it.text.contains("روشتاتي") })
        ok(Api.call { Api.service.readNotices(patient2) }); Assert.assertTrue(ok(Api.call { Api.service.notices(patient2) }).all { it.isRead })
        Assert.assertTrue("secretary has no prescriptions list", Api.call { Api.service.prescriptions(sec) } is ApiResult.Failed)
        Unit
    }
}
