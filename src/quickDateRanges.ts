export interface QuickDateRange {
  label: string;
  from: string;
  to: string;
}

function offsetDate(date: string, days: number): string {
  if (!date) return '';
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function getQuickDateRanges(minDate: string, maxDate: string): QuickDateRange[] {
  const ranges = [
    { label: '7 days', from: offsetDate(maxDate, -6), to: maxDate },
    { label: '30 days', from: offsetDate(maxDate, -29), to: maxDate },
    { label: 'All data', from: minDate, to: maxDate },
  ].map((range) => ({ ...range, from: range.from < minDate ? minDate : range.from }));

  // Keep the last label for duplicate windows so "All data" wins when it
  // covers the same dates as a length-based preset.
  return ranges.filter(
    (range, index) =>
      !ranges
        .slice(index + 1)
        .some((later) => later.from === range.from && later.to === range.to),
  );
}
