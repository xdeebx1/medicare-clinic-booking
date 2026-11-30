package com.sgu.medicare.ui.screens

import androidx.compose.foundation.clickable
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.data.*
import com.sgu.medicare.ui.AuthViewModel
import com.sgu.medicare.ui.FormField
import com.sgu.medicare.ui.PersonAvatar
import com.sgu.medicare.ui.Pill
import com.sgu.medicare.ui.SectionCard
import com.sgu.medicare.ui.theme.Brand
import com.sgu.medicare.ui.theme.Ink2
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** "Authorization: Bearer ..." for the signed-in user. */
suspend fun bearer(context: android.content.Context) = "Bearer " + SessionStore(context).token.first().orEmpty()

/** The Arabic name of an account type. */
fun roleLabel(role: String) = when (role) { "doctor" -> "دكتور"; "secretary" -> "سكرتارية العيادة"; "admin" -> "مسؤول"; else -> "مريض" }

/** Shrinks a picked image to at most 480 px and re-encodes it as JPEG, so the upload stays far under the server's 250 KB limit. */
private fun shrink(context: android.content.Context, uri: android.net.Uri): String? {
    val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    var sample = 1
    while (bounds.outWidth / sample > 960 || bounds.outHeight / sample > 960) sample *= 2
    val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
    val scale = 480f / maxOf(bmp.width, bmp.height)
    val out = if (scale < 1f) Bitmap.createScaledBitmap(bmp, (bmp.width * scale).toInt(), (bmp.height * scale).toInt(), true) else bmp
    val stream = java.io.ByteArrayOutputStream()
    out.compress(Bitmap.CompressFormat.JPEG, 82, stream)
    return android.util.Base64.encodeToString(stream.toByteArray(), android.util.Base64.NO_WRAP)
}

/**
 * The profile of any signed-in user: picture, name, phone, email, account type, theme and logout.
 * [extra] lets the doctor tab add his own sections (fee, offer) under the personal ones.
 */
@Composable
fun ProfileContent(auth: AuthViewModel, extra: @Composable ColumnScope.() -> Unit = {}) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var me by remember { mutableStateOf<User?>(null) }
    var photo by remember { mutableStateOf<androidx.compose.ui.graphics.ImageBitmap?>(null) }
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var note by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    suspend fun loadPhoto(u: User) {
        photo = if (!u.hasPhoto) null else (Api.call { Api.service.photo(bearer(context), u.id).bytes() } as? ApiResult.Ok)?.value?.let {
            BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap()
        }
    }
    LaunchedEffect(Unit) {
        when (val r = Api.call { Api.service.me(bearer(context)) }) {
            is ApiResult.Ok -> { me = r.value; name = r.value.fullName; phone = r.value.phone.orEmpty(); loadPhoto(r.value) }
            is ApiResult.Failed -> note = r.message
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            busy = true
            val b64 = withContext(Dispatchers.IO) { runCatching { shrink(context, uri) }.getOrNull() }
            if (b64 == null) note = "مقدرتش أقرأ الصورة دي، جرّب صورة تانية"
            else when (val r = Api.call { Api.service.uploadPhoto(bearer(context), PhotoBody(b64)) }) {
                is ApiResult.Ok -> { note = "تم تغيير الصورة"; me?.let { m -> val u = m.copy(hasPhoto = true); me = u; loadPhoto(u) } }
                is ApiResult.Failed -> note = r.message
            }
            busy = false
        }
    }

    Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        SectionCard {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                PersonAvatar(name.ifBlank { auth.state.name }, 104, photo)
                Spacer(Modifier.height(10.dp))
                Text(name.ifBlank { auth.state.name }, fontWeight = FontWeight.ExtraBold, fontSize = 19.sp)
                Spacer(Modifier.height(4.dp))
                Pill(roleLabel(me?.role ?: auth.state.role), MaterialTheme.colorScheme.primaryContainer, Brand)
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(onClick = { picker.launch("image/*") }, enabled = !busy, shape = RoundedCornerShape(14.dp)) { Text(if (photo == null) "رفع صورة" else "تغيير الصورة", fontWeight = FontWeight.Bold) }
                    if (photo != null) TextButton(onClick = {
                        scope.launch {
                            when (val r = Api.call { Api.service.removePhoto(bearer(context)) }) {
                                is ApiResult.Ok -> { photo = null; me = me?.copy(hasPhoto = false); note = "تم حذف الصورة" }
                                is ApiResult.Failed -> note = r.message
                            }
                        }
                    }) { Text("حذف الصورة", color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold) }
                }
            }
        }
        SectionCard {
            Text("بياناتي", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
            Spacer(Modifier.height(10.dp))
            FormField("الاسم", name, { name = it })
            Spacer(Modifier.height(10.dp))
            FormField("رقم الموبايل", phone, { phone = it }, number = true, ltr = true)
            Spacer(Modifier.height(10.dp))
            Text("الإيميل", color = Ink2, fontSize = 12.sp)
            Text("\u200E" + me?.email.orEmpty(), fontWeight = FontWeight.Bold, fontSize = 14.sp)
            note?.let { Text(it, color = Brand, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 10.dp)) }
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = {
                    scope.launch {
                        when (val r = Api.call { Api.service.updateMe(bearer(context), UpdateMeBody(name.trim(), phone.trim().ifBlank { null })) }) {
                            is ApiResult.Ok -> { me = r.value; auth.renamed(r.value.fullName); note = "تم حفظ التعديلات" }
                            is ApiResult.Failed -> note = r.message
                        }
                    }
                },
                shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text("حفظ التعديلات", fontWeight = FontWeight.ExtraBold) }
        }
        extra()
        val label = when (auth.state.themeMode) { "light" -> "فاتح"; "dark" -> "داكن"; else -> "تلقائي" }
        SectionCard {
            Text("المظهر", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
            Spacer(Modifier.height(10.dp))
            OutlinedButton(onClick = { auth.cycleTheme() }, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth().height(50.dp)) {
                Text("المظهر الحالي: $label (اضغط للتغيير)", fontWeight = FontWeight.Bold)
            }
        }
        Button(
            onClick = { auth.logout() }, shape = RoundedCornerShape(18.dp),
            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.errorContainer, contentColor = MaterialTheme.colorScheme.error),
            modifier = Modifier.fillMaxWidth().height(52.dp),
        ) { Text("تسجيل الخروج", fontWeight = FontWeight.ExtraBold) }
    }
}

/** The patient's "حسابي" tab: a full page with the green header and the profile under it. */
@Composable
fun ProfileScreen(auth: AuthViewModel, onPrescriptions: () -> Unit = {}) {
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).verticalScroll(rememberScrollState())) {
        Text("حسابي", fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.statusBarsPadding().padding(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 0.dp))
        Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 12.dp)) {
            SectionCard(Modifier.clickable { onPrescriptions() }) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("روشتاتي", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
                        Text("الروشتات اللي بعتها الدكتور بعد الكشف", color = Ink2, fontSize = 12.sp)
                    }
                    Text("‹", color = Brand, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
                }
            }
        }
        ProfileContent(auth)
        Spacer(Modifier.height(16.dp))
    }
}
