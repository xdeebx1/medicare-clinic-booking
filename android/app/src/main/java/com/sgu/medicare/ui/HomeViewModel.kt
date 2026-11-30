package com.sgu.medicare.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.sgu.medicare.data.Api
import com.sgu.medicare.data.ApiResult
import com.sgu.medicare.data.Clinic
import com.sgu.medicare.data.Doctor
import com.sgu.medicare.data.GeoPoint
import com.sgu.medicare.data.Nearby
import kotlinx.coroutines.launch

/** Where the "nearest to you" feature stands. */
enum class NearbyStatus { NotAsked, Locating, Ready, Denied, NoFix }

data class HomeUiState(
    val nearbyStatus: NearbyStatus = NearbyStatus.NotAsked,
    val here: GeoPoint? = null,
    val loading: Boolean = false,
    val error: String? = null,
    val query: String = "",
    val clinics: List<Clinic> = emptyList(),
    val doctors: List<Doctor> = emptyList(),
)

/**
 * Loads the two lists the home screen shows: clinics and doctors.
 * The search box hits the same endpoints with ?q=, so the filtering happens
 * in SQL on the server, not by throwing away rows in the app.
 */
class HomeViewModel(app: Application) : AndroidViewModel(app) {

    var state by mutableStateOf(HomeUiState())
        private set

    // The first load is started by HomeScreen once the saved server address is known (see HomeScreen).
    private var loadJob: kotlinx.coroutines.Job? = null

    /** The user answered the permission prompt (or already had allowed it). */
    fun onPermission(granted: Boolean) {
        if (!granted) { state = state.copy(nearbyStatus = NearbyStatus.Denied, here = null); return }
        state = state.copy(nearbyStatus = NearbyStatus.Locating)
        viewModelScope.launch {
            // The demo build has no real server or GPS: it uses a fixed point in Alexandria.
            val point = if (com.sgu.medicare.BuildConfig.DEMO) Nearby.DEMO_POINT else Nearby.currentPoint(getApplication())
            state = if (point == null) state.copy(nearbyStatus = NearbyStatus.NoFix) else state.copy(nearbyStatus = NearbyStatus.Ready, here = point)
        }
    }

    fun onQueryChange(text: String) {
        state = state.copy(query = text)
        refresh(text)
    }

    fun refresh(query: String = state.query) {
        state = state.copy(loading = true, error = null)
        // A newer request replaces the older one, so a slow failure from the OLD address can never overwrite a good result.
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            val clinics = Api.call { Api.service.clinics(query.ifBlank { null }) }
            val doctors = Api.call { Api.service.doctors(query.ifBlank { null }) }
            state = when {
                clinics is ApiResult.Failed -> state.copy(loading = false, error = clinics.message)
                doctors is ApiResult.Failed -> state.copy(loading = false, error = doctors.message)
                else -> state.copy(
                    loading = false,
                    clinics = (clinics as ApiResult.Ok).value,
                    doctors = (doctors as ApiResult.Ok).value,
                )
            }
        }
    }
}
