package com.sgu.medicare.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.sgu.medicare.data.Api
import com.sgu.medicare.data.ApiResult
import com.sgu.medicare.data.LoginBody
import com.sgu.medicare.data.RegisterBody
import com.sgu.medicare.data.SessionStore
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

data class AuthUiState(
    val loading: Boolean = false,
    val error: String? = null,
    val signedIn: Boolean = false,
    val name: String = "",
    val role: String = "",
    val checkedStorage: Boolean = false,
    val serverUrl: String = Api.DEFAULT_BASE_URL,
    val themeMode: String = "system",
    val onboarded: Boolean? = null,
)

/**
 * Owns the login state for the whole app. Screens only send events here and
 * read [state]; nothing talks to the network directly.
 */
class AuthViewModel(app: Application) : AndroidViewModel(app) {

    private val store = SessionStore(app)

    var state by mutableStateOf(AuthUiState())
        private set

    init {
        // The server address chosen on this phone is applied before any request is made.
        viewModelScope.launch {
            store.serverUrl.first()?.let { Api.useServer(it) }
            state = state.copy(serverUrl = Api.baseUrl)
        }
        viewModelScope.launch { store.onboarded.collect { o -> state = state.copy(onboarded = o) } }
        viewModelScope.launch {
            store.themeMode.collect { m -> state = state.copy(themeMode = m ?: "system") }
        }
        // Read the saved token once, so a returning user lands on the home screen.
        viewModelScope.launch {
            store.token.collect { token ->
                if (!token.isNullOrBlank()) {
                    store.name.collect { n -> state = state.copy(signedIn = true, name = n ?: "", role = store.role.first() ?: "patient", checkedStorage = true) }
                } else {
                    state = state.copy(signedIn = false, checkedStorage = true)
                }
            }
        }
    }

    /** Saves a new server address (e.g. http://192.168.1.20:3000) and uses it from now on. */
    fun setServer(raw: String) {
        var url = raw.trim()
        if (url.isBlank()) return
        if (!url.startsWith("http")) url = "http://$url"
        viewModelScope.launch {
            store.saveServer(url)
            Api.useServer(url)
            state = state.copy(serverUrl = Api.baseUrl, error = null)
        }
    }

    /** system -> light -> dark -> system. The choice is kept on the device. */
    fun cycleTheme() {
        val next = when (state.themeMode) { "system" -> "light"; "light" -> "dark"; else -> "system" }
        viewModelScope.launch { store.saveTheme(next) }
    }

    /** The user changed their name in the profile: the header greeting follows at once. */
    fun renamed(name: String) { state = state.copy(name = name); viewModelScope.launch { store.saveName(name) } }

    fun finishOnboarding() { state = state.copy(onboarded = true); viewModelScope.launch { store.saveOnboarded() } }

    fun clearError() { state = state.copy(error = null) }

    fun login(email: String, password: String) {
        if (email.isBlank() || password.isBlank()) {
            state = state.copy(error = "اكتب الإيميل وكلمة السر")
            return
        }
        state = state.copy(loading = true, error = null)
        viewModelScope.launch {
            when (val result = Api.call { Api.service.login(LoginBody(email.trim(), password)) }) {
                is ApiResult.Ok -> {
                    val body = result.value
                    val user = body.user
                    if (body.token == null || user == null) {
                        state = state.copy(loading = false, error = "رد غير متوقع من السيرفر")
                    } else {
                        store.save(body.token, user)
                        state = state.copy(loading = false, signedIn = true, name = user.fullName, role = user.role)
                    }
                }
                is ApiResult.Failed -> state = state.copy(loading = false, error = result.message)
            }
        }
    }

    fun register(fullName: String, email: String, phone: String, password: String) {
        if (fullName.isBlank() || email.isBlank() || password.isBlank()) {
            state = state.copy(error = "من فضلك اكمل الاسم والإيميل وكلمة السر")
            return
        }
        if (password.length < 8) {
            state = state.copy(error = "كلمة السر لازم 8 حروف على الأقل")
            return
        }
        state = state.copy(loading = true, error = null)
        viewModelScope.launch {
            when (val result = Api.call {
                Api.service.register(RegisterBody(fullName.trim(), email.trim(), phone.trim().ifBlank { null }, password))
            }) {
                is ApiResult.Ok -> {
                    val body = result.value
                    val user = body.user
                    if (body.token == null || user == null) {
                        state = state.copy(loading = false, error = "رد غير متوقع من السيرفر")
                    } else {
                        store.save(body.token, user)
                        state = state.copy(loading = false, signedIn = true, name = user.fullName, role = user.role)
                    }
                }
                is ApiResult.Failed -> state = state.copy(loading = false, error = result.message)
            }
        }
    }

    fun logout() {
        viewModelScope.launch {
            val token = store.token.first()
            if (!token.isNullOrBlank()) Api.call { Api.service.logout("Bearer $token") }
            store.clear()
            state = AuthUiState(signedIn = false, checkedStorage = true, serverUrl = state.serverUrl, themeMode = state.themeMode, onboarded = state.onboarded)
        }
    }
}
