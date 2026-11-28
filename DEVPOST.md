# Devpost Submission Sheet — VeilAudit (#BuildHybridAI 2026)

> Copy & paste the sections below directly into your **#BuildHybridAI 2026** Devpost submission form.

---

## Project Name
**VeilAudit**

## Tagline (Elevator Pitch)
Zero-leakage contract, lease, and medical bill auditor — PII stays strictly on-device with Gemini Nano while Firebase AI Logic + App Check powers deep cloud redlines.

## Built With (Devpost Tags)
`firebase`, `firebase-ai-logic`, `firebase-app-check`, `firebase-remote-config`, `firebase-hosting`, `gemini-nano`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `chrome-prompt-api`, `react`, `typescript`, `tailwindcss`, `vite`

---

## Inspiration
Freelancers, tenants, and patients routinely receive complex legal contracts, apartment leases, and itemized medical bills containing hidden traps—uncapped indemnification, Net-90 payment clauses, automatic deposit deductions, or duplicate CPT codes. Cloud LLMs are great at spotting these clauses, yet pasting a real contract containing your full name, SSN/Tax ID, IBAN, phone number, and street address into a cloud prompt creates an unacceptable privacy risk.

We built **VeilAudit** to solve a problem that **can only be solved cleanly with Hybrid AI**: keeping sensitive personal and financial entities strictly on-device while unlocking frontier cloud reasoning for deep legal and billing redlines.

---

## What It Does
VeilAudit executes a verifiable **4-stage Hybrid AI pipeline** inside the browser:

1. **Stage 1 — Strictly On-Device Interactive PII Vault & Multimodal OCR (`InferenceMode.ONLY_ON_DEVICE`):** Extracts text locally from drag-and-drop **`.pdf`** files (zero server upload) or **photographed paper contracts/medical bills** (`.png/.jpg` transcribed strictly on-device via Chrome Gemini Nano Multimodal). Masks names, parties, emails, phones, IBANs, SSNs/TCKNs, card numbers, addresses, and amounts into local placeholders. Users keep full human-in-the-loop control: they can **mask custom secrets** (like project codenames or medical diagnoses), unmask false positives in 1 click, and switch between **Strict (`[AMOUNT_1]`)** and **Semantic Range (`[AMOUNT_1 (~$10k-$25k)]`)** amount bucketing so cloud AI can still catch overpriced charges without seeing exact figures.
2. **Stage 2 — Fast Triage & Offline Resilience (`InferenceMode.PREFER_ON_DEVICE`):** Classifies the document and flags urgent clauses locally with zero cloud token cost—remaining 100% functional even offline, while transparently falling back to Gemini Cloud when on-device inference is unavailable.
3. **Stage 3 — Role & Jurisdiction–Aware Cloud Audit (`InferenceMode.ONLY_IN_CLOUD` + App Check):** After a programmatic **Zero-Leakage Safety Gate** verifies 0 detected PII tokens remain, VeilAudit sends the scrubbed payload—tailored to the user's **Role** (*Contractor, Tenant, Patient, Employee, Startup*) and **Jurisdiction** (*US, EU/GDPR, Türkiye/KVKK, UK, Global*)—to **Gemini 3.5 Flash-Lite** protected by **Firebase App Check** (`useLimitedUseAppCheckTokens: true`) with structured JSON `Schema` output.
4. **Stage 4 — Local Re-hydration, Export & One-Click Shred:** Restores the user's real entities strictly in ephemeral browser RAM, lets judges toggle **Local Re-hydrated** ↔ **Raw Cloud Output**, exports the full report as `.md`, and includes a 1-click **Shred** control that immediately wipes all raw text and vault keys from memory.

---

## Seven Layers of Leak Defence
1. Deterministic vault for structured identifiers (emails, phones, IBANs, cards, SSN/EIN, checksum-validated Turkish TCKN, DOB, policy/MRN IDs, IPs, US & Turkish addresses, amounts).
2. Local entity detectors for company suffixes (LLC, GmbH, A.Ş., Ltd. Şti.), honorifics and an EN/TR given-name dictionary — so protection holds even without Nano.
3. Gemini Nano entity extraction (`ONLY_ON_DEVICE` + JSON `responseConstraint`).
4. Gemini Nano **dual-pass leak audit** on the already-redacted text.
5. Residual scanner + **human consent gate**: if Nano is unavailable or anything still looks personal, the user sees the exact outgoing text before sending.
6. **Egress Firewall** on `fetch`: every Gemini request is inspected at the network boundary and refused if it contains a vaulted value or raw image bytes.
7. Strict **Content-Security-Policy**: the page can only talk to Firebase/Google endpoints.

On our synthetic EN/TR benchmark, layers 1–2 alone mask 59/59 structured or labelled spans with Nano off; unlabelled foreign names are surfaced to the user instead of being sent silently.

## Platforms & What We Tested
- **Web / Chrome:** verified on Chrome 156 (Windows). Gemini Nano ran Stage 1 (PII extraction) and Stage 2 (triage) on-device; only the veiled text went to Gemini 3.5 Flash-Lite in the cloud. (We default to Flash-Lite after measuring it: ~3.5 s for a full audit, while larger models sometimes queued for 40 s+ on the free tier; Remote Config can switch models live.)
- **Android:** a Kotlin + Compose app on the same Firebase project using `firebase-ai-ondevice` (`OnDeviceConfig` with `ONLY_ON_DEVICE` / `PREFER_ON_DEVICE`). Tested end-to-end on a Redmi Note 12 Pro, which has no Gemini Nano support — so the Kotlin vault protects PII locally and Firebase AI Logic falls back to the cloud for triage, exactly as designed. On Nano-capable phones the same code runs Stages 1–2 on-device; we did not have such a device to verify it.
- **Privacy Receipt:** every audit produces a shareable, value-free receipt with the SHA-256 of each outbound request so anyone can verify what left the device.

