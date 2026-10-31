// Mesa de Simulação → quadro Decisões ao vivo.
import { useStore } from '@/state/store';
import { cn } from '@/lib/cn';
import { openChart, Card } from './DeskCard';

export function DecisionsCard() {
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
