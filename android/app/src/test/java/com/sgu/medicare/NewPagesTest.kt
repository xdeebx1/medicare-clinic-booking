package com.sgu.medicare

import androidx.compose.ui.test.*
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import com.github.takahirom.roborazzi.captureRoboImage
import com.sgu.medicare.data.Api
import com.sgu.medicare.data.TokenCipher
import io.mockk.every
import io.mockk.mockkObject
import org.junit.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * Drives the REAL MainActivity (real navigation, real ViewModels, real Retrofit calls)
 * against the real Node server running on localhost. Only two things are substituted:
 * the Android Keystore (Robolectric has none) and the screen is a Robolectric virtual device.
 */
abstract class NewPagesBase(private val mode: String) {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()
    private val out = "/downloads/shots/v20/$mode"

    companion object {
        var server: Process? = null
        @BeforeClass @JvmStatic fun up() {
            File("/tmp/shot20.db").delete()
            server = ProcessBuilder("node", "server.js").directory(File("/downloads/medicare-app/server"))
                .redirectErrorStream(true).redirectOutput(File("/tmp/server.log"))
                .also { it.environment()["DB_PATH"] = "/tmp/shot20.db" }.start()
            repeat(60) { if (try { java.net.Socket("127.0.0.1", 3000).close(); false } catch (e: Exception) { true }) Thread.sleep(250) }
            mockkObject(TokenCipher)
            every { TokenCipher.encrypt(any()) } answers { firstArg() }
            every { TokenCipher.decrypt(any()) } answers { firstArg() }
            Api.useServer("http://127.0.0.1:3000/")
        }
        @AfterClass @JvmStatic fun down() { server?.destroy() }
    }

    @Before fun manualClock() { rule.mainClock.autoAdvance = false }
    private fun pump(ms: Long) {
        var left = ms
        while (left > 0) { rule.mainClock.advanceTimeBy(100); Thread.sleep(25); left -= 100 }
    }
    private fun shotNoIdle(name: String) = shot(name)
    private fun shot(name: String) { pump(300); val n = name; File(out).mkdirs(); rule.onRoot().captureRoboImage("$out/$n.png"); System.err.println("SHOT $out/$n.png exists=" + File("$out/$n.png").exists()) }
    private fun has(t: String) = rule.onAllNodesWithText(t, substring = true).fetchSemanticsNodes().isNotEmpty()
    private fun waitText(t: String, ms: Long = 25000) {
        val end = System.currentTimeMillis() + ms
        while (!has(t)) { if (System.currentTimeMillis() > end) throw AssertionError("timeout waiting for text: $t"); pump(100) }
    }
    private fun waitExact(t: String) {
        val end = System.currentTimeMillis() + 25000
        while (rule.onAllNodesWithText(t).fetchSemanticsNodes().isEmpty()) { if (System.currentTimeMillis() > end) throw AssertionError("timeout exact: $t"); pump(100) }
    }
    private fun toSignIn() {
        pump(8000)
        if (has("يلا") || has("التالي")) { shot("00-onboarding-1"); rule.onNodeWithText("التالي").performClick(); pump(1200); shot("00b-onboarding-2"); rule.onNodeWithText("يلا نبدأ").performClick(); pump(800) }
        waitText("أهلاً بيك تاني")
    }
    private fun signIn(email: String, pw: String = "123456") {
        rule.onAllNodes(hasSetTextAction())[0].performTextInput(email)
        rule.onAllNodes(hasSetTextAction())[1].performTextInput(pw)
        rule.onNodeWithText("دخول").performClick()
    }
    private fun dark() {}


    private fun tab(label: String) { rule.onAllNodesWithText(label).onLast().performClick(); pump(1500) }
    private fun logout() { pump(1500); rule.onAllNodesWithText("تسجيل الخروج", substring = true)[0].performScrollTo().performClick(); pump(1500) }

