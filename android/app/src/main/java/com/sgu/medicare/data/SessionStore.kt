package com.sgu.medicare.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.sessionDataStore: DataStore<Preferences> by preferencesDataStore(name = "session")

/**
 * Keeps the login token on the device so the user stays signed in after
 * closing the app. DataStore writes to disk asynchronously and is safe
 * against crashes mid-write (unlike SharedPreferences).
 */
class SessionStore(private val context: Context) {

    private object Keys {
        val TOKEN = stringPreferencesKey("token")
        val NAME = stringPreferencesKey("name")
        val EMAIL = stringPreferencesKey("email")
        val ROLE = stringPreferencesKey("role")
        val SERVER = stringPreferencesKey("server_url")
        val THEME = stringPreferencesKey("theme_mode")
        val ONBOARDED = stringPreferencesKey("onboarded")
    }

    val token: Flow<String?> = context.sessionDataStore.data.map { prefs -> prefs[Keys.TOKEN]?.let { TokenCipher.decrypt(it) } }
    val name: Flow<String?> = context.sessionDataStore.data.map { it[Keys.NAME] }
    val role: Flow<String?> = context.sessionDataStore.data.map { it[Keys.ROLE] }
    val serverUrl: Flow<String?> = context.sessionDataStore.data.map { it[Keys.SERVER] }

    suspend fun save(token: String, user: User) {
        context.sessionDataStore.edit {
            it[Keys.TOKEN] = TokenCipher.encrypt(token)
            it[Keys.NAME] = user.fullName
            it[Keys.EMAIL] = user.email
            it[Keys.ROLE] = user.role
        }
    }

    val onboarded: Flow<Boolean> = context.sessionDataStore.data.map { it[Keys.ONBOARDED] == "1" }
    suspend fun saveOnboarded() { context.sessionDataStore.edit { it[Keys.ONBOARDED] = "1" } }

    val themeMode: Flow<String?> = context.sessionDataStore.data.map { it[Keys.THEME] }

    suspend fun saveTheme(mode: String) {
        context.sessionDataStore.edit { it[Keys.THEME] = mode }
    }

    suspend fun saveName(name: String) { context.sessionDataStore.edit { it[Keys.NAME] = name } }

    suspend fun saveServer(url: String) {
        context.sessionDataStore.edit { it[Keys.SERVER] = url }
    }

    suspend fun clear() {
        // logging out keeps device settings (server address, theme)
        context.sessionDataStore.edit {
            it.remove(Keys.TOKEN); it.remove(Keys.NAME); it.remove(Keys.EMAIL); it.remove(Keys.ROLE)
        }
    }
}
