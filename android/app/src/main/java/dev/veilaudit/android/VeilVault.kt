package dev.veilaudit.android

import java.util.regex.Pattern

/**
 * Kotlin port of the VeilAudit web Privacy Vault. Runs 100% on the phone:
 * structured identifiers, organisations, names, Turkish addresses, DOBs and
 * labelled IDs are replaced with typed placeholders before any network call.
 */
data class VaultEntry(
    val placeholder: String,
    val originalValue: String,
    val category: String,
    val source: String,
    val occurrences: Int,
)

data class RedactionResult(
    val redactedText: String,
    val vault: List<VaultEntry>,
    val leakedValues: List<String>,
) {
    val zeroLeakageVerified: Boolean get() = leakedValues.isEmpty()
}

private class Spec(val category: String, regex: String, flags: Int = 0, val validate: ((String) -> Boolean)? = null) {
    val pattern: Pattern = Pattern.compile(regex, flags)
}

object VeilVault {
    private const val UP = "A-ZÇĞİÖŞÜ"
    private const val NAME = "[\\p{Lu}][\\p{Ll}'’-]+"
    private const val NB = "(?<![\\p{L}\\p{N}_])"
    private const val NA = "(?![\\p{L}\\p{N}_])"
    private const val CI = Pattern.CASE_INSENSITIVE or Pattern.UNICODE_CASE

    private val FIRST_NAMES = listOf(
        "Aaron", "Adam", "Alex", "Alexander", "Alice", "Amanda", "Andrew", "Anna", "Anthony", "Ashley", "Benjamin",
        "Brian", "Carlos", "Catherine", "Charles", "Chris", "Christopher", "Daniel", "David", "Diana", "Edward", "Elena",
        "Elizabeth", "Emily", "Emma", "Eric", "Frank", "George", "Grace", "Hannah", "Henry", "Jack", "James", "Jane",
        "Jason", "Jennifer", "Jessica", "John", "Jonathan", "Joseph", "Julia", "Karen", "Kevin", "Laura", "Linda",
        "Lisa", "Lucas", "Marcus", "Maria", "Mark", "Mary", "Matthew", "Michael", "Michelle", "Nancy", "Nicholas",
        "Olivia", "Patricia", "Paul", "Peter", "Priya", "Rachel", "Rebecca", "Richard", "Robert", "Ryan", "Samuel",
        "Sarah", "Sophia", "Stephen", "Steven", "Susan", "Thomas", "Victoria", "William",
        "Ahmet", "Mehmet", "Mustafa", "Ali", "Hüseyin", "Hasan", "İbrahim", "İsmail", "Osman", "Yusuf", "Murat",
        "Ömer", "Fatih", "Kemal", "Emre", "Burak", "Serkan", "Kerem", "Can", "Cem", "Deniz", "Emir", "Eren", "Arda",
        "Onur", "Oğuz", "Tolga", "Volkan", "Uğur", "Selim", "Serdar", "Hakan", "Gökhan", "Barış", "Kaan", "Alper",
        "Fatma", "Ayşe", "Emine", "Hatice", "Zeynep", "Elif", "Meryem", "Zehra", "Merve", "Esra", "Büşra", "Özlem",
        "Ebru", "Derya", "Seda", "Selin", "Ceren", "Ece", "Defne", "Gizem", "Tuğba", "Pınar", "Yasemin", "Aslı",
        "Dilek", "İrem", "Damla", "Sibel", "Canan", "Kübra", "Sena", "Beyza", "Duygu",
    ).sortedByDescending { it.length }.joinToString("|") { Pattern.quote(it) }

    private const val ORG_SUFFIX =
        "Ltd\\.\\s*Şti\\.|A\\.Ş\\.|LLC|L\\.L\\.C\\.|Inc\\.?|Ltd\\.?|Limited|Corp\\.?|Corporation|GmbH|PLC|LLP|" +
            "Holdings?|Group|Medical Center|Hospital|Clinic|Bank|Hastanesi|Kliniği|Bankası|Holding"