    @Test fun a_patient() {
        toSignIn(); signIn("ahmed@example.com"); waitText("صباح الخير"); waitText("د. "); shot("01-home")
        rule.onAllNodesWithText("د. ", substring = true)[0].performClick()
        waitText("اختار اليوم والميعاد"); pump(800); shot("02-doctor-top")
        rule.onAllNodes(hasScrollAction())[0].performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.ScrollBy) { it(0f, 100000f) }; pump(800); shot("03-doctor-bottom-reviews-vs-bar")
    }
    @Test fun a2_patient() {
        toSignIn(); signIn("ahmed@example.com"); waitText("صباح الخير"); waitText("د. ")
        tab("مواعيدي"); waitText("بانتظار موافقة"); shot("04-appointments")
        tab("حسابي"); waitText("بياناتي"); shot("05-profile")
        rule.onAllNodes(hasSetTextAction())[0].performTextReplacement("أحمد ديب علي"); pump(300)
        rule.onNodeWithText("حفظ التعديلات").performScrollTo().performClick(); waitText("تم حفظ التعديلات"); shot("06-profile-name-saved")
    }
    @Test fun b_staff_sees_web_notice() {
        toSignIn(); signIn("salma@medicare.test"); waitText("الدخول من موقع العيادة"); shot("10-staff-use-web")
    }
    /** Prepares one booking of a new patient on the real server up to the given stage: 0 confirmed, 1 arrived, 2 prescription sent. */
    private fun seed(stage: Int): String {
        val patientEmail = "nour.h@example.com"
        kotlinx.coroutines.runBlocking {
            fun <T> ok(r: com.sgu.medicare.data.ApiResult<T>): T = (r as com.sgu.medicare.data.ApiResult.Ok).value
            val pt = "Bearer " + ok(Api.call { Api.service.register(com.sgu.medicare.data.RegisterBody("نور حسن", patientEmail, "01055556666", "password123")) }).token
            val sec = "Bearer " + ok(Api.call { Api.service.login(com.sgu.medicare.data.LoginBody("sec1@medicare.test", "123456")) }).token
            val doc = "Bearer " + ok(Api.call { Api.service.login(com.sgu.medicare.data.LoginBody("salma@medicare.test", "123456")) }).token
            var slot: com.sgu.medicare.data.Slot? = null
            for (i in 9..30) { val d = java.time.LocalDate.now().plusDays(i.toLong()).toString(); slot = ok(Api.call { Api.service.slots(1, d) }).slots.firstOrNull { it.available }; if (slot != null) break }
            val b = ok(Api.call { Api.service.book(pt, com.sgu.medicare.data.BookBody(1, slot!!.startsAt, "ألم في المعدة")) })
            ok(Api.call { Api.service.confirm(sec, b.id) })
            if (stage >= 1) ok(Api.call { Api.service.arrive(sec, b.id) })
            if (stage >= 2) {
                // The doctor writes the visit on the web site, so the seed uses the same HTTP endpoints as the site.
                fun http(method: String, path: String, body: String?) {
                    val rq = okhttp3.Request.Builder().url("http://127.0.0.1:3000$path").header("Authorization", doc)
                        .method(method, (body ?: "").toRequestBody("application/json".toMediaType())).build()
                    okhttp3.OkHttpClient().newCall(rq).execute().use { val bb = it.body?.string(); check(it.code < 300) { "$path -> ${it.code} $bb hdr=${doc.take(20)}" } }
                }
                http("PATCH", "/api/appointments/${b.id}/start", null)
                http("POST", "/api/visits/${b.id}/finish", """{"complaint":"ألم في المعدة","diagnosis":"التهاب معدة بسيط","notes":"نظام غذائي خفيف وتجنب الأكل الحار","tests":"تحليل براز","followup_date":"${java.time.LocalDate.now().plusDays(14)}","medicines":[{"medicine":"موتيليوم 10 مجم","dose":"قرص","times_per_day":3,"duration_days":5},{"medicine":"نكسيوم 20 مجم","dose":"قرص","times_per_day":1,"duration_days":14}]}""")
            }
        }
        return patientEmail
    }
    @Test fun e3_patient_prescriptions() {
        val email = seed(2); toSignIn(); signIn(email, "password123"); waitText("صباح الخير")
        File("/tmp/marks").appendText("1 " + System.currentTimeMillis()/1000 + "\n")
        tab("حسابي"); waitText("بياناتي"); pump(500); shot("47-profile-with-prescriptions-row")
        File("/tmp/marks").appendText("2 " + System.currentTimeMillis()/1000 + "\n")
        rule.onNodeWithText("روشتاتي"); File("/tmp/marks").appendText("scrolled\n"); pump(300)
        rule.onNodeWithText("روشتاتي").performClick(); File("/tmp/marks").appendText("clicked\n"); pump(500); File("/tmp/marks").appendText("pumped\n"); waitText("التشخيص"); File("/tmp/marks").appendText("found\n"); pump(600); shot("48-my-prescriptions")
        File("/tmp/marks").appendText("3 " + System.currentTimeMillis()/1000 + "\n")
        rule.onNodeWithText("التشخيص", substring = true).performClick(); waitText("مشاركة كصورة"); pump(600); shot("49-prescription-detail")
        File("/tmp/marks").appendText("4 " + System.currentTimeMillis()/1000 + "\n")
    }
    @Test fun d_admin() {
        toSignIn(); signIn("dyba8561@gmail.com"); waitText("لوحة المسؤول"); pump(1500); shot("30-admin-overview")
        tab("المستخدمين"); pump(1500); shot("31-admin-users")
        tab("الحجوزات"); pump(1500); shot("32-admin-bookings")
        tab("العيادات"); pump(1000); shot("33-admin-clinics")
        tab("الأطباء"); pump(1000); shot("34-admin-add-doctor")
        tab("السكرتارية"); pump(1000); shot("35-admin-secretaries")
    }
    @Test fun f_doctor_photos_from_server() {
        toSignIn(); signIn("ahmed@example.com"); waitText("صباح الخير"); waitText("د. "); pump(5000); shot("60-home-doctor-photos")
        val loaded = com.sgu.medicare.ui.DoctorPhotos.cache.values.count { it != null }
        check(loaded >= 2) { "expected server photos for the visible doctors, got $loaded" }
        // the doctor uploads a new picture (8x8 PNG) the way the web or the app does; the patient app must pick it up
        val login = java.net.URL("http://127.0.0.1:3000/api/auth/login").openConnection() as java.net.HttpURLConnection
        login.requestMethod = "POST"; login.doOutput = true; login.setRequestProperty("content-type", "application/json")
        login.outputStream.write("""{"email":"ahmed.salah@medicare.test","password":"123456"}""".toByteArray())
        val token = Regex(""""token":"([^"]+)"""").find(login.inputStream.readBytes().decodeToString())!!.groupValues[1]
        val png = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8ISfHgA0wYRUdtBIA0MoBFD5jqJkAAAAASUVORK5CYII="
        val up = java.net.URL("http://127.0.0.1:3000/api/me/photo").openConnection() as java.net.HttpURLConnection
        up.requestMethod = "PUT"; up.doOutput = true; up.setRequestProperty("content-type", "application/json"); up.setRequestProperty("authorization", "Bearer $token")
        up.outputStream.write("""{"image_base64":"$png"}""".toByteArray())
        check(up.responseCode == 200) { "upload failed ${up.responseCode}" }
        com.sgu.medicare.ui.DoctorPhotos.loadedAt.clear()
        rule.onAllNodesWithText("د. ", substring = true)[0].performClick()
        waitText("اختار اليوم والميعاد"); pump(4000); shot("61-doctor-page-uploaded-photo")
        check(com.sgu.medicare.ui.DoctorPhotos.cache.values.any { it?.width == 8 }) { "uploaded 8x8 picture did not reach the patient app: ${com.sgu.medicare.ui.DoctorPhotos.cache.mapValues { it.value?.width }}" }
    }
    private var frameNo = 0
    private fun frame() { File("/downloads/shots/frames").mkdirs(); rule.onRoot().captureRoboImage("/downloads/shots/frames/f%05d.png".format(frameNo++)) }
    /** Advance the real app clock in 100 ms steps and capture a frame after each one (10 fps film). */
    private fun rec(ms: Long) { var left = ms; while (left > 0) { rule.mainClock.advanceTimeBy(100); Thread.sleep(25); frame(); left -= 100 } }
    private fun recUntil(t: String, maxMs: Long = 25000) { var n = 0L; while (!has(t)) { rec(100); n += 100; if (n > maxMs) throw AssertionError("timeout waiting for: $t") } }
    private fun typeSlow(index: Int, s: String) { s.forEach { c -> rule.onAllNodes(hasSetTextAction())[index].performTextInput(c.toString()); rec(100) } }
    @Test fun g_story() {
        File("/downloads/shots/frames").mkdirs(); File("/downloads/shots/frames").listFiles()?.forEach { it.delete() }
        rec(3500) // splash
        var n = 0
        while (!has("أهلاً بيك تاني") && n++ < 120) {
            if (has("التالي")) { rule.onNodeWithText("التالي").performClick() } else if (has("يلا نبدأ")) { rule.onNodeWithText("يلا نبدأ").performClick() }
            rec(300)
        }
        rec(1000)
        typeSlow(0, "ahmed@example.com"); typeSlow(1, "123456"); rec(500)
        rule.onNodeWithText("دخول").performClick(); recUntil("صباح الخير"); recUntil("د. "); rec(3500)
        rule.onAllNodesWithText("باطنة")[0].performClick(); rec(3000)
        recUntil("سلمى")
        rule.onAllNodesWithText("سلمى", substring = true)[0].performClick(); recUntil("اختار اليوم والميعاد"); rec(2500)
        val sa = androidx.compose.ui.semantics.SemanticsActions.ScrollBy
        repeat(5) { rule.onAllNodes(hasScrollAction())[0].performSemanticsAction(sa) { it(0f, 220f) }; rec(300) }
        rec(800)
        val slotRx = Regex("^\\d+:\\d\\d [صم]$")
        val slot = SemanticsMatcher("slot") { n -> n.config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.Text)?.any { slotRx.matches(it.text) } == true }
        for (d in listOf("2", "3", "4")) {
            rule.onAllNodesWithText(d)[0].performClick(); rec(900)
            if (rule.onAllNodes(slot).fetchSemanticsNodes().isNotEmpty()) break
        }
        check(rule.onAllNodes(slot).fetchSemanticsNodes().isNotEmpty()) { "no slots shown" }
        rec(800)
        rule.onAllNodes(slot)[1].performScrollTo().performClick(); rec(1200)
        rule.onNodeWithText("احجز ميعاد").performClick(); recUntil("تأكيد الحجز"); rec(1500)
        rule.onAllNodesWithText("تأكيد", substring = true).onLast().performClick()
        recUntil("تم إرسال طلب الحجز"); rec(2500)
        rule.onNodeWithText("تمام").performClick(); rec(1200)
        rule.onAllNodesWithText("مواعيدي").onLast().performClick(); recUntil("بانتظار موافقة"); rec(3000)
    }
    @Test fun e_admin_logout() {
        toSignIn(); signIn("dyba8561@gmail.com"); waitText("لوحة المسؤول"); pump(1500)
        rule.onNodeWithContentDescription("تسجيل الخروج").assertExists(); shot("36-admin-header-with-logout")
        rule.onNodeWithContentDescription("تسجيل الخروج").performClick()
        pump(3000); shot("37a-admin-3s-after-click")
        waitText("أهلاً بيك تاني"); pump(800); shot("37-admin-after-logout")
        check(!has("لوحة المسؤول")) { "admin screen still visible after logout" }
        signIn("dyba8561@gmail.com"); waitText("لوحة المسؤول")
    }
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp-xxhdpi")
class NewPagesLightTest : NewPagesBase("light")

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp-night-xxhdpi")
class NewPagesDarkTest : NewPagesBase("dark")
