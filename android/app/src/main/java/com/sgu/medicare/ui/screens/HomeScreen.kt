package com.sgu.medicare.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.R
import com.sgu.medicare.data.Clinic
import com.sgu.medicare.data.Doctor
import com.sgu.medicare.data.Nearby
import com.sgu.medicare.data.NearDoctor
import com.sgu.medicare.ui.*
import com.sgu.medicare.ui.theme.Amber
import com.sgu.medicare.ui.theme.AmberBg
import com.sgu.medicare.ui.theme.Brand
import com.sgu.medicare.ui.theme.BrandDark
import com.sgu.medicare.ui.theme.Ink2

private data class Spec(val label: String, val icon: ImageVector, val query: String, val tint: Color, val bg: Color)

private val specs = listOf(
    Spec("باطنة", StethoscopeIcon, "باطنة", Color(0xFF0E7C6B), Color(0xFFE3F2EE)),
    Spec("أطفال", Icons.Outlined.ChildCare, "أطفال", Color(0xFF3B6FD4), Color(0xFFE6EEFC)),
    Spec("جلدية", Icons.Outlined.BackHand, "جلدية", Color(0xFFC77A12), Color(0xFFFDF0DC)),
    Spec("أسنان", ToothIcon, "أسنان", Color(0xFF0E7C6B), Color(0xFFE3F2EE)),
    Spec("نسا وتوليد", PregnancyIcon, "نسا", Color(0xFF7A4FD6), Color(0xFFEFE8FB)),
    Spec("قلب", Icons.Outlined.MonitorHeart, "قلب", Color(0xFF0E7C6B), Color(0xFFE3F2EE)),
    Spec("عظام", Icons.Outlined.Accessibility, "عظام", Color(0xFF3B6FD4), Color(0xFFE6EEFC)),
    Spec("عيون", Icons.Outlined.Visibility, "عيون", Color(0xFFC77A12), Color(0xFFFDF0DC)),
)

@Composable
fun HomeScreen(
    auth: AuthViewModel,
    home: HomeViewModel,
    onOpenDoctor: (Int) -> Unit,
) {
    val state = home.state
    // Load (and reload) whenever the server address changes: at start once the saved address is read, and after Save in the server sheet.
    androidx.compose.runtime.LaunchedEffect(auth.state.serverUrl) { home.refresh() }
    val context = androidx.compose.ui.platform.LocalContext.current
    val permissionLauncher = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { home.onPermission(it) }

    LazyColumn(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        // Green header with greeting, avatar, bell and the search field.
        item {
            Column(
                Modifier.fillMaxWidth()
                    .clip(RoundedCornerShape(bottomStart = 36.dp, bottomEnd = 36.dp))
                    .background(Brush.verticalGradient(listOf(Brand, BrandDark)))
                    .statusBarsPadding()
                    .padding(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 22.dp)
            ) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("صباح الخير", color = Color.White.copy(alpha = .85f), fontSize = 12.5.sp)
                        Text(auth.state.name.ifBlank { "أهلاً بيك" }, color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold)
                    }
                    GlassButton(onClick = {}) { Icon(Icons.Outlined.NotificationsNone, "الإشعارات", tint = Color.White) }
                    Spacer(Modifier.width(10.dp))
                    CircleImage(if (auth.state.name.contains("أحمد") || auth.state.name.contains("Ahmed")) R.drawable.patient_ahmed else null, 50)
                }
                Spacer(Modifier.height(16.dp))
                OutlinedTextField(
                    value = state.query,
                    onValueChange = home::onQueryChange,
                    placeholder = { Text("دوّر على دكتور أو تخصص", fontSize = 13.sp) },
                    leadingIcon = { Icon(Icons.Outlined.Search, null) },
                    trailingIcon = {
                        Box(Modifier.padding(end = 6.dp).size(40.dp).clip(RoundedCornerShape(12.dp)).background(Brand), contentAlignment = Alignment.Center) {
                            Icon(Icons.Outlined.Tune, "فلتر", tint = Color.White, modifier = Modifier.size(20.dp))
                        }
                    },
                    singleLine = true,
                    shape = RoundedCornerShape(20.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = MaterialTheme.colorScheme.surface,
                        unfocusedContainerColor = MaterialTheme.colorScheme.surface,
                        focusedBorderColor = Color.Transparent,
                        unfocusedBorderColor = Color.Transparent,
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        if (state.loading) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
        if (state.error != null) item {
            Text(state.error, color = MaterialTheme.colorScheme.error, fontSize = 12.5.sp, modifier = Modifier.padding(20.dp))
        }

        // 2 rows x 4 specialty tiles. Tapping one searches for it.
        item {
            Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                specs.chunked(4).forEach { row ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        row.forEach { s -> SpecTile(s, Modifier.weight(1f)) { home.onQueryChange(s.query) } }
                    }
                }
            }
        }

        // "Nearest to you": only a suggestion. The full doctors list below is never filtered by it.
        item { NearbySection(state, onAsk = {
            if (Nearby.hasPermission(context)) home.onPermission(true) else permissionLauncher.launch(android.Manifest.permission.ACCESS_COARSE_LOCATION)
        }, onOpenDoctor = onOpenDoctor) }

        if (state.doctors.isNotEmpty()) {
            item { SectionHeader("دكاترة متاحين", "شوف الكل") { home.onQueryChange("") } }
            items(state.doctors) { d -> DoctorCard(d) { onOpenDoctor(d.id) } }
        }
        if (!state.loading && state.error == null && state.doctors.isEmpty() && state.clinics.isEmpty()) {
            item {
                Column(Modifier.fillMaxWidth().padding(top = 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("مفيش نتايج للبحث ده", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                    Spacer(Modifier.height(6.dp))
                    Text("جرّب اسم تخصص تاني، زي أطفال أو جلدية", color = Ink2, fontSize = 12.5.sp)
                }
            }
        }
        item { Spacer(Modifier.height(24.dp)) }
    }
}

@Composable
private fun SpecTile(s: Spec, modifier: Modifier, onClick: () -> Unit) {
    Card(
        modifier.clickable(onClick = onClick),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
    ) {
        Column(Modifier.fillMaxWidth().padding(vertical = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(if (MaterialTheme.colorScheme.background.luminance() < 0.5f) s.tint.copy(alpha = 0.20f) else s.bg), contentAlignment = Alignment.Center) {
                Icon(s.icon, null, tint = if (MaterialTheme.colorScheme.background.luminance() < 0.5f) androidx.compose.ui.graphics.lerp(s.tint, Color.White, 0.4f) else s.tint, modifier = Modifier.size(24.dp))
            }
            Spacer(Modifier.height(8.dp))
            Text(s.label, fontSize = 11.5.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1)
        }
    }
}

@Composable
private fun SectionHeader(title: String, action: String, onAction: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
        Text(action, color = Brand, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clickable(onClick = onAction))
    }
}

