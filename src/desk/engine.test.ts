import { describe, expect, it } from 'vitest';
import type { MarketObservation, WindowMetrics } from '@/domain/types';
import { DEFAULT_DESK_CONFIG as C, freshDeskState } from './defaults';
import {
  buildSnapshot,
  calibration,
  closePosition,
  deskStats,
  factsCut,
  freeCut,
  judge,
  openPosition,
  policy,
  riskVeto,
  roundTripCostPct,
  tradeCut,
  updateAndCheckExit,
} from './engine';
import { must } from '@/testing/must';

const T0 = 1_800_000_000_000;
const W = (v: Partial<WindowMetrics> = {}): WindowMetrics => ({ volumeUsd: null, buys: null, sells: null, priceChangePct: null, ...v });
function obs(o: Partial<MarketObservation> & { w5?: Partial<WindowMetrics>; h1?: Partial<WindowMetrics> } = {}): MarketObservation {
  return {
    tokenAddress: 'TOK',
    pairAddress: 'PAIR',
    dexId: 'pumpswap',
    quoteSymbol: 'SOL',
    source: 't',
    observedAt: T0,
    priceUsd: 0.001,
    priceNative: null,
    marketCapUsd: 100_000,
    mcapBasis: 'reported',
    fdvUsd: null,
    liquidityUsd: 30_000,
    pairCreatedAt: T0 - 30 * 60_000,
    boostsActive: null,
    ...o,
    windows: { '5m': W(o.w5), '1h': W(o.h1), '6h': W(), '24h': W() },
  };
}
const meta = { address: 'TOK', meta: { address: 'TOK', name: 'T', symbol: 'TOK', imageUrl: null, websites: [], socials: [] } };
const extra = { presetsFired: 2, scam: false, operatorDiscarded: false };
const good = () =>
  buildSnapshot(meta, obs({ w5: { volumeUsd: 20_000, buys: 140, sells: 60, priceChangePct: 12 }, h1: { priceChangePct: 30 } }), obs({ w5: { volumeUsd: 10_000 } }), extra);

describe('funil', () => {
  it('par bom passa as 3 etapas de fatos', () => {
    const s = good();
    expect(freeCut(s, C).ok).toBe(true);
    expect(tradeCut(s, C).ok).toBe(true);
    expect(factsCut(s, C).ok).toBe(true);
  });
  it('corte grátis mata jovem demais com castigo curto', () => {
    const s = { ...good(), ageMin: 1 };
    const r = freeCut(s, C);
    expect(r.ok).toBe(false);
    expect(r.benchMin).toBe(C.benchYoungMin);
  });
  it('liquidez desconhecida em AMM não vira zero: rejeita com motivo', () => {
    expect(freeCut({ ...good(), liq: null }, C).reason).toMatch(/desconhecida/);
  });
  it('na curva a liquidez nula é aceita', () => {
    expect(freeCut({ ...good(), liq: null, curve: true }, C).ok).toBe(true);
  });
  it('só compras é rejeitado', () => {
    expect(tradeCut({ ...good(), sells5m: 0 }, C).ok).toBe(false);
  });
  it('scam marcado tem castigo longo', () => {
    expect(factsCut({ ...good(), scam: true }, C).benchMin).toBe(C.benchSafetyMin);
  });
});

describe('juiz + política', () => {
  it('tendência com pressão e setup entra', () => {
    const a = judge(good());
    expect(a.regime).toBe('tendencia');
    expect(must(a.pressure)).toBeGreaterThan(0.8);
    expect(policy(a, C).enter).toBe(true);
  });
  it('preço caindo não é tendência e não entra', () => {
    const s = { ...good(), chg5m: -8 };
    expect(judge(s).regime).not.toBe('tendencia');
    expect(policy(judge(s), C).enter).toBe(false);
  });
  it('dado desconhecido reduz o tamanho, não pula', () => {
    const s = { ...good(), avgTradeUsd: null };
    const p = policy(judge(s), C);
    expect(p.enter).toBe(true);
    expect(p.sizeFactor).toBe(C.unknownSizeFactor);
  });
});

