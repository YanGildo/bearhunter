// Cemitério do Revival: tokens que saíram por falta de volume são conferidos devagar
// (1 lote de 30 a cada 6s, só com folga no limite). Se um deles voltar a ter volume real,
// entra de novo na lista e o Revival avalia.
import type { DexScreenerAdapter } from '@/adapters/dexscreener/client';
import type { DiscoveredToken } from '@/adapters/types';
import type { DiscoverySource } from '@/domain/types';
import { fmtUsd } from '@/domain/num';
import { getState, useStore } from '@/state/store';
import { dropKey } from '@/lib/records';

type AddToken = (address: string, discovery: DiscoverySource, d?: Partial<DiscoveredToken>) => boolean;

export class Graveyard {
  private buryLater: string[] = [];
  private cursor = 0;
  private lastAt = 0;

  constructor(
    private ds: DexScreenerAdapter,
    private addToken: AddToken,
  ) {}

  /** Marca um token que saiu por falta de volume (gravado no próximo ciclo). */
  bury(a: string) {
    this.buryLater.push(a);
  }

  check(now: number) {
    const s = getState();
    if (this.buryLater.length) {
      const g = { ...s.graveyard };
      for (const a of this.buryLater) g[a] = now;
      this.buryLater = [];
      const keys = Object.keys(g);
      if (keys.length > 3000) keys.sort((x, y) => g[x] - g[y]).slice(0, keys.length - 3000).forEach((k) => dropKey(g, k));
      useStore.setState({ graveyard: g });
    }
    if (!s.prefs.revivalGraveyard || !s.presets.revival.active) return;
    if (now - this.lastAt < 6000 || this.ds.marketCapacity() < 120) return;
    const all = Object.keys(getState().graveyard).filter((a) => !s.tokens[a]);
    if (!all.length) return;
    this.lastAt = now;
    if (this.cursor >= all.length) this.cursor = 0;
    const batch = all.slice(this.cursor, this.cursor + this.ds.maxBatch);
    this.cursor += batch.length;
    const cfg = s.presets.revival.revival;
    void this.ds
      .fetchTokens(batch)
      .then((res) => {
        const g = { ...getState().graveyard };
        const week = Date.now() - 7 * 86400_000;
        for (const a of res.missing) dropKey(g, a);
        for (const o of res.observations) {
          const v5 = o.windows['5m'].volumeUsd;
          if (g[o.tokenAddress] < week) dropKey(g, o.tokenAddress);
          if (v5 != null && cfg && v5 >= cfg.realVolumeFloor) {
            const m = res.metas.find((x) => x.address === o.tokenAddress);
            dropKey(g, o.tokenAddress);
            if (this.addToken(o.tokenAddress, 'graveyard', { symbol: m?.symbol, name: m?.name, imageUrl: m?.imageUrl })) {
              getState().pushFeed({ kind: 'discovery', text: `Cemitério: ${m?.symbol ?? o.tokenAddress.slice(0, 6)} voltou com ${fmtUsd(v5)} em 5m` });
            }
          }
        }
        useStore.setState({ graveyard: g });
      })
      .catch(() => {});
  }
}
