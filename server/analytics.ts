import type {
  CleanRecord,
  Delta,
  Kpis,
  PriorityService,
  QualityReport,
  UnresolvedRecord,
  ServiceMeta,
  ServiceSummary,
  Signal,
  Thresholds,
  TrendPoint,
  WindowStats,
} from '../src/types';

export const DEFAULT_THRESHOLDS: Thresholds = {
  errorRateDeltaPp: 0.25,
  errorRateRelativePct: 25,
  latencyDeltaPct: 15,
  latencyDeltaMs: 20,
  costPerDayDeltaPct: 25,
  costPerDayDeltaUsd: 10,
  minObservedDays: 5,
};

const DAY_MS = 86_400_000;

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function diffDays(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00Z`).getTime();
  const b = new Date(`${to}T00:00:00Z`).getTime();
  return Math.round((b - a) / DAY_MS);
}

export function calendarDates(from: string, to: string): string[] {
  const dates: string[] = [];
  let cursor = from;
  while (cursor <= to) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

function inRange(record: CleanRecord, from: string, to: string): boolean {
  return record.date >= from && record.date <= to;
}

function isUsableCost(record: CleanRecord): boolean {
  return record.costUsd !== null && record.costUsd >= 0;
}

/**
 * Aggregates a set of records into period totals.
 *
 * - Error rate is weighted: total errors / total requests, never an average of
 *   daily percentages.
 * - Latency is the mean of the daily p95 values that exist. It is labelled as
 *   an indicative average, not a true p95, because daily percentiles cannot be
 *   combined into a period percentile without the underlying samples.
 * - Cost only counts non-negative values.
 */
export function computeWindowStats(records: CleanRecord[], from: string, to: string): WindowStats {
  const scoped = records.filter((record) => inRange(record, from, to));
  const dates = new Set(scoped.map((record) => record.date));
  const datesWithInvalidErrors = new Set(
    scoped.filter((record) => record.errors === null).map((record) => record.date),
  );
  const errorCoverageDays = dates.size - datesWithInvalidErrors.size;
  const requests = scoped.reduce((sum, record) => sum + (record.requests ?? 0), 0);
  const errors = scoped.reduce((sum, record) => sum + (record.errors ?? 0), 0);
  const latencies = scoped
    .map((record) => record.p95Ms)
    .filter((value): value is number => value !== null);
  const validCostUsd = scoped.reduce(
    (sum, record) => sum + (isUsableCost(record) ? (record.costUsd as number) : 0),
    0,
  );

  return {
    observedDays: dates.size,
    errorCoverageDays,
    requests,
    errors,
    errorRatePct: requests > 0 ? (errors / requests) * 100 : null,
    latencyMs: latencies.length > 0 ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null,
    latencyDays: latencies.length,
    validCostUsd,
    costPerDayUsd: dates.size > 0 ? validCostUsd / dates.size : null,
  };
}

export function computeKpis(
  records: CleanRecord[],
  from: string,
  to: string,
): Kpis {
  const stats = computeWindowStats(records, from, to);
  const excluded = records
    .filter((record) => inRange(record, from, to))
    .filter((record) => record.costUsd !== null && record.costUsd < 0)
    .reduce((sum, record) => sum + Math.abs(record.costUsd as number), 0);

  return {
    totalRequests: stats.requests,
    totalErrors: stats.errors,
    errorRatePct: stats.errorRatePct,
    validCostUsd: Math.round(stats.validCostUsd * 100) / 100,
    excludedNegativeCostUsd: Math.round(excluded * 100) / 100,
    observedDays: stats.observedDays,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pctChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

function formatSigned(value: number, digits: number, suffix = ''): string {
  const rounded = Number(value.toFixed(digits));
  const normalized = rounded === 0 ? 0 : rounded;
  return `${normalized > 0 ? '+' : ''}${normalized.toFixed(digits)}${suffix}`;
}

/**
 * KPI deltas compare the last `days` of the selected range (7 by default) with
 * the equally sized window immediately before it. The window shrinks when the
 * selected range is shorter than 7 days.
 */
export function computeKpiDeltas(
  records: CleanRecord[],
  from: string,
  to: string,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): { requests: Delta; errorRate: Delta; cost: Delta } {
  const rangeDays = Math.max(1, diffDays(from, to) + 1);
  const days = Math.min(7, rangeDays);
  const currentFrom = addDays(to, -(days - 1));
  const previousTo = addDays(currentFrom, -1);
  const previousFrom = addDays(previousTo, -(days - 1));

  const current = computeWindowStats(records, currentFrom, to);
  const previous = computeWindowStats(records, previousFrom, previousTo);
  // A short range can never reach the 5-day minimum, so require every day of
  // the window in that case.
  const requiredDays = Math.min(days, thresholds.minObservedDays);
  const sufficient =
    current.observedDays >= requiredDays && previous.observedDays >= requiredDays;
  const errorSufficient =
    sufficient &&
    current.errorCoverageDays >= requiredDays &&
    previous.errorCoverageDays >= requiredDays;

  const label = `vs previous ${days} days`;
  const note = sufficient
    ? label
    : `Insufficient data: ${current.observedDays} and ${previous.observedDays} observed days (need ${requiredDays} each).`;
  const errorNote = errorSufficient
    ? label
    : !sufficient
      ? note
      : `Insufficient error data: ${current.errorCoverageDays} and ${previous.errorCoverageDays} valid days (need ${requiredDays} each).`;

  const requestDelta = pctChange(current.requests, previous.requests);
  const costDelta = pctChange(current.validCostUsd, previous.validCostUsd);
  const errorDelta =
    errorSufficient && current.errorRatePct !== null && previous.errorRatePct !== null
      ? current.errorRatePct - previous.errorRatePct
      : null;

  return {
    requests: {
      value: sufficient ? requestDelta : null,
      label: !sufficient || requestDelta === null ? '—' : formatSigned(requestDelta, 1, '%'),
      sufficient,
      note,
    },
    errorRate: {
      value: errorDelta,
      label: errorDelta === null ? '—' : formatSigned(errorDelta, 2, ' pp'),
      sufficient: errorSufficient,
      note: errorNote,
    },
    cost: {
      value: sufficient ? costDelta : null,
      label: !sufficient || costDelta === null ? '—' : formatSigned(costDelta, 1, '%'),
      sufficient,
      note,
    },
  };
}

/**
 * Builds a continuous daily series. Days without observations produce null
 * points rather than zeros, so gaps stay visible.
 */
export function computeSeries(
  records: CleanRecord[],
  from: string,
  to: string,
  service: string | null,
): TrendPoint[] {
  const scoped = records.filter(
    (record) => inRange(record, from, to) && (service === null || record.service === service),
  );
  const byDate = new Map<string, CleanRecord[]>();
  for (const record of scoped) {
    const group = byDate.get(record.date);
    if (group) group.push(record);
    else byDate.set(record.date, [record]);
  }

  return calendarDates(from, to).map((date) => {
    const rows = byDate.get(date) ?? [];
    const requests = rows.reduce((sum, record) => sum + (record.requests ?? 0), 0);
    const errors = rows.reduce((sum, record) => sum + (record.errors ?? 0), 0);
    const hasCompleteErrors = rows.every((record) => record.errors !== null);
    const latencies = rows
      .map((record) => record.p95Ms)
      .filter((value): value is number => value !== null);

    return {
      date,
      requests,
      errors,
      errorRatePct: requests > 0 && hasCompleteErrors ? (errors / requests) * 100 : null,
      latencyMs: latencies.length > 0 ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null,
      latencySources: latencies.length,
    };
  });
}

function buildSignals(
  current: WindowStats,
  previous: WindowStats,
  thresholds: Thresholds,
  errorDataSufficient: boolean,
): Signal[] {
  const signals: Signal[] = [];

  if (errorDataSufficient && current.errorRatePct !== null && previous.errorRatePct !== null) {
    const deltaPp = current.errorRatePct - previous.errorRatePct;
    const relative =
      previous.errorRatePct > 0 ? (deltaPp / previous.errorRatePct) * 100 : null;
    const fires =
      deltaPp >= thresholds.errorRateDeltaPp &&
      (relative === null ? current.errorRatePct > 0 : relative >= thresholds.errorRateRelativePct);
    if (fires) {
      signals.push({
        kind: 'error-rate',
        message: `Error rate rose ${formatSigned(deltaPp, 2, ' pp')} (${previous.errorRatePct.toFixed(2)}% → ${current.errorRatePct.toFixed(2)}%)`,
      });
    }
  }

  if (
    errorDataSufficient &&
    previous.requests > 0 &&
    previous.errors === 0 &&
    current.errors > 0
  ) {
    signals.push({
      kind: 'new-errors',
      message: `New errors after a clean week (${current.errors.toLocaleString('en-US')} errors)`,
    });
  }

  if (current.latencyMs !== null && previous.latencyMs !== null && previous.latencyMs > 0) {
    const deltaPct = ((current.latencyMs - previous.latencyMs) / previous.latencyMs) * 100;
    const deltaMs = current.latencyMs - previous.latencyMs;
    if (deltaPct >= thresholds.latencyDeltaPct && deltaMs >= thresholds.latencyDeltaMs) {
      signals.push({
        kind: 'latency',
        message: `Average daily p95 rose ${formatSigned(deltaPct, 0, '%')} (${Math.round(previous.latencyMs)} ms → ${Math.round(current.latencyMs)} ms)`,
      });
    }
  }

  if (current.costPerDayUsd !== null && previous.costPerDayUsd !== null && previous.costPerDayUsd > 0) {
    const deltaPct = ((current.costPerDayUsd - previous.costPerDayUsd) / previous.costPerDayUsd) * 100;
    const deltaUsd = current.costPerDayUsd - previous.costPerDayUsd;
    if (deltaPct >= thresholds.costPerDayDeltaPct && deltaUsd >= thresholds.costPerDayDeltaUsd) {
      signals.push({
        kind: 'cost',
        message: `Cost per observed day rose ${formatSigned(deltaPct, 0, '%')} ($${previous.costPerDayUsd.toFixed(0)} → $${current.costPerDayUsd.toFixed(0)})`,
      });
    }
  }

  return signals;
}

function scoreSignals(
  current: WindowStats,
  previous: WindowStats,
  thresholds: Thresholds,
  errorDataSufficient: boolean,
): number {
  let score = 0;

  if (errorDataSufficient && current.errorRatePct !== null && previous.errorRatePct !== null) {
    const deltaPp = current.errorRatePct - previous.errorRatePct;
    score += 50 * clamp(deltaPp / (thresholds.errorRateDeltaPp * 2), 0, 1);
  }
  if (current.latencyMs !== null && previous.latencyMs !== null && previous.latencyMs > 0) {
    const deltaPct = ((current.latencyMs - previous.latencyMs) / previous.latencyMs) * 100;
    score += 30 * clamp(deltaPct / (thresholds.latencyDeltaPct * 2), 0, 1);
  }
  if (current.costPerDayUsd !== null && previous.costPerDayUsd !== null && previous.costPerDayUsd > 0) {
    const deltaPct = ((current.costPerDayUsd - previous.costPerDayUsd) / previous.costPerDayUsd) * 100;
    score += 20 * clamp(deltaPct / (thresholds.costPerDayDeltaPct * 2), 0, 1);
  }

  return Math.round(score * 10) / 10;
}

/**
 * Flags services that got worse over the last 7 days compared with the 7 days
 * before them, ending at `endDate`. No service names or metric values are
 * hardcoded: every flag is produced by the thresholds in `Thresholds`.
 */
export function detectDeterioration(
  records: CleanRecord[],
  services: ServiceMeta[],
  endDate: string,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): { flagged: PriorityService[]; insufficient: PriorityService[] } {
  const currentFrom = addDays(endDate, -6);
  const previousTo = addDays(currentFrom, -1);
  const previousFrom = addDays(previousTo, -6);

  const flagged: PriorityService[] = [];
  const insufficient: PriorityService[] = [];

  for (const meta of services) {
    const rows = records.filter((record) => record.service === meta.id);
    const current = computeWindowStats(rows, currentFrom, endDate);
    const previous = computeWindowStats(rows, previousFrom, previousTo);

    if (
      current.observedDays < thresholds.minObservedDays ||
      previous.observedDays < thresholds.minObservedDays
    ) {
      insufficient.push({
        service: meta.id,
        displayName: meta.displayName,
        score: 0,
        signals: [],
        current,
        previous,
      });
      continue;
    }

    const errorDataSufficient =
      current.errorCoverageDays >= thresholds.minObservedDays &&
      previous.errorCoverageDays >= thresholds.minObservedDays;
    if (!errorDataSufficient) {
      insufficient.push({
        service: meta.id,
        displayName: meta.displayName,
        score: 0,
        signals: [],
        current,
        previous,
      });
    }

    const signals = buildSignals(current, previous, thresholds, errorDataSufficient);
    if (signals.length === 0) continue;

    flagged.push({
      service: meta.id,
      displayName: meta.displayName,
      score: scoreSignals(current, previous, thresholds, errorDataSufficient),
      signals,
      current,
      previous,
    });
  }

  flagged.sort((a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName));
  insufficient.sort((a, b) => a.displayName.localeCompare(b.displayName));

  return { flagged, insufficient };
}

export interface ServiceSummaries {
  summaries: ServiceSummary[];
  flaggedIds: Set<string>;
}

export function computeServiceSummaries(
  records: CleanRecord[],
  services: ServiceMeta[],
  from: string,
  to: string,
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): ServiceSummaries {
  const { flagged } = detectDeterioration(records, services, to, thresholds);
  const flaggedIds = new Set(flagged.map((entry) => entry.service));

  const summaries = services.map((meta) => {
    const rows = records.filter((record) => record.service === meta.id);
    const stats = computeWindowStats(rows, from, to);
    const currentFrom = addDays(to, -6);
    const previousTo = addDays(currentFrom, -1);
    const previousFrom = addDays(previousTo, -6);
    const current = computeWindowStats(rows, currentFrom, to);
    const previous = computeWindowStats(rows, previousFrom, previousTo);
    const sufficient =
      current.observedDays >= thresholds.minObservedDays &&
      previous.observedDays >= thresholds.minObservedDays;
    const errorRateSufficient =
      sufficient &&
      current.errorCoverageDays >= thresholds.minObservedDays &&
      previous.errorCoverageDays >= thresholds.minObservedDays;

    const errorRateDeltaPp =
      errorRateSufficient && current.errorRatePct !== null && previous.errorRatePct !== null
        ? current.errorRatePct - previous.errorRatePct
        : null;
    const latencyDeltaPct =
      sufficient && current.latencyMs !== null && previous.latencyMs !== null && previous.latencyMs > 0
        ? ((current.latencyMs - previous.latencyMs) / previous.latencyMs) * 100
        : null;

    const status: ServiceSummary['status'] = flaggedIds.has(meta.id)
      ? 'deteriorating'
      : sufficient && errorRateSufficient
        ? 'stable'
        : 'insufficient';

    return {
      service: meta.id,
      displayName: meta.displayName,
      requests: stats.requests,
      errors: stats.errors,
      errorRatePct: stats.errorRatePct,
      avgDailyP95Ms: stats.latencyMs,
      latencyDays: stats.latencyDays,
      observedDays: stats.observedDays,
      validCostUsd: Math.round(stats.validCostUsd * 100) / 100,
      trend: { errorRateDeltaPp, latencyDeltaPct, sufficient, errorRateSufficient },
      status,
    };
  });

  summaries.sort((a, b) => b.requests - a.requests);
  return { summaries, flaggedIds };
}

/**
 * Assembles the full dashboard payload for one filter state.
 */
export function buildDashboard(
  records: CleanRecord[],
  services: ServiceMeta[],
  quality: QualityReport,
  unresolved: UnresolvedRecord[],
  options: { service: string | null; from: string; to: string },
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
) {
  const { service, from, to } = options;
  const datasetRange = {
    min: records.reduce((min, record) => (record.date < min ? record.date : min), records[0]?.date ?? ''),
    max: records.reduce((max, record) => (record.date > max ? record.date : max), records[0]?.date ?? ''),
  };
  const scoped = records.filter(
    (record) => inRange(record, from, to) && (service === null || record.service === service),
  );
  const activeServices =
    service === null ? services : services.filter((meta) => meta.id === service);
  // Trend detection always uses the full history up to the selected end date,
  // even when the visible range is shorter than 14 days.
  const trendRecords =
    service === null ? records : records.filter((record) => record.service === service);

  const priority = detectDeterioration(trendRecords, activeServices, to, thresholds);
  const { summaries } = computeServiceSummaries(trendRecords, activeServices, from, to, thresholds);

  return {
    datasetRange: { min: datasetRange.min, max: datasetRange.max },
    reportingPeriod: {
      from,
      to,
      calendarDays: diffDays(from, to) + 1,
      observedDays: new Set(scoped.map((record) => record.date)).size,
    },
    kpis: computeKpis(scoped, from, to),
    kpiDeltas: computeKpiDeltas(trendRecords, from, to, thresholds),
    priority: {
      flagged: priority.flagged,
      insufficient: priority.insufficient.map((entry) => {
        const reasons: string[] = [];
        if (
          entry.previous.observedDays < thresholds.minObservedDays ||
          entry.current.observedDays < thresholds.minObservedDays
        ) {
          reasons.push(
            `Fewer than ${thresholds.minObservedDays} observed days in one of the two 7-day windows (${entry.previous.observedDays} then ${entry.current.observedDays}).`,
          );
        }
        if (
          entry.previous.errorCoverageDays < thresholds.minObservedDays ||
          entry.current.errorCoverageDays < thresholds.minObservedDays
        ) {
          reasons.push(
            `Error-based alerts need ${thresholds.minObservedDays} days with valid error counts in each window (${entry.previous.errorCoverageDays} then ${entry.current.errorCoverageDays}).`,
          );
        }
        return { service: entry.service, displayName: entry.displayName, reason: reasons.join(' ') };
      }),
      thresholds,
    },
    series: computeSeries(records, from, to, service),
    services: summaries,
    quality,
    unresolved,
  };
}
