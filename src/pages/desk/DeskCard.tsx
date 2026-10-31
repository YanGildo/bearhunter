// Mesa de Simulação → moldura dos quadros, indicador do topo e atalho para o gráfico.
import { useStore } from '@/state/store';
import { useUi } from '@/state/ui';
import { cn } from '@/lib/cn';

export function openChart(token: string, symbol: string | null) {
  const t = useStore.getState().tokens[token];
  useUi.getState().set({ chartModal: { token, pair: t?.lastObservation?.pairAddress ?? null, symbol, name: t?.meta.name ?? null, imageUrl: t?.meta.imageUrl ?? null } });
}

export function Card({ title, right, children, className }: { title: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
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

export function Kpi({ label, value, sub, cls }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-card px-3 py-2">
      <div className="label truncate">{label}</div>
      <div className={cn('num mt-0.5 truncate text-[17px] font-bold', cls)}>{value}</div>
      {sub && <div className="num truncate text-[10.5px] text-dim">{sub}</div>}
    </div>
  );
}

// ---------- gráficos (SVG simples, sem biblioteca) ----------
