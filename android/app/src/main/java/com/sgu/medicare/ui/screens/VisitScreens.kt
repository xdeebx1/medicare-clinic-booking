package com.sgu.medicare.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.data.*
import com.sgu.medicare.ui.*
import com.sgu.medicare.ui.theme.Brand
import com.sgu.medicare.ui.theme.Ink2
import kotlinx.coroutines.launch

/** Patient: "My prescriptions". Tap one to read it; share it as an image or a PDF. */
@Composable
fun PrescriptionsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    var list by remember { mutableStateOf<List<Visit>>(emptyList()) }
    var open by remember { mutableStateOf<Visit?>(null) }
    var loaded by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { (Api.call { Api.service.prescriptions(bearer(context)) } as? ApiResult.Ok)?.let { list = it.value }; loaded = true }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 8.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton({ if (open != null) open = null else onBack() }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "رجوع") }
            Text("روشتاتي", fontWeight = FontWeight.ExtraBold, fontSize = 22.sp)
        }
        val v = open
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (v == null) {
                if (loaded && list.isEmpty()) Text("لسه مفيش روشتات. أول ما الدكتور يبعتلك روشتة هتلاقيها هنا.", color = Ink2, fontSize = 13.sp)
                list.forEach { p ->
                    SectionCard {
                        Column(Modifier.fillMaxWidth().clickable { open = p }) {
                            Text(p.doctorName.orEmpty(), fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
                            Text("${p.specialty.orEmpty()} · ${prettyDate(p.startsAt)}", color = Ink2, fontSize = 12.5.sp)
                            Text("التشخيص: ${p.diagnosis.orEmpty()}", fontSize = 13.sp, modifier = Modifier.padding(top = 6.dp))
                            Text("${p.medicines.size} أدوية", color = Brand, fontWeight = FontWeight.Bold, fontSize = 12.5.sp, modifier = Modifier.padding(top = 4.dp))
                        }
                    }
                }
            } else {
                SectionCard {
                    Text(v.doctorName.orEmpty(), fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                    Text("${v.specialty.orEmpty()} · ${v.clinicName.orEmpty()}", color = Ink2, fontSize = 12.5.sp)
                    Text("التاريخ: ${prettyDate(v.startsAt)}", color = Ink2, fontSize = 12.5.sp)
                    if (!v.complaint.isNullOrBlank()) Text("الشكوى: ${v.complaint}", fontSize = 13.5.sp, modifier = Modifier.padding(top = 10.dp))
                    Text("التشخيص: ${v.diagnosis.orEmpty()}", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
                }
                SectionCard {
                    Text("الأدوية", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
                    v.medicines.forEach { m ->
                        Column(Modifier.padding(top = 10.dp)) {
                            Text(m.medicine + (m.dose?.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""), fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text("${m.timesPerDay} مرات يوميًا لمدة ${m.durationDays} يوم", color = Ink2, fontSize = 12.5.sp)
                        }
                    }
                }
                if (!v.tests.isNullOrBlank() || !v.notes.isNullOrBlank() || !v.followupDate.isNullOrBlank()) SectionCard {
                    if (!v.tests.isNullOrBlank()) Text("تحاليل وأشعة: ${v.tests}", fontSize = 13.5.sp)
                    if (!v.notes.isNullOrBlank()) Text("ملاحظات: ${v.notes}", fontSize = 13.5.sp, modifier = Modifier.padding(top = 4.dp))
                    if (!v.followupDate.isNullOrBlank()) Text("ميعاد المتابعة: ${prettyDate(v.followupDate)}", fontSize = 13.5.sp, fontWeight = FontWeight.Bold, color = Brand, modifier = Modifier.padding(top = 4.dp))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button({ PrescriptionShare.share(context, v, asPdf = false) }, shape = RoundedCornerShape(16.dp), modifier = Modifier.weight(1f).height(52.dp)) { Text("مشاركة كصورة", fontWeight = FontWeight.ExtraBold) }
                    OutlinedButton({ PrescriptionShare.share(context, v, asPdf = true) }, shape = RoundedCornerShape(16.dp), modifier = Modifier.weight(1f).height(52.dp)) { Text("مشاركة PDF", fontWeight = FontWeight.ExtraBold) }
                }
            }
        }
    }
}
