// Mesa de Simulação — tipos. Dinheiro fictício; nada aqui executa ordem real.

export type Regime = 'tendencia' | 'lateral' | 'caotico' | 'outro';
export type StageId = 'gratis' | 'trades' | 'fatos' | 'juiz' | 'escolha';
export type ExitReason = 'stop' | 'trailing' | 'volume' | 'tempo' | 'sem_dados' | 'manual';

export interface DeskConfig {
  // banca e tamanho
  startBankroll: number;
  sizePct: number; // % da banca por entrada
  maxEntryUsd: number;
  // funil 1: corte grátis
  minAgeMin: number;
  maxAgeMin: number;
  minMcap: number;
  maxMcap: number;
  minVol5m: number;
  minLiqAmm: number;
  allowCurve: boolean;
  // funil 2: trades
  minTxns5m: number;
  maxBuySellRatio: number;
  // funil 3: fatos
  minLiqMcapPct: number;
  skipScams: boolean;
  skipOperatorDiscarded: boolean;
  // política (limiares do juiz)
  minSetup: number; // 0..3
  minPressure: number;
  maxFakeCrowd: number;
  maxExitRisk: number;
  minWorth: number;
  unknownSizeFactor: number; // tamanho quando falta dado (0..1)
  // risco
  dailyLossPct: number; // trava a mesa (ex.: 15)
  maxConsecutiveStops: number;
  pauseAfterStopsMin: number;
  minEdgeOverCosts: number; // ganho mínimo esperado ÷ custos (ex.: 2)
  maxDataAgeS: number;
  // saídas
  stopPct: number; // ex.: 6 → −6%
  trailPct: number; // queda a partir do topo
  trailArmPct: number; // trailing liga depois desse ganho
  volumeDeathPct: number; // vol 5m < X% do pico desde a entrada
  maxHoldMin: number;
  staleExitS: number;
  // custos (por lado)
  platformFeePct: number;
  priorityFeeUsd: number;
  curveSlippagePct: number;
  minSlippagePct: number;
  // castigos (min)
  benchSafetyMin: number;
  benchLiquidityMin: number;
  benchYoungMin: number;
  benchNoSellsMin: number;
  benchLostPickMin: number;
  benchAfterStopMin: number;
}

/** Estado calculado por código para um par (o que o Juiz lê). null = desconhecido. */
export interface DeskSnapshot {
  token: string;
  pair: string | null;
  symbol: string | null;
  at: number;
  curve: boolean;
  priceUsd: number | null;
  mcap: number | null;
  liq: number | null;
  ageMin: number | null;
  vol5m: number | null;
  vol1h: number | null;
  buys5m: number | null;
  sells5m: number | null;
  txns5m: number | null;
  chg5m: number | null;
  chg1h: number | null;
  buyShare5m: number | null; // compras ÷ txns
  volAccel: number | null; // vol5m agora ÷ vol5m da leitura anterior
  liqMcap: number | null;
  avgTradeUsd: number | null;
  presetsFired: number; // presets/indicadores que alertaram este par nos últimos 2 min
  scam: boolean;
  operatorDiscarded: boolean;
}

export interface JudgeAnswers {
  regime: Regime;
  pressure: number | null;
  setup: number; // 0..3
  fakeCrowd: number | null;
  exitRisk: number | null;
  worth: number | null;
  rulesVersion: string;
}

export interface Decision {
  id: string;
  at: number;
  token: string;
  symbol: string | null;
  stage: StageId; // última etapa alcançada
  passed: boolean; // entrou (ou passaria, se havia posição aberta)
  reason: string;
  answers?: JudgeAnswers;
  mcap: number | null;
}

export interface Position {
  id: string;
  token: string;
  pair: string | null;
  symbol: string | null;
  curve: boolean;
  openedAt: number;
  entryPrice: number; // preço efetivo (com slippage)
  marketEntryPrice: number; // preço observado
  sizeUsd: number; // dinheiro aplicado (sem taxas)
  tokens: number;
  entryCosts: number;
  peakPrice: number;
  lastPrice: number;
  lastAt: number;
  peakVol5m: number | null;
  lowVolReads: number;
  answers: JudgeAnswers;
  path: { t: number; p: number }[]; // preços desde a entrada (para o gráfico)
}

export interface Trade {
  id: string;
  token: string;
  symbol: string | null;
  openedAt: number;
  closedAt: number;
  sizeUsd: number;
  entryPrice: number;
  exitPrice: number;
  grossPnl: number; // sem taxas
  costs: number; // taxas + prioridade (ida e volta); slippage já está nos preços
  pnl: number; // líquido
  pnlPct: number; // sobre o tamanho
  reason: ExitReason;
  peakPct: number; // maior ganho visto
  worth: number | null;
  rulesVersion: string;
}

export interface ShadowRecord {
  id: string;
  at: number;
  token: string;
  symbol: string | null;
  price: number;
  worth: number | null;
  pressure: number | null;
  ret5: number | null;
  ret15: number | null;
  ret60: number | null;
}

export interface BenchEntry {
  until: number;
  reason: string;
}

export interface DeskState {
  config: DeskConfig;
  running: boolean;
  bankroll: number; // caixa (sem a posição aberta)
  position: Position | null;
  trades: Trade[];
  equity: { t: number; v: number }[];
  shadow: ShadowRecord[];
  lockedUntil: number | null; // perda diária
  pausedUntil: number | null; // stops seguidos
  consecutiveStops: number;
  dayKey: string; // AAAA-MM-DD da trava diária
  dayStartEquity: number;
  vetoes: { at: number; text: string }[];
  startedAt: number | null;
  resetAt: number;
}
