package com.sgu.medicare.ui.screens

import com.sgu.medicare.data.Notice
import com.sgu.medicare.ui.doctorPhoto
import com.sgu.medicare.ui.SquarePhoto
import com.sgu.medicare.ui.Pill
import com.sgu.medicare.ui.theme.Brand
import androidx.compose.foundation.clickable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.clip
import androidx.compose.ui.Alignment
import com.sgu.medicare.ui.doctorTitle
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.sgu.medicare.ui.theme.Amber
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.sp
import com.sgu.medicare.data.Api
import com.sgu.medicare.data.ApiResult
import com.sgu.medicare.data.Appointment
import com.sgu.medicare.data.ReviewBody
import com.sgu.medicare.data.SessionStore
import com.sgu.medicare.ui.theme.Ink2
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * "My appointments": the patient's bookings, newest first.
 * A booked visit can be cancelled; a completed one can be rated 1 to 5.
 * Every rule (who may cancel, one review per visit) is enforced by the server;
 * the app only hides buttons that cannot work and shows the server's message otherwise.
 */
@OptIn(ExperimentalMaterial3Api::class)
private val LIVE = setOf("pending", "booked", "cancel_requested", "arrived", "in_consultation")

@Composable
fun AppointmentsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<Appointment>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var message by remember { mutableStateOf<String?>(null) }
    var cancelling by remember { mutableStateOf<Appointment?>(null) }
    var reviewing by remember { mutableStateOf<Appointment?>(null) }
    var reload by remember { mutableIntStateOf(0) }

    suspend fun token() = "Bearer " + SessionStore(context).token.first().orEmpty()

    var notices by remember { mutableStateOf<List<Notice>>(emptyList()) }
    LaunchedEffect(reload) {
        (Api.call { Api.service.notices(token()) } as? ApiResult.Ok)?.let { notices = it.value.filter { n -> !n.isRead } }
        loading = true
        when (val r = Api.call { Api.service.myAppointments(token()) }) {
            is ApiResult.Ok -> items = r.value
            is ApiResult.Failed -> message = r.message
        }
        loading = false
    }

    var tab by remember { mutableIntStateOf(0) }
    // "Upcoming" = everything still alive (waiting, confirmed, cancel requested); "Previous" = finished, cancelled or rejected.
    val shown = items.filter { if (tab == 0) it.status in LIVE else it.status !in LIVE }

    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Text("مواعيدي", fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 12.dp))
        // Two-tab switch like the mockup: القادمة / السابقة
        Row(
            Modifier.padding(horizontal = 20.dp).fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(MaterialTheme.colorScheme.surface).padding(4.dp),
        ) {
            listOf("القادمة", "السابقة").forEachIndexed { i, label ->
                val sel = tab == i
                Box(
                    Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(if (sel) Brand else Color.Transparent).clickable { tab = i }.padding(vertical = 11.dp),
                    contentAlignment = Alignment.Center,
                ) { Text(label, color = if (sel) Color.White else Ink2, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp) }
            }
        }
        if (notices.isNotEmpty()) Column(Modifier.padding(horizontal = 20.dp).padding(top = 10.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.primaryContainer).padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            notices.take(3).forEach { Text(it.text, color = Brand, fontWeight = FontWeight.Bold, fontSize = 13.sp) }
            Text("تمام، شفت", color = Brand, fontSize = 12.sp, modifier = Modifier.clickable { scope.launch { Api.call { Api.service.readNotices(token()) }; notices = emptyList() } })
        }
        message?.let {
            Text(it, color = Brand, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(20.dp, 10.dp))
        }
        if (loading) {
            LinearProgressIndicator(Modifier.fillMaxWidth().padding(top = 10.dp))
        } else if (shown.isEmpty()) {
            Text(if (tab == 0) "لسه معندكش حجوزات جاية. افتح أي دكتور واختار ميعاد." else "مفيش حجوزات سابقة.", color = Ink2, fontSize = 13.sp, modifier = Modifier.padding(20.dp))
        }
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            items(shown, key = { it.id }) { a ->
                Card(
                    shape = RoundedCornerShape(24.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
                ) {
                    Column(Modifier.padding(14.dp).fillMaxWidth()) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            val (day, month) = dayMonth(a.startsAt)
                            Column(
                                Modifier.clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.primaryContainer).padding(horizontal = 12.dp, vertical = 8.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Text(day, color = Brand, fontWeight = FontWeight.ExtraBold, fontSize = 20.sp)
                                Text(month, color = Brand, fontWeight = FontWeight.Bold, fontSize = 11.sp)
                            }
                            Spacer(Modifier.width(10.dp))
                            com.sgu.medicare.ui.DoctorAvatar(a.doctorName, 52, 14, a.doctorId)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(doctorTitle(a.doctorName), fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                                Text("${a.specialty.orEmpty()} · ${a.clinicName.orEmpty()}", color = Ink2, fontSize = 11.5.sp)
                                Text("🕒 ${timeLabel(a.startsAt)}", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                            com.sgu.medicare.ui.StatusPill(a.status)
                        }
                        if (a.status == "pending") Text("بانتظار موافقة الدكتور أو سكرتارية العيادة", color = Ink2, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
                        if (a.status == "cancel_requested") Text("بعتّ طلب إلغاء، بانتظار موافقة العيادة", color = Ink2, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
                        if (a.status == "pending" || a.status == "booked") TextButton(onClick = { cancelling = a }) { Text(if (a.status == "pending") "إلغاء الطلب" else "طلب إلغاء الحجز", color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold) }
                        if (a.status == "completed") TextButton(onClick = { reviewing = a }) { Text("قيّم الزيارة", color = Brand, fontWeight = FontWeight.Bold) }
                    }
                }
            }
        }
    }
    cancelling?.let { a ->
        Scrim(onTap = { cancelling = null }) {
            Text(if (a.status == "pending") "إلغاء الطلب؟" else "إرسال طلب إلغاء؟", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
            if (a.status == "booked") Text("الحجز ده مؤكد، فالعيادة هي اللي بتوافق على إلغائه.", color = Ink2, fontSize = 12.5.sp, modifier = Modifier.padding(top = 4.dp))
            if (a.status == "arrived") Text("العيادة سجّلت وصولك، هتدخل للدكتور بالدور.", color = Ink2, fontSize = 12.5.sp, modifier = Modifier.padding(top = 4.dp))
            if (a.status == "in_consultation") Text("أنت عند الدكتور دلوقتي.", color = Ink2, fontSize = 12.5.sp, modifier = Modifier.padding(top = 4.dp))
            Spacer(Modifier.height(8.dp))
            Text("${doctorTitle(a.doctorName)} · ${dayMonth(a.startsAt).let { "${it.first} ${it.second}" }} · ${timeLabel(a.startsAt)}", color = Ink2, fontSize = 13.5.sp)
            Spacer(Modifier.height(18.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = { cancelling = null }, shape = RoundedCornerShape(16.dp), modifier = Modifier.weight(1f).height(52.dp)) { Text("رجوع", fontWeight = FontWeight.Bold) }
                Button(
                    onClick = {
                        cancelling = null
                        scope.launch {
                            when (val r = Api.call { Api.service.cancel(token(), a.id) }) {
                                is ApiResult.Ok -> message = if (r.value.status == "cancel_requested") "اتبعت طلب الإلغاء للعيادة" else "تم إلغاء الطلب"
                                is ApiResult.Failed -> message = r.message
                            }
                            reload++
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    shape = RoundedCornerShape(16.dp), modifier = Modifier.weight(1.4f).height(52.dp),
                ) { Text(if (a.status == "pending") "إلغاء الطلب" else "إرسال الطلب", fontWeight = FontWeight.ExtraBold) }
            }
        }
    }
    reviewing?.let { a ->
        var rating by remember { mutableIntStateOf(5) }
        var comment by remember { mutableStateOf("") }
        Scrim(onTap = { reviewing = null }) {
            com.sgu.medicare.ui.DoctorAvatar(a.doctorName, 64, 32, a.doctorId)
            Spacer(Modifier.height(8.dp))
            Text("قيّم ${doctorTitle(a.doctorName)}", fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
            Text(listOfNotNull(a.clinicName, dayMonth(a.startsAt).let { "${it.first} ${it.second}" }).joinToString(" · "), color = Ink2, fontSize = 12.5.sp)
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                (1..5).forEach { n ->
                    Text(
                        if (n <= rating) "★" else "☆", fontSize = 36.sp, color = Color(0xFFF5A524),
                        modifier = Modifier.clickable { rating = n }.semantics { contentDescription = "$n نجوم" },
                    )
                }
            }
            Text(listOf("", "ضعيف", "مقبول", "كويس", "جيد جداً", "ممتاز")[rating], color = Color(0xFFD98A0B), fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(comment, { comment = it }, label = { Text("ملاحظات (اختياري)") }, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(14.dp))
            Button(
                onClick = {
                    reviewing = null
                    scope.launch {
                        when (val r = Api.call { Api.service.review(token(), a.id, ReviewBody(rating, comment.ifBlank { null })) }) {
                            is ApiResult.Ok -> message = "شكراً على تقييمك"
                            is ApiResult.Failed -> message = r.message
                        }
                    }
                },
                shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text("إرسال التقييم", fontWeight = FontWeight.ExtraBold) }
        }
    }
    }
}

private val monthNames = listOf("يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر")
private fun dayMonth(startsAt: String): Pair<String, String> {
    val d = startsAt.substringBefore(" ").split("-")
    return (d.getOrNull(2)?.toIntOrNull()?.toString() ?: "") to monthNames.getOrElse((d.getOrNull(1)?.toIntOrNull() ?: 1) - 1) { "" }
}
private fun timeLabel(startsAt: String): String {
    val (h, m) = startsAt.substringAfter(" ").split(":")
    val hour = h.toInt()
    return "${if (hour % 12 == 0) 12 else hour % 12}:$m ${if (hour < 12) "ص" else "م"}"
}

private fun statusLabel(s: String?) = when (s) {
    "booked" -> "محجوز"
    "cancelled" -> "ملغي"
    "completed" -> "تمت"
    else -> s.orEmpty()
}
