// Operadores → quadro Tokens do operador (É ele / A definir / Não é ele).
import { useMemo, useState } from 'react';
import { ExternalLink, Skull, Zap, Check, Undo2, BadgeCheck } from 'lucide-react';
import { useStore } from '@/state/store';
import { operatorTracker } from '@/operators/tracker';
import { SIGNAL_META, type OperatorToken } from '@/operators/types';
import { fmtAge, fmtUsd, shortAddr } from '@/domain/num';
import { axiomUrl, gmgnUrl } from '@/lib/links';
import { cn } from '@/lib/cn';
import { useNow } from '@/ui/primitives';
import { ScamBadge, toggleScamWithToast } from '@/ui/ScamMark';
import { toneCls, openChart, Card, Verdict } from './OperatorCard';

type TokTab = 'pending' | 'yes' | 'no';

function OpTokenRow({ t }: { t: OperatorToken }) {
  const market = useStore((s) => s.tokens);
  const scams = useStore((s) => s.scams);
  const confirmed = useStore((s) => s.operator.confirmed);
  const now = useNow(10_000);
  const o = market[t.mint]?.lastObservation;
  const w5 = o?.windows['5m'];
  const tx = w5?.buys != null && w5?.sells != null ? w5.buys + w5.sells : null;
  const pos = Object.entries(t.wallets);
  const farm = pos.filter(([, p]) => p.role === 'fazenda' && p.buys > 0);
  const farmIn = farm.filter(([, p]) => p.sells === 0).length;
  const markers = pos.filter(([, p]) => p.role !== 'fazenda' && p.buys > 0).length;
  const born = t.createdAt ?? o?.pairCreatedAt ?? t.firstSeenAt;
  return (
    <div
      key={t.mint}
      className="cursor-pointer border-b border-line px-3 py-2.5 hover:bg-card"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a,button')) return;
        openChart(t.mint);
      }}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] font-bold">{market[t.mint]?.meta.symbol ?? t.symbol ?? shortAddr(t.mint)}</span>
        <span className={cn('chip', toneCls[SIGNAL_META[t.reason].tone])}>{SIGNAL_META[t.reason].label}</span>
        {t.botsState && <span className={cn('chip', t.botsState === 'on' ? 'border-up/50 text-up' : 'border-warn/50 text-warn')}>bots {t.botsState}</span>}
        {scams[t.mint] && <ScamBadge />}
        {confirmed[t.mint] && (
          <span className="chip border-up/60 bg-up/15 text-up">
            <BadgeCheck size={10} /> confirmado
          </span>
        )}
        <span className="num ml-auto text-[10.5px] text-dim">{fmtAge(born, now)}</span>
      </div>
      <div className="mt-1.5 grid grid-cols-4 gap-2">
        <div>
          <div className="label">MCAP</div>
          <div className="num text-[12px] font-semibold">{fmtUsd(o?.marketCapUsd)}</div>
        </div>
        <div>
          <div className="label">5M VOL</div>
          <div className="num text-[12px] font-semibold text-warn">{fmtUsd(w5?.volumeUsd)}</div>
        </div>
        <div>
          <div className="label">TXNS 5M</div>
          <div className="num text-[12px]">{tx ?? '—'}</div>
        </div>
        <div>
          <div className="label">PEAK</div>
          <div className="num text-[12px] text-muted">{fmtUsd(market[t.mint]?.observedPeakMcap)}</div>
        </div>
      </div>
      <div className="num mt-1.5 flex flex-wrap items-center gap-x-3 text-[10.5px] text-dim">
        <span className={farm.length ? 'text-revival' : ''}>
          Fazenda: {farmIn} dentro{farm.length - farmIn ? ` · ${farm.length - farmIn} vendeu` : ''}
        </span>
        <span>Marcadores/aux: {markers}</span>
        {t.migratedAt && t.createdAt && <span>migrou em {Math.round((t.migratedAt - t.createdAt) / 1000)}s</span>}
        <span className="ml-auto flex gap-2">
          <a className="hover:text-fg" href={gmgnUrl(t.mint)} target="_blank" rel="noreferrer">
            GMGN
          </a>
          <a className="hover:text-fg" href={axiomUrl(t.mint, o?.pairAddress)} target="_blank" rel="noreferrer">
            Axiom
          </a>
          <button className={cn('hover:text-down', scams[t.mint] && 'text-down')} title="Marcar scam" onClick={() => toggleScamWithToast(t.mint, t.symbol)}>
            <Skull size={11} />
          </button>
        </span>
      </div>
      <div className="mt-1.5">
        <Verdict mint={t.mint} />
      </div>
    </div>
  );
}

