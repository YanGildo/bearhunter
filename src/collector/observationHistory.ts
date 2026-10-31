// Histórico de observações por token, em memória (para o motor comparar com leituras anteriores),
// compactado com o tempo, e fila de snapshots persistidos no IndexedDB.
import type { MarketObservation } from '@/domain/types';
import { store as db } from '@/storage/db';

const SNAPSHOT_PERSIST_MS = 5 * 60_000;
export const SNAPSHOT_RETENTION_MS = 48 * 3600_000;
const HISTORY_FULL_MS = 20 * 60_000;
const HISTORY_SPARSE_STEP_MS = 10 * 60_000;
export const HISTORY_MAX_MS = 24 * 3600_000;

export class ObservationHistory {
  private history = new Map<string, MarketObservation[]>();
  private lastPersistAt = new Map<string, number>();
  private pending: MarketObservation[] = [];

  /** Recarrega do IndexedDB as observações dos tokens que continuam na lista. */
  seed(snaps: MarketObservation[], keep: (a: string) => boolean) {
    for (const o of [...snaps].sort((x, y) => x.observedAt - y.observedAt)) {
      if (!keep(o.tokenAddress)) continue;
      const arr = this.history.get(o.tokenAddress) ?? [];
      arr.push(o);
      this.history.set(o.tokenAddress, arr);
    }
  }

  get(a: string): MarketObservation[] {
    return this.history.get(a) ?? [];
  }

  delete(a: string) {
    this.history.delete(a);
  }

  keys() {
    return this.history.keys();
  }

  /** Guarda a observação (compactando o passado) e agenda o snapshot a cada 5 min por token. */
  record(a: string, o: MarketObservation, now: number) {
    this.push(a, o);
    if (now - (this.lastPersistAt.get(a) ?? 0) >= SNAPSHOT_PERSIST_MS) {
      this.lastPersistAt.set(a, now);
      this.pending.push(o);
    }
  }

  private push(a: string, o: MarketObservation) {
    const arr = this.history.get(a) ?? [];
    arr.push(o);
    // compacta: resolução total nos últimos 20 min, 1 ponto a cada 10 min até 24h
    if (arr.length > 60) {
      const now = o.observedAt;
      const out: MarketObservation[] = [];
      let lastSparse = -Infinity;
      for (const h of arr) {
        const age = now - h.observedAt;
        if (age > HISTORY_MAX_MS) continue;
        if (age <= HISTORY_FULL_MS) out.push(h);
        else if (h.observedAt - lastSparse >= HISTORY_SPARSE_STEP_MS) {
          out.push(h);
          lastSparse = h.observedAt;
        }
      }
      this.history.set(a, out);
    } else this.history.set(a, arr);
  }

  /** Grava a fila quando junta 50 ou a cada ~10 s. */
  flushIfDue(now: number) {
    if (this.pending.length >= 50 || (this.pending.length && now % 10_000 < 1000)) void this.flush();
  }

  async flush() {
    const list = this.pending;
    this.pending = [];
    await db.putSnapshots(list);
  }
}
