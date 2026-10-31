// Peças visuais compartilhadas pelos quadros da página Operadores.
import { Wallet, Check, X } from 'lucide-react';
import { useStore } from '@/state/store';
import { useUi } from '@/state/ui';
import { operatorTracker } from '@/operators/tracker';
import type { WalletRole } from '@/operators/types';
import { cn } from '@/lib/cn';
import { toast } from '@/ui/primitives';

export const ROLES: WalletRole[] = ['marcador', 'auxiliar', 'fazenda'];

export const roleTone: Record<WalletRole, string> = {
  marcador: 'border-up/50 bg-up/10 text-up',
  auxiliar: 'border-initial/50 bg-initial/10 text-initial',
  fazenda: 'border-revival/50 bg-revival/10 text-revival',
};

export const toneCls: Record<string, string> = {
  up: 'border-up/50 bg-up/15 text-up',
  down: 'border-down/60 bg-down/15 text-down',
  warn: 'border-warn/50 bg-warn/15 text-warn',
  info: 'border-initial/50 bg-initial/10 text-initial',
};

export function openChart(mint: string) {
  const t = useStore.getState().tokens[mint];
  useUi.getState().set({ chartModal: { token: mint, pair: t?.lastObservation?.pairAddress ?? null, symbol: t?.meta.symbol ?? null, name: t?.meta.name ?? null, imageUrl: t?.meta.imageUrl ?? null } });
}

export function Card({ title, icon: Icon, children, right, fixed }: { title: string; icon: typeof Wallet; children: React.ReactNode; right?: React.ReactNode; fixed?: boolean }) {
  return (
    <section className={cn('flex min-h-0 flex-col rounded-lg border border-line bg-panel', fixed && 'h-[65vh] min-h-[360px] lg:h-full')}>
      <div className="flex min-h-10 items-center gap-2 border-b border-line px-3 py-1.5">
        <Icon size={14} className="text-primary" />
        <h2 className="text-[12px] font-bold uppercase tracking-[0.12em]">{title}</h2>
        <div className="ml-auto flex items-center gap-1.5">{right}</div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** Botões "É ele" / "Não é ele" para um token. */

export function Verdict({ mint }: { mint: string }) {
  const confirmed = useStore((s) => !!s.operator.confirmed[mint]);
  return (
    <span className="flex items-center gap-1.5">
      <button
        className={cn('flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-bold', confirmed ? 'border-up/70 bg-up/20 text-up' : 'border-up/40 text-up hover:bg-up/10')}
        title="Confirmar que este token é do operador"
        onClick={() => {
          operatorTracker.confirm(mint);
          toast('Token salvo nos confirmados');
        }}
      >
        <Check size={11} /> {confirmed ? 'É ele ✓' : 'É ele'}
      </button>
      <button
        className="flex items-center gap-1 rounded border border-down/40 px-1.5 py-0.5 text-[10.5px] font-bold text-down hover:bg-down/10"
        title="Não é ele: oculta tudo deste token"
        onClick={() => {
          operatorTracker.discard(mint);
          toast('Token descartado e oculto (pode desfazer em Descartados)');
        }}
      >
        <X size={11} /> Não é ele
      </button>
    </span>
  );
}

// ---------- carteiras ----------