## How We Built It
- **Firebase AI Logic (`firebase/ai`):** Single unified SDK orchestrating `InferenceMode.ONLY_ON_DEVICE`, `InferenceMode.PREFER_ON_DEVICE`, and `InferenceMode.ONLY_IN_CLOUD`, reading live `response.inferenceSource` (`on_device` vs `in_cloud`) for the real-time execution telemetry bar, and enforcing typed `Schema.object` cloud outputs.
- **Firebase App Check (`firebase/app-check`):** Enabled `ReCaptchaEnterpriseProvider` with `isTokenAutoRefreshEnabled: true`, debug token support for local/judge verification, and `useLimitedUseAppCheckTokens: true` passed to `getAI()`.
- **Firebase Remote Config (`firebase/remote-config`):** Dynamically controls the cloud model (`cloud_model_name`) and strict on-device PII enforcement (`strict_on_device_pii`) without redeploying the client.
- **Zero-Server Local PDF Parser:** Pure browser-side PDF text extraction using native Web `DecompressionStream` so raw PDF contracts never leave the user's device.
- **React 19 + TypeScript + Tailwind CSS v4 + Node Unit Tests:** Clean 3-column workbench with automated unit tests verifying zero-leakage redaction, local re-hydration, FlateDecode PDF extraction, and Markdown export.

---

## Challenges We Ran Into
- **Preventing Partial-Substring Corruption:** Masking shorter strings before longer strings (e.g., masking a name before an email containing that name) could corrupt redactions. Sorting discovered entities longest-first and enforcing a post-redaction `verifyZeroLeakage()` safety gate eliminated partial leaks.
- **Browser Capability Variance:** Not every judge or user runs Chrome with Gemini Nano pre-downloaded. We designed graceful capability detection (`LanguageModel.availability()`), real-time telemetry indicators, and deterministic local fallback so the privacy guarantee holds on 100% of browsers while showcasing real `ON_DEVICE` execution on Chrome 139+.
- **Client-Side PDF Parsing Without External Workers:** Keeping raw PDFs off third-party CDNs/servers required parsing both uncompressed and `FlateDecode` compressed PDF streams cleanly in-browser with native `DecompressionStream`.

---

## Accomplishments That We're Proud Of
- **Verifiable Zero-Leakage Proof:** Judges can open Chrome DevTools Network tab right next to VeilAudit's **Outbound Cloud Payload Proof** panel and confirm with their own eyes that only placeholders leave the browser — and try to break it with their own text: the Egress Firewall and CSP refuse anything else.
- **True Hybrid Synergy:** Neither on-device alone (limited deep legal reasoning) nor cloud alone (raw PII exposure & offline failure) can match this workflow—Firebase AI Logic unites both cleanly in one SDK.
- **Production-Ready Polish:** Real drag-and-drop PDF support, live `inferenceSource` telemetry, Offline Demo mode, Re-hydrated vs. Raw Cloud comparison toggle, and 1-click Markdown export.

---

## Built During the Submission Period
VeilAudit was built from scratch between Nov 11 and Nov 30, 2026 for #BuildHybridAI 2026 — no pre-existing project code. We used standard open-source libraries (React, Vite, Tailwind CSS, Firebase JS SDK) and AI coding assistants, as the rules allow. Everything described above — the 4-stage hybrid pipeline, the zero-leakage Privacy Vault (incl. checksum-validated Turkish TCKN detection and collision-proof placeholder substitution), local PDF/DOCX/photo ingestion, App Check + Remote Config integration, redline diff, export, Shred, and 24 unit tests — was implemented during this period.

## Testing Instructions for Judges
- **Live demo:** https://veilaudit.web.app — free, no login, no test account needed.
- **Demo video (YouTube):** https://youtu.be/OF46FwE2iw8
- **Demo video (repo copy):** https://github.com/dundaryusuf566-maker/veilaudit/blob/main/docs/demo/VeilAudit-demo.mp4
- **For real on-device execution:** desktop Chrome 139+, enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, relaunch, then click **Prepare Gemini Nano (on-device)** in the sidebar footer.
- **Steps:** choose a sample → **Run Hybrid Audit** → open **Proof → Cloud Request JSON** (`detectedPiiTokensIncluded: 0`, egress-firewall stats) → toggle **Offline Demo** and re-run → toggle **Raw Cloud Output ↔ Local Re-hydrated** → **Export .md**.
- **Source:** Firebase AI Logic runtime calls live in `src/lib/firebaseHybrid.ts`.

---

## What We Learned
Hybrid AI isn't just a cost-optimization trick—it unlocks entirely new **privacy-preserving architectures** where small on-device models act as trustworthy local privacy firewalls and offline responders for frontier cloud models.

---

## What's Next for VeilAudit
- **Android (Gemini Nano 4 / ML Kit) & iOS (Apple Foundation Models)** companion apps sharing the exact same Firebase project, Remote Config policies, and App Check enforcement for camera-scanned paper contracts and medical bills.
- **Encrypted On-Device Vault History** so users can compare revised contract versions (v1 vs v2) locally without ever storing raw PII in the cloud.
