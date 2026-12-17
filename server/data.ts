import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CleanRecord,
  DateGap,
  QualityReport,
  RecordFlag,
  ServiceMeta,
  UnresolvedReason,
} from '../src/types';

export interface RawUsageRecord {
  date: unknown;
  service: unknown;
  region: unknown;
  requests: unknown;
  errors: unknown;
  p95_ms: unknown;
  cost_usd: unknown;
  [key: string]: unknown;
}

export interface UnresolvedRecord {
  date: string;
  service: string;
  requests: number | null;
  errors: number | null;
  p95Ms: number | null;
  costUsd: number | null;
  reason: UnresolvedReason;
  detail: string;
}

export interface Dataset {
  records: CleanRecord[];
  unresolved: UnresolvedRecord[];
  services: ServiceMeta[];
  quality: QualityReport;
  minDate: string;
  maxDate: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === value;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

function canonicalKey(service: string): string {
  return service.trim().toLowerCase().replace(/\s+/g, ' ');
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

interface ParsedRow {
  index: number;
  raw: RawUsageRecord;
  date: string;
  service: string;
  region: string | null;
  requests: number | null;
  errors: number | null;
  requestsValid: boolean;
  errorsValid: boolean;
  p95Ms: number | null;
  costUsd: number | null;
  flags: RecordFlag[];
  malformedReason: string | null;
}

/**
 * Validates one raw row. Numeric values that are absent or non-numeric stay
 * `null`; they are never coerced to zero.
 */
function parseRow(value: unknown, index: number): ParsedRow {
  const isObjectRecord = value !== null && typeof value === 'object' && !Array.isArray(value);
  const raw = (isObjectRecord ? value : {}) as RawUsageRecord;
  const flags: RecordFlag[] = [];
  const date = asNonEmptyString(raw.date);
  const service = asNonEmptyString(raw.service);

  let malformedReason: string | null = isObjectRecord ? null : `Row ${index + 1}: value must be a JSON object`;
  if (malformedReason === null && (!date || !isValidIsoDate(date))) {
    malformedReason = `Row ${index + 1}: missing or invalid date`;
  } else if (malformedReason === null && !service) {
    malformedReason = `Row ${index + 1}: missing service name`;
  }

  const requests = asFiniteNumber(raw.requests);
  const errors = asFiniteNumber(raw.errors);
  const p95Ms = asFiniteNumber(raw.p95_ms);
  const costUsd = asFiniteNumber(raw.cost_usd);

  const requestsValid =
    requests !== null && requests >= 0 && Number.isInteger(requests);
  const errorsValid =
    errors !== null &&
    errors >= 0 &&
    Number.isInteger(errors) &&
    (requestsValid ? errors <= requests : true);

  if (!requestsValid || !errorsValid) {
    flags.push('invalid-numeric');
  }
  if (raw.p95_ms === null || raw.p95_ms === undefined) {
    flags.push('missing-latency');
  } else if (p95Ms === null || p95Ms < 0) {
    flags.push('invalid-numeric');
  }
  if (costUsd === null) {
    flags.push('invalid-numeric');
  } else if (costUsd < 0) {
    flags.push('negative-cost');
  }

  return {
    index,
    raw,
    date: date ?? '',
    service: service ?? '',
    region: asNonEmptyString(raw.region),
    requests,
    errors,
    requestsValid,
    errorsValid,
    p95Ms,
    costUsd,
    flags,
    malformedReason,
  };
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

/**
 * Removes exact duplicates (every field value identical, regardless of key order).
 * Returns the deduplicated rows and how many were dropped.
 */
export function removeExactDuplicates(rows: ParsedRow[]): { rows: ParsedRow[]; removed: number } {
  const seen = new Set<string>();
  const kept: ParsedRow[] = [];
  let removed = 0;
  for (const row of rows) {
    const key = stableStringify(row.raw);
    if (seen.has(key)) {
      removed += 1;
      continue;
    }
    seen.add(key);
    kept.push(row);
  }
  return { rows: kept, removed };
}

/**
 * Resolves service identity without ever guessing.
 *
 * Canonical spelling = the most frequent raw spelling for a normalized key.
 * Any row whose spelling differs from that canonical form is quarantined as
 * "unresolved-identity": merging it would silently reassign traffic. This is
 * deliberately conservative. See README "Data-quality decisions".
 */
export function resolveIdentities(rows: ParsedRow[]): {
  resolved: ParsedRow[];
  unresolved: UnresolvedRecord[];
} {
  const counts = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const key = canonicalKey(row.service);
    if (!counts.has(key)) counts.set(key, new Map());
    const spellings = counts.get(key)!;
    spellings.set(row.service, (spellings.get(row.service) ?? 0) + 1);
  }

  const canonical = new Map<string, string>();
  const firstIndex = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const key = canonicalKey(row.service);
    if (!firstIndex.has(key)) firstIndex.set(key, new Map());
    const seen = firstIndex.get(key)!;
    if (!seen.has(row.service)) seen.set(row.service, row.index);
  }
  for (const [key, spellings] of counts) {
    const seen = firstIndex.get(key)!;
    const best = [...spellings.entries()].sort(
      (a, b) =>
        b[1] - a[1] || (seen.get(a[0]) ?? 0) - (seen.get(b[0]) ?? 0),
    )[0][0];
    canonical.set(key, best);
  }

  const resolved: ParsedRow[] = [];
  const unresolved: UnresolvedRecord[] = [];

  for (const row of rows) {
    const key = canonicalKey(row.service);
    const expected = canonical.get(key)!;
    if (row.service !== expected) {
      unresolved.push({
        date: row.date,
        service: row.service,
        requests: row.requests,
        errors: row.errors,
        p95Ms: row.p95Ms,
        costUsd: row.costUsd,
        reason: 'unresolved-identity',
        detail: `Name variant of "${expected}" (differs by spelling/case); not merged automatically.`,
      });
      continue;
    }
    resolved.push(row);
  }

  return { resolved, unresolved };
}

/**
 * Flags rows that share a date and a canonical service but disagree on values.
 * Both sides are quarantined: picking a winner would fabricate data.
 */
export function quarantineConflicts(rows: ParsedRow[]): {
  resolved: ParsedRow[];
  unresolved: UnresolvedRecord[];
} {
  const groups = new Map<string, ParsedRow[]>();
  for (const row of rows) {
    const key = `${row.date}|${canonicalKey(row.service)}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  const resolved: ParsedRow[] = [];
  const unresolved: UnresolvedRecord[] = [];

  for (const group of groups.values()) {
    const distinct = new Set(group.map((row) => stableStringify(row.raw)));
    if (group.length > 1 && distinct.size > 1) {
      for (const row of group) {
        unresolved.push({
          date: row.date,
          service: row.service,
          requests: row.requests,
          errors: row.errors,
          p95Ms: row.p95Ms,
          costUsd: row.costUsd,
          reason: 'conflicting',
          detail: `Conflicting values for the same service on ${row.date}.`,
        });
      }
      continue;
    }
    resolved.push(...group);
  }

  return { resolved, unresolved };
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function calendarDates(from: string, to: string): string[] {
  const dates: string[] = [];
  let cursor = from;
  while (cursor <= to) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

/**
 * Pure transformation: raw JSON rows -> validated dataset + quality report.
 * Exported so the cleaning rules are unit-testable without touching the file
 * system.
 */
export function cleanDataset(rawRows: unknown[]): Dataset {
  const parsed = rawRows.map(parseRow);
  const malformed = parsed.filter((row) => row.malformedReason !== null);
  const structurallyValid = parsed.filter((row) => row.malformedReason === null);

  const { rows: deduped, removed: exactDuplicatesRemoved } = removeExactDuplicates(structurallyValid);
  const { resolved: identityResolved, unresolved: identityUnresolved } = resolveIdentities(deduped);
  const { resolved: finalRows, unresolved: conflictUnresolved } = quarantineConflicts(identityResolved);

  const unresolved: UnresolvedRecord[] = [
    ...malformed.map((row) => ({
      date: row.date,
      service: row.service,
      requests: row.requests,
      errors: row.errors,
      p95Ms: row.p95Ms,
      costUsd: row.costUsd,
      reason: 'malformed' as UnresolvedReason,
      detail: row.malformedReason!,
    })),
    ...identityUnresolved,
    ...conflictUnresolved,
  ];

  const records: CleanRecord[] = finalRows
    .map((row) => ({
      date: row.date,
      service: canonicalKey(row.service),
      displayName: row.service,
      region: row.region,
      requests: row.requestsValid ? row.requests : null,
      errors: row.errorsValid ? row.errors : null,
      p95Ms: row.p95Ms !== null && row.p95Ms >= 0 ? row.p95Ms : null,
      costUsd: row.costUsd,
      flags: row.flags,
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));

  const dates = [...new Set(records.map((record) => record.date))].sort();
  const minDate = dates[0] ?? '';
  const maxDate = dates[dates.length - 1] ?? '';
  const expectedDates = minDate && maxDate ? calendarDates(minDate, maxDate) : [];
  const observedDates = dates.length;

  const byService = new Map<string, CleanRecord[]>();
  for (const record of records) {
    const group = byService.get(record.service);
    if (group) group.push(record);
    else byService.set(record.service, [record]);
  }

  const dateGaps: DateGap[] = [];
  for (const [service, group] of byService) {
    const seen = new Set(group.map((record) => record.date));
    const missing = expectedDates.filter((date) => !seen.has(date));
    if (missing.length > 0) {
      dateGaps.push({ service, displayName: group[0].displayName, missingDates: missing });
    }
  }

  const services: ServiceMeta[] = [...byService.entries()]
    .map(([id, group]) => ({
      id,
      displayName: group[0].displayName,
      aliases: [
        ...new Set(
          parsed
            .filter((row) => canonicalKey(row.service) === id && row.service !== group[0].displayName)
            .map((row) => row.service),
        ),
      ],
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  const unresolvedRequests = unresolved.reduce((sum, row) => sum + (row.requests ?? 0), 0);
  const unresolvedErrors = unresolved.reduce((sum, row) => sum + (row.errors ?? 0), 0);
  const unresolvedCost = unresolved.reduce((sum, row) => sum + (row.costUsd ?? 0), 0);

  const quality: QualityReport = {
    sourceRecords: rawRows.length,
    exactDuplicatesRemoved,
    malformedRecords: malformed.length,
    invalidNumericRecords: records.filter((record) => record.flags.includes('invalid-numeric')).length,
    recordsUsed: records.length,
    unresolvedRecords: unresolved.length,
    unresolvedRequests,
    unresolvedErrors,
    unresolvedCostUsd: roundMoney(unresolvedCost),
    missingLatencyRecords: finalRows.filter(
      (row) => row.raw.p95_ms === null || row.raw.p95_ms === undefined,
    ).length,
    negativeCostRecords: records.filter((record) => record.flags.includes('negative-cost')).length,
    negativeCostExcludedUsd: roundMoney(
      records
        .filter((record) => record.costUsd !== null && record.costUsd < 0)
        .reduce((sum, record) => sum + Math.abs(record.costUsd!), 0),
    ),
    conflictingRecords: unresolved.filter((row) => row.reason === 'conflicting').length,
    observedDates,
    expectedDates: expectedDates.length,
    dateGaps,
    servicesDetected: services.length,
  };

  return { records, unresolved, services, quality, minDate, maxDate };
}

const DEFAULT_DATA_FILE = path.resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../data/service-usage.json',
);

export function loadDataFile(filePath = process.env.DATA_FILE ?? DEFAULT_DATA_FILE): Dataset {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error(`Dataset at ${filePath} is not a JSON array.`);
  }
  return cleanDataset(parsed);
}
