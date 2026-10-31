import { useMemo, useState } from 'react';
import { Download, FlaskConical, Pause, Play, RotateCcw, Settings2, ShieldAlert, X } from 'lucide-react';
import { useStore } from '@/state/store';
import { useUi } from '@/state/ui';
import { deskRunner } from '@/desk/runner';
import { DEFAULT_DESK_CONFIG } from '@/desk/defaults';
import { calibration, deskStats, entrySize, positionLevels, roundTripCostPct } from '@/desk/engine';
import type { DeskConfig, ExitReason, StageId, Trade } from '@/desk/types';
import { gmgnUrl } from '@/lib/links';
import { cn } from '@/lib/cn';
import { Modal, Switch, toast, useNow } from '@/ui/primitives';
import { TokenLogo } from '@/ui/TokenLogo';

// ---------- formatação ----------
const money = (v: number | null | undefined, sign = false) => {
  if (v == null || !Number.isFinite(v)) return '—';
  const s = `$${Math.abs(v).toFixed(2)}`;
  return sign ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${s}` : v < 0 ? `−${s}` : s;
};
const pctS = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`);
const hhmm = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const price = (p: number) => (p >= 1 ? p.toFixed(4) : p.toPrecision(4));
const tone = (v: number | null | undefined) => (v == null ? 'text-muted' : v > 0 ? 'text-up' : v < 0 ? 'text-down' : 'text-muted');
const EXIT_LABEL: Record<ExitReason, string> = { stop: 'stop', trailing: 'trailing', volume: 'volume morreu', tempo: 'tempo máximo', sem_dados: 'sem dados', manual: 'manual' };
const STAGES: { k: StageId; l: string; d: string }[] = [
  { k: 'gratis', l: '1 · Corte grátis', d: 'idade, MC, liquidez, volume' },
  { k: 'trades', l: '2 · Trades', d: 'poucos trades, só compras' },
  { k: 'fatos', l: '3 · Fatos', d: 'scam, descartados, liquidez/MC' },
  { k: 'juiz', l: '4 · Juiz', d: 'regime, pressão, setup, multidão' },
  { k: 'escolha', l: '5 · Escolha + risco', d: '1 ou nenhum' },
];

function openChart(token: string, symbol: string | null) {
  const t = useStore.getState().tokens[token];
  useUi.getState().set({ chartModal: { token, pair: t?.lastObservation?.pairAddress ?? null, symbol, name: t?.meta.name ?? null, imageUrl: t?.meta.imageUrl ?? null } });
}

