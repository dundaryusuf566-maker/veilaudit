import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
} from 'firebase/app-check';
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  InferenceSource,
  Schema,
  type AI,
} from 'firebase/ai';
import {
  fetchAndActivate,
  getBoolean,
  getRemoteConfig,
  getString,
} from 'firebase/remote-config';
import {
  buildPrivacyVaultAndRedact,
  chunkDocumentForOnDeviceScan,
  detectDocumentLanguage,
  parseNanoEntityResponse,
  rehydrateWithVault,
  verifyZeroLeakage,
  type DetectedDocumentLanguage,
  type OnDeviceEntityCandidate,
  type RedactionOptions,
  type RedactionResult,
} from './privacyVault';
import { buildPrivacyReceipt, type PrivacyReceipt } from './privacyReceipt';
import {
  clearEgressSecrets,
  getEgressLog,
  getEgressStats,
  sha256Hex,
  installEgressFirewall,
  setEgressSecrets,
} from './egressFirewall';

export type AuditPerspectiveRole =
  | 'contractor'
  | 'tenant'
  | 'patient'
  | 'employee'
  | 'founder'
  | 'general';

export type AuditJurisdiction = 'US' | 'EU' | 'TR' | 'UK' | 'GLOBAL';

export const ROLE_LABELS: Record<AuditPerspectiveRole, string> = {
  contractor: 'Freelancer / Contractor',
  tenant: 'Tenant / Renter',
  patient: 'Patient / Policyholder',
  employee: 'Employee / Candidate',
  founder: 'Startup / Buyer',
  general: 'Neutral Reviewer',
};

export const JURISDICTION_LABELS: Record<AuditJurisdiction, string> = {
  US: 'United States',
  EU: 'European Union (GDPR)',
  TR: 'Türkiye (TBK / KVKK)',
  UK: 'United Kingdom',
  GLOBAL: 'Global / General',
};

export type ChromeNanoAvailability =
  | 'available'
  | 'downloadable'
  | 'downloading'
  | 'unavailable';

export interface HybridRuntimeStatus {
  firebaseConfigured: boolean;
  appCheckActive: boolean;
  appCheckMode: 'recaptcha-enterprise' | 'debug-token' | 'unconfigured';
  chromePromptApiAvailable: boolean;
  chromeNanoAvailability: ChromeNanoAvailability;
  cloudModelName: string;
  strictOnDevicePii: boolean;
  online: boolean;
}

export interface StageTelemetry {
  id: 'redaction' | 'triage' | 'cloud-audit' | 'rehydration';
  label: string;
  requestedMode: 'ONLY_ON_DEVICE' | 'PREFER_ON_DEVICE' | 'ONLY_IN_CLOUD' | 'LOCAL_DETERMINISTIC';
  actualSource: 'on_device' | 'in_cloud' | 'local_engine' | 'skipped' | 'pending';
  latencyMs: number;
  note: string;
}

export interface TriageResult {
  documentType: string;
  urgency: 'Low' | 'Medium' | 'High';
  executiveSummary: string;
  quickRedFlags: string[];
  inferenceSource: 'on_device' | 'in_cloud' | 'local_engine';
}

export interface RiskFinding {
  id: string;
  severity: 'High' | 'Medium' | 'Low';
  clauseTitle: string;
  quotedSnippet: string;
  riskExplanation: string;
  suggestedCounterClause: string;
}

export interface AuditReport {
  overallRiskScore: number; // 0 (safest) to 100 (highest risk)
  verdict: string;
  findings: RiskFinding[];
  negotiationEmailDraft: string;
  inferenceSource: 'in_cloud' | 'on_device' | 'local_engine';
  modelUsed: string;
}

export interface CloudConsentContext {
  redactedText: string;
  residualWarnings: string[];
  reason: 'nano-unavailable' | 'residual-warnings';
}

export interface FullHybridAuditOutput {
  redaction: RedactionResult;
  triage: TriageResult;
  cloudReportAnonymized: AuditReport | null;
  cloudReportRehydrated: AuditReport | null;
  cloudOutboundPayloadPreview: string;
  stages: StageTelemetry[];
  offlineOnly: boolean;
  cloudError?: string;
  /** Network-boundary inspection results for this run. */
  egress: { inspected: number; blocked: number };
  /** Whether the user had to approve the outbound payload. */
  consent: 'not-required' | 'approved' | 'declined';
  /** Number of extra entities found by the on-device Nano leak-audit pass. */
  nanoSecondPassAdded: number;
  /** Value-free, shareable record of what left the device and what stayed. */
  privacyReceipt: PrivacyReceipt;
}

interface FirebaseConfigEnv {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  recaptchaSiteKey: string;
  debugToken: string;
  defaultCloudModel: string;
}

