// Coletor: roda no navegador enquanto o painel está aberto.
// Fonte externa → adapter → modelo interno → snapshots → motor de alertas → store → UI.
import { DexScreenerAdapter } from '@/adapters/dexscreener/client';
import { PumpPortalAdapter } from '@/adapters/pumpportal/stream';
import type { DiscoveredToken, MarketFetchResult } from '@/adapters/types';
import type { Alert, DiscoverySource, MarketObservation, PresetKey, TokenMeta, TrackedToken } from '@/domain/types';
import { getState, useStore } from '@/state/store';
import { wantImage } from './images';
import { deskHooks } from '@/desk/hooks';
import { store as db } from '@/storage/db';
import { onTick } from '@/services/clock';
import { Alerting } from './alerting';
import { baseIntervalS, hiVolThreshold, intervalFor, isProtected, isValidSolanaAddress, pruneContext, pruneDecision } from './universeRules';
import { HISTORY_MAX_MS, ObservationHistory, SNAPSHOT_RETENTION_MS } from './observationHistory';
import { Graveyard } from './graveyard';
import { TokenUniverse } from './tokenUniverse';
import { operatorHooks } from '@/operators/hooks';
import { log } from '@/services/log';
import { dropKey } from '@/lib/records';
export { DEXSCREENER_DEFAULT_BASE } from '@/adapters/dexscreener/client';
export type { SourceHealth } from '@/adapters/types';

const MAX_CONCURRENT = 4;

export { isValidSolanaAddress };

class Collector {
  readonly alerting = new Alerting();
  readonly ds = new DexScreenerAdapter(() => getState().prefs.dsBaseUrl);
  readonly pp = new PumpPortalAdapter(() => getState().prefs.netRoute ?? 'auto');
  private history = new ObservationHistory();
  private universe = new TokenUniverse({
    ds: this.ds,
    history: this.history,
    alerting: this.alerting,
    onTrendingLoaded: (at) => (this.lastTrendingAt = at),
  });
  private graveyard = new Graveyard(this.ds, (a, src, d) => this.addToken(a, src, d));
  private inflight = new Set<string>();
  private batches = 0;
  private tickTimer: (() => void) | null = null;
  private tickCount = 0;
  private lastTrendingAt = 0;
  private lastErrorFeedAt = 0;
  private booted: Promise<void> | null = null;

  // ---------- ciclo de vida ----------

  boot(): Promise<void> {
    if (!this.booted) this.booted = this.doBoot();
    return this.booted;
  }

  private async doBoot() {
    const s = getState();
    const tokens: Record<string, TrackedToken> = {};
    for (const t of s.savedTokens) tokens[t.address] = { ...t, lastObservation: null, lastFetchAt: null, status: 'waiting', zeroVolCycles: 0, fetchAttempts: 0, firstObservedMcap: t.firstObservedMcap ?? null };
    const alerts = await db.recentAlerts(500);
    this.alerting.seedLastAlerts(alerts);
    this.history.seed(await db.snapshotsSince(Date.now() - HISTORY_MAX_MS), (a) => !!tokens[a]);
    void db.pruneSnapshots(Date.now() - SNAPSHOT_RETENTION_MS);
    useStore.setState({ tokens, alerts });
    // Mantém a lista salva em dia quando favoritos/pastas mudam.
    useStore.subscribe((st, prev) => {
      if (st.favorites !== prev.favorites || st.folders !== prev.folders || st.myAlerts !== prev.myAlerts) this.syncSaved();
    });
  }

  async start() {
    await this.boot();
    if (getState().running) return;
    useStore.setState({ running: true });
    if (this.wantsPumpPortal()) this.pp.start((t) => this.onDiscovered(t));
    // relógio em Web Worker: continua batendo com a aba em segundo plano
    this.tickTimer = onTick(() => {
      this.tick();
      if (++this.tickCount % 2 === 0) this.syncHealth();
    });
    getState().pushFeed({ kind: 'info', text: 'Coleta iniciada' });
    this.tick();
    this.syncHealth();
  }

  stop() {
    useStore.setState({ running: false });
    this.pp.stop();
    this.tickTimer?.();
    this.tickTimer = null;
    void this.history.flush();
    getState().pushFeed({ kind: 'info', text: 'Coleta pausada' });
    this.syncHealth();
  }