export function OpTokens() {
  const tokens = useStore((s) => s.operator.tokens);
  const confirmed = useStore((s) => s.operator.confirmed);
  const discarded = useStore((s) => s.operator.discarded);
  const market = useStore((s) => s.tokens);
  // abre em "É ele"; se ainda não confirmou nenhum, abre em "A definir"
  const [tab, setTab] = useState<TokTab>(() => (Object.keys(useStore.getState().operator.confirmed).length ? 'yes' : 'pending'));
  const pending = useMemo(
    () => Object.values(tokens).filter((t) => !confirmed[t.mint] && !discarded[t.mint]).sort((a, b) => b.lastSignalAt - a.lastSignalAt).slice(0, 80),
    [tokens, confirmed, discarded],
  );
  const yes = useMemo(() => Object.entries(confirmed).sort((a, b) => b[1].at - a[1].at), [confirmed]);
  const no = useMemo(() => Object.entries(discarded).sort((a, b) => b[1] - a[1]), [discarded]);
  const sym = (mint: string) => market[mint]?.meta.symbol ?? tokens[mint]?.symbol ?? confirmed[mint]?.symbol ?? shortAddr(mint, 5);
  const tabs: { k: TokTab; l: string; n: number }[] = [
    { k: 'yes', l: 'É ele', n: yes.length },
    { k: 'pending', l: 'A definir', n: Object.values(tokens).filter((t) => !confirmed[t.mint] && !discarded[t.mint]).length },
    { k: 'no', l: 'Não é ele', n: no.length },
  ];
  return (
    <Card fixed title="Tokens do operador" icon={Zap}>
      <div className="flex flex-wrap gap-1 border-b border-line px-3 py-1.5">
        {tabs.map((x) => (
          <button key={x.k} className={cn('tab h-6', tab === x.k && 'tab-active', x.k === 'yes' && tab === x.k && 'bg-up/15 text-up', x.k === 'no' && tab === x.k && 'bg-down/15 text-down')} onClick={() => setTab(x.k)}>
            {x.l} <span className="num ml-1 text-[10px] opacity-70">{x.n}</span>
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {tab === 'pending' && (
          <>
            {!pending.length && (
              <div className="p-6 text-center text-[12px] text-dim">
                Os tokens que aparecem nos sinais ficam aqui até você decidir: <b className="text-up">É ele</b> manda para a aba "É ele"; <b className="text-down">Não é ele</b> descarta (dá para desfazer na aba "Não é ele").
              </div>
            )}
            {pending.map((t) => (
              <OpTokenRow key={t.mint} t={t} />
            ))}
          </>
        )}
        {tab === 'yes' && (
          <>
            {!yes.length && <div className="p-6 text-center text-[12px] text-dim">Nenhum token confirmado ainda. Use "É ele" na aba A definir, ou adicione em Confirmados do operador.</div>}
            {yes.map(([mint, c]) =>
              tokens[mint] ? (
                <OpTokenRow key={mint} t={tokens[mint]} />
              ) : (
                <div key={mint} className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-[12px]">
                  <button className="font-bold hover:text-primary" onClick={() => openChart(mint)}>
                    {sym(mint)}
                  </button>
                  <span className="chip border-up/60 bg-up/15 text-up">
                    <BadgeCheck size={10} /> é ele
                  </span>
                  {c.note && <span className="truncate text-[11px] text-muted">{c.note}</span>}
                  <span className="num ml-auto text-[10.5px] text-dim">{new Date(c.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                  <a className="text-dim hover:text-fg" href={gmgnUrl(mint)} target="_blank" rel="noreferrer">
                    <ExternalLink size={11} />
                  </a>
                </div>
              ),
            )}
          </>
        )}
        {tab === 'no' && (
          <>
            {!no.length && <div className="p-6 text-center text-[12px] text-dim">Nenhum token descartado. Os que você marcar como "Não é ele" ficam aqui, ocultos dos sinais.</div>}
            {no.map(([mint, at]) => (
              <div key={mint} className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-[12px]">
                <button className="font-semibold text-muted hover:text-primary" onClick={() => openChart(mint)}>
                  {sym(mint)}
                </button>
                <span className="chip border-down/50 text-down">não é ele</span>
                <span className="num ml-auto text-[10.5px] text-dim">{new Date(at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                <a className="text-dim hover:text-fg" href={gmgnUrl(mint)} target="_blank" rel="noreferrer">
                  <ExternalLink size={11} />
                </a>
                <button className="btn-ghost" title="Voltar para A definir" onClick={() => operatorTracker.undiscard(mint)}>
                  <Undo2 size={11} /> desfazer
                </button>
                <button className="btn-ghost hover:text-up" title="Na verdade é ele" onClick={() => operatorTracker.confirm(mint)}>
                  <Check size={11} /> é ele
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </Card>
  );
}

// ---------- confirmados ----------
