import type { QualityReport, UnresolvedRecord } from '../types';
import { formatNumber, formatUsd, formatDate } from '../format';

interface DataQualityProps {
  quality: QualityReport;
  unresolved: UnresolvedRecord[];
}

const stats = [
  { key: 'sourceRecords', label: 'Source records' },
  { key: 'recordsUsed', label: 'Records used' },
  { key: 'exactDuplicatesRemoved', label: 'Exact duplicates removed' },
  { key: 'malformedRecords', label: 'Malformed rows' },
  { key: 'invalidNumericRecords', label: 'Invalid numeric rows' },
  { key: 'missingLatencyRecords', label: 'Missing latency values' },
  { key: 'negativeCostRecords', label: 'Negative costs excluded' },
  { key: 'unresolvedRecords', label: 'Unresolved records held back' },
] as const;

export default function DataQuality({ quality, unresolved }: DataQualityProps) {
  return (
    <section id="quality" aria-labelledby="quality-heading" className="scroll-mt-24 rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 px-5 py-4">
        <h2 id="quality-heading" className="text-base font-semibold text-slate-900">
          Data quality
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Dataset-wide cleaning counts. Cleaning is applied before any metric is calculated, and
          the source file is never modified.
        </p>
      </div>

      <div className="px-5 py-4">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {stats.map((stat) => (
            <div key={stat.key} className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <dt className="text-xs text-slate-500">{stat.label}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
                {formatNumber(quality[stat.key])}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3">
            <h3 className="text-xs font-semibold text-amber-900">Excluded from KPIs and service rows</h3>
            <ul className="mt-2 space-y-1.5 text-xs text-amber-900">
              <li>
                {formatNumber(quality.unresolvedRecords)} unresolved record(s), holding{' '}
                {formatNumber(quality.unresolvedRequests)} requests,{' '}
                {formatNumber(quality.unresolvedErrors)} errors and{' '}
                {formatUsd(quality.unresolvedCostUsd)} in recorded cost.
              </li>
              <li>
                {formatNumber(quality.negativeCostRecords)} negative cost row(s), excluding{' '}
                {formatUsd(quality.negativeCostExcludedUsd)} from the cost total.
              </li>
              <li>
                {formatNumber(quality.missingLatencyRecords)} row(s) with no p95 value; latency
                averages include rows with a valid, non-negative p95 value only.
              </li>
              <li>
                Invalid numeric fields are omitted independently. A valid request count still
                contributes when errors are invalid; in totals, that missing error count is
                treated as zero while the row is reported here. Error-rate changes and clean-week
                alerts are withheld unless each comparison has enough valid error-count days.
                Valid errors still contribute when requests are invalid. Numeric strings are rejected.
              </li>
            </ul>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
            <h3 className="text-xs font-semibold text-slate-700">Coverage</h3>
            <p className="mt-1.5 text-xs text-slate-600">
              {quality.observedDates} of {quality.expectedDates} calendar days have at least one
              observation. Missing days are shown as gaps, never imputed.
            </p>
            {quality.dateGaps.length > 0 ? (
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {quality.dateGaps.map((gap) => (
                  <li key={gap.service}>
                    <span className="font-medium text-slate-800">{gap.displayName}</span> has no
                    observation on {gap.missingDates.map(formatDate).join(', ')}.
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-slate-600">No per-service date gaps detected.</p>
            )}
          </div>
        </div>

        {unresolved.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <caption className="sr-only">
                Records excluded from metrics because their service identity could not be resolved.
              </caption>
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-3 py-2">Date</th>
                  <th scope="col" className="px-3 py-2">Service as supplied</th>
                  <th scope="col" className="px-3 py-2 text-right">Requests</th>
                  <th scope="col" className="px-3 py-2 text-right">Errors</th>
                  <th scope="col" className="px-3 py-2 text-right">Cost</th>
                  <th scope="col" className="px-3 py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {unresolved.map((row, index) => (
                  <tr key={`${row.date}-${row.service}-${index}`}>
                    <td className="px-3 py-2 tabular-nums">{formatDate(row.date)}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{row.service}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.requests)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.errors)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatUsd(row.costUsd)}</td>
                    <td className="px-3 py-2 text-slate-600">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <div className="mt-4 border-t border-slate-100 pt-3">
          <h3 className="text-xs font-semibold text-slate-700">How ambiguous records are handled</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-slate-600">
            <li>
              Exact duplicates are removed. Rows that disagree for the same date and service are
              quarantined rather than reconciled.
            </li>
            <li>
              A service name that differs from its canonical spelling is not merged automatically:
              the row is held back and reported above. It contributes nothing to KPIs or service
              rows, so totals never silently absorb unattributed traffic.
            </li>
            <li>
              Negative costs are excluded from the cost total; missing latency is excluded from
              latency averages and never treated as zero.
            </li>
            <li>
              Counts must be JSON numbers. Invalid values (including numeric strings) are treated
              as missing for that field only; valid fields in the same row remain usable.
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
