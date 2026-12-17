import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TrendPoint } from '../types';
import { formatNumber, formatShortDate } from '../format';

interface TrendChartProps {
  title: string;
  description: string;
  data: TrendPoint[];
  dataKey: 'errorRatePct' | 'latencyMs';
  color: string;
  unit: string;
  footnote: string;
}

export default function TrendChart({
  title,
  description,
  data,
  dataKey,
  color,
  unit,
  footnote,
}: TrendChartProps) {
  const values = data
    .map((point) => point[dataKey])
    .filter((value): value is number => value !== null);
  const min = values.length > 0 ? Math.min(...values) : null;
  const max = values.length > 0 ? Math.max(...values) : null;

  return (
    <figure className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{description}</p>
        </div>
        <p className="text-xs text-slate-500 tabular-nums">
          {min === null || max === null
            ? 'No data in range'
            : `Range ${min.toFixed(2)}–${max.toFixed(2)} ${unit}`}
        </p>
      </div>

      <div
        role="img"
        aria-label={`${title} chart. ${description} ${
          min === null || max === null
            ? 'No data in range.'
            : `Values range from ${min.toFixed(2)} to ${max.toFixed(2)} ${unit}.`
        }`}
        className="h-64 w-full"
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={formatShortDate}
              tick={{ fontSize: 11, fill: '#64748b' }}
              axisLine={{ stroke: '#cbd5e1' }}
              tickLine={false}
              minTickGap={28}
            />
            <YAxis
              width={52}
              tick={{ fontSize: 11, fill: '#64748b' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(value: number) => formatNumber(value)}
            />
            <Tooltip
              formatter={(value: unknown) => [
                typeof value === 'number' ? `${value.toFixed(2)} ${unit}` : String(value ?? '—'),
                title,
              ]}
              labelFormatter={(label) => formatShortDate(String(label))}
              contentStyle={{
                borderRadius: 8,
                border: '1px solid #e2e8f0',
                fontSize: 12,
                color: '#0f172a',
              }}
            />
            <Line
              type="monotone"
              dataKey={dataKey}
              stroke={color}
              strokeWidth={2}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
              activeDot={{ r: 3 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 rounded-md border border-slate-200 px-3 py-2 text-xs">
        <summary className="cursor-pointer font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
          View daily data ({data.length} days)
        </summary>
        <div className="mt-2 max-h-56 overflow-auto">
          <table className="w-full text-left">
            <caption className="sr-only">{title} daily values for the selected range</caption>
            <thead className="sticky top-0 bg-white text-slate-500">
              <tr>
                <th scope="col" className="py-1 pr-4 font-medium">Date</th>
                <th scope="col" className="py-1 text-right font-medium">{title}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.map((point) => {
                const value = point[dataKey];
                return (
                  <tr key={point.date}>
                    <th scope="row" className="py-1 pr-4 font-normal text-slate-700">
                      {formatShortDate(point.date)}
                    </th>
                    <td className="py-1 text-right tabular-nums text-slate-700">
                      {value === null ? 'No observation' : `${value.toFixed(2)} ${unit}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
      <figcaption className="mt-3 text-xs leading-5 text-slate-500">{footnote}</figcaption>
    </figure>
  );
}