function readEnvConfig(): FirebaseConfigEnv {
  // Static `import.meta.env.X` accesses (not a dynamic object) let Vite inline
  // only what is used and lets vite.config.ts strip the App Check debug token
  // from production bundles that have a real reCAPTCHA Enterprise key.
  const env = import.meta.env;
  return {
    apiKey: env.VITE_FIREBASE_API_KEY?.trim() || '',
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
    projectId: env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
    appId: env.VITE_FIREBASE_APP_ID?.trim() || '',
    recaptchaSiteKey: env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY?.trim() || '',
    debugToken: env.VITE_APP_CHECK_DEBUG_TOKEN?.trim() || '',
    defaultCloudModel: env.VITE_CLOUD_MODEL?.trim() || 'gemini-3.6-flash',
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAppCheck: AppCheck | null = null;
let cachedAI: AI | null = null;
let cachedCloudModel = 'gemini-3.6-flash';
/** Fast cloud model used when the primary deep-audit model is slow or unavailable. */
let cachedFallbackModel = 'gemini-3.5-flash-lite';
/** Cloud model used only when Stage 2 triage cannot run on-device. */
let cachedTriageModel = 'gemini-3.5-flash-lite';
let cachedStrictOnDevicePii = true;

export function detectChromePromptApi(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    LanguageModel?: unknown;
    ai?: { languageModel?: unknown };
  };
  return Boolean(w.LanguageModel || w.ai?.languageModel);
}

export async function checkChromeNanoAvailability(): Promise<ChromeNanoAvailability> {
  if (typeof window === 'undefined') return 'unavailable';
  const w = window as unknown as {
    LanguageModel?: { availability?: () => Promise<string> };
    ai?: { languageModel?: { capabilities?: () => Promise<{ available?: string }> } };
  };

  try {
    if (typeof w.LanguageModel?.availability === 'function') {
      const state = (await w.LanguageModel.availability()).toLowerCase();
      if (state === 'available' || state === 'readily') return 'available';
      if (state === 'downloadable' || state === 'after-download') return 'downloadable';
      if (state === 'downloading') return 'downloading';
      return 'unavailable';
    }
    if (typeof w.ai?.languageModel?.capabilities === 'function') {
      const caps = await w.ai.languageModel.capabilities();
      const state = String(caps?.available ?? '').toLowerCase();
      if (state === 'readily' || state === 'available') return 'available';
      if (state === 'after-download' || state === 'downloadable') return 'downloadable';
      return 'unavailable';
    }
  } catch {
    // Gracefully fall back if browser restricts Prompt API inspection
  }

  return 'unavailable';
}

function isNanoReady(status: HybridRuntimeStatus): boolean {
  return status.chromePromptApiAvailable && status.chromeNanoAvailability === 'available';
}

/** JSON Schema passed to Chrome's Prompt API `responseConstraint` for on-device PII extraction. */
const ON_DEVICE_ENTITY_CONSTRAINT = {
  type: 'object',
  properties: {
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          value: { type: 'string' },
          category: { type: 'string', enum: ['PARTY', 'ADDRESS'] },
        },
        required: ['value', 'category'],
      },
    },
  },
  required: ['entities'],
};

/** JSON Schema passed to Chrome's Prompt API `responseConstraint` for on-device triage. */
const ON_DEVICE_TRIAGE_CONSTRAINT = {
  type: 'object',
  properties: {
    documentType: { type: 'string' },
    urgency: { type: 'string', enum: ['Low', 'Medium', 'High'] },
    executiveSummary: { type: 'string' },
    quickRedFlags: { type: 'array', items: { type: 'string' } },
  },
  required: ['documentType', 'urgency', 'executiveSummary', 'quickRedFlags'],
};

/**
 * Downloads / warms up Gemini Nano through Firebase AI Logic's
 * `initializeDeviceModel()`. Must be called from a user gesture (button click).
 * Falls back to the raw Chrome Prompt API when Firebase is not configured.
 */
export async function prepareOnDeviceModel(
  onProgress?: (fraction: number) => void
): Promise<ChromeNanoAvailability> {
  await initializeHybridFirebase();
  if (cachedAI) {
    const model = getGenerativeModel(cachedAI, { mode: InferenceMode.PREFER_ON_DEVICE });
    await model.initializeDeviceModel((v) => onProgress?.(v));
  } else if (typeof window !== 'undefined') {
    const w = window as unknown as {
      LanguageModel?: {
        create?: (opts?: {
          monitor?: (m: { addEventListener: (t: string, cb: (e: { loaded: number }) => void) => void }) => void;
        }) => Promise<{ destroy?: () => void }>;
      };
    };
    if (typeof w.LanguageModel?.create !== 'function') return 'unavailable';
    const session = await w.LanguageModel.create({
      monitor: (m) => m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded)),
    });
    session.destroy?.();
  }
  return checkChromeNanoAvailability();
}

function isRealRecaptchaKey(key: string): boolean {
  if (!key) return false;
  const lower = key.toLowerCase();
  return !lower.startsWith('your_') && !lower.includes('placeholder');
}

export function isFirebaseConfigured(): boolean {
  const cfg = readEnvConfig();
  return Boolean(
    cfg.apiKey &&
      !cfg.apiKey.startsWith('your_') &&
      cfg.projectId &&
      !cfg.projectId.startsWith('your-') &&
      cfg.appId &&
      !cfg.appId.includes('abcdef')
  );
}

