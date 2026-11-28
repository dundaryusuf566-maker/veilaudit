import { useEffect } from 'react';
import { Download, ShieldCheck, X } from 'lucide-react';
import type { PrivacyReceipt } from '../lib/privacyReceipt';

interface Props {
  receipt: PrivacyReceipt;
  onClose: () => void;
}

function Row({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className="text-slate-500">{label}</span>
      <span className="text-right text-slate-900 tabular-nums">{value}</span>
    </div>
  );
}

function shortHash(h: string): string {
  return h.length > 20 ? `${h.slice(0, 10)}…${h.slice(-8)}` : h;
}

/** Receipt-styled summary of what left the device and what stayed, with a JSON download. */
export function PrivacyReceiptDialog({ receipt, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const download = () => {
    const blob = new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `veilaudit-privacy-receipt-${receipt.receiptId.slice(0, 8)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const categories = Object.entries(receipt.stayedOnDevice.byCategory)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${v} ${k.toLowerCase().replace('_', ' ')}`)
    .join(', ');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-[2px] veil-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90vh] overflow-auto veil-scroll rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/5 veil-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 pt-6 pb-4 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-emerald-700">
              <ShieldCheck className="w-4 h-4" />
              <h2 id="receipt-title" className="font-display text-base font-semibold text-slate-950">
                Privacy receipt
              </h2>
            </div>
            <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">
              A record of this audit that contains none of your personal details — safe to share
              with a lawyer or employer.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mx-6 border-t border-dashed border-slate-300" />

        <div className="px-6 py-4 font-mono text-[12px] leading-relaxed">
          <Row label="Receipt" value={receipt.receiptId.slice(0, 13)} />
          <Row label="Issued" value={new Date(receipt.issuedAt).toLocaleString()} />
          <Row label="Document" value={`${receipt.document.characters.toLocaleString()} chars · ${receipt.document.detectedLanguage}`} />

          <div className="mt-4 mb-1 font-sans text-[12px] font-medium text-slate-900">Stayed on this device</div>
          <Row label="Personal details" value={receipt.stayedOnDevice.vaultedValues} />
          {categories && <p className="text-slate-500 pb-1">{categories}</p>}

          <div className="mt-4 mb-1 font-sans text-[12px] font-medium text-slate-900">Left this device</div>
          <Row label="AI requests sent" value={receipt.leftTheDevice.aiRequests} />
          <Row label="Blocked by firewall" value={receipt.leftTheDevice.blockedByEgressFirewall} />
          <Row label="Total size" value={`${receipt.leftTheDevice.totalBytes.toLocaleString()} bytes`} />
          {receipt.leftTheDevice.requests.map((r, i) => (
            <div key={i} className="py-1 text-slate-500">
              {r.allowed ? '↗' : '⊘'} {r.model} · {r.bytes.toLocaleString()} B · sha256 {shortHash(r.sha256)}
            </div>
          ))}

          <div className="mt-4 mb-1 font-sans text-[12px] font-medium text-slate-900">Safeguards</div>
          <Row label="App Check" value={receipt.safeguards.appCheck} />
          <Row label="Your consent" value={receipt.safeguards.userConsent} />
          <Row label="Cloud model" value={receipt.safeguards.cloudModelUsed ?? 'none'} />
          <Row label="Nano dual-pass" value={`+${receipt.safeguards.nanoDualPassAdded}`} />
        </div>

        <div className="mx-6 border-t border-dashed border-slate-300" />

        <div className="px-6 py-4 flex items-center justify-between gap-3">
          <p className="text-[12px] text-slate-500 leading-snug">
            Hashes match the exact request bodies in DevTools → Network.
          </p>
          <button
            type="button"
            onClick={download}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-[13px] font-medium bg-slate-950 text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download receipt
          </button>
        </div>
      </div>
    </div>
  );
}
