// Operadores → quadro Sinais.
import { useState } from 'react';
import { Copy, ExternalLink, LineChart, Plus, Trash2, Radar } from 'lucide-react';
import { useStore } from '@/state/store';
import { operatorTracker } from '@/operators/tracker';
import { CANDIDATE_KINDS, SIGNAL_META, type OperatorSignal, type SignalKind } from '@/operators/types';
import { fmtAge, fmtTime, fmtUsd, shortAddr } from '@/domain/num';
import { axiomUrl, copyText, dexUrl, gmgnUrl } from '@/lib/links';
import { cn } from '@/lib/cn';
import { toast, useNow } from '@/ui/primitives';
import { ScamBadge } from '@/ui/ScamMark';
import { toneCls, openChart, Card, Verdict } from './OperatorCard';

type SigFilter = 'all' | 'entrada' | 'fazenda' | 'despejo' | 'transferencia' | 'candidatos';

function SignalRow({ s, now }: { s: OperatorSignal; now: number }) {
  const meta = SIGNAL_META[s.kind];
  const mint = s.mint;
  const scam = useStore((st) => (s.mint ? !!st.scams[s.mint] : false));
  const tokenSym = useStore((st) => (s.mint ? st.tokens[s.mint]?.meta.symbol ?? s.symbol : s.symbol));
  const mcapNow = useStore((st) => (s.mint ? st.tokens[s.mint]?.lastObservation?.marketCapUsd ?? null : null));
  const knownCp = useStore((st) => (s.kind === 'transferencia' && s.wallets[1] ? st.operator.wallets.some((w) => w.address === s.wallets[1]) : true));
  return (
    <div
      className={cn('border-b border-line px-3 py-2.5', s.mint && 'cursor-pointer hover:bg-card', s.kind === 'despejo' && 'bg-down/[0.05]')}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a,button')) return;
        if (s.mint) openChart(s.mint);
      }}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={cn('chip', toneCls[meta.tone])}>{meta.label}</span>
        <span className="text-[13px] font-bold">{tokenSym ?? (s.mint ? shortAddr(s.mint) : '—')}</span>
        {scam && <ScamBadge />}
        <span className="num ml-auto text-[10.5px] text-dim" title={new Date(s.at).toLocaleString()}>
          {fmtTime(s.at)} · há {fmtAge(s.at, now)}
        </span>
      </div>
      <div className="mt-1 text-[12px] text-fg/85">{s.text}</div>
      <div className="num mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-dim">
        {s.mcap != null && <span>MCAP no sinal {fmtUsd(s.mcap)}</span>}
        {mcapNow != null && <span>agora {fmtUsd(mcapNow)}</span>}
        {s.wallets.length > 0 && <span>{s.wallets.slice(0, 4).map((w) => shortAddr(w)).join(', ')}{s.wallets.length > 4 ? ` +${s.wallets.length - 4}` : ''}</span>}
      </div>
      {mint && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold">
          <button className="flex items-center gap-1 text-warn hover:underline" onClick={() => openChart(mint)}>
            <LineChart size={12} /> Gráfico
          </button>
          <a className="flex items-center gap-1 text-up hover:underline" href={gmgnUrl(mint)} target="_blank" rel="noreferrer">
            <ExternalLink size={12} /> GMGN
          </a>
          <a className="flex items-center gap-1 text-initial hover:underline" href={axiomUrl(mint)} target="_blank" rel="noreferrer">
            <ExternalLink size={12} /> Axiom
          </a>
          <a className="flex items-center gap-1 text-warn hover:underline" href={dexUrl(mint)} target="_blank" rel="noreferrer">
            <ExternalLink size={12} /> DexScreener
          </a>
          <button className="flex items-center gap-1 text-muted hover:text-fg" onClick={() => void copyText(mint).then(() => toast('CA copiado'))}>
            <Copy size={12} /> CA
          </button>
          <span className="ml-auto">
            <Verdict mint={mint} />
          </span>
          {s.kind === 'transferencia' && s.wallets[1] && !knownCp && (
            <button
              className="flex items-center gap-1 text-revival hover:underline"
              onClick={() => toast(operatorTracker.addWallets([s.wallets[1]], 'fazenda', 'Recebeu tokens') ? 'Carteira adicionada como Fazenda' : 'Já estava na lista')}
            >
              <Plus size={12} /> Rastrear {shortAddr(s.wallets[1])} como Fazenda
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function Signals() {
  const signals = useStore((s) => s.operator.signals);
  const [f, setF] = useState<SigFilter>('all');
  const now = useNow(10_000);
  const list = signals.filter((s) => (f === 'all' ? true : f === 'candidatos' ? CANDIDATE_KINDS.includes(s.kind) : s.kind === (f as SignalKind)));
  const filters: { k: SigFilter; l: string }[] = [
    { k: 'all', l: 'Todos' },
    { k: 'entrada', l: 'Entrada' },
    { k: 'fazenda', l: 'Fazenda' },
    { k: 'despejo', l: 'Despejo' },
    { k: 'transferencia', l: 'Transferência' },
    { k: 'candidatos', l: 'Candidatos' },
  ];
  return (
    <Card
      fixed
      title={`Sinais (${signals.length})`}
      icon={Radar}
      right={
        signals.length > 0 && (
          <button className="btn-ghost" onClick={() => useStore.setState({ operator: { ...useStore.getState().operator, signals: [] } })}>
            <Trash2 size={12} /> Limpar
          </button>
        )
      }
    >
      <div className="flex flex-wrap gap-1 border-b border-line px-3 py-1.5">
        {filters.map((x) => (
          <button key={x.k} className={cn('tab h-6', f === x.k && 'tab-active')} onClick={() => setF(x.k)}>
            {x.l}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {!list.length && (
          <div className="p-6 text-center text-[12px] text-dim">
            Nenhum sinal ainda. Com carteiras cadastradas, as compras e vendas delas aparecem aqui. Migrações rápidas e bundles aparecem como <b className="text-fg">Candidatos</b>.
          </div>
        )}
        {list.map((s) => (
          <SignalRow key={s.id} s={s} now={now} />
        ))}
      </div>
    </Card>
  );
}

// ---------- tokens ----------
