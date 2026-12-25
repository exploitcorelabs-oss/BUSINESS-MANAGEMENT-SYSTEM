import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n/I18nProvider';
import { compactNumber } from '../lib/format';

export interface Series {
  name: string;
  color: string;
  values: number[];
}

/** Round axis steps that cover the data and always include zero. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  if (low === high) return [0, 1];
  const raw = (high - low) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const ticks = [];
  for (let v = Math.floor(low / step) * step; v < high + step * 0.999; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useLayoutEffect(() => {
    const el = ref.current!;
    setWidth(el.clientWidth);
    const o = new ResizeObserver(() => setWidth(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <div className="legend">
      {series.map((s) => (
        <span key={s.name}>
          <i style={{ background: s.color }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

/** Lines or grouped columns over the same labels, on one axis, with a value readout on hover, touch and arrow keys. */
export function TimeChart({
  kind = 'line',
  labels,
  tipLabels,
  series,
  format,
  height = 240,
  label,
}: {
  kind?: 'line' | 'bar';
  labels: string[];
  tipLabels?: string[];
  series: Series[];
  format: (n: number) => string;
  height?: number;
  label: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const clip = useId();
  useEffect(() => setHover(null), [labels.length]);
  const n = labels.length;
  const all = series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(...all, 0), Math.max(...all, 0));
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const left = 44;
  const right = 10;
  const top = 8;
  const bottom = 24;
  const w = Math.max(width - left - right, 10);
  const h = height - top - bottom;
  const band = w / Math.max(n, 1);
  const x = (i: number) => (kind === 'bar' || n === 1 ? left + band * (i + 0.5) : left + (w * i) / (n - 1));
  const y = (v: number) => top + h - ((v - low) / (high - low)) * h;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 72))));
  const barWidth = Math.min(24, Math.max(2, (band * 0.7 - 2 * (series.length - 1)) / series.length));

  const pick = (clientX: number) => {
    const px = clientX - ref.current!.getBoundingClientRect().left;
    const i = kind === 'bar' || n === 1 ? Math.floor((px - left) / band) : Math.round(((px - left) / w) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };

  return (
    <div
      className="chart"
      ref={ref}
      role="img"
      aria-label={label}
      tabIndex={0}
      onPointerMove={(e) => pick(e.clientX)}
      onPointerDown={(e) => pick(e.clientX)}
      onPointerLeave={() => setHover(null)}
      onBlur={() => setHover(null)}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (d) (e.preventDefault(), setHover((x) => Math.min(n - 1, Math.max(0, (x ?? (d > 0 ? -1 : n)) + d))));
      }}
    >
      <svg height={height} viewBox={`0 0 ${width} ${height}`}>
        <clipPath id={clip}>
          <rect x={left - 4} y={0} width={w + 8} height={height} />
        </clipPath>
        {ticks.map((v) => (
          <g key={v}>
            <line className={v === 0 ? 'axis-line' : 'grid-line'} x1={left} x2={left + w} y1={y(v)} y2={y(v)} />
            <text x={left - 8} y={y(v) + 4} textAnchor="end">
              {compactNumber(v)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % every === 0 ? (
            <text key={i} x={x(i)} y={height - 6} textAnchor={kind === 'line' && i === 0 && n > 1 ? 'start' : kind === 'line' && i === n - 1 && n > 1 ? 'end' : 'middle'}>
              {l}
            </text>
          ) : null,
        )}
        {hover !== null && (kind === 'bar' ? <rect x={left + band * hover} y={top} width={band} height={h} fill="#f0f3f3" /> : <line className="cross" x1={x(hover)} x2={x(hover)} y1={top} y2={top + h} />)}
        <g clipPath={`url(#${clip})`}>
          {series.map((s, si) =>
            kind === 'bar' ? (
              <g key={s.name} fill={s.color}>
                {s.values.map((v, i) => {
                  if (!v) return null;
                  const bx = x(i) - (series.length * barWidth + (series.length - 1) * 2) / 2 + si * (barWidth + 2);
                  const y0 = y(0);
                  const y1 = y(v);
                  const r = Math.min(3, barWidth / 2, Math.abs(y1 - y0));
                  const d = v > 0 ? 1 : -1; // rounded only at the end that carries the value
                  return <path key={i} d={`M${bx} ${y0}V${y1 + d * r}Q${bx} ${y1} ${bx + r} ${y1}H${bx + barWidth - r}Q${bx + barWidth} ${y1} ${bx + barWidth} ${y1 + d * r}V${y0}Z`} />;
                })}
              </g>
            ) : (
              <g key={s.name}>
                <polyline points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                {n === 1 && <circle cx={x(0)} cy={y(s.values[0])} r="4" fill={s.color} />}
                {hover !== null && s.values[hover] !== undefined && <circle cx={x(hover)} cy={y(s.values[hover])} r="4.5" fill={s.color} stroke="#fff" strokeWidth="2" />}
              </g>
            ),
          )}
        </g>
      </svg>
      {hover !== null && (
        <div className="tip" style={x(hover) > width / 2 ? { right: width - x(hover) + 12, top } : { left: x(hover) + 12, top }}>
          <div className="muted">{(tipLabels ?? labels)[hover]}</div>
          {series.map((s) => (
            <div key={s.name}>
              <span>
                <i style={{ background: s.color }} />
                {s.name}
              </span>
              <strong>{format(s.values[hover] ?? 0)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Ranked horizontal bars with every value written out. */
export function BarList({ rows, format, empty }: { rows: { key: string | number; name: ReactNode; value: number; note?: string }[]; format: (n: number) => string; empty?: string }) {
  const t = useT();
  if (rows.length === 0) return <p className="muted">{empty ?? t('No data for this period.')}</p>;
  const max = Math.max(...rows.map((r) => r.value), 0.01);
  return (
    <div className="bars">
      {rows.map((r) => (
        <div className="bars-row" key={r.key} title={r.note}>
          <span>{r.name}</span>
          <strong className="strong">{format(r.value)}</strong>
          <span className="bars-track">
            <i style={{ width: `${(Math.max(r.value, 0) / max) * 100}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}
