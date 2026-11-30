package com.sgu.medicare.ui.logo

import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

/**
 * The ribbon-M. [t] is time in seconds on the splash timeline:
 * each piece traces its outline (staggered), then its gradient fades in.
 * [scale] is the breathing factor around the logo centre.
 */
@Composable
fun MediCareLogo(modifier: Modifier, t: Float = 99f, scale: Float = 1f) {
    val parsed = remember { LogoPieces.all.map { PathParser().parsePathString(it.path).toPath() } }
    Canvas(modifier) {
        // the artwork's bounding box (about 200..870 x 320..720) is centred in the canvas
        val k = size.minDimension / 700f
        withTransform({
            translate(size.width / 2f, size.height / 2f)
            scale(k * scale, k * scale, pivot = Offset.Zero)
            translate(-536f, -520f)
        }) {
            LogoPieces.all.forEachIndexed { i, piece ->
                val fill = ((t - (2.4f + i * 0.12f)) / 0.9f).coerceIn(0f, 1f)
                val draw = ((t - i * 0.28f) / 1.6f).coerceIn(0f, 1f)
                val path = parsed[i]
                if (fill > 0f) {
                    val brush = Brush.linearGradient(
                        colorStops = piece.stops.map { it.first to Color(it.second) }.toTypedArray(),
                        start = Offset(piece.x1, piece.y1), end = Offset(piece.x2, piece.y2),
                    )
                    drawPath(path, brush, alpha = fill)
                }
                if (fill < 1f && draw > 0f) {
                    val m = PathMeasure().apply { setPath(path, false) }
                    val seg = Path()
                    m.getSegment(0f, m.length * FastOutSlowInEasing.transform(draw), seg, true)
                    drawPath(seg, Color(0xFF3EF0B5), alpha = 1f - fill, style = Stroke(5f, cap = StrokeCap.Round))
                }
            }
        }
    }
}

/** Splash: outlines draw (0-3s), colour fills, logo breathes, name fades in; calls [onDone] at about 6s. */
@Composable
fun SplashScreen(onDone: () -> Unit) {
    var t by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(Unit) {
        val start = withFrameNanos { it }
        while (t < 6f) {
            withFrameNanos { t = (it - start) / 1_000_000_000f }
        }
        delay(150)
        onDone()
    }
    val breathe = if (t > 4f) 1f + 0.03f * (1f - kotlin.math.cos((t - 4f) * Math.PI.toFloat())) else 1f
    val name = ((t - 4.2f) / 0.8f).coerceIn(0f, 1f)
    Box(Modifier.fillMaxSize().background(Color(0xFF06201B)), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            MediCareLogo(Modifier.size(260.dp), t = t, scale = breathe)
            Spacer(Modifier.height(24.dp))
            Text(
                "MediCare", color = Color.White.copy(alpha = name), fontSize = 34.sp, fontWeight = FontWeight.ExtraBold,
                modifier = Modifier.offset(y = ((1f - name) * 12).dp),
            )
        }
    }
}
