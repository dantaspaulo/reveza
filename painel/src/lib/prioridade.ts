// Prioridade por projeto (0.22.4, migração 0052): com as contas curtas, a sessão de prioridade baixa espera antes e a de
// alta não espera por essa regra. Quem decide a espera é o agente de cada computador; o painel só guarda a escolha. Sem
// React, para testar sozinho.

import type { Computador, PrioridadeProjeto } from "@/dados/tipos"

import type { UnidadeRascunho } from "./cadastro"
import { ondeRoda, vistoHaPouco } from "./checagem"
import { versaoNum } from "./empresas"

/** A primeira versão do agente que segura as sessões pela prioridade do projeto. */
export const VERSAO_PRIORIDADE = "0.22.4"

const VALORES: readonly PrioridadeProjeto[] = ["alta", "normal", "baixa"]

/** O valor da nuvem: só os três da lista; o resto vale como sem prioridade (normal, ou a do projeto de cima). */
export function prioridadeDe(v: unknown): PrioridadeProjeto | null {
  return typeof v === "string" && (VALORES as readonly string[]).includes(v) ? (v as PrioridadeProjeto) : null
}

/** O gatilho B como o agente lê (prioridade.ts do agente): inteiro de 30 a 95; fora disso, 75. */
export function gatilhoPrioridade(v: unknown): number {
  return typeof v === "number" && Number.isInteger(v) && v >= 30 && v <= 95 ? v : 75
}

/** Para comparar: no projeto, sem prioridade é normal; no subprojeto, null é "igual ao projeto" (outro valor). */
const comparavel = (u: Pick<UnidadeRascunho, "pai" | "prioridade">) => (u.pai ? (u.prioridade ?? null) : (u.prioridade ?? "normal"))

export interface MudancaPrioridade {
  /** O id da unidade no rascunho (provisório no projeto novo). */
  ref: string
  prioridade: PrioridadeProjeto | null
}

/**
 * As unidades cuja prioridade mudou em relação à nuvem. A unidade nova conta só quando a escolha não é a de fábrica.
 * Prioridade indefinida (nuvem antiga) nunca conta.
 */
export function prioridadesMudadas(base: UnidadeRascunho[], lista: UnidadeRascunho[]): MudancaPrioridade[] {
  const antes = new Map(base.map((u) => [u.id, u]))
  const mudou: MudancaPrioridade[] = []
  for (const u of lista) {
    if (u.prioridade === undefined) continue
    const velho = u.novo ? undefined : antes.get(u.id)
    const de = velho ? comparavel(velho) : comparavel({ pai: u.pai, prioridade: null })
    if (comparavel(u) !== de) mudou.push({ ref: u.id, prioridade: u.prioridade })
  }
  return mudou
}

/**
 * O que gravar por `painel_prioridade`, depois do cadastro: o projeto novo usa o id que a gravação do cadastro acabou de
 * criar. Quem ainda não tem id (o cadastro não o criou) fica de fora.
 */
export function planoDePrioridade(
  base: UnidadeRascunho[],
  lista: UnidadeRascunho[],
  criados: ReadonlyMap<string, string>
): { id: string; prioridade: PrioridadeProjeto | null }[] {
  const novos = new Set(lista.filter((u) => u.novo).map((u) => u.id))
  return prioridadesMudadas(base, lista).flatMap(({ ref, prioridade }) => {
    const id = criados.get(ref) ?? (novos.has(ref) ? null : ref)
    return id ? [{ id, prioridade }] : []
  })
}

/** A prioridade que vale: a do subprojeto, senão a do projeto de cima, senão normal (como `rvz_prioridade_de`). */
export function prioridadeEfetiva(u: UnidadeRascunho, lista: UnidadeRascunho[]): PrioridadeProjeto {
  if (u.prioridade) return u.prioridade
  const pai = u.pai ? lista.find((x) => x.id === u.pai) : undefined
  return pai?.prioridade ?? "normal"
}

type PcPrioridade = Pick<Computador, "id" | "nome" | "versao" | "vistoEm" | "revogado" | "atribuicao">

/**
 * Onde a escolha ainda não vale: com a prioridade que vale diferente de normal, os computadores ativos onde o projeto
 * roda, vistos nas últimas 24 h, com o agente abaixo da 0.22.4 (ou sem versão que se leia).
 */
export function computadoresSemPrioridade(
  u: UnidadeRascunho,
  lista: UnidadeRascunho[],
  computadores: PcPrioridade[],
  agora: Date
): PcPrioridade[] {
  if (prioridadeEfetiva(u, lista) === "normal") return []
  return ondeRoda(u, lista, computadores).filter(
    (p) => vistoHaPouco(p, agora) && versaoNum(p.versao) < versaoNum(VERSAO_PRIORIDADE)
  )
}