  /** Reaplica as preferências de descoberta (liga/desliga o PumpPortal). */
  applyDiscoveryPrefs() {
    if (!getState().running) return;
    if (this.wantsPumpPortal()) this.pp.start((t) => this.onDiscovered(t));
    else this.pp.stop();
  }

  private wantsPumpPortal() {
    const s = getState();
    const opOn = s.operator.settings.enabled && operatorHooks.isEnabledForUser?.() !== false;
    return s.prefs.discoverNew || s.prefs.discoverMigrations || (opOn && (s.operator.settings.detectFastMigration || (!!s.prefs.pumpPortalKey && s.operator.wallets.length > 0)));
  }

  private syncHealth() {
    const health = [this.pp.health(), this.ds.health()];
    if (!getState().prefs.discoverNew && !getState().prefs.discoverMigrations) health[0] = { ...health[0], state: 'off', detail: 'desligado em Configurações' };
    const op = operatorHooks.health?.();
    if (op) health.push(op);
    useStore.setState({ health });
  }

  // ---------- universo de tokens ----------

  baseIntervalS(): number {
    return baseIntervalS();
  }

  isProtected(a: string): boolean {
    return isProtected(a);
  }

  syncSaved() {
    this.universe.syncSaved();
  }

  private onDiscovered(d: DiscoveredToken) {
    this.universe.onDiscovered(d);
  }

  addToken(address: string, discovery: DiscoverySource, d?: Partial<DiscoveredToken>): boolean {
    return this.universe.addToken(address, discovery, d);
  }

  removeToken(a: string) {
    this.universe.removeToken(a);
  }

  clearAuto() {
    this.universe.clearAuto();
  }

  loadTop() {
    return this.universe.loadTop();
  }

  refreshAll() {
    const tokens = { ...getState().tokens };
    for (const a of Object.keys(tokens)) tokens[a] = { ...tokens[a], lastFetchAt: null };
    useStore.setState({ tokens });
    this.tick();
  }

  getHistory(a: string): MarketObservation[] {
    return this.history.get(a);
  }

  search(q: string) {
    return this.ds.search(q);
  }

  // ---------- agendamento ----------

  private tick() {
    const s = getState();
    if (!s.running) return;
    const now = Date.now();
    if (s.prefs.discoverTrending && now - this.lastTrendingAt > 3 * 60_000) {
      this.lastTrendingAt = now;
      void this.loadTop();
    }
    const base = baseIntervalS();
    const due = Object.values(s.tokens).filter(
      (t) => !this.inflight.has(t.address) && (t.lastFetchAt == null || now - t.lastFetchAt >= intervalFor(t, base, now) * 1000),
    );
    if (due.length) {
      const prio = (t: TrackedToken) => (t.lastFetchAt == null ? 0 : 1) * 10 + (t.manual ? 0 : 1) + (t.hot ? 0 : 2) + (s.favorites.includes(t.address) ? 0 : 1);
      due.sort((x, y) => prio(x) - prio(y) || (x.lastFetchAt ?? 0) - (y.lastFetchAt ?? 0));
      const slots = Math.min(MAX_CONCURRENT - this.batches, this.ds.marketCapacity());
      const max = this.ds.maxBatch;
      for (let i = 0; i < slots && i * max < due.length; i++) {
        void this.fetchBatch(due.slice(i * max, (i + 1) * max).map((t) => t.address));
      }
    }
    this.history.flushIfDue(now);
    this.checkResort(now);
    this.graveyard.check(now);
  }

  private checkResort(now: number) {
    const s = getState();
    const every = s.prefs.autoResortS;
    if (every > 0 && now - s.lastResortAt >= every * 1000) useStore.setState({ lastResortAt: now });
  }

  private async fetchBatch(addrs: string[]) {
    this.batches++;
    addrs.forEach((a) => this.inflight.add(a));
    const tokens = getState().tokens;
    const current: Record<string, string> = {};
    for (const a of addrs) {
      const p = tokens[a]?.lastObservation?.pairAddress;
      if (p) current[a] = p;
    }
    try {
      const res = await this.ds.fetchTokens(addrs, current);
      this.apply(res, addrs);
    } catch (e) {
      const now = Date.now();
      const t = { ...getState().tokens };
      for (const a of addrs) if (t[a]) t[a] = { ...t[a], lastFetchAt: now };
      useStore.setState({ tokens: t });
      if (now - this.lastErrorFeedAt > 30_000) {
        this.lastErrorFeedAt = now;
        getState().pushFeed({ kind: 'error', text: `DexScreener: ${(e as Error).message}` });
      }
    } finally {
      addrs.forEach((a) => this.inflight.delete(a));
      this.batches--;
    }
  }

