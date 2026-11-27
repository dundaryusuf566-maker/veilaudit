import { useMemo } from 'react';
import type { VaultEntry } from '../lib/privacyVault';

interface VeiledDocumentProps {
  text: string;
  vault: VaultEntry[];
  /** Change this value to replay the veil animation (e.g. on every audit run). */
  playKey: number;
}

type Segment = { kind: 'text'; value: string } | { kind: 'secret'; value: string; entry: VaultEntry };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Read-only rendering of the user's document where every vaulted value
 * dissolves into its placeholder token. Hovering a token reveals what stays
 * on this device; nothing here is ever sent anywhere.
 */
export function VeiledDocument({ text, vault, playKey }: VeiledDocumentProps) {
  const segments = useMemo<Segment[]>(() => {
    if (vault.length === 0) return [{ kind: 'text', value: text }];
    const byValue = new Map(vault.map((v) => [v.originalValue.toLowerCase(), v]));
    const pattern = new RegExp(
      [...vault]
        .sort((a, b) => b.originalValue.length - a.originalValue.length)
        .map((v) => escapeRegExp(v.originalValue))
        .join('|'),
      'gi'
    );
    const out: Segment[] = [];
    let last = 0;
    for (const m of text.matchAll(pattern)) {
      const start = m.index ?? 0;
      if (start > last) out.push({ kind: 'text', value: text.slice(last, start) });
      const entry = byValue.get(m[0].toLowerCase());
      if (entry) out.push({ kind: 'secret', value: m[0], entry });
      else out.push({ kind: 'text', value: m[0] });
      last = start + m[0].length;
    }
    if (last < text.length) out.push({ kind: 'text', value: text.slice(last) });
    return out;
  }, [text, vault]);

  let secretIndex = 0;

  return (
    <div
      key={playKey}
      className="flex-1 min-h-[360px] w-full p-4 text-[13px] font-mono text-slate-700 leading-[1.9] whitespace-pre-wrap break-words"
      aria-label="Document as the cloud will see it"
    >
      {segments.map((seg, i) => {
        if (seg.kind === 'text') return <span key={i}>{seg.value}</span>;
        const delay = Math.min(secretIndex++ * 45, 900);
        return (
          <span
            key={i}
            className="veil-token"
            style={{ ['--veil-delay' as string]: `${delay}ms` }}
            title={`${seg.value} — stays on this device`}
          >
            <span className="veil-original text-slate-900" aria-hidden="true">
              {seg.value}
            </span>
            <span className="veil-pill inline-flex items-center rounded-md bg-emerald-50 px-1.5 py-px text-[11.5px] font-medium text-emerald-800 ring-1 ring-inset ring-emerald-600/20 whitespace-nowrap">
              {seg.entry.placeholder}
            </span>
          </span>
        );
      })}
    </div>
  );
}
