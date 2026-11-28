package dev.veilaudit.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

private val Ink = Color(0xFF18181B)
private val Muted = Color(0xFF71717A)
private val Line = Color(0xFFE7E7E9)
private val Pine = Color(0xFF2F6F5E)
private val PineSoft = Color(0xFFF1F7F5)
private val Danger = Color(0xFFDC2626)
private val Amber = Color(0xFFB45309)

private val SAMPLES = linkedMapOf(
    "Freelance contract (EN)" to Triple("Freelancer / Contractor", "United States", """INDEPENDENT CONTRACTOR SERVICES AGREEMENT
Client: Northstar FinTech Holdings LLC (Address: 1450 Market Street, Suite 900, San Francisco, CA 94102)
Contractor: Elena Rostova (Email: elena.rostova@designcraft.io, Phone: +1 (415) 555-0192, Tax ID: 123-45-6789)
Settlement Account IBAN: DE89 3704 0044 0532 0130 00

1. FEES: Fixed fee of $18,500.00. Client will remit payment within ninety (90) days after Client's sole and subjective acceptance.
2. IP: Contractor assigns all pre-existing tools and code libraries created by Elena Rostova to Client without compensation.
3. INDEMNIFICATION: Contractor indemnifies Northstar FinTech Holdings LLC from any and all claims without any monetary cap.
4. NON-COMPETE: 24 months, globally. The agreement automatically renews for 12-month terms."""),
    "Konut kira sözleşmesi (TR)" to Triple("Tenant / Renter", "Türkiye (TBK / KVKK)", """KONUT KİRA SÖZLEŞMESİ
Kiraya Veren: Mehmet Kaya (T.C. Kimlik No: 10000000146, Tel: 0532 555 01 92)
Kiracı: Ayşe Nur Yılmaz (Doğum Tarihi: 14.03.1994)
Kiralanan: Caferağa Mah. Moda Cad. No: 12/4 D:3 Kadıköy/İstanbul
Ödeme Hesabı: TR33 0006 1005 1978 6457 8413 26

1. Aylık kira bedeli 25.000 TL'dir ve her yıl en az %60 oranında artırılır.
2. Kiracı 75.000 TL depozito öder; depozito hiçbir koşulda iade edilmez.
3. Kiraya veren kiralanana önceden haber vermeksizin her zaman girebilir.
4. Kiracı sözleşme imzasıyla birlikte tarihsiz tahliye taahhüdü verir."""),
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            MaterialTheme(colorScheme = lightColorScheme(primary = Ink, surface = Color.White, background = Color(0xFFFAFAFA))) {
                Surface(Modifier.fillMaxSize(), color = Color(0xFFFAFAFA)) { AuditScreen() }
            }
        }
    }
}

