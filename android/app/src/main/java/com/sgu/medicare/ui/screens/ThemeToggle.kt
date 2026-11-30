package com.sgu.medicare.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.sgu.medicare.ui.AuthViewModel

@Composable
private fun GlassIcon(desc: String, onClick: () -> Unit, draw: androidx.compose.ui.graphics.drawscope.DrawScope.() -> Unit) {
    Box(
        Modifier.size(38.dp).clip(CircleShape).background(Color.White.copy(alpha = .16f))
            .clickable(onClick = onClick).semantics { contentDescription = desc },
        contentAlignment = Alignment.Center,
    ) { Canvas(Modifier.size(20.dp), onDraw = draw) }
}

/** Vector icon button: sun in dark mode, moon in light mode. One tap cycles the theme. */
@Composable
fun ThemeToggle(vm: AuthViewModel) {
    val dark = when (vm.state.themeMode) { "dark" -> true; "light" -> false; else -> androidx.compose.foundation.isSystemInDarkTheme() }
    GlassIcon(if (dark) "الوضع الفاتح" else "الوضع الداكن", { vm.cycleTheme() }) {
        val c = Color.White
        if (dark) {
            val r = size.minDimension * 0.22f
            drawCircle(c, r, center)
            for (i in 0 until 8) {
                val a = Math.toRadians(i * 45.0)
                val dx = Math.cos(a).toFloat(); val dy = Math.sin(a).toFloat()
                drawLine(c, center + Offset(dx, dy) * (r * 1.7f), center + Offset(dx, dy) * (r * 2.3f), strokeWidth = 2.2f)
            }
        } else {
            val full = Path().apply { addOval(androidx.compose.ui.geometry.Rect(center, size.minDimension * 0.46f)) }
            val cut = Path().apply { addOval(androidx.compose.ui.geometry.Rect(center + Offset(size.minDimension * 0.24f, -size.minDimension * 0.18f), size.minDimension * 0.4f)) }
            val moon = Path.combine(PathOperation.Difference, full, cut)
            drawPath(moon, c)
        }
    }
}

/** Discreet server-address button (stacked server icon). */
@Composable
fun ServerIconButton(onClick: () -> Unit) {
    GlassIcon("عنوان السيرفر", onClick) {
        val c = Color.White
        val w = size.width; val h = size.height
        val rh = h * 0.36f
        for (i in 0..1) {
            val top = h * 0.08f + i * (rh + h * 0.1f)
            drawRoundRect(c, Offset(0f, top), Size(w, rh), CornerRadius(4f), style = Stroke(2f))
            drawCircle(c, 2f, Offset(w * 0.22f, top + rh / 2))
        }
    }
}
