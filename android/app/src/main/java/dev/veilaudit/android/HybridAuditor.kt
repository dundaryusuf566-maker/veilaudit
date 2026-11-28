package dev.veilaudit.android

import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.ai.type.generationConfig
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

data class StageResult(val label: String, val requestedMode: String, val ranOn: String, val millis: Long, val note: String)

data class Finding(val severity: String, val title: String, val snippet: String, val explanation: String, val counter: String)

data class AuditOutcome(
    val redaction: RedactionResult,
    val stages: List<StageResult>,
    val documentType: String,
    val urgency: String,
    val summary: String,
    val riskScore: Int?,
    val verdict: String?,
    val findings: List<Finding>,
    val email: String?,
    val cloudModel: String?,
    val error: String?,
)

/**
 * Android port of the VeilAudit hybrid pipeline on Firebase AI Logic:
 * 1. Gemini Nano (ONLY_ON_DEVICE) + local vault redaction
 * 2. PREFER_ON_DEVICE triage (falls back to cloud on devices without Nano)
 * 3. ONLY_IN_CLOUD deep audit on the redacted text, behind a pre-flight leak gate
 * 4. Local re-hydration
 */
@OptIn(PublicPreviewAPI::class)
class HybridAuditor {
    private val ai = Firebase.ai(backend = GenerativeBackend.googleAI())

    private val jsonConfig = generationConfig {
        responseMimeType = "application/json"
        temperature = 0.25f
    }

    suspend fun nanoAvailable(): Boolean = OnDeviceBridge.isAvailable()

