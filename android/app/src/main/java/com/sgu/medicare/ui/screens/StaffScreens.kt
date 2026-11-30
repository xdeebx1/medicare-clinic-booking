package com.sgu.medicare.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.data.*
import com.sgu.medicare.ui.AuthViewModel
import com.sgu.medicare.ui.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.ui.Alignment
import com.sgu.medicare.ui.theme.Brand
import com.sgu.medicare.ui.theme.BrandDark
import com.sgu.medicare.ui.theme.Ink2
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** Curved green header shared by the doctor, secretary and admin screens. */
@Composable
fun StaffHeader(title: String, auth: AuthViewModel) {
    Box(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(bottomStart = 36.dp, bottomEnd = 36.dp))
            .background(Brush.verticalGradient(listOf(Brand, BrandDark)))
    ) {
        Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 22.dp, vertical = 18.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title, color = Color.White.copy(alpha = .85f), fontSize = 12.5.sp)
                Text(auth.state.name.ifBlank { "MediCare" }, color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold)
            }
            ThemeToggle(auth)
            Spacer(Modifier.width(10.dp))
            // Logout lives in the header so the admin (who has no profile tab) can always sign out.
            Box(
                Modifier.size(38.dp).clip(androidx.compose.foundation.shape.CircleShape).background(Color.White.copy(alpha = .16f))
                    .clickable { auth.logout() }.semantics { contentDescription = "تسجيل الخروج" },
                contentAlignment = androidx.compose.ui.Alignment.Center,
            ) { Icon(Icons.Filled.Logout, null, tint = Color.White, modifier = Modifier.size(20.dp)) }
        }
    }
}


private fun arDay(s: String) = s.substringAfterLast('-').substringBefore(' ').trimStart('0')
private fun arTime(s: String): String {
    val t = s.substringAfter(' ', "").take(5); if (t.length < 5) return s
    val h = t.substringBefore(':').toInt(); val m = t.substringAfter(':')
    return "${if (h % 12 == 0) 12 else h % 12}:$m ${if (h < 12) "ص" else "م"}"
}
private val months = listOf("يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر")
private fun arMonth(s: String) = months.getOrElse(s.substring(5, 7).toInt() - 1) { "" }

@Composable
private fun Page(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
}

/** Doctors and secretaries work on the web dashboards, not in the app: this is what they see if they sign in here. */
@Composable
fun StaffUseWebScreen(auth: AuthViewModel) {
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        StaffHeader(if (auth.state.role == "secretary") "سكرتارية" else "لوحة الدكتور", auth)
        Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            SectionCard {
                Text("الدخول من موقع العيادة", fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                Text("تطبيق MediCare للمرضى بس. الدكتور والسكرتارية بيشتغلوا من موقع العيادة على الكمبيوتر، وأي حاجة بتتعمل هناك بتوصل للمريض في التطبيق.", color = Ink2, fontSize = 13.5.sp, modifier = Modifier.padding(top = 8.dp))
            }
            Button({ auth.logout() }, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("تسجيل الخروج", fontWeight = FontWeight.ExtraBold) }
        }
    }
}

