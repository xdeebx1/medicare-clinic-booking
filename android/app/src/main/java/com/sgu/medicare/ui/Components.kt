package com.sgu.medicare.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.R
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
