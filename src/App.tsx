import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Lock,
  Menu,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AuditReportPanel } from './components/AuditReportPanel';
import { PipelineTelemetryBar } from './components/PipelineTelemetryBar';
import { VeilAuditLogo } from './components/VeilAuditLogo';
import { VeiledDocument } from './components/VeiledDocument';
import { Toast } from './components/Toast';
import { PrivacyReceiptDialog } from './components/PrivacyReceiptDialog';
import {
  JURISDICTION_LABELS,
  ROLE_LABELS,
  extractTextFromImageOnDevice,
  initializeHybridFirebase,
  prepareOnDeviceModel,
  runHybridDocumentAudit,
  type AuditJurisdiction,
  type AuditPerspectiveRole,
  type ChromeNanoAvailability,
  type CloudConsentContext,
  type FullHybridAuditOutput,
  type HybridRuntimeStatus,
} from './lib/firebaseHybrid';
import { extractTextFromDocxBuffer } from './lib/localDocxExtract';
import { extractTextFromPdfBuffer } from './lib/localPdfExtract';
import {
  buildPrivacyVaultAndRedact,
  type AmountMaskMode,
} from './lib/privacyVault';
import { SAMPLE_DOCUMENTS } from './lib/sampleDocuments';

type InspectorTab = 'document' | 'vault' | 'payload';

function formatNanoLabel(state: ChromeNanoAvailability | undefined): {
  label: string;
  tone: string;
} {
  switch (state) {
    case 'available':
      return { label: 'Gemini Nano ready', tone: 'text-emerald-700' };
    case 'downloadable':
      return { label: 'Nano downloadable', tone: 'text-amber-700' };
    case 'downloading':
      return { label: 'Nano downloading…', tone: 'text-blue-700' };
    default:
      return { label: 'Local vault engine', tone: 'text-slate-600' };
  }
}