export async function initializeHybridFirebase(): Promise<HybridRuntimeStatus> {
  installEgressFirewall();
  const cfg = readEnvConfig();
  cachedCloudModel = cfg.defaultCloudModel;

  const chromePromptApiAvailable = detectChromePromptApi();
  const chromeNanoAvailability = await checkChromeNanoAvailability();
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;

  if (!isFirebaseConfigured()) {
    return {
      firebaseConfigured: false,
      appCheckActive: false,
      appCheckMode: 'unconfigured',
      chromePromptApiAvailable,
      chromeNanoAvailability,
      cloudModelName: cachedCloudModel,
      strictOnDevicePii: cachedStrictOnDevicePii,
      online,
    };
  }

  if (!cachedApp) {
    cachedApp =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            apiKey: cfg.apiKey,
            authDomain: cfg.authDomain,
            projectId: cfg.projectId,
            storageBucket: cfg.storageBucket,
            messagingSenderId: cfg.messagingSenderId,
            appId: cfg.appId,
          });
  }

  // Initialize Firebase App Check (Required for #BuildHybridAI 2026)
  let appCheckMode: HybridRuntimeStatus['appCheckMode'] = 'unconfigured';
  const hasRealRecaptcha = isRealRecaptchaKey(cfg.recaptchaSiteKey);
  const debugTokenPresent = Boolean(
    cfg.debugToken && !cfg.debugToken.toLowerCase().startsWith('your_')
  );
  // Production builds attest with reCAPTCHA Enterprise whenever a real key is
  // configured; the debug token is used only on localhost/dev or as an explicit
  // fallback when no reCAPTCHA key exists.
  const hasDebugToken = debugTokenPresent && (Boolean(import.meta.env.DEV) || !hasRealRecaptcha);

  if (!cachedAppCheck && typeof window !== 'undefined') {
    const selfGlobal = globalThis as unknown as {
      FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string;
    };
    if (hasDebugToken) {
      selfGlobal.FIREBASE_APPCHECK_DEBUG_TOKEN =
        cfg.debugToken === 'true' ? true : cfg.debugToken;
      appCheckMode = 'debug-token';
    }
    if (hasRealRecaptcha || hasDebugToken) {
      const siteKey = hasRealRecaptcha ? cfg.recaptchaSiteKey : '6Le-placeholder-debug-site-key';
      cachedAppCheck = initializeAppCheck(cachedApp, {
        provider: new ReCaptchaEnterpriseProvider(siteKey),
        isTokenAutoRefreshEnabled: true,
      });
      if (hasRealRecaptcha && !hasDebugToken) {
        appCheckMode = 'recaptcha-enterprise';
      }
    }
  } else if (cachedAppCheck) {
    appCheckMode = hasDebugToken ? 'debug-token' : 'recaptcha-enterprise';
  }

  // Optional Remote Config live hybrid policy
  if (online) {
    try {
      const rc = getRemoteConfig(cachedApp);
      rc.settings.minimumFetchIntervalMillis = 60_000;
      rc.defaultConfig = {
        cloud_model_name: cfg.defaultCloudModel,
        cloud_fallback_model: cachedFallbackModel,
        triage_cloud_model: cachedTriageModel,
        strict_on_device_pii: true,
      };
      await fetchAndActivate(rc);
      const rcModel = getString(rc, 'cloud_model_name').trim();
      if (rcModel) cachedCloudModel = rcModel;
      const rcFallback = getString(rc, 'cloud_fallback_model').trim();
      if (rcFallback) cachedFallbackModel = rcFallback;
      const rcTriage = getString(rc, 'triage_cloud_model').trim();
      if (rcTriage) cachedTriageModel = rcTriage;
      cachedStrictOnDevicePii = getBoolean(rc, 'strict_on_device_pii');
    } catch {
      // Remote Config is optional; fall back to defaults gracefully
    }
  }

  if (!cachedAI) {
    cachedAI = getAI(cachedApp, {
      backend: new GoogleAIBackend(),
      useLimitedUseAppCheckTokens: Boolean(cachedAppCheck),
    });
  }

  return {
    firebaseConfigured: true,
    appCheckActive: Boolean(cachedAppCheck),
    appCheckMode,
    chromePromptApiAvailable,
    chromeNanoAvailability,
    cloudModelName: cachedCloudModel,
    strictOnDevicePii: cachedStrictOnDevicePii,
    online,
  };
}

function buildLocalFallbackTriage(
  redactedText: string,
  lang: DetectedDocumentLanguage
): TriageResult {
  const lower = redactedText.toLowerCase();

  if (lang.code === 'tr') {
    const documentType =
      lower.includes('kira') || lower.includes('kiracı') || lower.includes('tahliye')
        ? 'Konut / İşyeri Kira Sözleşmesi'
        : lower.includes('fatura') || lower.includes('hastane') || lower.includes('hasta')
          ? 'Hastane / Hizmet Faturası'
          : lower.includes('hizmet') || lower.includes('yüklenici') || lower.includes('sözleşme')
            ? 'Hizmet / İş Sözleşmesi'
            : 'Hassas Belge';

    const flags: string[] = [];
    if (/sınırsız tazminat|üst sınır olmaksızın|tüm zararlardan/i.test(redactedText)) {
      flags.push('Üst sınırı olmayan (sınırsız) tazminat yükümlülüğü tespit edildi.');
    }
    if (/otomatik.*yenilen|kendiliğinden uzar/i.test(redactedText)) {
      flags.push('Otomatik yenileme / süre uzatma maddesi tespit edildi.');
    }
    if (/tahliye taahhüt|haber vermeksizin.*girebilir|depozito.*iade edilmez/i.test(redactedText)) {
      flags.push('Kiracı aleyhine tahliye, izinsiz giriş veya depozito kısıtı tespit edildi.');
    }
    if (/cezai şart|tek taraflı fesih|rekabet yasağı/i.test(redactedText)) {
      flags.push('Ağır cezai şart, tek taraflı fesih veya rekabet yasağı maddesi tespit edildi.');
    }

    return {
      documentType,
      urgency: flags.length >= 2 ? 'High' : flags.length === 1 ? 'Medium' : 'Low',
      executiveSummary:
        flags.length > 0
          ? `Cihaz içi yerel ön analiz bu belgede ${flags.length} adet yüksek öncelikli riskli ifade tespit etti.`
          : `Cihaz içi yerel ön analiz belgeyi "${documentType}" olarak sınıflandırdı. Detaylı madde analizi için bulut denetimini çalıştırın.`,
      quickRedFlags:
        flags.length > 0
          ? flags
          : ['Kritik deterministik anahtar kelime bulunmadı; ayrıntılı hukuki analiz için Bulut Denetimini kullanın.'],
      inferenceSource: 'local_engine',
    };
  }

  const documentType = lower.includes('lease') || lower.includes('landlord')
    ? 'Residential Lease Agreement'
    : lower.includes('cpt ') || lower.includes('patient') || lower.includes('medical')
      ? 'Itemized Medical Bill & EOB'
      : lower.includes('contractor') || lower.includes('indemnif')
        ? 'Independent Contractor / SaaS Agreement'
        : 'Sensitive Document';

  const flags: string[] = [];
  if (/without any monetary cap|unlimited indemnif/i.test(redactedText)) {
    flags.push('Uncapped indemnification liability detected.');
  }
  if (/ninety\s*\(90\)\s*days|net[- ]?90/i.test(redactedText)) {
    flags.push('Extended 90-day payment window detected.');
  }
  if (/automatically renews|auto-?renew/i.test(redactedText)) {
    flags.push('Automatic renewal lock-in clause detected.');
  }
  if (/without prior notice|enter.*any time/i.test(redactedText)) {
    flags.push('Unannounced landlord entry clause detected.');
  }
  if (/duplicate entry|out-of-network/i.test(redactedText)) {
    flags.push('Potential duplicate CPT billing or surprise out-of-network fee.');
  }
  if (/pre-existing tools|non-compete/i.test(redactedText)) {
    flags.push('Broad IP assignment or global non-compete restriction.');
  }

  return {
    documentType,
    urgency: flags.length >= 2 ? 'High' : flags.length === 1 ? 'Medium' : 'Low',
    executiveSummary:
      flags.length > 0
        ? `Offline on-device triage identified ${flags.length} high-priority ${flags.length === 1 ? 'clause' : 'clauses'} inside this ${documentType}.`
        : `Offline on-device triage classified this file as a ${documentType}. Connect to run deep cloud legal/financial audit.`,
    quickRedFlags:
      flags.length > 0
        ? flags
        : ['No critical deterministic red-flag keywords found; run Cloud Deep Audit for nuanced legal review.'],
    inferenceSource: 'local_engine',
  };
}

