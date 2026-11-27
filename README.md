# VeilAudit — Zero-Leakage Hybrid Document Auditor

**Built for the Google Firebase `#BuildHybridAI` 2026 Hackathon.**

VeilAudit solves the single biggest blocker preventing everyday users and small businesses from using cloud AI on contracts, apartment leases, and medical bills: **sensitive personal & financial data leakage**.

Using **Firebase AI Logic Hybrid Inference**, **Firebase App Check**, and **Firebase Remote Config**, VeilAudit executes a verifiable 4-stage hybrid pipeline where **raw PII never leaves the user's browser**:

1. **Stage 1 — `InferenceMode.ONLY_ON_DEVICE` (Interactive On-Device PII Vault + Multimodal OCR):** Supports drag-and-drop **PDFs** (parsed 100% locally), **photographed paper contracts/medical bills** (transcribed strictly on-device via Chrome Gemini Nano Multimodal — zero pixels uploaded), and text. Masks names, parties, emails, phones, IBANs, SSNs/TCKNs, card numbers, addresses, and amounts into local placeholders—with **human-in-the-loop custom secret masking**, 1-click unmasking, and a **Semantic Range Mode** (`[AMOUNT_1 (~$10k-$25k)]`) that lets cloud AI spot overpriced fees or 2× deposits without ever seeing exact figures.
2. **Stage 2 — `InferenceMode.PREFER_ON_DEVICE` (Instant Triage & Offline Resilience):** Classifies the document and surfaces immediate red flags on-device with zero cloud latency and zero token cost — remaining 100% functional even when completely offline, while transparently falling back to cloud when on-device inference isn't supported.
3. **Stage 3 — `InferenceMode.ONLY_IN_CLOUD` + App Check (Role & Jurisdiction-Aware Deep Risk Audit):** After passing a strict `verifyZeroLeakage()` safety gate (`0 raw PII tokens in payload`), the scrubbed document is audited from the user's chosen **perspective** (*Contractor, Tenant, Patient, Employee, Startup*) and **jurisdiction** (*US, EU/GDPR, Türkiye/KVKK, UK, Global*) via Firebase App Check–protected **Gemini 3.6 Flash** with structured JSON `Schema` output.
4. **Stage 4 — Local Vault Re-hydration, Markdown Export & Zero-Persistence Shred:** Restores the user's real entities exclusively inside browser RAM, lets judges toggle **Local Re-hydrated** ↔ **Raw Cloud Output**, exports a clean `.md` audit report, and offers a 1-click **Shred** button to zeroize all sensitive session memory instantly.

---

## #BuildHybridAI 2026 — Judge Quick Start

- **Live demo:** https://veilaudit.web.app (free, no login)
- **Best experience:** desktop Chrome 139+ with `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` **Enabled**, then click **Prepare Gemini Nano (on-device)** in the sidebar footer once (downloads Nano via Firebase AI Logic `initializeDeviceModel()`).
- **Without Nano:** everything still works — Stage 1 uses the deterministic on-device vault, Stage 2 falls back to cloud via `PREFER_ON_DEVICE`, and raw PII still never leaves the browser.

**What to try (≈2 minutes):**
1. Pick the *Freelance SaaS Contract* sample → **Run Hybrid Audit**.
2. Open the **Proof** tab → *Cloud Request JSON* shows `rawPiiTokensIncluded: 0`. Cross-check in DevTools → Network: only `[PARTY_1]`, `[IBAN_1]`… placeholders are sent.
3. Read the telemetry bar: each stage shows the *requested* `InferenceMode` and the *actual* `response.inferenceSource` (`on_device` / `in_cloud`).
4. Toggle **Offline Demo** and run again: redaction + triage keep working, the cloud stage defers cleanly.
5. Toggle **Raw Cloud Output ↔ Local Re-hydrated**, then **Export .md** and **Shred**.

