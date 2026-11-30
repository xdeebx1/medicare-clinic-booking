package com.sgu.medicare

import android.app.Application
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.core.app.ApplicationProvider
import com.sgu.medicare.data.Api
import com.sgu.medicare.ui.AuthViewModel
import com.sgu.medicare.ui.HomeViewModel
import com.sgu.medicare.ui.screens.HomeScreen
import com.sgu.medicare.ui.theme.MediCareTheme
import org.junit.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Regression test for the WSA bug: the home screen kept showing the error from the FIRST request
 * (sent to the default 10.0.2.2 at app start) even after the user saved a working server address.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp-xxhdpi")
class ServerChangeTest {
    @get:Rule val rule = createComposeRule()

    companion object {
        var server: Process? = null
        @BeforeClass @JvmStatic fun up() {
            File("/tmp/sc.db").delete()
            server = ProcessBuilder("node", "server.js").directory(File("/downloads/medicare-app/server"))
                .redirectErrorStream(true).redirectOutput(File("/tmp/sc-server.log"))
                .also { it.environment()["DB_PATH"] = "/tmp/sc.db"; it.environment()["PORT"] = "3106" }.start()
            Thread.sleep(2500)
        }
        @AfterClass @JvmStatic fun down() { server?.destroy() }
    }

    @Test fun savingAServerAddressReloadsTheHomeScreen() {
        Api.useServer("http://127.0.0.1:1/")            // like the default 10.0.2.2: nothing answers
        val app = ApplicationProvider.getApplicationContext<Application>()
        val auth = AuthViewModel(app)
        val home = HomeViewModel(app)                    // created at app start, as in MediCareApp
        rule.setContent { MediCareTheme("light") { HomeScreen(auth, home, {}) } }
        println("STEP1 wait error")
        rule.waitUntil(15000) { rule.onAllNodesWithText("مش قادر", substring = true).fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithText("127.0.0.1", substring = true).assertExists()   // the error names the address that was really used

        println("STEP2 error shown")
        auth.setServer("http://127.0.0.1:3106")          // what the server sheet's save button calls
        rule.waitUntil(15000) { rule.onAllNodesWithText("د. ", substring = true).fetchSemanticsNodes().isNotEmpty() }
        rule.onAllNodesWithText("مش قادر", substring = true).assertCountEquals(0)
    }
}
