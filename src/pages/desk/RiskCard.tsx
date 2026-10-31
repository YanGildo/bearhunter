// Mesa de Simulação → quadro Motor de risco.
import { ShieldAlert } from 'lucide-react';
import { useStore } from '@/state/store';
import { entrySize, roundTripCostPct } from '@/desk/engine';
import { cn } from '@/lib/cn';
import { useNow } from '@/ui/primitives';
import { money, pctS, hhmm, tone } from './deskFormat';
import { Card } from './DeskCard';

export function RiskCard({ equity }: { equity: number }) {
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
