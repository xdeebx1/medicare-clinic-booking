package com.sgu.medicare.ui

import android.content.Context
import android.content.Intent
import android.graphics.*
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.core.content.FileProvider
import com.sgu.medicare.data.Visit
import java.io.File

/**
 * Draws a prescription with plain Canvas code so the same drawing becomes a PNG image or a one-page PDF.
 * The patient shares the file through the normal Android share sheet (FileProvider, from the app cache).
 */
object PrescriptionShare {
    private const val W = 1080

    private fun lines(v: Visit): List<Pair<String, Boolean>> = buildList {
        add("روشتة طبية" to true)
        add("${v.doctorName.orEmpty()} · ${v.specialty.orEmpty()}" to false)
        add(v.clinicName.orEmpty() to false)
        add("المريض: ${v.patientName.orEmpty()}   التاريخ: ${prettyDate(v.startsAt)}" to false)
        if (!v.complaint.isNullOrBlank()) add("الشكوى: ${v.complaint}" to false)
        add("التشخيص: ${v.diagnosis.orEmpty()}" to false)
        if (v.medicines.isNotEmpty()) add("الأدوية" to true)
        v.medicines.forEachIndexed { i, m -> add("${i + 1}. ${m.medicine}${m.dose?.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""}\n${m.timesPerDay} مرات يوميًا لمدة ${m.durationDays} يوم" to false) }
        if (!v.tests.isNullOrBlank()) add("التحاليل والأشعة: ${v.tests}" to false)
        if (!v.notes.isNullOrBlank()) add("ملاحظات الدكتور: ${v.notes}" to false)
        if (!v.followupDate.isNullOrBlank()) add("ميعاد المتابعة: ${prettyDate(v.followupDate)}" to false)
    }

    private fun draw(v: Visit, canvas: Canvas?, ): Int {
        val green = Color.parseColor("#0E9F6E")
        val body = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#1B2B27"); textSize = 40f }
        val head = TextPaint(body).apply { color = green; textSize = 50f; isFakeBoldText = true }
        var y = 80f
        canvas?.drawRect(0f, 0f, W.toFloat(), 40f, Paint().apply { color = green })
        for ((text, title) in lines(v)) {
            val layout = StaticLayout.Builder.obtain(text, 0, text.length, if (title) head else body, W - 120)
                .setAlignment(Layout.Alignment.ALIGN_NORMAL).setTextDirection(android.text.TextDirectionHeuristics.RTL).setLineSpacing(8f, 1f).build()
            canvas?.let { it.save(); it.translate(60f, y); layout.draw(it); it.restore() }
            y += layout.height + if (title) 22f else 30f
        }
        return y.toInt() + 60
    }

    fun image(v: Visit): Bitmap {
        val h = draw(v, null)
        return Bitmap.createBitmap(W, h, Bitmap.Config.ARGB_8888).also { bmp ->
            val c = Canvas(bmp); c.drawColor(Color.WHITE); draw(v, c)
        }
    }

    fun pdf(v: Visit, out: File) {
        val h = draw(v, null)
        val doc = PdfDocument()
        val page = doc.startPage(PdfDocument.PageInfo.Builder(W, h, 1).create())
        page.canvas.drawColor(Color.WHITE); draw(v, page.canvas)
        doc.finishPage(page)
        out.outputStream().use { doc.writeTo(it) }; doc.close()
    }

    /** Writes the file into cache/shared and opens the share sheet. Returns the file (also used by tests). */
    fun share(context: Context, v: Visit, asPdf: Boolean): File {
        val dir = File(context.cacheDir, "shared").apply { mkdirs() }
        val file = File(dir, "prescription-${v.appointmentId}.${if (asPdf) "pdf" else "png"}")
        if (asPdf) pdf(v, file) else file.outputStream().use { image(v).compress(Bitmap.CompressFormat.PNG, 100, it) }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = if (asPdf) "application/pdf" else "image/png"
            putExtra(Intent.EXTRA_STREAM, uri); addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(send, "مشاركة الروشتة").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return file
    }
}
