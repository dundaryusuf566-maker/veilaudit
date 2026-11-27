import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export interface ToastMessage {
  kind: 'info' | 'error';
  text: string;
}

/** Single, calm toast anchored bottom-right. Info toasts dismiss themselves; errors wait. */
export function Toast({ toast, onDismiss }: { toast: ToastMessage | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!toast || toast.kind === 'error') return;
    const t = setTimeout(onDismiss, 6000);
    return () => clearTimeout(t);
  }, [toast, onDismiss]);

  if (!toast) return null;
  const isError = toast.kind === 'error';

  return (
    <div className="fixed z-40 bottom-4 right-4 left-4 sm:left-auto sm:w-[380px] pointer-events-none">
      <div
        key={toast.text}
        role={isError ? 'alert' : 'status'}
        className="veil-toast pointer-events-auto flex items-start gap-3 rounded-xl bg-white px-4 py-3 shadow-[0_8px_30px_rgba(0,0,0,0.08)] ring-1 ring-slate-900/[0.06]"
      >
        {isError ? (
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
        ) : (
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
        )}
        <p className="flex-1 text-[13px] leading-snug text-slate-700">{toast.text}</p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="-mr-1 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
