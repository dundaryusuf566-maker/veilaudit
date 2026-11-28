# VeilAudit — Zero-Leakage Hybrid Document Auditor

**Built for the Google Firebase `#BuildHybridAI` 2026 Hackathon.**

VeilAudit solves the single biggest blocker preventing everyday users and small businesses from using cloud AI on contracts, apartment leases, and medical bills: **sensitive personal & financial data leakage**.

Using **Firebase AI Logic Hybrid Inference**, **Firebase App Check**, and **Firebase Remote Config**, VeilAudit executes a verifiable 4-stage hybrid pipeline where **every personal detail it detects stays in the user's browser** — and anything it is unsure about is shown to the user before a single byte is sent:

1. **Stage 1 — `InferenceMode.ONLY_ON_DEVICE` (Interactive On-Device PII Vault + Multimodal OCR):** Supports drag-and-drop **PDFs** (parsed 100% locally), **photographed paper contracts/medical bills** (transcribed strictly on-device via Chrome Gemini Nano Multimodal — zero pixels uploaded), and text. Masks names, parties, emails, phones, IBANs, SSNs/TCKNs, card numbers, addresses, and amounts into local placeholders—with **human-in-the-loop custom secret masking**, 1-click unmasking, and a **Semantic Range Mode** (`[AMOUNT_1 (~$10k-$25k)]`) that lets cloud AI spot overpriced fees or 2× deposits without ever seeing exact figures.
2. **Stage 2 — `InferenceMode.PREFER_ON_DEVICE` (Instant Triage & Offline Resilience):** Classifies the document and surfaces immediate red flags on-device with zero cloud latency and zero token cost — remaining 100% functional even when completely offline, while transparently falling back to cloud when on-device inference isn't supported.
3. **Stage 3 — `InferenceMode.ONLY_IN_CLOUD` + App Check (Role & Jurisdiction-Aware Deep Risk Audit):** After passing a `verifyZeroLeakage()` safety gate, a residual-leak scanner, an optional human consent step, and a network-level **Egress Firewall**, the scrubbed document is audited from the user's chosen **perspective** (*Contractor, Tenant, Patient, Employee, Startup*) and **jurisdiction** (*US, EU/GDPR, Türkiye/KVKK, UK, Global*) via Firebase App Check–protected **Gemini 3.5 Flash-Lite** with structured JSON `Schema` output. The model is set live through Remote Config (`cloud_model_name`), e.g. switching to Gemini 3.6 Flash without a redeploy, with an automatic timeout fallback.
4. **Stage 4 — Local Vault Re-hydration, Markdown Export & Zero-Persistence Shred:** Restores the user's real entities exclusively inside browser RAM, lets judges toggle **Local Re-hydrated** ↔ **Raw Cloud Output**, exports a clean `.md` audit report, and offers a 1-click **Shred** button to zeroize all sensitive session memory instantly.

---

## Seven Layers of Leak Defence

| # | Layer | Where it runs | What it stops |
|---|---|---|---|
| 1 | **Deterministic vault** — emails, phones, IBANs, cards, SSN/EIN, checksum-validated TCKN, DOB, policy/MRN/account IDs, IPv4, US & Turkish addresses, amounts | Browser | Structured identifiers |
| 2 | **Entity detectors** — legal-entity suffixes (LLC, Inc., GmbH, A.Ş., Ltd. Şti.), honorifics (Dr., Sayın), EN/TR given-name dictionary, labelled parties | Browser | Names & companies without Nano |
| 3 | **Gemini Nano extraction** (`ONLY_ON_DEVICE`, JSON `responseConstraint`) over overlapping chunks | On-device model | Unlabelled names & addresses |
| 4 | **Gemini Nano dual-pass leak audit** — Nano re-reads the *redacted* text and reports anything personal that survived | On-device model | Misses of layers 1–3 |
| 5 | **Residual scanner + consent gate** — still-personal-looking phrases are flagged for one-click masking; if Nano is unavailable or flags remain, the user sees the exact outgoing text and must approve it | Browser | Anything heuristics can't prove safe |
| 6 | **Egress Firewall** — wraps `fetch`; every request to a Gemini endpoint is inspected at the network boundary and refused if it contains a vaulted value or any raw image/PDF bytes | Browser network layer | Bugs, SDK fallbacks, future code paths |
| 7 | **Content-Security-Policy** — the page may only connect to Firebase/Google endpoints; `frame-ancestors 'none'`, locked Permissions-Policy | Browser (HTTP headers) | Exfiltration to any other host |