@Composable
private fun ClinicHero(clinic: Clinic) {
    Box(Modifier.padding(horizontal = 20.dp).padding(bottom = 6.dp).fillMaxWidth().height(150.dp).clip(RoundedCornerShape(26.dp))) {
        Image(painterResource(clinicPhoto(clinic.name)), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xCC062A24)))))
        Column(Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(16.dp)) {
            Text(clinic.name, color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
            Text("${clinic.address} · ${clinic.city}", color = Color.White.copy(alpha = .9f), fontSize = 12.sp)
        }
    }
}

@Composable
private fun DoctorCard(doctor: Doctor, km: Double? = null, onClick: () -> Unit) {
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 12.dp).clickable(onClick = onClick)
    ) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            DoctorAvatar(doctor.name, 76, 20, doctor.id)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(doctorTitle(doctor.name), fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
                    Spacer(Modifier.width(6.dp))
                    Icon(Icons.Filled.Verified, null, tint = Brand, modifier = Modifier.size(16.dp))
                }
                Spacer(Modifier.height(2.dp))
                Text("${doctor.specialty} · ${doctor.clinicName}", color = Ink2, fontSize = 12.sp)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Pill("${doctor.payable} ج.م", MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.colorScheme.onSurface)
                    if (doctor.discountPercent > 0) Pill("خصم ${doctor.discountPercent}%", MaterialTheme.colorScheme.primaryContainer, Brand)
                    if (doctor.rating != null) Pill("★ ${doctor.rating}", MaterialTheme.colorScheme.primaryContainer, Brand)
                    else Pill("جديد", if (MaterialTheme.colorScheme.background.luminance() < 0.5f) Amber.copy(alpha = 0.22f) else AmberBg, Amber)
                    if (km != null) Pill(kmText(km), MaterialTheme.colorScheme.primaryContainer, Brand)
                }
            }
        }
    }
}

private fun kmText(km: Double) = if (km < 1) "أقل من 1 كم" else "${"%.1f".format(java.util.Locale.US, km)} كم"

/** The "nearest to you" block: asks for permission, or shows the 3 nearest doctors, or explains why it is empty. */
@Composable
internal fun NearbySection(state: HomeUiState, onAsk: () -> Unit, onOpenDoctor: (Int) -> Unit) {
    SectionHeader("أقرب دكاترة ليك", "") {}
    when (state.nearbyStatus) {
        NearbyStatus.Ready -> {
            val near: List<NearDoctor> = state.here?.let { Nearby.rank(it, state.clinics, state.doctors) }.orEmpty().take(3)
            if (near.isEmpty()) NearbyNote("مفيش عيادات عليها موقع تحدد أقرب دكتور.", null, onAsk)
            else near.forEach { n -> DoctorCard(n.doctor, n.km) { onOpenDoctor(n.doctor.id) } }
        }
        NearbyStatus.Locating -> NearbyNote("بنحدد موقعك...", null, onAsk)
        NearbyStatus.Denied -> NearbyNote("مش هنقترح أقرب دكاترة من غير الموقع. كل الدكاترة لسه ظاهرين تحت، وتقدر تفعّل الموقع في أي وقت.", "فعّل الموقع", onAsk)
        NearbyStatus.NoFix -> NearbyNote("مقدرناش نحدد موقعك. افتح الموقع (GPS) في الموبايل وجرّب تاني.", "جرّب تاني", onAsk)
        NearbyStatus.NotAsked -> NearbyNote("اسمح بالموقع التقريبي عشان نقترح أقرب دكاترة ليك. موقعك بيفضل على موبايلك ومبنبعتهوش لأي سيرفر.", "اسمح بالموقع", onAsk)
    }
}

@Composable
private fun NearbyNote(text: String, button: String?, onClick: () -> Unit) {
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 12.dp),
    ) {
        Column(Modifier.padding(16.dp)) {
            Text(text, color = Ink2, fontSize = 13.sp, lineHeight = 20.sp)
            if (button != null) {
                Spacer(Modifier.height(12.dp))
                Button(onClick = onClick, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().height(48.dp)) { Text(button, fontWeight = FontWeight.ExtraBold) }
            }
        }
    }
}