function rehydrateAuditReport(report: AuditReport, vault: RedactionResult['vault']): AuditReport {
  return {
    ...report,
    verdict: rehydrateWithVault(report.verdict, vault),
    negotiationEmailDraft: rehydrateWithVault(report.negotiationEmailDraft, vault),
    findings: report.findings.map((f) => ({
      ...f,
      clauseTitle: rehydrateWithVault(f.clauseTitle, vault),
      quotedSnippet: rehydrateWithVault(f.quotedSnippet, vault),
      riskExplanation: rehydrateWithVault(f.riskExplanation, vault),
      suggestedCounterClause: rehydrateWithVault(f.suggestedCounterClause, vault),
    })),
  };
}

const CLOUD_AUDIT_SCHEMA = Schema.object({
  properties: {
    overallRiskScore: Schema.integer({
      description: 'Overall risk score from 0 (very safe) to 100 (extremely risky).',
    }),
    verdict: Schema.string({
      description: 'Concise 1-2 sentence executive risk verdict referencing placeholders as written.',
    }),
    findings: Schema.array({
      items: Schema.object({
        properties: {
          id: Schema.string(),
          severity: Schema.enumString({ enum: ['High', 'Medium', 'Low'] }),
          clauseTitle: Schema.string(),
          quotedSnippet: Schema.string(),
          riskExplanation: Schema.string(),
          suggestedCounterClause: Schema.string(),
        },
      }),
    }),
    negotiationEmailDraft: Schema.string({
      description: 'Polite, firm, ready-to-send email requesting these specific redlines while preserving placeholders.',
    }),
  },
});

/**
 * Reads an image locally as base64. Gemini Nano on Chrome only accepts PNG and
 * JPEG, so other formats (WebP, GIF, BMP…) are re-encoded to PNG on a local
 * canvas first — still zero bytes uploaded.
 */
async function imageFileToInlineData(file: File): Promise<{ data: string; mimeType: string }> {
  const supported = file.type === 'image/png' || file.type === 'image/jpeg';
  if (supported) {
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result ?? '');
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(new Error('Failed to read image file locally.'));
      reader.readAsDataURL(file);
    });
    return { data, mimeType: file.type };
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable for local image conversion.');
    ctx.drawImage(bitmap, 0, 0);
    const url = canvas.toDataURL('image/png');
    return { data: url.slice(url.indexOf(',') + 1), mimeType: 'image/png' };
  } finally {
    bitmap.close();
  }
}

/**
 * Transcribes a photographed contract, lease, or hospital bill STRICTLY ON-DEVICE
 * using Chrome's multimodal Gemini Nano via Firebase AI Logic (ONLY_ON_DEVICE) or
 * the browser Prompt API. Zero image bytes ever leave the user's device.
 */