**Measured, not claimed:** on a synthetic, hand-annotated EN/TR benchmark ([`src/lib/piiBenchmark.ts`](src/lib/piiBenchmark.ts)) layers 1–2 alone mask **59 / 59** structured or labelled spans with Nano switched off. The benchmark also includes deliberately hard unlabelled foreign names (e.g. *Zygmunt Wójcik*) that only Gemini Nano or the user can catch; the residual scanner surfaces them in the consent dialog instead of sending them silently. The benchmark was written by us, so treat it as a regression suite, not an independent evaluation.

---

## Platforms

| | Web / Chrome (`/src`) | Android (`/android`) |
|---|---|---|
| Stage 1 — redaction | Gemini Nano `ONLY_ON_DEVICE` + local vault | Gemini Nano `ONLY_ON_DEVICE` (via `firebase-ai-ondevice`, ML Kit Prompt API) + Kotlin port of the local vault |
| Stage 2 — triage | `PREFER_ON_DEVICE` | `PREFER_ON_DEVICE` (`OnDeviceConfig`) |
| Stage 3 — deep audit | `ONLY_IN_CLOUD`, App Check (reCAPTCHA Enterprise), model cascade | `ONLY_IN_CLOUD`, App Check (debug provider), model cascade |
| Leak guard | Egress Firewall on `fetch` + CSP | Pre-flight leak gate on every outbound prompt (the Android SDK's networking can't be intercepted) |
| Shared backend | Same Firebase project, same AI Logic + App Check enforcement | ← same |

**What we actually tested (honest status):**
- **Web:** Chrome 156 on Windows (performance class *Very High*). Stage 1 and Stage 2 ran **on-device on Gemini Nano** (`inferenceSource: on_device`); Stage 3 ran in the cloud. Warm run: vault 5.6 s, triage 2.5 s, cloud audit ~15 s (first run ~30 s longer while Nano loads into memory).
- **Android:** Redmi Note 12 Pro (Android, no Gemini Nano support). The app runs end-to-end: the Kotlin vault masks PII on the phone, `PREFER_ON_DEVICE` triage **falls back to the cloud** as designed, and the cloud audit returns a re-hydrated risk report. We could not test on-device Nano on Android because we don't own a supported phone (e.g. Pixel 10, Galaxy S25, Xiaomi 15); on such devices the same code path routes Stage 1–2 to Gemini Nano.
- **iOS:** not built (no Mac available).

### Build the Android app
1. Open `android/` in Android Studio.
2. Create `android/firebase.properties` (git-ignored):
   ```
   appId=1:<project-number>:android:<id>
   apiKey=<your Firebase web API key>
   projectId=<your-project-id>
   senderId=<project-number>
   ```
3. Run on a device. The first AI request prints an App Check debug secret in Logcat (`FirebaseAppCheck`); add it under **App Check → Apps → your Android app → ⋮ → Manage debug tokens**.

---

## #BuildHybridAI 2026 — Judge Quick Start

- **Live demo:** https://veilaudit.web.app (free, no login)
- **Demo video (2:46, web + Android, English captions):** https://youtu.be/OF46FwE2iw8 (repo copy: [`docs/demo/VeilAudit-demo.mp4`](docs/demo/VeilAudit-demo.mp4))
- **Best experience:** desktop Chrome 139+ with `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` **Enabled**, then click **Prepare Gemini Nano (on-device)** in the sidebar footer once (downloads Nano via Firebase AI Logic `initializeDeviceModel()`).
- **Without Nano:** everything still works — Stage 1 uses the deterministic on-device vault, Stage 2 falls back to cloud via `PREFER_ON_DEVICE`, and the consent dialog shows you the exact outgoing text before anything is sent.

**What to try (≈2 minutes):**
1. Pick a sample (try *Konut Kira Sözleşmesi (TR)*) → **Run Hybrid Audit**. Watch personal details dissolve into placeholders in **What the cloud sees**.
2. Without Nano, a consent dialog shows the exact outgoing text — approve it. Open **Cloud Proof** → *Cloud Request JSON* (`detectedPiiTokensIncluded: 0`, egress-firewall stats). Cross-check in DevTools → Network: only `[PARTY_1]`, `[IBAN_1]`… placeholders are sent.
3. Paste your own text with a name, then check **Privacy Vault** — anything that still looks personal is offered for one-click masking.
4. Read the telemetry bar: each stage shows the *requested* `InferenceMode` and the *actual* `response.inferenceSource` (`on_device` / `in_cloud`).
5. Toggle **Offline Demo** and run again: redaction + triage keep working, the cloud stage defers cleanly.
6. Toggle **Raw Cloud Output ↔ Local Re-hydrated**, then **Export .md** and **Shred**.

