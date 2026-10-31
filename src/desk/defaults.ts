import type { DeskConfig, DeskState, Decision, StageId } from './types';

/** Versão das regras do Juiz — registrada em cada decisão e trade. Mude ao alterar a lógica. */
export const RULES_VERSION = 'juiz-v1';

export const DEFAULT_DESK_CONFIG: DeskConfig = {
  startBankroll: 50,
  sizePct: 8,
  maxEntryUsd: 10,
  minAgeMin: 2,
  maxAgeMin: 360,
  minMcap: 15_000,
  maxMcap: 2_000_000,
  minVol5m: 5_000,
  minLiqAmm: 10_000,
  allowCurve: true,
  minTxns5m: 40,
  maxBuySellRatio: 6,
  minLiqMcapPct: 5,
  skipScams: true,
  skipOperatorDiscarded: true,
  minSetup: 2,
  minPressure: 0.6,
  maxFakeCrowd: 0.4,
  maxExitRisk: 0.4,
  minWorth: 0.6,
  unknownSizeFactor: 0.5,
  dailyLossPct: 15,
  maxConsecutiveStops: 4,
  pauseAfterStopsMin: 30,
  minEdgeOverCosts: 1,
  maxDataAgeS: 45,
  stopPct: 6,
  trailPct: 12,
  trailArmPct: 10,
  volumeDeathPct: 25,
  maxHoldMin: 45,
  staleExitS: 90,
  platformFeePct: 1,
  priorityFeeUsd: 0.1,
  curveSlippagePct: 1.5,
  minSlippagePct: 0.5,
  benchSafetyMin: 24 * 60,
  benchLiquidityMin: 15,
  benchYoungMin: 5,
  benchNoSellsMin: 5,
  benchLostPickMin: 2,
  benchAfterStopMin: 60,
};

export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function freshDeskState(config: DeskConfig = DEFAULT_DESK_CONFIG, now = Date.now()): DeskState {
  return {
    config,
    running: false,
    bankroll: config.startBankroll,
    position: null,
    trades: [],
    equity: [{ t: now, v: config.startBankroll }],
    shadow: [],
    lockedUntil: null,
    pausedUntil: null,
    consecutiveStops: 0,
    dayKey: dayKey(now),
    dayStartEquity: config.startBankroll,
    vetoes: [],
    startedAt: null,
    resetAt: now,
  };
}

/** Dados ao vivo da sessão da mesa (não salvos). */
export const EMPTY_DESK_LIVE: {
  decisions: Decision[];
  funnel: Record<StageId, { in: number; out: number }>;
  candidates: number;
  lastEvalAt: number | null;
} = {
  decisions: [],
  funnel: { gratis: { in: 0, out: 0 }, trades: { in: 0, out: 0 }, fatos: { in: 0, out: 0 }, juiz: { in: 0, out: 0 }, escolha: { in: 0, out: 0 } },
  candidates: 0,
  lastEvalAt: null,
};
