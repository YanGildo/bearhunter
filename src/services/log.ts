// Único ponto do app que escreve no console do navegador (regra quality/no-direct-console).
// Hoje só repassa; se um dia os erros forem para um serviço de monitoramento, muda só aqui.
export const log = {
  warn: (...args: unknown[]) => console.warn(...args),
  error: (...args: unknown[]) => console.error(...args),
};