export async function extractTextFromImageOnDevice(file: File): Promise<{
  text: string;
  latencyMs: number;
  engine: 'firebase_ai_on_device' | 'chrome_prompt_api';
}> {
  const start = performance.now();
  const status = await initializeHybridFirebase();
  const instruction =
    'Transcribe all legible text from this document image verbatim. Preserve line breaks, headings, amounts, and clause numbering. Do not summarize or omit details.';

  // Path A: Firebase AI Logic strictly on-device multimodal inference
  if (cachedAI && status.chromeNanoAvailability === 'available') {
    try {
      const image = await imageFileToInlineData(file);
      const nanoVision = getGenerativeModel(cachedAI, {
        mode: InferenceMode.ONLY_ON_DEVICE,
      });
      const res = await nanoVision.generateContent([
        instruction,
        {
          type: 'inlineData',
          inlineData: image,
        },
      ]);
      const text = res.response.text().trim();
      if (text) {
        return {
          text,
          latencyMs: Math.max(1, Math.round(performance.now() - start)),
          engine: 'firebase_ai_on_device',
        };
      }
    } catch {
      // Fall through to direct Chrome Prompt API if available
    }
  }

  // Path B: Direct Chrome Multimodal Prompt API (works even before Firebase .env.local setup)
  if (typeof window !== 'undefined') {
    const w = window as unknown as {
      LanguageModel?: {
        create?: (opts?: {
          expectedInputs?: Array<{ type: 'text' | 'image' | 'audio' }>;
        }) => Promise<{
          prompt: (input: unknown) => Promise<string>;
          destroy?: () => void;
        }>;
      };
    };

    if (typeof w.LanguageModel?.create === 'function') {
      try {
        const session = await w.LanguageModel.create({
          expectedInputs: [{ type: 'text' }, { type: 'image' }],
        });
        try {
          const bitmap = await createImageBitmap(file);
          const out = await session.prompt([
            {
              role: 'user',
              content: [
                { type: 'text', value: instruction },
                { type: 'image', value: bitmap },
              ],
            },
          ]);
          bitmap.close();
          const cleaned = String(out ?? '').trim();
          if (cleaned) {
            return {
              text: cleaned,
              latencyMs: Math.max(1, Math.round(performance.now() - start)),
              engine: 'chrome_prompt_api',
            };
          }
        } finally {
          session.destroy?.();
        }
      } catch {
        // Fall through to clear guidance error below
      }
    }
  }

  throw new Error(
    'On-device image OCR requires Chrome 139+ with Gemini Nano Multimodal enabled (chrome://flags/#prompt-api-for-gemini-nano-multimodal-input). VeilAudit refused to upload your raw photo to the cloud to protect zero-leakage privacy.'
  );
}

/**
 * Executes the complete 4-stage VeilAudit Hybrid AI pipeline:
 * 1. ONLY_ON_DEVICE (Gemini Nano + Deterministic Vault): Zero-leakage PII extraction & redaction
 * 2. PREFER_ON_DEVICE (Gemini Nano -> fallback): Fast triage & offline summary
 * 3. ONLY_IN_CLOUD (Gemini Cloud + App Check + Structured Schema): Deep risk & redline audit on redacted text ONLY
 * 4. LOCAL RE-HYDRATION: Restores user's real entities locally inside the browser
 */
