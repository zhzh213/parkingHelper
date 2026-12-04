import React from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle } from 'lucide-react';
import { useAppContext } from '../context/AppContext';

export const ToastHost: React.FC = () => {
  const { toasts, dismissToast } = useAppContext();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-14 left-0 right-0 z-50 pointer-events-none flex flex-col items-center px-4 safe-top gap-2">
      {toasts.map((t) => {
        const icon =
          t.type === 'success' ? (
            <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
          ) : t.type === 'warning' ? (
            <AlertTriangle size={16} className="text-amber-500 shrink-0" />
          ) : t.type === 'error' ? (
            <XCircle size={16} className="text-rose-500 shrink-0" />
          ) : (
            <Info size={16} className="text-sky-500 shrink-0" />
          );

        return (
          <button
            key={t.id}
            type="button"
            onClick={() => dismissToast(t.id)}
            className="pointer-events-auto animate-toast-in max-w-sm w-auto flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/95 dark:bg-slate-800/95 backdrop-blur-md border border-slate-200/80 dark:border-white/10 shadow-lg text-sm font-medium text-slate-800 dark:text-slate-100"
          >
            {icon}
            <span className="truncate">{t.message}</span>
          </button>
        );
      })}
    </div>
  );
};