    private val SPECS: List<Spec> = listOf(
        Spec("EMAIL", "\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b"),
        Spec("IBAN", "\\b[A-Z]{2}\\d{2}(?:[ -]?[A-Z0-9]{4}){3,7}(?:[ -]?[A-Z0-9]{1,4})?\\b"),
        Spec("SSN_ID", "\\b(?:\\d{3}-\\d{2}-\\d{4}|\\d{2}-\\d{7})\\b"),
        Spec("SSN_ID", "(?:TCKN|T\\.?C\\.?\\s*Kimlik(?:\\s*No)?|VKN|Vergi\\s*No|Tax\\s*ID|Passport(?:\\s*No)?)\\s*[:#-]?\\s*(?<v>[A-Z0-9]{8,12})\\b", CI),
        Spec("SSN_ID", "(?<!\\d)[1-9]\\d{10}(?!\\d)", validate = ::isValidTckn),
        Spec("CARD", "\\b(?:\\d{4}[ -]){3}\\d{4}\\b"),
        Spec("PHONE", "(?<!\\w)(?:\\+\\d{1,3}[\\s.-]?)?(?:\\(\\d{3}\\)|0?\\d{3})[\\s.-]\\d{3}[\\s.-]\\d{2,4}(?:[\\s.-]\\d{2})?(?!\\w)"),
        Spec("AMOUNT", "(?:[$€£₺]\\s?\\d{1,3}(?:[,.]\\d{3})*(?:[.,]\\d{1,2})?|\\b(?:USD|EUR|GBP|TRY)\\s?\\d{1,3}(?:[,.]\\d{3})*(?:[.,]\\d{1,2})?|\\b\\d{1,3}(?:[,.]\\d{3})+(?:[.,]\\d{1,2})?\\s?(?:TL|TRY|USD|EUR|GBP)\\b)"),
        Spec("ADDRESS", "\\b\\d{1,5}\\s+[A-Z][A-Za-z0-9.\\s]{2,40}\\s(?:Street|St\\.?|Avenue|Ave\\.?|Boulevard|Blvd\\.?|Road|Rd\\.?|Drive|Dr\\.?|Lane|Ln\\.?|Terrace|Way|Suite|Court|Ct\\.?)(?:,\\s*(?:Apt|Suite|Ste|Unit|#)\\s*[A-Za-z0-9-]+)?(?:,\\s*[A-Z][a-zA-Z\\s]+(?:,\\s*[A-Z]{2}\\s*\\d{5})?)?"),
        Spec("ADDRESS", "$NB[$UP][\\p{L}]+(?:\\s+[$UP][\\p{L}]+){0,3}\\s+(?:Mah\\.|Mahallesi|Mh\\.)[^\\n;]{0,80}?No\\s*[:.]?\\s*\\d+[A-Za-z]?(?:\\s*/\\s*\\d+)?(?:\\s*(?:D|Daire)\\s*[:.]?\\s*\\d+)?"),
        Spec("ADDRESS", "$NB[$UP][\\p{Ll}]+\\s*/\\s*[$UP][\\p{Ll}]+$NA"),
        Spec("PARTY", "(?m)(?:Client|Contractor|Landlord|Tenant|Patient|Provider|Employer|Employee|Company|Party\\s?[AB]|Insured|Müşteri|Kiracı|Kiraya Veren|Ev\\s*Sahibi|İşveren|Çalışan|Yönetim|Yüklenici)\\s*:\\s*(?<v>[$UP][\\p{L}0-9&.,'’ -]{2,50}?)(?=\\s*(?:\\(|,|\\n|$))"),
        Spec("PARTY", "$NB(?:[${UP}0-9][\\p{L}\\p{N}&'’.-]*\\s+){1,5}(?:$ORG_SUFFIX)$NA"),
        Spec("PARTY", "(?:Mr|Mrs|Ms|Dr|Prof|Sayın|Av)\\.?\\s+(?<v>(?:\\p{Lu}\\.\\s*)?$NAME(?:\\s+$NAME){0,2})"),
        Spec("PARTY", "$NB(?:$FIRST_NAMES)(?:\\s+(?:\\p{Lu}\\.|$NAME))?\\s+$NAME$NA"),
        Spec("DOB", "(?:DOB|Date of Birth|Birth Date|Doğum Tarihi)\\s*[:#-]?\\s*(?<v>\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4})", CI),
        Spec("ID_NUMBER", "(?:Policy|Member|Claim|Account|MRN|Patient|Customer|Invoice|Contract|Poliçe|Hasta|Protokol|Müşteri|Sözleşme)\\s*(?:No\\.?|Number|ID|#|Numarası)?\\s*[:#-]\\s*(?<v>(?=[A-Z0-9-]*\\d)[A-Z0-9][A-Z0-9-]{3,24}[A-Z0-9])", CI),
    )

