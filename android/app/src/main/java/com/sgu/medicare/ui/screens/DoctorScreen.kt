package com.sgu.medicare.ui.screens

import com.sgu.medicare.ui.doctorTitle
import androidx.compose.foundation.background
import androidx.compose.ui.draw.clip
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Verified
import androidx.compose.ui.res.painterResource
import com.sgu.medicare.ui.GlassButton
import com.sgu.medicare.ui.doctorPhoto
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.data.Api
import com.sgu.medicare.data.ApiResult
import com.sgu.medicare.data.Doctor
import com.sgu.medicare.data.BookBody
import com.sgu.medicare.data.Slot
import com.sgu.medicare.ui.theme.Brand
import com.sgu.medicare.ui.theme.BrandDark
import com.sgu.medicare.ui.theme.Ink2
import com.sgu.medicare.ui.Pill
import java.time.LocalDate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.foundation.clickable
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.verticalScroll
import com.sgu.medicare.data.SessionStore
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * The doctor page: who they are, what they cost, and the free slots for today.
 * Slots are computed by the server from the doctor's working hours, so the app
 * never has to invent a time that does not exist.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DoctorScreen(doctorId: Int, onBack: () -> Unit) {
    var doctor by remember { mutableStateOf<Doctor?>(null) }
    var slots by remember { mutableStateOf<List<Slot>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    val days = remember { (0..6).map { LocalDate.now().plusDays(it.toLong()) } }
    var date by remember { mutableStateOf(days[0].toString()) }
    var reviews by remember { mutableStateOf<com.sgu.medicare.data.ReviewList?>(null) }
    var picked by remember { mutableStateOf<Slot?>(null) }
    var booking by remember { mutableStateOf(false) }
    var done by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableIntStateOf(0) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    LaunchedEffect(doctorId, date, reload) {
        error = null
        (Api.call { Api.service.reviews(doctorId) } as? ApiResult.Ok)?.let { reviews = it.value }
        if (doctor == null) when (val r = Api.call { Api.service.doctor(doctorId) }) {
            is ApiResult.Ok -> doctor = r.value
            is ApiResult.Failed -> error = r.message
        }
        when (val r = Api.call { Api.service.slots(doctorId, date) }) {
            is ApiResult.Ok -> slots = r.value.slots
            is ApiResult.Failed -> error = r.message
        }
    }

    val p = picked
    var selected by remember { mutableStateOf<Slot?>(null) }
    LaunchedEffect(date) { selected = null }
    val bg = MaterialTheme.colorScheme.background
    // The booking bar floats over the page, so the page keeps exactly its height free at the bottom: nothing hides behind it.
    val density = androidx.compose.ui.platform.LocalDensity.current
    var barHeight by remember { mutableStateOf(0.dp) }

    Box(Modifier.fillMaxSize().background(bg)) {
        Column(Modifier.fillMaxSize().padding(bottom = barHeight).verticalScroll(rememberScrollState())) {
            // Big photo header with the name over a dark scrim.
            Box(Modifier.fillMaxWidth().height(300.dp)) {
                val remotePhoto = com.sgu.medicare.ui.rememberDoctorPhoto(doctorId)
                val photo = doctorPhoto(doctor?.name)
                if (remotePhoto != null) androidx.compose.foundation.Image(remotePhoto, null, Modifier.fillMaxSize(), contentScale = androidx.compose.ui.layout.ContentScale.Crop, alignment = androidx.compose.ui.Alignment.TopCenter)
                else if (photo != null) androidx.compose.foundation.Image(painterResource(photo), null, Modifier.fillMaxSize(), contentScale = androidx.compose.ui.layout.ContentScale.Crop, alignment = androidx.compose.ui.Alignment.TopCenter)
                else Box(Modifier.fillMaxSize().background(BrushHolder.vertical), contentAlignment = androidx.compose.ui.Alignment.Center) {
                    Text(doctor?.name.orEmpty().replace("د.", "").trim().take(1), color = Color.White.copy(alpha = .35f), fontSize = 120.sp, fontWeight = FontWeight.ExtraBold)
                }
                Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(Color.Transparent, Color(0xCC062A24)))))
                Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 20.dp, vertical = 12.dp)) {
                    GlassButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "رجوع", tint = Color.White) }
                }
                Column(Modifier.align(androidx.compose.ui.Alignment.BottomStart).fillMaxWidth().padding(start = 20.dp, end = 20.dp, bottom = 50.dp)) {
                    Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                        Text(doctor?.let { doctorTitle(it.name) } ?: "…", color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold)
                        Spacer(Modifier.width(8.dp))
                        Icon(Icons.Filled.Verified, null, tint = Color(0xFF7FE0C8), modifier = Modifier.size(20.dp))
                    }
                    Text(doctor?.let { "${it.specialty} · ${it.clinicName}" } ?: "", color = Color.White.copy(alpha = .9f), fontSize = 13.sp)
                }
            }

            val dr = doctor
            if (dr != null) {
                // Stats card that overlaps the photo.
                Card(
                    Modifier.fillMaxWidth().padding(horizontal = 20.dp).offset(y = (-30).dp),
                    shape = RoundedCornerShape(24.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    elevation = CardDefaults.cardElevation(defaultElevation = 8.dp),
                ) {
                    Row(Modifier.padding(vertical = 16.dp).fillMaxWidth()) {
                        Stat("${dr.payable}", if (dr.discountPercent > 0) "بعد خصم ${dr.discountPercent}% (كان ${dr.fee})" else "جنيه الكشف", Modifier.weight(1f))
                        VerticalDivider(Modifier.height(36.dp), color = MaterialTheme.colorScheme.outline)
                        Stat(reviews?.takeIf { it.count > 0 }?.average?.let { "%.1f".format(it) } ?: "جديد", "التقييم", Modifier.weight(1f))
                        VerticalDivider(Modifier.height(36.dp), color = MaterialTheme.colorScheme.outline)
                        Stat("${reviews?.count ?: 0}", "تقييم", Modifier.weight(1f))
                    }
                }
                Column(Modifier.padding(horizontal = 20.dp).offset(y = (-14).dp)) {
                    if (!dr.bio.isNullOrBlank()) {
                        Text("عن الدكتور", fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                        Spacer(Modifier.height(6.dp))
                        Text(dr.bio, color = Ink2, fontSize = 13.sp, lineHeight = 22.sp)
                        Spacer(Modifier.height(18.dp))
                    }
                    // What this doctor offers besides the consultation, with prices and discounts.
                    dr.services?.takeIf { it.isNotEmpty() }?.let { list ->
                        Text("الخدمات والأسعار", fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                        Spacer(Modifier.height(8.dp))
                        Card(
                            Modifier.fillMaxWidth(), shape = RoundedCornerShape(22.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                        ) {
                            Column(Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                                list.forEachIndexed { i, sv ->
                                    if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                                    Row(Modifier.fillMaxWidth().padding(vertical = 11.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                                        Text(sv.name, Modifier.weight(1f), fontWeight = FontWeight.Bold, fontSize = 13.5.sp)
                                        if (sv.discountPercent > 0) {
                                            Text("${sv.price}", color = Ink2, fontSize = 12.sp, textDecoration = androidx.compose.ui.text.style.TextDecoration.LineThrough)
                                            Spacer(Modifier.width(6.dp))
                                            Pill("خصم ${sv.discountPercent}%", MaterialTheme.colorScheme.primaryContainer, Brand)
                                            Spacer(Modifier.width(6.dp))
                                        }
                                        Text("${sv.finalPrice ?: sv.price} ج.م", fontWeight = FontWeight.ExtraBold, fontSize = 13.5.sp)
                                    }
                                }
                            }
                        }
                        Spacer(Modifier.height(18.dp))
                    }
                    if (!dr.clinicAddress.isNullOrBlank()) {
                        Text("العيادة", fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                        Spacer(Modifier.height(6.dp))
                        Text(dr.clinicName, fontWeight = FontWeight.Bold, fontSize = 13.5.sp)
                        Text(dr.clinicAddress, color = Ink2, fontSize = 12.5.sp)
                        dr.clinicPhone?.let { Text("\u200E$it", color = Ink2, fontSize = 12.5.sp) }
                        Spacer(Modifier.height(18.dp))
                    }
                    Text("اختار اليوم والميعاد", fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                    Spacer(Modifier.height(10.dp))
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        days.forEach { d ->
                            val sel = d.toString() == date
                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = if (sel) Brand else MaterialTheme.colorScheme.surface,
                                border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                modifier = Modifier.clickable { date = d.toString() }
                            ) {
                                Column(Modifier.padding(horizontal = 14.dp, vertical = 8.dp), horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally) {
                                    Text(arabicDay(d.dayOfWeek.value), fontSize = 11.sp, color = if (sel) Color.White else Ink2)
                                    Text("${d.dayOfMonth}", fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = if (sel) Color.White else MaterialTheme.colorScheme.onSurface)
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    if (slots.isEmpty()) {
                        Text("مفيش مواعيد في اليوم ده، جرّب يوم تاني.", color = Ink2, fontSize = 12.5.sp)
                    } else {
                        slots.chunked(3).forEach { row ->
                            Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                row.forEach { slot ->
                                    val label = slot.startsAt.substringAfter(" ").let { t ->
                                        val (h, m) = t.split(":")
                                        val hour = h.toInt()
                                        val suffix = if (hour < 12) "ص" else "م"
                                        val h12 = if (hour % 12 == 0) 12 else hour % 12
                                        "$h12:$m $suffix"
                                    }
                                    val isSel = selected?.startsAt == slot.startsAt
                                    Surface(
                                        shape = RoundedCornerShape(16.dp),
                                        color = when { isSel -> Brand; slot.available -> MaterialTheme.colorScheme.surface; else -> MaterialTheme.colorScheme.surfaceVariant },
                                        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                        modifier = Modifier.weight(1f).then(if (slot.available) Modifier.clickable { selected = slot } else Modifier)
                                    ) {
                                        Text(
                                            label, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold,
                                            color = when { isSel -> Color.White; slot.available -> MaterialTheme.colorScheme.onSurface; else -> MaterialTheme.colorScheme.onSurfaceVariant },
                                            modifier = Modifier.padding(vertical = 12.dp), textAlign = androidx.compose.ui.text.style.TextAlign.Center
                                        )
                                    }
                                }
                                repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                    reviews?.let { rv ->
                        Spacer(Modifier.height(14.dp))
                        Text("تقييمات المرضى", fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                        Spacer(Modifier.height(8.dp))
                        if (rv.count == 0) Text("لسه مفيش تقييمات", color = Ink2, fontSize = 12.5.sp)
                        rv.reviews.take(3).forEach { r ->
                            Card(
                                Modifier.fillMaxWidth().padding(bottom = 8.dp), shape = RoundedCornerShape(20.dp),
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                            ) {
                                Column(Modifier.padding(14.dp)) {
                                    Text("${r.patientName.orEmpty()}  ${"★".repeat(r.rating)}", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
                                    r.comment?.let { Text(it, fontSize = 12.5.sp, color = Ink2) }
                                }
                            }
                        }
                    }
                    if (error != null) { Spacer(Modifier.height(10.dp)); Text(error!!, color = MaterialTheme.colorScheme.error, fontSize = 12.5.sp) }
                    Spacer(Modifier.height(24.dp))
                }
            }
        }

        // Fixed booking bar, as in the design: price on the right, button on the left.
        doctor?.let { dr ->
            Surface(Modifier.align(androidx.compose.ui.Alignment.BottomCenter).onSizeChanged { barHeight = with(density) { it.height.toDp() } }, color = MaterialTheme.colorScheme.surface, shadowElevation = 14.dp,
                shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)) {
                Row(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 20.dp, vertical = 14.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("الكشف", color = Ink2, fontSize = 11.5.sp)
                        Text("${dr.payable} ج.م", fontWeight = FontWeight.ExtraBold, fontSize = 20.sp)
                    }
                    Button(
                        onClick = { picked = selected },
                        enabled = selected != null,
                        shape = RoundedCornerShape(18.dp),
                        elevation = ButtonDefaults.buttonElevation(defaultElevation = 6.dp),
                        modifier = Modifier.height(54.dp).widthIn(min = 170.dp),
                    ) { Text(if (selected == null) "اختار ميعاد" else "احجز ميعاد", fontSize = 16.sp, fontWeight = FontWeight.ExtraBold) }
                }
            }
        }

        val dd = doctor
        if (p != null && dd != null) {
            ConfirmSheet(p, dd, booking, onCancel = { picked = null }) { reason ->
                booking = true
                scope.launch {
                    val token = SessionStore(context).token.first().orEmpty()
                    when (val r = Api.call { Api.service.book("Bearer $token", BookBody(doctorId, p.startsAt, reason.ifBlank { null })) }) {
                        is ApiResult.Ok -> { done = p.startsAt; error = null }
                        is ApiResult.Failed -> { error = r.message; done = null }
                    }
                    booking = false; picked = null; reload++
                }
            }
        }
        done?.let { SuccessSheet(it, dd, onClose = { done = null }) }
    }
}

@Composable
private fun Stat(value: String, label: String, modifier: Modifier) {
    Column(modifier, horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally) {
        Text(value, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
        Text(label, color = Ink2, fontSize = 11.5.sp)
    }
}

private fun arabicDay(isoDay: Int) = listOf("الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد")[isoDay - 1]

/** Kept in one place so the header gradient matches the rest of the app. */
private object BrushHolder {
    val vertical = androidx.compose.ui.graphics.Brush.verticalGradient(listOf(Brand, BrandDark))
}

private val monthsAr = listOf("يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر")
fun whenAr(startsAt: String): String {
    return try {
        val d = startsAt.substringBefore(' '); val t = startsAt.substringAfter(' ', "09:00").take(5)
        val h = t.substringBefore(':').toInt(); val m = t.substringAfter(':')
        "${d.substring(8, 10).trimStart('0')} ${monthsAr[d.substring(5, 7).toInt() - 1]} · ${if (h % 12 == 0) 12 else h % 12}:$m ${if (h < 12) "ص" else "م"}"
    } catch (e: Exception) { startsAt }
}

@Composable
internal fun Scrim(onTap: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    // imePadding: when the keyboard opens the whole sheet moves up above it, and its content scrolls if it is still too tall.
    Box(Modifier.fillMaxSize().background(Color(0x99000000)).imePadding().clickable(indication = null, interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, onClick = onTap)) {
        Surface(
            Modifier.align(androidx.compose.ui.Alignment.BottomCenter).fillMaxWidth().clickable(indication = null, interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }) {},
            color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp),
        ) { Column(Modifier.navigationBarsPadding().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(22.dp), horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally, content = content) }
    }
}

@Composable
private fun ConfirmSheet(slot: Slot, doctor: Doctor, busy: Boolean, onCancel: () -> Unit, onConfirm: (String) -> Unit) {
    var reason by remember { mutableStateOf("") }
    Scrim(onTap = { if (!busy) onCancel() }) {
        Text("تأكيد الحجز", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
        Spacer(Modifier.height(14.dp))
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.primaryContainer).padding(14.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            com.sgu.medicare.ui.DoctorAvatar(doctor.name, 52, 26, doctor.id)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(doctorTitle(doctor.name), fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                Text(doctor.specialty, color = Ink2, fontSize = 12.sp)
                Text(whenAr(slot.startsAt), color = Brand, fontWeight = FontWeight.Bold, fontSize = 13.sp)
            }
            Text("${doctor.payable} ج.م", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
        }
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(reason, { reason = it }, label = { Text("سبب الزيارة (اختياري)") }, shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(14.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedButton(onClick = onCancel, enabled = !busy, shape = RoundedCornerShape(16.dp), modifier = Modifier.weight(1f).height(52.dp)) { Text("رجوع", fontWeight = FontWeight.Bold) }
            Button(onClick = { onConfirm(reason) }, enabled = !busy, shape = RoundedCornerShape(16.dp), modifier = Modifier.weight(2f).height(52.dp)) {
                Text(if (busy) "جاري الحجز..." else "تأكيد الحجز", fontWeight = FontWeight.ExtraBold)
            }
        }
    }
}

@Composable
private fun SuccessSheet(startsAt: String, doctor: Doctor?, onClose: () -> Unit) {
    Scrim(onTap = onClose) {
        Box(Modifier.size(76.dp).clip(androidx.compose.foundation.shape.CircleShape).background(MaterialTheme.colorScheme.primaryContainer), contentAlignment = androidx.compose.ui.Alignment.Center) {
            Icon(androidx.compose.material.icons.Icons.Filled.CheckCircle, null, tint = Brand, modifier = Modifier.size(48.dp))
        }
        Spacer(Modifier.height(14.dp))
        Text("تم إرسال طلب الحجز", fontSize = 21.sp, fontWeight = FontWeight.ExtraBold)
        Spacer(Modifier.height(4.dp))
        Text(listOfNotNull(doctor?.let { doctorTitle(it.name) }, whenAr(startsAt)).joinToString(" · "), color = Ink2, fontSize = 13.5.sp)
        Spacer(Modifier.height(8.dp))
        Text("الحجز في انتظار تأكيد الدكتور أو سكرتارية العيادة. هتشوف حالته في مواعيدي.", color = Ink2, fontSize = 12.5.sp, lineHeight = 19.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        Spacer(Modifier.height(18.dp))
        Button(onClick = onClose, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("تمام", fontWeight = FontWeight.ExtraBold) }
    }
}
