import { useCallback, useEffect, useRef, useState } from 'react';
import type { DashboardPayload, ServiceMeta } from './types';
import ServiceFilters from './components/ServiceFilters';
import MetricCard from './components/MetricCard';
import PriorityInsight from './components/PriorityInsight';
import TrendChart from './components/TrendChart';
import ServiceTable from './components/ServiceTable';
import DataQuality from './components/DataQuality';
import {
  formatCompact,
  formatDate,
  formatNumber,
  formatPercent,
  formatUsd,
} from './format';

type Status = 'loading' | 'ready' | 'empty' | 'error';

const navigation = [
  { label: 'Overview', href: '#overview', marker: '01' },
  { label: 'Investigation', href: '#insights', marker: '02' },
  { label: 'Trends', href: '#trends', marker: '03' },
  { label: 'Services', href: '#services', marker: '04' },
  { label: 'Data quality', href: '#quality', marker: '05' },
];

function toneFor(delta: number | null, higherIsBad: boolean): 'good' | 'bad' | 'neutral' {
  if (delta === null || delta === 0) return 'neutral';
  const bad = higherIsBad ? delta > 0 : delta < 0;
  return bad ? 'bad' : 'good';
}

function RefreshMark({ spinning }: { spinning: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className={`h-4 w-4 ${spinning ? 'animate-spin' : ''}`}
    >
      <path d="M16.4 8A6.5 6.5 0 0 0 5.2 5.4L3.8 7M3.8 7V3.8M3.8 7H7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3.6 12a6.5 6.5 0 0 0 11.2 2.6l1.4-1.6m0 0v3.2m0-3.2H13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function App() {
  const [availableServices, setAvailableServices] = useState<ServiceMeta[]>([]);
  const [service, setService] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [activeSection, setActiveSection] = useState(
    () => (typeof window !== 'undefined' && window.location.hash.slice(1)) || 'overview',
  );
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const visibleNavigation = status === 'empty' ? navigation.slice(0, 1) : navigation;
  const lastQuery = useRef<string | null>(null);
  const initialized = useRef(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetch('/api/health'), fetch('/api/services')])
      .then(async ([healthResponse, servicesResponse]) => {
        if (!healthResponse.ok || !servicesResponse.ok) {
          throw new Error('The API is unavailable. Start it with `npm run dev`.');
        }
        const [health, services] = await Promise.all([
          healthResponse.json(),
          servicesResponse.json(),
        ]);
        if (cancelled) return;
        setAvailableServices(services.services as ServiceMeta[]);
        const minDate = health.dataset.minDate as string;
        const maxDate = health.dataset.maxDate as string;
        if (!minDate || !maxDate) {
          initialized.current = true;
          setFrom('');
          setTo('');
          setError(null);
          setStatus('empty');
          return;
        }
        if (!initialized.current) {
          initialized.current = true;
          setFrom(minDate);
          setTo(maxDate);
        }
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load the dashboard.');
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (!from || !to) return;
    const params = new URLSearchParams();
    if (service !== 'all') params.set('service', service);
    params.set('from', from);
    params.set('to', to);
    const query = params.toString();
    if (query === lastQuery.current) return;
    lastQuery.current = query;

    const controller = new AbortController();
    setRefreshing(true);
    fetch(`/api/dashboard?${query}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { message?: string } | null;
          throw new Error(body?.message ?? `Request failed with status ${response.status}.`);
        }
        return response.json() as Promise<DashboardPayload>;
      })
      .then((payload) => {
        setData(payload);
        setError(null);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load the dashboard.');
        setStatus('error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshing(false);
      });

    return () => controller.abort();
  }, [service, from, to, reloadKey]);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const current = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (current) setActiveSection(current.target.id);
      },
      { rootMargin: '-15% 0px -70% 0px', threshold: 0 },
    );
    navigation.forEach((item) => {
      const section = document.getElementById(item.href.slice(1));
      if (section) observer.observe(section);
    });
    return () => observer.disconnect();
  }, [data?.reportingPeriod.observedDays]);

  const handleFilterChange = useCallback(
    (next: { service: string; from: string; to: string }) => {
      setService(next.service);
      setFrom(next.from);
      setTo(next.to);
    },
    [],
  );

  const handleReset = useCallback(() => {
    setService('all');
    if (data) {
      setFrom(data.datasetRange.min);
      setTo(data.datasetRange.max);
    }
  }, [data]);

  const handleRetry = useCallback(() => {
    lastQuery.current = null;
    setStatus(data ? 'ready' : 'loading');
    setReloadKey((key) => key + 1);
  }, [data]);

  const isEmpty = data !== null && data.reportingPeriod.observedDays === 0;
  const statusLabel = status === 'loading' && !data
    ? 'Loading dashboard'
    : status === 'empty'
      ? 'No usable data'
      : refreshing
        ? 'Updating dashboard'
        : error
          ? 'Connection issue'
          : 'Dataset loaded';

  return (
    <div className="min-h-screen bg-[#f4f6fa] lg:flex">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-md bg-white p-3 text-sm font-medium text-brand-700 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to dashboard
      </a>

      <aside className="hidden w-60 shrink-0 flex-col bg-[#122039] text-white lg:sticky lg:top-0 lg:flex lg:h-screen">
        <a href="#overview" className="flex h-[76px] items-center gap-3 border-b border-white/10 px-6">
          <div className="grid h-10 w-10 place-items-center rounded-xl border border-cyan-300/30 bg-cyan-300/10 text-xs font-bold tracking-wide text-cyan-200">
            OP
          </div>
          <div>
            <p className="text-sm font-semibold tracking-[0.16em]">OPSPULSE</p>
            <p className="mt-0.5 text-[10px] uppercase tracking-[0.2em] text-slate-400">Service health</p>
          </div>
        </a>

        <div className="px-4 pt-7">
          <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Workspace</p>
          <nav aria-label="Dashboard sections" className="mt-3 space-y-1">
            {visibleNavigation.map((item) => (
              <a
                key={item.href}
                href={item.href}
                aria-current={activeSection === item.href.slice(1) ? 'location' : undefined}
                onClick={() => setActiveSection(item.href.slice(1))}
                className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                  activeSection === item.href.slice(1)
                    ? 'bg-brand-700 font-medium text-white shadow-sm'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span className={`grid h-6 w-6 place-items-center rounded-md text-[9px] font-semibold ${activeSection === item.href.slice(1) ? 'bg-white/15 text-white' : 'bg-white/5 text-slate-400 group-hover:text-white'}`}>
                  {item.marker}
                </span>
                {item.label}
              </a>
            ))}
          </nav>
        </div>

        <div className="mt-auto p-4">
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Dataset</span>
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,.55)]" />
            </div>
            <p className="mt-2 text-sm font-medium text-white">Local JSON source</p>
            <p className="mt-1 text-xs text-slate-400">Read only · {data ? formatDate(data.datasetRange.max) : status === 'empty' ? 'No usable rows' : 'Loading dates'}</p>
          </div>
          <p className="px-1 pt-4 text-[10px] text-slate-500">OPSPULSE · OPERATIONS CONSOLE</p>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur">
          <div className="flex h-[68px] items-center justify-between gap-4 px-4 sm:px-6 xl:px-9">
            <div className="flex min-w-0 items-center gap-3 lg:hidden">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-700 text-xs font-bold text-white">OP</span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">OpsPulse</p>
                <p className="truncate text-[11px] text-slate-500">Service operations</p>
              </div>
            </div>
            <div className="hidden text-xs text-slate-500 lg:block">
              Operations <span className="mx-1.5 text-slate-300">/</span> <span className="font-medium text-slate-700">{navigation.find((item) => item.href === `#${activeSection}`)?.label ?? 'Overview'}</span>
            </div>
            <div className="ml-auto flex items-center gap-3">
              <div role="status" aria-live="polite" className="hidden items-center gap-2 text-xs text-slate-600 sm:flex">
                <span className={`h-2 w-2 rounded-full ${error || status === 'empty' ? 'bg-amber-500' : refreshing ? 'animate-pulse bg-brand-500' : 'bg-emerald-500'}`} />
                {statusLabel}
              </div>
              <div className="hidden h-6 w-px bg-slate-200 sm:block" />
              <div className="hidden text-right sm:block">
                <p className="text-[10px] uppercase tracking-wide text-slate-400">{status === 'empty' ? 'Dataset status' : 'Data through'}</p>
                <p className="text-xs font-medium text-slate-700">{status === 'empty' ? 'No usable rows' : formatDate(data?.datasetRange.max)}</p>
              </div>
              <button
                type="button"
                onClick={handleRetry}
                disabled={refreshing || (status === 'loading' && !data)}
                className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-800 disabled:cursor-wait disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 sm:px-3.5"
              >
                <RefreshMark spinning={refreshing} />
                <span className="hidden sm:inline">{refreshing ? 'Updating' : 'Refresh'}</span>
                <span className="sm:hidden">Sync</span>
              </button>
            </div>
          </div>
          <nav aria-label="Dashboard sections" className="flex gap-1 overflow-x-auto border-t border-slate-100 px-4 py-2 lg:hidden sm:px-6">
            {visibleNavigation.map((item) => (
              <a
                key={item.href}
                href={item.href}
                aria-current={activeSection === item.href.slice(1) ? 'location' : undefined}
                onClick={() => setActiveSection(item.href.slice(1))}
                className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium ${activeSection === item.href.slice(1) ? 'bg-brand-50 text-brand-700' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'}`}
              >
                {item.label}
              </a>
            ))}
          </nav>
        </header>

        <main id="main-content" className="mx-auto max-w-[1680px] space-y-5 px-4 py-6 sm:px-6 xl:space-y-6 xl:px-9 xl:py-8">
          <div id="overview" className="scroll-mt-28 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-700">Service reliability</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 sm:text-[28px]">Operations overview</h1>
              <p className="mt-1.5 text-sm text-slate-500">
                {data
                  ? `${formatDate(data.reportingPeriod.from)} – ${formatDate(data.reportingPeriod.to)} · ${data.reportingPeriod.calendarDays} calendar ${data.reportingPeriod.calendarDays === 1 ? 'day' : 'days'} · ${data.reportingPeriod.observedDays} observed ${data.reportingPeriod.observedDays === 1 ? 'day' : 'days'}`
                  : status === 'empty' ? 'No reporting period is available' : 'Loading your reporting period…'}
              </p>
            </div>
            <p className="text-xs text-slate-500">{availableServices.length ? `${availableServices.length} services monitored` : ''}</p>
          </div>

          {status !== 'empty' ? (
            <ServiceFilters
              services={availableServices}
              service={service}
              from={from}
              to={to}
              minDate={data?.datasetRange.min ?? from}
              maxDate={data?.datasetRange.max ?? to}
              onChange={handleFilterChange}
              onReset={handleReset}
            />
          ) : null}

          {status === 'error' && !data ? (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-8 text-center">
              <h2 className="text-base font-semibold text-red-900">Dashboard unavailable</h2>
              <p className="mt-1 text-sm text-red-700">{error}</p>
              <button
                type="button"
                onClick={handleRetry}
                className="mt-4 rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2"
              >
                Try again
              </button>
            </div>
          ) : null}

          {status === 'error' && data ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              <p className="text-sm text-amber-900">Couldn’t refresh the dashboard: {error}. Showing the last successful result.</p>
              <button type="button" onClick={handleRetry} className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600">
                Try again
              </button>
            </div>
          ) : null}

          {status === 'loading' && !data ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Loading dashboard">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="h-36 animate-pulse rounded-xl border border-slate-200 bg-white" />
              ))}
              <div className="col-span-full h-72 animate-pulse rounded-xl border border-slate-200 bg-white" />
            </div>
          ) : null}

          {status === 'empty' && !data ? (
            <div role="status" aria-live="polite" className="rounded-xl border border-amber-200 bg-white p-8 text-center shadow-sm">
              <h2 className="text-base font-semibold text-slate-900">No usable data is available</h2>
              <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-600">
                The dataset has no rows with a valid date and service name, so OpsPulse cannot build a reporting period yet.
                Check the JSON records and refresh the dashboard.
              </p>
              <button
                type="button"
                onClick={handleRetry}
                className="mt-4 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
              >
                Check again
              </button>
            </div>
          ) : null}

          {data ? (
            <div aria-busy={refreshing} className={`space-y-5 xl:space-y-6 ${refreshing ? 'opacity-70 transition-opacity' : 'transition-opacity'}`}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard
                  label="Total requests"
                  value={formatCompact(data.kpis.totalRequests)}
                  hint={`${formatNumber(data.kpis.totalRequests)} requests across ${data.kpis.observedDays} observed days`}
                  accent="blue"
                  delta={{
                    label: data.kpiDeltas.requests.label,
                    tone: toneFor(data.kpiDeltas.requests.value, false),
                    note: data.kpiDeltas.requests.sufficient ? data.kpiDeltas.requests.note : 'Insufficient comparison data',
                  }}
                />
                <MetricCard
                  label="Weighted error rate"
                  value={formatPercent(data.kpis.errorRatePct)}
                  hint={`${formatNumber(data.kpis.totalErrors)} errors over ${formatNumber(data.kpis.totalRequests)} requests`}
                  accent="teal"
                  delta={{
                    label: data.kpiDeltas.errorRate.label,
                    tone: toneFor(data.kpiDeltas.errorRate.value, true),
                    note: data.kpiDeltas.errorRate.sufficient ? data.kpiDeltas.errorRate.note : 'Insufficient comparison data',
                  }}
                />
                <MetricCard
                  label="Services at risk"
                  value={formatNumber(data.priority.flagged.length)}
                  hint={`${data.services.length} services in the selected view`}
                  accent="red"
                />
                <MetricCard
                  label="Valid recorded cost"
                  value={formatUsd(data.kpis.validCostUsd)}
                  hint={data.kpis.excludedNegativeCostUsd > 0 ? `${formatUsd(data.kpis.excludedNegativeCostUsd)} in negative costs excluded` : 'Non-negative cost records only'}
                  accent="violet"
                  delta={{
                    label: data.kpiDeltas.cost.label,
                    tone: toneFor(data.kpiDeltas.cost.value, true),
                    note: data.kpiDeltas.cost.sufficient ? data.kpiDeltas.cost.note : 'Insufficient comparison data',
                  }}
                />
              </div>

              {isEmpty ? (
                <div className="rounded-xl border border-slate-200 bg-white p-10 text-center shadow-sm">
                  <h2 className="text-base font-semibold text-slate-900">No records in this range</h2>
                  <p className="mt-1 text-sm text-slate-600">The selected service and dates contain no observations. Widen the date range or choose another service.</p>
                  <button type="button" onClick={handleReset} className="mt-4 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2">
                    Reset filters
                  </button>
                </div>
              ) : (
                <>
                  <div id="insights" className="scroll-mt-24">
                    <PriorityInsight
                      flagged={data.priority.flagged}
                      insufficient={data.priority.insufficient}
                      thresholds={data.priority.thresholds}
                    />
                  </div>

                  <div id="trends" className="scroll-mt-24 grid grid-cols-1 gap-5 xl:grid-cols-2">
                    <TrendChart
                      title="Error rate trend"
                      description="Daily weighted error rate (errors ÷ requests)"
                      data={data.series}
                      dataKey="errorRatePct"
                      color="#dc2626"
                      unit="%"
                      footnote="Missing days are shown as gaps. The period KPI uses total errors ÷ total requests, not an average of daily rates."
                    />
                    <TrendChart
                      title="Latency trend"
                      description={service === 'all' ? 'Average daily p95 across services · indicative' : 'Daily p95 latency reported for this service'}
                      data={data.series}
                      dataKey="latencyMs"
                      color="#1f3ecb"
                      unit="ms"
                      footnote="Points show daily p95 values. The period figure is an average of daily p95 values, not a true aggregated p95."
                    />
                  </div>

                  <div id="services" className="scroll-mt-24">
                    <ServiceTable services={data.services} />
                  </div>
                </>
              )}

              <DataQuality quality={data.quality} unresolved={data.unresolved} />
            </div>
          ) : null}

          <footer className="border-t border-slate-200 pt-4 text-xs text-slate-500">
            <p>Metrics are computed server-side from the cleaned dataset. <code className="rounded bg-white px-1 py-0.5">service-usage.json</code> is read only.</p>
          </footer>
        </main>
      </div>
    </div>
  );
}
