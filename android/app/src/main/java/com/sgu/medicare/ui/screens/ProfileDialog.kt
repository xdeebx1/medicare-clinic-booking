package com.sgu.medicare.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.ui.AuthViewModel
import com.sgu.medicare.ui.theme.Ink2

/** "حسابي" tab as a bottom sheet: who is signed in, the theme switch and logout. */
@Composable
fun ProfileDialog(auth: AuthViewModel, onClose: () -> Unit) {
    val label = when (auth.state.themeMode) { "light" -> "فاتح"; "dark" -> "داكن"; else -> "تلقائي" }
    Scrim(onTap = onClose) {
        Text(auth.state.name.ifBlank { "حسابي" }, fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = MaterialTheme.colorScheme.onSurface)
        Spacer(Modifier.height(16.dp))
        OutlinedButton(onClick = { auth.cycleTheme() }, shape = RoundedCornerShape(20.dp), modifier = Modifier.fillMaxWidth().height(52.dp)) {
            Text("المظهر: $label (اضغط للتغيير)", fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(10.dp))
        Button(
            onClick = { onClose(); auth.logout() }, shape = RoundedCornerShape(20.dp),
            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.errorContainer, contentColor = MaterialTheme.colorScheme.error),
            modifier = Modifier.fillMaxWidth().height(52.dp),
        ) { Text("تسجيل الخروج", fontWeight = FontWeight.ExtraBold) }
        Spacer(Modifier.height(6.dp))
        TextButton(onClick = onClose) { Text("إغلاق", color = Ink2) }
    }
}
