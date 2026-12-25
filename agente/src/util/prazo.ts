// As duas esperas com prazo do agente (0.33.1). Em 24/12/2026 uma leitura não terminou nunca, sem erro nenhum, e o ciclo
// local, que espera uma conta por vez, ficou parado por horas.
// - `comPrazo`: um pedido à internet, que volta no prazo mesmo se quem pede não obedecer ao corte.
// - `noPrazo`: um trabalho inteiro, com vários pedidos dentro; é a rede por baixo deles, e conta só o tempo acordado.

import type { Relogio } from "./tempo.js";

/**
 * O resultado de `pedir`, ou erro em `prazoMs`. O relógio é um `setTimeout` nosso, e o fim não depende de ninguém: o
 * `AbortSignal.timeout` só corta quem o escuta, e o Node pode recolher esse sinal antes da hora.
 */
export async function comPrazo<T>(prazoMs: number, pedir: (corte: AbortSignal) => Promise<T>): Promise<T> {
  const corte = new AbortController();
  let relogio: NodeJS.Timeout | undefined;
  const vencido = new Promise<never>((_, falha) => {
    relogio = setTimeout(() => {
      const erro = new Error(`timeout: sem resposta em ${Math.round(prazoMs / 1000)} s`);
      falha(erro);
      corte.abort(erro);
    }, prazoMs);
  });
  try {
    return await Promise.race([pedir(corte.signal), vencido]);
  } finally {
    clearTimeout(relogio);
  }
}

/** Um computador que dorme 8 horas no meio gasta um passo só: ao acordar, o trabalho ainda tem o tempo que faltava. */
const PASSO_S = 60;

export class ForaDoPrazo extends Error {}

/**
 * O resultado de `trabalho`, ou o erro de `aoVencer` se ele não terminar em `prazoS` segundos acordado. O trabalho não é
 * interrompido (não há como): quem larga cuida do que ele fizer depois.
 */
export function noPrazo<T>(relogio: Relogio, trabalho: Promise<T>, prazoS: number, aoVencer: () => string): Promise<T> {
  return new Promise<T>((ok, falha) => {
    let falta = Math.ceil(prazoS / PASSO_S);
    const passo = () => {
      if (--falta > 0) agendado = relogio.agendar(passo, PASSO_S * 1000);
      else falha(new ForaDoPrazo(aoVencer()));
    };
    let agendado = relogio.agendar(passo, PASSO_S * 1000);
    trabalho.then(ok, falha).finally(() => agendado.cancelar());
  });
}
