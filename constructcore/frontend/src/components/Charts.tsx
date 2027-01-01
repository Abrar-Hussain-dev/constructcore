export interface Slice { label: string; value: number; color: string }

// Donut chart drawn with SVG. The legend repeats the numbers as text, so colour is never the only signal.
export function Donut({ slices, center, caption }: { slices: Slice[]; center?: string; caption?: string }) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const r = 52, c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="donut">
      <svg viewBox="0 0 140 140" width="140" height="140" role="img" aria-label={slices.map((s) => `${s.label}: ${s.value}`).join(", ") || "No data"}>
        <circle cx="70" cy="70" r={r} fill="none" stroke="#e5ebe8" strokeWidth="16" />
        {total > 0 && slices.filter((s) => s.value > 0).map((s) => {
          const len = (s.value / total) * c;
          const el = <circle key={s.label} cx="70" cy="70" r={r} fill="none" stroke={s.color} strokeWidth="16" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 70 70)" />;
          offset += len;
          return el;
        })}
        <text x="70" y="68" textAnchor="middle" fontSize="26" fontWeight="800" fill="#0f2a33">{center ?? total}</text>
        {caption && <text x="70" y="88" textAnchor="middle" fontSize="11" fill="#586972">{caption}</text>}
      </svg>
      <ul className="legend">
        {slices.map((s) => <li key={s.label}><span className="sw" style={{ background: s.color }} aria-hidden="true" />{s.label}<strong>{s.value}</strong></li>)}
      </ul>
    </div>
  );
}

// Horizontal bars with a label, a value and (optionally) a marker for a target.
export function BarList({ rows, format = (n: number) => String(n) }: { rows: { label: string; value: number; max?: number; color?: string; note?: string }[]; format?: (n: number) => string }) {
  const top = Math.max(...rows.map((r) => r.max ?? r.value), 1);
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="bar-head"><span>{r.label}</span><strong>{format(r.value)}{r.note ? <small> {r.note}</small> : null}</strong></div>
          <div className="bar-track" role="img" aria-label={`${r.label}: ${format(r.value)}`}><div className="bar-fill" style={{ width: `${Math.min(100, (r.value / top) * 100)}%`, background: r.color ?? "var(--teal)" }} />
            {r.max != null && r.max > 0 && <div className="bar-mark" style={{ left: `${Math.min(100, (r.max / top) * 100)}%` }} title="Budget" />}</div>
        </li>
      ))}
      {rows.length === 0 && <li className="muted">No data yet.</li>}
    </ul>
  );
}

// Simple line chart (SVG) for a short series, such as market rates over time.
export function LineChart({ points, format = (n: number) => String(n), color = "#0e7490" }: { points: { x: string; y: number }[]; format?: (n: number) => string; color?: string }) {
  if (points.length < 2) return <p className="muted" style={{ margin: 0 }}>At least two records are needed to draw a trend.</p>;
  const W = 520, H = 170, P = { l: 56, r: 12, t: 12, b: 28 };
  const ys = points.map((p) => p.y), lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const px = (i: number) => P.l + (i * (W - P.l - P.r)) / (points.length - 1);
  const py = (y: number) => P.t + (1 - (y - lo) / span) * (H - P.t - P.b);
  const d = points.map((p, i) => `${i ? "L" : "M"}${px(i).toFixed(1)},${py(p.y).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Trend from ${format(points[0].y)} to ${format(points[points.length - 1].y)}`} style={{ maxWidth: 560 }}>
      {[0, 0.5, 1].map((t) => { const y = P.t + t * (H - P.t - P.b); return <g key={t}><line x1={P.l} x2={W - P.r} y1={y} y2={y} stroke="#e2e8e4" /><text x={P.l - 6} y={y + 4} textAnchor="end" fontSize="11" fill="#586972">{format(hi - t * span)}</text></g>; })}
      <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((p, i) => <circle key={i} cx={px(i)} cy={py(p.y)} r="3.5" fill="#fff" stroke={color} strokeWidth="2"><title>{`${p.x}: ${format(p.y)}`}</title></circle>)}
      <text x={P.l} y={H - 8} fontSize="11" fill="#586972">{points[0].x}</text><text x={W - P.r} y={H - 8} textAnchor="end" fontSize="11" fill="#586972">{points[points.length - 1].x}</text>
    </svg>
  );
}