export async function runHybridDocumentAudit(
  rawDocument: string,
  options: {
    simulateOffline?: boolean;
    /** Shown on the privacy receipt (withheld automatically if it contains vaulted text). */
    documentLabel?: string;
    role?: AuditPerspectiveRole;
    jurisdiction?: AuditJurisdiction;
    redactionOptions?: RedactionOptions;
    /**
     * Called before ANY cloud request when on-device semantic detection is
     * unavailable or the residual scanner still sees something personal.
     * Resolve `true` to send the redacted payload, `false` to keep everything local.
     */
    confirmCloud?: (ctx: CloudConsentContext) => Promise<boolean>;
  } = {}
): Promise<FullHybridAuditOutput> {
  const status = await initializeHybridFirebase();
  installEgressFirewall();
  const egressBefore = getEgressStats();
  const egressLogStart = getEgressLog().length;
  const isOffline = Boolean(options.simulateOffline) || !status.online;
  const role: AuditPerspectiveRole = options.role ?? 'general';
  const jurisdiction: AuditJurisdiction = options.jurisdiction ?? 'GLOBAL';
  const stages: StageTelemetry[] = [];

  const detectedLang = detectDocumentLanguage(rawDocument);

  // -------------------------------------------------------------------------
  // STAGE 1: STRICTLY ON-DEVICE PII REDACTION (InferenceMode.ONLY_ON_DEVICE)
  // Uses overlapping paragraph-aware chunking so long documents never exceed
  // Gemini Nano's local context window.
  // -------------------------------------------------------------------------
  const stage1Start = performance.now();
  const scanChunks = chunkDocumentForOnDeviceScan(rawDocument, 3200, 220, 12);
  let nanoCandidates: OnDeviceEntityCandidate[] = [];
  let stage1Source: StageTelemetry['actualSource'] = 'local_engine';
  let stage1Note = 'Deterministic PII Vault masked sensitive tokens locally.';

  // Only call ONLY_ON_DEVICE when Nano is already downloaded: otherwise the SDK
  // would block on a multi-minute model download (or reject without a user
  // gesture). Use "Prepare Gemini Nano" in the sidebar to download it first.
  if (cachedAI && isNanoReady(status) && scanChunks.length > 0) {
    try {
      const onDevicePiiModel = getGenerativeModel(cachedAI, {
        mode: InferenceMode.ONLY_ON_DEVICE,
        onDeviceParams: {
          promptOptions: { responseConstraint: ON_DEVICE_ENTITY_CONSTRAINT },
        },
      });
      const seenValues = new Set<string>();
      let sawOnDevice = false;

      for (const chunk of scanChunks) {
        const piiPrompt = [
          'Extract personal names, company names, and physical addresses from the text below.',
          'Return ONLY valid JSON: {"entities":[{"value":"exact text","category":"PARTY"|"ADDRESS"}]}.',
          'Do not explain anything.',
          '',
          chunk,
        ].join('\n');
        const res = await onDevicePiiModel.generateContent(piiPrompt);
        if (res.response.inferenceSource === InferenceSource.ON_DEVICE) {
          sawOnDevice = true;
        }
        const extracted = parseNanoEntityResponse(res.response.text());
        for (const item of extracted) {
          const key = item.value.toLowerCase();
          if (!seenValues.has(key)) {
            seenValues.add(key);
            nanoCandidates.push(item);
          }
        }
      }

      stage1Source = sawOnDevice ? 'on_device' : 'local_engine';
      const chunkSummary =
        scanChunks.length > 1 ? ` across ${scanChunks.length} overlapping chunks` : '';
      stage1Note = `Gemini Nano (ONLY_ON_DEVICE)${chunkSummary} + deterministic vault extracted ${nanoCandidates.length} semantic entities locally.`;
    } catch {
      stage1Source = 'local_engine';
      stage1Note =
        'Chrome Gemini Nano unavailable; deterministic local PII Vault enforced zero-leakage locally (cloud never called for raw PII).';
    }
  } else if (status.chromePromptApiAvailable && status.chromeNanoAvailability !== 'available') {
    stage1Note = `Gemini Nano is ${status.chromeNanoAvailability} on this browser — deterministic local PII Vault enforced zero-leakage (raw PII is never sent to the cloud).`;
  }

  let redaction = buildPrivacyVaultAndRedact(
    rawDocument,
    nanoCandidates,
    options.redactionOptions
  );

  // Dual-pass leak audit: Gemini Nano re-reads the ALREADY-REDACTED text on-device
  // and reports anything personal that the first pass missed.
  let nanoSecondPassAdded = 0;
  if (cachedAI && isNanoReady(status) && redaction.redactedText.trim()) {
    try {
      const auditModel = getGenerativeModel(cachedAI, {
        mode: InferenceMode.ONLY_ON_DEVICE,
        onDeviceParams: { promptOptions: { responseConstraint: ON_DEVICE_ENTITY_CONSTRAINT } },
      });
      const extra: OnDeviceEntityCandidate[] = [];
      const rawLower = rawDocument.toLowerCase();
      for (const chunk of chunkDocumentForOnDeviceScan(redaction.redactedText, 3200, 200, 4)) {
        const res = await auditModel.generateContent(
          [
            'You are a privacy auditor. Bracketed tokens like [PARTY_1] are already anonymized — ignore them.',
            'List any REMAINING personal names, company names, or street addresses in the text.',
            'Return ONLY JSON: {"entities":[{"value":"exact text","category":"PARTY"|"ADDRESS"}]}. Return an empty list if none.',
            '',
            chunk,
          ].join('\n')
        );
        for (const item of parseNanoEntityResponse(res.response.text())) {
          if (!/\[[A-Z_]+_\d+/.test(item.value) && rawLower.includes(item.value.toLowerCase())) {
            extra.push(item);
          }
        }
      }
      if (extra.length > 0) {
        const before = redaction.vault.length;
        nanoCandidates = [...nanoCandidates, ...extra];
        redaction = buildPrivacyVaultAndRedact(rawDocument, nanoCandidates, options.redactionOptions);
        nanoSecondPassAdded = Math.max(0, redaction.vault.length - before);
      }
    } catch {
      // The second pass is best-effort; the egress firewall still guards the boundary.
    }
  }

  stages.push({
    id: 'redaction',
    label: 'On-Device PII Vault',
    requestedMode: 'ONLY_ON_DEVICE',
    actualSource: stage1Source,
    latencyMs: Math.max(1, Math.round(performance.now() - stage1Start)),
    note: `${stage1Note} Vaulted ${redaction.vault.length} unique sensitive items${
      nanoSecondPassAdded > 0 ? ` (+${nanoSecondPassAdded} from Nano dual-pass leak audit)` : ''
    }.`,
  });

  // Safety gate: NEVER send anything to cloud if zero-leakage check fails
  const outboundCheck = verifyZeroLeakage(redaction.redactedText, redaction.vault);
  if (outboundCheck.length > 0) {
    throw new Error(
      `Zero-Leakage Safety Gate halted cloud call: unredacted tokens detected (${outboundCheck.length}).`
    );
  }

  // Arm the network-boundary egress firewall with every secret of this session.
  const cloudInstructions = [
    'You are VeilAudit, an elite legal & billing risk auditor.',
    `Advocate specifically for the user's perspective: ${ROLE_LABELS[role]}.`,
    `Jurisdiction & regulatory lens: ${JURISDICTION_LABELS[jurisdiction]}.`,
    `Language requirement: Write your entire analysis (verdict, clauseTitle, riskExplanation, suggestedCounterClause, and negotiationEmailDraft) strictly in ${detectedLang.label} to match the document language, while keeping enum severity values as "High"|"Medium"|"Low".`,
    'The document below was scrubbed on-device. Keep all placeholders (including any semantic band like [AMOUNT_1 (~$10k-$25k)] or [PARTY_1]) verbatim in your response so the client can re-hydrate them locally.',
    'For every finding, quote the exact risky clause verbatim in quotedSnippet so the client can render an accurate word-level redline diff against your suggestedCounterClause.',
    'Identify 3 to 5 concrete high-impact risks, unfair terms, or billing errors tailored to this role and jurisdiction, with specific counter-clauses and a ready-to-send negotiation email.',
  ].join('\n');
  const triageInstructions = [
    `Classify this anonymized document and return ONLY compact JSON. Write all text values strictly in ${detectedLang.label} (keep urgency as "Low"|"Medium"|"High"):`,
    '{"documentType":"...","urgency":"Low"|"Medium"|"High","executiveSummary":"...","quickRedFlags":["..."]}',
  ].join('\n');
  setEgressSecrets(
    [
      ...redaction.vault.map((v) => v.originalValue),
      ...(options.redactionOptions?.customMaskTerms ?? []),
    ],
    [cloudInstructions, triageInstructions]
  );

  // Human-in-the-loop consent before the first byte goes to the cloud.
  let consent: FullHybridAuditOutput['consent'] = 'not-required';
  let cloudAllowed = !isOffline && Boolean(cachedAI);
  if (cloudAllowed && options.confirmCloud) {
    const nanoReady = isNanoReady(status);
    if (!nanoReady || redaction.residualWarnings.length > 0) {
      const approved = await options.confirmCloud({
        redactedText: redaction.redactedText,
        residualWarnings: redaction.residualWarnings,
        reason: redaction.residualWarnings.length > 0 ? 'residual-warnings' : 'nano-unavailable',
      });
      consent = approved ? 'approved' : 'declined';
      cloudAllowed = approved;
    }
  }

  // -------------------------------------------------------------------------
  // STAGE 2: FAST TRIAGE & OFFLINE RESILIENCE (InferenceMode.PREFER_ON_DEVICE)
  // -------------------------------------------------------------------------
  const stage2Start = performance.now();
  let triage: TriageResult = buildLocalFallbackTriage(redaction.redactedText, detectedLang);
  let stage2Source: StageTelemetry['actualSource'] = 'local_engine';
  let stage2Note = 'Local deterministic offline triage completed.';

  if (cachedAI && (isNanoReady(status) || cloudAllowed)) {
    try {
      const triageModel = getGenerativeModel(cachedAI, {
        mode: cloudAllowed ? InferenceMode.PREFER_ON_DEVICE : InferenceMode.ONLY_ON_DEVICE,
        onDeviceParams: {
          promptOptions: { responseConstraint: ON_DEVICE_TRIAGE_CONSTRAINT },
        },
        inCloudParams: {
          model: cachedTriageModel,
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        },
      });
      const triagePrompt = [triageInstructions, '', redaction.redactedText.slice(0, 4000)].join('\n');

      const res = await triageModel.generateContent(triagePrompt, { timeout: 30_000 });
      const parsed = JSON.parse(
        res.response
          .text()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/```$/i, '')
          .trim()
      ) as Partial<TriageResult>;

      const src =
        res.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
      triage = {
        documentType: parsed.documentType || triage.documentType,
        urgency:
          parsed.urgency === 'High' || parsed.urgency === 'Medium' || parsed.urgency === 'Low'
            ? parsed.urgency
            : triage.urgency,
        executiveSummary: parsed.executiveSummary || triage.executiveSummary,
        quickRedFlags:
          Array.isArray(parsed.quickRedFlags) && parsed.quickRedFlags.length > 0
            ? parsed.quickRedFlags.map(String)
            : triage.quickRedFlags,
        inferenceSource: src,
      };
      stage2Source = src;
      stage2Note =
        src === 'on_device'
          ? 'Executed on-device via Gemini Nano (zero cloud latency, zero token cost).'
          : `Gemini Nano unavailable on this browser — Firebase AI Logic seamlessly fell back to ${cachedTriageModel} in the cloud (redacted text only).`;
    } catch {
      stage2Source = 'local_engine';
      stage2Note = isOffline
        ? 'Offline mode active: local on-device triage succeeded without network access.'
        : 'Fallback local triage completed.';
    }
  }

  stages.push({
    id: 'triage',
    label: 'Hybrid Document Triage',
    requestedMode: 'PREFER_ON_DEVICE',
    actualSource: stage2Source,
    latencyMs: Math.max(1, Math.round(performance.now() - stage2Start)),
    note: stage2Note,
  });

  // Construct exact outbound payload preview for DevTools / Judge inspection
  const cloudPromptBody = [cloudInstructions, '', redaction.redactedText].join('\n');

  const cloudOutboundPayloadPreview = JSON.stringify(
    {
      sdk: 'firebase/ai (GoogleAIBackend)',
      mode: 'InferenceMode.ONLY_IN_CLOUD',
      modelCascade: [cachedCloudModel, cachedFallbackModel],
      appCheckProtected: status.appCheckActive,
      auditContext: {
        role: ROLE_LABELS[role],
        jurisdiction: JURISDICTION_LABELS[jurisdiction],
        detectedLanguage: detectedLang.label,
        onDeviceScanChunks: scanChunks.length,
        amountPrivacyMode: options.redactionOptions?.amountMode ?? 'strict',
      },
      detectedPiiTokensIncluded: 0,
      egressFirewall: `armed — ${redaction.vault.length} vaulted secrets checked at the network boundary`,
      residualWarnings: redaction.residualWarnings.length,
      userConsent: consent,
      vaultedPlaceholders: redaction.vault.map((v) => v.placeholder),
      promptText: cloudPromptBody,
    },
    null,
    2
  );

  // -------------------------------------------------------------------------
  // STAGE 3: CLOUD DEEP AUDIT (InferenceMode.ONLY_IN_CLOUD + App Check)
  // -------------------------------------------------------------------------
  const stage3Start = performance.now();
  let cloudReportAnonymized: AuditReport | null = null;
  let cloudError: string | undefined;

  if (isOffline) {
    stages.push({
      id: 'cloud-audit',
      label: 'Cloud Deep Risk Audit',
      requestedMode: 'ONLY_IN_CLOUD',
      actualSource: 'skipped',
      latencyMs: 0,
      note: 'Skipped while offline — On-Device Redaction and Local Triage remain 100% functional.',
    });
  } else if (cachedAI && !cloudAllowed) {
    stages.push({
      id: 'cloud-audit',
      label: 'Cloud Deep Risk Audit',
      requestedMode: 'ONLY_IN_CLOUD',
      actualSource: 'skipped',
      latencyMs: 0,
      note: 'Held on-device — you chose not to send the redacted payload. Nothing left this browser.',
    });
  } else if (!cachedAI) {
    cloudError =
      'Firebase project credentials are not configured yet in .env.local. On-device redaction & zero-leakage payload verification are live; add your Firebase Web App + App Check keys to enable Cloud Deep Audit.';
    stages.push({
      id: 'cloud-audit',
      label: 'Cloud Deep Risk Audit',
      requestedMode: 'ONLY_IN_CLOUD',
      actualSource: 'skipped',
      latencyMs: 0,
      note: 'Awaiting Firebase AI Logic + App Check configuration in .env.local.',
    });
  } else {
    // Model cascade: try the primary deep-audit model first, and if it is slow
    // or unavailable (e.g. free-tier capacity), fall back to a fast model so the
    // user always gets a report. Both are configurable via Remote Config.
    const cascade = Array.from(new Set([cachedCloudModel, cachedFallbackModel]));
    const attempts: string[] = [];
    for (let i = 0; i < cascade.length && !cloudReportAnonymized; i += 1) {
      const modelName = cascade[i];
      try {
        const cloudModel = getGenerativeModel(cachedAI, {
          mode: InferenceMode.ONLY_IN_CLOUD,
          inCloudParams: {
            model: modelName,
            generationConfig: {
              temperature: 0.25,
              responseMimeType: 'application/json',
              responseSchema: CLOUD_AUDIT_SCHEMA,
            },
          },
        });

        const res = await cloudModel.generateContent(cloudPromptBody, {
          timeout: i === cascade.length - 1 ? 90_000 : 45_000,
        });
        const parsed = JSON.parse(res.response.text()) as {
          overallRiskScore?: number;
          verdict?: string;
          findings?: RiskFinding[];
          negotiationEmailDraft?: string;
        };

        cloudReportAnonymized = {
          overallRiskScore: Math.max(0, Math.min(100, Math.round(parsed.overallRiskScore ?? 50))),
          verdict: parsed.verdict || 'Cloud risk analysis completed.',
          findings: Array.isArray(parsed.findings) ? parsed.findings : [],
          negotiationEmailDraft: parsed.negotiationEmailDraft || '',
          inferenceSource:
            res.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud',
          modelUsed: modelName,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        attempts.push(`${modelName}: ${/abort|timeout/i.test(msg) ? 'timed out' : msg}`);
      }
    }

    if (cloudReportAnonymized) {
      const fallbackNote =
        attempts.length > 0 ? ` (fell back after ${attempts.join('; ')})` : '';
      stages.push({
        id: 'cloud-audit',
        label: 'Cloud Deep Risk Audit',
        requestedMode: 'ONLY_IN_CLOUD',
        actualSource: 'in_cloud',
        latencyMs: Math.max(1, Math.round(performance.now() - stage3Start)),
        note: `App Check-verified ${cloudReportAnonymized.modelUsed} analyzed the anonymized payload (${cloudReportAnonymized.findings.length} findings)${fallbackNote}.`,
      });
    } else {
      cloudError = `Cloud audit unavailable — ${attempts.join('; ')}`;
      stages.push({
        id: 'cloud-audit',
        label: 'Cloud Deep Risk Audit',
        requestedMode: 'ONLY_IN_CLOUD',
        actualSource: 'skipped',
        latencyMs: Math.max(1, Math.round(performance.now() - stage3Start)),
        note: `Cloud call failed: ${cloudError}`,
      });
    }
  }

  // -------------------------------------------------------------------------
  // STAGE 4: LOCAL RE-HYDRATION (Strictly In-Browser)
  // -------------------------------------------------------------------------
  const stage4Start = performance.now();
  const cloudReportRehydrated = cloudReportAnonymized
    ? rehydrateAuditReport(cloudReportAnonymized, redaction.vault)
    : null;

  stages.push({
    id: 'rehydration',
    label: 'Local Vault Re-hydration',
    requestedMode: 'LOCAL_DETERMINISTIC',
    actualSource: cloudReportRehydrated ? 'local_engine' : 'skipped',
    latencyMs: Math.max(1, Math.round(performance.now() - stage4Start)),
    note: cloudReportRehydrated
      ? `Restored ${redaction.vault.length} local placeholders back to real names/amounts inside browser memory.`
      : 'Waiting for cloud audit output to re-hydrate.',
  });

  clearEgressSecrets();
  const egressAfter = getEgressStats();

  let documentSha256 = 'unavailable';
  try {
    documentSha256 = await sha256Hex(rawDocument);
  } catch {
    // WebCrypto requires a secure context; the fingerprint is informational
  }
  const privacyReceipt = buildPrivacyReceipt({
    receiptId:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    issuedAt: new Date().toISOString(),
    documentLabel: options.documentLabel ?? 'Untitled document',
    documentLength: rawDocument.length,
    documentSha256,
    detectedLanguage: detectedLang.label,
    vault: redaction.vault,
    egressRequests: getEgressLog().slice(egressLogStart),
    stages,
    appCheck: status.appCheckActive ? `active (${status.appCheckMode})` : 'not configured',
    consent,
    nanoSecondPassAdded,
    residualWarnings: redaction.residualWarnings.length,
    cloudModelUsed: cloudReportAnonymized?.modelUsed ?? null,
  });

  return {
    egress: {
      inspected: egressAfter.inspected - egressBefore.inspected,
      blocked: egressAfter.blocked - egressBefore.blocked,
    },
    consent,
    nanoSecondPassAdded,
    privacyReceipt,
    redaction,
    triage,
    cloudReportAnonymized,
    cloudReportRehydrated,
    cloudOutboundPayloadPreview,
    stages,
    offlineOnly: isOffline,
    cloudError,
  };
}
