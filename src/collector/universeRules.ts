// Regras do universo de tokens: quem entra, quem é protegido, quem sai (poda) e com que
// frequência cada um é consultado — tudo derivado da configuração do usuário (presets e indicadores).
import type { DiscoveredToken } from '@/adapters/types';
import type { DiscoverySource, IndicatorConfig, PresetKey, TimeframeConfig, TokenMeta, TrackedToken } from '@/domain/types';
import { PRESET_KEYS } from '@/domain/types';
import { operatorHooks } from '@/operators/hooks';
import { getState } from '@/state/store';

const SOLANA_ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const BLUE_CHIPS = new Set(['SOL', 'WSOL', 'USDC', 'USDT', 'WETH', 'ETH', 'WBTC', 'BTC', 'CBBTC', 'JITOSOL', 'MSOL', 'BSOL', 'USD1', 'PYUSD', 'EURC', 'USDS']);
const MAX_AUTO_MCAP = 250_000_000; // acima disso não é memecoin em movimento: sai da lista automática

export function isValidSolanaAddress(a: string) {
  return SOLANA_ADDR.test(a.trim());
}

export function activePresets(): PresetKey[] {
  return PRESET_KEYS.filter((k) => getState().presets[k].active);
}

export function activeIndicators(): IndicatorConfig[] {
  return getState().indicators.filter((i) => i.active);
}

/** Configs de timeframe ativas (presets nativos, exceto Revival, + indicadores). */
export function tfConfigs(): TimeframeConfig[] {
  const ps = getState().presets;
  const out: TimeframeConfig[] = [];
  for (const k of activePresets()) if (k !== 'revival') for (const tf of ps[k].timeframes) out.push(ps[k].tf[tf]);
  for (const ind of activeIndicators()) for (const tf of ind.timeframes) out.push(ind.tf[tf]);
  return out;
}

export function baseIntervalS(): number {
  const ps = getState().presets;
  const vals = tfConfigs().map((c) => c.checkIntervalS);
  if (ps.revival.active) vals.push(ps.revival.revival?.checkIntervalS ?? 30);
  const v = vals.length ? Math.min(...vals) : 30;
  return Math.max(10, Math.min(300, v));
}

export function maxTokens(): number {
  const vals = tfConfigs().map((c) => c.maxTokens);
  return Math.max(50, Math.min(5000, vals.length ? Math.max(...vals) : 3000));
}

export function noVolLimit(): number | null {
  const vals = tfConfigs()
    .map((c) => c.noVolRemoveCycles)
    .filter((v): v is number => v != null && v > 0);
  return vals.length ? Math.max(...vals) : null;
}

export function hiVolThreshold(): number | null {
  const vals = tfConfigs()
    .map((c) => c.hiVolThreshold)
    .filter((v): v is number => v != null && v > 0);
  return vals.length ? Math.min(...vals) : null;
}


/** Manual, favorito, em pasta, com My Alert armado ou do operador: nunca é podado. */
export function isProtected(a: string): boolean {
  const s = getState();
  return (
    !!s.tokens[a]?.manual ||
    s.favorites.includes(a) ||
    s.folders.some((f) => f.tokens.includes(a)) ||
    s.myAlerts.some((m) => m.tokenAddress === a && m.status === 'waiting') ||
    !!operatorHooks.isOperatorToken?.(a)
  );
}

/** Quem sai quando a lista enche: o de menor volume 5m (quentes por último), o mais antigo no empate. */
export function pickEviction(tokens: Record<string, TrackedToken>): string | null {
  let worst: TrackedToken | null = null;
  const score = (t: TrackedToken) => (t.lastObservation?.windows['5m'].volumeUsd ?? -1) + (t.hot ? 1e12 : 0);
  for (const t of Object.values(tokens)) {
    if (isProtected(t.address)) continue;
    if (!worst || score(t) < score(worst) || (score(t) === score(worst) && t.addedAt < worst.addedAt)) worst = t;
  }
  return worst?.address ?? null;
}

function emptyMeta(address: string, d?: Partial<DiscoveredToken>): TokenMeta {
  return { address, name: d?.name ?? null, symbol: d?.symbol ?? null, imageUrl: d?.imageUrl ?? null, websites: [], socials: [] };
}

export function newTrackedToken(a: string, discovery: DiscoverySource, manual: boolean, d?: Partial<DiscoveredToken>): TrackedToken {
  return {
    address: a,
    meta: emptyMeta(a, d),
    discovery,
    addedAt: Date.now(),
    manual,
    status: 'waiting',
    lastFetchAt: null,
    lastObservation: null,
    observedPeakMcap: null,
    observedPeakAt: null,
    zeroVolCycles: 0,
    fetchAttempts: 0,
    boostAmount: d?.boostAmount ?? null,
    hot: false,
    firstObservedMcap: null,
  };
}

/** Intervalo de consulta de um token (s): quentes/manuais no ritmo base, novos mais rápido, parados mais devagar. */
export function intervalFor(t: TrackedToken, base: number, now: number): number {
  if (t.manual || t.hot) return base;
  if (t.status === 'waiting' && now - t.addedAt < 3 * 60_000) return Math.min(base, 15);
  if (t.status === 'waiting') return base * 2;
  if (t.zeroVolCycles > 3) return base * 3;
  return base;
}

export interface PruneContext {
  now: number;
  newMin: number; // tempo de vida do token novo sem tração (ms)
  noVolLimit: number | null;
  minMcapToStay: number | null;
}

/** Contexto de poda do ciclo atual (lido uma vez por lote). */
export function pruneContext(now: number): PruneContext {
  const stayVals = activeIndicators()
    .map((i) => i.minMcapToStay)
    .filter((v): v is number => v != null && v > 0);
  return { now, newMin: getState().prefs.newTokenMinutes * 60_000, noVolLimit: noVolLimit(), minMcapToStay: stayVals.length ? Math.min(...stayVals) : null };
}

/** Decide se um token (já atualizado) sai da lista. `bury` = vai para o cemitério do Revival. */
export function pruneDecision(t: TrackedToken, next: TrackedToken, c: PruneContext): { remove: boolean; bury: boolean } {
  const o = next.lastObservation;
  const v5 = o?.windows['5m'].volumeUsd ?? null;
  const mcap = o?.marketCapUsd ?? null;
  const sym = (next.meta.symbol ?? '').toUpperCase();
  const tooBig = mcap != null && mcap >= MAX_AUTO_MCAP;
  const deadNew = t.discovery === 'pumpportal_new' && c.now - t.addedAt > c.newMin && (v5 ?? 0) < 1000;
  const noVol = c.noVolLimit != null && next.zeroVolCycles >= c.noVolLimit;
  // MCAP mínimo para continuar monitorado (indicadores); tokens novos têm o tempo de vida próprio
  const isFresh = t.discovery === 'pumpportal_new' && c.now - t.addedAt <= c.newMin;
  const belowStay = c.minMcapToStay != null && mcap != null && mcap < c.minMcapToStay && !isFresh;
  const remove = BLUE_CHIPS.has(sym) || tooBig || deadNew || noVol || belowStay;
  return { remove, bury: remove && noVol && !deadNew };
}
