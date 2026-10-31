// Mesa de Simulação → quadro Histórico de trades e exportação CSV.
import { Download } from 'lucide-react';
import { useStore } from '@/state/store';
import type { Trade } from '@/desk/types';
import { gmgnUrl } from '@/lib/links';
import { cn } from '@/lib/cn';
import { money, pctS, tone, EXIT_LABEL } from './deskFormat';
import { openChart, Card } from './DeskCard';

function exportCsv(trades: Trade[]) {
  const head = 'token,simbolo,abriu,fechou,aplicado_usd,preco_entrada,preco_saida,resultado_usd,resultado_pct,taxas_usd,motivo,topo_pct,vale,regras';
  const rows = trades.map((t) =>
    [t.token, t.symbol ?? '', new Date(t.openedAt).toISOString(), new Date(t.closedAt).toISOString(), t.sizeUsd.toFixed(2), t.entryPrice, t.exitPrice, t.pnl.toFixed(4), t.pnlPct.toFixed(2), t.costs.toFixed(4), t.reason, t.peakPct.toFixed(2), t.worth ?? '', t.rulesVersion].join(','),
  );
  const url = URL.createObjectURL(new Blob([[head, ...rows].join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `mesa-simulacao-trades-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TradesCard() {
  const trades = useStore((s) => s.desk.trades);
  return (
    <Card
      title={`Histórico de trades (${trades.length})`}
      right={
        <button className="btn h-7" disabled={!trades.length} onClick={() => exportCsv(trades)}>
          <Download size={12} /> CSV
        </button>
      }
    >
      {!trades.length && <div className="p-4 text-center text-[11.5px] text-dim">Nenhuma operação simulada ainda.</div>}
      <div className="max-h-[360px] overflow-auto">
        {trades.length > 0 && (
          <table className="w-full min-w-[640px] text-[11.5px]">
            <thead className="sticky top-0 bg-panel text-left text-[10px] uppercase tracking-wider text-dim">
              <tr>
                <th className="px-3 py-1.5">Par</th>
                <th className="px-2">Entrou</th>
                <th className="px-2">Tempo</th>
                <th className="px-2 text-right">Aplicado</th>
                <th className="px-2 text-right">Topo</th>
                <th className="px-2">Saída</th>
                <th className="px-2 text-right">Taxas</th>
                <th className="px-3 text-right">Resultado</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => (
                <tr key={t.id} className="border-t border-line/60">
                  <td className="px-3 py-1.5">
                    <button className="font-semibold hover:text-primary" onClick={() => openChart(t.token, t.symbol)}>
                      ${t.symbol ?? '?'}
                    </button>
                    <a className="ml-1.5 text-[10px] text-dim hover:text-fg" href={gmgnUrl(t.token)} target="_blank" rel="noreferrer">
                      GMGN
                    </a>
                  </td>
                  <td className="num px-2 text-muted">{new Date(t.openedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="num px-2 text-muted">{((t.closedAt - t.openedAt) / 60_000).toFixed(1)} min</td>
                  <td className="num px-2 text-right">{money(t.sizeUsd)}</td>
                  <td className="num px-2 text-right text-up">{pctS(t.peakPct, 0)}</td>
                  <td className="px-2">
                    <span className={cn('chip', t.reason === 'stop' ? 'border-down/50 text-down' : t.reason === 'trailing' ? 'border-up/50 text-up' : 'border-line text-muted')}>{EXIT_LABEL[t.reason]}</span>
                  </td>
                  <td className="num px-2 text-right text-dim">{money(t.costs)}</td>
                  <td className={cn('num px-3 text-right font-bold', tone(t.pnl))}>
                    {money(t.pnl, true)} <span className="text-[10px] font-medium">({pctS(t.pnlPct)})</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}
