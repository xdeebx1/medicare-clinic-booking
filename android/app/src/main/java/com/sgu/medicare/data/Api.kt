package com.sgu.medicare.data

import com.google.gson.Gson
import com.google.gson.annotations.SerializedName
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.HttpException
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import java.util.concurrent.TimeUnit

// ---------------------------------------------------------------- models
// Field names match the JSON the Node server returns (see docs/api.md).

data class User(
    val id: Int,
    @SerializedName("full_name") val fullName: String,
    val email: String,
    val phone: String?,
    val role: String,
)

data class AuthResponse(val token: String?, val user: User?)
data class ErrorResponse(val error: String?)

data class LoginBody(val email: String, val password: String)
data class RegisterBody(
    @SerializedName("full_name") val fullName: String,
    val email: String,
    val phone: String?,
    val password: String,
)

data class Clinic(
    val id: Int,
    val name: String,
    val address: String,
    val city: String,
    val phone: String?,
    val description: String?,
    val lat: Double? = null,
    val lon: Double? = null,
)

data class Doctor(
    val id: Int,
    val name: String,
    val specialty: String,
    val bio: String?,
    val fee: Int,
    @SerializedName("clinic_id") val clinicId: Int,
    @SerializedName("clinic_name") val clinicName: String,
    val rating: Double? = null,
    @SerializedName("reviews_count") val reviewsCount: Int = 0,
)

data class Slot(
    @SerializedName("starts_at") val startsAt: String,
    @SerializedName("ends_at") val endsAt: String,
    val available: Boolean,
)

data class SlotDay(
    @SerializedName("doctor_id") val doctorId: Int,
    val date: String,
    val slots: List<Slot>,
)

data class BookBody(
    @SerializedName("doctor_id") val doctorId: Int,
    @SerializedName("starts_at") val startsAt: String,
    val reason: String?,
)

data class Appointment(
    val id: Int,
    @SerializedName("starts_at") val startsAt: String,
    @SerializedName("doctor_name") val doctorName: String?,
    @SerializedName("clinic_name") val clinicName: String?,
    val status: String?,
    val specialty: String? = null,
    val address: String? = null,
    val reason: String? = null,
    @SerializedName("patient_name") val patientName: String? = null,
    @SerializedName("patient_phone") val patientPhone: String? = null,
)

data class Review(
    val rating: Int,
    val comment: String?,
    @SerializedName("patient_name") val patientName: String?,
)

data class ReviewList(val average: Double?, val count: Int, val reviews: List<Review>)

data class Stats(val patients: Int, val doctors: Int, val clinics: Int, val booked: Int, val completed: Int, val cancelled: Int)

data class ClinicBody(val name: String, val address: String, val city: String, val phone: String?, val description: String?)
data class DayHours(
    val weekday: Int,
    val enabled: Boolean,
    @SerializedName("start_time") val startTime: String = "09:00",
    @SerializedName("end_time") val endTime: String = "13:00",
    @SerializedName("slot_minutes") val slotMinutes: Int = 30,
)
data class HoursBody(val days: List<DayHours>)
data class ReviewBody(val rating: Int, val comment: String?)
data class Ok(val ok: Boolean? = null)

// ---------------------------------------------------------------- api
interface MediCareApi {
    @POST("api/auth/login")
    suspend fun login(@Body body: LoginBody): AuthResponse

    @POST("api/auth/register")
    suspend fun register(@Body body: RegisterBody): AuthResponse

    @POST("api/auth/logout")
    suspend fun logout(@Header("Authorization") bearer: String)

    @GET("api/me")
    suspend fun me(@Header("Authorization") bearer: String): User

    @GET("api/clinics")
    suspend fun clinics(@Query("q") query: String? = null): List<Clinic>

    @GET("api/clinics/{id}/doctors")
    suspend fun clinicDoctors(@Path("id") clinicId: Int): List<Doctor>

    @GET("api/doctors")
    suspend fun doctors(@Query("q") query: String? = null, @Query("specialty") specialty: String? = null): List<Doctor>

    @GET("api/appointments")
    suspend fun myAppointments(@Header("Authorization") bearer: String): List<Appointment>

    @retrofit2.http.PATCH("api/appointments/{id}/cancel")
    suspend fun cancel(@Header("Authorization") bearer: String, @Path("id") id: Int): Appointment

    @retrofit2.http.PATCH("api/appointments/{id}/complete")
    suspend fun complete(@Header("Authorization") bearer: String, @Path("id") id: Int): Appointment

    @GET("api/admin/stats")
    suspend fun stats(@Header("Authorization") bearer: String): Stats

    @POST("api/admin/clinics")
    suspend fun addClinic(@Header("Authorization") bearer: String, @Body body: ClinicBody): Clinic

