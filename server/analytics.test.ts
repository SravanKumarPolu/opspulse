import { describe, expect, it } from 'vitest';
import type { RawUsageRecord } from './data';
import { cleanDataset } from './data';
import {
  DEFAULT_THRESHOLDS,
  computeKpis,
  computeKpiDeltas,
  computeSeries,
  computeServiceSummaries,
  detectDeterioration,
} from './analytics';
import type { CleanRecord, ServiceMeta } from '../src/types';

function row(overrides: Partial<RawUsageRecord> = {}): RawUsageRecord {
  return {
    date: '2026-10-01',
    service: 'search',
    region: 'ap-southeast-1',
    requests: 1000,
    errors: 10,
    p95_ms: 200,
    cost_usd: 10,
    ...overrides,
  };
}

function record(overrides: Partial<CleanRecord> = {}): CleanRecord {
  return {
    date: '2026-10-01',
    service: 'search',
    displayName: 'search',
    region: 'ap-southeast-1',
    requests: 1000,
    errors: 10,
    p95Ms: 200,
    costUsd: 10,
    flags: [],
    ...overrides,
  };
}

function seriesOfDays(
  days: number,
  build: (day: number) => Partial<CleanRecord>,
  service = 'search',
): CleanRecord[] {
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(Date.UTC(2026, 9, 1 + index)).toISOString().slice(0, 10);
    return record({ date, service, displayName: service, ...build(index) });
  });
}

describe('cleanDataset', () => {
  it('removes exact duplicate records but keeps distinct rows', () => {
    const original = row();
    const reordered = Object.fromEntries(Object.entries(original).reverse()) as RawUsageRecord;
    const dataset = cleanDataset([
      original,
      reordered,
      row({ date: '2026-10-02', requests: 500 }),
    ]);

    expect(dataset.quality.sourceRecords).toBe(3);
    expect(dataset.quality.exactDuplicatesRemoved).toBe(1);
    expect(dataset.records).toHaveLength(2);
  });

  it('quarantines non-object JSON entries instead of crashing', () => {
    const dataset = cleanDataset([null, 7, ['not', 'a', 'record']]);

    expect(dataset.quality.sourceRecords).toBe(3);
    expect(dataset.quality.malformedRecords).toBe(3);
    expect(dataset.records).toHaveLength(0);
    expect(dataset.unresolved.map((entry) => entry.reason)).toEqual([
      'malformed',
      'malformed',
      'malformed',
    ]);
  });

  it('keeps missing latency as null instead of zero', () => {
    const dataset = cleanDataset([
      row({ p95_ms: null }),
      row({ date: '2026-10-02', p95_ms: 300 }),
    ]);

    expect(dataset.records[0].p95Ms).toBeNull();
    expect(dataset.records[1].p95Ms).toBe(300);
    expect(dataset.quality.missingLatencyRecords).toBe(1);

    const stats = computeKpis(dataset.records, '2026-10-01', '2026-10-02');
    expect(stats.totalRequests).toBe(2000);
  });

  it('flags negative costs and excludes them from valid cost', () => {
    const dataset = cleanDataset([
      row({ cost_usd: -130.28 }),
      row({ date: '2026-10-02', cost_usd: 50 }),
    ]);

    const negative = dataset.records.find((entry) => entry.flags.includes('negative-cost'));
    expect(negative?.costUsd).toBe(-130.28);
    expect(dataset.quality.negativeCostRecords).toBe(1);
    expect(dataset.quality.negativeCostExcludedUsd).toBe(130.28);

    const kpis = computeKpis(dataset.records, '2026-10-01', '2026-10-02');
    expect(kpis.validCostUsd).toBe(50);
    expect(kpis.excludedNegativeCostUsd).toBe(130.28);
  });

  it('keeps valid requests when the error count is invalid', () => {
    const dataset = cleanDataset([row({ requests: 1000, errors: -1 })]);

    expect(dataset.records[0].requests).toBe(1000);
    expect(dataset.records[0].errors).toBeNull();
    expect(dataset.records[0].flags).toContain('invalid-numeric');

    const kpis = computeKpis(dataset.records, '2026-10-01', '2026-10-01');
    expect(kpis.totalRequests).toBe(1000);
    expect(kpis.totalErrors).toBe(0);
    expect(kpis.errorRatePct).toBe(0);
  });

  it('keeps valid errors when the request count is invalid', () => {
    const dataset = cleanDataset([
      row({ requests: -1, errors: 2 }),
      row({ date: '2026-10-02', requests: 1000, errors: 10 }),
    ]);

    expect(dataset.records[0].requests).toBeNull();
    expect(dataset.records[0].errors).toBe(2);
    const kpis = computeKpis(dataset.records, '2026-10-01', '2026-10-02');
    expect(kpis.totalRequests).toBe(1000);
    expect(kpis.totalErrors).toBe(12);
    expect(kpis.errorRatePct).toBeCloseTo(1.2, 5);
  });

  it('rejects numeric strings because the source schema uses JSON numbers', () => {
    const dataset = cleanDataset([
      row({ requests: '1000', errors: 10, p95_ms: '200', cost_usd: '10' }),
      row({ date: '2026-10-02', requests: 1000, errors: '10' }),
    ]);

    expect(dataset.records[0].requests).toBeNull();
    expect(dataset.records[0].errors).toBe(10);
    expect(dataset.records[0].p95Ms).toBeNull();
    expect(dataset.records[0].costUsd).toBeNull();
    expect(dataset.records[1].requests).toBe(1000);
    expect(dataset.records[1].errors).toBeNull();
    expect(dataset.records[0].flags).toContain('invalid-numeric');
    expect(dataset.records[0].flags).not.toContain('missing-latency');
    expect(dataset.quality.invalidNumericRecords).toBe(2);
    expect(dataset.quality.missingLatencyRecords).toBe(0);
    const kpis = computeKpis(dataset.records, '2026-10-01', '2026-10-02');
    expect(kpis.totalRequests).toBe(1000);
    expect(kpis.totalErrors).toBe(10);
  });

  it('quarantines a case-variant service name instead of merging it', () => {
    const dataset = cleanDataset([
      row({ service: 'payments-api', requests: 1000 }),
      row({ date: '2026-10-02', service: 'Payments-API', requests: 588035 }),
    ]);

    expect(dataset.records).toHaveLength(1);
    expect(dataset.records[0].service).toBe('payments-api');
    expect(dataset.quality.unresolvedRecords).toBe(1);
    expect(dataset.quality.unresolvedRequests).toBe(588035);
    expect(dataset.unresolved[0].reason).toBe('unresolved-identity');
    expect(dataset.unresolved[0].service).toBe('Payments-API');
  });

  it('quarantines both sides of a conflicting record for the same date', () => {
    const dataset = cleanDataset([
      row({ requests: 1000 }),
      row({ requests: 2000, errors: 5 }),
    ]);

    expect(dataset.records).toHaveLength(0);
    expect(dataset.quality.conflictingRecords).toBe(2);
    expect(dataset.unresolved.every((entry) => entry.reason === 'conflicting')).toBe(true);
  });

  it('sorts records chronologically', () => {
    const dataset = cleanDataset([
      row({ date: '2026-10-05' }),
      row({ date: '2026-10-01' }),
      row({ date: '2026-10-03' }),
    ]);

    expect(dataset.records.map((entry) => entry.date)).toEqual([
      '2026-10-01',
      '2026-10-03',
      '2026-10-05',
    ]);
  });
});

