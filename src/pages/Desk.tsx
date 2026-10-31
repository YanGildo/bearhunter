import { useMemo, useState } from 'react';
import { FlaskConical, Pause, Play, RotateCcw, Settings2 } from 'lucide-react';
import { useStore } from '@/state/store';
import { deskRunner } from '@/desk/runner';
import { deskStats } from '@/desk/engine';
import { cn } from '@/lib/cn';
import { toast, useNow } from '@/ui/primitives';
import { money, pctS, tone } from './desk/deskFormat';
import { Kpi } from './desk/DeskCard';
import { EquityCard } from './desk/EquityCard';
import { PositionCard } from './desk/PositionCard';
import { FunnelCard } from './desk/FunnelCard';
import { DecisionsCard } from './desk/DecisionsCard';
import { RiskCard } from './desk/RiskCard';
import { TradesCard } from './desk/TradesCard';
import { CalibrationCard } from './desk/CalibrationCard';
import { LadderCard } from './desk/LadderCard';
import { RulesModal } from './desk/RulesModal';

export default function Desk() {
  const d = useStore((s) => s.desk);
  const [rules, setRules] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const now = useNow(2000);
  const equity = deskRunner.equityOf(d);
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  const stats = useMemo(() => deskStats(d.trades, d.equity, dayStart), [d.trades, d.equity, dayStart]);
  const total = equity - d.config.startBankroll;
  const locked = (d.lockedUntil && now < d.lockedUntil) || (d.pausedUntil && now < d.pausedUntil);
  const status = !d.running ? { l: 'Pausada', c: 'bg-dim' } : locked ? { l: 'Travada pelo risco', c: 'bg-down' } : { l: 'Rodando', c: 'bg-up animate-pulse' };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1500px] space-y-3 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div>
            <h1 className="flex items-center gap-2 text-[18px] font-bold">
              <FlaskConical size={18} className="text-primary" /> Mesa de Simulação
              <span className="chip border-primary/50 text-primary">PAPER</span>
            </h1>
            <p className="text-[11.5px] text-muted">Dinheiro fictício com os pares do coletor. Código calcula → juiz julga → risco veta → corretora de papel. Nenhuma ordem real é enviada.</p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1.5 rounded-md border border-line bg-card px-2.5 py-1 text-[11.5px] font-semibold">
              <span className={cn('h-2 w-2 rounded-full', status.c)} /> {status.l}
            </span>
            {d.running ? (
              <button className="btn h-8" onClick={() => deskRunner.pause()}>
                <Pause size={13} /> Pausar
              </button>
            ) : (
              <button className="btn h-8 border-up/60 bg-up/15 text-up" onClick={() => deskRunner.start()}>
                <Play size={13} /> Iniciar
              </button>
            )}
            {confirmReset ? (
              <>
                <button
                  className="btn h-8 border-down bg-down/20 text-down"
                  onClick={() => {
                    deskRunner.reset();
                    setConfirmReset(false);
                    toast(`Banca zerada em $${d.config.startBankroll}`);
                  }}
                >
                  Confirmar: apagar trades e voltar a ${d.config.startBankroll}
                </button>
                <button className="btn h-8" onClick={() => setConfirmReset(false)}>
                  Cancelar
                </button>
              </>
            ) : (
              <button className="btn h-8" onClick={() => setConfirmReset(true)}>
                <RotateCcw size={13} /> Zerar banca
              </button>
            )}
            <button className="btn h-8" onClick={() => setRules(true)}>
              <Settings2 size={13} /> Regras
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
          <Kpi label="Patrimônio" value={money(equity)} sub={`caixa ${money(d.bankroll)}`} />
          <Kpi label="Resultado total" value={money(total, true)} sub={pctS((total / d.config.startBankroll) * 100)} cls={tone(total)} />
          <Kpi label="Hoje" value={money(stats.todayPnl, true)} cls={tone(stats.todayPnl)} />
          <Kpi label="Operações" value={String(stats.trades)} sub={`${stats.wins} ganhos · ${stats.losses} perdas`} />
          <Kpi label="Acerto" value={stats.winRate == null ? '—' : `${stats.winRate.toFixed(0)}%`} sub={stats.avgWin != null || stats.avgLoss != null ? `médio ${money(stats.avgWin, true)} / ${money(stats.avgLoss, true)}` : undefined} />
          <Kpi label="Fator de lucro" value={stats.profitFactor == null ? '—' : stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2)} sub="ganhos ÷ perdas" />
          <Kpi label="Taxas pagas" value={money(-stats.fees)} cls={stats.fees ? 'text-warn' : undefined} sub={stats.trades ? `${money(stats.fees / stats.trades)} por trade` : undefined} />
          <Kpi label="Queda máxima" value={`${stats.maxDrawdownPct.toFixed(1)}%`} cls={stats.maxDrawdownPct > 15 ? 'text-down' : undefined} sub={stats.avgHoldMin != null ? `${stats.avgHoldMin.toFixed(1)} min por trade` : undefined} />
        </div>

        <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
          <EquityCard />
          <PositionCard />
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[0.9fr_1.4fr_1fr]">
          <FunnelCard />
          <DecisionsCard />
          <RiskCard equity={equity} />
        </div>

        <TradesCard />

        <div className="grid gap-3 lg:grid-cols-2">
          <CalibrationCard />
          <LadderCard profitAfterFees={stats.totalPnl} />
        </div>

        <p className="text-[10.5px] text-dim">
          Limites: preço da posição a cada ~5 s (o resto a cada 10–30 s), então o stop pode sair pior que −{d.config.stopPct}%. A simulação não sofre MEV nem transação falhada — o real tende a ser pior. A mesa só roda com o BearHunter aberto.
        </p>
      </div>
      <RulesModal open={rules} onClose={() => setRules(false)} />
    </div>
  );
}
