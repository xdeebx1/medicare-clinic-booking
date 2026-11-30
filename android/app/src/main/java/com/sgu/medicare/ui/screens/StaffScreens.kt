package com.sgu.medicare.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.data.*
import com.sgu.medicare.ui.AuthViewModel
import com.sgu.medicare.ui.Pill
import com.sgu.medicare.ui.theme.Brand
import com.sgu.medicare.ui.theme.BrandDark
import com.sgu.medicare.ui.theme.Ink2
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** Curved green header shared by the doctor and admin screens. */
@Composable
private fun StaffHeader(title: String, auth: AuthViewModel) {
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
            Spacer(Modifier.width(8.dp))
            Text("خروج", color = Color.White, fontSize = 12.5.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(20.dp)).background(Color.White.copy(alpha = .16f)).clickable { auth.logout() }.padding(horizontal = 14.dp, vertical = 9.dp))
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

/**
 * Doctor dashboard: every visit booked with this doctor, newest first.
 * "Done" marks a visit completed, which is what unlocks the patient's review.
 */
@Composable
fun DoctorDashboardScreen(auth: AuthViewModel) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<Appointment>>(emptyList()) }
    var message by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    suspend fun token() = "Bearer " + SessionStore(context).token.first().orEmpty()

    LaunchedEffect(reload) {
        when (val r = Api.call { Api.service.myAppointments(token()) }) {
            is ApiResult.Ok -> items = r.value
            is ApiResult.Failed -> message = r.message
        }
    }

    var showHours by remember { mutableStateOf(false) }
    if (showHours) { AvailabilityScreen(onBack = { showHours = false }); return }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        StaffHeader("لوحة الدكتور", auth)
        OutlinedButton(onClick = { showHours = true }, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().padding(20.dp, 14.dp, 20.dp, 0.dp)) {
            Text("مواعيد العمل", color = Brand, fontWeight = FontWeight.Bold)
        }
        val booked = items.count { it.status == "booked" }
        Text("عندك $booked حجز جاي", fontWeight = FontWeight.Bold, fontSize = 15.sp, color = MaterialTheme.colorScheme.onBackground, modifier = Modifier.padding(20.dp, 16.dp, 20.dp, 0.dp))
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary, fontSize = 13.sp, modifier = Modifier.padding(20.dp, 6.dp)) }
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(items, key = { it.id }) { a ->
                Card(
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                ) {
                    Column(Modifier.padding(16.dp).fillMaxWidth()) {
                        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                            Column(
                                Modifier.clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.primaryContainer).padding(horizontal = 14.dp, vertical = 8.dp),
                                horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally,
                            ) {
                                Text(arDay(a.startsAt), fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = Brand)
                                Text(arMonth(a.startsAt), fontSize = 11.sp, color = Brand)
                            }
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(a.patientName.orEmpty(), fontWeight = FontWeight.ExtraBold, fontSize = 15.5.sp, color = MaterialTheme.colorScheme.onSurface)
                                Text(arTime(a.startsAt), fontSize = 12.5.sp, color = Ink2)
                                a.patientPhone?.let { Text("\u200E" + it, color = Ink2, fontSize = 12.sp) }
                            }
                            Pill(
                                when (a.status) { "booked" -> "محجوز"; "cancelled" -> "ملغي"; else -> "تمت" },
                                if (a.status == "cancelled") MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.primaryContainer,
                                if (a.status == "cancelled") MaterialTheme.colorScheme.error else Brand,
                            )
                        }
                        a.reason?.takeIf { it.isNotBlank() }?.let { Text("السبب: $it", color = Ink2, fontSize = 12.5.sp, modifier = Modifier.padding(top = 10.dp)) }
                        if (a.status == "booked") {
                            Row(Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Button(
                                    onClick = {
                                        scope.launch {
                                            message = when (val r = Api.call { Api.service.complete(token(), a.id) }) {
                                                is ApiResult.Ok -> "تم تسجيل الزيارة"
                                                is ApiResult.Failed -> r.message
                                            }
                                            reload++
                                        }
                                    },
                                    shape = RoundedCornerShape(14.dp), modifier = Modifier.weight(1f),
                                ) { Text("تمت الزيارة", fontWeight = FontWeight.Bold) }
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            message = when (val r = Api.call { Api.service.cancel(token(), a.id) }) {
                                                is ApiResult.Ok -> "تم إلغاء الحجز"
                                                is ApiResult.Failed -> r.message
                                            }
                                            reload++
                                        }
                                    },
                                    shape = RoundedCornerShape(14.dp), modifier = Modifier.weight(1f),
                                ) { Text("إلغاء", color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold) }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** Admin: six totals, an add-clinic form and the clinics list (mockup 18). */