    suspend fun run(document: String, role: String, jurisdiction: String): AuditOutcome {
        val stages = ArrayList<StageResult>()
        val nano = nanoAvailable()

        // ---- Stage 1: on-device redaction ----------------------------------------------------
        var t = System.currentTimeMillis()
        val nanoEntities = if (nano) {
            runCatching {
                val text = OnDeviceBridge.generateOnDevice(
                    ai,
                    "Extract personal names, company names and street addresses from the text. " +
                        "Return ONLY JSON {\"entities\":[{\"value\":\"...\",\"category\":\"PARTY\"|\"ADDRESS\"}]}.\n\n" +
                        document.take(3500)
                )
                parseEntities(text)
            }.getOrDefault(emptyList())
        } else emptyList()
        val redaction = VeilVault.redact(document, nanoEntities)
        stages += StageResult(
            "PII Vault", "ONLY_ON_DEVICE", if (nano) "On-device · Nano" else "On-device · local vault",
            System.currentTimeMillis() - t,
            "Vaulted ${redaction.vault.size} values" + if (nano) " (${nanoEntities.size} from Gemini Nano)" else " (Gemini Nano not available on this phone)",
        )

        // ---- Stage 2: hybrid triage ------------------------------------------------------------
        t = System.currentTimeMillis()
        val triageInstructions = "Classify this anonymized document. Return ONLY JSON " +
            "{\"documentType\":\"...\",\"urgency\":\"Low|Medium|High\",\"summary\":\"...\"}. Placeholders like [PARTY_1] are already anonymized."
        val triagePrompt = "$triageInstructions\n\n${redaction.redactedText.take(3500)}"
        val gate1 = VeilVault.verifyZeroLeakage(triagePrompt, redaction.vault, triageInstructions)
        if (gate1.isNotEmpty()) {
            return fail(redaction, stages, "Pre-flight leak gate blocked triage (${gate1.size} values).")
        }
        var docType = "Document"
        var urgency = "Medium"
        var summary = ""
        var triageRanOn: String
        try {
            val res = OnDeviceBridge.generatePreferOnDevice(ai, "gemini-3.5-flash-lite", jsonConfig, triagePrompt)
            triageRanOn = if (res.second) "On-device · Nano" else "Cloud · App Check"
            val j = JSONObject(stripFences(res.first))
            docType = j.optString("documentType", docType)
            urgency = j.optString("urgency", urgency)
            summary = j.optString("summary", "")
        } catch (e: Exception) {
            triageRanOn = "Skipped"
            summary = "Triage unavailable: ${e.message}"
        }
        stages += StageResult("Triage", "PREFER_ON_DEVICE", triageRanOn, System.currentTimeMillis() - t,
            if (nano) "Gemini Nano on this phone" else "No Nano on this phone → Firebase AI Logic fell back to the cloud (redacted text only)")

        // ---- Stage 3: cloud deep audit ---------------------------------------------------------
        t = System.currentTimeMillis()
        val auditInstructions = """
            You are VeilAudit, a legal & billing risk auditor advocating for the user's perspective: $role.
            Jurisdiction: $jurisdiction. Answer in the document's language.
            Keep all placeholders like [PARTY_1] verbatim. Return ONLY JSON:
            {"overallRiskScore":0-100,"verdict":"...","findings":[{"severity":"High|Medium|Low","clauseTitle":"...","quotedSnippet":"...","riskExplanation":"...","suggestedCounterClause":"..."}],"negotiationEmailDraft":"..."}
            Identify 3 to 5 concrete risks.
        """.trimIndent()
        val auditPrompt = "$auditInstructions\n\n${redaction.redactedText}"
        val gate2 = VeilVault.verifyZeroLeakage(auditPrompt, redaction.vault, auditInstructions)
        if (gate2.isNotEmpty()) {
            return fail(redaction, stages, "Pre-flight leak gate blocked the cloud audit (${gate2.size} values).")
        }
        var report: JSONObject? = null
        var usedModel: String? = null
        var error: String? = null
        for ((modelName, timeout) in listOf("gemini-3.5-flash-lite" to 60_000L, "gemini-3.6-flash" to 60_000L)) {
            try {
                val model = ai.generativeModel(modelName = modelName, generationConfig = jsonConfig)
                val text = withTimeoutOrNull(timeout) { model.generateContent(auditPrompt).text }
                if (text != null) {
                    report = JSONObject(stripFences(text)); usedModel = modelName; break
                }
            } catch (e: Exception) {
                error = e.message
            }
        }
        stages += StageResult("Cloud audit", "ONLY_IN_CLOUD", if (report != null) "Cloud · App Check" else "Skipped",
            System.currentTimeMillis() - t, usedModel?.let { "$it analysed the redacted text" } ?: "Cloud unavailable: $error")

        // ---- Stage 4: local re-hydration -------------------------------------------------------
        t = System.currentTimeMillis()
        val findings = ArrayList<Finding>()
        report?.optJSONArray("findings")?.let { arr ->
            for (i in 0 until arr.length()) {
                val f = arr.optJSONObject(i) ?: continue
                findings += Finding(
                    f.optString("severity", "Medium"),
                    VeilVault.rehydrate(f.optString("clauseTitle"), redaction.vault),
                    VeilVault.rehydrate(f.optString("quotedSnippet"), redaction.vault),
                    VeilVault.rehydrate(f.optString("riskExplanation"), redaction.vault),
                    VeilVault.rehydrate(f.optString("suggestedCounterClause"), redaction.vault),
                )
            }
        }
        val verdict = report?.optString("verdict")?.let { VeilVault.rehydrate(it, redaction.vault) }
        val email = report?.optString("negotiationEmailDraft")?.let { VeilVault.rehydrate(it, redaction.vault) }
        stages += StageResult("Re-hydration", "LOCAL", "On this phone", System.currentTimeMillis() - t,
            "Restored ${redaction.vault.size} values locally")

        return AuditOutcome(
            redaction, stages, docType, urgency, VeilVault.rehydrate(summary, redaction.vault),
            report?.optInt("overallRiskScore"), verdict, findings, email, usedModel,
            if (report == null) error ?: "Cloud audit unavailable" else null,
        )
    }

    private fun fail(r: RedactionResult, s: List<StageResult>, msg: String) =
        AuditOutcome(r, s, "Document", "Medium", "", null, null, emptyList(), null, null, msg)

    private fun stripFences(t: String) = t.trim().removePrefix("```json").removePrefix("```").removeSuffix("```").trim()

    private fun parseEntities(text: String): List<Pair<String, String>> = runCatching {
        val arr = JSONObject(stripFences(text)).optJSONArray("entities") ?: return emptyList()
        (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val v = o.optString("value").trim()
            val c = o.optString("category", "PARTY").uppercase()
            if (v.length >= 3 && (c == "PARTY" || c == "ADDRESS")) v to c else null
        }
    }.getOrDefault(emptyList())
}
