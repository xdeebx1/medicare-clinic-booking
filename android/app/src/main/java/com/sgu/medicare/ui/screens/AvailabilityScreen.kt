package com.sgu.medicare.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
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
import com.sgu.medicare.ui.theme.Brand
import com.sgu.medicare.ui.theme.Ink2
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

private val dayNames = listOf("الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت")

private fun clock(t: String): String {
    val h = t.substringBefore(':').toIntOrNull() ?: return t
    return "${if (h % 12 == 0) 12 else h % 12}:${t.substringAfter(':')} ${if (h < 12) "ص" else "م"}"
}

/** Doctor's weekly working hours (mockup 16). One block per day; the switch opens or closes the day. */
@Composable
fun AvailabilityScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var days by remember { mutableStateOf<List<DayHours>>(emptyList()) }
    var message by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    suspend fun token() = "Bearer " + SessionStore(context).token.first().orEmpty()

    LaunchedEffect(Unit) {
        when (val r = Api.call { Api.service.myHours(token()) }) {
            is ApiResult.Ok -> days = r.value
            is ApiResult.Failed -> message = r.message
        }
    }

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(20.dp, 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("مواعيد العمل", fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.onBackground, modifier = Modifier.weight(1f))
            Box(
                Modifier.size(46.dp).clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surface).clickable { onBack() },
                contentAlignment = Alignment.Center,
            ) { Text("›", fontSize = 26.sp, color = MaterialTheme.colorScheme.onSurface) }
        }
        Text("المواعيد اللي بتظهر للمرضى بتتحسب من الفترات دي.", color = Ink2, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 20.dp))
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            itemsIndexed(days, key = { _, d -> d.weekday }) { i, d ->
                Card(
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    elevation = CardDefaults.cardElevation(defaultElevation = if (d.enabled) 2.dp else 0.dp),
                ) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(dayNames[d.weekday], fontWeight = FontWeight.ExtraBold, fontSize = 15.sp,
                                color = if (d.enabled) MaterialTheme.colorScheme.onSurface else Ink2)
                            Text(
                                if (d.enabled) "${clock(d.startTime)} – ${clock(d.endTime)} · ${d.slotMinutes} دقيقة" else "مقفول",
                                color = Ink2, fontSize = 12.5.sp, modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                        Switch(checked = d.enabled, onCheckedChange = { on -> days = days.toMutableList().also { it[i] = d.copy(enabled = on) } })
                    }
                }
            }
        }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary, fontSize = 13.sp, modifier = Modifier.padding(20.dp, 0.dp)) }
        Surface(color = MaterialTheme.colorScheme.surface, shape = RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp)) {
            Button(
                onClick = {
                    scope.launch {
                        saving = true
                        message = when (val r = Api.call { Api.service.saveHours(token(), HoursBody(days)) }) {
                            is ApiResult.Ok -> "تم حفظ المواعيد"
                            is ApiResult.Failed -> r.message
                        }
                        saving = false
                    }
                },
                enabled = !saving && days.isNotEmpty(),
                shape = RoundedCornerShape(20.dp),
                modifier = Modifier.fillMaxWidth().navigationBarsPadding().padding(22.dp).height(54.dp),
            ) { Text("حفظ التعديلات", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp) }
        }
    }
}