@Composable
fun AdminScreen(auth: AuthViewModel) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var stats by remember { mutableStateOf<Stats?>(null) }
    var clinics by remember { mutableStateOf<List<Clinic>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    var name by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var city by remember { mutableStateOf("") }
    suspend fun token() = "Bearer " + SessionStore(context).token.first().orEmpty()
    LaunchedEffect(reload) {
        when (val r = Api.call { Api.service.stats(token()) }) {
            is ApiResult.Ok -> stats = r.value
            is ApiResult.Failed -> error = r.message
        }
        when (val r = Api.call { Api.service.clinics() }) {
            is ApiResult.Ok -> clinics = r.value
            is ApiResult.Failed -> error = r.message
        }
    }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        StaffHeader("لوحة المسؤول", auth)
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                stats?.let { s ->
                    val cells = listOf(
                        "المرضى" to s.patients, "الأطباء" to s.doctors, "العيادات" to s.clinics,
                        "حجوزات جاية" to s.booked, "زيارات تمت" to s.completed, "حجوزات ملغية" to s.cancelled,
                    )
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        cells.chunked(3).forEach { row ->
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                row.forEach { (label, n) ->
                                    Card(
                                        Modifier.weight(1f), shape = RoundedCornerShape(20.dp),
                                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                                    ) {
                                        Column(Modifier.padding(14.dp).fillMaxWidth(), horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally) {
                                            Text("$n", fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary)
                                            Text(label, color = Ink2, fontSize = 11.5.sp)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            item { Text("إضافة عيادة", fontWeight = FontWeight.ExtraBold, fontSize = 17.sp, color = MaterialTheme.colorScheme.onBackground, modifier = Modifier.padding(top = 8.dp)) }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text("اسم العيادة") }, singleLine = true, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(address, { address = it }, label = { Text("العنوان") }, singleLine = true, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(city, { city = it }, label = { Text("المدينة") }, singleLine = true, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth())
                    note?.let { Text(it, color = MaterialTheme.colorScheme.primary, fontSize = 13.sp) }
                    Button(
                        onClick = {
                            scope.launch {
                                when (val r = Api.call { Api.service.addClinic(token(), ClinicBody(name, address, city, null, null)) }) {
                                    is ApiResult.Ok -> { note = "تمت إضافة العيادة"; name = ""; address = ""; city = ""; reload++ }
                                    is ApiResult.Failed -> note = r.message
                                }
                            }
                        },
                        shape = RoundedCornerShape(20.dp), modifier = Modifier.fillMaxWidth().height(54.dp),
                    ) { Text("إضافة العيادة", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp) }
                }
            }
            item { Text("العيادات المسجلة", fontWeight = FontWeight.ExtraBold, fontSize = 17.sp, color = MaterialTheme.colorScheme.onBackground, modifier = Modifier.padding(top = 8.dp)) }
            items(clinics, key = { it.id }) { c ->
                Card(
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                ) {
                    Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                        com.sgu.medicare.ui.SquarePhoto(com.sgu.medicare.ui.clinicPhoto(c.name), 64)
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(c.name, fontWeight = FontWeight.ExtraBold, fontSize = 15.5.sp, color = MaterialTheme.colorScheme.onSurface)
                            Text("${c.city} · ${c.address}", color = Ink2, fontSize = 12.5.sp, modifier = Modifier.padding(top = 3.dp))
                        }
                    }
                }
            }
        }
    }
}