  // ---------- aplicação dos dados + motor ----------

  private apply(res: MarketFetchResult, addrs: string[]) {
    const now = Date.now();
    const s = getState();
    const tokens = { ...s.tokens };
    const metaBy = new Map(res.metas.map((m) => [m.address, m]));
    const removed: string[] = [];
    const hiVol = hiVolThreshold();
    const prune = pruneContext(now);
    const newMin = prune.newMin;

    for (const o of res.observations) {
      const t = tokens[o.tokenAddress];
      if (!t) continue;
      const m = metaBy.get(o.tokenAddress);
      if (!(m?.imageUrl ?? t.meta.imageUrl)) wantImage(o.tokenAddress);
      const meta: TokenMeta = m
        ? { ...m, name: m.name ?? t.meta.name, symbol: m.symbol ?? t.meta.symbol, imageUrl: m.imageUrl ?? t.meta.imageUrl }
        : t.meta;
      const prevHist = this.getHistory(o.tokenAddress);
      const v5 = o.windows['5m'].volumeUsd;
      const mcap = o.marketCapUsd;
      const peakUp = mcap != null && (t.observedPeakMcap == null || mcap > t.observedPeakMcap);
      const next: TrackedToken = {
        ...t,
        meta,
        status: 'active',
        lastFetchAt: now,
        lastObservation: o,
        fetchAttempts: 0,
        zeroVolCycles: v5 == null || v5 === 0 ? t.zeroVolCycles + 1 : 0,
        observedPeakMcap: peakUp ? mcap : t.observedPeakMcap,
        observedPeakAt: peakUp ? now : t.observedPeakAt,
        hot: hiVol != null && v5 != null && v5 >= hiVol,
        firstObservedMcap: t.firstObservedMcap ?? mcap,
      };
      if (!isProtected(t.address)) {
        const cut = pruneDecision(t, next, prune);
        if (cut.remove) {
          dropKey(tokens, t.address);
          removed.push(t.address);
          if (cut.bury) this.graveyard.bury(t.address); // vai para o cemitério do Revival
          continue;
        }
      }
      tokens[t.address] = next;
      this.alerting.evaluate(next, o, prevHist, now);
      this.alerting.checkMyAlerts(next, o);
      try {
        operatorHooks.onObservation?.(next, o, prevHist);
      } catch (e) {
        log.warn('[operators]', e);
      }
      try {
        deskHooks.onObservation?.(next, o, prevHist);
      } catch (e) {
        log.warn('[mesa]', e);
      }
      this.history.record(t.address, o, now);
    }

    for (const a of res.missing) {
      const t = tokens[a];
      if (!t) continue;
      const attempts = t.fetchAttempts + 1;
      const prot = isProtected(a);
      const expiredNew = t.discovery === 'pumpportal_new' && now - t.addedAt > newMin;
      if (!prot && (expiredNew || attempts >= 20)) {
        dropKey(tokens, a);
        removed.push(a);
        continue;
      }
      tokens[a] = { ...t, lastFetchAt: now, fetchAttempts: attempts, status: attempts >= 20 ? 'stale' : t.status };
    }
    // garante que tokens consultados mas sem resposta também avancem
    for (const a of addrs) if (tokens[a] && tokens[a].lastFetchAt !== now && !res.missing.includes(a)) tokens[a] = { ...tokens[a], lastFetchAt: now };

    for (const a of removed) {
      this.history.delete(a);
      this.alerting.forget(a);
    }
    useStore.setState({ tokens, lastCycleAt: now });
  }

  // ---------- alertas (delegados para alerting.ts) ----------

  getDebug(a: string): Record<string, string[]> | undefined {
    return this.alerting.getDebug(a);
  }

  publish(alert: Alert) {
    this.alerting.publish(alert);
  }

  testAlert(preset: PresetKey | `ind:${string}`) {
    return this.alerting.testAlert(preset);
  }

  async clearAlerts() {
    await this.alerting.clearAlerts();
  }
}

export const collector = new Collector();