describe('weighted error rate', () => {
  it('uses total errors over total requests, not an average of daily rates', () => {
    const dataset = cleanDataset([
      row({ requests: 100, errors: 10 }),
      row({ date: '2026-10-02', requests: 900, errors: 9 }),
    ]);

    const kpis = computeKpis(dataset.records, '2026-10-01', '2026-10-02');
    expect(kpis.totalRequests).toBe(1000);
    expect(kpis.totalErrors).toBe(19);
    expect(kpis.errorRatePct).toBeCloseTo(1.9, 5);

    const naiveAverage = (10 + 1) / 2;
    expect(kpis.errorRatePct).not.toBeCloseTo(naiveAverage, 5);
  });

  it('returns null instead of zero when there are no requests', () => {
    const dataset = cleanDataset([
      row({ requests: 0, errors: 0 }),
      row({ date: '2026-10-02', requests: 0, errors: 0 }),
    ]);

    const kpis = computeKpis(dataset.records, '2026-10-01', '2026-10-02');
    expect(kpis.errorRatePct).toBeNull();
    expect(kpis.totalRequests).toBe(0);
  });
});

describe('trend detection', () => {
  const meta: ServiceMeta[] = [{ id: 'search', displayName: 'search', aliases: [] }];

  it('flags a service whose error rate and latency deteriorate', () => {
    const records = seriesOfDays(14, (day) => ({
      errors: day < 7 ? 5 : 50,
      p95Ms: day < 7 ? 200 : 600,
    }));

    const { flagged } = detectDeterioration(records, meta, '2026-10-14', DEFAULT_THRESHOLDS);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].service).toBe('search');
    expect(flagged[0].signals.map((signal) => signal.kind)).toEqual(['error-rate', 'latency']);
    expect(flagged[0].score).toBeGreaterThan(0);
  });

  it('does not flag a stable service', () => {
    const records = seriesOfDays(14, () => ({ errors: 5, p95Ms: 200 }));

    const { flagged } = detectDeterioration(records, meta, '2026-10-14', DEFAULT_THRESHOLDS);
    expect(flagged).toHaveLength(0);
  });

  it('reports insufficient data instead of inventing a trend', () => {
    const records = seriesOfDays(9, () => ({ errors: 5, p95Ms: 200 }));

    const { flagged, insufficient } = detectDeterioration(records, meta, '2026-10-09', DEFAULT_THRESHOLDS);
    expect(flagged).toHaveLength(0);
    expect(insufficient).toHaveLength(1);
  });

  it('does not call an invalid-error week clean or flag new errors', () => {
    const records = seriesOfDays(14, (day) => ({
      errors: day < 7 ? null : 20,
      p95Ms: 200,
    }));

    const { flagged, insufficient } = detectDeterioration(
      records,
      meta,
      '2026-10-14',
      DEFAULT_THRESHOLDS,
    );
    expect(flagged).toHaveLength(0);
    expect(insufficient).toHaveLength(1);
    expect(insufficient[0].previous.errorCoverageDays).toBe(0);
    expect(insufficient[0].current.errorCoverageDays).toBe(7);
  });

  it('flags new errors after a clean week', () => {
    const records = seriesOfDays(14, (day) => ({
      errors: day < 7 ? 0 : 20,
      p95Ms: 200,
    }));

    const { flagged } = detectDeterioration(records, meta, '2026-10-14', DEFAULT_THRESHOLDS);
    expect(flagged[0].signals.some((signal) => signal.kind === 'new-errors')).toBe(true);
  });

  it('marks the service as deteriorating in summaries', () => {
    const records = seriesOfDays(14, (day) => ({
      errors: day < 7 ? 5 : 50,
      p95Ms: day < 7 ? 200 : 600,
    }));

    const { summaries } = computeServiceSummaries(
      records,
      meta,
      '2026-10-01',
      '2026-10-14',
      DEFAULT_THRESHOLDS,
    );
    expect(summaries[0].status).toBe('deteriorating');
    expect(summaries[0].trend.errorRateDeltaPp).toBeGreaterThan(0);
  });
});

