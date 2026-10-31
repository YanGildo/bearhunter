// Ponte coletor → Mesa de Simulação, sem import circular.
import type { MarketObservation, TrackedToken } from '@/domain/types';

export const deskHooks: {
  onObservation: ((t: TrackedToken, o: MarketObservation, hist: MarketObservation[]) => void) | null;
} = { onObservation: null };
