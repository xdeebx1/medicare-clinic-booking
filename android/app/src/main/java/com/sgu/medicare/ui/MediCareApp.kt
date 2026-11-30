package com.sgu.medicare.ui

import androidx.compose.runtime.Composable
import androidx.compose.material3.Scaffold
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.padding
import androidx.navigation.compose.currentBackStackEntryAsState
import com.sgu.medicare.ui.screens.ProfileScreen
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.sgu.medicare.ui.screens.DoctorScreen
import com.sgu.medicare.ui.screens.AppointmentsScreen
import com.sgu.medicare.ui.screens.AdminScreen
import com.sgu.medicare.ui.screens.StaffUseWebScreen
import com.sgu.medicare.ui.screens.HomeScreen
import com.sgu.medicare.ui.screens.LoginScreen
import com.sgu.medicare.ui.screens.RegisterScreen
import com.sgu.medicare.ui.logo.SplashScreen
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue

/**
 * The whole navigation graph. Signed-in state decides which half of the app
 * the user sees; the login/register screens are a small graph of their own.
 */
@Composable
fun MediCareApp(
    auth: AuthViewModel = viewModel(),
    home: HomeViewModel = viewModel(),
) {
    var splash by rememberSaveable { mutableStateOf(true) }
    if (splash) {
        SplashScreen(onDone = { splash = false })
        return
    }
    val state = auth.state

    if (state.signedIn && (state.role == "doctor" || state.role == "secretary")) { com.sgu.medicare.ui.screens.StaffUseWebScreen(auth); return }
        if (state.signedIn && state.role == "admin") { AdminScreen(auth); return }

    if (state.signedIn) {
        val nav = rememberNavController()
        val backStack by nav.currentBackStackEntryAsState()
        val route = backStack?.destination?.route
        Scaffold(
            bottomBar = {
                if (route == "home" || route == "appointments" || route == "profile") {
                    BottomNav(
                        selected = when (route) { "appointments" -> Tab.Appointments; "profile" -> Tab.Profile; else -> Tab.Home },
                        onSelect = { tab ->
                            when (tab) {
                                Tab.Home -> if (route != "home") nav.navigate("home") { popUpTo("home") { inclusive = true } }
                                Tab.Appointments -> if (route != "appointments") nav.navigate("appointments")
                                Tab.Profile -> if (route != "profile") nav.navigate("profile")
                            }
                        },
                    )
                }
            },
        ) { pad ->
            NavHost(navController = nav, startDestination = "home", modifier = Modifier.padding(pad)) {
                composable("home") {
                    HomeScreen(auth = auth, home = home, onOpenDoctor = { id -> nav.navigate("doctor/$id") })
                }
                composable("appointments") { AppointmentsScreen(onBack = { nav.popBackStack() }) }
                composable("profile") { ProfileScreen(auth, onPrescriptions = { nav.navigate("prescriptions") }) }
                composable("prescriptions") { com.sgu.medicare.ui.screens.PrescriptionsScreen(onBack = { nav.popBackStack() }) }
                composable("doctor/{id}") { entry ->
                    val id = entry.arguments?.getString("id")?.toIntOrNull() ?: 0
                    DoctorScreen(doctorId = id, onBack = { nav.popBackStack() })
                }
            }
        }
        return
    }

    if (state.onboarded == false) { com.sgu.medicare.ui.screens.OnboardingScreen(onDone = { auth.finishOnboarding() }); return }

    val nav = rememberNavController()
    NavHost(navController = nav, startDestination = "login") {
        composable("login") {
            LoginScreen(vm = auth, onRegister = { nav.navigate("register") })
        }
        composable("register") {
            RegisterScreen(vm = auth, onBack = { nav.popBackStack() })
        }
    }
}
