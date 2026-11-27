import { useEffect, useState } from 'react';

function Elapsed() {
  const [start] = useState(() => performance.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(t);
  }, []);
  return <>{((now - start) / 1000).toFixed(1)}s</>;
}
import { ChevronDown, ChevronUp, Cloud, Cpu, Lock, Minus } from 'lucide-react';
import type { StageTelemetry } from '../lib/firebaseHybrid';

interface PipelineTelemetryBarProps {
  stages: StageTelemetry[];
  running: boolean;
}

function sourceSummary(source: StageTelemetry['actualSource']): {
  text: string;
  tone: string;
} {
  switch (source) {
    case 'on_device':
      return { text: 'On-Device · Nano', tone: 'text-emerald-700' };
    case 'in_cloud':
      return { text: 'Cloud · App Check', tone: 'text-blue-700' };
    case 'local_engine':
      return { text: 'Local Browser', tone: 'text-teal-700' };
    case 'skipped':
      return { text: 'Skipped', tone: 'text-slate-400' };
    default:
      return { text: 'Running…', tone: 'text-emerald-700' };
  }
}

function StageGlyph({ source }: { source: StageTelemetry['actualSource'] }) {
  if (source === 'on_device') return <Cpu className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
  if (source === 'in_cloud') return <Cloud className="w-3.5 h-3.5 text-blue-600 shrink-0" />;
  if (source === 'local_engine') return <Lock className="w-3.5 h-3.5 text-teal-600 shrink-0" />;
  return <Minus className="w-3.5 h-3.5 text-slate-300 shrink-0" />;
}

function shortStageLabel(stage: StageTelemetry): string {
  switch (stage.id) {
    case 'redaction':
      return 'PII Vault';
    case 'triage':
      return 'Triage';
    case 'cloud-audit':
      return 'Cloud Audit';
    case 'rehydration':
      return 'Re-hydration';
    default:
      return stage.label;
  }
}

export function PipelineTelemetryBar({ stages, running }: PipelineTelemetryBarProps) {
  const [expanded, setExpanded] = useState(false);

  if (stages.length === 0 && !running) {
    return null;
  }

  const displayStages: StageTelemetry[] =
    stages.length > 0
      ? stages
      : [
          {
            id: 'redaction',
            label: 'PII Vault',
            requestedMode: 'ONLY_ON_DEVICE',
            actualSource: 'pending',
            latencyMs: 0,
            note: 'Masking sensitive entities on-device…',
          },
          {
            id: 'triage',
            label: 'Triage',
            requestedMode: 'PREFER_ON_DEVICE',
            actualSource: 'pending',
            latencyMs: 0,
            note: 'Classifying document locally…',
          },
          {
            id: 'cloud-audit',
            label: 'Cloud Audit',
            requestedMode: 'ONLY_IN_CLOUD',
            actualSource: 'pending',
            latencyMs: 0,
            note: 'Waiting for zero-leakage gate…',
          },
          {
            id: 'rehydration',
            label: 'Re-hydration',
            requestedMode: 'LOCAL_DETERMINISTIC',
            actualSource: 'pending',
            latencyMs: 0,
            note: 'Restoring local entities…',
          },
        ];

  const totalLatency = displayStages.reduce((acc, s) => acc + s.latencyMs, 0);

  return (
    <section
      aria-label="Hybrid execution pipeline"
      className="border-b border-slate-200/80 pb-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
          <span className="font-medium text-slate-900">Where each step ran</span>
          <span aria-hidden="true" className="hidden sm:inline">
            ·
          </span>
          <span className="hidden sm:inline">Firebase AI Logic</span>
          {totalLatency > 0 && !running && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-slate-600">{(totalLatency / 1000).toFixed(1)}s total</span>
            </>
          )}
          {running && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-700 font-medium tabular-nums">Running · <Elapsed /></span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>{expanded ? 'Hide details' : 'Inspect trace'}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 xl:divide-x divide-slate-200/80 border border-slate-200/80 rounded-xl bg-slate-50/50">
        {displayStages.map((stage, idx) => {
          const info = sourceSummary(stage.actualSource);
          return (
            <div
              key={stage.id}
              className="px-3.5 py-2.5 flex flex-col gap-1 min-w-0 sm:border-b sm:border-slate-200/80 xl:border-b-0 sm:[&:nth-child(odd)]:border-r xl:[&:nth-child(odd)]:border-r-0 sm:[&:nth-last-child(-n+2)]:border-b-0"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-900 whitespace-nowrap">
                  {idx + 1}. {shortStageLabel(stage)}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                  {stage.latencyMs > 0 ? `${stage.latencyMs}ms` : '—'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <StageGlyph source={stage.actualSource} />
                <span className={`font-medium whitespace-nowrap ${info.tone}`}>{info.text}</span>
              </div>
              {expanded && (
                <div className="pt-1.5 mt-1 border-t border-slate-200/70 space-y-1">
                  <div className="text-[10px] font-mono text-slate-400 break-all">
                    {stage.requestedMode}
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-600 break-words">
                    {stage.note}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
