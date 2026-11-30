package com.sgu.medicare

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.sgu.medicare.ui.MediCareApp
import com.sgu.medicare.ui.theme.MediCareTheme

/**
 * The single activity of the app. All screens are Compose destinations inside it,
 * so navigation is just state, not a pile of activities.
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val auth: com.sgu.medicare.ui.AuthViewModel = androidx.lifecycle.viewmodel.compose.viewModel()
            MediCareTheme(mode = auth.state.themeMode) {
                // The design is right-to-left everywhere: titles, cards and arrows all start on the right.
                androidx.compose.runtime.CompositionLocalProvider(
                    androidx.compose.ui.platform.LocalLayoutDirection provides androidx.compose.ui.unit.LayoutDirection.Rtl
                ) { MediCareApp(auth = auth) }
            }
        }
    }
}
