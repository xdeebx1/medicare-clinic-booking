package com.sgu.medicare.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.R
import kotlinx.coroutines.flow.first
import com.sgu.medicare.ui.theme.Brand

/** Photos shipped with the app, matched by the seeded doctor and clinic names. */
fun doctorPhoto(name: String?): Int? = when {
    name == null -> null
    name.contains("سلمى") || name.contains("Salma", true) -> R.drawable.doc_salma
    name.contains("هاني") || name.contains("Hany", true) || name.contains("Karim", true) -> R.drawable.doc_hany
    name.contains("نور") || name.contains("Nour", true) -> R.drawable.doc_nour
    else -> null
}

fun clinicPhoto(name: String?): Int = when {
    name == null -> R.drawable.clinic_exam
    name.contains("النيل") || name.contains("Nile", true) -> R.drawable.clinic_nile
    name.contains("مرسى") || name.contains("Marsa", true) -> R.drawable.clinic_wait
    else -> R.drawable.clinic_exam
}

@Composable
fun CircleImage(res: Int?, size: Int, modifier: Modifier = Modifier) {
    val m = modifier.size(size.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer)
    if (res != null) Image(painterResource(res), null, m, contentScale = ContentScale.Crop) else Box(m)
}

/** Rounded photo square used on doctor and appointment cards. */
@Composable
fun SquarePhoto(res: Int?, size: Int, radius: Int = 18) {
    val m = Modifier.size(size.dp).clip(RoundedCornerShape(radius.dp)).background(MaterialTheme.colorScheme.primaryContainer)
    if (res != null) Image(painterResource(res), null, m, contentScale = ContentScale.Crop) else Box(m)
}

@Composable
fun Pill(text: String, bg: Color, fg: Color, modifier: Modifier = Modifier) {
    Box(modifier.clip(RoundedCornerShape(50)).background(bg).padding(horizontal = 12.dp, vertical = 5.dp)) {
        Text(text, color = fg, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
    }
}

/** The glass-like square button on green headers (bell, back arrow). */
@Composable
fun GlassButton(onClick: () -> Unit, content: @Composable () -> Unit) {
    Box(
        Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = .16f)).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { content() }
}

enum class Tab { Home, Appointments, Profile }

/** Bottom navigation exactly as in the design: three tabs, active one in green. */
@Composable
fun BottomNav(selected: Tab, onSelect: (Tab) -> Unit) {
    Surface(color = MaterialTheme.colorScheme.surface, shadowElevation = 10.dp) {
        Row(
            Modifier.fillMaxWidth().navigationBarsPadding().padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceAround,
        ) {
            NavItem("الرئيسية", Icons.Outlined.Home, selected == Tab.Home) { onSelect(Tab.Home) }
            NavItem("مواعيدي", Icons.Outlined.CalendarMonth, selected == Tab.Appointments) { onSelect(Tab.Appointments) }
            NavItem("حسابي", Icons.Outlined.Person, selected == Tab.Profile) { onSelect(Tab.Profile) }
        }
    }
}

