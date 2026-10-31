// Mesa de Simulação — motor PURO (sem rede, sem store). Tudo aqui é testável.
// Código calcula → Juiz julga → Política aplica limiares → Risco veta → corretora de papel "executa".
import type { MarketObservation, TrackedToken } from '@/domain/types';
import { RULES_VERSION } from './defaults';
import type { DeskConfig, DeskSnapshot, DeskState, ExitReason, JudgeAnswers, Position, Regime, ShadowRecord, Trade } from './types';

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

// ---------- 1. estado (código) ----------

export function buildSnapshot(
  t: Pick<TrackedToken, 'address' | 'meta'>,
  o: MarketObservation,
  prev: MarketObservation | null,
  extra: { presetsFired: number; scam: boolean; operatorDiscarded: boolean },
): DeskSnapshot {
  const w5 = o.windows['5m'];
  const w1 = o.windows['1h'];
  const txns = w5.buys != null && w5.sells != null ? w5.buys + w5.sells : null;
  const prevVol = prev?.windows['5m'].volumeUsd ?? null;
  return {
    token: t.address,
    pair: o.pairAddress,
    symbol: t.meta.symbol,
    at: o.observedAt,
    curve: o.dexId === 'pumpfun',
    priceUsd: o.priceUsd,
    mcap: o.marketCapUsd,
    liq: o.liquidityUsd,
    ageMin: o.pairCreatedAt != null ? (o.observedAt - o.pairCreatedAt) / 60_000 : null,
    vol5m: w5.volumeUsd,
    vol1h: w1.volumeUsd,
    buys5m: w5.buys,
    sells5m: w5.sells,
    txns5m: txns,
    chg5m: w5.priceChangePct,
    chg1h: w1.priceChangePct,
    buyShare5m: txns ? (w5.buys ?? 0) / txns : null,
    volAccel: w5.volumeUsd != null && prevVol != null && prevVol > 0 ? w5.volumeUsd / prevVol : null,
    liqMcap: o.liquidityUsd != null && o.marketCapUsd ? o.liquidityUsd / o.marketCapUsd : null,
    avgTradeUsd: w5.volumeUsd != null && txns ? w5.volumeUsd / txns : null,
    presetsFired: extra.presetsFired,
    scam: extra.scam,
    operatorDiscarded: extra.operatorDiscarded,
  };
}

// ---------- 2. funil (fatos matam antes do julgamento) ----------

