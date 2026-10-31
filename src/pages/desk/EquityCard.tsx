// Mesa de Simulação → quadro Curva do patrimônio.
import { useState } from 'react';
import { useStore } from '@/state/store';
import { cn } from '@/lib/cn';
import { Card } from './DeskCard';
import { LineChart } from './LineChart';

export function EquityCard() {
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
