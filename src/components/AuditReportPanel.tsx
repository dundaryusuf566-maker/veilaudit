import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CloudOff,
  Copy,
  Download,
  Eye,
  EyeOff,
  GitCompareArrows,
  Mail,
  Play,
  ShieldCheck,
} from 'lucide-react';
import type { AuditReport, StageTelemetry, TriageResult } from '../lib/firebaseHybrid';
import { computeWordRedlineDiff, summarizeDiffStats } from '../lib/redlineDiff';
import { buildAuditMarkdownReport } from '../lib/reportExport';

interface AuditReportPanelProps {
  documentLabel: string;
  triage: TriageResult | null;
  cloudReportAnonymized: AuditReport | null;
  cloudReportRehydrated: AuditReport | null;
  stages: StageTelemetry[];
  offlineOnly: boolean;
  cloudError?: string;
  vaultCount: number;
  zeroLeakageVerified: boolean;
  running: boolean;
  canRun: boolean;
  onRunAudit: () => void;
}

function severityTextClass(severity: 'High' | 'Medium' | 'Low'): string {
  if (severity === 'High') return 'text-red-700';
  if (severity === 'Medium') return 'text-amber-700';
  return 'text-emerald-700';
}

function scoreColor(score: number): string {
  if (score >= 70) return 'text-red-600';
  if (score >= 40) return 'text-amber-600';
  return 'text-emerald-600';
}