describe('corretora de papel e saídas', () => {
  it('ida e volta sem mudança de preço dá prejuízo (taxas)', () => {
    const s = good();
    const p = openPosition(s, 0.001, 4, judge(s), C, T0);
    const t = closePosition(p, 0.001, s.liq, 'manual', C, T0 + 60_000);
    expect(t.pnl).toBeLessThan(0);
    expect(t.costs).toBeGreaterThan(0.2);
  });
  it('stop em −6% do preço observado', () => {
    const s = good();
    const p = openPosition(s, 0.001, 4, judge(s), C, T0);
    expect(updateAndCheckExit(p, 0.00094, 20_000, T0 + 5000, C).exit).toBe('stop');
  });
  it('trailing só liga depois de +10% e sai 12% abaixo do topo', () => {
    const s = good();
    let p = openPosition(s, 0.001, 4, judge(s), C, T0);
    p = updateAndCheckExit(p, 0.0015, 20_000, T0 + 5000, C).pos;
    const r = updateAndCheckExit(p, 0.0013, 20_000, T0 + 10_000, C);
    expect(r.exit).toBe('trailing');
    const t = closePosition(r.pos, 0.0013, s.liq, 'trailing', C, T0 + 10_000);
    expect(t.pnl).toBeGreaterThan(0);
    expect(Math.round(t.peakPct)).toBe(50);
  });
  it('volume morreu em 2 leituras seguidas', () => {
    const s = good();
    let p = openPosition(s, 0.001, 4, judge(s), C, T0);
    p = updateAndCheckExit(p, 0.00101, 3000, T0 + 5000, C).pos;
    expect(updateAndCheckExit(p, 0.00101, 3000, T0 + 10_000, C).exit).toBe('volume');
  });
});

describe('risco', () => {
  it('veta com posição aberta, mesa travada ou dado velho', () => {
    const st = { ...freshDeskState(C, T0), running: true };
    const s = good();
    expect(riskVeto(st, s, 4, T0)).toBeNull();
    expect(riskVeto({ ...st, lockedUntil: T0 + 1000 }, s, 4, T0)).toMatch(/perda diária/);
    expect(riskVeto(st, s, 4, T0 + 60_000)).toMatch(/velho/);
    const p = openPosition(s, 0.001, 4, judge(s), C, T0);
    expect(riskVeto({ ...st, position: p }, s, 4, T0)).toMatch(/posição aberta/);
  });
  it('entrada pequena demais não paga as taxas', () => {
    const st = { ...freshDeskState(C, T0), running: true };
    expect(roundTripCostPct(1.5, true, null, C)).toBeGreaterThan(10);
    expect(riskVeto(st, { ...good(), curve: true, liq: null }, 1.5, T0)).toMatch(/custo/);
  });
});

describe('métricas', () => {
  it('placar e calibração', () => {
    const s = good();
    const p = openPosition(s, 0.001, 4, judge(s), C, T0);
    const win = closePosition({ ...p, peakPrice: 0.0015 }, 0.0014, s.liq, 'trailing', C, T0 + 60_000);
    const loss = closePosition(p, 0.0009, s.liq, 'stop', C, T0 + 120_000);
    const st = deskStats([win, loss], [{ t: T0, v: 50 }, { t: T0 + 1, v: 52 }, { t: T0 + 2, v: 49 }], T0);
    expect(st.trades).toBe(2);
    expect(st.winRate).toBe(50);
    expect(must(st.profitFactor)).toBeGreaterThan(1);
    expect(st.maxDrawdownPct).toBeCloseTo((3 / 52) * 100, 1);
    const cal = calibration([
      { id: '1', at: T0, token: 'a', symbol: null, price: 1, worth: 0.75, pressure: 0.8, ret5: 1, ret15: 5, ret60: null },
      { id: '2', at: T0, token: 'b', symbol: null, price: 1, worth: 0.72, pressure: 0.8, ret5: 1, ret15: -5, ret60: null },
    ]);
    expect(cal.n).toBe(2);
    expect(must(cal.buckets.find((b) => b.from === 0.7)).hitRate).toBe(50);
  });
});
