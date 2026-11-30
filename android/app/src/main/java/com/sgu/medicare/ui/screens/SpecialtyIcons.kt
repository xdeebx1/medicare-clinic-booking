package com.sgu.medicare.ui.screens

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp

/**
 * Line icons for the two specialties Material has no icon for (stethoscope, tooth).
 * Drawn on a 24 x 24 grid with the same 1.8 stroke as the Material outlined icons, so they sit with the rest.
 * The path strings are plain SVG path data.
 */
private fun lineIcon(name: String, vararg paths: String): ImageVector =
    ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f).apply {
        for (d in paths) addPath(
            pathData = PathParser().parsePathString(d).toNodes(),
            fill = null, stroke = SolidColor(Color.Black), strokeLineWidth = 1.8f,
            strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
        )
    }.build()

/** Stethoscope: two ear tips, the U-shaped tube, and the round chest piece on the right. */
val StethoscopeIcon: ImageVector = lineIcon(
    "Stethoscope",
    "M5 3v6a4 4 0 0 0 8 0V3",
    "M3.5 3H6.5M11.5 3H14.5",
    "M9 13v2.5a5 5 0 0 0 10 0V13.5",
    "M19 9.5a2 2 0 1 0 0.01 0",
)

/** Tooth: crown on top, two roots below. */
val ToothIcon: ImageVector = lineIcon(
    "Tooth",
    "M7.5 3.5c-2.6 0-4 2-4 4.3c0 2.2 1 3.4 1.6 5.4c.6 2 .6 7.3 2.2 7.3c1.6 0 1.4-4.6 3.2-4.6s1.6 4.6 3.2 4.6c1.6 0 1.6-5.3 2.2-7.3c.6-2 1.6-3.2 1.6-5.4c0-2.3-1.4-4.3-4-4.3c-1.5 0-2.3.9-3.2.9s-1.7-.9-3.2-.9z",
)

/** Pregnant woman in profile: head, back line, round belly, two legs. */
val PregnancyIcon: ImageVector = lineIcon(
    "Pregnancy",
    "M10.5 4.2a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0",
    "M10.6 8.6c-1.3.4-1.9 1.5-1.9 3V15.5",
    "M12.6 8.6c2.4.5 4 2.3 4 4.7c0 2.1-1.3 3.4-3.2 3.7",
    "M10.4 15.5V21M13.3 17V21",
)
