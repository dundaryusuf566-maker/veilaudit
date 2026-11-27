import { EXTENDED_PATTERNS, scanResidualPii } from './piiPatterns';

export type VaultEntityCategory =
  | 'PARTY'
  | 'DOB'
  | 'ID_NUMBER'
  | 'IP'
  | 'EMAIL'
  | 'PHONE'
  | 'IBAN'
  | 'SSN_ID'
  | 'CARD'
  | 'AMOUNT'
  | 'ADDRESS'
  | 'CUSTOM';

export type AmountMaskMode = 'strict' | 'semantic-band';

export interface RedactionOptions {
  customMaskTerms?: string[];
  unmaskedValues?: string[];
  amountMode?: AmountMaskMode;
}

export interface VaultEntry {
  placeholder: string;
  originalValue: string;
  category: VaultEntityCategory;
  source: 'deterministic' | 'on_device_nano' | 'user_custom';
  occurrences: number;
}

export interface RedactionResult {
  redactedText: string;
  vault: VaultEntry[];
  leakedValues: string[];
  zeroLeakageVerified: boolean;
  /** Heuristic "still looks personal" hits found in the redacted payload. */
  residualWarnings: string[];
}

export interface OnDeviceEntityCandidate {
  value: string;
  category: VaultEntityCategory;
}

interface PatternSpec {
  category: VaultEntityCategory;
  regex: RegExp;
  /** Optional checksum / sanity validator to avoid masking random numbers. */
  validate?: (value: string) => boolean;
}

/**
 * Validates a Turkish Republic national ID (T.C. Kimlik No) using the official
 * 10th/11th digit checksum, so unlabeled 11-digit TCKNs are vaulted without
 * masking arbitrary invoice or order numbers.
 */
export function isValidTckn(value: string): boolean {
  if (!/^[1-9]\d{10}$/.test(value)) return false;
  const d = value.split('').map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  const eleventh = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return tenth === d[9] && eleventh === d[10];
}