/** Admin (4 tabs): overview numbers, clinics, doctors, secretaries. */
@Composable
fun AdminScreen(auth: AuthViewModel) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var stats by remember { mutableStateOf<Stats?>(null) }
    var clinics by remember { mutableStateOf<List<Clinic>>(emptyList()) }
    var doctors by remember { mutableStateOf<List<Doctor>>(emptyList()) }
    var staff by remember { mutableStateOf<List<StaffMember>>(emptyList()) }
    var note by remember { mutableStateOf<String?>(null) }
    var people by remember { mutableStateOf<List<AdminUser>>(emptyList()) }
    var allBookings by remember { mutableStateOf<List<Appointment>>(emptyList()) }
    var reload by remember { mutableIntStateOf(0) }
    LaunchedEffect(reload) {
        (Api.call { Api.service.adminUsers(bearer(context)) } as? ApiResult.Ok)?.let { people = it.value }
        (Api.call { Api.service.adminAppointments(bearer(context)) } as? ApiResult.Ok)?.let { allBookings = it.value }
        (Api.call { Api.service.stats(bearer(context)) } as? ApiResult.Ok)?.let { stats = it.value }
        (Api.call { Api.service.clinics() } as? ApiResult.Ok)?.let { clinics = it.value }
        (Api.call { Api.service.doctors() } as? ApiResult.Ok)?.let { doctors = it.value }
        (Api.call { Api.service.staffList(bearer(context)) } as? ApiResult.Ok)?.let { staff = it.value }
    }
    val titles = listOf("نظرة عامة", "المستخدمين", "الحجوزات", "العيادات", "الأطباء", "السكرتارية")
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = { StaffHeader("لوحة المسؤول · ${titles[tab]}", auth) },
        bottomBar = { TabBar(titles, listOf(Icons.Filled.Dashboard, Icons.Filled.Groups, Icons.Filled.EventNote, Icons.Filled.LocalHospital, Icons.Filled.MedicalServices, Icons.Filled.Group), tab) { tab = it; note = null } },
    ) { pad ->
        Box(Modifier.padding(pad)) { Page {
            note?.let { Text(it, color = Brand, fontWeight = FontWeight.Bold, fontSize = 13.sp) }
            when (tab) {
                0 -> stats?.let { s ->
                    listOf(
                        listOf("المرضى" to s.patients, "الأطباء" to s.doctors, "العيادات" to s.clinics),
                        listOf("بانتظار الرد" to s.pending, "حجوزات مؤكدة" to s.booked, "زيارات تمت" to s.completed),
                        listOf("حجوزات ملغية" to s.cancelled, "سكرتارية" to s.secretaries),
                    ).forEach { row ->
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            row.forEach { (label, n) ->
                                Card(Modifier.weight(1f), shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface), elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)) {
                                    Column(Modifier.padding(14.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                                        Text("$n", fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary)
                                        Text(label, color = Ink2, fontSize = 11.5.sp)
                                    }
                                }
                            }
                            if (row.size < 3) repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
                3 -> {
                    var name by remember { mutableStateOf("") }; var address by remember { mutableStateOf("") }; var city by remember { mutableStateOf("") }
                    SectionCard {
                        Text("إضافة عيادة", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
                        Spacer(Modifier.height(10.dp)); FormField("اسم العيادة", name, { name = it })
                        Spacer(Modifier.height(8.dp)); FormField("العنوان", address, { address = it })
                        Spacer(Modifier.height(8.dp)); FormField("المدينة", city, { city = it })
                        Spacer(Modifier.height(12.dp))
                        Button({ scope.launch {
                            when (val r = Api.call { Api.service.addClinic(bearer(context), ClinicBody(name, address, city, null, null)) }) {
                                is ApiResult.Ok -> { note = "تمت إضافة العيادة"; name = ""; address = ""; city = ""; reload++ }
                                is ApiResult.Failed -> note = r.message
                            } } }, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("إضافة العيادة", fontWeight = FontWeight.ExtraBold) }
                    }
                    clinics.forEach { c ->
                        SectionCard { Row(verticalAlignment = Alignment.CenterVertically) {
                            SquarePhoto(clinicPhoto(c.name), 56)
                            Spacer(Modifier.width(12.dp))
                            Column { Text(c.name, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp); Text("${c.city} · ${c.address}", color = Ink2, fontSize = 12.sp) }
                        } }
                    }
                }
                4 -> {
                    var name by remember { mutableStateOf("") }; var email by remember { mutableStateOf("") }; var pass by remember { mutableStateOf("") }
                    var spec by remember { mutableStateOf("") }; var fee by remember { mutableStateOf("") }; var clinic by remember { mutableIntStateOf(0) }
                    SectionCard {
                        Text("إضافة دكتور", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
                        Spacer(Modifier.height(10.dp)); FormField("الاسم", name, { name = it })
                        Spacer(Modifier.height(8.dp)); FormField("الإيميل", email, { email = it }, ltr = true)
                        Spacer(Modifier.height(8.dp)); FormField("كلمة السر (8 حروف على الأقل)", pass, { pass = it }, password = true)
                        Spacer(Modifier.height(8.dp)); FormField("التخصص", spec, { spec = it })
                        Spacer(Modifier.height(8.dp)); FormField("سعر الكشف", fee, { fee = it }, number = true)
                        Spacer(Modifier.height(10.dp)); Text("العيادة", color = Ink2, fontSize = 12.sp)
                        Spacer(Modifier.height(6.dp)); ChipRow(clinics.map { it.name }, clinic, { clinic = it })
                        Spacer(Modifier.height(12.dp))
                        Button({ scope.launch {
                            val c = clinics.getOrNull(clinic); val f = fee.toIntOrNull()
                            if (c == null || f == null) { note = "اختار العيادة واكتب سعر الكشف"; return@launch }
                            when (val r = Api.call { Api.service.addDoctor(bearer(context), NewDoctorBody(name.trim(), email.trim(), pass, null, c.id, spec.trim(), null, f)) }) {
                                is ApiResult.Ok -> { note = "تمت إضافة الدكتور"; name = ""; email = ""; pass = ""; spec = ""; fee = ""; reload++ }
                                is ApiResult.Failed -> note = r.message
                            } } }, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("إضافة الدكتور", fontWeight = FontWeight.ExtraBold) }
                    }
                    doctors.forEach { d ->
                        SectionCard { Row(verticalAlignment = Alignment.CenterVertically) {
                            DoctorAvatar(d.name, 46, 14, d.id); Spacer(Modifier.width(12.dp))
                            Column { Text(doctorTitle(d.name), fontWeight = FontWeight.ExtraBold, fontSize = 14.5.sp); Text("${d.specialty} · ${d.clinicName}", color = Ink2, fontSize = 12.sp) }
                        } }
                    }
                }
                1 -> {
                    var role by remember { mutableIntStateOf(0) }
                    val roles = listOf("الكل", "مرضى", "أطباء", "سكرتارية")
                    ChipRow(roles, role, { role = it })
                    val key = listOf(null, "patient", "doctor", "secretary")[role]
                    Text("آخر دخول لكل حساب. زرار الإيقاف بيمنع الحساب من الدخول فورًا.", color = Ink2, fontSize = 12.sp)
                    people.filter { key == null || it.role == key }.forEach { u ->
                        SectionCard { Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(u.fullName, fontWeight = FontWeight.ExtraBold, fontSize = 14.5.sp)
                                Text("${roleLabel(u.role)} · \u200E${u.email}", color = Ink2, fontSize = 11.5.sp)
                                u.phone?.let { Text("\u200E$it", color = Ink2, fontSize = 11.5.sp) }
                                Text((if (u.role == "patient") "${u.bookings} حجز · " else "") + (u.lastLoginAt?.let { "آخر دخول \u200E${it.take(16)}" } ?: "لسه ما دخلش"), color = Ink2, fontSize = 11.5.sp)
                            }
                            if (u.role != "admin") {
                                if (u.disabled) Pill("موقوف", MaterialTheme.colorScheme.errorContainer, MaterialTheme.colorScheme.error)
                                TextButton({ scope.launch {
                                    when (val r = Api.call { Api.service.setDisabled(bearer(context), u.id, DisabledBody(!u.disabled)) }) {
                                        is ApiResult.Ok -> { note = if (u.disabled) "تم تفعيل الحساب" else "تم إيقاف الحساب"; reload++ }
                                        is ApiResult.Failed -> note = r.message
                                    } } }) { Text(if (u.disabled) "تفعيل" else "إيقاف", color = if (u.disabled) Brand else MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold) }
                            }
                        } }
                    }
                }
                2 -> {
                    Text("كل الحجوزات في كل العيادات (${allBookings.size})", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                    allBookings.take(60).forEach { a ->
                        SectionCard { Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text("${a.patientName.orEmpty()} ← ${doctorTitle(a.doctorName.orEmpty())}", fontWeight = FontWeight.ExtraBold, fontSize = 13.5.sp)
                                Text("${a.clinicName.orEmpty()} · ${arDay(a.startsAt)} ${arMonth(a.startsAt)} · ${arTime(a.startsAt)}", color = Ink2, fontSize = 11.5.sp)
                            }
                            StatusPill(a.status)
                        } }
                    }
                }
                else -> {
                    var name by remember { mutableStateOf("") }; var email by remember { mutableStateOf("") }; var pass by remember { mutableStateOf("") }; var pickDoc by remember { mutableIntStateOf(0) }
                    SectionCard {
                        Text("إضافة سكرتيرة", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
                        Spacer(Modifier.height(10.dp)); FormField("الاسم", name, { name = it })
                        Spacer(Modifier.height(8.dp)); FormField("الإيميل", email, { email = it }, ltr = true)
                        Spacer(Modifier.height(8.dp)); FormField("كلمة السر (8 حروف على الأقل)", pass, { pass = it }, password = true)
                        Spacer(Modifier.height(10.dp)); Text("الدكتور اللي هتشتغل معاه (كل دكتور له سكرتيرة واحدة)", color = Ink2, fontSize = 12.sp)
                        Spacer(Modifier.height(6.dp)); val free = doctors.filter { d -> staff.none { it.doctorId == d.id } }
                        ChipRow(free.map { doctorTitle(it.name) }, pickDoc, { pickDoc = it })
                        Spacer(Modifier.height(12.dp))
                        Button({ scope.launch {
                            val free = doctors.filter { d -> staff.none { it.doctorId == d.id } }
                            val c = free.getOrNull(pickDoc) ?: run { note = "اختار الدكتور"; return@launch }
                            when (val r = Api.call { Api.service.addStaff(bearer(context), NewStaffBody(name.trim(), email.trim(), pass, null, c.id)) }) {
                                is ApiResult.Ok -> { note = "تمت إضافة السكرتيرة"; name = ""; email = ""; pass = ""; reload++ }
                                is ApiResult.Failed -> note = r.message
                            } } }, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("إضافة السكرتيرة", fontWeight = FontWeight.ExtraBold) }
                    }
                    staff.forEach { m -> SectionCard { Text(m.fullName, fontWeight = FontWeight.ExtraBold, fontSize = 14.5.sp); Text("${m.doctorName?.let { doctorTitle(it) } ?: ""} · ${m.clinicName} · \u200E${m.email}", color = Ink2, fontSize = 12.sp) } }
                }
            }
            if (tab != 0) Row {}
        } }
    }
}
