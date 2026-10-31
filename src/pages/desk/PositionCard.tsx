// Mesa de Simulação → quadro Posição aberta.
import { X } from 'lucide-react';
import { useStore } from '@/state/store';
import { deskRunner } from '@/desk/runner';
import { positionLevels } from '@/desk/engine';
import { cn } from '@/lib/cn';
import { useNow } from '@/ui/primitives';
import { TokenLogo } from '@/ui/TokenLogo';
import { money, pctS, price, tone } from './deskFormat';
import { openChart, Card } from './DeskCard';
import { LineChart } from './LineChart';

export function PositionCard() {
  const p = useStore((s) => s.desk.position);
  const cfg = useStore((s) => s.desk.config);
  const running = useStore((s) => s.desk.running);
  const candidates = useStore((s) => s.deskLive.candidates);
  const lastEval = useStore((s) => s.deskLive.lastEvalAt);
  const now = useNow(1000);
  if (!p)
    return (
      <Card title="Posição aberta">
        <div className="grid h-full min-h-[230px] place-items-center p-4 text-center">
          <div className="space-y-1.5">
            <div className={cn('mx-auto h-3 w-3 rounded-full', running ? 'animate-pulse bg-up' : 'bg-dim')} />
            <div className="text-[13px] font-semibold">{running ? 'Procurando entrada…' : 'Mesa pausada'}</div>
            <div className="text-[11.5px] text-muted">
              {running ? `Funil avaliando os pares do coletor${lastEval ? ` · último há ${Math.max(0, Math.round((now - lastEval) / 1000))}s` : ''}.` : 'Clique em Iniciar para a mesa começar a avaliar os pares.'}
            </div>
            {running && candidates > 0 && <div className="text-[11px] text-primary">{candidates} candidato(s) na escolha</div>}
          </div>
        </div>
      </Card>
    );
  const lv = positionLevels(p, cfg);
  const ret = (p.lastPrice / p.marketEntryPrice - 1) * 100;
  const peak = (p.peakPrice / p.marketEntryPrice - 1) * 100;
  const value = p.tokens * p.lastPrice;
  const mins = (now - p.openedAt) / 60_000;
  const lines = [
    { v: lv.entry, label: 'entrada', color: 'hsl(var(--initial))', dash: true },
    { v: lv.stop, label: `stop −${cfg.stopPct}%`, color: 'hsl(var(--down))', dash: true },
    lv.trail != null ? { v: lv.trail, label: 'trailing', color: 'hsl(var(--warn))', dash: true } : { v: lv.arm, label: `liga +${cfg.trailArmPct}%`, color: 'hsl(var(--dim))', dash: true },
  ];
  return (
    <Card
      title="Posição aberta"
      right={
        <button className="btn h-7 hover:border-down/50 hover:text-down" onClick={() => deskRunner.closeNow()} title="Fecha a posição no último preço (simulado)">
          <X size={12} /> Fechar
        </button>
      }
    >
      <div className="space-y-2 p-3">
        <div className="flex items-center gap-2">
          <TokenLogo src={null} symbol={p.symbol} address={p.token} size={26} />
          <button className="text-[15px] font-bold hover:text-primary" onClick={() => openChart(p.token, p.symbol)}>
            ${p.symbol ?? '?'}
          </button>
          {p.curve && <span className="chip border-warn/50 text-warn">curva</span>}
          <span className="num text-[10.5px] text-dim">há {mins.toFixed(1)} min</span>
          <span className={cn('num ml-auto text-[18px] font-extrabold', tone(ret))}>{pctS(ret)}</span>
        </div>
        <LineChart points={p.path.map((x) => ({ t: x.t, v: x.p }))} height={150} lines={lines} fmt={price} color={ret >= 0 ? 'hsl(var(--up))' : 'hsl(var(--down))'} />
        <div className="grid grid-cols-3 gap-2 text-[11px]">
          <div>
            <div className="label">Aplicado</div>
            <div className="num font-semibold">{money(p.sizeUsd)}</div>
          </div>
          <div>
            <div className="label">Vale agora</div>
            <div className={cn('num font-semibold', tone(value - p.sizeUsd))}>{money(value)}</div>
          </div>
          <div>
            <div className="label">Topo</div>
            <div className="num font-semibold text-up">{pctS(peak)}</div>
          </div>
        </div>
        <div className="text-[10.5px] text-dim">
          Sai no stop ({price(lv.stop)}){lv.trail != null ? `, no trailing (${price(lv.trail)})` : `; trailing liga em ${price(lv.arm)}`}, se o volume morrer ou em {cfg.maxHoldMin} min. Juiz: vale {p.answers.worth?.toFixed(2)} · pressão {p.answers.pressure?.toFixed(2) ?? '?'} · setup {p.answers.setup}/3.
        </div>
      </div>
    </Card>
  );
}
