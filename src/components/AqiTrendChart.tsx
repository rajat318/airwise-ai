import { useMemo, useState } from 'react';
import type { HourlyAqiPoint } from '../types.ts';
import { formatHourLabel } from '../utils/airQualityHelpers.ts';

interface AqiTrendChartProps {
  points: HourlyAqiPoint[];
}

export function AqiTrendChart({ points }: AqiTrendChartProps) {
  const [metric, setMetric] = useState<'usAqi' | 'pm25'>('pm25');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const width = 680;
  const height = 210;
  const padLeft = 44;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 32;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const chartGeometry = useMemo(() => {
    const validPoints = points.filter((p) =>
      metric === 'usAqi' ? p.usAqi !== null : p.pm25 !== null
    );
    if (points.length === 0 || validPoints.length === 0) {
      return null;
    }

    const values = points.map((p) => (metric === 'usAqi' ? p.usAqi ?? 0 : p.pm25 ?? 0));
    const maxVal = Math.max(...values, metric === 'pm25' ? 35 : 100);
    const minVal = 0;

    const coords = points.map((p, idx) => {
      const val = metric === 'usAqi' ? p.usAqi ?? 0 : p.pm25 ?? 0;
      const x = padLeft + (points.length > 1 ? (idx / (points.length - 1)) * chartW : chartW / 2);
      const y = padTop + chartH - ((val - minVal) / (maxVal - minVal || 1)) * chartH;
      return { x, y, val, point: p };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + chartH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + chartH).toFixed(1)} Z`;

    const yTicks = [0, Math.round(maxVal / 2), Math.round(maxVal)];
    const guidelineValue = metric === 'pm25' ? 15 : 100;
    const guidelineY =
      guidelineValue <= maxVal
        ? padTop + chartH - ((guidelineValue - minVal) / (maxVal - minVal || 1)) * chartH
        : null;

    return { maxVal, minVal, coords, linePath, areaPath, yTicks, guidelineY };
  }, [points, metric, chartW, chartH]);

  if (!chartGeometry) {
    return (
      <div className="rounded-xl border border-[#dce4df] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
          <h3 className="text-base font-semibold text-[#111c17]">Past 24-Hour Modeled Trend</h3>
        </div>
        <p className="text-sm text-slate-600">
          Hourly historical series is not available for manual entries or locations without modeled history.
        </p>
      </div>
    );
  }

  const { maxVal, minVal, coords, linePath, areaPath, yTicks, guidelineY } = chartGeometry;
  const safeIndex =
    activeIndex !== null && activeIndex >= 0 && activeIndex < coords.length
      ? activeIndex
      : coords.length - 1;
  const selected = coords[safeIndex];

  return (
    <section
      aria-label="Past 24-Hour Modeled Air Quality Trend"
      className="rounded-xl border border-[#dce4df] bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div>
          <h3 className="text-base font-semibold text-[#111c17]">Past 24-Hour Modeled Trajectory</h3>
          <p className="text-xs text-slate-600 mt-0.5">
            {metric === 'pm25'
              ? 'Historical hourly modeled PM2.5 (µg/m³) up to the current hour · dashed line = WHO 2021 24h mean reference (15 µg/m³)'
              : 'Historical hourly modeled US AQI up to the current hour · dashed line = US EPA Sensitive threshold (100 AQI)'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Chart metric selector"
            className="inline-flex items-center p-1 rounded-lg bg-[#f1f5f3] border border-[#dce4df]"
          >
            <button
              type="button"
              onClick={() => setMetric('pm25')}
              aria-pressed={metric === 'pm25'}
              className={`min-h-[44px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                metric === 'pm25'
                  ? 'bg-white text-[#143D2B] shadow-xs'
                  : 'text-slate-600 hover:text-[#111c17]'
              }`}
            >
              PM2.5 (µg/m³)
            </button>
            <button
              type="button"
              onClick={() => setMetric('usAqi')}
              aria-pressed={metric === 'usAqi'}
              className={`min-h-[44px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                metric === 'usAqi'
                  ? 'bg-white text-[#143D2B] shadow-xs'
                  : 'text-slate-600 hover:text-[#111c17]'
              }`}
            >
              US AQI
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowTable((prev) => !prev)}
            aria-pressed={showTable}
            className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium text-[#2E5E7A] bg-[#EFF5F8] hover:bg-[#e3eef4] rounded-lg whitespace-nowrap shrink-0 transition-colors"
          >
            {showTable ? 'Show Chart' : 'Data Table'}
          </button>
        </div>
      </div>

      {showTable ? (
        <div className="overflow-x-auto max-h-60 border border-[#dce4df] rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f6f8f7] text-slate-600 border-b border-[#dce4df]">
              <tr>
                <th scope="col" className="py-2.5 px-3 font-medium">Local Time</th>
                <th scope="col" className="py-2.5 px-3 font-medium text-right">US AQI</th>
                <th scope="col" className="py-2.5 px-3 font-medium text-right">PM2.5 (µg/m³)</th>
                <th scope="col" className="py-2.5 px-3 font-medium text-right">PM10 (µg/m³)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef2f0] font-mono tabular-nums">
              {points.map((pt, idx) => (
                <tr key={`${idx}-${pt.time}`} className="hover:bg-[#f6f8f7]">
                  <td className="py-2 px-3 text-slate-700">{formatHourLabel(pt.time)}</td>
                  <td className="py-2 px-3 text-right text-[#111c17]">{pt.usAqi ?? '—'}</td>
                  <td className="py-2 px-3 text-right text-[#111c17]">{pt.pm25 ?? '—'}</td>
                  <td className="py-2 px-3 text-right text-[#111c17]">{pt.pm10 ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div>
          <div
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 mb-2"
          >
            <span>
              Selected hour:{' '}
              <strong className="font-mono tabular-nums text-[#111c17]">
                {formatHourLabel(selected.point.time)}
              </strong>{' '}
              <span className="hidden sm:inline text-slate-600">(Use arrow keys on chart)</span>
            </span>
            <span className="font-mono tabular-nums text-[#143D2B] font-medium">
              {selected.val} {metric === 'pm25' ? 'µg/m³' : 'US AQI'}
            </span>
          </div>

          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            tabIndex={0}
            aria-label={`24-hour ${metric === 'pm25' ? 'PM2.5' : 'US AQI'} line chart. Current selected hour ${formatHourLabel(selected.point.time)} is ${selected.val}. Use Left and Right arrow keys to inspect hours.`}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setActiveIndex((prev) => Math.max(0, (prev ?? coords.length - 1) - 1));
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                setActiveIndex((prev) => Math.min(coords.length - 1, (prev ?? coords.length - 1) + 1));
              } else if (e.key === 'Home') {
                e.preventDefault();
                setActiveIndex(0);
              } else if (e.key === 'End') {
                e.preventDefault();
                setActiveIndex(coords.length - 1);
              }
            }}
            className="w-full h-auto overflow-visible rounded-lg"
          >
            <defs>
              <linearGradient id="airwiseAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#143D2B" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#143D2B" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {yTicks.map((tick) => {
              const y = padTop + chartH - ((tick - minVal) / (maxVal - minVal || 1)) * chartH;
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#e5ece8"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-600 text-[11.5px] font-mono"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {guidelineY !== null && (
              <g>
                <line
                  x1={padLeft}
                  y1={guidelineY}
                  x2={width - padRight}
                  y2={guidelineY}
                  stroke="#2E5E7A"
                  strokeWidth="1.25"
                  strokeDasharray="4 4"
                />
                <text
                  x={width - padRight}
                  y={guidelineY - 5}
                  textAnchor="end"
                  className="fill-[#2E5E7A] text-[11px] font-medium"
                >
                  {metric === 'pm25' ? 'WHO 24h (15)' : 'Sensitive (100)'}
                </text>
              </g>
            )}

            <path d={areaPath} fill="url(#airwiseAreaFill)" />
            <path d={linePath} fill="none" stroke="#143D2B" strokeWidth="2.25" strokeLinejoin="round" />

            {coords.map((c, idx) => {
              const isSelected = safeIndex === idx;
              return (
                <g key={`${idx}-${c.point.time}`}>
                  {isSelected && (
                    <line
                      x1={c.x}
                      y1={padTop}
                      x2={c.x}
                      y2={padTop + chartH}
                      stroke="#143D2B"
                      strokeOpacity="0.3"
                      strokeWidth="1.25"
                      strokeDasharray="2 2"
                    />
                  )}
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isSelected ? 5 : 2.5}
                    fill={isSelected ? '#143D2B' : '#2E5E7A'}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                  <rect
                    x={c.x - chartW / (coords.length * 2)}
                    y={padTop}
                    width={chartW / coords.length}
                    height={chartH}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => setActiveIndex(idx)}
                  />
                </g>
              );
            })}

            {coords
              .map((c, idx) => ({ c, idx }))
              .filter(({ idx }) => idx % 4 === 0 || idx === coords.length - 1)
              .map(({ c, idx }) => (
                <text
                  key={`x-${idx}-${c.point.time}`}
                  x={c.x}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-slate-600 text-[11.5px] font-mono"
                >
                  {formatHourLabel(c.point.time)}
                </text>
              ))}
          </svg>
        </div>
      )}
    </section>
  );
}
