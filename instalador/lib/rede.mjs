// O prazo dos pedidos de internet do instalador. Sem ele vale o do Node, de 5 minutos sem resposta: um endereço que aceita
// a conexão e não responde deixava a conferência da instalação parada, sem dizer nada.
import { t } from "./texto.mjs";

export const PRAZO_REDE_MS = 15_000;

/**
 * `fetch` com prazo do pedido ao fim da resposta. Quem precisa do corpo o lê em `ler`, dentro do prazo; sem ele, volta a
 * resposta. O relógio é um `setTimeout` nosso, como no agente (util/prazo.ts): o `AbortSignal.timeout` só corta quem o
 * escuta, e um pedido que não obedecesse ao corte ficava esperando sem fim (0.33.2). Nos testes, `fetch` e o prazo vêm de
 * fora.
 */
export async function buscar(url, opcoes = {}, { fetch: f = globalThis.fetch, prazoMs = PRAZO_REDE_MS } = {}, ler = (r) => r) {
  const corte = new AbortController();
  let relogio;
  const vencido = new Promise((_, falha) => {
    relogio = setTimeout(() => {
      const s = Math.round(prazoMs / 1000);
      const erro = Object.assign(new Error(t(`sem resposta em ${s} s`, `no answer in ${s} s`)), { name: "TimeoutError" });
      falha(erro);
      corte.abort(erro);
    }, prazoMs);
  });
  const pedir = async () => ler(await f(url, { ...opcoes, signal: corte.signal }));
  try {
    return await Promise.race([pedir(), vencido]);
  } finally {
    clearTimeout(relogio);
    corte.abort(); // o corpo que ninguém leu não segura a conexão aberta, nem o programa
  }
}
