// Avaliação e emissão de alertas: roda o motor puro em cada observação, aplica dedupe/cooldown,
// insere o alerta, toca o som e a notificação. Também cuida dos My Alerts e dos extras dos indicadores.
// O coletor chama `evaluate` e `checkMyAlerts` a cada observação aplicada.
import { dedupeKey, evaluateRevival, evaluateTimeframe, soundLevel, type Candidate } from '@/domain/engine';
import { fmtUsd } from '@/domain/num';
import { PRESET_META } from '@/domain/presets';
import type { Alert, IndicatorConfig, MarketObservation, MyAlert, PresetKey, TrackedToken } from '@/domain/types';
import { getState, useStore } from '@/state/store';
import { store as db } from '@/storage/db';
import { playSound } from '@/services/sound';
import { activeIndicators, activePresets } from './universeRules';

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export class Alerting {
  private debug = new Map<string, Record<string, string[]>>();
  private lastAlertAt = new Map<string, number>();
  private lastEvalAt = new Map<string, number>();
  private soundAt = new Map<string, number>();
  private notifAt = new Map<string, number>();

  /** Recarrega o cooldown a partir dos alertas salvos (ao abrir o app). */
  seedLastAlerts(alerts: Alert[]) {
    for (const a of alerts) {
      const prev = this.lastAlertAt.get(a.dedupeKey) ?? 0;
      if (a.detectedAt > prev) this.lastAlertAt.set(a.dedupeKey, a.detectedAt);
    }
  }

  /** Esquece o debug de um token que saiu da lista. */
  forget(a: string) {
    this.debug.delete(a);
  }

  evaluate(t: TrackedToken, o: MarketObservation, hist: MarketObservation[], now: number) {
    const s = getState();
    const debug: Record<string, string[]> = {};
    for (const k of activePresets()) {
      const p = s.presets[k];
      if (k === 'revival') {
        const cfg = p.revival;
        if (!cfg) continue;
        const ek = `${t.address}|revival`;
        if (now - (this.lastEvalAt.get(ek) ?? 0) < cfg.checkIntervalS * 900) continue;
        this.lastEvalAt.set(ek, now);
        const r = evaluateRevival(cfg, o, hist, now);
        debug.revival = r.candidate ? ['ok'] : r.rejects;
        if (r.candidate) this.emit(t, o, r.candidate, cfg.cooldownS);
        continue;
      }
      for (const tf of p.timeframes) {
        const cfg = p.tf[tf];
        const ek = `${t.address}|${k}|${tf}`;
        if (now - (this.lastEvalAt.get(ek) ?? 0) < cfg.checkIntervalS * 900) continue;
        this.lastEvalAt.set(ek, now);
        const r = evaluateTimeframe(k, tf, cfg, o, hist, now);
        debug[`${k}:${tf}`] = r.candidates.length ? ['ok'] : r.rejects;
        for (const c of r.candidates) this.emit(t, o, c, cfg.cooldownS);
      }
    }
    for (const ind of activeIndicators()) {
      for (const tf of ind.timeframes) {
        const cfg = ind.tf[tf];
        const ek = `${t.address}|${ind.id}|${tf}`;
        if (now - (this.lastEvalAt.get(ek) ?? 0) < cfg.checkIntervalS * 900) continue;
        this.lastEvalAt.set(ek, now);
        const r = evaluateTimeframe(ind.id, tf, cfg, o, hist, now);
        debug[`${ind.name}:${tf}`] = r.candidates.length ? ['ok'] : r.rejects;
        for (const c of r.candidates) this.emit(t, o, c, cfg.cooldownS, ind);
      }
      this.indicatorExtras(t, o, ind, now);
    }
    if (Object.keys(debug).length) this.debug.set(t.address, { ...(this.debug.get(t.address) ?? {}), ...debug });
  }

  /** Motivos do último ciclo (por preset/timeframe) — usado no painel Histórico/Debug. */
  getDebug(a: string): Record<string, string[]> | undefined {
    return this.debug.get(a);
  }

  /** Extras dos indicadores: "high vol new coin" e "PumpFun live" (alertas únicos por token). */
  indicatorExtras(t: TrackedToken, o: MarketObservation, ind: IndicatorConfig, now: number) {
    const sym = t.meta.symbol ?? t.address.slice(0, 6);
    const name = ind.name.toUpperCase();
    const hv = ind.highVolNewCoin;
    const v24 = o.windows['24h'].volumeUsd;
    if (hv.minTotalVol != null && o.pairCreatedAt != null && now - o.pairCreatedAt <= hv.maxAgeH * 3600_000 && v24 != null && v24 >= hv.minTotalVol) {
      this.emitExtra(t, o, ind, `${t.address}|${ind.id}|hvnc`, 86_400, `ALERTA ${name} — ${sym} HIGH VOL NEW COIN | Vol 24H ${fmtUsd(v24)}`, 'critical', v24);
    }
    const pl = ind.pumpLive;
    const mcap = o.marketCapUsd;
    const fromPump = t.discovery === 'pumpportal_new' || t.discovery === 'pumpportal_migrated' || o.dexId === 'pumpfun';
    if (pl.alertMcap != null && fromPump && mcap != null && mcap >= pl.alertMcap && t.firstObservedMcap != null && (pl.entryMcap == null || t.firstObservedMcap <= pl.entryMcap)) {
      this.emitExtra(t, o, ind, `${t.address}|${ind.id}|pumplive`, 86_400, `ALERTA ${name} — ${sym} PUMPFUN LIVE | entrou a ${fmtUsd(t.firstObservedMcap)} → MCAP ${fmtUsd(mcap)}`, 'mega', o.windows['5m'].volumeUsd);
    }
  }

  emitExtra(t: TrackedToken, o: MarketObservation, ind: IndicatorConfig, key: string, cooldownS: number, summary: string, level: 'normal' | 'critical' | 'mega', vol: number | null) {
    const now = Date.now();
    if (now - (this.lastAlertAt.get(key) ?? 0) < cooldownS * 1000) return;
    this.lastAlertAt.set(key, now);
    const w = o.windows['5m'];
    this.publish({
      id: uid(),
      dedupeKey: key,
      tokenAddress: t.address,
      pairAddress: o.pairAddress,
      symbol: t.meta.symbol,
      name: t.meta.name,
      imageUrl: t.meta.imageUrl,
      preset: ind.id,
      presetName: ind.name,
      presetColor: ind.color,
      level,
      timeframe: key.endsWith('hvnc') ? '24h' : '5m',
      direction: 'buy',
      dexId: o.dexId,
      detectedAt: now,
      marketCapUsd: o.marketCapUsd,
      volumeUsd: vol,
      prevVolumeUsd: null,
      volRisePct: null,
      mcapRisePct: null,
      priceChangePct: w.priceChangePct,
      buys: w.buys,
      sells: w.sells,
      liquidityUsd: o.liquidityUsd,
      pairCreatedAt: o.pairCreatedAt,
      summary,
      reasons: [summary],
      warnings: [],
      isTest: false,
    });
  }

  emit(t: TrackedToken, o: MarketObservation, c: Candidate, cooldownS: number, ind?: IndicatorConfig) {
    const now = Date.now();
    const key = dedupeKey(t.address, o.pairAddress, c.preset, c.timeframe, c.direction);
    if (now - (this.lastAlertAt.get(key) ?? 0) < cooldownS * 1000) return;
    this.lastAlertAt.set(key, now);
    const level = ind ? soundLevel(c.volRisePct, ind.tiers.criticalPct, ind.tiers.megaPct) : undefined;
    const label = ind ? `${ind.name.toUpperCase()}${level && level !== 'normal' ? ` ${level.toUpperCase()}` : ''}` : PRESET_META[c.preset as PresetKey].short.toUpperCase();
    const sym = t.meta.symbol ?? t.address.slice(0, 6);
    const summary =
      c.preset === 'revival'
        ? `ALERTA ${label} — ${sym} ${c.summaryCore}`
        : `ALERTA ${label} — ${sym} ${c.summaryCore} | Vol ${fmtUsd(c.volumeUsd)}`;
    const alert: Alert = {
      id: uid(),
      dedupeKey: key,
      tokenAddress: t.address,
      pairAddress: o.pairAddress,
      symbol: t.meta.symbol,
      name: t.meta.name,
      imageUrl: t.meta.imageUrl,
      preset: c.preset,
      presetName: ind?.name,
      presetColor: ind?.color,
      level,
      timeframe: c.timeframe,
      direction: c.direction,
      dexId: o.dexId,
      detectedAt: now,
      marketCapUsd: o.marketCapUsd,
      volumeUsd: c.volumeUsd,
      prevVolumeUsd: c.prevVolumeUsd,
      volRisePct: c.volRisePct,
      mcapRisePct: c.mcapRisePct,
      priceChangePct: c.priceChangePct,
      buys: c.buys,
      sells: c.sells,
      liquidityUsd: o.liquidityUsd,
      pairCreatedAt: o.pairCreatedAt,
      summary,
      reasons: c.reasons,
      warnings: c.warnings,
      isTest: false,
    };
    this.publish(alert);
  }

  /** Insere o alerta final e só então toca som / notifica. */
  publish(alert: Alert) {
    const s = getState();
    const ids = new Set(s.newAlertIds);
    ids.add(alert.id);
    useStore.setState({ alerts: [alert, ...s.alerts].slice(0, 500), newAlertIds: ids });
    void db.putAlert(alert);
    s.pushFeed({ kind: 'alert', text: alert.summary });
    this.ring(alert);
    setTimeout(() => {
      const n = new Set(getState().newAlertIds);
      n.delete(alert.id);
      useStore.setState({ newAlertIds: n });
    }, 4000);
  }

  ring(alert: Alert) {
    const s = getState();
    const now = Date.now();
    if (s.prefs.muteScamSound && s.scams[alert.tokenAddress]) return; // token marcado como scam: aparece, mas não toca
    if (!s.prefs.soundMuted) {
      const k = alert.preset;
      if (now - (this.soundAt.get(k) ?? 0) > 2000) {
        this.soundAt.set(k, now);
        if (k === 'custom') {
          const ma = s.myAlerts.find((m) => m.tokenAddress === alert.tokenAddress && m.status === 'triggered');
          void playSound(ma?.soundId ?? 'builtin:custom', 0.7);
        } else if (k === 'test') void playSound('builtin:initial', 0.7);
        else if (k.startsWith('ind:')) {
          const ind = s.indicators.find((i) => i.id === k);
          if (ind) void playSound(this.indicatorSound(ind, alert.level), ind.volume);
        } else void playSound(s.presets[k as PresetKey].soundId, s.presets[k as PresetKey].volume);
      }
    }
    if (s.prefs.notifEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const nk = `${alert.tokenAddress}|${alert.preset}`;
      if (now - (this.notifAt.get(nk) ?? 0) > 60_000) {
        this.notifAt.set(nk, now);
        try {
          new Notification(`BearHunter · ${alert.symbol ?? 'token'}`, { body: alert.summary, icon: alert.imageUrl ?? '/favicon.svg', tag: nk });
        } catch {
          /* ignore */
        }
      }
    }
  }

  indicatorSound(ind: IndicatorConfig, level?: 'normal' | 'critical' | 'mega') {
    if (level === 'mega') return ind.tiers.megaSoundId ?? ind.soundId;
    if (level === 'critical') return ind.tiers.criticalSoundId ?? ind.soundId;
    return ind.soundId;
  }

  testAlert(preset: PresetKey | `ind:${string}`) {
    const s = getState();
    const sel = s.selected ? s.tokens[s.selected] : null;
    const o = sel?.lastObservation ?? null;
    const ind = preset.startsWith('ind:') ? s.indicators.find((i) => i.id === preset) : undefined;
    const label = ind ? ind.name.toUpperCase() : PRESET_META[preset as PresetKey].label.toUpperCase();
    const sym = sel?.meta.symbol ?? 'TEST';
    const alert: Alert = {
      id: uid(),
      dedupeKey: `test|${uid()}`,
      tokenAddress: sel?.address ?? 'TEST',
      pairAddress: o?.pairAddress ?? null,
      symbol: sym,
      name: sel?.meta.name ?? 'Alerta de teste',
      imageUrl: sel?.meta.imageUrl ?? null,
      preset: preset as Alert['preset'],
      presetName: ind?.name,
      presetColor: ind?.color,
      timeframe: '5m',
      direction: 'buy',
      dexId: o?.dexId ?? null,
      detectedAt: Date.now(),
      marketCapUsd: o?.marketCapUsd ?? null,
      volumeUsd: o?.windows['5m'].volumeUsd ?? null,
      prevVolumeUsd: null,
      volRisePct: null,
      mcapRisePct: null,
      priceChangePct: o?.windows['5m'].priceChangePct ?? null,
      buys: o?.windows['5m'].buys ?? null,
      sells: o?.windows['5m'].sells ?? null,
      liquidityUsd: o?.liquidityUsd ?? null,
      pairCreatedAt: o?.pairCreatedAt ?? null,
      summary: `TESTE ${label} — ${sym} (alerta de teste, não é sinal real)`,
      reasons: ['teste manual'],
      warnings: [],
      isTest: true,
    };
    const ids = new Set(s.newAlertIds);
    ids.add(alert.id);
    useStore.setState({ alerts: [alert, ...s.alerts].slice(0, 500), newAlertIds: ids });
    void db.putAlert(alert);
    if (!s.prefs.soundMuted) {
      if (ind) void playSound(ind.soundId, ind.volume);
      else void playSound(s.presets[preset as PresetKey].soundId, s.presets[preset as PresetKey].volume);
    }
  }

  checkMyAlerts(t: TrackedToken, o: MarketObservation) {
    const s = getState();
    const mine = s.myAlerts.filter((m) => m.tokenAddress === t.address && m.status === 'waiting');
    if (!mine.length) return;
    const val = (m: MyAlert): number | null =>
      m.metric === 'mcap'
        ? o.marketCapUsd
        : m.metric === 'volume5m'
          ? o.windows['5m'].volumeUsd
          : m.metric === 'priceChange5m'
            ? o.windows['5m'].priceChangePct
            : o.liquidityUsd;
    const hit = mine.filter((m) => {
      const v = val(m);
      return v != null && (m.op === '>' ? v > m.target : v < m.target);
    });
    if (!hit.length) return;
    const now = Date.now();
    const ids = new Set(hit.map((h) => h.id));
    useStore.setState({ myAlerts: getState().myAlerts.map((m) => (ids.has(m.id) ? { ...m, status: 'triggered', triggeredAt: now } : m)) });
    const names: Record<string, string> = { mcap: 'MCAP', volume5m: 'Vol 5M', priceChange5m: 'Δ 5M', liquidity: 'Liquidez' };
    for (const m of hit) {
      const v = val(m);
      const shown = m.metric === 'priceChange5m' ? `${v?.toFixed(1)}%` : fmtUsd(v);
      const target = m.metric === 'priceChange5m' ? `${m.target}%` : fmtUsd(m.target);
      this.publish({
        id: uid(),
        dedupeKey: `custom|${m.id}`,
        tokenAddress: t.address,
        pairAddress: o.pairAddress,
        symbol: t.meta.symbol,
        name: t.meta.name,
        imageUrl: t.meta.imageUrl,
        preset: 'custom',
        timeframe: '5m',
        direction: 'buy',
        dexId: o.dexId,
        detectedAt: now,
        marketCapUsd: o.marketCapUsd,
        volumeUsd: o.windows['5m'].volumeUsd,
        prevVolumeUsd: null,
        volRisePct: null,
        mcapRisePct: null,
        priceChangePct: o.windows['5m'].priceChangePct,
        buys: o.windows['5m'].buys,
        sells: o.windows['5m'].sells,
        liquidityUsd: o.liquidityUsd,
        pairCreatedAt: o.pairCreatedAt,
        summary: `MY ALERT — ${t.meta.symbol ?? ''} ${names[m.metric]} ${m.op} ${target} (agora ${shown})`,
        reasons: [`${names[m.metric]} ${m.op} ${target}`],
        warnings: [],
        isTest: false,
      });
    }
  }

  async clearAlerts() {
    useStore.setState({ alerts: [] });
    await db.clearAlerts();
  }
}
