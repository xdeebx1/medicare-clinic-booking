package com.sgu.medicare.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Mail
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.data.Api
import kotlinx.coroutines.launch
import com.sgu.medicare.R
import com.sgu.medicare.ui.AuthViewModel
import com.sgu.medicare.ui.theme.Brand
import com.sgu.medicare.ui.theme.BrandDark
import com.sgu.medicare.ui.theme.Ink2

@Composable
fun LoginScreen(vm: AuthViewModel, onRegister: () -> Unit) {
    val state = vm.state
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var showServer by remember { mutableStateOf(false) }
    var showForgot by remember { mutableStateOf(false) }
    var probe by remember { mutableStateOf<String?>(null) }
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var serverText by remember(state.serverUrl) { mutableStateOf(state.serverUrl) }

    Box(Modifier.fillMaxSize()) {
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding().verticalScroll(rememberScrollState())) {

        // Curved green header; the form card overlaps its bottom edge, like the mockup.
        Box(
            Modifier.fillMaxWidth().height(250.dp)
                .clip(RoundedCornerShape(bottomStart = 44.dp, bottomEnd = 44.dp))
                .background(Brush.verticalGradient(listOf(Brand, BrandDark)))
        ) {
            Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 24.dp).padding(top = 14.dp, bottom = 52.dp), verticalArrangement = Arrangement.SpaceBetween) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier.size(54.dp).clip(RoundedCornerShape(16.dp)).background(Color.White.copy(alpha = .18f)),
                        contentAlignment = Alignment.Center,
                    ) { androidx.compose.foundation.Image(painterResource(R.drawable.ic_launcher_foreground), null, Modifier.size(54.dp)) }
                    Spacer(Modifier.weight(1f))
                    ServerIconButton { showServer = true }
                    Spacer(Modifier.width(8.dp))
                    ThemeToggle(vm)
                }
                Column {
                    Text("أهلاً بيك تاني", color = Color.White, fontSize = 27.sp, fontWeight = FontWeight.ExtraBold)
                    Spacer(Modifier.height(2.dp))
                    Text("سجّل دخولك وكل مواعيدك مستنياك.", color = Color.White.copy(alpha = 0.85f), fontSize = 13.sp)
                }
            }
        }

        Card(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp).offset(y = (-34).dp),
            shape = RoundedCornerShape(26.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
            elevation = CardDefaults.cardElevation(defaultElevation = 8.dp)
        ) {
            Column(Modifier.padding(18.dp)) {
                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it; vm.clearError() },
                    label = { Text("البريد الإلكتروني") },
                    leadingIcon = { Icon(Icons.Outlined.Mail, null) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                    shape = RoundedCornerShape(18.dp),
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it; vm.clearError() },
                    label = { Text("كلمة السر") },
                    leadingIcon = { Icon(Icons.Outlined.Lock, null) },
                    trailingIcon = {
                        IconButton(onClick = { showPassword = !showPassword }) {
                            Icon(if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility, "إظهار كلمة السر")
                        }
                    },
                    singleLine = true,
                    visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    shape = RoundedCornerShape(18.dp),
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(Modifier.height(10.dp))
                Text("نسيت كلمة السر؟", color = Brand, fontWeight = FontWeight.Bold, fontSize = 13.sp,
                    modifier = Modifier.clickable { showForgot = true })

                if (state.error != null) {
                    Spacer(Modifier.height(10.dp))
                    Text(state.error, color = MaterialTheme.colorScheme.error, fontSize = 12.5.sp)
                }

                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = { vm.login(email, password) },
                    enabled = !state.loading,
                    shape = RoundedCornerShape(18.dp),
                    elevation = ButtonDefaults.buttonElevation(defaultElevation = 6.dp),
                    modifier = Modifier.fillMaxWidth().height(54.dp)
                ) {
                    if (state.loading) CircularProgressIndicator(Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp)
                    else Text("دخول", fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
                }
            }
        }

        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp).offset(y = (-14).dp), horizontalAlignment = Alignment.CenterHorizontally) {
            if (com.sgu.medicare.BuildConfig.DEMO) {
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(MaterialTheme.colorScheme.primaryContainer).padding(14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text("نسخة تجريبية بدون سيرفر", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = Brand)
                    Text("ادخل على أي شاشة بضغطة. البيانات جوّه التطبيق وبتترجع لأصلها لما تقفله.", fontSize = 12.sp, color = Ink2, textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 6.dp))
                    // Two rows of two: four buttons in one row were too narrow and clipped their labels.
                    listOf(listOf("مريض" to "ahmed@example.com", "أدمن" to "admin@medicare.test")).forEach { pair ->
                        Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            pair.forEach { (label, mail) ->
                                Button(onClick = { vm.login(mail, "demo") }, shape = RoundedCornerShape(14.dp), modifier = Modifier.weight(1f).height(46.dp)) { Text(label, fontWeight = FontWeight.ExtraBold, maxLines = 1) }
                            }
                        }
                    }
                }
                Spacer(Modifier.height(14.dp))
            }
            Spacer(Modifier.height(16.dp))
            Row {
                Text("ماعندكش حساب؟ ", color = Ink2, fontSize = 13.sp)
                Text("سجّل دلوقتي", color = Brand, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, modifier = Modifier.clickable(onClick = onRegister))
            }
            Spacer(Modifier.height(20.dp))
        }
    }

    if (showForgot) {
        Scrim(onTap = { showForgot = false }) {
            Text("نسيت كلمة السر؟", fontWeight = FontWeight.ExtraBold, fontSize = 19.sp, color = MaterialTheme.colorScheme.onSurface)
            Spacer(Modifier.height(10.dp))
            Text("استرجاع كلمة السر مش متاح في النسخة دي. كلّم إدارة العيادة تعملك كلمة جديدة.", fontSize = 13.5.sp, color = Ink2, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            Spacer(Modifier.height(18.dp))
            Button(onClick = { showForgot = false }, shape = RoundedCornerShape(20.dp), modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("تمام", fontWeight = FontWeight.ExtraBold, fontSize = 15.sp) }
        }
    }
    if (showServer) {
        Scrim(onTap = { showServer = false }) {
            Text("عنوان السيرفر", fontWeight = FontWeight.ExtraBold, fontSize = 19.sp, color = MaterialTheme.colorScheme.onSurface)
            Spacer(Modifier.height(8.dp))
            Text("على المحاكي سيبه زي ما هو. على موبايل حقيقي اكتب IP الكمبيوتر، مثال: http://192.168.1.20:3000", fontSize = 12.5.sp, color = Ink2, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            Spacer(Modifier.height(14.dp))
            OutlinedTextField(
                value = serverText, onValueChange = { serverText = it }, singleLine = true, shape = RoundedCornerShape(18.dp),
                textStyle = LocalTextStyle.current.copy(textDirection = androidx.compose.ui.text.style.TextDirection.Ltr),
                modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            )
            Spacer(Modifier.height(10.dp))
            OutlinedButton(
                onClick = { scope.launch { probe = "بنجرّب..."; probe = Api.probe(serverText.trim()) } },
                shape = RoundedCornerShape(20.dp), modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text("اختبار الاتصال", fontWeight = FontWeight.Bold) }
            probe?.let { Text("\u200E" + it, fontSize = 12.sp, color = Ink2, modifier = Modifier.padding(top = 8.dp)) }
            Spacer(Modifier.height(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = { showServer = false }, shape = RoundedCornerShape(20.dp), modifier = Modifier.weight(1f).height(52.dp)) { Text("إلغاء", fontWeight = FontWeight.Bold) }
                Button(onClick = { vm.setServer(serverText); showServer = false }, shape = RoundedCornerShape(20.dp), modifier = Modifier.weight(1f).height(52.dp)) { Text("حفظ", fontWeight = FontWeight.ExtraBold) }
            }
        }
    }
    }
}
