import type { InsufficientService, PriorityService, Thresholds } from '../types';
import { formatPercent, formatUsd, formatMs } from '../format';

interface PriorityInsightProps {
  flagged: PriorityService[];
  insufficient: InsufficientService[];
  thresholds: Thresholds;
}

export default function PriorityInsight({ flagged, insufficient, thresholds }: PriorityInsightProps) {
  return (
    <section aria-labelledby="priority-heading" className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 id="priority-heading" className="text-base font-semibold text-slate-900">
              Priority investigation
            </h2>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${flagged.length ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
              {flagged.length ? `${flagged.length} needs attention` : 'All clear'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">Last 7 days compared with the previous 7 days · ranked by severity</p>
        </div>
        <details className="group relative max-w-full text-xs text-slate-500">
          <summary className="cursor-pointer list-none rounded-md px-2 py-1 text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
            <span className="inline-flex items-center gap-1.5">How alerts work <span aria-hidden="true" className="text-[10px]">⌄</span></span>
          </summary>
          <div className="absolute right-0 z-10 mt-2 w-[min(22rem,calc(100vw-3rem))] rounded-lg border border-slate-200 bg-white p-4 text-xs leading-5 text-slate-600 shadow-lg">
            Flag when error rate rises at least {thresholds.errorRateDeltaPp} percentage points and {thresholds.errorRateRelativePct}% relatively, latency rises {thresholds.latencyDeltaPct}% and {thresholds.latencyDeltaMs} ms, cost per observed day rises {thresholds.costPerDayDeltaPct}% and ${thresholds.costPerDayDeltaUsd}, or new errors appear after a clean week. Each comparison needs {thresholds.minObservedDays} observed days; error-based signals also need valid error counts on those days.
          </div>
        </details>
      </div>

      <div className="px-5 py-4">
        {flagged.length === 0 ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-5">
            <p className="text-sm font-medium text-emerald-800">
              No services meet the deterioration thresholds.
            </p>
            <p className="mt-1 text-xs text-emerald-700">
              All services with enough data are inside the error-rate, latency and cost limits for
              the selected end date.
            </p>
          </div>
        ) : (
          <ul className={`grid gap-4 ${flagged.length > 1 ? 'lg:grid-cols-2' : ''}`}>
            {flagged.map((item) => (
              <li
                key={item.service}
                className="rounded-lg border border-red-200 bg-red-50/40 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-900">{item.displayName}</h3>
                  <span className="inline-flex items-center rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-800">
                    Priority {item.score}/100
                  </span>
                </div>

                <ul className="mt-3 space-y-1.5">
                  {item.signals.map((signal) => (
                    <li key={signal.kind} className="flex gap-2 text-sm text-slate-700">
                      <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />
                      <span>{signal.message}</span>
                    </li>
                  ))}
                </ul>

                <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-red-100 pt-3 text-xs">
                  <div>
                    <dt className="text-slate-500">Error rate</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
                      {formatPercent(item.current.errorRatePct)}
                    </dd>
                    <dd className="tabular-nums text-slate-500">
                      was {formatPercent(item.previous.errorRatePct)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Avg daily p95</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
                      {formatMs(item.current.latencyMs)}
                    </dd>
                    <dd className="tabular-nums text-slate-500">
                      was {formatMs(item.previous.latencyMs)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Cost / observed day</dt>
                    <dd className="mt-0.5 font-medium tabular-nums text-slate-900">
                      {formatUsd(item.current.costPerDayUsd)}
                    </dd>
                    <dd className="tabular-nums text-slate-500">
                      was {formatUsd(item.previous.costPerDayUsd)}
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}

        {insufficient.length > 0 ? (
          <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-xs font-medium text-amber-800">
              Insufficient data for trend detection ({insufficient.length})
            </p>
            <ul className="mt-1.5 space-y-1 text-xs text-amber-800">
              {insufficient.map((item) => (
                <li key={item.service}>
                  <span className="font-medium">{item.displayName}</span>: {item.reason}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="mt-3 text-xs text-slate-500">
          Score weights error rate (50%), latency (30%) and cost per observed day (20%), capped at
          100. Services with fewer than {thresholds.minObservedDays} observed days in either window,
          or too few valid error-count days for error signals, are reported as insufficient for
          those checks rather than treated as clean.
        </p>
      </div>
    </section>
  );
}
