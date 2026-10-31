// Mesa de Simulação → quadro Funil.
import { useStore } from '@/state/store';
import { STAGES } from './deskFormat';
import { Card } from './DeskCard';

export function FunnelCard() {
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