    @GET("api/doctor/availability")
    suspend fun myHours(@Header("Authorization") bearer: String): List<DayHours>

    @retrofit2.http.PUT("api/doctor/availability")
    suspend fun saveHours(@Header("Authorization") bearer: String, @Body body: HoursBody): Ok

    @POST("api/appointments/{id}/review")
    suspend fun review(@Header("Authorization") bearer: String, @Path("id") id: Int, @Body body: ReviewBody): Ok

    @POST("api/appointments")
    suspend fun book(@Header("Authorization") bearer: String, @Body body: BookBody): Appointment

    @GET("api/doctors/{id}/reviews")
    suspend fun reviews(@Path("id") doctorId: Int): ReviewList

    @GET("api/doctors/{id}/slots")
    suspend fun slots(@Path("id") doctorId: Int, @Query("date") date: String): SlotDay
}

/** What a screen gets back: either the value or a message ready to show in Arabic. */
sealed interface ApiResult<out T> {
    data class Ok<T>(val value: T) : ApiResult<T>
    data class Failed(val message: String) : ApiResult<Nothing>
}

object Api {
    // 10.0.2.2 is the host machine's localhost as seen from the Android emulator.
    // On a real phone this is changed in the app (login screen -> server icon),
    // and the new value is kept on the device.
    val DEFAULT_BASE_URL: String = com.sgu.medicare.BuildConfig.API_URL

    @Volatile
    private var currentUrl: String = DEFAULT_BASE_URL

    private var cached: Pair<String, MediCareApi>? = null

    private val gson = Gson()

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .addInterceptor(HttpLoggingInterceptor().apply { level = HttpLoggingInterceptor.Level.BASIC })
        .build()

    /** Point the app at another server (a real phone needs the computer's LAN IP). */
    fun useServer(url: String) {
        val clean = if (url.endsWith("/")) url else "$url/"
        currentUrl = clean
    }

    val baseUrl: String get() = currentUrl

    val service: MediCareApi
        get() {
            if (com.sgu.medicare.BuildConfig.DEMO) return DemoApi
            val hit = cached
            if (hit != null && hit.first == currentUrl) return hit.second
            val api = Retrofit.Builder()
                .baseUrl(currentUrl)
                .client(client)
                .addConverterFactory(GsonConverterFactory.create(gson))
                .build()
                .create(MediCareApi::class.java)
            cached = currentUrl to api
            return api
        }

    /**
     * Runs one call and turns every failure into an Arabic message.
     * The server sends {"error": "..."} on 4xx, so we read that instead of
     * showing a generic "something went wrong".
     */
    suspend fun <T> call(block: suspend () -> T): ApiResult<T> = try {
        ApiResult.Ok(block())
    } catch (e: HttpException) {
        val raw = e.response()?.errorBody()?.string()
        val serverMessage = runCatching { gson.fromJson(raw, ErrorResponse::class.java)?.error }.getOrNull()
        ApiResult.Failed(translate(serverMessage) ?: "حصل خطأ غير متوقع (${e.code()})")
    } catch (e: Exception) {
        ApiResult.Failed("مش قادر أوصل للسيرفر. تأكد إنه شغال على نفس الشبكة.")
    }

    /** Server messages are English; the app speaks Arabic. */
    private fun translate(message: String?): String? = when {
        message == null -> null
        message.contains("Wrong email or password") -> "الإيميل أو كلمة السر غلط"
        message.contains("already registered") -> "الإيميل ده متسجل قبل كده"
        message.contains("at least 8") -> "كلمة السر لازم 8 حروف على الأقل"
        message.contains("Too many attempts") -> "محاولات كتير غلط. استنى كام دقيقة وجرّب تاني"
        message.contains("valid email") -> "اكتب إيميل صحيح"
        message.contains("just booked") -> "الميعاد ده اتحجز لتو، اختار وقت تاني"
        message.contains("in the past") -> "مينفعش تحجز وقت عدّى"
        message.contains("working hours") -> "الوقت ده خارج مواعيد الدكتور"
        message.contains("Only patients") -> "الحجز متاح لحسابات المرضى بس"
        message.contains("treating doctor") -> "الزيارة دي مش بتاعتك"
        message.contains("Admins only") -> "للمسؤول فقط"
        message.contains("already reviewed") -> "قيّمت الزيارة دي قبل كده"
        message.contains("after it is completed") -> "التقييم بيتفتح بعد ما الزيارة تخلص"
        message.contains("already cancelled") -> "الحجز ده اتلغى قبل كده"
        message.contains("required") -> "من فضلك اكمل كل الخانات"
        else -> message
    }
}
