import React from 'react';

interface BarDatum {
  label: string;
  value: number;
  color?: string;
  secondaryValue?: number;
}

export const SimpleBarChart: React.FC<{
  data: BarDatum[];
  height?: number;
  valueSuffix?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
}> = ({ data, height = 190, valueSuffix = '', primaryLabel, secondaryLabel }) => {
  if (!data.length) {
    return <div className="text-xs text-slate-500 py-8 text-center">No chart data available.</div>;
  }
  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(d.value, d.secondaryValue ?? 0))
  );

  return (
    <div className="w-full">
      {(primaryLabel || secondaryLabel) && (
        <div className="flex items-center gap-4 mb-2 text-[11px] text-slate-400">
          {primaryLabel && (
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-500 inline-block" />
              {primaryLabel}
            </span>
          )}
          {secondaryLabel && (
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-violet-500 inline-block" />
              {secondaryLabel}
            </span>
          )}
        </div>
      )}
      <div className="flex items-end gap-2 w-full" style={{ height }}>
        {data.map((d, i) => {
          const h1 = Math.max(4, (d.value / maxVal) * (height - 38));
          const h2 =
            d.secondaryValue !== undefined
              ? Math.max(4, (d.secondaryValue / maxVal) * (height - 38))
              : null;
          return (
            <div key={i} className="flex-1 flex flex-col items-center min-w-0">
              <div className="flex items-end gap-1 w-full justify-center" style={{ height: height - 28 }}>
                <div className="flex flex-col items-center flex-1 max-w-[26px]">
                  <span className="text-[10px] text-slate-300 mb-1 truncate">
                    {Math.round(d.value)}
                    {valueSuffix}
                  </span>
                  <div
                    className="w-full rounded-t transition-all duration-300"
                    style={{
                      height: h1,
                      backgroundColor: d.color || '#3B82F6',
                    }}
                  />
                </div>
                {h2 !== null && (
                  <div className="flex flex-col items-center flex-1 max-w-[26px]">
                    <span className="text-[10px] text-violet-300 mb-1 truncate">
                      {Math.round(d.secondaryValue!)}
                      {valueSuffix}
                    </span>
                    <div
                      className="w-full rounded-t bg-violet-500 transition-all duration-300"
                      style={{ height: h2 }}
                    />
                  </div>
                )}
              </div>
              <span className="text-[10px] text-slate-400 mt-1.5 truncate w-full text-center" title={d.label}>
                {d.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const DonutChart: React.FC<{
  segments: { name: string; value: number; color: string }[];
  centerLabel?: string;
}> = ({ segments, centerLabel }) => {
  const total = segments.reduce((acc, s) => acc + s.value, 0);
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex items-center gap-5">
      <div className="relative w-32 h-32 shrink-0">
        <svg viewBox="0 0 130 130" className="w-full h-full -rotate-90">
          <circle cx="65" cy="65" r={radius} fill="none" stroke="#1E293B" strokeWidth="16" />
          {total > 0 &&
            segments.map((seg, idx) => {
              const frac = seg.value / total;
              const dash = frac * circumference;
              const el = (
                <circle
                  key={idx}
                  cx="65"
                  cy="65"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="16"
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += dash;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-lg font-bold text-white">{total}</span>
          {centerLabel && <span className="text-[10px] text-slate-400">{centerLabel}</span>}
        </div>
      </div>
      <div className="flex flex-col gap-1.5 min-w-0 flex-1">
        {segments.map((seg, i) => (
          <div key={i} className="flex items-center justify-between text-xs gap-2">
            <span className="flex items-center gap-2 text-slate-300 truncate">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
              <span className="truncate">{seg.name}</span>
            </span>
            <span className="font-semibold text-white">{seg.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const SparkLineChart: React.FC<{
  points: { label: string; value: number }[];
  color?: string;
  height?: number;
}> = ({ points, color = '#8B5CF6', height = 140 }) => {
  if (points.length < 2) {
    return <div className="text-xs text-slate-500 py-8 text-center">Need at least 2 points for trend line.</div>;
  }
  const w = 420;
  const h = height;
  const padX = 24;
  const padY = 20;
  const maxVal = Math.max(1, ...points.map((p) => p.value));
  const minVal = Math.min(0, ...points.map((p) => p.value));
  const range = Math.max(1, maxVal - minVal);

  const coords = points.map((p, idx) => {
    const x = padX + (idx / (points.length - 1)) * (w - padX * 2);
    const y = h - padY - ((p.value - minVal) / range) * (h - padY * 2);
    return { x, y, ...p };
  });

  const pathD = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h + 22}`} className="w-full overflow-visible">
      <line x1={padX} y1={h - padY} x2={w - padX} y2={h - padY} stroke="#263248" strokeWidth="1" />
      <path d={pathD} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {coords.map((c, i) => (
        <g key={i}>
          <circle cx={c.x} cy={c.y} r="4" fill={color} stroke="#0B1120" strokeWidth="1.5" />
          <text x={c.x} y={c.y - 8} textAnchor="middle" fill="#CBD5E1" fontSize="9">
            {c.value}
          </text>
          <text x={c.x} y={h + 8} textAnchor="middle" fill="#94A3B8" fontSize="9">
            {c.label}
          </text>
        </g>
      ))}
    </svg>
  );
};