**Where Firebase AI Logic is called at runtime:** [`src/lib/firebaseHybrid.ts`](src/lib/firebaseHybrid.ts) — `getAI()`, `getGenerativeModel()` with `ONLY_ON_DEVICE` (PII extraction + photo OCR), `PREFER_ON_DEVICE` (triage), `ONLY_IN_CLOUD` (structured-schema deep audit), and `initializeDeviceModel()`.

## Built During the Submission Period

VeilAudit was created from scratch during the #BuildHybridAI 2026 submission period (Nov 11 – Nov 30, 2026); no pre-existing project code was reused. Standard open-source libraries (React, Vite, Tailwind CSS, Firebase JS SDK, lucide-react) and AI coding assistants were used, as permitted by the rules. Work completed in this period:

- 4-stage hybrid pipeline on Firebase AI Logic (`ONLY_ON_DEVICE` → `PREFER_ON_DEVICE` → `ONLY_IN_CLOUD` → local re-hydration) with live `inferenceSource` telemetry.
- Zero-leakage Privacy Vault: deterministic US/EU/TR PII patterns (incl. checksum-validated Turkish TCKN), Gemini Nano semantic entity extraction with on-device JSON `responseConstraint`, collision-proof two-phase placeholder substitution, case-insensitive masking, and a programmatic safety gate that blocks any cloud call if a raw value remains.
- Local-only PDF (FlateDecode + ToUnicode CMaps), DOCX, and photo (Gemini Nano multimodal) ingestion; WebP/GIF are re-encoded to PNG on a local canvas for Nano.
- Firebase App Check (reCAPTCHA Enterprise in production, debug tokens only for localhost) with limited-use tokens, and Remote Config for the cloud model name.
- Role & jurisdiction-aware audits (incl. Türkiye/KVKK), word-level redline diff, negotiation email, Markdown export, one-click Shred, and 17 automated unit tests.

---

## Architecture

```
[Raw Contract / Lease / Medical Bill]
        │
        ▼ (Stays strictly in browser memory)
Stage 1: Firebase AI Logic (InferenceMode.ONLY_ON_DEVICE + Deterministic Vault)
        │  → Extracts PII → Replaces with [PARTY_1], [IBAN_1], [AMOUNT_1]
        │  → Zero-Leakage Gate asserts 0 raw PII tokens remain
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
VITE_CLOUD_MODEL=gemini-3.6-flash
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

Run all unit tests (Zero-Leakage Privacy Vault, PDF/DOCX local extraction, redline diff, and Markdown report export):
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
- **0:25 – 1:05 (On-Device Redaction + Zero-Leakage Proof):** Click **Run Hybrid Audit**. Highlight Stage 1 (`ONLY_ON_DEVICE`) masking 8+ sensitive values into the local Browser Privacy Vault, and switch to the **Cloud Request JSON** tab + Chrome DevTools Network panel to prove `0 raw PII tokens` crossed the network.
- **1:05 – 1:45 (Offline Resilience):** Toggle **Offline Demo** (or Chrome DevTools Offline) and run again on the Apartment Lease sample. Show Stage 1 and Stage 2 (`PREFER_ON_DEVICE`) executing locally with zero network dependency while Stage 3 cleanly defers.
- **1:45 – 2:30 (App Check Cloud Deep Audit, Re-hydration & Export):** Switch back to **Hybrid Online**, run the full audit, inspect the structured risk score (e.g. `86/100`), high-severity findings (Uncapped Indemnification, Net-90 Payment, Broad IP Assignment), toggle **Raw Cloud Output** ↔ **Local Re-hydrated**, and click **Export .md** to save the complete redline report + negotiation email.
- **2:30 – 3:00 (Firebase AI Logic + App Check Recap):** Summarize how Firebase AI Logic (`ONLY_ON_DEVICE`, `PREFER_ON_DEVICE`, `ONLY_IN_CLOUD`), App Check (`useLimitedUseAppCheckTokens: true`), and Remote Config power a privacy-first hybrid architecture with a single unified SDK.
