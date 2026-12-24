// O prazo dos pedidos de internet do instalador. Sem ele vale o do Node, de 5 minutos sem resposta: um endereço que aceita
// a conexão e não responde deixava a conferência da instalação parada, sem dizer nada.
export const PRAZO_REDE_MS = 15_000;

/** `fetch` com prazo do pedido ao fim da resposta (nos testes, `fetch` e o prazo vêm de fora). */
export function buscar(url, opcoes = {}, { fetch: f = globalThis.fetch, prazoMs = PRAZO_REDE_MS } = {}) {
  return f(url, { ...opcoes, signal: AbortSignal.timeout(prazoMs) });
}
