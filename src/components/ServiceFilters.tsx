import type { ServiceMeta } from '../types';

interface ServiceFiltersProps {
  services: ServiceMeta[];
  service: string;
  from: string;
  to: string;
  minDate: string;
  maxDate: string;
  onChange: (next: { service: string; from: string; to: string }) => void;
  onReset: () => void;
}

export default function ServiceFilters({
  services,
  service,
  from,
  to,
  minDate,
  maxDate,
  onChange,
  onReset,
}: ServiceFiltersProps) {
  const inputClass =
    'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 ' +
    'shadow-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:ring-offset-1';
  const dateOffset = (date: string, days: number) => {
    if (!date) return '';
    const value = new Date(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  };
  const ranges = [
    { label: '7 days', from: dateOffset(maxDate, -6), to: maxDate },
    { label: '30 days', from: dateOffset(maxDate, -29), to: maxDate },
    { label: 'All data', from: minDate, to: maxDate },
  ].map((range) => ({ ...range, from: range.from < minDate ? minDate : range.from }));

  return (
    <section
      aria-labelledby="filters-heading"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="filters-heading" className="text-sm font-semibold text-slate-900">
            Report filters
          </h2>
          <p className="mt-1 text-xs text-slate-500">Choose a service and reporting window.</p>
        </div>
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1" aria-label="Quick date ranges">
          {ranges.map((range) => {
            const active = from === range.from && to === range.to;
            return (
              <button
                key={range.label}
                type="button"
                aria-pressed={active}
                disabled={!minDate || !maxDate}
                onClick={() => onChange({ service, from: range.from, to: range.to })}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                  active ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {range.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,1.2fr)_repeat(2,minmax(10rem,1fr))_auto] lg:items-end">
        <div>
          <label htmlFor="service-filter" className="mb-1 block text-xs font-medium text-slate-600">
            Service
          </label>
          <select
            id="service-filter"
            className={inputClass}
            value={service}
            onChange={(event) => onChange({ service: event.target.value, from, to })}
          >
            <option value="all">All services</option>
            {services.map((meta) => (
              <option key={meta.id} value={meta.id}>
                {meta.displayName}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="from-filter" className="mb-1 block text-xs font-medium text-slate-600">
            From
          </label>
          <input
            id="from-filter"
            type="date"
            required
            className={inputClass}
            value={from}
            min={minDate}
            max={to || maxDate}
            onChange={(event) => {
              if (event.currentTarget.value) {
                onChange({ service, from: event.currentTarget.value, to });
              }
            }}
          />
        </div>

        <div>
          <label htmlFor="to-filter" className="mb-1 block text-xs font-medium text-slate-600">
            To
          </label>
          <input
            id="to-filter"
            type="date"
            required
            className={inputClass}
            value={to}
            min={from || minDate}
            max={maxDate}
            onChange={(event) => {
              if (event.currentTarget.value) {
                onChange({ service, from, to: event.currentTarget.value });
              }
            }}
          />
        </div>

        <div>
          <button
            type="button"
            onClick={onReset}
            className="w-full rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:ring-offset-1"
          >
            Reset filters
          </button>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Available data: {minDate} to {maxDate}. Custom ranges update automatically.
      </p>
    </section>
  );
}