@Composable
private fun NavItem(label: String, icon: ImageVector, active: Boolean, onClick: () -> Unit) {
    val color = if (active) Brand else MaterialTheme.colorScheme.onSurfaceVariant
    Column(
        Modifier.clip(RoundedCornerShape(14.dp)).clickable(onClick = onClick).padding(horizontal = 22.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(icon, null, tint = color, modifier = Modifier.size(26.dp))
        Text(label, color = color, fontSize = 11.sp, fontWeight = if (active) FontWeight.ExtraBold else FontWeight.SemiBold)
    }
}

/** First letter of a name, used when a person has no photo (we never invent a photo). */
private fun initial(name: String?): String =
    name.orEmpty().replace("د.", "").replace("دكتور", "").trim().firstOrNull()?.toString() ?: "؟"

/**
 * The picture the doctor (or the clinic) uploaded, fetched from the server by doctor id and kept in memory for two minutes.
 * Returns null while loading, when the doctor has no picture, or offline: callers then show the bundled demo photo or the initial.
 */
internal object DoctorPhotos {
    val cache = androidx.compose.runtime.mutableStateMapOf<Int, androidx.compose.ui.graphics.ImageBitmap?>()
    val loadedAt = HashMap<Int, Long>()
}

@Composable
fun rememberDoctorPhoto(doctorId: Int?): androidx.compose.ui.graphics.ImageBitmap? {
    if (doctorId == null) return null
    val context = androidx.compose.ui.platform.LocalContext.current
    androidx.compose.runtime.LaunchedEffect(doctorId) {
        val fresh = System.currentTimeMillis() - (DoctorPhotos.loadedAt[doctorId] ?: 0L) < 120_000L
        if (fresh) return@LaunchedEffect
        DoctorPhotos.loadedAt[doctorId] = System.currentTimeMillis()
        val token = com.sgu.medicare.data.SessionStore(context).token.first()
        val r = com.sgu.medicare.data.Api.call { com.sgu.medicare.data.Api.service.doctorPhoto("Bearer " + token.orEmpty(), doctorId).bytes() }
        DoctorPhotos.cache[doctorId] = (r as? com.sgu.medicare.data.ApiResult.Ok)?.value?.let {
            android.graphics.BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap()
        }
    }
    return DoctorPhotos.cache[doctorId]
}

/** Doctor photo: the uploaded one if there is one, else the one we ship for that name, else a green square with the first letter. */
@Composable
fun DoctorAvatar(name: String?, size: Int, radius: Int = 18, doctorId: Int? = null) {
    val remote = rememberDoctorPhoto(doctorId)
    if (remote != null) {
        Image(remote, null, Modifier.size(size.dp).clip(RoundedCornerShape(radius.dp)).background(MaterialTheme.colorScheme.primaryContainer), contentScale = ContentScale.Crop)
        return
    }
    val res = doctorPhoto(name)
    if (res != null) { SquarePhoto(res, size, radius); return }
    Box(
        Modifier.size(size.dp).clip(RoundedCornerShape(radius.dp)).background(MaterialTheme.colorScheme.primaryContainer),
        contentAlignment = Alignment.Center,
    ) { Text(initial(name), color = Brand, fontWeight = FontWeight.ExtraBold, fontSize = (size * 0.42f).sp) }
}

/** Same idea for any person, optionally with a picture the user uploaded. */
@Composable
fun PersonAvatar(name: String?, size: Int, photo: androidx.compose.ui.graphics.ImageBitmap? = null) {
    val m = Modifier.size(size.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer)
    if (photo != null) Image(photo, null, m, contentScale = ContentScale.Crop)
    else Box(m, contentAlignment = Alignment.Center) { Text(initial(name), color = Brand, fontWeight = FontWeight.ExtraBold, fontSize = (size * 0.42f).sp) }
}

/** The Arabic label and colours of a booking status, shared by the patient, doctor and secretary screens. */
@Composable
fun StatusPill(status: String?) {
    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val amberBg = if (dark) com.sgu.medicare.ui.theme.Amber.copy(alpha = 0.22f) else com.sgu.medicare.ui.theme.AmberBg
    when (status) {
        "pending" -> Pill("في انتظار التأكيد", amberBg, com.sgu.medicare.ui.theme.Amber)
        "booked" -> Pill("مؤكد", MaterialTheme.colorScheme.primaryContainer, Brand)
        "cancel_requested" -> Pill("طلب إلغاء", amberBg, com.sgu.medicare.ui.theme.Amber)
        "rejected" -> Pill("مرفوض", MaterialTheme.colorScheme.errorContainer, MaterialTheme.colorScheme.error)
        "arrived" -> Pill("في الانتظار", MaterialTheme.colorScheme.primaryContainer, Brand)
        "in_consultation" -> Pill("عند الدكتور", Brand, androidx.compose.ui.graphics.Color.White)
        "completed" -> Pill("خلصت", MaterialTheme.colorScheme.surfaceVariant, com.sgu.medicare.ui.theme.Ink2)
        else -> Pill("ملغي", MaterialTheme.colorScheme.surfaceVariant, com.sgu.medicare.ui.theme.Ink2)
    }
}

/** A bottom bar with any number of tabs: used by the doctor, secretary and admin screens. */
@Composable
fun TabBar(labels: List<String>, icons: List<ImageVector>, selected: Int, onSelect: (Int) -> Unit) {
    Surface(color = MaterialTheme.colorScheme.surface, shadowElevation = 10.dp) {
        Row(Modifier.fillMaxWidth().navigationBarsPadding().padding(vertical = 8.dp), horizontalArrangement = Arrangement.SpaceAround) {
            labels.forEachIndexed { i, label ->
                val active = i == selected
                val color = if (active) Brand else MaterialTheme.colorScheme.onSurfaceVariant
                Column(
                    Modifier.clip(RoundedCornerShape(14.dp)).clickable { onSelect(i) }.padding(horizontal = 12.dp, vertical = 4.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Icon(icons[i], null, tint = color, modifier = Modifier.size(25.dp))
                    Text(label, color = color, fontSize = 10.5.sp, fontWeight = if (active) FontWeight.ExtraBold else FontWeight.SemiBold, maxLines = 1)
                }
            }
        }
    }
}

/** Text field used by every form: rounded like the design, one place to change it. */
@Composable
fun FormField(label: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier.fillMaxWidth(), number: Boolean = false, password: Boolean = false, ltr: Boolean = false, singleLine: Boolean = true) {
    OutlinedTextField(
        value, onChange, label = { Text(label) }, singleLine = singleLine, shape = RoundedCornerShape(18.dp), modifier = modifier,
        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = when { number -> androidx.compose.ui.text.input.KeyboardType.Number; password -> androidx.compose.ui.text.input.KeyboardType.Password; ltr -> androidx.compose.ui.text.input.KeyboardType.Email; else -> androidx.compose.ui.text.input.KeyboardType.Text }),
        visualTransformation = if (password) androidx.compose.ui.text.input.PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
        textStyle = if (ltr) LocalTextStyle.current.copy(textDirection = androidx.compose.ui.text.style.TextDirection.Ltr) else LocalTextStyle.current,
    )
}

/** A white rounded card, the container of every section on the new pages. */
@Composable
fun SectionCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier.fillMaxWidth(), shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
    ) { Column(Modifier.padding(16.dp), content = content) }
}

/** A row of single-choice chips (clinic picker, booking filter). */
@Composable
fun ChipRow(options: List<String>, selected: Int, onSelect: (Int) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        options.forEachIndexed { i, label ->
            val sel = i == selected
            Box(
                Modifier.clip(RoundedCornerShape(50)).background(if (sel) Brand else MaterialTheme.colorScheme.surface)
                    .border(1.dp, if (sel) Brand else MaterialTheme.colorScheme.outline, RoundedCornerShape(50))
                    .clickable { onSelect(i) }.padding(horizontal = 16.dp, vertical = 9.dp),
            ) { Text(label, color = if (sel) Color.White else MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp) }
        }
    }
}

private val arMonths = listOf("يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر")
/** "2026-12-09" (or "2026-12-09 10:00") as "9 ديسمبر 2026". Digits and dashes flip in right-to-left text, a month name does not. */
fun prettyDate(s: String?): String {
    val d = s?.take(10).orEmpty()
    if (d.length < 10 || d[4] != '-') return s.orEmpty()
    val m = d.substring(5, 7).toIntOrNull() ?: return d
    return "${d.substring(8, 10).trimStart('0')} ${arMonths.getOrElse(m - 1) { "" }} ${d.substring(0, 4)}"
}
