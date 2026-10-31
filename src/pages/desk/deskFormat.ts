// Mesa de Simulação → formatação de dinheiro, %, horário e preço, e rótulos de saída/etapas.
import type { ExitReason, StageId } from '@/desk/types';

// ---------- formatação ----------
export const money = (v: number | null | undefined, sign = false) => {
  if (v == null || !Number.isFinite(v)) return '—';
  const s = `$${Math.abs(v).toFixed(2)}`;
  return sign ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${s}` : v < 0 ? `−${s}` : s;
};

export const pctS = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`);

export const hhmm = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export const price = (p: number) => (p >= 1 ? p.toFixed(4) : p.toPrecision(4));

export const tone = (v: number | null | undefined) => (v == null ? 'text-muted' : v > 0 ? 'text-up' : v < 0 ? 'text-down' : 'text-muted');

export const EXIT_LABEL: Record<ExitReason, string> = { stop: 'stop', trailing: 'trailing', volume: 'volume morreu', tempo: 'tempo máximo', sem_dados: 'sem dados', manual: 'manual' };

export const STAGES: { k: StageId; l: string; d: string }[] = [
  { k: 'gratis', l: '1 · Corte grátis', d: 'idade, MC, liquidez, volume' },
  { k: 'trades', l: '2 · Trades', d: 'poucos trades, só compras' },
  { k: 'fatos', l: '3 · Fatos', d: 'scam, descartados, liquidez/MC' },
  { k: 'juiz', l: '4 · Juiz', d: 'regime, pressão, setup, multidão' },
  { k: 'escolha', l: '5 · Escolha + risco', d: '1 ou nenhum' },
];
