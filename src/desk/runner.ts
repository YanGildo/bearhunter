// Mesa de Simulação — execução contínua (só admin, só com a aba aberta).
// Recebe cada observação do coletor, passa pelo funil → juiz → política → risco
// e "executa" na corretora de papel. Nada aqui envia ordem real.
import { collector } from '@/collector/collector';
import type { MarketObservation, TrackedToken } from '@/domain/types';
import { onTick } from '@/services/clock';
import { useAuth } from '@/state/auth';
import { getState, useStore, type DeskLive } from '@/state/store';
import { dayKey, freshDeskState } from './defaults';
import {
  buildSnapshot,
  closePosition,
  entrySize,
  factsCut,
  freeCut,
  judge,
  openPosition,
  policy,
  positionValue,
  riskVeto,
  tradeCut,
  updateAndCheckExit,
  type PolicyResult,
} from './engine';
import { deskHooks } from './hooks';
import type { Decision, DeskSnapshot, DeskState, ExitReason, JudgeAnswers, ShadowRecord, StageId } from './types';

interface Candidate {
  s: DeskSnapshot;
  answers: JudgeAnswers;
  pol: PolicyResult;
}

const FAST_POLL_MS = 5000;
const SHADOW_DEDUPE_MS = 10 * 60_000;

function nextMidnight(now: number) {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

class DeskRunner {
  private inited = false;
  private bench = new Map<string, { until: number; reason: string }>();
  private candidates = new Map<string, Candidate>();
  private lastShadowAt = new Map<string, number>();
  private lastFastPoll = 0;
  private fastInflight = false;
  private opening = false;
  private lastEquityAt = 0;
  private lastVetoText = '';
  private lastVetoAt = 0;
  private stopTick: (() => void) | null = null;
  private initAt = Date.now();

  /** Só o admin (ou o modo local, sem login) usa a mesa. */
  allowed(): boolean {
    const a = useAuth.getState();
    return a.status === 'local' || (a.status === 'active' && !!a.profile?.is_admin);
  }

  init() {
    if (this.inited) return;
    this.inited = true;
    this.initAt = Date.now();
    deskHooks.onObservation = (t, o, hist) => {
      if (!this.allowed()) return;
      this.onObservation(t, o, hist);
    };
    this.stopTick = onTick(() => {
      if (this.allowed()) this.tick();
    });
  }

  // ---------- controles da tela ----------

  start() {
    this.patch((d) => ({ ...d, running: true, startedAt: d.startedAt ?? Date.now() }));
  }
  pause() {
    this.patch((d) => ({ ...d, running: false }));
    this.clearCandidates();
  }
  reset() {
    const cfg = getState().desk.config;
    this.bench.clear();
    this.clearCandidates();
    this.lastShadowAt.clear();
    useStore.setState({ desk: freshDeskState(cfg), deskLive: { ...emptyLive() } });
  }
  closeNow() {
    const p = getState().desk.position;
    if (!p) return;
    const liq = getState().tokens[p.token]?.lastObservation?.liquidityUsd ?? null;
    this.close('manual', p.lastPrice, liq, 0);
  }
  setConfig(patch: Partial<DeskState['config']>) {
    this.patch((d) => ({ ...d, config: { ...d.config, ...patch } }));
  }

  // ---------- ciclo ----------

  private onObservation(t: TrackedToken, o: MarketObservation, hist: MarketObservation[]) {
    const d = getState().desk;
    if (d.position && d.position.token === t.address) this.onPositionPrice(o);
    if (!d.running) return;
    const now = Date.now();
    const b = this.bench.get(t.address);
    if (b && b.until > now) return;
    if (b) this.bench.delete(t.address);

    const st = getState();
    const presetsFired = new Set(
      st.alerts.filter((a) => a.tokenAddress === t.address && a.direction === 'buy' && !a.isTest && now - a.detectedAt <= 120_000).map((a) => a.preset),
    ).size;
    const s = buildSnapshot(t, o, hist.length ? hist[hist.length - 1] : null, {
      presetsFired,
      scam: !!st.scams[t.address],
      operatorDiscarded: !!st.operator.discarded[t.address],
    });
    const c = d.config;
    const live = { ...st.deskLive, funnel: { ...st.deskLive.funnel }, lastEvalAt: now };
    const count = (stage: StageId, out: boolean) => {
      const f = live.funnel[stage];
      live.funnel[stage] = { in: f.in + 1, out: f.out + (out ? 1 : 0) };
    };
    const reject = (stage: StageId, reason: string, benchMin?: number, answers?: JudgeAnswers) => {
      count(stage, true);
      if (benchMin) this.bench.set(t.address, { until: now + benchMin * 60_000, reason });
      // o feed mostra só quem passou do corte grátis (senão vira uma enxurrada)
      if (stage !== 'gratis') live.decisions = [decision(s, stage, false, reason, answers), ...live.decisions].slice(0, 200);
      useStore.setState({ deskLive: live });
    };

    const r1 = freeCut(s, c);
    if (!r1.ok) return reject('gratis', r1.reason, r1.benchMin);
    count('gratis', false);
    const r2 = tradeCut(s, c);
    if (!r2.ok) return reject('trades', r2.reason, r2.benchMin);
    count('trades', false);
    const r3 = factsCut(s, c);
    if (!r3.ok) return reject('fatos', r3.reason, r3.benchMin);
    count('fatos', false);
    const answers = judge(s);
    const pol = policy(answers, c);
    if (!pol.enter) return reject('juiz', `juiz: ${pol.reason}`, c.benchLostPickMin, answers);
    count('juiz', false);

    this.recordShadow(s, answers, now);
    this.candidates.set(t.address, { s, answers, pol });
    live.candidates = this.candidates.size;
    useStore.setState({ deskLive: live });
  }

  private tick() {
    const now = Date.now();
    let d = getState().desk;
    // virada do dia: zera a trava diária
    const dk = dayKey(now);
    if (d.dayKey !== dk) {
      this.patch((x) => ({ ...x, dayKey: dk, dayStartEquity: this.equityOf(x), lockedUntil: null }));
      d = getState().desk;
    }
    // posição aberta: consulta rápida + saída por falta de dados
    if (d.position) {
      if (now - this.lastFastPoll >= FAST_POLL_MS && !this.fastInflight) void this.fastPoll(d.position.token, d.position.pair);
      // ao reabrir a aba, primeiro busca o preço atual; só depois vale a regra de "dados pararam"
      if (now - this.initAt > d.config.staleExitS * 1000 && now - d.position.lastAt > d.config.staleExitS * 1000) {
        this.close('sem_dados', d.position.lastPrice, null, d.config.curveSlippagePct);
      }
    }
    // escolha: 1 ou nenhum entre os candidatos do ciclo
    if (d.running && !d.position && !this.opening && this.candidates.size) this.pick(now);
    else if (d.position && this.candidates.size) {
      for (const cand of this.candidates.values()) this.logDecision(cand.s, 'escolha', true, 'passaria — já há uma posição aberta', cand.answers);
      this.clearCandidates();
    }
    // trava por perda diária
    if (d.running && !d.lockedUntil) {
      const eq = this.equityOf(d);
      if (d.dayStartEquity > 0 && ((eq - d.dayStartEquity) / d.dayStartEquity) * 100 <= -d.config.dailyLossPct) {
        this.patch((x) => ({ ...x, lockedUntil: nextMidnight(now) }));
        this.veto(`Perda do dia passou de ${d.config.dailyLossPct}% — mesa travada até 00:00`);
      }
    }
    // shadow: mede o resultado 5/15/60 min depois
    if (now % 15_000 < 1000) this.updateShadow(now);
    // curva do patrimônio
    if (now - this.lastEquityAt >= 60_000) {
      this.lastEquityAt = now;
      this.pushEquity(now);
    }
  }

  private pick(now: number) {
    const list = [...this.candidates.values()].filter((c) => now - c.s.at <= getState().desk.config.maxDataAgeS * 1000);
    this.clearCandidates();
    if (!list.length) return;
    list.sort((a, b) => (b.answers.worth ?? 0) - (a.answers.worth ?? 0));
    const [best, ...rest] = list;
    const d = getState().desk;
    for (const r of rest) {
      this.bench.set(r.s.token, { until: now + d.config.benchLostPickMin * 60_000, reason: 'perdeu na escolha' });
      this.logDecision(r.s, 'escolha', false, `perdeu na escolha para $${best.s.symbol ?? '?'}`, r.answers);
    }
    const size = entrySize(d.bankroll, d.config, best.pol.sizeFactor);
    const veto = riskVeto(d, best.s, size, now);
    if (veto) {
      this.veto(`$${best.s.symbol ?? '?'}: ${veto}`);
      this.logDecision(best.s, 'escolha', false, `risco: ${veto}`, best.answers);
      return;
    }
    void this.open(best, size);
  }

  /** Entra no preço da PRÓXIMA leitura (simula a demora real), não no preço do sinal. */
  private async open(c: Candidate, size: number) {
    this.opening = true;
    try {
      const o = await this.fetchOne(c.s.token, c.s.pair);
      const d = getState().desk;
      const now = Date.now();
      if (!d.running || d.position) return;
      if (!o || o.priceUsd == null || o.priceUsd <= 0) {
        this.logDecision(c.s, 'escolha', false, 'sem preço na hora de entrar', c.answers);
        return;
      }
      const s = { ...c.s, liq: o.liquidityUsd ?? c.s.liq, vol5m: o.windows['5m'].volumeUsd ?? c.s.vol5m };
      const pos = openPosition(s, o.priceUsd, size, c.answers, d.config, now);
      this.patch((x) => ({ ...x, position: pos, bankroll: x.bankroll - size - pos.entryCosts }));
      this.logDecision(c.s, 'escolha', true, `ENTROU com $${size.toFixed(2)} (vale ${(c.answers.worth ?? 0).toFixed(2)})`, c.answers);
      this.pushEquity(now);
    } finally {
      this.opening = false;
    }
  }

  private async fastPoll(token: string, pair: string | null) {
    this.lastFastPoll = Date.now();
    this.fastInflight = true;
    try {
      const o = await this.fetchOne(token, pair);
      if (o) this.onPositionPrice(o);
    } finally {
      this.fastInflight = false;
    }
  }

  private async fetchOne(token: string, pair: string | null): Promise<MarketObservation | null> {
    try {
      const r = await collector.ds.fetchTokens([token], pair ? { [token]: pair } : {});
      return r.observations.find((x) => x.tokenAddress === token) ?? null;
    } catch {
      return null;
    }
  }

  private onPositionPrice(o: MarketObservation) {
    const d = getState().desk;
    const p = d.position;
    if (!p || o.tokenAddress !== p.token || o.priceUsd == null || o.priceUsd <= 0) return;
    if (o.observedAt < p.lastAt) return;
    const { pos, exit } = updateAndCheckExit(p, o.priceUsd, o.windows['5m'].volumeUsd, Date.now(), d.config);
    if (exit) {
      useStore.setState({ desk: { ...d, position: pos } });
      this.close(exit, o.priceUsd, o.liquidityUsd, 0);
    } else useStore.setState({ desk: { ...d, position: pos } });
  }

  private close(reason: ExitReason, price: number, liq: number | null, extraSlip: number) {
    const now = Date.now();
    const d = getState().desk;
    const p = d.position;
    if (!p) return;
    const t = closePosition(p, price, liq, reason, d.config, now, extraSlip);
    const stops = reason === 'stop' ? d.consecutiveStops + 1 : 0;
    const pause = stops >= d.config.maxConsecutiveStops;
    if (reason === 'stop') this.bench.set(p.token, { until: now + d.config.benchAfterStopMin * 60_000, reason: 'saiu no stop' });
    this.patch((x) => ({
      ...x,
      position: null,
      bankroll: x.bankroll + p.sizeUsd + p.entryCosts + t.pnl,
      trades: [t, ...x.trades].slice(0, 500),
      consecutiveStops: pause ? 0 : stops,
      pausedUntil: pause ? now + x.config.pauseAfterStopsMin * 60_000 : x.pausedUntil,
    }));
    if (pause) this.veto(`${d.config.maxConsecutiveStops} stops seguidos — pausa de ${d.config.pauseAfterStopsMin} min`);
    this.pushEquity(now);
  }

  // ---------- shadow ----------

  private recordShadow(s: DeskSnapshot, a: JudgeAnswers, now: number) {
    if (s.priceUsd == null) return;
    if (now - (this.lastShadowAt.get(s.token) ?? 0) < SHADOW_DEDUPE_MS) return;
    this.lastShadowAt.set(s.token, now);
    const r: ShadowRecord = { id: `s_${now.toString(36)}_${s.token.slice(0, 4)}`, at: now, token: s.token, symbol: s.symbol, price: s.priceUsd, worth: a.worth, pressure: a.pressure, ret5: null, ret15: null, ret60: null };
    this.patch((x) => ({ ...x, shadow: [r, ...x.shadow].slice(0, 1000) }));
  }

  private updateShadow(now: number) {
    const st = getState();
    let changed = false;
    const shadow = st.desk.shadow.map((r) => {
      if (r.ret60 != null || now - r.at > 2 * 3600_000) return r;
      const o = st.tokens[r.token]?.lastObservation;
      if (!o || o.priceUsd == null) return r;
      const ret = (o.priceUsd / r.price - 1) * 100;
      const age = now - r.at;
      const n = { ...r };
      if (n.ret5 == null && age >= 5 * 60_000) n.ret5 = ret;
      if (n.ret15 == null && age >= 15 * 60_000) n.ret15 = ret;
      if (n.ret60 == null && age >= 60 * 60_000) n.ret60 = ret;
      if (n.ret5 !== r.ret5 || n.ret15 !== r.ret15 || n.ret60 !== r.ret60) changed = true;
      return n;
    });
    if (changed) this.patch((x) => ({ ...x, shadow }));
  }

  // ---------- utilidades ----------

  equityOf(d: DeskState) {
    return d.bankroll + (d.position ? positionValue(d.position, d.config) : 0);
  }

  private pushEquity(now: number) {
    const d = getState().desk;
    const v = this.equityOf(d);
    const last = d.equity[d.equity.length - 1];
    if (last && Math.abs(last.v - v) < 0.005 && now - last.t < 10 * 60_000) return;
    this.patch((x) => ({ ...x, equity: [...x.equity, { t: now, v }].slice(-3000) }));
  }

  private veto(text: string) {
    const now = Date.now();
    if (text === this.lastVetoText && now - this.lastVetoAt < 60_000) return;
    this.lastVetoText = text;
    this.lastVetoAt = now;
    this.patch((x) => ({ ...x, vetoes: [{ at: now, text }, ...x.vetoes].slice(0, 100) }));
  }

  private logDecision(s: DeskSnapshot, stage: StageId, passed: boolean, reason: string, answers?: JudgeAnswers) {
    const live = getState().deskLive;
    const f = live.funnel[stage];
    const funnel = stage === 'escolha' ? { ...live.funnel, escolha: { in: f.in + 1, out: f.out + (passed && /ENTROU/.test(reason) ? 0 : 1) } } : live.funnel;
    useStore.setState({ deskLive: { ...live, funnel, decisions: [decision(s, stage, passed, reason, answers), ...live.decisions].slice(0, 200) } });
  }

  private clearCandidates() {
    this.candidates.clear();
    const live = getState().deskLive;
    if (live.candidates) useStore.setState({ deskLive: { ...live, candidates: 0 } });
  }

  private patch(fn: (d: DeskState) => DeskState) {
    useStore.setState({ desk: fn(getState().desk) });
  }

  stop() {
    this.stopTick?.();
  }
}

function decision(s: DeskSnapshot, stage: StageId, passed: boolean, reason: string, answers?: JudgeAnswers): Decision {
  return { id: `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), token: s.token, symbol: s.symbol, stage, passed, reason, answers, mcap: s.mcap };
}

function emptyLive(): DeskLive {
  return {
    decisions: [],
    funnel: { gratis: { in: 0, out: 0 }, trades: { in: 0, out: 0 }, fatos: { in: 0, out: 0 }, juiz: { in: 0, out: 0 }, escolha: { in: 0, out: 0 } },
    candidates: 0,
    lastEvalAt: null,
  };
}

export const deskRunner = new DeskRunner();