export interface StageResult {
  ok: boolean;
  reason: string;
  benchMin?: number;
}
const pass: StageResult = { ok: true, reason: '' };
const kill = (reason: string, benchMin?: number): StageResult => ({ ok: false, reason, benchMin });
const usd = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(0)}`);

export function freeCut(s: DeskSnapshot, c: DeskConfig): StageResult {
  if (s.curve && !c.allowCurve) return kill('na bonding curve (desligado nas regras)', 10);
  if (s.ageMin == null) return kill('idade desconhecida', c.benchYoungMin);
  if (s.ageMin < c.minAgeMin) return kill(`jovem demais (${s.ageMin.toFixed(1)} min)`, c.benchYoungMin);
  if (s.ageMin > c.maxAgeMin) return kill(`velho demais (${Math.round(s.ageMin)} min)`, 120);
  if (s.mcap == null) return kill('MC desconhecido', c.benchLiquidityMin);
  if (s.mcap < c.minMcap || s.mcap > c.maxMcap) return kill(`MC ${usd(s.mcap)} fora da faixa`, c.benchLiquidityMin);
  if (s.vol5m == null || s.vol5m < c.minVol5m) return kill(`volume 5m ${s.vol5m == null ? 'desconhecido' : usd(s.vol5m)} baixo`, c.benchYoungMin);
  if (!s.curve && (s.liq == null || s.liq < c.minLiqAmm)) return kill(`liquidez ${s.liq == null ? 'desconhecida' : usd(s.liq)} baixa`, c.benchLiquidityMin);
  if (s.priceUsd == null || s.priceUsd <= 0) return kill('preço desconhecido', c.benchYoungMin);
  return pass;
}

export function tradeCut(s: DeskSnapshot, c: DeskConfig): StageResult {
  if (s.txns5m == null) return kill('trades desconhecidos', c.benchNoSellsMin);
  if (s.txns5m < c.minTxns5m) return kill(`só ${s.txns5m} trades em 5m`, c.benchNoSellsMin);
  if (s.sells5m === 0) return kill('só compras, nenhuma venda', c.benchNoSellsMin);
  if (s.buys5m != null && s.sells5m != null && s.sells5m > 0 && s.buys5m / s.sells5m > c.maxBuySellRatio)
    return kill(`compras/vendas ${(s.buys5m / s.sells5m).toFixed(1)} (unilateral demais)`, c.benchNoSellsMin);
  return pass;
}

export function factsCut(s: DeskSnapshot, c: DeskConfig): StageResult {
  if (c.skipScams && s.scam) return kill('marcado como SCAM', c.benchSafetyMin);
  if (c.skipOperatorDiscarded && s.operatorDiscarded) return kill('descartado no Operadores', c.benchSafetyMin);
  if (!s.curve && s.liqMcap != null && s.liqMcap * 100 < c.minLiqMcapPct) return kill(`liquidez só ${(s.liqMcap * 100).toFixed(1)}% do MC`, c.benchLiquidityMin);
  return pass;
}

// ---------- 3. juiz (perguntas com resposta tipada; regras fixas v1) ----------

export function judge(s: DeskSnapshot): JudgeAnswers {
  // Escolha: regime
  let regime: Regime = 'outro';
  if (s.chg5m != null) {
    if (s.chg5m > 3 && (s.buyShare5m == null || s.buyShare5m >= 0.5) && (s.chg1h == null || s.chg1h > -10)) regime = 'tendencia';
    else if (Math.abs(s.chg5m) <= 3) regime = 'lateral';
    else if (Math.abs(s.chg5m) >= 20) regime = 'caotico';
  }
  // Sim/Não: pressão compradora crescendo?
  let pressure: number | null = null;
  if (s.buyShare5m != null || s.volAccel != null) {
    const a = s.buyShare5m != null ? 6 * (s.buyShare5m - 0.5) : 0;
    const b = s.volAccel != null && s.volAccel > 0 ? 1.5 * Math.log(s.volAccel) : 0;
    pressure = sigmoid(a + b);
  }
  // Nota 0–3: bate com o setup (presets/indicadores que alertaram)?
  const setup = Math.min(3, s.presetsFired);
  // Sim/Não: multidão falsa / volume de robô?
  let fakeCrowd: number | null = null;
  if (s.avgTradeUsd != null) {
    fakeCrowd = s.avgTradeUsd < 15 ? 0.7 : s.avgTradeUsd < 30 ? 0.45 : 0.15;
    if (s.buyShare5m != null && s.buyShare5m > 0.85) fakeCrowd += 0.2;
    fakeCrowd = clamp(fakeCrowd);
  }
  // Sim/Não: risco de ficar sem saída?
  let exitRisk: number | null;
  if (s.curve) exitRisk = 0.25; // a curva sempre aceita venda; o risco é o preço, não a saída
  else if (s.liqMcap == null) exitRisk = null;
  else exitRisk = s.liqMcap < 0.08 ? 0.7 : s.liqMcap < 0.15 ? 0.45 : 0.2;
  // Sim/Não: vale a pena?
  const pv = pressure ?? 0.5;
  const fv = fakeCrowd ?? 0.5;
  const ev = exitRisk ?? 0.5;
  let worth = 0.25 * (setup / 3) + 0.35 * pv + 0.2 * (1 - fv) + 0.2 * (1 - ev);
  if (regime !== 'tendencia') worth *= 0.6;
  return { regime, pressure, setup, fakeCrowd, exitRisk, worth: clamp(worth), rulesVersion: RULES_VERSION };
}

// ---------- 4. política (limiares em código) ----------

export interface PolicyResult {
  enter: boolean;
  reason: string;
  sizeFactor: number;
}

export function policy(a: JudgeAnswers, c: DeskConfig): PolicyResult {
  const no = (reason: string): PolicyResult => ({ enter: false, reason, sizeFactor: 0 });
  if (a.regime !== 'tendencia') return no(`regime ${a.regime}`);
  if (a.setup < c.minSetup) return no(`setup ${a.setup}/3`);
  if (a.pressure != null && a.pressure < c.minPressure) return no(`pressão ${a.pressure.toFixed(2)}`);
  if (a.fakeCrowd != null && a.fakeCrowd > c.maxFakeCrowd) return no(`multidão falsa ${a.fakeCrowd.toFixed(2)}`);
  if (a.exitRisk != null && a.exitRisk > c.maxExitRisk) return no(`risco de saída ${a.exitRisk.toFixed(2)}`);
  if (a.worth == null || a.worth < c.minWorth) return no(`vale a pena ${(a.worth ?? 0).toFixed(2)}`);
  const unknown = [a.pressure, a.fakeCrowd, a.exitRisk].some((x) => x == null);
  return { enter: true, reason: `vale ${a.worth.toFixed(2)}`, sizeFactor: unknown ? c.unknownSizeFactor : 1 };
}

// ---------- 5. custos e corretora de papel ----------

/** Slippage por lado, em %. Curva: taxa fixa da regra. AMM: impacto ≈ 2 × tamanho ÷ liquidez. */
export function slippagePct(sizeUsd: number, curve: boolean, liq: number | null, c: DeskConfig): number {
  if (curve || liq == null || liq <= 0) return Math.max(c.minSlippagePct, c.curveSlippagePct);
  return Math.max(c.minSlippagePct, ((2 * sizeUsd) / liq) * 100);
}

/** Custo estimado da ida e volta, em % do tamanho (taxas + prioridade + slippage). */
export function roundTripCostPct(sizeUsd: number, curve: boolean, liq: number | null, c: DeskConfig): number {
  if (sizeUsd <= 0) return Infinity;
  return 2 * c.platformFeePct + ((2 * c.priorityFeeUsd) / sizeUsd) * 100 + 2 * slippagePct(sizeUsd, curve, liq, c);
}

export function entrySize(bankroll: number, c: DeskConfig, sizeFactor: number): number {
  return Math.max(0, Math.min(c.maxEntryUsd, (bankroll * c.sizePct) / 100) * sizeFactor);
}

export function openPosition(s: DeskSnapshot, marketPrice: number, sizeUsd: number, answers: JudgeAnswers, c: DeskConfig, now: number): Position {
  const slip = slippagePct(sizeUsd, s.curve, s.liq, c);
  const entryPrice = marketPrice * (1 + slip / 100);
  return {
    id: `p_${now.toString(36)}`,
    token: s.token,
    pair: s.pair,
    symbol: s.symbol,
    curve: s.curve,
    openedAt: now,
    entryPrice,
    marketEntryPrice: marketPrice,
    sizeUsd,
    tokens: sizeUsd / entryPrice,
    entryCosts: (sizeUsd * c.platformFeePct) / 100 + c.priorityFeeUsd,
    peakPrice: marketPrice,
    lastPrice: marketPrice,
    lastAt: now,
    peakVol5m: s.vol5m,
    lowVolReads: 0,
    answers,
    path: [{ t: now, p: marketPrice }],
  };
}

export function closePosition(p: Position, marketPrice: number, liq: number | null, reason: ExitReason, c: DeskConfig, now: number, extraSlipPct = 0): Trade {
  const slip = slippagePct(p.sizeUsd, p.curve, liq, c) + extraSlipPct;
  const exitPrice = marketPrice * (1 - slip / 100);
  const proceeds = p.tokens * exitPrice;
  const exitCosts = (proceeds * c.platformFeePct) / 100 + c.priorityFeeUsd;
  const costs = p.entryCosts + exitCosts;
  const pnl = proceeds - p.sizeUsd - costs;
  return {
    id: `t_${now.toString(36)}_${p.token.slice(0, 4)}`,
    token: p.token,
    symbol: p.symbol,
    openedAt: p.openedAt,
    closedAt: now,
    sizeUsd: p.sizeUsd,
    entryPrice: p.entryPrice,
    exitPrice,
    grossPnl: proceeds - p.sizeUsd,
    costs,
    pnl,
    pnlPct: (pnl / p.sizeUsd) * 100,
    reason,
    peakPct: (p.peakPrice / p.marketEntryPrice - 1) * 100,
    worth: p.answers.worth,
    rulesVersion: p.answers.rulesVersion,
  };
}

/** Valor da posição se fechasse agora (para o patrimônio). */
export function positionValue(p: Position, c: DeskConfig): number {
  const exit = p.lastPrice * (1 - slippagePct(p.sizeUsd, p.curve, null, c) / 100);
  const proceeds = p.tokens * exit;
  return proceeds - (proceeds * c.platformFeePct) / 100 - c.priorityFeeUsd;
}

// ---------- 6. saídas (por número) ----------

/** Atualiza a posição com um preço novo e diz se deve sair. */
export function updateAndCheckExit(p: Position, price: number, vol5m: number | null, now: number, c: DeskConfig): { pos: Position; exit: ExitReason | null } {
  const peakPrice = Math.max(p.peakPrice, price);
  let peakVol5m = p.peakVol5m;
  let lowVolReads = p.lowVolReads;
  if (vol5m != null) {
    peakVol5m = peakVol5m == null ? vol5m : Math.max(peakVol5m, vol5m);
    lowVolReads = peakVol5m > 0 && vol5m < (peakVol5m * c.volumeDeathPct) / 100 ? lowVolReads + 1 : 0;
  }
  const path = p.path.length && now - p.path[p.path.length - 1].t < 2000 ? p.path : [...p.path, { t: now, p: price }].slice(-600);
  const pos: Position = { ...p, peakPrice, peakVol5m, lowVolReads, lastPrice: price, lastAt: now, path };
  const base = p.marketEntryPrice;
  let exit: ExitReason | null = null;
  if (price <= base * (1 - c.stopPct / 100)) exit = 'stop';
  else if (peakPrice >= base * (1 + c.trailArmPct / 100) && price <= peakPrice * (1 - c.trailPct / 100)) exit = 'trailing';
  else if (lowVolReads >= 2) exit = 'volume';
  else if (now - p.openedAt >= c.maxHoldMin * 60_000) exit = 'tempo';
  return { pos, exit };
}

/** Linhas para o gráfico da posição. */
export function positionLevels(p: Position, c: DeskConfig) {
  const armed = p.peakPrice >= p.marketEntryPrice * (1 + c.trailArmPct / 100);
  return {
    entry: p.marketEntryPrice,
    stop: p.marketEntryPrice * (1 - c.stopPct / 100),
    trail: armed ? p.peakPrice * (1 - c.trailPct / 100) : null,
    arm: p.marketEntryPrice * (1 + c.trailArmPct / 100),
    peak: p.peakPrice,
  };
}

// ---------- 7. risco (veto fixo, ninguém vota) ----------

export function riskVeto(st: DeskState, s: DeskSnapshot, sizeUsd: number, now: number): string | null {
  const c = st.config;
  if (!st.running) return 'mesa pausada';
  if (st.position) return 'já existe uma posição aberta';
  if (st.lockedUntil && now < st.lockedUntil) return `perda diária de ${c.dailyLossPct}% atingida — mesa travada`;
  if (st.pausedUntil && now < st.pausedUntil) return `${c.maxConsecutiveStops} stops seguidos — pausa`;
  if (now - s.at > c.maxDataAgeS * 1000) return `dado com ${Math.round((now - s.at) / 1000)}s (velho)`;
  if (sizeUsd < 1) return 'banca insuficiente';
  const cost = roundTripCostPct(sizeUsd, s.curve, s.liq, c);
  if (c.trailArmPct < cost * c.minEdgeOverCosts) return `custo da ida e volta ${cost.toFixed(1)}% maior que o ganho mínimo esperado (${c.trailArmPct}%)`;
  return null;
}

// ---------- 8. métricas ----------

export interface DeskStats {
  trades: number;
  wins: number;
  losses: number;
  winRate: number | null;
  totalPnl: number;
  todayPnl: number;
  avgWin: number | null;
  avgLoss: number | null;
  profitFactor: number | null;
  fees: number;
  best: Trade | null;
  worst: Trade | null;
  avgHoldMin: number | null;
  maxDrawdownPct: number;
  byReason: Record<string, number>;
}

export function deskStats(trades: Trade[], equity: { t: number; v: number }[], dayStart: number): DeskStats {
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const sum = (a: Trade[]) => a.reduce((s, t) => s + t.pnl, 0);
  const grossWin = sum(wins);
  const grossLoss = -sum(losses);
  let peak = -Infinity;
  let mdd = 0;
  for (const e of equity) {
    peak = Math.max(peak, e.v);
    if (peak > 0) mdd = Math.max(mdd, ((peak - e.v) / peak) * 100);
  }
  const byReason: Record<string, number> = {};
  for (const t of trades) byReason[t.reason] = (byReason[t.reason] ?? 0) + 1;
  const sorted = [...trades].sort((a, b) => b.pnl - a.pnl);
  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRate: trades.length ? (wins.length / trades.length) * 100 : null,
    totalPnl: sum(trades),
    todayPnl: sum(trades.filter((t) => t.closedAt >= dayStart)),
    avgWin: wins.length ? grossWin / wins.length : null,
    avgLoss: losses.length ? -grossLoss / losses.length : null,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : wins.length ? Infinity : null,
    fees: trades.reduce((s, t) => s + t.costs, 0),
    best: sorted[0] ?? null,
    worst: sorted[sorted.length - 1] ?? null,
    avgHoldMin: trades.length ? trades.reduce((s, t) => s + (t.closedAt - t.openedAt), 0) / trades.length / 60_000 : null,
    maxDrawdownPct: mdd,
    byReason,
  };
}

export interface CalibrationBucket {
  from: number;
  to: number;
  n: number;
  hitRate: number | null; // % que estava acima do preço de entrada 15 min depois
  avgRet15: number | null;
}

/** "Vale a pena" × resultado real 15 min depois (shadow). */
export function calibration(records: ShadowRecord[]): { buckets: CalibrationBucket[]; brier: number | null; n: number } {
  const done = records.filter((r): r is ShadowRecord & { ret15: number; worth: number } => r.ret15 != null && r.worth != null);
  const edges = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0001];
  const buckets: CalibrationBucket[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const inB = done.filter((r) => r.worth >= edges[i] && r.worth < edges[i + 1]);
    buckets.push({
      from: edges[i],
      to: Math.min(1, edges[i + 1]),
      n: inB.length,
      hitRate: inB.length ? (inB.filter((r) => r.ret15 > 0).length / inB.length) * 100 : null,
      avgRet15: inB.length ? inB.reduce((s, r) => s + r.ret15, 0) / inB.length : null,
    });
  }
  const brier = done.length ? done.reduce((s, r) => s + (r.worth - (r.ret15 > 0 ? 1 : 0)) ** 2, 0) / done.length : null;
  return { buckets, brier, n: done.length };
}