describe('edge cases', () => {
  it('keeps request deltas available when error-count coverage is insufficient', () => {
    const records = seriesOfDays(14, (day) => ({
      errors: day >= 11 ? null : 10,
      costUsd: day < 7 ? 10 : 11,
    }));

    const deltas = computeKpiDeltas(records, '2026-10-01', '2026-10-14');

    expect(deltas.requests.sufficient).toBe(true);
    expect(deltas.requests.value).toBe(0);
    expect(deltas.requests.note).toBe('vs previous 7 days');
    expect(deltas.cost.sufficient).toBe(true);
    expect(deltas.errorRate.sufficient).toBe(false);
    expect(deltas.errorRate.value).toBeNull();
    expect(deltas.errorRate.note).toContain('Insufficient error data');
  });

  it('hides KPI deltas when the current comparison window has no observations', () => {
    const deltas = computeKpiDeltas(
      [record({ date: '2026-10-18', service: 'web-gateway' })],
      '2026-10-19',
      '2026-10-19',
    );

    expect(deltas.requests.sufficient).toBe(false);
    expect(deltas.requests.value).toBeNull();
    expect(deltas.requests.label).toBe('—');
    expect(deltas.cost.label).toBe('—');
    expect(deltas.errorRate.label).toBe('—');
  });

  it('leaves an error-rate chart gap when a day has invalid error counts', () => {
    const dataset = cleanDataset([
      row({ errors: -1 }),
      row({ date: '2026-10-02', errors: 5 }),
    ]);
    const series = computeSeries(dataset.records, '2026-10-01', '2026-10-02', 'search');

    expect(series[0].errorRatePct).toBeNull();
    expect(series[1].errorRatePct).toBe(0.5);
  });

  it('handles an empty dataset without throwing', () => {
    const dataset = cleanDataset([]);
    expect(dataset.records).toHaveLength(0);
    expect(dataset.quality.sourceRecords).toBe(0);

    const kpis = computeKpis(dataset.records, '2026-10-01', '2026-10-30');
    expect(kpis.totalRequests).toBe(0);
    expect(kpis.errorRatePct).toBeNull();
    expect(kpis.validCostUsd).toBe(0);
  });

  it('leaves calendar gaps as null points instead of zero', () => {
    const dataset = cleanDataset([
      row({ date: '2026-10-01' }),
      row({ date: '2026-10-03' }),
    ]);

    const series = computeSeries(dataset.records, '2026-10-01', '2026-10-03', null);
    expect(series).toHaveLength(3);
    expect(series[1].date).toBe('2026-10-02');
    expect(series[1].requests).toBe(0);
    expect(series[1].errorRatePct).toBeNull();
    expect(series[1].latencyMs).toBeNull();
  });
});
