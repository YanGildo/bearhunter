// Mesa de Simulação → janela de Regras (todos os parâmetros editáveis).
import { DEFAULT_DESK_CONFIG } from '@/desk/defaults';
import { useStore } from '@/state/store';
import { deskRunner } from '@/desk/runner';
import type { DeskConfig } from '@/desk/types';
import { Modal, Switch, toast } from '@/ui/primitives';

type NumKey = { [K in keyof DeskConfig]: DeskConfig[K] extends number ? K : never }[keyof DeskConfig];

type BoolKey = { [K in keyof DeskConfig]: DeskConfig[K] extends boolean ? K : never }[keyof DeskConfig];

const GROUPS: { title: string; items: ({ k: NumKey; l: string; u?: string; step?: number } | { b: BoolKey; l: string })[] }[] = [
  {
    title: 'Banca e tamanho',
    items: [
      { k: 'startBankroll', l: 'Banca inicial (vale ao zerar)', u: '$' },
      { k: 'sizePct', l: 'Tamanho por entrada', u: '%' },
      { k: 'maxEntryUsd', l: 'Teto por entrada', u: '$' },
    ],
  },
  {
    title: '1 · Corte grátis',
    items: [
      { k: 'minAgeMin', l: 'Idade mínima', u: 'min' },
      { k: 'maxAgeMin', l: 'Idade máxima', u: 'min' },
      { k: 'minMcap', l: 'MC mínimo', u: '$' },
      { k: 'maxMcap', l: 'MC máximo', u: '$' },
      { k: 'minVol5m', l: 'Volume 5m mínimo', u: '$' },
      { k: 'minLiqAmm', l: 'Liquidez mínima (pós-migração)', u: '$' },
      { b: 'allowCurve', l: 'Aceitar pares na bonding curve' },
    ],
  },
  {
    title: '2 · Trades',
    items: [
      { k: 'minTxns5m', l: 'Trades mínimos em 5m' },
      { k: 'maxBuySellRatio', l: 'Compras ÷ vendas máximo', step: 0.5 },
    ],
  },
  {
    title: '3 · Fatos',
    items: [
      { k: 'minLiqMcapPct', l: 'Liquidez mínima ÷ MC', u: '%' },
      { b: 'skipScams', l: 'Pular marcados como SCAM' },
      { b: 'skipOperatorDiscarded', l: 'Pular descartados no Operadores' },
    ],
  },
  {
    title: '4 · Juiz → política',
    items: [
      { k: 'minSetup', l: 'Setup mínimo (presets que bateram, 0–3)' },
      { k: 'minPressure', l: 'Pressão compradora mínima', step: 0.05 },
      { k: 'maxFakeCrowd', l: 'Multidão falsa máxima', step: 0.05 },
      { k: 'maxExitRisk', l: 'Risco de saída máximo', step: 0.05 },
      { k: 'minWorth', l: '"Vale a pena" mínimo', step: 0.05 },
      { k: 'unknownSizeFactor', l: 'Tamanho quando falta dado (0–1)', step: 0.1 },
    ],
  },
  {
    title: 'Risco',
    items: [
      { k: 'dailyLossPct', l: 'Perda diária que trava', u: '%' },
      { k: 'maxConsecutiveStops', l: 'Stops seguidos para pausar' },
      { k: 'pauseAfterStopsMin', l: 'Duração da pausa', u: 'min' },
      { k: 'minEdgeOverCosts', l: 'Ganho mínimo ÷ custos', step: 0.1 },
      { k: 'maxDataAgeS', l: 'Dado mais velho aceito', u: 's' },
    ],
  },
  {
    title: 'Saídas',
    items: [
      { k: 'stopPct', l: 'Stop', u: '−%' },
      { k: 'trailPct', l: 'Trailing (queda do topo)', u: '%' },
      { k: 'trailArmPct', l: 'Trailing liga depois de', u: '+%' },
      { k: 'volumeDeathPct', l: 'Volume morreu abaixo de (do pico)', u: '%' },
      { k: 'maxHoldMin', l: 'Tempo máximo', u: 'min' },
      { k: 'staleExitS', l: 'Sai se os dados pararem por', u: 's' },
    ],
  },
  {
    title: 'Custos (por lado)',
    items: [
      { k: 'platformFeePct', l: 'Taxa da plataforma', u: '%', step: 0.1 },
      { k: 'priorityFeeUsd', l: 'Taxa de prioridade', u: '$', step: 0.01 },
      { k: 'curveSlippagePct', l: 'Slippage na curva', u: '%', step: 0.1 },
      { k: 'minSlippagePct', l: 'Slippage mínimo', u: '%', step: 0.1 },
    ],
  },
];

export function RulesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const cfg = useStore((s) => s.desk.config);
  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Regras da mesa"
      className="max-w-[860px]"
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="text-[10.5px] text-dim">Mudou as regras? Espere uma semana antes de mudar também o tamanho.</span>
          <button
            className="btn ml-auto h-8"
            onClick={() => {
              deskRunner.setConfig({ ...DEFAULT_DESK_CONFIG, startBankroll: cfg.startBankroll });
              toast('Regras padrão restauradas');
            }}
          >
            Restaurar padrão
          </button>
          <button className="btn h-8 border-primary/60 bg-primary/20 text-primary" onClick={onClose}>
            Fechar
          </button>
        </div>
      }
    >
      <div className="grid gap-3 md:grid-cols-2">
        {GROUPS.map((g) => (
          <div key={g.title} className="rounded-md border border-line bg-card p-2.5">
            <div className="label mb-1">{g.title}</div>
            {g.items.map((it) =>
              'b' in it ? (
                <label key={it.b} className="flex items-center justify-between gap-2 py-1 text-[12px]">
                  <span>{it.l}</span>
                  <Switch checked={cfg[it.b]} onChange={(v) => deskRunner.setConfig({ [it.b]: v })} />
                </label>
              ) : (
                <label key={it.k} className="flex items-center justify-between gap-2 py-0.5 text-[12px]">
                  <span className="text-fg/85">{it.l}</span>
                  <span className="flex items-center gap-1">
                    <input
                      className="input num h-7 w-24 text-right"
                      type="number"
                      step={it.step ?? 1}
                      value={cfg[it.k]}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0) deskRunner.setConfig({ [it.k]: v });
                      }}
                    />
                    <span className="w-7 text-[10px] text-dim">{it.u}</span>
                  </span>
                </label>
              ),
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}

// ---------- página ----------