**Where Firebase AI Logic is called at runtime:** [`src/lib/firebaseHybrid.ts`](src/lib/firebaseHybrid.ts) — `getAI()`, `getGenerativeModel()` with `ONLY_ON_DEVICE` (PII extraction + photo OCR), `PREFER_ON_DEVICE` (triage), `ONLY_IN_CLOUD` (structured-schema deep audit), and `initializeDeviceModel()`.

## Built During the Submission Period

VeilAudit was created from scratch during the #BuildHybridAI 2026 submission period (Nov 11 – Nov 30, 2026); no pre-existing project code was reused. Standard open-source libraries (React, Vite, Tailwind CSS, Firebase JS SDK, lucide-react) and AI coding assistants were used, as permitted by the rules. Work completed in this period:

- 4-stage hybrid pipeline on Firebase AI Logic (`ONLY_ON_DEVICE` → `PREFER_ON_DEVICE` → `ONLY_IN_CLOUD` → local re-hydration) with live `inferenceSource` telemetry.
- Zero-leakage Privacy Vault: deterministic US/EU/TR PII patterns (incl. checksum-validated Turkish TCKN), Gemini Nano semantic entity extraction with on-device JSON `responseConstraint`, collision-proof two-phase placeholder substitution, case-insensitive masking, and a programmatic safety gate that blocks any cloud call if a raw value remains.
- Local-only PDF (FlateDecode + ToUnicode CMaps), DOCX, and photo (Gemini Nano multimodal) ingestion; WebP/GIF are re-encoded to PNG on a local canvas for Nano.
- Seven-layer leak defence: extended EN/TR entity detectors, Gemini Nano dual-pass leak audit, residual scanner with consent gate, network-level Egress Firewall, and a strict Content-Security-Policy.
- Firebase App Check (reCAPTCHA Enterprise in production, debug tokens only for localhost) with limited-use tokens, and Remote Config for the deep-audit, fallback, and triage model names (model cascade with timeouts).
- Role & jurisdiction-aware audits (incl. Türkiye/KVKK and a Turkish lease sample), word-level redline diff, negotiation email, Markdown export, one-click Shred.
- "What the cloud sees" veil view, calm Geist-based UI with reduced-motion-aware micro-interactions.
- 25 automated unit tests, including the PII benchmark, Egress Firewall and Privacy Receipt tests.
- **Privacy Receipt:** a downloadable, value-free record of every audit (SHA-256 of each outbound request, what stayed on the device, safeguards).
- **Android app** (Kotlin + Jetpack Compose) on the same Firebase project: Kotlin port of the vault, `firebase-ai-ondevice` hybrid inference, App Check, pre-flight leak gate, model cascade.

---

## Architecture

```
[Raw Contract / Lease / Medical Bill]
        │
        ▼ (Stays strictly in browser memory)
Stage 1: Firebase AI Logic (InferenceMode.ONLY_ON_DEVICE + Deterministic Vault)
        │  → Extracts PII → Replaces with [PARTY_1], [IBAN_1], [AMOUNT_1]
        │  → Nano dual-pass audit + residual scanner + consent gate
        │  → Egress Firewall inspects every outbound AI request
        ▼
Stage 2: Firebase AI Logic (InferenceMode.PREFER_ON_DEVICE)
        │  → Fast on-device classification & offline-ready red flags
        ▼ (Only scrubbed placeholder text crosses the network)
Stage 3: Firebase AI Logic (InferenceMode.ONLY_IN_CLOUD) + Firebase App Check
        │  → Structured JSON Schema risk score, clause findings, counter-clauses & email draft
        ▼
Stage 4: Local Browser Re-hydration
        │  → Restores [PARTY_1] → "Northstar FinTech Holdings LLC" locally
```

---

## Zero-to-Running Setup Guide (No Existing Firebase Project Required)

Follow these exact steps to create a brand-new free Firebase project and run VeilAudit locally in ~5 minutes:

