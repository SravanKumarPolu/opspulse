import type { ReactNode } from 'react';

export type DeltaTone = 'good' | 'bad' | 'neutral';

interface MetricCardProps {
  label: string;
  value: string;
  hint: string;
  accent?: 'blue' | 'teal' | 'violet' | 'red';
  delta?: {
    label: string;
    tone: DeltaTone;
    note: string;
  };
  children?: ReactNode;
}

const toneClass: Record<DeltaTone, string> = {
  good: 'text-emerald-700',
  bad: 'text-red-700',
  neutral: 'text-slate-600',
};

const accentClass = {
  blue: 'bg-blue-50 text-blue-700 ring-blue-100',
  teal: 'bg-teal-50 text-teal-700 ring-teal-100',
  violet: 'bg-violet-50 text-violet-700 ring-violet-100',
  red: 'bg-red-50 text-red-700 ring-red-100',
};

export default function MetricCard({ label, value, hint, accent = 'blue', delta, children }: MetricCardProps) {
  return (
    <article className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium text-slate-500">{label}</h3>
        <span aria-hidden="true" className={`grid h-9 w-9 place-items-center rounded-xl text-[10px] font-bold ring-1 ring-inset ${accentClass[accent]}`}>
          {label === 'Total requests' ? 'REQ' : label === 'Weighted error rate' ? '%' : label === 'Services at risk' ? '!' : '$'}
        </span>
      </div>
      <p className="mt-2 text-[32px] font-semibold tracking-tight text-slate-950 tabular-nums">
        {value}
      </p>
      <p className="mt-1 min-h-8 text-xs leading-4 text-slate-500">{hint}</p>
      {delta ? (
        <p className="mt-3 border-t border-slate-100 pt-3 text-xs font-medium tabular-nums">
          <span className={toneClass[delta.tone]}>
            {delta.label}
            <span className="sr-only"> ({delta.note})</span>
          </span>
          <span className="ml-2 font-normal text-slate-500">{delta.note}</span>
        </p>
      ) : null}
      {children}
    </article>
  );
}
