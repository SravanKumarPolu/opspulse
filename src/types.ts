/**
 * Shared contracts between the Express API and the React client.
 * The API is the single source of truth: every number rendered in the UI
 * is computed server-side by `server/analytics.ts`.
 */

export type RecordFlag =
  | 'missing-latency'
  | 'negative-cost'
  | 'invalid-numeric'
  | 'unresolved-identity'
  | 'conflicting';

export interface CleanRecord {
  date: string;
  /** Canonical service key (trimmed, lowercased). */
  service: string;
  /** Human-facing spelling taken from the dominant raw spelling. */
  displayName: string;
  region: string | null;
  requests: number | null;
  errors: number | null;
  p95Ms: number | null;
  /** Raw cost value; negative values are flagged and excluded from totals. */
  costUsd: number | null;
  flags: RecordFlag[];
}

export type UnresolvedReason = 'unresolved-identity' | 'conflicting' | 'malformed';

export interface UnresolvedRecord {
  date: string;
  /** Raw service string exactly as supplied. */
  service: string;
  requests: number | null;
  errors: number | null;
  p95Ms: number | null;
  costUsd: number | null;
  reason: UnresolvedReason;
  detail: string;
}

export interface DateGap {
  service: string;
  displayName: string;
  missingDates: string[];
}

export interface QualityReport {
  sourceRecords: number;
  exactDuplicatesRemoved: number;
  malformedRecords: number;
  invalidNumericRecords: number;
  recordsUsed: number;
  unresolvedRecords: number;
  unresolvedRequests: number;
  unresolvedErrors: number;
  unresolvedCostUsd: number;
  missingLatencyRecords: number;
  negativeCostRecords: number;
  negativeCostExcludedUsd: number;
  conflictingRecords: number;
  observedDates: number;
  expectedDates: number;
  dateGaps: DateGap[];
  servicesDetected: number;
}

export interface ServiceMeta {
  id: string;
  displayName: string;
  aliases: string[];
}

export interface Kpis {
  totalRequests: number;
  totalErrors: number;
  errorRatePct: number | null;
  validCostUsd: number;
  excludedNegativeCostUsd: number;
  observedDays: number;
}

export interface Delta {
  /** Absolute or relative change, depending on the metric. */
  value: number | null;
  /** Pre-rendered, human readable delta (e.g. "+0.25 pp"). */
  label: string;
  sufficient: boolean;
  note: string;
}

export interface TrendPoint {
  date: string;
  requests: number;
  errors: number;
  errorRatePct: number | null;
  latencyMs: number | null;
  latencySources: number;
}

export type SignalKind = 'error-rate' | 'new-errors' | 'latency' | 'cost';

export interface Signal {
  kind: SignalKind;
  message: string;
}

export interface WindowStats {
  observedDays: number;
  /** Days where every record had a valid error count. */
  errorCoverageDays: number;
  requests: number;
  errors: number;
  errorRatePct: number | null;
  latencyMs: number | null;
  latencyDays: number;
  validCostUsd: number;
  costPerDayUsd: number | null;
}

export interface PriorityService {
  service: string;
  displayName: string;
  score: number;
  signals: Signal[];
  current: WindowStats;
  previous: WindowStats;
}

export interface InsufficientService {
  service: string;
  displayName: string;
  reason: string;
}

export interface Thresholds {
  errorRateDeltaPp: number;
  errorRateRelativePct: number;
  latencyDeltaPct: number;
  latencyDeltaMs: number;
  costPerDayDeltaPct: number;
  costPerDayDeltaUsd: number;
  minObservedDays: number;
}

export interface ServiceTrend {
  errorRateDeltaPp: number | null;
  latencyDeltaPct: number | null;
  sufficient: boolean;
  errorRateSufficient: boolean;
}

export type ServiceStatus = 'deteriorating' | 'stable' | 'insufficient';

export interface ServiceSummary {
  service: string;
  displayName: string;
  requests: number;
  errors: number;
  errorRatePct: number | null;
  /** Mean of daily p95 values. Indicative only, never a true aggregated p95. */
  avgDailyP95Ms: number | null;
  latencyDays: number;
  observedDays: number;
  validCostUsd: number;
  trend: ServiceTrend;
  status: ServiceStatus;
}

export interface DashboardPayload {
  generatedAt: string;
  reportingPeriod: {
    from: string;
    to: string;
    calendarDays: number;
    observedDays: number;
  };
  datasetRange: { min: string; max: string };
  kpis: Kpis;
  kpiDeltas: {
    requests: Delta;
    errorRate: Delta;
    cost: Delta;
  };
  priority: {
    flagged: PriorityService[];
    insufficient: InsufficientService[];
    thresholds: Thresholds;
  };
  series: TrendPoint[];
  services: ServiceSummary[];
  quality: QualityReport;
  unresolved: UnresolvedRecord[];
}

export interface ServicesPayload {
  services: ServiceMeta[];
}

export interface HealthPayload {
  status: 'ok';
  dataset: {
    sourceRecords: number;
    recordsUsed: number;
    unresolvedRecords: number;
    services: number;
    minDate: string;
    maxDate: string;
  };
}

export interface ApiError {
  error: string;
  message: string;
}
