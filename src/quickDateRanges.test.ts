import { describe, expect, it } from 'vitest';
import { getQuickDateRanges } from './quickDateRanges';

describe('getQuickDateRanges', () => {
  it('keeps All data as the only selected preset when it matches 30 days', () => {
    const ranges = getQuickDateRanges('2026-10-01', '2026-10-30');

    expect(ranges).toEqual([
      { label: '7 days', from: '2026-10-24', to: '2026-10-30' },
      { label: 'All data', from: '2026-10-01', to: '2026-10-30' },
    ]);
  });

  it('keeps all presets when their date windows differ', () => {
    const ranges = getQuickDateRanges('2026-09-01', '2026-10-30');

    expect(ranges.map((range) => range.label)).toEqual(['7 days', '30 days', 'All data']);
  });

  it('shows only All data when shorter presets clamp to the same window', () => {
    const ranges = getQuickDateRanges('2026-10-26', '2026-10-30');

    expect(ranges).toEqual([{ label: 'All data', from: '2026-10-26', to: '2026-10-30' }]);
  });
});
