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
    @SerializedName("has_photo") val hasPhoto: Boolean = false,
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
    val capacity: Int = 1,
    @SerializedName("discount_percent") val discountPercent: Int = 0,
    @SerializedName("final_fee") val finalFee: Int? = null,
    val services: List<ServiceItem>? = null,
    @SerializedName("clinic_address") val clinicAddress: String? = null,
    @SerializedName("clinic_phone") val clinicPhone: String? = null,
    @SerializedName("user_id") val userId: Int? = null,
    @SerializedName("has_photo") val hasPhoto: Boolean = false,
) {
    /** What the patient actually pays for the consultation after the doctor's offer. */
    val payable: Int get() = finalFee ?: fee
}

/** One extra thing a doctor offers (ECG, ultrasound...) with its price and optional discount. */
data class ServiceItem(
    val name: String,
    val price: Int,
    @SerializedName("discount_percent") val discountPercent: Int = 0,
    @SerializedName("final_price") val finalPrice: Int? = null,
)

data class Slot(
    @SerializedName("starts_at") val startsAt: String,
    @SerializedName("ends_at") val endsAt: String,
    val available: Boolean,
    val remaining: Int = 1,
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
    @SerializedName("arrived_at") val arrivedAt: String? = null,
    @SerializedName("doctor_id") val doctorId: Int? = null,
)

/** One line of a prescription. */
data class Medicine(
    val medicine: String,
    val dose: String? = null,
    @SerializedName("times_per_day") val timesPerDay: Int,
    @SerializedName("duration_days") val durationDays: Int,
)
/** The private medical record of one visit: the treating doctor and that patient are the only readers. */
data class Visit(
    @SerializedName("appointment_id") val appointmentId: Int,
    @SerializedName("starts_at") val startsAt: String,
    val status: String?,
    @SerializedName("doctor_name") val doctorName: String?,
    val specialty: String?,
    @SerializedName("clinic_name") val clinicName: String?,
    @SerializedName("patient_name") val patientName: String?,
    @SerializedName("visit_status") val visitStatus: String?,
    val complaint: String? = null, val diagnosis: String? = null, val notes: String? = null, val tests: String? = null,
    @SerializedName("followup_date") val followupDate: String? = null,
    val medicines: List<Medicine> = emptyList(),
)
data class Notice(val id: Int, val text: String, @SerializedName("is_read") val isRead: Boolean, @SerializedName("created_at") val createdAt: String? = null)

data class Review(
    val rating: Int,
    val comment: String?,
    @SerializedName("patient_name") val patientName: String?,
)

data class ReviewList(val average: Double?, val count: Int, val reviews: List<Review>)

data class Stats(val patients: Int, val doctors: Int, val clinics: Int, val booked: Int, val completed: Int, val cancelled: Int, val secretaries: Int = 0, val pending: Int = 0)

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

