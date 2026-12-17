import { useMemo, useState } from 'react';
import type { ServiceSummary } from '../types';
import { formatNumber, formatPercent, formatUsd, formatMs, formatSigned } from '../format';

const statusStyles: Record<ServiceSummary['status'], string> = {
  deteriorating: 'bg-red-50 text-red-700 ring-red-200',
  stable: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  insufficient: 'bg-amber-50 text-amber-700 ring-amber-200',
};

const statusLabels: Record<ServiceSummary['status'], string> = {
  deteriorating: 'Needs investigation',
  stable: 'Stable',
  insufficient: 'Insufficient data',
};

function deltaTone(value: number | null, threshold: number): string {
  if (value === null) return 'text-slate-500';
  if (value >= threshold) return 'text-red-700 font-medium';
  if (value <= -threshold) return 'text-emerald-700 font-medium';
  return 'text-slate-600';
}

export default function ServiceTable({ services }: { services: ServiceSummary[] }) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ServiceSummary['status']>('all');
  const counts = useMemo(() => ({
    all: services.length,
    deteriorating: services.filter((service) => service.status === 'deteriorating').length,
    stable: services.filter((service) => service.status === 'stable').length,
    insufficient: services.filter((service) => service.status === 'insufficient').length,
  }), [services]);
  const visibleServices = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return services.filter((service) => {
      const matchesQuery = !needle || service.displayName.toLowerCase().includes(needle);
      return matchesQuery && (statusFilter === 'all' || service.status === statusFilter);
    });
  }, [query, services, statusFilter]);

  return (
    <section aria-labelledby="services-heading" className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
        <div>
          <h2 id="services-heading" className="text-base font-semibold text-slate-900">
            Service performance
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Compare traffic, reliability and cost. Latency is the mean of daily p95 values.
          </p>
        </div>
        <label className="relative block w-full sm:w-64">
          <span className="sr-only">Search services</span>
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400">
            <circle cx="8.8" cy="8.8" r="5.8" stroke="currentColor" strokeWidth="1.5" />
            <path d="m13.2 13.2 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a service"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3" aria-label="Filter services by status">
        {([
          ['all', 'All services'],
          ['deteriorating', 'At risk'],
          ['stable', 'Stable'],
          ['insufficient', 'Insufficient data'],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={statusFilter === value}
            onClick={() => setStatusFilter(value)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${statusFilter === value ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'}`}
          >
            {label} <span className={statusFilter === value ? 'ml-1 text-white/70' : 'ml-1 text-slate-400'}>{counts[value]}</span>
          </button>
        ))}
        <span className="ml-auto text-xs tabular-nums text-slate-500">Showing {visibleServices.length} of {services.length}</span>
      </div>

      {visibleServices.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-slate-500">
          {services.length === 0 ? 'No services have records in the selected period.' : 'No services match these filters.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <caption className="sr-only">
              Service-level requests, error rate, latency, cost and seven-day change for the
              selected reporting period.
            </caption>
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-3">
                  Service
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Requests
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Error rate
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Avg daily p95
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Valid cost
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  7-day change
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleServices.map((service) => (
                <tr key={service.service} className="hover:bg-slate-50">
                  <th scope="row" className="px-5 py-3 text-left font-medium text-slate-900">
                    {service.displayName}
                  </th>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {formatNumber(service.requests)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {formatPercent(service.errorRatePct)}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {formatMs(service.avgDailyP95Ms)}
                    {service.latencyDays < service.observedDays ? (
                      <span className="ml-1 text-xs text-amber-700">
                        ({service.latencyDays}/{service.observedDays} days)
                      </span>
                    ) : null}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">
                    {formatUsd(service.validCostUsd)}
                  </td>
                  <td className="px-5 py-3 text-right text-xs tabular-nums">
                    <span className="text-slate-600">
                      <span
                        className={deltaTone(
                          service.trend.errorRateSufficient ? service.trend.errorRateDeltaPp : null,
                          0.05,
                        )}
                        title={service.trend.errorRateSufficient ? undefined : 'Insufficient valid error-count coverage'}
                      >
                        ER {service.trend.errorRateSufficient && service.trend.errorRateDeltaPp !== null
                          ? formatSigned(service.trend.errorRateDeltaPp, 2, ' pp')
                          : 'n/a'}
                      </span>
                      <span className="mx-1 text-slate-300">·</span>
                      <span
                        className={deltaTone(
                          service.trend.sufficient ? service.trend.latencyDeltaPct : null,
                          15,
                        )}
                        title={service.trend.sufficient ? undefined : 'Insufficient observed-day coverage'}
                      >
                        Lat {service.trend.sufficient && service.trend.latencyDeltaPct !== null
                          ? formatSigned(service.trend.latencyDeltaPct, 0, '%')
                          : 'n/a'}
                      </span>
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${statusStyles[service.status]}`}
                    >
                      {statusLabels[service.status]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
