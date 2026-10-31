// Para testes: falha com mensagem clara quando um valor que deveria existir veio null/undefined
// (no lugar do operador `!`, que só esconde o problema do TypeScript).
export function must<T>(v: T | null | undefined, what = 'valor'): T {
  if (v == null) throw new Error(`esperava ${what}, veio ${v}`);
  return v;
}
