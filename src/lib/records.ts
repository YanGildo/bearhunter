// Remoção de chave em registros (objetos usados como dicionário: tokens, cemitério, confirmados…).
// A regra no-dynamic-delete sugere trocar por Map, mas esses registros vivem na store e são salvos
// em JSON (localStorage/nuvem), onde Map não serializa. Por isso a remoção fica concentrada aqui,
// sempre aplicada a uma CÓPIA local do registro antes de gravar na store.
export function dropKey(rec: object, key: string): void {
  Reflect.deleteProperty(rec, key);
}