export function AuditReportPanel({
  documentLabel,
  triage,
  cloudReportAnonymized,
  cloudReportRehydrated,
  stages,
  offlineOnly,
  cloudError,
  vaultCount,
  zeroLeakageVerified,
  running,
  canRun,
  onRunAudit,
}: AuditReportPanelProps) {
  const [viewMode, setViewMode] = useState<'rehydrated' | 'anonymized'>('rehydrated');
  const [clauseDisplayMode, setClauseDisplayMode] = useState<'diff' | 'separate'>('diff');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeReport =
    viewMode === 'rehydrated' ? cloudReportRehydrated : cloudReportAnonymized;

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard may be restricted in non-HTTPS contexts
    }
  };

  const handleDownloadMarkdown = () => {
    const markdown = buildAuditMarkdownReport({
      documentLabel,
      viewMode,
      triage,
      report: activeReport,
      stages,
      maskedEntityCount: vaultCount,
      zeroLeakageVerified,
    });
    const slug =
      documentLabel
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'document';
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `veilaudit-${slug}-report.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Calm executive empty state before first run
  if (!triage && !activeReport && !running) {
    return (
      <div className="py-12 px-6 sm:px-10 max-w-xl mx-auto flex flex-col items-start justify-center min-h-[480px]">
        <p className="text-xs font-medium text-emerald-700 mb-3">
          Zero-Leakage Hybrid Architecture
        </p>
        <h2 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-slate-950 leading-[1.2] text-balance">
          Audit sensitive agreements without exposing a single personal detail.
        </h2>
        <p className="mt-3 text-sm text-slate-600 leading-relaxed">
          Your browser has already masked{' '}
          <span className="font-semibold text-slate-900 tabular-nums">
            {vaultCount} sensitive {vaultCount === 1 ? 'entity' : 'entities'}
          </span>{' '}
          locally. Run the hybrid audit to evaluate risk, generate counter-clauses, and draft a
          ready-to-send negotiation email.
        </p>

        <div className="mt-8 w-full border-t border-slate-200/80 pt-6 grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div>
            <div className="text-xs font-mono text-slate-400">01</div>
            <div className="text-sm font-semibold text-slate-900 mt-1">Mask On-Device</div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Gemini Nano and the local vault replace PII before any network call.
            </p>
          </div>
          <div>
            <div className="text-xs font-mono text-slate-400">02</div>
            <div className="text-sm font-semibold text-slate-900 mt-1">Cloud Redlines</div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              App Check–verified Gemini Cloud analyzes only the anonymized clauses.
            </p>
          </div>
          <div>
            <div className="text-xs font-mono text-slate-400">03</div>
            <div className="text-sm font-semibold text-slate-900 mt-1">Local Re-hydration</div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Real names and amounts are restored solely inside your browser memory.
            </p>
          </div>
        </div>

        <div className="mt-8 flex items-center gap-4">
          <button
            type="button"
            onClick={onRunAudit}
            disabled={!canRun}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-[#0B1220] text-white hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Run Hybrid Audit</span>
            <ArrowRight className="w-3.5 h-3.5 opacity-70" />
          </button>
          <span className="text-xs text-slate-500">
            Zero bytes of raw PII leave this device.
          </span>
        </div>
      </div>
    );
  }

  // Clean loading skeleton matching report geometry
  if (running && !triage && !activeReport) {
    return (
      <div className="space-y-6 py-4 animate-pulse">
        <div className="space-y-2">
          <div className="h-3 w-32 bg-slate-200 rounded" />
          <div className="h-6 w-2/3 bg-slate-200 rounded" />
          <div className="h-4 w-full bg-slate-100 rounded" />
        </div>
        <div className="border-t border-slate-200/80 pt-6 space-y-4">
          <div className="h-24 w-full bg-slate-100 rounded-xl" />
          <div className="h-24 w-full bg-slate-100 rounded-xl" />
          <div className="h-24 w-full bg-slate-100 rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Executive Triage Strip */}
      {triage && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>On-Device Triage</span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${severityTextClass(triage.urgency)}`}>
                  {triage.urgency} Urgency
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-400">{triage.inferenceSource}</span>
              </div>
              <h2 className="font-display text-xl font-bold tracking-tight text-slate-950">
                {triage.documentType}
              </h2>
            </div>

            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>Export Report (.md)</span>
            </button>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
            {triage.executiveSummary}
          </p>

          {triage.quickRedFlags.length > 0 && (
            <ul className="pt-2 space-y-1.5">
              {triage.quickRedFlags.map((flag, i) => (
                <li key={i} className="flex items-start gap-2.5 text-xs text-slate-700">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{flag}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Deep Cloud Risk & Redline Report */}
      {activeReport ? (
        <section className="border-t border-slate-200/80 pt-7 space-y-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-baseline gap-5">
              <div>
                <div className="text-xs text-slate-500">Overall Risk Score</div>
                <div className="flex items-baseline gap-1 mt-0.5">
                  <span
                    className={`font-display text-4xl font-bold tracking-tight tabular-nums ${scoreColor(activeReport.overallRiskScore)}`}
                  >
                    {activeReport.overallRiskScore}
                  </span>
                  <span className="text-sm font-mono text-slate-400">/100</span>
                </div>
              </div>
              <div className="max-w-md">
                <div className="text-xs text-slate-500 font-mono">
                  {activeReport.modelUsed} · {activeReport.inferenceSource}
                </div>
                <p className="text-sm text-slate-800 leading-relaxed mt-1">
                  {activeReport.verdict}
                </p>
              </div>
            </div>

            {/* Re-hydrated vs Raw Cloud Toggle */}
            <div
              role="group"
              aria-label="Entity display mode"
              className="inline-flex items-center p-1 rounded-lg bg-slate-100 text-xs shrink-0"
            >
              <button
                type="button"
                onClick={() => setViewMode('rehydrated')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'rehydrated'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5 text-emerald-600" />
                <span>Local Re-hydrated ({vaultCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('anonymized')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === 'anonymized'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                <span>Raw Cloud Output</span>
              </button>
            </div>
          </div>

          {/* Findings Header & Redline Diff Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-xs font-medium text-slate-500">
              Clause Findings ({activeReport.findings.length})
            </div>
            <div
              role="group"
              aria-label="Clause comparison view"
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 text-xs"
            >
              <button
                type="button"
                onClick={() => setClauseDisplayMode('diff')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  clauseDisplayMode === 'diff'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <GitCompareArrows className="w-3.5 h-3.5 text-emerald-700" />
                <span>Redline Diff</span>
              </button>
              <button
                type="button"
                onClick={() => setClauseDisplayMode('separate')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  clauseDisplayMode === 'separate'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Separate Clauses
              </button>
            </div>
          </div>

          {/* Findings List — clean hairline divisions, zero nested card clutter */}
          <div className="divide-y divide-slate-200/80 border-t border-slate-200/80">
            {activeReport.findings.map((finding, index) => {
              const showRedline =
                clauseDisplayMode === 'diff' && Boolean(finding.quotedSnippet?.trim());
              const diffSegments = showRedline
                ? computeWordRedlineDiff(finding.quotedSnippet, finding.suggestedCounterClause)
                : [];
              const diffStats = showRedline ? summarizeDiffStats(diffSegments) : null;

              return (
                <article key={finding.id || index} className="py-6 space-y-3">
                  <div className="flex items-baseline justify-between gap-4">
                    <h3 className="font-display text-base font-semibold text-slate-950">
                      {String(index + 1).padStart(2, '0')}. {finding.clauseTitle}
                    </h3>
                    <span
                      className={`text-xs font-semibold shrink-0 ${severityTextClass(finding.severity)}`}
                    >
                      {finding.severity} Risk
                    </span>
                  </div>

                  <p className="text-sm text-slate-700 leading-relaxed">
                    {finding.riskExplanation}
                  </p>

                  {showRedline ? (
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 px-4 py-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-slate-900">
                            Tracked Redline Diff
                          </span>
                          {diffStats && (
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              <span className="text-red-600">−{diffStats.removedWords}</span>
                              {' / '}
                              <span className="text-emerald-700">+{diffStats.addedWords}</span>{' '}
                              words
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(finding.id || String(index), finding.suggestedCounterClause)
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:text-emerald-950 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {copiedId === (finding.id || String(index)) ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Copied clean clause</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy revised clause</span>
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-sm leading-relaxed text-slate-800">
                        {diffSegments.map((seg, segIdx) => {
                          if (seg.type === 'remove') {
                            return (
                              <del
                                key={segIdx}
                                className="bg-red-100/80 text-red-900 line-through decoration-red-500/80 px-0.5 rounded-xs"
                              >
                                {seg.text}
                              </del>
                            );
                          }
                          if (seg.type === 'add') {
                            return (
                              <ins
                                key={segIdx}
                                className="bg-emerald-100/80 text-emerald-950 no-underline border-b border-emerald-500/70 px-0.5 rounded-xs"
                              >
                                {seg.text}
                              </ins>
                            );
                          }
                          return <span key={segIdx}>{seg.text}</span>;
                        })}
                      </p>
                    </div>
                  ) : (
                    <>
                      {finding.quotedSnippet && (
                        <p className="text-xs font-mono text-slate-500 bg-slate-50 border border-slate-200/70 rounded-lg px-3.5 py-2.5 leading-relaxed">
                          “{finding.quotedSnippet}”
                        </p>
                      )}

                      <div className="rounded-lg bg-emerald-50/50 border border-emerald-200/70 px-4 py-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-emerald-900">
                            Recommended Counter-Clause
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(
                                finding.id || String(index),
                                finding.suggestedCounterClause
                              )
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:text-emerald-950 transition-colors cursor-pointer"
                          >
                            {copiedId === (finding.id || String(index)) ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy clause</span>
                              </>
                            )}
                          </button>
                        </div>
                        <p className="text-sm text-emerald-950 leading-relaxed">
                          {finding.suggestedCounterClause}
                        </p>
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </div>

          {/* Ready-to-Send Negotiation Email */}
          {activeReport.negotiationEmailDraft && (
            <div className="border-t border-slate-200/80 pt-7 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-slate-500" />
                  <h3 className="font-display text-base font-semibold text-slate-950">
                    Negotiation Email Draft
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy('email-draft', activeReport.negotiationEmailDraft)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  {copiedId === 'email-draft' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy email</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-sm text-slate-700 bg-slate-50/70 border border-slate-200/80 rounded-xl p-5 leading-relaxed">
                {activeReport.negotiationEmailDraft}
              </pre>
            </div>
          )}
        </section>
      ) : (
        <section className="border-t border-slate-200/80 pt-6">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-5 space-y-2">
            <div className="flex items-center gap-2">
              {offlineOnly ? (
                <CloudOff className="w-4 h-4 text-amber-600 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-slate-700 shrink-0" />
              )}
              <h3 className="font-display text-sm font-semibold text-slate-900">
                {offlineOnly
                  ? 'Offline Mode Active — Cloud Audit Deferred'
                  : 'Cloud Deep Audit Unavailable'}
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed break-words">
              {offlineOnly
                ? 'On-device PII redaction and local triage succeeded with zero internet access. Turn off Offline Mode in the sidebar to run App Check–protected Gemini Cloud redlines.'
                : cloudError ||
                  'Add your Firebase Web App credentials and App Check token to .env.local to unlock Stage 3 cloud analysis.'}
            </p>
          </div>
        </section>
      )}

      <footer className="border-t border-slate-200/70 pt-4 text-xs text-slate-400 leading-relaxed">
        Informational AI analysis only — not formal legal, tax, or medical billing advice. Raw
        documents and vault mappings exist strictly in ephemeral browser memory with zero cloud or
        localStorage persistence.
      </footer>
    </div>
  );
}
