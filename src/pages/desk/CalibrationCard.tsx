// Mesa de Simulação → quadro Calibração (shadow).
import { useMemo } from 'react';
import { useStore } from '@/state/store';
import { calibration } from '@/desk/engine';
import { cn } from '@/lib/cn';
import { Card } from './DeskCard';

export function CalibrationCard() {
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
