// O login que termina sozinho na tela (0.34.3). A janela abre no computador, a pessoa entra lá, e quem pediu precisa saber em
// segundos que acabou, sem esperar a releitura do painel. O computador já conta o fim num evento com o número do login, e a
// nuvem registra outro quando guarda o login novo. Os dois são precisos: a conta em uso noutro computador termina o login e não
// o guarda, e aí "Pronto" seria mentira (30/12/2026).

import { compararVersao } from "@/dados/derivados"
import type { Computador, Evento } from "@/dados/tipos"

export type FimDoLogin =
  /** `aviso`: o login terminou, e o computador ainda não conseguiu conferir (o cofre de senhas dele não respondeu). */
  | { fase: "esperando"; aviso: string | null }
  /** Terminou no computador; a nuvem ainda não disse que guardou. */
  | { fase: "entrou" }
  /** A conta está em uso noutro computador: o login novo ficou guardado neste, que o manda sozinho quando ela for solta (0.34.4). */
  | { fase: "espera" }
  | { fase: "guardado" }
  | { fase: "erro"; texto: string | null }

export interface PedidoDeLogin {
  loginId: string
  computadorId: string
  /** null: conta nova, que ainda não tem número na nuvem. */
  contaId: string | null
  email: string
}

/** O registro na nuvem e o aviso do fim saem juntos do computador, e um pode chegar antes do outro. */
const JUNTOS_MS = 10_000

export function fimDoLogin(eventos: Evento[], pedido: PedidoDeLogin): FimDoLogin {
  const daqui = eventos
    .filter((e) => e.dados.computador === pedido.computadorId)
    .sort((a, b) => Date.parse(b.em) - Date.parse(a.em))
  const fim = daqui.find((e) => e.dados.login_id === pedido.loginId)
  if (!fim) return { fase: "esperando", aviso: daqui.find((e) => e.tipo === "aviso" && e.dados.login === pedido.loginId)?.texto ?? null }
  if (fim.dados.estado !== "ok") return { fase: "erro", texto: fim.texto || null }
  const guardou = daqui.some(
    (e) =>
      // só o registro da própria nuvem leva a organização, mesmo vazia
      "organizacao_id" in e.dados &&
      Date.parse(e.em) >= Date.parse(fim.em) - JUNTOS_MS &&
      (pedido.contaId ? e.dados.conta === pedido.contaId : e.texto.startsWith(`${pedido.email} (`))
  )
  if (guardou) return { fase: "guardado" }
  return { fase: daqui.some((e) => e.dados.login_id === pedido.loginId && e.dados.espera === true) ? "espera" : "entrou" }
}

/** O que se sabe de cada computador na hora de escolher onde o login abre. */
export interface OndeAbrir {
  /** O último Entrar de cada um abriu janela? Quem não está aqui nunca contou, e vale como quem abre. */
  abre: Record<string, boolean>
  /** O computador em que a pessoa entrou pela última vez, neste navegador. */
  daPessoa: string | null
}

/** A ordem da lista: em dia antes de atrasado, quem abre janela antes de quem não abre, e o da pessoa primeiro. */
export function naOrdemDoLogin(
  computadores: Computador[],
  { atrasado, abre, daPessoa }: OndeAbrir & { atrasado: (c: Computador) => boolean }
): Computador[] {
  const peso = (c: Computador) => (atrasado(c) ? 4 : 0) + (abre[c.id] === false ? 2 : 0) + (c.id === daPessoa ? 0 : 1)
  return [...computadores].sort((a, b) => peso(a) - peso(b))
}

/** O computador guarda o login novo de uma conta em uso noutro até ela ser solta (agente 0.34.4). Antes, ele se perdia. */
export function guardaAteSoltar(pc: Computador | undefined): boolean {
  return compararVersao(pc?.versao || "0", "0.34.4") >= 0
}

const CHAVE = "reveza.login.computador"
type Guarda = Pick<Storage, "getItem" | "setItem">

export function computadorDaPessoa(guarda?: Guarda): string | null {
  try {
    return (guarda ?? localStorage).getItem(CHAVE)
  } catch {
    return null
  }
}

/** Ela entrou pela janela que abriu neste computador: é onde ela costuma estar. */
export function lembrarComputador(id: string, guarda?: Guarda): void {
  try {
    ;(guarda ?? localStorage).setItem(CHAVE, id)
  } catch {
    // navegador que não guarda: a lista segue na ordem de sempre
  }
}
