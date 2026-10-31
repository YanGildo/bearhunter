// Mesa de Simulação → gráfico de linha em SVG (patrimônio e preço da posição), sem biblioteca.
import { hhmm } from './deskFormat';

export function LineChart({
  points,
  height = 190,
  lines = [],
  markers = [],
  fmt = (v: number) => v.toFixed(2),
  color = 'hsl(var(--primary))',
}: {
  points: { t: number; v: number }[];
  height?: number;
  lines?: { v: number; label: string; color: string; dash?: boolean }[];
  markers?: { t: number; v: number; good: boolean }[];
  fmt?: (v: number) => string;
  color?: string;
}) {
  const W = 600;
  const H = height;
  const pad = { l: 4, r: 64, t: 10, b: 18 };
  if (points.length < 2) return <div className="grid place-items-center text-[11.5px] text-dim" style={{ height }}>Ainda sem dados suficientes para o gráfico.</div>;
  const ts = points.map((p) => p.t);
  const vs = [...points.map((p) => p.v), ...lines.map((l) => l.v)];
  const t0 = Math.min(...ts);
  const t1 = Math.max(...ts);
  let lo = Math.min(...vs);
  let hi = Math.max(...vs);
  if (hi - lo < 1e-12) {
    hi += Math.abs(hi) * 0.01 || 1;
    lo -= Math.abs(lo) * 0.01 || 1;
  }
  const padV = (hi - lo) * 0.08;
  lo -= padV;
  hi += padV;
  const x = (t: number) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const area = `${d} L${x(t1).toFixed(1)},${H - pad.b} L${x(t0).toFixed(1)},${H - pad.b} Z`;
  const last = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} preserveAspectRatio="none">
      <defs>
        <linearGradient id="deskfill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1={pad.l} x2={W - pad.r} y1={pad.t + f * (H - pad.t - pad.b)} y2={pad.t + f * (H - pad.t - pad.b)} stroke="hsl(var(--line))" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      ))}
      <path d={area} fill="url(#deskfill)" />
      <path d={d} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {lines.map((l) => (
        <g key={l.label}>
          <line x1={pad.l} x2={W - pad.r} y1={y(l.v)} y2={y(l.v)} stroke={l.color} strokeWidth="1.2" strokeDasharray={l.dash ? '5 4' : undefined} vectorEffect="non-scaling-stroke" />
          <text x={W - pad.r + 4} y={y(l.v) + 3} fontSize="10" fill={l.color} className="num">
            {l.label}
          </text>
        </g>
      ))}
      {markers.map((m, i) => (
        <circle key={i} cx={x(m.t)} cy={y(m.v)} r="4" fill={m.good ? 'hsl(var(--up))' : 'hsl(var(--down))'} stroke="hsl(var(--bg))" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      ))}
      <circle cx={x(last.t)} cy={y(last.v)} r="3.5" fill={color} />
      <text x={W - pad.r + 4} y={y(last.v) + 3} fontSize="10.5" fontWeight="700" fill="hsl(var(--fg))" className="num">
        {fmt(last.v)}
      </text>
      <text x={pad.l} y={H - 4} fontSize="9.5" fill="hsl(var(--dim))" className="num">
        {hhmm(t0)}
      </text>
      <text x={W - pad.r} y={H - 4} fontSize="9.5" fill="hsl(var(--dim))" textAnchor="end" className="num">
        {hhmm(t1)}
      </text>
    </svg>
  );
}

// ---------- blocos ----------
