// "Usar agora" (0.12.0, pedido do Paulo em 06/11/2026: "trocar pelo painel a conta e selecionar a conta que eu quero
// usar agora... eu teria resolvido isso com um clique"): o que impede uma conta de ir para um computador, pelas mesmas
// regras da nuvem (painel_trocar_agora): pausada, sem login, esgotada, em uso em outro computador. Esgotada desde a
// 0.16.0 (Paulo, 09/11/2026: "Contas esgotadas não podem ser usadas, o botão de usar agora nem deve ficar ativo").
// Desde a 0.26.0, também no limite da semana dela ou fora da agenda dela (a nuvem recusa e a decisão a tiraria).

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
  // como rvz_fora_da_regra: sem leitura da semana conta zero; a semana já renovada também
  if (conta.tetoSemana != null && (p7(conta, agora) ?? 0) >= conta.tetoSemana) return { motivo: "teto" }
  if (fuso && agendaAgora(conta.agenda, agora, fuso) === false) return { motivo: "foraDaAgenda" }
  return null
}

/** O que impede a conta neste computador (null: dá para usar agora). */
export function bloqueioUsar(
  conta: Conta,
  pc: Computador,
  estado: EstadoUsar,
  agora: Date = new Date(),
): BloqueioUsar | null {
  const daConta = bloqueioDaConta(conta, agora, estado.config?.fuso)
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
