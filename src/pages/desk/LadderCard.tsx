// Mesa de Simulação → quadro Escada de confiança.
import { useStore } from '@/state/store';
import { calibration } from '@/desk/engine';
import { cn } from '@/lib/cn';
import { money } from './deskFormat';
import { Card } from './DeskCard';

export function LadderCard({ profitAfterFees }: { profitAfterFees: number }) {
  const trades = useStore((s) => s.desk.trades.length);
  const shadow = useStore((s) => s.desk.shadow);
  const measured = shadow.filter((r) => r.ret15 != null).length;
  const brier = calibration(shadow).brier;
  const checks = [
    { ok: measured >= 200, l: `≥ 200 decisões shadow medidas (${measured})` },
    { ok: trades >= 50, l: `≥ 50 trades simulados (${trades})` },
    { ok: trades >= 50 && profitAfterFees > 0, l: `lucro depois das taxas (${money(profitAfterFees, true)})` },
    { ok: measured >= 200 && brier != null && brier < 0.25, l: 'calibração melhor que chute (Brier < 0,25)' },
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
