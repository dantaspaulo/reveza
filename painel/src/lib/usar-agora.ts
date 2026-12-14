// "Usar agora" (0.12.0, pedido do Paulo em 06/11/2026: "trocar pelo painel a conta e selecionar a conta que eu quero
// usar agora... eu teria resolvido isso com um clique"): o que impede uma conta de ir para um computador, pelas mesmas
// regras da nuvem (painel_trocar_agora): pausada, sem login, esgotada, em uso em outro computador. Esgotada desde a
// 0.16.0 (Paulo, 09/11/2026: "Contas esgotadas não podem ser usadas, o botão de usar agora nem deve ficar ativo").
// Desde a 0.26.0, também fora da agenda dela (a nuvem recusa e a decisão a tiraria). O limite da semana dela (o teto)
// recusou da 0.26.0 à 0.26.1; desde a 0.27.0 (0065, pedido do Paulo em 14/12/2026: "se eu usar o painel, não tem regra
// disso") a escolha à mão passa por cima dele, sem mudá-lo, e a tela só avisa (passouDoTeto).

import { agendaAgora, atribuicaoDe, cheia, p7, provedorDaConta } from "@/dados/derivados"
import type { Computador, Conta, Instantaneo } from "@/dados/tipos"

export type BloqueioUsar =
  | { motivo: "pausada" }
  | { motivo: "semLogin" }
  | { motivo: "esgotada" }
  | { motivo: "teto" }
  | { motivo: "foraDaAgenda" }
  | { motivo: "ocupada"; computador: string }
  | { motivo: "jaUsa" }
  | { motivo: "semAgy" }

/** O estado que a escolha lê: os computadores e, quando há, o fuso da agenda. */
type EstadoUsar = Pick<Instantaneo, "computadores"> & { config?: Pick<Instantaneo["config"], "fuso"> }

/** Os computadores que podem receber uma conta: ligados ao painel, sem os revogados e os que ainda não entraram. */
export function computadoresParaUsar(estado: Pick<Instantaneo, "computadores">): Computador[] {
  return estado.computadores.filter((pc) => !pc.revogado && pc.sistema !== "pendente")
}

/**
 * O que impede a conta, em qualquer computador: pausada, sem login, esgotada (100% numa janela que ainda não
 * renovou: 5 horas, semana ou semana de uma família de modelo), no limite da semana definido para ela, ou fora da
 * agenda dela no fuso dado (sem o fuso, ou com um que não se lê, a agenda não pesa, como na nuvem) (null: nada).
 */
export function bloqueioDaConta(conta: Conta, agora: Date = new Date(), fuso?: string): BloqueioUsar | null {
  if (conta.pausada) return { motivo: "pausada" }
  if (conta.precisaLogin) return { motivo: "semLogin" }
  const v = cheia(conta, agora)
  if (v !== null && v >= 100) return { motivo: "esgotada" }
  if (passouDoTeto(conta, agora)) return { motivo: "teto" }
  if (fuso && agendaAgora(conta.agenda, agora, fuso) === false) return { motivo: "foraDaAgenda" }
  return null
}

/** A semana da conta chegou ao limite definido para ela (como rvz_fora_da_regra: sem leitura, ou já renovada, é zero). */
export function passouDoTeto(conta: Conta, agora: Date = new Date()): boolean {
  return conta.tetoSemana != null && (p7(conta, agora) ?? 0) >= conta.tetoSemana
}

/**
 * A nota "passou do limite da semana, a escolha à mão passa por cima" vale só quando o limite é o que pegaria: a conta
 * pausada, sem login ou esgotada não pode ser escolhida nem à mão, e a nota ali diria o contrário do selo.
 */
export function notaTetoManual(conta: Conta, agora: Date = new Date()): boolean {
  return bloqueioDaConta(conta, agora)?.motivo === "teto"
}

/**
 * O que impede a ESCOLHA À MÃO da conta (painel_trocar_agora da 0065): o mesmo que bloqueioDaConta, menos o limite da
 * semana, que só vale para a escolha automática. A agenda continua valendo, também quando os dois pegam juntos.
 */
export function bloqueioManualDaConta(conta: Conta, agora: Date = new Date(), fuso?: string): BloqueioUsar | null {
  const bloqueio = bloqueioDaConta(conta, agora, fuso)
  if (bloqueio?.motivo !== "teto") return bloqueio
  return fuso && agendaAgora(conta.agenda, agora, fuso) === false ? { motivo: "foraDaAgenda" } : null
}

/** O que impede a conta neste computador (null: dá para usar agora). */
export function bloqueioUsar(
  conta: Conta,
  pc: Computador,
  estado: EstadoUsar,
  agora: Date = new Date(),
): BloqueioUsar | null {
  const daConta = bloqueioManualDaConta(conta, agora, estado.config?.fuso)
  if (daConta) return daConta
  // a ocupação é dentro do provedor da conta (v3): a atribuição do outro provedor no mesmo computador não é ela
  const provedor = provedorDaConta(conta)
  // 0.25.0: conta do agy só em computador que roda o agy (a nuvem recusa nos outros)
  if (provedor === "agy" && !pc.provedores?.includes("agy")) return { motivo: "semAgy" }
  if (atribuicaoDe(pc, provedor)?.contaId === conta.id) return { motivo: "jaUsa" }
  // como a nuvem: qualquer outro computador com a conta (o revogado perde a dele ao ser revogado)
  const outro = estado.computadores.find((q) => q.id !== pc.id && atribuicaoDe(q, provedor)?.contaId === conta.id)
  return outro ? { motivo: "ocupada", computador: outro.nome } : null
}

/** O botão "Usar agora" da conta faz sentido: há algum computador em que ela pode entrar agora. */
export function podeUsarEmAlgum(conta: Conta, estado: EstadoUsar, agora: Date = new Date()): boolean {
  return computadoresParaUsar(estado).some((pc) => bloqueioUsar(conta, pc, estado, agora) === null)
}

/**
 * O motivo para mostrar junto do estado da conta na lista quando ela não pode ser escolhida em computador nenhum e o
 * estado não diz por quê (o selo diz "Livre" e a agenda fechou, por exemplo). Pausada, sem login e esgotada o selo já
 * diz; a conta que já é de um computador da lista aparece em uso. Null: dá para escolher, ou o selo já explica.
 */
export function motivoNaLista(conta: Conta, estado: EstadoUsar, agora: Date = new Date()): BloqueioUsar | null {
  const pcs = computadoresParaUsar(estado)
  if (pcs.length === 0) return null
  const motivos = pcs.map((pc) => bloqueioUsar(conta, pc, estado, agora))
  if (motivos.some((m) => m === null || m.motivo === "jaUsa")) return null
  const m = motivos[0]!
  return m.motivo === "pausada" || m.motivo === "semLogin" || m.motivo === "esgotada" ? null : m
}