export function App() {
  const [selectedSampleId, setSelectedSampleId] = useState<string>(SAMPLE_DOCUMENTS[0].id);
  const [documentLabel, setDocumentLabel] = useState<string>(SAMPLE_DOCUMENTS[0].title);
  const [documentText, setDocumentText] = useState<string>(SAMPLE_DOCUMENTS[0].content);
  const [role, setRole] = useState<AuditPerspectiveRole>(SAMPLE_DOCUMENTS[0].recommendedRole);
  const [jurisdiction, setJurisdiction] = useState<AuditJurisdiction>(
    SAMPLE_DOCUMENTS[0].recommendedJurisdiction
  );
  const [amountMode, setAmountMode] = useState<AmountMaskMode>('strict');
  const [customMaskTerms, setCustomMaskTerms] = useState<string[]>([]);
  const [customTermDraft, setCustomTermDraft] = useState<string>('');
  const [unmaskedValues, setUnmaskedValues] = useState<string[]>([]);

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('document');
  const [payloadView, setPayloadView] = useState<'redacted' | 'json'>('redacted');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);

  const [simulateOffline, setSimulateOffline] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(false);
  const [extractingFile, setExtractingFile] = useState<boolean>(false);
  const [fileNotice, setFileNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(
    null
  );
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [runtime, setRuntime] = useState<HybridRuntimeStatus | null>(null);
  const [nanoProgress, setNanoProgress] = useState<number | null>(null);
  const [consentRequest, setConsentRequest] = useState<{
    ctx: CloudConsentContext;
    resolve: (approved: boolean) => void;
  } | null>(null);
  const [pendingRerun, setPendingRerun] = useState<boolean>(false);
  const [docView, setDocView] = useState<'original' | 'veiled'>('original');
  const [receiptOpen, setReceiptOpen] = useState<boolean>(false);
  const [veilPlayKey, setVeilPlayKey] = useState<number>(0);
  const dismissToast = useCallback(() => setFileNotice(null), []);
  const [auditOutput, setAuditOutput] = useState<FullHybridAuditOutput | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void initializeHybridFirebase().then(setRuntime);
  }, []);

  const redactionOptions = useMemo(
    () => ({
      customMaskTerms,
      unmaskedValues,
      amountMode,
    }),
    [customMaskTerms, unmaskedValues, amountMode]
  );

  const liveLocalRedaction = useMemo(
    () => buildPrivacyVaultAndRedact(documentText, [], redactionOptions),
    [documentText, redactionOptions]
  );

  const activeRedaction = auditOutput?.redaction ?? liveLocalRedaction;
  const nanoStatus = formatNanoLabel(runtime?.chromeNanoAvailability);

  const handleSelectSample = (id: string) => {
    const doc = SAMPLE_DOCUMENTS.find((item) => item.id === id);
    if (!doc) return;
    setSelectedSampleId(doc.id);
    setDocumentLabel(doc.title);
    setDocumentText(doc.content);
    setRole(doc.recommendedRole);
    setJurisdiction(doc.recommendedJurisdiction);
    setCustomMaskTerms([]);
    setUnmaskedValues([]);
    setFileNotice(null);
    setAuditOutput(null);
    setMobileSidebarOpen(false);
  };

  const handleAddCustomSecret = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = customTermDraft.trim();
    if (cleaned.length < 2) return;
    setCustomMaskTerms((prev) =>
      prev.some((t) => t.toLowerCase() === cleaned.toLowerCase()) ? prev : [...prev, cleaned]
    );
    setUnmaskedValues((prev) => prev.filter((v) => v.toLowerCase() !== cleaned.toLowerCase()));
    setCustomTermDraft('');
    setAuditOutput(null);
  };

  const handleUnmaskValue = (value: string) => {
    setUnmaskedValues((prev) =>
      prev.some((v) => v.toLowerCase() === value.toLowerCase()) ? prev : [...prev, value]
    );
    setAuditOutput(null);
  };

  const handleRemaskValue = (value: string) => {
    setUnmaskedValues((prev) => prev.filter((v) => v.toLowerCase() !== value.toLowerCase()));
    setAuditOutput(null);
  };

  const handleShredSession = () => {
    setSelectedSampleId('custom');
    setDocumentLabel('Untitled Document');
    setDocumentText('');
    setCustomMaskTerms([]);
    setCustomTermDraft('');
    setUnmaskedValues([]);
    setAuditOutput(null);
    setInspectorTab('document');
    setFileNotice({
      kind: 'info',
      text: 'Session shredded — raw document, local vault keys, and audit report were wiped from browser memory.',
    });
  };

  const processLocalFile = async (file: File) => {
    setExtractingFile(true);
    setFileNotice(null);
    try {
      const lower = file.name.toLowerCase();
      const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';
      const isDocx =
        lower.endsWith('.docx') ||
        file.type ===
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const isImage =
        file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(lower);

      if (isPdf) {
        const buffer = await file.arrayBuffer();
        const extracted = await extractTextFromPdfBuffer(buffer);
        setSelectedSampleId('custom');
        setDocumentLabel(file.name);
        setDocumentText(extracted.text);
        setCustomMaskTerms([]);
        setUnmaskedValues([]);
        setAuditOutput(null);
        setInspectorTab('document');
        setFileNotice({
          kind: 'info',
          text: `Extracted ${extracted.text.length.toLocaleString()} chars locally from ${file.name} (${extracted.pageStreamsFound} PDF text stream${extracted.pageStreamsFound === 1 ? '' : 's'}, zero bytes uploaded).`,
        });
      } else if (isDocx) {
        const buffer = await file.arrayBuffer();
        const extracted = await extractTextFromDocxBuffer(buffer);
        setSelectedSampleId('custom');
        setDocumentLabel(file.name);
        setDocumentText(extracted.text);
        setCustomMaskTerms([]);
        setUnmaskedValues([]);
        setAuditOutput(null);
        setInspectorTab('document');
        setFileNotice({
          kind: 'info',
          text: `Extracted ${extracted.text.length.toLocaleString()} chars locally from ${file.name} (${extracted.xmlPartsParsed} Word XML part${extracted.xmlPartsParsed === 1 ? '' : 's'}, zero bytes uploaded).`,
        });
      } else if (isImage) {
        const ocr = await extractTextFromImageOnDevice(file);
        setSelectedSampleId('custom');
        setDocumentLabel(file.name);
        setDocumentText(ocr.text);
        setCustomMaskTerms([]);
        setUnmaskedValues([]);
        setAuditOutput(null);
        setInspectorTab('document');
        setFileNotice({
          kind: 'info',
          text: `Transcribed photo ${file.name} strictly on-device in ${ocr.latencyMs}ms via Gemini Nano Multimodal (${ocr.engine}, zero pixels uploaded).`,
        });
      } else {
        const text = await file.text();
        setSelectedSampleId('custom');
        setDocumentLabel(file.name);
        setDocumentText(text);
        setCustomMaskTerms([]);
        setUnmaskedValues([]);
        setAuditOutput(null);
        setInspectorTab('document');
        setFileNotice({
          kind: 'info',
          text: `Loaded ${file.name} strictly inside browser memory.`,
        });
      }
      setMobileSidebarOpen(false);
    } catch (err) {
      setFileNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to read the selected file locally.',
      });
    } finally {
      setExtractingFile(false);
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processLocalFile(file);
    e.target.value = '';
  };

  const handleDropFile = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processLocalFile(file);
    }
  };

  const handleRunAudit = async () => {
    if (!documentText.trim() || running) return;
    setRunning(true);
    setInspectorTab('document');
    setDocView('veiled');
    setVeilPlayKey((k) => k + 1);
    try {
      const output = await runHybridDocumentAudit(documentText, {
        simulateOffline,
        documentLabel,
        role,
        jurisdiction,
        redactionOptions,
        confirmCloud: (ctx) =>
          new Promise<boolean>((resolve) => setConsentRequest({ ctx, resolve })),
      });
      setAuditOutput(output);
      const refreshed = await initializeHybridFirebase();
      setRuntime(refreshed);
    } catch (err) {
      setFileNotice({
        kind: 'error',
        text:
          err instanceof Error
            ? `Audit stopped safely: ${err.message}`
            : 'Audit stopped safely — nothing was sent to the cloud.',
      });
    } finally {
      setRunning(false);
    }
  };

  const addCustomTerms = (terms: string[]) => {
    const cleaned = terms.map((t) => t.trim()).filter((t) => t.length >= 2);
    if (cleaned.length === 0) return;
    setCustomMaskTerms((prev) => {
      const next = [...prev];
      for (const t of cleaned) {
        if (!next.some((x) => x.toLowerCase() === t.toLowerCase())) next.push(t);
      }
      return next;
    });
    setUnmaskedValues((prev) =>
      prev.filter((v) => !cleaned.some((t) => t.toLowerCase() === v.toLowerCase()))
    );
    setAuditOutput(null);
  };

  const resolveConsent = (decision: 'send' | 'local' | 'mask') => {
    if (!consentRequest) return;
    if (decision === 'mask') {
      addCustomTerms(consentRequest.ctx.residualWarnings);
      setPendingRerun(true);
    }
    consentRequest.resolve(decision === 'send');
    setConsentRequest(null);
  };

  useEffect(() => {
    if (pendingRerun && !running) {
      setPendingRerun(false);
      void handleRunAudit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingRerun, running, redactionOptions]);

  const handlePrepareNano = async () => {
    if (nanoProgress !== null) return;
    setNanoProgress(0);
    try {
      const state = await prepareOnDeviceModel((v) => setNanoProgress(v));
      setRuntime(await initializeHybridFirebase());
      setFileNotice({
        kind: state === 'available' ? 'info' : 'error',
        text:
          state === 'available'
            ? 'Gemini Nano is ready on this device — Stage 1 & 2 will now run on-device.'
            : `Gemini Nano is ${state}. Check chrome://on-device-internals and the Prompt API flag.`,
      });
    } catch (err) {
      setFileNotice({
        kind: 'error',
        text: `Could not prepare Gemini Nano: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setNanoProgress(null);
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full w-64 bg-[#FAFAFA] border-r border-slate-200/80">
      {/* Brand Mark */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200/70 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <VeilAuditLogo className="w-8 h-8 shrink-0" />
          <span className="font-display text-[17px] font-bold tracking-tight text-slate-950 whitespace-nowrap">
            VeilAudit
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/60 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Navigation & Audit Controls */}
      <div className="flex-1 overflow-y-auto veil-scroll px-4 py-5 space-y-7">
        {/* Upload Local Document */}
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/*"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={extractingFile}
            onClick={() => fileInputRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-semibold border border-slate-300/90 bg-white text-slate-800 hover:bg-slate-50 hover:border-slate-400 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" />
            <span>{extractingFile ? 'Reading locally…' : 'Upload PDF, DOCX, Photo'}</span>
          </button>
        </div>

        {/* Sample Documents */}
        <div className="space-y-1.5">
          <div className="px-2 text-xs font-medium text-slate-500">Sample Documents</div>
          <nav aria-label="Sample documents" className="space-y-0.5">
            {SAMPLE_DOCUMENTS.map((doc) => {
              const active = selectedSampleId === doc.id;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => handleSelectSample(doc.id)}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors flex items-center gap-2.5 cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white font-medium'
                      : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-950'
                  }`}
                >
                  <FileText
                    className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-emerald-400' : 'text-slate-400'}`}
                  />
                  <span className="truncate">{doc.title}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Audit Context (Role, Jurisdiction, Amount Privacy) */}
        <div className="space-y-4 border-t border-slate-200/70 pt-5">
          <div className="px-1 text-xs font-medium text-slate-500">Audit Policy</div>

          <label className="block space-y-1.5">
            <span className="block px-1 text-xs text-slate-600">Your Role</span>
            <select
              aria-label="Audit perspective role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value as AuditPerspectiveRole);
                setAuditOutput(null);
              }}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 cursor-pointer"
            >
              {(Object.keys(ROLE_LABELS) as AuditPerspectiveRole[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="block px-1 text-xs text-slate-600">Jurisdiction</span>
            <select
              aria-label="Legal jurisdiction"
              value={jurisdiction}
              onChange={(e) => {
                setJurisdiction(e.target.value as AuditJurisdiction);
                setAuditOutput(null);
              }}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 cursor-pointer"
            >
              {(Object.keys(JURISDICTION_LABELS) as AuditJurisdiction[]).map((j) => (
                <option key={j} value={j}>
                  {JURISDICTION_LABELS[j]}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-1.5">
            <span className="block px-1 text-xs text-slate-600">Amount Privacy</span>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-200/70 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setAmountMode('strict');
                  setAuditOutput(null);
                }}
                className={`py-1.5 px-2 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  amountMode === 'strict'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Strict
              </button>
              <button
                type="button"
                onClick={() => {
                  setAmountMode('semantic-band');
                  setAuditOutput(null);
                }}
                title="Masks exact figures into brackets (e.g. ~$10k-$25k) so cloud AI can still catch overpriced items"
                className={`py-1.5 px-2 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  amountMode === 'semantic-band'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Range Band
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Quiet Runtime & Session Controls Footer */}
      <div className="px-4 py-4 border-t border-slate-200/70 space-y-3 shrink-0 bg-[#FAFAFA]">
        <div className="space-y-1 text-[11px] text-slate-500 px-1">
          <div className="flex items-center justify-between gap-2">
            <span>On-Device</span>
            <span className={`font-medium truncate ${nanoStatus.tone}`}>{nanoStatus.label}</span>
          </div>
          {runtime?.chromePromptApiAvailable && runtime.chromeNanoAvailability !== 'available' && (
            <button
              type="button"
              onClick={handlePrepareNano}
              disabled={nanoProgress !== null}
              className="w-full mt-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 disabled:opacity-70 cursor-pointer"
            >
              {nanoProgress !== null
                ? `Downloading Gemini Nano… ${Math.round(nanoProgress * 100)}%`
                : 'Prepare Gemini Nano (on-device)'}
            </button>
          )}
          <div className="flex items-center justify-between gap-2">
            <span>Cloud Guard</span>
            <span className="font-medium text-slate-700 truncate">
              {runtime?.appCheckActive
                ? `App Check (${runtime.appCheckMode === 'debug-token' ? 'debug' : 'enterprise'})`
                : runtime?.firebaseConfigured
                  ? 'Firebase ready'
                  : 'Local preview'}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
          <button
            type="button"
            onClick={() => setSimulateOffline((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              simulateOffline
                ? 'bg-amber-100/80 text-amber-900'
                : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'
            }`}
          >
            {simulateOffline ? (
              <>
                <WifiOff className="w-3.5 h-3.5" />
                <span>Offline Demo</span>
              </>
            ) : (
              <>
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                <span>Hybrid Online</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleShredSession}
            disabled={!documentText && !auditOutput}
            title="Wipe raw document, vault keys, and audit results from memory"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Shred</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh xl:h-dvh w-full flex xl:overflow-hidden bg-white text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 xl:h-full">{sidebarContent}</aside>

      {/* Mobile Drawer Sidebar */}
      {mobileSidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-slate-950/35 backdrop-blur-[1px]"
            onClick={() => setMobileSidebarOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-2xl">{sidebarContent}</div>
        </div>
      )}

      {/* Main Executive Workspace */}
      <div className="flex-1 flex flex-col min-w-0 xl:h-full">
        {/* Clean Single-Row Top Bar Contract */}
        <header className="sticky top-0 z-20 h-16 px-4 sm:px-8 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">Workspace</span>
              <span aria-hidden="true" className="text-slate-300 hidden sm:inline">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-950 truncate">
                {documentLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-5 shrink-0">
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
              <ShieldCheck
                className={`w-4 h-4 shrink-0 ${
                  activeRedaction.zeroLeakageVerified ? 'text-emerald-600' : 'text-red-600'
                }`}
              />
              <span
                className={
                  activeRedaction.zeroLeakageVerified
                    ? 'font-medium text-emerald-700'
                    : 'font-medium text-red-700'
                }
              >
                {activeRedaction.zeroLeakageVerified
                  ? 'Zero-Leakage Verified'
                  : `${activeRedaction.leakedValues.length} Unmasked`}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{activeRedaction.vault.length} masked</span>
            </div>

            <button
              type="button"
              onClick={handleRunAudit}
              disabled={running || !documentText.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-neutral-900 text-white hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{running ? 'Auditing…' : 'Run Hybrid Audit'}</span>
            </button>
          </div>
        </header>

        {/* Calm 2-Pane Executive Split: Left (Document / Vault / Proof) + Right (Dominant Audit Report) */}
        <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 min-h-0 xl:overflow-hidden">
          {/* Left Pane: Tabbed Privacy Workbench (45% width on desktop) */}
          <section className="xl:col-span-5 flex flex-col border-b xl:border-b-0 xl:border-r border-slate-200/80 bg-white xl:min-h-0 xl:h-full">
            {/* Segmented Tab Switcher */}
            <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-slate-200/70 flex items-center justify-between gap-3 shrink-0">
              <div
                role="tablist"
                aria-label="Document privacy inspector"
                className="inline-flex items-center gap-0.5 sm:gap-1 p-1 rounded-lg bg-slate-100 text-xs"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === 'document'}
                  onClick={() => setInspectorTab('document')}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    inspectorTab === 'document'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Document
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === 'vault'}
                  onClick={() => setInspectorTab('vault')}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    inspectorTab === 'vault'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Privacy Vault ({activeRedaction.vault.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === 'payload'}
                  onClick={() => setInspectorTab('payload')}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    inspectorTab === 'payload'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cloud Proof
                </button>
              </div>

              <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                {documentText.length.toLocaleString()} chars
              </span>
            </div>

            {/* Tab Body */}
            <div className="flex-1 xl:overflow-y-auto veil-scroll p-4 sm:p-6 flex flex-col">
              {inspectorTab === 'document' && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDropFile}
                  className={`flex-1 flex flex-col rounded-xl border transition-colors ${
                    isDragging
                      ? 'border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-500/15'
                      : 'border-slate-200/90 bg-white'
                  }`}
                >
                  <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="hidden sm:inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <Lock className="w-3.5 h-3.5 text-emerald-600" />
                      Stays in this browser
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Document view"
                      className="relative inline-grid grid-cols-2 p-0.5 rounded-lg bg-slate-100 text-[11px] font-medium"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-white shadow-xs ring-1 ring-slate-900/5 transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
                        style={{ transform: docView === 'veiled' ? 'translateX(100%)' : 'translateX(0)' }}
                      />
                      <button
                        type="button"
                        role="radio"
                        aria-checked={docView === 'original'}
                        onClick={() => setDocView('original')}
                        className={`relative z-10 px-2.5 py-1 cursor-pointer whitespace-nowrap ${docView === 'original' ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}
                      >
                        Original
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={docView === 'veiled'}
                        onClick={() => {
                          setDocView('veiled');
                          setVeilPlayKey((k) => k + 1);
                        }}
                        className={`relative z-10 px-2.5 py-1 cursor-pointer whitespace-nowrap ${docView === 'veiled' ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'}`}
                      >
                        <span className="sm:hidden">Veiled</span>
                        <span className="hidden sm:inline">What the cloud sees</span>
                      </button>
                    </div>
                  </div>
                  {docView === 'veiled' ? (
                    <VeiledDocument
                      text={documentText}
                      vault={activeRedaction.vault}
                      playKey={veilPlayKey}
                    />
                  ) : (
                  <textarea
                    value={documentText}
                    onChange={(e) => {
                      setDocumentText(e.target.value);
                      setAuditOutput(null);
                    }}
                    aria-label="Sensitive source document"
                    placeholder="Paste a contract, lease, or hospital bill — or drag & drop a .pdf, .docx, photo (.png/.jpg), or .txt file here..."
                    className="flex-1 min-h-[360px] w-full p-4 text-[13px] font-mono text-slate-800 leading-[1.9] bg-transparent focus:outline-none resize-none"
                  />
                  )}
                  <div className="px-4 py-2.5 border-t border-slate-100 text-[11px] text-slate-400">
                    Drop a <span className="font-mono text-slate-500">.pdf</span>,{' '}
                    <span className="font-mono text-slate-500">.docx</span>, photo (
                    <span className="font-mono text-slate-500">.png/.jpg</span> via Gemini Nano
                    Multimodal), or <span className="font-mono text-slate-500">.txt/.md</span> —
                    parsed 100% locally.
                  </div>
                </div>
              )}

              {inspectorTab === 'vault' && (
                <div className="space-y-5">
                  <div className="space-y-1">
                    <h2 className="font-display text-sm font-semibold text-slate-950">
                      On-Device Privacy Vault
                    </h2>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Every value below is replaced before leaving your browser. Add custom secrets
                      or unmask false positives at any time.
                    </p>
                  </div>

                  {/* Add Custom Secret Form */}
                  <form onSubmit={handleAddCustomSecret} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customTermDraft}
                      onChange={(e) => setCustomTermDraft(e.target.value)}
                      aria-label="Mask custom secret term"
                      placeholder="Mask custom secret (e.g. Project Apollo, diagnosis)…"
                      className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/15 focus:border-emerald-600"
                    />
                    <button
                      type="submit"
                      disabled={customTermDraft.trim().length < 2}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Mask</span>
                    </button>
                  </form>

                  {liveLocalRedaction.residualWarnings.length > 0 && (
                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 p-3 space-y-2">
                      <div className="text-xs font-medium text-amber-900">
                        Looks personal but isn&apos;t masked yet — click to mask:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {liveLocalRedaction.residualWarnings.map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() => addCustomTerms([w])}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-300/80 bg-white text-[11px] font-mono text-amber-900 hover:border-amber-500 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            {w}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Vault Table */}
                  {activeRedaction.vault.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                      No sensitive tokens detected in the current text.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200/70 border-t border-b border-slate-200/70">
                      {activeRedaction.vault.map((entry) => (
                        <div
                          key={entry.placeholder}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/80 px-1 transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono font-medium text-emerald-700 shrink-0">
                              {entry.placeholder}
                            </span>
                            {entry.occurrences > 1 && (
                              <span className="text-[11px] font-mono text-slate-400 shrink-0">
                                ×{entry.occurrences}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="font-mono text-slate-600 truncate max-w-[180px]"
                              title={entry.originalValue}
                            >
                              {entry.originalValue}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleUnmaskValue(entry.originalValue)}
                              title={`Unmask "${entry.originalValue}"`}
                              aria-label={`Unmask ${entry.originalValue}`}
                              className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {unmaskedValues.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="text-xs text-slate-500">Unmasked by you:</div>
                      <div className="flex flex-wrap gap-2">
                        {unmaskedValues.map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => handleRemaskValue(val)}
                            title="Click to re-mask this term"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 hover:border-emerald-400 hover:text-emerald-800 transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span className="font-mono">{val}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {inspectorTab === 'payload' && (
                <div className="flex-1 flex flex-col space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="min-w-0">
                      <h2 className="font-display text-sm font-semibold text-slate-950">
                        Outbound Cloud Proof
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {activeRedaction.zeroLeakageVerified
                          ? 'Zero-Leakage Verified: 0 detected PII tokens in payload · egress firewall armed.'
                          : `Safety Gate Warning: ${activeRedaction.leakedValues.length} unmasked tokens.`}
                      </p>
                      {auditOutput && (
                        <p className="text-[11px] font-mono text-slate-400 mt-1 tabular-nums">
                          Egress firewall: {auditOutput.egress.inspected} AI request
                          {auditOutput.egress.inspected === 1 ? '' : 's'} inspected ·{' '}
                          {auditOutput.egress.blocked} blocked · consent {auditOutput.consent}
                          {auditOutput.nanoSecondPassAdded > 0
                            ? ` · Nano dual-pass +${auditOutput.nanoSecondPassAdded}`
                            : ''}
                        </p>
                      )}
                    </div>
                    <div className="inline-flex self-start sm:self-auto p-0.5 rounded-lg bg-slate-100 text-xs shrink-0">
                      <button
                        type="button"
                        onClick={() => setPayloadView('redacted')}
                        className={`px-2.5 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                          payloadView === 'redacted'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Redacted Text
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayloadView('json')}
                        className={`px-2.5 py-1 rounded-md font-medium cursor-pointer whitespace-nowrap ${
                          payloadView === 'json'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Cloud Request JSON
                      </button>
                    </div>
                  </div>

                  <pre className="flex-1 whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-700 bg-white border border-slate-200/90 rounded-xl p-4 xl:overflow-y-auto veil-scroll min-h-[280px] xl:min-h-[360px]">
                    {payloadView === 'json' && auditOutput?.cloudOutboundPayloadPreview
                      ? auditOutput.cloudOutboundPayloadPreview
                      : activeRedaction.redactedText || 'No document loaded.'}
                  </pre>
                </div>
              )}
            </div>
          </section>

          {/* Right Pane: Dominant Executive Audit Report Canvas (55% width on desktop) */}
          <main className="xl:col-span-7 xl:overflow-y-auto veil-scroll bg-white px-4 sm:px-10 py-6 sm:py-7 space-y-7">
            <PipelineTelemetryBar stages={auditOutput?.stages ?? []} running={running} />

            <AuditReportPanel
              documentLabel={documentLabel}
              triage={auditOutput?.triage ?? null}
              cloudReportAnonymized={auditOutput?.cloudReportAnonymized ?? null}
              cloudReportRehydrated={auditOutput?.cloudReportRehydrated ?? null}
              stages={auditOutput?.stages ?? []}
              offlineOnly={auditOutput?.offlineOnly ?? false}
              cloudError={auditOutput?.cloudError}
              vaultCount={activeRedaction.vault.length}
              zeroLeakageVerified={activeRedaction.zeroLeakageVerified}
              running={running}
              canRun={Boolean(documentText.trim()) && !running}
              onRunAudit={handleRunAudit}
              onOpenReceipt={auditOutput ? () => setReceiptOpen(true) : undefined}
            />
          </main>
        </div>
      </div>

      <Toast toast={fileNotice} onDismiss={dismissToast} />

      {receiptOpen && auditOutput && (
        <PrivacyReceiptDialog
          receipt={auditOutput.privacyReceipt}
          onClose={() => setReceiptOpen(false)}
        />
      )}

      {consentRequest && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="consent-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-[2px] veil-fade-in"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/5 overflow-hidden veil-pop-in">
            <div className="px-5 pt-5 pb-3 space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-800 bg-amber-50 ring-1 ring-amber-200 rounded-full px-2 py-0.5">
                <ShieldCheck className="w-3 h-3" />
                Review before anything leaves this device
              </div>
              <h2 id="consent-title" className="font-display text-base font-semibold text-slate-950">
                {consentRequest.ctx.reason === 'residual-warnings'
                  ? 'A few phrases still look personal'
                  : 'Gemini Nano is not available on this browser'}
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                {consentRequest.ctx.reason === 'residual-warnings'
                  ? 'Your document was redacted locally, but the residual scanner flagged the phrases below. Mask them, or confirm they are safe to send.'
                  : 'Names without labels can only be caught by on-device AI. Please glance at the redacted text below — this is exactly what the cloud model would receive.'}
              </p>
            </div>

            {consentRequest.ctx.residualWarnings.length > 0 && (
              <div className="px-5 pb-3 flex flex-wrap gap-1.5">
                {consentRequest.ctx.residualWarnings.map((w) => (
                  <span
                    key={w}
                    className="px-2 py-0.5 rounded-md bg-amber-50 ring-1 ring-amber-200 text-[11px] font-mono text-amber-900"
                  >
                    {w}
                  </span>
                ))}
              </div>
            )}

            <pre className="mx-5 mb-4 max-h-56 overflow-auto veil-scroll rounded-xl bg-slate-50 ring-1 ring-slate-200/80 p-3 text-[11px] leading-relaxed font-mono text-slate-700 whitespace-pre-wrap">
              {consentRequest.ctx.redactedText.slice(0, 2400)}
              {consentRequest.ctx.redactedText.length > 2400 ? '\n…' : ''}
            </pre>

            <div className="px-5 py-4 border-t border-slate-100 bg-slate-50/60 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => resolveConsent('local')}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
              >
                Keep everything on-device
              </button>
              {consentRequest.ctx.residualWarnings.length > 0 && (
                <button
                  type="button"
                  onClick={() => resolveConsent('mask')}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-amber-300 bg-white text-amber-900 hover:bg-amber-50 transition-colors cursor-pointer"
                >
                  Mask flagged &amp; re-run
                </button>
              )}
              <button
                type="button"
                autoFocus
                onClick={() => resolveConsent('send')}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Send redacted payload
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
