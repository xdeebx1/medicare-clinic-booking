package com.sgu.medicare.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Mail
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Phone
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import com.sgu.medicare.R
import com.sgu.medicare.ui.theme.Brand
import com.sgu.medicare.ui.theme.BrandDark
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.ui.AuthViewModel
import com.sgu.medicare.ui.theme.Ink2

@Composable
fun RegisterScreen(vm: AuthViewModel, onBack: () -> Unit) {
    val state = vm.state
    var fullName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    val shape = RoundedCornerShape(18.dp)

    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding().verticalScroll(rememberScrollState())) {
        Box(
            Modifier.fillMaxWidth().height(200.dp)
                .clip(RoundedCornerShape(bottomStart = 44.dp, bottomEnd = 44.dp))
                .background(Brush.verticalGradient(listOf(Brand, BrandDark)))
        ) {
            Column(Modifier.fillMaxSize().statusBarsPadding().padding(horizontal = 24.dp).padding(top = 14.dp, bottom = 44.dp), verticalArrangement = Arrangement.SpaceBetween) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(54.dp).clip(RoundedCornerShape(16.dp)).background(Color.White.copy(alpha = .18f)), contentAlignment = Alignment.Center) {
                        androidx.compose.foundation.Image(painterResource(R.drawable.ic_launcher_foreground), null, Modifier.size(54.dp))
                    }
                    Spacer(Modifier.weight(1f))
                    GlassBack(onBack)
                }
                Column {
                    Text("اعمل حسابك في دقيقة", color = Color.White, fontSize = 25.sp, fontWeight = FontWeight.ExtraBold)
                    Text("بعد كده تحجز مع أي دكتور وتعرف مواعيدك.", color = Color.White.copy(alpha = .85f), fontSize = 13.sp)
                }
            }
        }
        Card(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp).offset(y = (-30).dp),
            shape = RoundedCornerShape(26.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
            elevation = CardDefaults.cardElevation(defaultElevation = 8.dp),
        ) {
            Column(Modifier.padding(18.dp)) {
                OutlinedTextField(fullName, { fullName = it; vm.clearError() }, label = { Text("الاسم بالكامل") },
                    leadingIcon = { Icon(Icons.Outlined.Person, null) }, singleLine = true, shape = shape, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(email, { email = it; vm.clearError() }, label = { Text("الإيميل") },
                    leadingIcon = { Icon(Icons.Outlined.Mail, null) }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next), shape = shape, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(phone, { phone = it; vm.clearError() }, label = { Text("الموبايل (اختياري)") },
                    leadingIcon = { Icon(Icons.Outlined.Phone, null) }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Next), shape = shape, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(password, { password = it; vm.clearError() }, label = { Text("كلمة السر") },
                    leadingIcon = { Icon(Icons.Outlined.Lock, null) }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done), shape = shape, modifier = Modifier.fillMaxWidth())
                if (state.error != null) {
                    Spacer(Modifier.height(10.dp))
                    Text(state.error, color = MaterialTheme.colorScheme.error, fontSize = 12.5.sp)
                }
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = { vm.register(fullName, email, phone, password) },
                    enabled = !state.loading, shape = shape,
                    elevation = ButtonDefaults.buttonElevation(defaultElevation = 6.dp),
                    modifier = Modifier.fillMaxWidth().height(54.dp)
                ) {
                    if (state.loading) CircularProgressIndicator(Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp)
                    else Text("إنشاء الحساب", fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
                }
            }
        }
        Row(Modifier.fillMaxWidth().offset(y = (-10).dp), horizontalArrangement = Arrangement.Center) {
            Text("عندك حساب؟ ", color = Ink2, fontSize = 13.sp)
            Text("سجّل دخول", color = Brand, fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, modifier = Modifier.clickable(onClick = onBack))
        }
        Spacer(Modifier.height(20.dp))
    }
}

@Composable
private fun GlassBack(onBack: () -> Unit) {
    Box(
        Modifier.size(38.dp).clip(androidx.compose.foundation.shape.CircleShape).background(Color.White.copy(alpha = .16f)).clickable(onClick = onBack),
        contentAlignment = Alignment.Center,
    ) { Icon(Icons.AutoMirrored.Filled.ArrowForward, "رجوع", tint = Color.White, modifier = Modifier.size(20.dp)) }
}