const DETERMINISTIC_PATTERNS: PatternSpec[] = [
  // Email addresses
  {
    category: 'EMAIL',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  // IBAN (international including TR, DE, GB, FR, space-tolerant)
  {
    category: 'IBAN',
    regex: /\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{4}){3,7}(?:[ -]?[A-Z0-9]{1,4})?\b/g,
  },
  // US SSN (123-45-6789), EIN (12-3456789), or labeled TCKN / Tax ID / VKN (10-11 digits)
  {
    category: 'SSN_ID',
    regex: /\b(?:\d{3}-\d{2}-\d{4}|\d{2}-\d{7})\b|(?<=(?:TCKN|T\.?C\.?\s*Kimlik(?:\s*No)?|VKN|Vergi\s*No|Tax\s*ID|Passport(?:\s*No)?)\s*[:#-]?\s*)[A-Z0-9]{8,12}\b/gi,
  },
  // Unlabeled Turkish national ID (T.C. Kimlik No) — checksum-validated
  {
    category: 'SSN_ID',
    regex: /(?<!\d)[1-9]\d{10}(?!\d)/g,
    validate: isValidTckn,
  },
  // Credit / Debit card numbers (16 digits with optional separators)
  {
    category: 'CARD',
    regex: /\b(?:\d{4}[ -]){3}\d{4}\b/g,
  },
  // Phone numbers (+1 (415) 555-0192, +90 532 555 01 92, 0532 555 01 92, 415-555-0192)
  {
    category: 'PHONE',
    regex: /(?<!\w)(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|0?\d{3})[\s.-]\d{3}[\s.-]\d{2,4}(?:[\s.-]\d{2})?(?!\w)/g,
  },
  // Currency amounts ($14,500.00, €3,200, £1,800, ₺125.000, 125.000 TL, USD 8,500)
  {
    category: 'AMOUNT',
    regex: /(?:[$€£₺]\s?\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{1,2})?|\b(?:USD|EUR|GBP|TRY)\s?\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{1,2})?|\b\d{1,3}(?:[,.]\d{3})+(?:[.,]\d{1,2})?\s?(?:TL|TRY|USD|EUR|GBP)\b)/g,
  },
  // Street addresses (e.g., 742 Evergreen Terrace, Apt 4B / 1450 Market Street, Suite 900)
  {
    category: 'ADDRESS',
    regex: /\b\d{1,5}\s+[A-Z][A-Za-z0-9.\s]{2,40}\s(?:Street|St\.?|Avenue|Ave\.?|Boulevard|Blvd\.?|Road|Rd\.?|Drive|Dr\.?|Lane|Ln\.?|Terrace|Way|Suite|Court|Ct\.?)(?:,\s*(?:Apt|Suite|Ste|Unit|#)\s*[A-Za-z0-9-]+)?(?:,\s*[A-Z][a-zA-Z\s]+(?:,\s*[A-Z]{2}\s*\d{5})?)?/g,
  },
  // Labeled party/company lines (e.g., "Client: Apex Nova Holdings LLC" or "Patient: Elena Rostova")
  {
    category: 'PARTY',
    regex: /(?<=(?:Client|Contractor|Landlord|Tenant|Patient|Provider|Employer|Employee|Company|Between|Party\s?[AB]|Insured|Beneficiary|Müşteri|Kiracı|Ev\s*Sahibi|İşveren|Çalışan)\s*:\s*)[A-ZÇĞİÖŞÜ][A-Za-zÇĞİÖŞÜçğıöşü0-9&.,' -]{2,50}(?=\s*(?:\(|,|\n|$))/g,
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeCandidateValue(raw: string): string {
  return raw.trim().replace(/^["'`]+|["'`.,;]+$/g, '');
}

/**
 * Computes a privacy-preserving order-of-magnitude band for currency amounts
 * (e.g. "$18,500.00" -> "~$10k-$25k", "$185.00" -> "~$100-$250") so cloud models
 * can spot financial anomalies (e.g. $185 aspirin or 2x deposit) without ever
 * receiving the user's exact salary, fee, or balance.
 */
export function formatAmountSemanticBand(rawAmount: string): string {
  const symbolMatch = rawAmount.match(/([$€£₺])/);
  const codeMatch = rawAmount.match(/\b(USD|EUR|GBP|TRY|TL)\b/i);
  const unit = symbolMatch
    ? symbolMatch[1]
    : codeMatch
      ? codeMatch[1].toUpperCase() === 'TL'
        ? '₺'
        : `${codeMatch[1].toUpperCase()} `
      : '$';

  // Extract numeric portion and handle both US (18,500.00) and EU/TR (18.500,00) formatting
  const numericToken = rawAmount.replace(/[^\d.,]/g, '');
  if (!numericToken) return `${unit}amount`;

  let normalized = numericToken;
  const lastDot = normalized.lastIndexOf('.');
  const lastComma = normalized.lastIndexOf(',');
  if (lastComma > lastDot && normalized.length - lastComma - 1 <= 2) {
    // Decimal comma (e.g. 18.500,00)
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > lastComma && normalized.length - lastDot - 1 <= 2) {
    // Decimal dot (e.g. 18,500.00)
    normalized = normalized.replace(/,/g, '');
  } else {
    // Grouping separators only (e.g. 125.000 or 125,000)
    normalized = normalized.replace(/[.,]/g, '');
  }

  const value = Number.parseFloat(normalized);
  if (!Number.isFinite(value) || value < 0) return `${unit}amount`;

  const buckets: Array<[number, string]> = [
    [100, `<${unit}100`],
    [250, `~${unit}100-${unit}250`],
    [500, `~${unit}250-${unit}500`],
    [1_000, `~${unit}500-${unit}1k`],
    [2_500, `~${unit}1k-${unit}2.5k`],
    [5_000, `~${unit}2.5k-${unit}5k`],
    [10_000, `~${unit}5k-${unit}10k`],
    [25_000, `~${unit}10k-${unit}25k`],
    [50_000, `~${unit}25k-${unit}50k`],
    [100_000, `~${unit}50k-${unit}100k`],
    [250_000, `~${unit}100k-${unit}250k`],
    [1_000_000, `~${unit}250k-${unit}1M`],
  ];

  for (const [upper, label] of buckets) {
    if (value < upper) return label;
  }
  return `${unit}1M+`;
}

/**
 * Redacts sensitive entities strictly on-device, merging:
 * 1. Deterministic regex PII patterns (US/EU/TR)
 * 2. Semantic entities extracted by Gemini Nano (`ONLY_ON_DEVICE`)
 * 3. User-added custom secret terms (human-in-the-loop control)
 * while honoring user-unmasked exclusions and strict vs. semantic-band amount mode.
 */
export function buildPrivacyVaultAndRedact(
  rawDocument: string,
  nanoCandidates: OnDeviceEntityCandidate[] = [],
  options: RedactionOptions = {}
): RedactionResult {
  if (!rawDocument.trim()) {
    return {
      redactedText: '',
      vault: [],
      leakedValues: [],
      zeroLeakageVerified: true,
      residualWarnings: [],
    };
  }

  const unmaskedSet = new Set(
    (options.unmaskedValues ?? []).map((v) => normalizeCandidateValue(v).toLowerCase()).filter(Boolean)
  );
  const amountMode: AmountMaskMode = options.amountMode ?? 'strict';

  const discovered = new Map<
    string,
    {
      originalValue: string;
      category: VaultEntityCategory;
      source: 'deterministic' | 'on_device_nano' | 'user_custom';
    }
  >();

  // 0. User-supplied custom secret terms (highest priority)
  for (const rawTerm of options.customMaskTerms ?? []) {
    const value = normalizeCandidateValue(rawTerm);
    if (value.length < 2) continue;
    if (!rawDocument.toLowerCase().includes(value.toLowerCase())) continue;
    const key = value.toLowerCase();
    if (unmaskedSet.has(key)) continue;
    discovered.set(key, {
      originalValue: value,
      category: 'CUSTOM',
      source: 'user_custom',
    });
  }

  // 1. Collect deterministic pattern matches
  for (const spec of DETERMINISTIC_PATTERNS) {
    const regex = new RegExp(spec.regex.source, spec.regex.flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(rawDocument)) !== null) {
      const value = normalizeCandidateValue(match[0]);
      if (value.length < 3) continue;
      if (spec.validate && !spec.validate(value)) continue;
      const key = value.toLowerCase();
      if (unmaskedSet.has(key)) continue;
      if (!discovered.has(key)) {
        discovered.set(key, {
          originalValue: value,
          category: spec.category,
          source: 'deterministic',
        });
      }
    }
  }

  // 1b. Extended local detectors (org suffixes, name dictionary, TR addresses, DOB, IDs, IPs)
  for (const spec of EXTENDED_PATTERNS) {
    const regex = new RegExp(spec.regex.source, spec.regex.flags);
    for (const match of rawDocument.matchAll(regex)) {
      const value = normalizeCandidateValue(match[0]);
      if (value.length < 3) continue;
      const key = value.toLowerCase();
      if (unmaskedSet.has(key)) continue;
      if (!discovered.has(key)) {
        discovered.set(key, {
          originalValue: value,
          category: spec.category,
          source: 'deterministic',
        });
      }
    }
  }

  // 2. Merge semantic entities discovered by on-device Gemini Nano
  for (const cand of nanoCandidates) {
    const value = normalizeCandidateValue(cand.value);
    if (value.length < 3) continue;
    if (!rawDocument.toLowerCase().includes(value.toLowerCase())) continue;
    const key = value.toLowerCase();
    if (unmaskedSet.has(key)) continue;
    if (!discovered.has(key)) {
      discovered.set(key, {
        originalValue: value,
        category: cand.category,
        source: 'on_device_nano',
      });
    }
  }

  // Sort longest values first so partial substrings never corrupt longer matches
  const sortedEntities = Array.from(discovered.values()).sort(
    (a, b) => b.originalValue.length - a.originalValue.length
  );

  const counters: Record<VaultEntityCategory, number> = {
    PARTY: 0,
    DOB: 0,
    ID_NUMBER: 0,
    IP: 0,
    EMAIL: 0,
    PHONE: 0,
    IBAN: 0,
    SSN_ID: 0,
    CARD: 0,
    AMOUNT: 0,
    ADDRESS: 0,
    CUSTOM: 0,
  };

  // Two-phase replacement: every match is first swapped for an opaque Unicode
  // private-use sentinel, and only at the very end converted into its visible
  // placeholder. This guarantees a later (shorter) entity such as a custom
  // secret "ID" can never match inside an already-inserted "[SSN_ID_1]".
  // Matching is case-insensitive so "JOHN CARTER" is vaulted alongside
  // "John Carter" instead of tripping the zero-leakage gate.
  let working = rawDocument.replace(/[\uE000-\uF8FF]/g, '');
  const vault: VaultEntry[] = [];

  for (const item of sortedEntities) {
    const pattern = new RegExp(escapeRegExp(item.originalValue), 'gi');
    const matches = working.match(pattern);
    if (!matches || matches.length === 0) continue;

    counters[item.category] += 1;
    const placeholder =
      item.category === 'AMOUNT' && amountMode === 'semantic-band'
        ? `[AMOUNT_${counters[item.category]} (${formatAmountSemanticBand(item.originalValue)})]`
        : `[${item.category}_${counters[item.category]}]`;

    const sentinel = `\uE000${String.fromCharCode(0xe100 + vault.length)}\uE001`;
    working = working.replace(pattern, sentinel);

    vault.push({
      placeholder,
      originalValue: item.originalValue,
      category: item.category,
      source: item.source,
      occurrences: matches.length,
    });
  }

  const redactedText = working.replace(
    /\uE000([\uE100-\uF8FF])\uE001/g,
    (_, code: string) => vault[code.charCodeAt(0) - 0xe100]?.placeholder ?? ''
  );

  const leakedValues = verifyZeroLeakage(redactedText, vault);

  const unmaskedLower = new Set(Array.from(unmaskedSet));
  const residualWarnings = scanResidualPii(redactedText).filter(
    (w) => !unmaskedLower.has(w.toLowerCase())
  );

  return {
    redactedText,
    vault,
    leakedValues,
    zeroLeakageVerified: leakedValues.length === 0,
    residualWarnings,
  };
}

/**
 * Verifies that none of the raw vaulted values appear anywhere in the
 * outbound cloud payload string.
 */
export function verifyZeroLeakage(payloadText: string, vault: VaultEntry[]): string[] {
  // Ignore our own placeholders so a short secret like "ID" is not falsely
  // reported as leaked just because it appears inside "[SSN_ID_1]".
  let scrubbed = payloadText;
  for (const entry of vault) {
    scrubbed = scrubbed.split(entry.placeholder).join(' ');
  }
  const loweredPayload = scrubbed.toLowerCase();
  const leaked: string[] = [];
  for (const entry of vault) {
    if (entry.originalValue.length >= 2 && loweredPayload.includes(entry.originalValue.toLowerCase())) {
      leaked.push(entry.originalValue);
    }
  }
  return leaked;
}

/**
 * Re-hydrates anonymized cloud output locally inside the browser by replacing
 * typed placeholders (`[PARTY_1]`, `[AMOUNT_1 (~$10k-$25k)]`, etc.) with real values.
 */
export function rehydrateWithVault(cloudText: string, vault: VaultEntry[]): string {
  if (!cloudText || vault.length === 0) return cloudText;
  let restored = cloudText;
  for (const entry of vault) {
    const pattern = new RegExp(escapeRegExp(entry.placeholder), 'g');
    restored = restored.replace(pattern, entry.originalValue);
    // Also restore bare [AMOUNT_1] if the cloud model omitted the semantic band parenthetical
    const baseMatch = entry.placeholder.match(/^(\[[A-Z_]+_\d+)\s*\([^)]+\)\]$/);
    if (baseMatch) {
      const barePlaceholder = `${baseMatch[1]}]`;
      restored = restored.replace(new RegExp(escapeRegExp(barePlaceholder), 'g'), entry.originalValue);
    }
  }
  return restored;
}

/**
 * Safely parses JSON entity candidates returned by on-device Gemini Nano.
 */
export function parseNanoEntityResponse(rawText: string): OnDeviceEntityCandidate[] {
  if (!rawText.trim()) return [];
  const validCategories = new Set<VaultEntityCategory>([
    'PARTY',
    'DOB',
    'ID_NUMBER',
    'IP',
    'EMAIL',
    'PHONE',
    'IBAN',
    'SSN_ID',
    'CARD',
    'AMOUNT',
    'ADDRESS',
    'CUSTOM',
  ]);

  try {
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { entities?: unknown[] }).entities)
        ? (parsed as { entities: unknown[] }).entities
        : [];

    const out: OnDeviceEntityCandidate[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const val = String((item as { value?: unknown }).value ?? '').trim();
      const rawCat = String((item as { category?: unknown }).category ?? 'PARTY')
        .trim()
        .toUpperCase() as VaultEntityCategory;
      if (val.length >= 3 && validCategories.has(rawCat)) {
        out.push({ value: val, category: rawCat });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export interface DetectedDocumentLanguage {
  code: 'en' | 'tr' | 'de' | 'fr' | 'es';
  label: string;
}

/**
 * Deterministically detects the primary language of a document locally in RAM
 * so Stage 2 (on-device triage) and Stage 3 (cloud legal/billing audit + email)
 * respond natively in the exact language of the user's agreement.
 */
export function detectDocumentLanguage(text: string): DetectedDocumentLanguage {
  const sample = text.slice(0, 6000);
  if (!sample.trim()) return { code: 'en', label: 'English' };

  const lower = sample.toLowerCase();
  const trChars = (sample.match(/[ğĞüÜşŞıİöÖçÇ]/g) ?? []).length;
  const trWords = (
    lower.match(
      /\b(sözleşme|sozlesme|kiracı|kiraci|madde|taraf|taraflar|bedel|tazminat|fatura|işveren|çalışan|tahliye|fesih|ödeme|tc|tckn|veya|için|olarak)\b/g
    ) ?? []
  ).length;
  if (trChars >= 4 || trWords >= 2) {
    return { code: 'tr', label: 'Turkish (Türkçe)' };
  }

  const deWords = (
    lower.match(
      /\b(vertrag|mieter|vermieter|haftung|kündigung|zahlung|rechnung|und|der|die|das|nicht|vereinbarung)\b/g
    ) ?? []
  ).length;
  const deChars = (sample.match(/[äöüßÄÖÜ]/g) ?? []).length;
  if (deWords >= 4 || (deChars >= 3 && deWords >= 2)) {
    return { code: 'de', label: 'German (Deutsch)' };
  }

  const frWords = (
    lower.match(
      /\b(contrat|locataire|bailleur|résiliation|paiement|facture|article|entre|pour|avec|les|des|dans)\b/g
    ) ?? []
  ).length;
  if (frWords >= 4) {
    return { code: 'fr', label: 'French (Français)' };
  }

  const esWords = (
    lower.match(
      /\b(contrato|arrendatario|arrendador|cláusula|clausula|factura|pago|indemnización|para|entre|los|las|del)\b/g
    ) ?? []
  ).length;
  if (esWords >= 4) {
    return { code: 'es', label: 'Spanish (Español)' };
  }

  return { code: 'en', label: 'English' };
}

/**
 * Splits long documents into overlapping chunks tailored to Gemini Nano's
 * on-device context window, preferring paragraph and sentence boundaries so
 * personal names and street addresses are never cut in half.
 */
export function chunkDocumentForOnDeviceScan(
  rawText: string,
  maxChunkChars = 3200,
  overlapChars = 220,
  maxChunks = 12
): string[] {
  const text = rawText.trim();
  if (!text) return [];
  if (text.length <= maxChunkChars) return [text];

  const safeChunk = Math.max(400, maxChunkChars);
  const safeOverlap = Math.min(Math.max(0, overlapChars), Math.floor(safeChunk / 3));
  const chunks: string[] = [];
  let start = 0;

  while (start < text.length && chunks.length < maxChunks) {
    let end = Math.min(text.length, start + safeChunk);

    if (end < text.length) {
      // Try splitting cleanly near the end on a paragraph, newline, or sentence boundary
      const windowStart = Math.floor(start + safeChunk * 0.65);
      const slice = text.slice(windowStart, end);
      const breakCandidates = [
        slice.lastIndexOf('\n\n'),
        slice.lastIndexOf('\n'),
        slice.lastIndexOf('. '),
      ];
      const bestRelative = Math.max(...breakCandidates);
      if (bestRelative > 0) {
        end = windowStart + bestRelative + 1;
      }
    }

    const chunk = text.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= text.length) break;

    const nextStart = Math.max(start + 1, end - safeOverlap);
    start = nextStart;
  }

  return chunks;
}

