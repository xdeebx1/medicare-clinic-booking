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
@Config(sdk = [34], qualifiers = "w411dp-h891dp-xxhdpi")
class ScreenshotFlowTest {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()
    private val out = "/downloads/shots/light"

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

    @Test fun a_loginRegisterLightDark() {
        pump(1500); shot("01-splash-early")
        toSignIn(); shot("02-login-light")
        dark(); shot("03-login-dark")
        rule.onNodeWithText("سجّل دلوقتي", substring = true).performClick()
        pump(300); shot("04-register-dark")
    }

    @Test fun b_patientFlowDark() {
        toSignIn(); dark()
        // wrong password shows the real server error
        rule.onAllNodes(hasSetTextAction())[0].performTextInput("ahmed@example.com")
        rule.onAllNodes(hasSetTextAction())[1].performTextInput("wrongpass1")
        rule.onNodeWithText("دخول").performClick()
        pump(500); waitExact("دخول"); shot("05-login-wrong-password-dark")
        rule.onAllNodes(hasSetTextAction())[1].performTextClearance()
        rule.onAllNodes(hasSetTextAction())[1].performTextInput("123456")
        rule.onNodeWithText("دخول").performClick()
        waitText("صباح الخير"); waitText("د. "); shot("06-home-dark")
        rule.onAllNodes(hasSetTextAction())[0].performTextInput("zzzz")
        waitText("مفيش نتايج"); shot("07-home-empty-search-dark")
        rule.onAllNodes(hasSetTextAction())[0].performTextClearance()
        rule.onAllNodes(hasSetTextAction())[0].performTextInput("هاني")
        waitText("د. هاني"); pump(500)
        rule.onAllNodesWithText("د. هاني", substring = true)[0].performClick()
        waitText("اختار اليوم والميعاد"); pump(800); shot("08-doctor-dark")
        rule.onAllNodes(hasText("00 م", substring = true))[0].performClick(); pump(300)
        rule.onNodeWithText("احجز ميعاد").performClick(); waitText("تأكيد الحجز"); pump(500); shot("09-confirm-dark")
        rule.onNodeWithText("تأكيد الحجز", useUnmergedTree = false).let { rule.onAllNodesWithText("تأكيد الحجز")[1].performClick() }; waitText("تم الحجز بنجاح"); pump(500); shot("10-success-dark")
    }

    @Test fun c_appointments() {
        toSignIn()
        signIn("ahmed@example.com"); waitText("صباح الخير")
        rule.onNodeWithText("مواعيدي").performClick()
        pump(1500); shot("11-appointments-light")
    }

    @Test fun d_doctorPanel() {
        toSignIn(); signIn("salma@medicare.test")
        pump(3000); waitText("حجز جاي"); pump(500); shot("12-doctor-panel-light")
    }

    @Test fun e_adminPanel() {
        toSignIn(); dark(); signIn("admin@medicare.test")
        pump(3000); waitText("خروج"); pump(2000); shot("13-admin-panel-dark")
    }
}
