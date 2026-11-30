package com.sgu.medicare.data

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import androidx.core.content.ContextCompat
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

data class GeoPoint(val lat: Double, val lon: Double)

/** A doctor with the straight-line distance (km) from the user to the doctor's clinic. */
data class NearDoctor(val doctor: Doctor, val km: Double)

/**
 * "Nearest to you" logic. Privacy: the position is read once, only if the user allowed the
 * permission, kept in memory, and used here to measure distances on the phone.
 * It is never sent to the server and never stored.
 */
object Nearby {
    /** Used by the offline demo build instead of the phone's real position (Alexandria, Sidi Gaber). */
    val DEMO_POINT = GeoPoint(31.2001, 29.9187)

    /** Haversine formula: the distance along the Earth's surface between two lat/lon points. */
    fun distanceKm(a: GeoPoint, b: GeoPoint): Double {
        val r = 6371.0
        val dLat = Math.toRadians(b.lat - a.lat)
        val dLon = Math.toRadians(b.lon - a.lon)
        val h = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(a.lat)) * cos(Math.toRadians(b.lat)) * sin(dLon / 2) * sin(dLon / 2)
        return 2 * r * asin(sqrt(h))
    }

    /** Doctors whose clinic has a position, nearest first. Doctors without a position are left out of this list only. */
    fun rank(here: GeoPoint, clinics: List<Clinic>, doctors: List<Doctor>): List<NearDoctor> {
        val spot = clinics.filter { it.lat != null && it.lon != null }.associate { it.id to GeoPoint(it.lat!!, it.lon!!) }
        return doctors.mapNotNull { d -> spot[d.clinicId]?.let { NearDoctor(d, distanceKm(here, it)) } }.sortedBy { it.km }
    }

    fun hasPermission(context: Context) =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    /** Approximate position from the phone: the last known one, or a fresh fix on Android 11+. Null when there is none. */
    @SuppressLint("MissingPermission")
    suspend fun currentPoint(context: Context): GeoPoint? {
        if (!hasPermission(context)) return null
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val providers = lm.getProviders(true)
        providers.mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }
            .maxByOrNull { it.time }?.let { return GeoPoint(it.latitude, it.longitude) }
        if (Build.VERSION.SDK_INT >= 30 && providers.isNotEmpty()) {
            return suspendCancellableCoroutine { cont ->
                lm.getCurrentLocation(providers.first(), null, context.mainExecutor) { loc: Location? ->
                    if (cont.isActive) cont.resume(loc?.let { GeoPoint(it.latitude, it.longitude) })
                }
            }
        }
        return null
    }
}