    fun isValidTckn(value: String): Boolean {
        if (!Regex("^[1-9]\\d{10}$").matches(value)) return false
        val d = value.map { it - '0' }
        val odd = d[0] + d[2] + d[4] + d[6] + d[8]
        val even = d[1] + d[3] + d[5] + d[7]
        val tenth = ((odd * 7 - even) % 10 + 10) % 10
        val eleventh = d.take(10).sum() % 10
        return tenth == d[9] && eleventh == d[10]
    }

    private fun normalize(raw: String): String = raw.trim().trim('"', '\'', '`').trimEnd('.', ',', ';')

    private fun valueOf(m: java.util.regex.Matcher): String =
        try { m.group("v") ?: m.group() } catch (_: IllegalArgumentException) { m.group() }

    /** @param nanoEntities extra names/addresses found by on-device Gemini Nano (may be empty). */
    fun redact(raw: String, nanoEntities: List<Pair<String, String>> = emptyList()): RedactionResult {
        if (raw.isBlank()) return RedactionResult("", emptyList(), emptyList())
        val discovered = LinkedHashMap<String, Triple<String, String, String>>() // key -> (value, category, source)

        for (spec in SPECS) {
            val m = spec.pattern.matcher(raw)
            while (m.find()) {
                val value = normalize(valueOf(m))
                if (value.length < 3) continue
                if (spec.validate != null && !spec.validate.invoke(value)) continue
                discovered.putIfAbsent(value.lowercase(), Triple(value, spec.category, "deterministic"))
            }
        }
        val lowerRaw = raw.lowercase()
        for ((rawValue, category) in nanoEntities) {
            val value = normalize(rawValue)
            if (value.length < 3 || !lowerRaw.contains(value.lowercase())) continue
            discovered.putIfAbsent(value.lowercase(), Triple(value, category, "on_device_nano"))
        }

        // Two-phase, collision-proof substitution via private-use sentinels.
        val counters = HashMap<String, Int>()
        val vault = ArrayList<VaultEntry>()
        var working = raw.replace(Regex("[-]"), "")
        for ((value, category, source) in discovered.values.sortedByDescending { it.first.length }) {
            val p = Pattern.compile(Pattern.quote(value), CI)
            val matcher = p.matcher(working)
            var count = 0
            while (matcher.find()) count++
            if (count == 0) continue
            val n = (counters[category] ?: 0) + 1
            counters[category] = n
            val sentinel = "${(0xE100 + vault.size).toChar()}"
            working = p.matcher(working).replaceAll(java.util.regex.Matcher.quoteReplacement(sentinel))
            vault += VaultEntry("[${category}_$n]", value, category, source, count)
        }
        val redacted = Regex("([-])").replace(working) { mr ->
            vault.getOrNull(mr.groupValues[1][0].code - 0xE100)?.placeholder ?: ""
        }
        return RedactionResult(redacted, vault, verifyZeroLeakage(redacted, vault))
    }

    /** Pre-flight gate: returns any vaulted value that still appears in an outbound payload. */
    fun verifyZeroLeakage(payload: String, vault: List<VaultEntry>, allowedText: String = ""): List<String> {
        var scrubbed = payload
        for (e in vault) scrubbed = scrubbed.replace(e.placeholder, " ")
        val lowerPayload = scrubbed.lowercase()
        val lowerAllowed = allowedText.lowercase()
        return vault.map { it.originalValue }.filter { v ->
            v.length >= 3 && countOf(lowerPayload, v.lowercase()) > countOf(lowerAllowed, v.lowercase())
        }
    }

    private fun countOf(hay: String, needle: String): Int {
        if (needle.isEmpty()) return 0
        var c = 0
        var i = hay.indexOf(needle)
        while (i >= 0) { c++; i = hay.indexOf(needle, i + needle.length) }
        return c
    }

    fun rehydrate(text: String, vault: List<VaultEntry>): String {
        var out = text
        for (e in vault) out = out.replace(e.placeholder, e.originalValue)
        return out
    }
}