data class UpdateMeBody(@SerializedName("full_name") val fullName: String, val phone: String?)
data class PhotoBody(@SerializedName("image_base64") val imageBase64: String)
data class ProfileBody(val bio: String?, val fee: Int, @SerializedName("discount_percent") val discountPercent: Int)
data class ServicesBody(val services: List<ServiceItem>)
data class ServicesResult(val services: List<ServiceItem>)
data class CapacityBody(val capacity: Int)
data class NewDoctorBody(
    @SerializedName("full_name") val fullName: String,
    val email: String,
    val password: String,
    val phone: String?,
    @SerializedName("clinic_id") val clinicId: Int,
    val specialty: String,
    val bio: String?,
    val fee: Int,
)
/** A row of the admin's "everyone" list: any account with its last sign-in and how many bookings it made. */
data class AdminUser(
    val id: Int,
    @SerializedName("full_name") val fullName: String,
    val email: String,
    val phone: String?,
    val role: String,
    val disabled: Boolean,
    @SerializedName("last_login_at") val lastLoginAt: String?,
    @SerializedName("created_at") val createdAt: String?,
    val bookings: Int = 0,
)
data class DisabledBody(val disabled: Boolean)
data class NewStaffBody(
    @SerializedName("full_name") val fullName: String,
    val email: String,
    val password: String,
    val phone: String?,
    @SerializedName("doctor_id") val doctorId: Int,
)
data class StaffMember(
    val id: Int,
    @SerializedName("full_name") val fullName: String,
    val email: String,
    val phone: String? = null,
    @SerializedName("clinic_id") val clinicId: Int,
    @SerializedName("clinic_name") val clinicName: String,
    @SerializedName("doctor_id") val doctorId: Int? = null,
    @SerializedName("doctor_name") val doctorName: String? = null,
)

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

    @retrofit2.http.PUT("api/me")
    suspend fun updateMe(@Header("Authorization") bearer: String, @Body body: UpdateMeBody): User

    @retrofit2.http.PUT("api/me/photo")
    suspend fun uploadPhoto(@Header("Authorization") bearer: String, @Body body: PhotoBody): Ok

    @retrofit2.http.DELETE("api/me/photo")
    suspend fun removePhoto(@Header("Authorization") bearer: String): Ok

    @GET("api/users/{id}/photo")
    suspend fun photo(@Header("Authorization") bearer: String, @Path("id") userId: Int): okhttp3.ResponseBody

    @GET("api/doctors/{id}/photo")
    suspend fun doctorPhoto(@Header("Authorization") bearer: String, @Path("id") doctorId: Int): okhttp3.ResponseBody

    @GET("api/doctors/{id}")
    suspend fun doctor(@Path("id") doctorId: Int): Doctor

    @retrofit2.http.PATCH("api/appointments/{id}/confirm")
    suspend fun confirm(@Header("Authorization") bearer: String, @Path("id") id: Int): Appointment

    @retrofit2.http.PATCH("api/appointments/{id}/reject")
    suspend fun reject(@Header("Authorization") bearer: String, @Path("id") id: Int): Appointment

    @retrofit2.http.PATCH("api/appointments/{id}/approve-cancel")
    suspend fun approveCancel(@Header("Authorization") bearer: String, @Path("id") id: Int): Appointment

    @retrofit2.http.PATCH("api/appointments/{id}/decline-cancel")
    suspend fun declineCancel(@Header("Authorization") bearer: String, @Path("id") id: Int): Appointment

    @GET("api/doctor/me")
    suspend fun doctorMe(@Header("Authorization") bearer: String, @Query("doctor_id") doctorId: Int? = null): Doctor

    @retrofit2.http.PUT("api/doctor/profile")
    suspend fun saveProfile(@Header("Authorization") bearer: String, @Body body: ProfileBody, @Query("doctor_id") doctorId: Int? = null): Doctor

    @retrofit2.http.PUT("api/doctor/services")
    suspend fun saveServices(@Header("Authorization") bearer: String, @Body body: ServicesBody, @Query("doctor_id") doctorId: Int? = null): ServicesResult

    @GET("api/staff/doctors")
    suspend fun staffDoctors(@Header("Authorization") bearer: String): List<Doctor>

    @retrofit2.http.PUT("api/staff/doctors/{id}/capacity")
    suspend fun setCapacity(@Header("Authorization") bearer: String, @Path("id") doctorId: Int, @Body body: CapacityBody): Ok

    @POST("api/admin/doctors")
    suspend fun addDoctor(@Header("Authorization") bearer: String, @Body body: NewDoctorBody): Doctor

    @POST("api/admin/staff")
    suspend fun addStaff(@Header("Authorization") bearer: String, @Body body: NewStaffBody): StaffMember

    @GET("api/admin/staff")
    suspend fun staffList(@Header("Authorization") bearer: String): List<StaffMember>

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

    @retrofit2.http.PATCH("api/appointments/{id}/arrive")
    suspend fun arrive(@Header("Authorization") bearer: String, @Path("id") id: Int): Appointment

    @GET("api/prescriptions")
    suspend fun prescriptions(@Header("Authorization") bearer: String): List<Visit>

    @GET("api/notifications")
    suspend fun notices(@Header("Authorization") bearer: String): List<Notice>

    @POST("api/notifications/read")
    suspend fun readNotices(@Header("Authorization") bearer: String): Ok

    @retrofit2.http.PATCH("api/appointments/{id}/complete")
    suspend fun complete(@Header("Authorization") bearer: String, @Path("id") id: Int): Appointment

    @GET("api/admin/stats")
    suspend fun stats(@Header("Authorization") bearer: String): Stats

    @POST("api/admin/clinics")
    suspend fun addClinic(@Header("Authorization") bearer: String, @Body body: ClinicBody): Clinic

    @GET("api/doctor/availability")
    suspend fun myHours(@Header("Authorization") bearer: String, @Query("doctor_id") doctorId: Int? = null): List<DayHours>

    @retrofit2.http.PUT("api/doctor/availability")
    suspend fun saveHours(@Header("Authorization") bearer: String, @Body body: HoursBody, @Query("doctor_id") doctorId: Int? = null): Ok

    @GET("api/admin/users")
    suspend fun adminUsers(@Header("Authorization") bearer: String, @Query("role") role: String? = null): List<AdminUser>

    @retrofit2.http.PATCH("api/admin/users/{id}/disabled")
    suspend fun setDisabled(@Header("Authorization") bearer: String, @Path("id") id: Int, @Body body: DisabledBody): Ok

    @GET("api/admin/appointments")
    suspend fun adminAppointments(@Header("Authorization") bearer: String): List<Appointment>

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
        // Show the real cause (timeout, refused, cleartext blocked, bad JSON...) so a connection problem can be diagnosed.
        ApiResult.Failed("مش قادر أوصل للسيرفر. تأكد إنه شغال على نفس الشبكة.\n\u200E[${describe(e)}]\n\u200Eالعنوان المستخدم: $currentUrl")
    }

    /** Short, English description of an exception: its class and the first part of its message. */
    fun describe(e: Throwable): String = "${e.javaClass.simpleName}: ${(e.message ?: "no message").take(90)}"

    /**
     * Connection test used by the server-address sheet: one plain GET of /api/clinics on [url].
     * Returns a short result line instead of throwing, so the user sees exactly what happened.
     */
    suspend fun probe(url: String): String = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        val base = (if (url.startsWith("http")) url else "http://$url").trimEnd('/')
        try {
            val req = okhttp3.Request.Builder().url("$base/api/clinics").build()
            client.newCall(req).execute().use { r -> if (r.isSuccessful) "تمام: السيرفر رد (HTTP ${r.code})" else "السيرفر رد بخطأ (HTTP ${r.code})" }
        } catch (e: Exception) {
            "فشل: ${describe(e)}"
        }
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
        message.contains("already have a booking") -> "عندك حجز تاني في نفس الميعاد"
        message.contains("Only the doctor or the clinic secretary") -> "التأكيد للدكتور أو سكرتارية العيادة بس"
        message.contains("Clinic staff only") -> "للسكرتارية فقط"
        message.contains("Doctors only") -> "للأطباء فقط"
        message.contains("belongs to someone else") -> "الحجز ده مش بتاعك"
        message.contains("pictures are") || message.contains("JPEG or PNG") -> "الصورة لازم تكون JPEG أو PNG"
        message.contains("too large") -> "الصورة كبيرة، اختار صورة أصغر"
        message.contains("This email is already") -> "الإيميل ده متسجل قبل كده"
        message.contains("Password must be") -> "كلمة السر لازم 8 حروف على الأقل"
        message.contains("clinic_id") -> "اختار العيادة"
        message.contains("phone looks invalid") -> "رقم الموبايل مش صحيح"
        message.contains("required") -> "من فضلك اكمل كل الخانات"
        else -> message
    }
}
