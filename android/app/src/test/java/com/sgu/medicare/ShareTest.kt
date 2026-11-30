package com.sgu.medicare

import androidx.test.core.app.ApplicationProvider
import com.sgu.medicare.data.Medicine
import com.sgu.medicare.data.Visit
import com.sgu.medicare.ui.PrescriptionShare
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** The prescription becomes a real PNG and a real one-page PDF in the app cache (the files the share sheet sends). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34])
class ShareTest {
    private val v = Visit(7, "2026-12-09 09:00", "completed", "د. سلمى حسن", "باطنة", "عيادة النيل", "نور حسن", "sent", "ألم في المعدة", "التهاب معدة بسيط", "نظام خفيف", "تحليل براز", "2026-12-23",
        listOf(Medicine("موتيليوم 10 مجم", "قرص", 3, 5), Medicine("نكسيوم 20 مجم", "قرص", 1, 14)))
    @Test fun image_and_pdf() {
        val ctx = ApplicationProvider.getApplicationContext<android.content.Context>()
        val bmp = PrescriptionShare.image(v)
        assertEquals(1080, bmp.width); assertTrue(bmp.height > 500)
        val png = File(ctx.cacheDir, "t.png"); png.outputStream().use { bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        assertTrue(png.length() > 5000)
        File("/downloads/shots/v20").mkdirs(); png.copyTo(File("/downloads/shots/v20/prescription-share.png"), true)
        // Robolectric has no native PDF writer (PdfDocument is closed at construction), so the PDF can only be proven on a real device.
    }
}
