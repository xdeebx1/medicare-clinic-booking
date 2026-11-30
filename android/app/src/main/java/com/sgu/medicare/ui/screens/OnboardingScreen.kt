package com.sgu.medicare.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sgu.medicare.R
import com.sgu.medicare.ui.Pill
import com.sgu.medicare.ui.theme.Brand
import com.sgu.medicare.ui.theme.Ink2
import kotlinx.coroutines.launch

private data class Page(val img: Int, val tag: String, val title: String, val body: String)

/** Two intro pages shown once, before the first login. Swipe or tap the button. */
@Composable
fun OnboardingScreen(onDone: () -> Unit) {
    val pages = listOf(
        Page(R.drawable.clinic_nile, "عيادات معتمدة", "احجز مع دكتور\nفي أقل من دقيقة", "اختار التخصص، شوف المواعيد المتاحة، واحجز في ثانية. كل مواعيدك وتقييماتك في مكان واحد."),
        Page(R.drawable.doc_salma, "تقييمات حقيقية", "اختار دكتورك\nوإنت مطمن", "شوف خبرة كل دكتور وتقييمات المرضى وسعر الكشف قبل ما تحجز، وبعد الزيارة قيّم تجربتك."),
    )
    val pager = rememberPagerState(pageCount = { pages.size })
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        HorizontalPager(pager, Modifier.weight(1f)) { i ->
            val p = pages[i]
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.fillMaxWidth().weight(1.15f)) {
                    Image(painterResource(p.img), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop, alignment = Alignment.TopCenter)
                    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xE6085F53)))))
                    Column(Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(horizontal = 24.dp, vertical = 26.dp)) {
                        Pill(p.tag, Color.White.copy(alpha = .22f), Color.White)
                        Spacer(Modifier.height(10.dp))
                        Text(p.title, color = Color.White, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 40.sp)
                    }
                }
                Column(Modifier.weight(0.85f).padding(horizontal = 24.dp, vertical = 22.dp)) {
                    Text(p.body, color = Ink2, fontSize = 15.sp, lineHeight = 26.sp)
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 24.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            repeat(pages.size) { i ->
                Box(Modifier.height(7.dp).width(if (pager.currentPage == i) 26.dp else 7.dp).clip(CircleShape).background(if (pager.currentPage == i) Brand else MaterialTheme.colorScheme.outline))
            }
            Spacer(Modifier.weight(1f))
            if (pager.currentPage < pages.size - 1) Text("تخطي", color = Ink2, fontWeight = FontWeight.Bold, fontSize = 13.sp, modifier = Modifier.clickable(onClick = onDone))
        }
        Spacer(Modifier.height(14.dp))
        Button(
            onClick = { if (pager.currentPage < pages.size - 1) scope.launch { pager.animateScrollToPage(pager.currentPage + 1) } else onDone() },
            shape = RoundedCornerShape(18.dp),
            elevation = ButtonDefaults.buttonElevation(defaultElevation = 6.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).height(54.dp),
        ) { Text(if (pager.currentPage < pages.size - 1) "التالي" else "يلا نبدأ", fontSize = 16.sp, fontWeight = FontWeight.ExtraBold) }
        Spacer(Modifier.navigationBarsPadding().height(22.dp))
    }
}
