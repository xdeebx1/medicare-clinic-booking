package com.sgu.medicare.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.material3.darkColorScheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import com.sgu.medicare.R

// Palette sampled from the approved design mockups (deep teal over a soft green-grey white).
val Brand = Color(0xFF0E7C6B)
val BrandDark = Color(0xFF085F53)
val BrandLight = Color(0xFFE3F2EE)
val BgLight = Color(0xFFF5F8F7)
val InkLight = Color(0xFF10231F)
val Ink2Light = Color(0xFF6B7C77)
val Line = Color(0xFFDDE8E4)
val Amber = Color(0xFFB45309)
val AmberBg = Color(0xFFFEF3E2)

/** Cairo is the Arabic typeface used in the design. One variable file: each weight is set explicitly. */
@OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
private fun cairo(w: Int) = Font(
    R.font.cairo, FontWeight(w),
    variationSettings = androidx.compose.ui.text.font.FontVariation.Settings(androidx.compose.ui.text.font.FontVariation.weight(w)),
)
val Cairo = FontFamily(cairo(400), cairo(500), cairo(600), cairo(700), cairo(800))

private val LightColors = lightColorScheme(
    primary = Brand,
    onPrimary = Color.White,
    primaryContainer = BrandLight,
    onPrimaryContainer = BrandDark,
    background = BgLight,
    onBackground = InkLight,
    surface = Color.White,
    onSurface = InkLight,
    surfaceVariant = Color(0xFFE9F0ED),
    onSurfaceVariant = Ink2Light,
    outline = Line,
    error = Color(0xFFB3261E),
)

// Dark mode: same teal identity on deep green-black.
private val DarkColors = darkColorScheme(
    primary = Color(0xFF3FBFA5),
    onPrimary = Color(0xFF03211B),
    primaryContainer = Color(0xFF123A32),
    onPrimaryContainer = Color(0xFFD3F3EB),
    background = Color(0xFF0A1613),
    onBackground = Color(0xFFE5F2EE),
    surface = Color(0xFF12241F),
    onSurface = Color(0xFFE5F2EE),
    surfaceVariant = Color(0xFF1A3029),
    onSurfaceVariant = Color(0xFF9DB5AE),
    outline = Color(0xFF2B4A41),
    error = Color(0xFFFFB4AB),
)

/** Secondary text colour that follows light/dark. */
val Ink2: Color @Composable get() = MaterialTheme.colorScheme.onSurfaceVariant

/**
 * Material 3 has 15 text styles. Every one of them gets Cairo, so Arabic text
 * looks the same everywhere instead of falling back to the system font.
 */
private val AppTypography: Typography = Typography().let { t ->
    Typography(
        displayLarge = t.displayLarge.copy(fontFamily = Cairo),
        displayMedium = t.displayMedium.copy(fontFamily = Cairo),
        displaySmall = t.displaySmall.copy(fontFamily = Cairo),
        headlineLarge = t.headlineLarge.copy(fontFamily = Cairo),
        headlineMedium = t.headlineMedium.copy(fontFamily = Cairo),
        headlineSmall = t.headlineSmall.copy(fontFamily = Cairo),
        titleLarge = t.titleLarge.copy(fontFamily = Cairo),
        titleMedium = t.titleMedium.copy(fontFamily = Cairo),
        titleSmall = t.titleSmall.copy(fontFamily = Cairo),
        bodyLarge = t.bodyLarge.copy(fontFamily = Cairo),
        bodyMedium = t.bodyMedium.copy(fontFamily = Cairo),
        bodySmall = t.bodySmall.copy(fontFamily = Cairo),
        labelLarge = t.labelLarge.copy(fontFamily = Cairo),
        labelMedium = t.labelMedium.copy(fontFamily = Cairo),
        labelSmall = t.labelSmall.copy(fontFamily = Cairo),
    )
}

@Composable
fun MediCareTheme(mode: String = "system", content: @Composable () -> Unit) {
    val dark = when (mode) {
        "dark" -> true
        "light" -> false
        else -> androidx.compose.foundation.isSystemInDarkTheme()
    }
    MaterialTheme(
        colorScheme = if (dark) DarkColors else LightColors,
        typography = AppTypography,
        content = content,
    )
}