@Composable
private fun AuditScreen() {
    val auditor = remember { HybridAuditor() }
    val scope = rememberCoroutineScope()
    var sample by remember { mutableStateOf(SAMPLES.keys.first()) }
    var text by remember { mutableStateOf(SAMPLES.getValue(sample).third) }
    var running by remember { mutableStateOf(false) }
    var outcome by remember { mutableStateOf<AuditOutcome?>(null) }
    var nano by remember { mutableStateOf<Boolean?>(null) }
    var showVeiled by remember { mutableStateOf(false) }
    val live = remember(text) { VeilVault.redact(text) }

    LaunchedEffect(Unit) { nano = auditor.nanoAvailable() }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).safeDrawingPadding().padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text("VeilAudit", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = Ink)
        Text("Find the risky clauses. Keep the names to yourself.", color = Muted, fontSize = 14.sp)
        Text(
            when (nano) {
                null -> "Checking Gemini Nano…"
                true -> "Gemini Nano is available on this phone"
                false -> "Gemini Nano isn't supported on this phone — the local vault protects you and Firebase AI Logic falls back to the cloud for triage"
            },
            color = if (nano == true) Pine else Muted, fontSize = 12.sp,
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SAMPLES.keys.forEach { key ->
                FilterChip(selected = key == sample, onClick = {
                    sample = key; text = SAMPLES.getValue(key).third; outcome = null; showVeiled = false
                }, label = { Text(key, fontSize = 12.sp) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = PineSoft,
                        selectedLabelColor = Pine,
                    ),
                )
            }
        }

        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("${live.vault.size} personal details veiled on this phone", color = Pine, fontSize = 13.sp, modifier = Modifier.weight(1f))
            TextButton(onClick = { showVeiled = !showVeiled }) { Text(if (showVeiled) "Original" else "What the cloud sees", fontSize = 12.sp) }
        }

        if (showVeiled) {
            Box(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(12.dp)).padding(14.dp)) {
                SelectionContainer {
                    Text(veiledAnnotated(live), fontFamily = FontFamily.Monospace, fontSize = 12.sp, lineHeight = 20.sp, color = Ink)
                }
            }
        } else {
            OutlinedTextField(
                value = text, onValueChange = { text = it; outcome = null },
                modifier = Modifier.fillMaxWidth().heightIn(min = 180.dp),
                textStyle = LocalTextStyle.current.copy(fontFamily = FontFamily.Monospace, fontSize = 12.sp),
            )
        }

        Button(
            onClick = {
                running = true; showVeiled = true
                val (role, jurisdiction, _) = SAMPLES.getValue(sample)
                scope.launch {
                    outcome = runCatching { auditor.run(text, role, jurisdiction) }.getOrElse {
                        AuditOutcome(live, emptyList(), "", "", "", null, null, emptyList(), null, null, it.message)
                    }
                    running = false
                }
            },
            enabled = !running && text.isNotBlank(),
            shape = RoundedCornerShape(50),
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) { Text(if (running) "Auditing…" else "Run hybrid audit") }

        if (running) LinearProgressIndicator(Modifier.fillMaxWidth(), color = Pine)

        outcome?.let { o -> Results(o) }
    }
}

private fun veiledAnnotated(r: RedactionResult) = buildAnnotatedString {
    val regex = Regex("\\[[A-Z_]+_\\d+]")
    var last = 0
    for (m in regex.findAll(r.redactedText)) {
        append(r.redactedText.substring(last, m.range.first))
        withStyle(SpanStyle(color = Pine, background = PineSoft, fontWeight = FontWeight.Medium)) { append(m.value) }
        last = m.range.last + 1
    }
    append(r.redactedText.substring(last))
}

@Composable
private fun Results(o: AuditOutcome) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Where each step ran", fontWeight = FontWeight.Medium, color = Ink, fontSize = 14.sp)
        o.stages.forEachIndexed { i, s ->
            Row(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(10.dp)).padding(12.dp)) {
                Column(Modifier.weight(1f)) {
                    Text("${i + 1}. ${s.label}", fontWeight = FontWeight.Medium, fontSize = 13.sp, color = Ink)
                    Text("${s.ranOn} · ${s.requestedMode}", color = if (s.ranOn.startsWith("Cloud")) Color(0xFF1D4ED8) else Pine, fontSize = 12.sp)
                    Text(s.note, color = Muted, fontSize = 11.sp)
                }
                Text("${s.millis} ms", color = Muted, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
            }
        }
        if (o.documentType.isNotBlank()) {
            Text(o.documentType, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = Ink)
            if (o.summary.isNotBlank()) Text(o.summary, color = Muted, fontSize = 13.sp)
        }
        o.riskScore?.let { score ->
            Row(verticalAlignment = Alignment.Bottom) {
                Text("$score", fontSize = 40.sp, fontWeight = FontWeight.SemiBold, color = if (score >= 70) Danger else if (score >= 40) Amber else Pine)
                Text(" /100 · ${o.cloudModel ?: ""}", color = Muted, fontSize = 12.sp, modifier = Modifier.padding(bottom = 8.dp))
            }
        }
        o.verdict?.let { Text(it, color = Ink, fontSize = 13.sp) }
        o.findings.forEach { f ->
            Column(Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(10.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("${f.severity} · ${f.title}", fontWeight = FontWeight.Medium, fontSize = 13.sp, color = if (f.severity == "High") Danger else Ink)
                Text(f.explanation, color = Muted, fontSize = 12.sp)
                Text("Suggested: ${f.counter}", color = Pine, fontSize = 12.sp)
            }
        }
        o.error?.let { Text(it, color = Danger, fontSize = 12.sp) }
        HorizontalDivider(color = Line)
        Text("Only the veiled text left this phone. Names, IDs and amounts were restored locally.", color = Muted, fontSize = 11.sp)
    }
}