function Card({ title, right, children, className }: { title: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-lg border border-line bg-panel', className)}>
      <div className="flex min-h-9 items-center gap-2 border-b border-line px-3 py-1.5">
        <h2 className="label">{title}</h2>
        <div className="ml-auto flex items-center gap-1.5">{right}</div>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

function Kpi({ label, value, sub, cls }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-card px-3 py-2">
      <div className="label truncate">{label}</div>
      <div className={cn('num mt-0.5 truncate text-[17px] font-bold', cls)}>{value}</div>
      {sub && <div className="num truncate text-[10.5px] text-dim">{sub}</div>}
    </div>
  );
}

// ---------- gráficos (SVG simples, sem biblioteca) ----------

function LineChart({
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

function EquityCard() {
  const equity = useStore((s) => s.desk.equity);
  const trades = useStore((s) => s.desk.trades);
  const [range, setRange] = useState<'1h' | '4h' | '1d' | 'all'>('all');
  const since = range === 'all' ? 0 : Date.now() - { '1h': 3600_000, '4h': 4 * 3600_000, '1d': 86400_000 }[range];
  const pts = equity.filter((e) => e.t >= since);
  const markers = trades
    .filter((t) => t.closedAt >= since)
    .map((t) => {
      const e = [...equity].reverse().find((x) => x.t <= t.closedAt + 1000) ?? equity[equity.length - 1];
      return { t: t.closedAt, v: e?.v ?? 0, good: t.pnl > 0 };
    });
  return (
    <Card
      title="Curva do patrimônio"
      right={(['1h', '4h', '1d', 'all'] as const).map((r) => (
        <button key={r} className={cn('tab h-6 px-2 text-[10.5px]', range === r && 'tab-active')} onClick={() => setRange(r)}>
          {r === 'all' ? 'Tudo' : r.toUpperCase()}
        </button>
      ))}
    >
      <div className="p-2">
        <LineChart points={pts} markers={markers} fmt={(v) => `$${v.toFixed(2)}`} />
        <div className="flex gap-3 px-1 text-[10.5px] text-dim">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-up" /> trade no lucro
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-down" /> trade no prejuízo
          </span>
        </div>
      </div>
    </Card>
  );
}

function PositionCard() {
  const p = useStore((s) => s.desk.position);
  const cfg = useStore((s) => s.desk.config);
  const running = useStore((s) => s.desk.running);
  const candidates = useStore((s) => s.deskLive.candidates);
  const lastEval = useStore((s) => s.deskLive.lastEvalAt);
  const now = useNow(1000);
  if (!p)
    return (
      <Card title="Posição aberta">
        <div className="grid h-full min-h-[230px] place-items-center p-4 text-center">
          <div className="space-y-1.5">
            <div className={cn('mx-auto h-3 w-3 rounded-full', running ? 'animate-pulse bg-up' : 'bg-dim')} />
            <div className="text-[13px] font-semibold">{running ? 'Procurando entrada…' : 'Mesa pausada'}</div>
            <div className="text-[11.5px] text-muted">
              {running ? `Funil avaliando os pares do coletor${lastEval ? ` · último há ${Math.max(0, Math.round((now - lastEval) / 1000))}s` : ''}.` : 'Clique em Iniciar para a mesa começar a avaliar os pares.'}
            </div>
            {running && candidates > 0 && <div className="text-[11px] text-primary">{candidates} candidato(s) na escolha</div>}
          </div>
        </div>
      </Card>
    );
  const lv = positionLevels(p, cfg);
  const ret = (p.lastPrice / p.marketEntryPrice - 1) * 100;
  const peak = (p.peakPrice / p.marketEntryPrice - 1) * 100;
  const value = p.tokens * p.lastPrice;
  const mins = (now - p.openedAt) / 60_000;
  const lines = [
    { v: lv.entry, label: 'entrada', color: 'hsl(var(--initial))', dash: true },
    { v: lv.stop, label: `stop −${cfg.stopPct}%`, color: 'hsl(var(--down))', dash: true },
    lv.trail != null ? { v: lv.trail, label: 'trailing', color: 'hsl(var(--warn))', dash: true } : { v: lv.arm, label: `liga +${cfg.trailArmPct}%`, color: 'hsl(var(--dim))', dash: true },
  ];
  return (
    <Card
      title="Posição aberta"
      right={
        <button className="btn h-7 hover:border-down/50 hover:text-down" onClick={() => deskRunner.closeNow()} title="Fecha a posição no último preço (simulado)">
          <X size={12} /> Fechar
        </button>
      }
    >
      <div className="space-y-2 p-3">
        <div className="flex items-center gap-2">
          <TokenLogo src={null} symbol={p.symbol} address={p.token} size={26} />
          <button className="text-[15px] font-bold hover:text-primary" onClick={() => openChart(p.token, p.symbol)}>
            ${p.symbol ?? '?'}
          </button>
          {p.curve && <span className="chip border-warn/50 text-warn">curva</span>}
          <span className="num text-[10.5px] text-dim">há {mins.toFixed(1)} min</span>
          <span className={cn('num ml-auto text-[18px] font-extrabold', tone(ret))}>{pctS(ret)}</span>
        </div>
        <LineChart points={p.path.map((x) => ({ t: x.t, v: x.p }))} height={150} lines={lines} fmt={price} color={ret >= 0 ? 'hsl(var(--up))' : 'hsl(var(--down))'} />
        <div className="grid grid-cols-3 gap-2 text-[11px]">
          <div>
            <div className="label">Aplicado</div>
            <div className="num font-semibold">{money(p.sizeUsd)}</div>
          </div>
          <div>
            <div className="label">Vale agora</div>
            <div className={cn('num font-semibold', tone(value - p.sizeUsd))}>{money(value)}</div>
          </div>
          <div>
            <div className="label">Topo</div>
            <div className="num font-semibold text-up">{pctS(peak)}</div>
          </div>
        </div>
        <div className="text-[10.5px] text-dim">
          Sai no stop ({price(lv.stop)}){lv.trail != null ? `, no trailing (${price(lv.trail)})` : `; trailing liga em ${price(lv.arm)}`}, se o volume morrer ou em {cfg.maxHoldMin} min. Juiz: vale {p.answers.worth?.toFixed(2)} · pressão {p.answers.pressure?.toFixed(2) ?? '?'} · setup {p.answers.setup}/3.
        </div>
      </div>
    </Card>
  );
}

function FunnelCard() {
  const f = useStore((s) => s.deskLive.funnel);
  const max = Math.max(1, f.gratis.in);
  return (
    <Card title="Funil (nesta sessão)">
      <div className="space-y-2 p-3">
        {STAGES.map((s) => {
          const x = f[s.k];
          const passed = x.in - x.out;
          return (
            <div key={s.k}>
              <div className="flex items-baseline justify-between text-[11.5px]">
                <span className="font-semibold">{s.l}</span>
                <span className="num text-muted">
                  {x.in.toLocaleString('pt-BR')} → <b className="text-fg">{passed.toLocaleString('pt-BR')}</b>
                </span>
              </div>
              <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-card">
                <div className="h-full rounded-full bg-primary/70" style={{ width: `${(passed / max) * 100}%`, minWidth: passed ? 3 : 0 }} />
              </div>
              <div className="text-[10px] text-dim">
                {s.d}
                {x.out ? ` · eliminou ${x.out.toLocaleString('pt-BR')}` : ''}
              </div>
            </div>
          );
        })}
        <p className="pt-1 text-[10.5px] text-dim">Fatos matam antes do julgamento. "Nenhum trade" também é resultado.</p>
      </div>
    </Card>
  );
}

function DecisionsCard() {
  const list = useStore((s) => s.deskLive.decisions);
  return (
    <Card title="Decisões ao vivo">
      <div className="max-h-[340px] overflow-y-auto">
        {!list.length && <div className="p-4 text-center text-[11.5px] text-dim">Os pares que passarem do corte grátis aparecem aqui, com o motivo de cada decisão.</div>}
        {list.map((d) => (
          <div key={d.id} className="flex items-start gap-2 border-b border-line/60 px-3 py-1.5 text-[11.5px]">
            <span className="num shrink-0 text-[10px] text-dim">{new Date(d.at).toLocaleTimeString('pt-BR')}</span>
            <span className={cn('shrink-0 font-bold', d.passed ? 'text-up' : 'text-muted')}>{d.passed ? '✓' : '✗'}</span>
            <button className="shrink-0 font-semibold hover:text-primary" onClick={() => openChart(d.token, d.symbol)}>
              ${d.symbol ?? '?'}
            </button>
            <span className={cn('min-w-0', /ENTROU/.test(d.reason) ? 'font-semibold text-up' : 'text-muted')}>{d.reason}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function RiskCard({ equity }: { equity: number }) {
  const d = useStore((s) => s.desk);
  const now = useNow(5000);
  const c = d.config;
  const dayPct = d.dayStartEquity > 0 ? ((equity - d.dayStartEquity) / d.dayStartEquity) * 100 : 0;
  const size = entrySize(d.bankroll, c, 1);
  const costCurve = roundTripCostPct(size, true, null, c);
  const used = Math.min(100, Math.max(0, (-dayPct / c.dailyLossPct) * 100));
  return (
    <Card title="Motor de risco">
      <div className="space-y-2.5 p-3 text-[11.5px]">
        <div>
          <div className="flex justify-between">
            <span>Perda do dia</span>
            <span className={cn('num font-semibold', tone(dayPct))}>
              {pctS(dayPct)} / −{c.dailyLossPct}%
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-card">
            <div className={cn('h-full rounded-full', used > 70 ? 'bg-down' : used > 40 ? 'bg-warn' : 'bg-up')} style={{ width: `${used}%` }} />
          </div>
        </div>
        <div className="flex justify-between">
          <span>Stops seguidos</span>
          <span className="num font-semibold">
            {d.consecutiveStops} / {c.maxConsecutiveStops}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Próxima entrada</span>
          <span className="num font-semibold">{money(size)}</span>
        </div>
        <div className="flex justify-between" title="Taxa da plataforma + prioridade + slippage, ida e volta, numa entrada na curva">
          <span>Custo ida e volta</span>
          <span className={cn('num font-semibold', costCurve > c.trailArmPct ? 'text-down' : 'text-warn')}>~{costCurve.toFixed(1)}%</span>
        </div>
        {d.lockedUntil && now < d.lockedUntil && <div className="rounded-md border border-down/50 bg-down/10 px-2 py-1 text-down">Mesa travada até {hhmm(d.lockedUntil)} (perda diária).</div>}
        {d.pausedUntil && now < d.pausedUntil && <div className="rounded-md border border-warn/50 bg-warn/10 px-2 py-1 text-warn">Pausa por stops seguidos até {hhmm(d.pausedUntil)}.</div>}
        <div>
          <div className="label mb-1 flex items-center gap-1">
            <ShieldAlert size={11} /> Vetos recentes
          </div>
          {!d.vetoes.length && <div className="text-[10.5px] text-dim">Nenhum veto ainda.</div>}
          <div className="max-h-28 space-y-0.5 overflow-y-auto">
            {d.vetoes.slice(0, 20).map((v) => (
              <div key={v.at + v.text} className="text-[10.5px]">
                <span className="num text-dim">{hhmm(v.at)}</span> <span className="text-muted">{v.text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

function exportCsv(trades: Trade[]) {
  const head = 'token,simbolo,abriu,fechou,aplicado_usd,preco_entrada,preco_saida,resultado_usd,resultado_pct,taxas_usd,motivo,topo_pct,vale,regras';
  const rows = trades.map((t) =>
    [t.token, t.symbol ?? '', new Date(t.openedAt).toISOString(), new Date(t.closedAt).toISOString(), t.sizeUsd.toFixed(2), t.entryPrice, t.exitPrice, t.pnl.toFixed(4), t.pnlPct.toFixed(2), t.costs.toFixed(4), t.reason, t.peakPct.toFixed(2), t.worth ?? '', t.rulesVersion].join(','),
  );
  const url = URL.createObjectURL(new Blob([[head, ...rows].join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `mesa-simulacao-trades-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function TradesCard() {
  const trades = useStore((s) => s.desk.trades);
  return (
    <Card
      title={`Histórico de trades (${trades.length})`}
      right={
        <button className="btn h-7" disabled={!trades.length} onClick={() => exportCsv(trades)}>
          <Download size={12} /> CSV
        </button>
      }
    >
      {!trades.length && <div className="p-4 text-center text-[11.5px] text-dim">Nenhuma operação simulada ainda.</div>}
      <div className="max-h-[360px] overflow-auto">
        {trades.length > 0 && (
          <table className="w-full min-w-[640px] text-[11.5px]">
            <thead className="sticky top-0 bg-panel text-left text-[10px] uppercase tracking-wider text-dim">
              <tr>
                <th className="px-3 py-1.5">Par</th>
                <th className="px-2">Entrou</th>
                <th className="px-2">Tempo</th>
                <th className="px-2 text-right">Aplicado</th>
                <th className="px-2 text-right">Topo</th>
                <th className="px-2">Saída</th>
                <th className="px-2 text-right">Taxas</th>
                <th className="px-3 text-right">Resultado</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => (
                <tr key={t.id} className="border-t border-line/60">
                  <td className="px-3 py-1.5">
                    <button className="font-semibold hover:text-primary" onClick={() => openChart(t.token, t.symbol)}>
                      ${t.symbol ?? '?'}
                    </button>
                    <a className="ml-1.5 text-[10px] text-dim hover:text-fg" href={gmgnUrl(t.token)} target="_blank" rel="noreferrer">
                      GMGN
                    </a>
                  </td>
                  <td className="num px-2 text-muted">{new Date(t.openedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="num px-2 text-muted">{((t.closedAt - t.openedAt) / 60_000).toFixed(1)} min</td>
                  <td className="num px-2 text-right">{money(t.sizeUsd)}</td>
                  <td className="num px-2 text-right text-up">{pctS(t.peakPct, 0)}</td>
                  <td className="px-2">
                    <span className={cn('chip', t.reason === 'stop' ? 'border-down/50 text-down' : t.reason === 'trailing' ? 'border-up/50 text-up' : 'border-line text-muted')}>{EXIT_LABEL[t.reason]}</span>
                  </td>
                  <td className="num px-2 text-right text-dim">{money(t.costs)}</td>
                  <td className={cn('num px-3 text-right font-bold', tone(t.pnl))}>
                    {money(t.pnl, true)} <span className="text-[10px] font-medium">({pctS(t.pnlPct)})</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}

function CalibrationCard() {
  const shadow = useStore((s) => s.desk.shadow);
  const cal = useMemo(() => calibration(shadow), [shadow]);
  return (
    <Card title="Calibração (shadow)">
      <div className="space-y-2 p-3">
        <p className="text-[10.5px] text-dim">
          Toda vez que o juiz aprova um par, a mesa anota o preço e confere 15 min depois — mesmo sem entrar. Se "vale 0,8" estiver certo, ~80% desses pares deveriam estar acima do preço.
        </p>
        <div className="flex h-36 items-end gap-2 border-b border-line pb-1">
          {cal.buckets.map((b) => {
            const mid = ((b.from + b.to) / 2) * 100;
            return (
              <div key={b.from} className="relative flex h-full flex-1 flex-col justify-end" title={`${b.n} pares · acertou ${b.hitRate?.toFixed(0) ?? '—'}% · esperado ~${mid.toFixed(0)}%`}>
                <div className="absolute left-0 right-0 border-t border-dashed border-warn/70" style={{ bottom: `${mid}%` }} />
                <div className={cn('rounded-t', b.hitRate == null ? 'bg-dim/20' : b.hitRate >= mid - 10 ? 'bg-up/70' : 'bg-down/60')} style={{ height: `${b.hitRate ?? 2}%` }} />
              </div>
            );
          })}
        </div>
        <div className="flex gap-2">
          {cal.buckets.map((b) => (
            <div key={b.from} className="num flex-1 text-center text-[9.5px] text-dim">
              {b.from.toFixed(1)}–{b.to.toFixed(1)}
              <div className="text-muted">n={b.n}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-4 text-[11px]">
          <span>
            Medidos: <b className="num">{cal.n}</b> / {shadow.length}
          </span>
          <span title="Erro médio ao quadrado entre a probabilidade e o resultado. Quanto menor, melhor (0,25 = chute)">
            Brier: <b className="num">{cal.brier == null ? '—' : cal.brier.toFixed(3)}</b>
          </span>
          <span className="text-dim">linha tracejada = esperado</span>
        </div>
      </div>
    </Card>
  );
}

function LadderCard({ profitAfterFees }: { profitAfterFees: number }) {
  const trades = useStore((s) => s.desk.trades.length);
  const shadow = useStore((s) => s.desk.shadow);
  const measured = shadow.filter((r) => r.ret15 != null).length;
  const checks = [
    { ok: measured >= 200, l: `≥ 200 decisões shadow medidas (${measured})` },
    { ok: trades >= 50, l: `≥ 50 trades simulados (${trades})` },
    { ok: trades >= 50 && profitAfterFees > 0, l: `lucro depois das taxas (${money(profitAfterFees, true)})` },
    { ok: measured >= 200 && calibration(shadow).brier != null && calibration(shadow).brier! < 0.25, l: 'calibração melhor que chute (Brier < 0,25)' },
  ];
  const rungs = ['Backtest', 'Paper', 'Shadow', 'Micro', 'Escala'];
  return (
    <Card title="Escada de confiança">
      <div className="space-y-2 p-3">
        <div className="flex items-end gap-1">
          {rungs.map((r, i) => (
            <div key={r} className={cn('flex-1 rounded-t px-1 py-1 text-center text-[10px] font-semibold', i === 1 || i === 2 ? 'bg-primary/25 text-primary' : 'bg-card text-dim')} style={{ height: 22 + i * 9 }}>
              {r}
            </div>
          ))}
        </div>
        <p className="text-[10.5px] text-dim">Você está em Paper + Shadow. Micro (dinheiro real que você aceita perder) só depois de passar em tudo abaixo — e executado por você no GMGN/Axiom.</p>
        {checks.map((c) => (
          <div key={c.l} className="flex items-center gap-2 text-[11.5px]">
            <span className={c.ok ? 'text-up' : 'text-dim'}>{c.ok ? '✓' : '○'}</span>
            <span className={c.ok ? '' : 'text-muted'}>{c.l}</span>
          </div>
        ))}
        <p className="text-[10.5px] text-warn/90">Regra: nunca mude as regras e o tamanho na mesma semana.</p>
      </div>
    </Card>
  );
}

// ---------- regras ----------

type NumKey = { [K in keyof DeskConfig]: DeskConfig[K] extends number ? K : never }[keyof DeskConfig];
type BoolKey = { [K in keyof DeskConfig]: DeskConfig[K] extends boolean ? K : never }[keyof DeskConfig];
const GROUPS: { title: string; items: ({ k: NumKey; l: string; u?: string; step?: number } | { b: BoolKey; l: string })[] }[] = [
  {
    title: 'Banca e tamanho',
    items: [
      { k: 'startBankroll', l: 'Banca inicial (vale ao zerar)', u: '$' },
      { k: 'sizePct', l: 'Tamanho por entrada', u: '%' },
      { k: 'maxEntryUsd', l: 'Teto por entrada', u: '$' },
    ],
  },
  {
    title: '1 · Corte grátis',
    items: [
      { k: 'minAgeMin', l: 'Idade mínima', u: 'min' },
      { k: 'maxAgeMin', l: 'Idade máxima', u: 'min' },
      { k: 'minMcap', l: 'MC mínimo', u: '$' },
      { k: 'maxMcap', l: 'MC máximo', u: '$' },
      { k: 'minVol5m', l: 'Volume 5m mínimo', u: '$' },
      { k: 'minLiqAmm', l: 'Liquidez mínima (pós-migração)', u: '$' },
      { b: 'allowCurve', l: 'Aceitar pares na bonding curve' },
    ],
  },
  {
    title: '2 · Trades',
    items: [
      { k: 'minTxns5m', l: 'Trades mínimos em 5m' },
      { k: 'maxBuySellRatio', l: 'Compras ÷ vendas máximo', step: 0.5 },
    ],
  },
  {
    title: '3 · Fatos',
    items: [
      { k: 'minLiqMcapPct', l: 'Liquidez mínima ÷ MC', u: '%' },
      { b: 'skipScams', l: 'Pular marcados como SCAM' },
      { b: 'skipOperatorDiscarded', l: 'Pular descartados no Operadores' },
    ],
  },
  {
    title: '4 · Juiz → política',
    items: [
      { k: 'minSetup', l: 'Setup mínimo (presets que bateram, 0–3)' },
      { k: 'minPressure', l: 'Pressão compradora mínima', step: 0.05 },
      { k: 'maxFakeCrowd', l: 'Multidão falsa máxima', step: 0.05 },
      { k: 'maxExitRisk', l: 'Risco de saída máximo', step: 0.05 },
      { k: 'minWorth', l: '"Vale a pena" mínimo', step: 0.05 },
      { k: 'unknownSizeFactor', l: 'Tamanho quando falta dado (0–1)', step: 0.1 },
    ],
  },
  {
    title: 'Risco',
    items: [
      { k: 'dailyLossPct', l: 'Perda diária que trava', u: '%' },
      { k: 'maxConsecutiveStops', l: 'Stops seguidos para pausar' },
      { k: 'pauseAfterStopsMin', l: 'Duração da pausa', u: 'min' },
      { k: 'minEdgeOverCosts', l: 'Ganho mínimo ÷ custos', step: 0.1 },
      { k: 'maxDataAgeS', l: 'Dado mais velho aceito', u: 's' },
    ],
  },
  {
    title: 'Saídas',
    items: [
      { k: 'stopPct', l: 'Stop', u: '−%' },
      { k: 'trailPct', l: 'Trailing (queda do topo)', u: '%' },
      { k: 'trailArmPct', l: 'Trailing liga depois de', u: '+%' },
      { k: 'volumeDeathPct', l: 'Volume morreu abaixo de (do pico)', u: '%' },
      { k: 'maxHoldMin', l: 'Tempo máximo', u: 'min' },
      { k: 'staleExitS', l: 'Sai se os dados pararem por', u: 's' },
    ],
  },
  {
    title: 'Custos (por lado)',
    items: [
      { k: 'platformFeePct', l: 'Taxa da plataforma', u: '%', step: 0.1 },
      { k: 'priorityFeeUsd', l: 'Taxa de prioridade', u: '$', step: 0.01 },
      { k: 'curveSlippagePct', l: 'Slippage na curva', u: '%', step: 0.1 },
      { k: 'minSlippagePct', l: 'Slippage mínimo', u: '%', step: 0.1 },
    ],
  },
];

function RulesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const cfg = useStore((s) => s.desk.config);
  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Regras da mesa"
      className="max-w-[860px]"
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="text-[10.5px] text-dim">Mudou as regras? Espere uma semana antes de mudar também o tamanho.</span>
          <button
            className="btn ml-auto h-8"
            onClick={() => {
              deskRunner.setConfig({ ...DEFAULT_DESK_CONFIG, startBankroll: cfg.startBankroll });
              toast('Regras padrão restauradas');
            }}
          >
            Restaurar padrão
          </button>
          <button className="btn h-8 border-primary/60 bg-primary/20 text-primary" onClick={onClose}>
            Fechar
          </button>
        </div>
      }
    >
      <div className="grid gap-3 md:grid-cols-2">
        {GROUPS.map((g) => (
          <div key={g.title} className="rounded-md border border-line bg-card p-2.5">
            <div className="label mb-1">{g.title}</div>
            {g.items.map((it) =>
              'b' in it ? (
                <label key={it.b} className="flex items-center justify-between gap-2 py-1 text-[12px]">
                  <span>{it.l}</span>
                  <Switch checked={cfg[it.b]} onChange={(v) => deskRunner.setConfig({ [it.b]: v })} />
                </label>
              ) : (
                <label key={it.k} className="flex items-center justify-between gap-2 py-0.5 text-[12px]">
                  <span className="text-fg/85">{it.l}</span>
                  <span className="flex items-center gap-1">
                    <input
                      className="input num h-7 w-24 text-right"
                      type="number"
                      step={it.step ?? 1}
                      value={cfg[it.k]}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0) deskRunner.setConfig({ [it.k]: v });
                      }}
                    />
                    <span className="w-7 text-[10px] text-dim">{it.u}</span>
                  </span>
                </label>
              ),
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}

// ---------- página ----------

export default function Desk() {
  const d = useStore((s) => s.desk);
  const [rules, setRules] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const now = useNow(2000);
  const equity = deskRunner.equityOf(d);
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  const stats = useMemo(() => deskStats(d.trades, d.equity, dayStart), [d.trades, d.equity, dayStart]);
  const total = equity - d.config.startBankroll;
  const locked = (d.lockedUntil && now < d.lockedUntil) || (d.pausedUntil && now < d.pausedUntil);
  const status = !d.running ? { l: 'Pausada', c: 'bg-dim' } : locked ? { l: 'Travada pelo risco', c: 'bg-down' } : { l: 'Rodando', c: 'bg-up animate-pulse' };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1500px] space-y-3 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div>
            <h1 className="flex items-center gap-2 text-[18px] font-bold">
              <FlaskConical size={18} className="text-primary" /> Mesa de Simulação
              <span className="chip border-primary/50 text-primary">PAPER</span>
            </h1>
            <p className="text-[11.5px] text-muted">Dinheiro fictício com os pares do coletor. Código calcula → juiz julga → risco veta → corretora de papel. Nenhuma ordem real é enviada.</p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1.5 rounded-md border border-line bg-card px-2.5 py-1 text-[11.5px] font-semibold">
              <span className={cn('h-2 w-2 rounded-full', status.c)} /> {status.l}
            </span>
            {d.running ? (
              <button className="btn h-8" onClick={() => deskRunner.pause()}>
                <Pause size={13} /> Pausar
              </button>
            ) : (
              <button className="btn h-8 border-up/60 bg-up/15 text-up" onClick={() => deskRunner.start()}>
                <Play size={13} /> Iniciar
              </button>
            )}
            {confirmReset ? (
              <>
                <button
                  className="btn h-8 border-down bg-down/20 text-down"
                  onClick={() => {
                    deskRunner.reset();
                    setConfirmReset(false);
                    toast(`Banca zerada em $${d.config.startBankroll}`);
                  }}
                >
                  Confirmar: apagar trades e voltar a ${d.config.startBankroll}
                </button>
                <button className="btn h-8" onClick={() => setConfirmReset(false)}>
                  Cancelar
                </button>
              </>
            ) : (
              <button className="btn h-8" onClick={() => setConfirmReset(true)}>
                <RotateCcw size={13} /> Zerar banca
              </button>
            )}
            <button className="btn h-8" onClick={() => setRules(true)}>
              <Settings2 size={13} /> Regras
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
          <Kpi label="Patrimônio" value={money(equity)} sub={`caixa ${money(d.bankroll)}`} />
          <Kpi label="Resultado total" value={money(total, true)} sub={pctS((total / d.config.startBankroll) * 100)} cls={tone(total)} />
          <Kpi label="Hoje" value={money(stats.todayPnl, true)} cls={tone(stats.todayPnl)} />
          <Kpi label="Operações" value={String(stats.trades)} sub={`${stats.wins} ganhos · ${stats.losses} perdas`} />
          <Kpi label="Acerto" value={stats.winRate == null ? '—' : `${stats.winRate.toFixed(0)}%`} sub={stats.avgWin != null || stats.avgLoss != null ? `médio ${money(stats.avgWin, true)} / ${money(stats.avgLoss, true)}` : undefined} />
          <Kpi label="Fator de lucro" value={stats.profitFactor == null ? '—' : stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2)} sub="ganhos ÷ perdas" />
          <Kpi label="Taxas pagas" value={money(-stats.fees)} cls={stats.fees ? 'text-warn' : undefined} sub={stats.trades ? `${money(stats.fees / stats.trades)} por trade` : undefined} />
          <Kpi label="Queda máxima" value={`${stats.maxDrawdownPct.toFixed(1)}%`} cls={stats.maxDrawdownPct > 15 ? 'text-down' : undefined} sub={stats.avgHoldMin != null ? `${stats.avgHoldMin.toFixed(1)} min por trade` : undefined} />
        </div>

        <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
          <EquityCard />
          <PositionCard />
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[0.9fr_1.4fr_1fr]">
          <FunnelCard />
          <DecisionsCard />
          <RiskCard equity={equity} />
        </div>

        <TradesCard />

        <div className="grid gap-3 lg:grid-cols-2">
          <CalibrationCard />
          <LadderCard profitAfterFees={stats.totalPnl} />
        </div>

        <p className="text-[10.5px] text-dim">
          Limites: preço da posição a cada ~5 s (o resto a cada 10–30 s), então o stop pode sair pior que −{d.config.stopPct}%. A simulação não sofre MEV nem transação falhada — o real tende a ser pior. A mesa só roda com o BearHunter aberto.
        </p>
      </div>
      <RulesModal open={rules} onClose={() => setRules(false)} />
    </div>
  );
}
