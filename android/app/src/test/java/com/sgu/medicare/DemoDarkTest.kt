package com.sgu.medicare

import androidx.compose.ui.test.*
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

/**
 * Drives the REAL MainActivity (real navigation, real ViewModels, real Retrofit calls)
 * against the real Node server running on localhost. Only two things are substituted:
 * the Android Keystore (Robolectric has none) and the screen is a Robolectric virtual device.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp-night-xxhdpi")
class DemoDarkTest {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()
    private val out = "/downloads/shots/demo-dark"

    companion object {
        var server: Process? = null
        @BeforeClass @JvmStatic fun up() {
            File("/tmp/shot.db").delete()
            server = ProcessBuilder("node", "server.js").directory(File("/downloads/medicare-app/server"))
                .redirectErrorStream(true).redirectOutput(File("/tmp/server.log"))
                .also { it.environment()["DB_PATH"] = "/tmp/shot.db" }.start()
            Thread.sleep(2500)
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
    private fun shot(name: String) { pump(300); val n = name.replace("-dark", "").replace("-light", ""); File(out).mkdirs(); rule.onRoot().captureRoboImage("$out/$n.png") }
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
    private fun signIn(email: String) {
        rule.onAllNodes(hasSetTextAction())[0].performTextInput(email)
        rule.onAllNodes(hasSetTextAction())[1].performTextInput("123456")
        rule.onNodeWithText("دخول").performClick()
    }
    private fun dark() {}

    @Test fun p_patient() {
        toSignIn(); shot("01-login-demo")
        rule.onNodeWithText("مريض").performClick(); waitText("صباح الخير"); waitText("د. "); shot("02-patient-home")
        rule.onAllNodesWithText("د. سلمى", substring = true)[0].performClick()
        waitText("اختار اليوم والميعاد"); pump(800)
        rule.onAllNodes(hasText("00 م", substring = true))[0].performClick(); pump(300)
        rule.onNodeWithText("احجز ميعاد").performClick(); waitText("تأكيد الحجز"); pump(500)
        rule.onAllNodesWithText("تأكيد الحجز")[1].performClick(); waitText("تم الحجز بنجاح"); pump(500); shot("03-booked")
        rule.onNodeWithText("تمام").performClick(); pump(300)
        rule.onNodeWithContentDescription("رجوع").performClick(); pump(800)
        rule.onNodeWithText("مواعيدي").performClick(); pump(1500); shot("04-my-appointments")
    }
    @Test fun d_doctor() { toSignIn(); rule.onNodeWithText("دكتور").performClick(); pump(3000); waitText("حجز جاي"); pump(500); shot("05-doctor") }
    @Test fun e_admin() { toSignIn(); rule.onNodeWithText("أدمن").performClick(); pump(3000); waitText("خروج"); pump(1500); shot("06-admin") }
    @Test fun g_hours() { toSignIn(); rule.onNodeWithText("دكتور").performClick(); pump(3000); waitText("حجز جاي"); rule.onNodeWithText("مواعيد العمل").performClick(); pump(2500); waitText("حفظ التعديلات"); pump(800); shot("07-availability") }
    @Test fun h_dialogs() {
        toSignIn()
        rule.onNodeWithText("نسيت كلمة السر؟").performClick(); pump(600); shot("08-forgot-sheet")
        rule.onNodeWithText("تمام").performClick(); pump(400)
        rule.onNodeWithContentDescription("عنوان السيرفر").performClick(); pump(600); shot("09-server-sheet")
        rule.onNodeWithText("إلغاء").performClick(); pump(400)
        rule.onNodeWithText("مريض").performClick(); waitText("صباح الخير"); pump(800)
        rule.onNodeWithText("حسابي").performClick(); pump(800); shot("10-profile-sheet")
    }
    @Test fun i_nearby() {
        toSignIn(); rule.onNodeWithText("مريض").performClick(); waitText("صباح الخير"); pump(800)
        rule.onNodeWithText("اسمح بالموقع").assertExists()
        rule.runOnIdle { }
        shot("11-nearby-ask")
        org.robolectric.Shadows.shadowOf(androidx.test.core.app.ApplicationProvider.getApplicationContext<android.app.Application>()).grantPermissions(android.Manifest.permission.ACCESS_COARSE_LOCATION)
        rule.onNodeWithText("اسمح بالموقع").performClick(); pump(2500); waitText("كم"); pump(500); shot("12-nearby-ready")
    }
    @Test fun j_home() { toSignIn(); rule.onNodeWithText("مريض").performClick(); waitText("صباح الخير"); pump(1000); shot("13-home-icons") }
    @Test fun f_sheets() {
        toSignIn(); rule.onNodeWithText("مريض").performClick(); waitText("صباح الخير"); pump(500)
        rule.onNodeWithText("مواعيدي").performClick(); pump(1500)
        rule.onAllNodesWithText("إلغاء الحجز")[0].performClick(); pump(600); shot("07-cancel-sheet")
        rule.onNodeWithText("رجوع").performClick(); pump(400)
        rule.onNodeWithText("السابقة").performClick(); pump(600)
        rule.onNodeWithText("قيّم الزيارة").performClick(); pump(600); shot("08-review-sheet")
    }
}