### 1. Create a Firebase Project & Enable Firebase AI Logic
1. Open the [Firebase Console](https://console.firebase.google.com/) and click **Create a new Firebase project** (e.g. `veilaudit-hybrid-ai`).
2. In the left sidebar, open **AI Logic** (or **Build → AI Logic**) and click **Get Started**.
3. Choose the **Gemini Developer API** backend (free tier available; no Vertex AI billing setup required for hackathon testing).
4. In **Project Settings → Your apps**, click the **Web (`</>`)** icon to register a web app and copy the `firebaseConfig` values (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).

### 2. Enable Firebase App Check (Required for `#BuildHybridAI`)
1. In the Firebase Console, open **Build → App Check**.
2. Click **Apps**, select your Web app, and register **reCAPTCHA Enterprise** (or for quick local development & hackathon judging, open the overflow menu `⋮` → **Manage debug tokens** → **Add debug token** and generate a UUID debug token).
3. In **APIs**, verify that **Firebase AI Logic** is listed and protected (enforcing App Check is recommended once verified).

### 3. Configure `.env.local` & Run Locally
```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local` with your Firebase Web Config and App Check key/debug token:
```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...

# Use either a reCAPTCHA Enterprise site key OR a Firebase App Check debug token for local dev
VITE_RECAPTCHA_ENTERPRISE_SITE_KEY=
VITE_APP_CHECK_DEBUG_TOKEN=true
VITE_CLOUD_MODEL=gemini-3.5-flash-lite
```

Start the dev server:
```bash
npm run dev
```
Open `http://localhost:5173`.

### 4. Enable On-Device Gemini Nano in Chrome (Recommended for Demo Video)
To demonstrate real `ON_DEVICE` execution via Chrome's built-in Prompt API (Chrome 139+):
1. Open `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` → set to **Enabled**.
2. Open `chrome://flags/#optimization-guide-on-device-model` → set to **Enabled BypassPerfRequirement**.
3. Relaunch Chrome and visit `chrome://on-device-internals` to verify Gemini Nano is downloaded and ready.

*(If Gemini Nano isn't enabled on a viewer's browser, VeilAudit automatically executes its deterministic local PII Vault for Stage 1 and seamlessly falls back via Firebase AI Logic `PREFER_ON_DEVICE` for Stage 2 so the app never breaks.)*

---

## Testing & Production Hosting

Run all unit tests (Privacy Vault, PII benchmark, Egress Firewall, PDF/DOCX local extraction, redline diff, Markdown export):
```bash
npm test
```

**Production App Check:** create a reCAPTCHA Enterprise *website* key (Google Cloud Console → Security → reCAPTCHA) with your `*.web.app` / `*.firebaseapp.com` domains, register it under **App Check → Apps → your web app → reCAPTCHA Enterprise**, and set `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY`. When a real key is present, `vite.config.ts` strips `VITE_APP_CHECK_DEBUG_TOKEN` from production bundles so the debug token is never published.

Deploy a live public URL for Devpost judges via Firebase Hosting (`firebase.json` included):
```bash
cp .firebaserc.example .firebaserc   # replace with your Firebase project ID
npm run build
npx firebase-tools deploy --only hosting
```

---

## Included Hackathon Materials
- **`DEVPOST.md`** — Ready-to-paste English Devpost submission text (Inspiration, Architecture, Challenges, Built With tags).
- **`LICENSE`** — Open-source MIT License.
- **Zero-Server PDF Support** — Drag & drop `.pdf`, `.txt`, or `.md` files directly into the browser; PDF text streams are extracted 100% locally with zero server upload.

---

## 3-Minute `#BuildHybridAI` Hackathon Demo Video Script

- **0:00 – 0:25 (The Problem):** Show a real-looking Freelance SaaS Contract (or drag-and-drop a `.pdf` contract) containing an IBAN, Tax ID, phone number, email, and $18,500 fee. Explain why uploading raw contracts directly to cloud AI leaks sensitive PII.
- **0:25 – 1:05 (On-Device Redaction + Zero-Leakage Proof):** Click **Run Hybrid Audit**. Highlight Stage 1 (`ONLY_ON_DEVICE`) masking 8+ sensitive values into the local Browser Privacy Vault, and switch to the **Cloud Request JSON** tab + Chrome DevTools Network panel to prove `0 detected PII tokens` crossed the network.
- **1:05 – 1:45 (Offline Resilience):** Toggle **Offline Demo** (or Chrome DevTools Offline) and run again on the Apartment Lease sample. Show Stage 1 and Stage 2 (`PREFER_ON_DEVICE`) executing locally with zero network dependency while Stage 3 cleanly defers.
- **1:45 – 2:30 (App Check Cloud Deep Audit, Re-hydration & Export):** Switch back to **Hybrid Online**, run the full audit, inspect the structured risk score (e.g. `86/100`), high-severity findings (Uncapped Indemnification, Net-90 Payment, Broad IP Assignment), toggle **Raw Cloud Output** ↔ **Local Re-hydrated**, and click **Export .md** to save the complete redline report + negotiation email.
- **2:30 – 3:00 (Firebase AI Logic + App Check Recap):** Summarize how Firebase AI Logic (`ONLY_ON_DEVICE`, `PREFER_ON_DEVICE`, `ONLY_IN_CLOUD`), App Check (`useLimitedUseAppCheckTokens: true`), and Remote Config power a privacy-first hybrid architecture with a single unified SDK.
