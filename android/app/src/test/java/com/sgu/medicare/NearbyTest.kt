package com.sgu.medicare

import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import com.sgu.medicare.data.*
import com.sgu.medicare.ui.HomeUiState
import com.sgu.medicare.ui.NearbyStatus
import com.sgu.medicare.ui.screens.NearbySection
import com.sgu.medicare.ui.theme.MediCareTheme
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Distance maths and the empty states of the "nearest to you" block. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h400dp-xxhdpi")
class NearbyTest {
    @get:Rule val rule = createComposeRule()

    @Test fun distanceAndRanking() {
        val nile = Clinic(1, "عيادة النيل", "", "", null, null, 31.2156, 29.9440)
        val marsa = Clinic(2, "مرسى", "", "", null, null, 31.3543, 27.2373)
        val noPos = Clinic(3, "بدون موقع", "", "", null, null)
        val docs = listOf(
            Doctor(1, "أ", "باطنة", null, 100, 2, "مرسى"),
            Doctor(2, "ب", "أطفال", null, 100, 1, "النيل"),
            Doctor(3, "ج", "جلدية", null, 100, 3, "بدون موقع"),
        )
        val r = Nearby.rank(Nearby.DEMO_POINT, listOf(nile, marsa, noPos), docs)
        assertEquals(listOf(2, 1), r.map { it.doctor.id })      // nearest first, doctor without a position left out
        assertEquals(2.8, r[0].km, 0.4)                          // Sidi Gaber to Smouha, a few km
        assertTrue(r[1].km in 250.0..330.0)                  // Alexandria to Marsa Matruh, about 290 km
        assertEquals(0.0, Nearby.distanceKm(GeoPoint(30.0, 31.0), GeoPoint(30.0, 31.0)), 0.0001)
    }

    private fun shotState(status: NearbyStatus, mode: String, name: String) {
        rule.setContent {
            MediCareTheme(mode) {
                androidx.compose.material3.Surface(color = androidx.compose.material3.MaterialTheme.colorScheme.background) {
                    Column(Modifier.fillMaxWidth()) { NearbySection(HomeUiState(nearbyStatus = status), {}, {}) }
                }
            }
        }
        File("/downloads/shots/nearby").mkdirs()
        rule.onRoot().captureRoboImage("/downloads/shots/nearby/$name.png")
    }
    @Test fun a_denied_light() = shotState(NearbyStatus.Denied, "light", "denied-light")
    @Test fun b_denied_dark() = shotState(NearbyStatus.Denied, "dark", "denied-dark")
    @Test fun c_nofix_light() = shotState(NearbyStatus.NoFix, "light", "nofix-light")
    @Test fun d_ask_dark() = shotState(NearbyStatus.NotAsked, "dark", "ask-dark")
}
