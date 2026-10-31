// Universo de tokens: quem entra (descoberta pelo PumpPortal, Load Top, manual, cemitério),
// quem sai (remover, limpar automáticos, despejo quando a lista enche) e a lista salva
// (manuais, favoritos, pastas, My Alerts). As regras ficam em universeRules.ts.
import type { DexScreenerAdapter } from '@/adapters/dexscreener/client';
import type { DiscoveredToken } from '@/adapters/types';
import type { DiscoverySource, TrackedToken } from '@/domain/types';
import { operatorHooks } from '@/operators/hooks';
import { getState, useStore } from '@/state/store';
import type { Alerting } from './alerting';
import { rememberMetadataUri } from './images';
import type { ObservationHistory } from './observationHistory';
import { BLUE_CHIPS, isProtected, isValidSolanaAddress, maxTokens, newTrackedToken, pickEviction } from './universeRules';
import { dropKey } from '@/lib/records';

export interface UniverseDeps {
  ds: DexScreenerAdapter;
  history: ObservationHistory;
  alerting: Alerting;
  onTrendingLoaded: (at: number) => void;
}

export class TokenUniverse {
  constructor(private deps: UniverseDeps) {}

  syncSaved() {
    const s = getState();
    const saved = Object.values(s.tokens)
      .filter((t) => isProtected(t.address))
      .map((t) => ({ ...t, lastObservation: null }));
    useStore.setState({ savedTokens: saved });
  }

  onDiscovered(d: DiscoveredToken) {
    const p = getState().prefs;
    rememberMetadataUri(d.address, d.metadataUri);
    if (d.source === 'pumpportal_new') operatorHooks.onCreated?.(d.address, d.at);
    if (d.source === 'pumpportal_migrated') operatorHooks.onMigration?.(d.address, d.at, d.symbol ?? getState().tokens[d.address]?.meta.symbol ?? null);
    if (d.source === 'pumpportal_new' && !p.discoverNew) return;
    if (d.source === 'pumpportal_migrated' && !p.discoverMigrations) return;
    const existing = getState().tokens[d.address];
    if (existing && d.source === 'pumpportal_migrated') {
      // token que já estava na lista migrou: atualiza a origem e força nova consulta
      useStore.setState({ tokens: { ...getState().tokens, [d.address]: { ...existing, discovery: 'pumpportal_migrated', lastFetchAt: null } } });
      getState().pushFeed({ kind: 'discovery', text: `Migrou: ${existing.meta.symbol ?? d.address.slice(0, 6)}` });
      return;
    }
    const added = this.addToken(d.address, d.source, d);
    if (added && d.source === 'pumpportal_migrated') getState().pushFeed({ kind: 'discovery', text: `Migrou: ${d.symbol ?? d.address.slice(0, 6)}` });
  }

  addToken(address: string, discovery: DiscoverySource, d?: Partial<DiscoveredToken>): boolean {
    const a = address.trim();
    if (!isValidSolanaAddress(a)) return false;
    const s = getState();
    const existing = s.tokens[a];
    const manual = discovery === 'manual';
    if (existing) {
      if (manual && !existing.manual) {
        useStore.setState({ tokens: { ...s.tokens, [a]: { ...existing, manual: true, lastFetchAt: null } } });
        this.syncSaved();
      }
      return false;
    }
    if (!manual && d?.symbol && BLUE_CHIPS.has(d.symbol.toUpperCase())) return false;
    const tokens = { ...s.tokens };
    const cap = maxTokens();
    const count = Object.keys(tokens).length;
    if (count >= cap) {
      const victim = pickEviction(tokens);
      if (!victim) return false;
      dropKey(tokens, victim);
      this.deps.history.delete(victim);
    }
    tokens[a] = newTrackedToken(a, discovery, manual, d);
    useStore.setState({ tokens });
    if (manual) this.syncSaved();
    return true;
  }

  removeToken(a: string) {
    const s = getState();
    const tokens = { ...s.tokens };
    dropKey(tokens, a);
    this.deps.history.delete(a);
    this.deps.alerting.forget(a);
    useStore.setState({
      tokens,
      favorites: s.favorites.filter((x) => x !== a),
      folders: s.folders.map((f) => ({ ...f, tokens: f.tokens.filter((x) => x !== a) })),
      selected: s.selected === a ? null : s.selected,
    });
    this.syncSaved();
  }

  clearAuto() {
    const s = getState();
    const tokens: Record<string, TrackedToken> = {};
    for (const t of Object.values(s.tokens)) if (isProtected(t.address)) tokens[t.address] = t;
    for (const a of this.deps.history.keys()) if (!tokens[a]) this.deps.history.delete(a);
    useStore.setState({ tokens });
  }

  async loadTop() {
    try {
      const list = await this.deps.ds.listTrending();
      let n = 0;
      for (const d of list) if (this.addToken(d.address, d.source, d)) n++;
      // atualiza o valor de boost dos que já existiam
      const tokens = { ...getState().tokens };
      for (const d of list) if (tokens[d.address] && d.boostAmount != null) tokens[d.address] = { ...tokens[d.address], boostAmount: d.boostAmount };
      useStore.setState({ tokens });
      getState().pushFeed({ kind: 'discovery', text: `Load Top Solana: +${n} tokens (${list.length} na lista)` });
      this.deps.onTrendingLoaded(Date.now());
      return n;
    } catch (e) {
      getState().pushFeed({ kind: 'error', text: `Load Top falhou: ${(e as Error).message}` });
      return 0;
    }
  }
}
