// Agregações do uso (uma linha por hora, conta, computador, projeto e modelo). Desde a 0.30.0, com o provedor: o Claude
// (uso_tokens, com a conta) e os outros assistentes, a OpenAI e o Gemini (uso_provedores, sem conta).

import type { LinhaUso, SessaoUso } from "@/dados/tipos"
import { chaveDia } from "./formato"

export type Dimensao = "conta" | "modelo" | "projeto" | "computador" | "provedor"
export type Metrica = "usd" | "tokens" | "respostas"

export interface Totais {
  usd: number
  tokens: number
  entrada: number
  saida: number
  cacheEscrita: number
  cacheLeitura: number
  respostas: number
  agentes: number
}

export function tokensDa(l: LinhaUso): number {
  return l.entrada + l.saida + l.cacheEscrita + l.cacheLeitura
}

export function valorDa(l: LinhaUso, m: Metrica): number {
  if (m === "usd") return l.usd
  if (m === "respostas") return l.respostas
  return tokensDa(l)
}

/** Os provedores que o painel conhece, na ordem em que aparecem. Outro que a nuvem mandar vem depois deles. */
export const PROVEDORES = ["claude", "openai", "gemini"] as const
/** "todos" ou um provedor. */
export type FiltroProvedor = string

// o painel não nomeia o assistente de código das contas do Reveza (regra da casa, i18n.test): o nome dele vem traduzido
// de quem chama ("uso.provedores.assistente"); os outros são marcas, iguais em todos os idiomas
const NOMES_PROVEDOR: Record<string, string> = { openai: "OpenAI", gemini: "Gemini" }

/** A linha de antes da 0.30.0 (sem provedor) é do Claude. */
export function provedorDa(l: LinhaUso): string {
  return l.provedor || "claude"
}

/** O nome do provedor como aparece na tela; `assistente` é o nome traduzido do das contas do Reveza. */
export function nomeProvedor(p: string, assistente: string): string {
  if (p === "claude") return assistente
  return NOMES_PROVEDOR[p] ?? p.charAt(0).toUpperCase() + p.slice(1)
}

/** As linhas de um provedor; "todos" devolve a mesma lista. */
export function comProvedor(linhas: LinhaUso[], filtro: FiltroProvedor): LinhaUso[] {
  return filtro === "todos" ? linhas : linhas.filter((l) => provedorDa(l) === filtro)
}

/** Só o Claude: o que conta por conta do Reveza, empresa e sessão (as telas de empresa e o relatório do mês). */
export function soClaude(linhas: LinhaUso[]): LinhaUso[] {
  return comProvedor(linhas, "claude")
}

export interface NumerosProvedor {
  provedor: string
  totais: Totais
  /** A parte dos tokens do período (0 a 1). */
  fatiaTokens: number
}

/** Os números de cada provedor: os conhecidos sempre (zerados quando não há uso), depois os outros. */
export function porProvedor(linhas: LinhaUso[]): NumerosProvedor[] {
  const grupos = new Map<string, LinhaUso[]>(PROVEDORES.map((p) => [p, []]))
  for (const l of linhas) {
    const p = provedorDa(l)
    const g = grupos.get(p)
    if (g) g.push(l)
    else grupos.set(p, [l])
  }
  const lista = [...grupos.entries()].map(([provedor, ls]) => ({ provedor, totais: totais(ls) }))
  const todos = lista.reduce((s, x) => s + x.totais.tokens, 0)
  return lista.map((x) => ({ ...x, fatiaTokens: todos > 0 ? x.totais.tokens / todos : 0 }))
}

export function grupoDa(l: LinhaUso, d: Dimensao): string {
  if (d === "provedor") return provedorDa(l)
  // a linha de outro provedor não tem conta do Reveza: fica no grupo do provedor, não no "sem conta" do Claude
  if (d === "conta") return l.contaId ?? (provedorDa(l) === "claude" ? "sem_conta" : `provedor:${provedorDa(l)}`)
  if (d === "modelo") return l.modelo
  if (d === "computador") return l.computadorId
  return l.projeto || "sem_projeto"
}

export function totais(linhas: LinhaUso[]): Totais {
  const t: Totais = {
    usd: 0,
    tokens: 0,
    entrada: 0,
    saida: 0,
    cacheEscrita: 0,
    cacheLeitura: 0,
    respostas: 0,
    agentes: 0,
  }
  for (const l of linhas) {
    t.usd += l.usd
    t.entrada += l.entrada
    t.saida += l.saida
    t.cacheEscrita += l.cacheEscrita
    t.cacheLeitura += l.cacheLeitura
    t.respostas += l.respostas
    t.agentes += l.agentes
  }
  t.tokens = t.entrada + t.saida + t.cacheEscrita + t.cacheLeitura
  return t
}

/** Lista dos dias (chave local "AAAA-MM-DD") entre duas datas, inclusive. */
export function diasEntre(de: Date, ate: Date): string[] {
  const dias: string[] = []
  const d = new Date(de.getFullYear(), de.getMonth(), de.getDate())
  const fim = new Date(ate.getFullYear(), ate.getMonth(), ate.getDate())
  while (d.getTime() <= fim.getTime()) {
    dias.push(chaveDia(d))
    d.setDate(d.getDate() + 1)
  }
  return dias
}

/** Uma linha por dia, com uma coluna por grupo: [{ dia, grupoA: 1.2, grupoB: 0 }, ...]. */
export function porDia(
  linhas: LinhaUso[],
  dimensao: Dimensao,
  metrica: Metrica,
  dias: string[],
  mapaGrupo: (g: string) => string = (g) => g
): { dados: Record<string, number | string>[]; grupos: string[] } {
  const grupos = new Set<string>()
  const porChave = new Map<string, Record<string, number | string>>()
  for (const dia of dias) porChave.set(dia, { dia })
  for (const l of linhas) {
    const dia = chaveDia(l.hora)
    const linha = porChave.get(dia)
    if (!linha) continue
    const g = mapaGrupo(grupoDa(l, dimensao))
    grupos.add(g)
    linha[g] = ((linha[g] as number) ?? 0) + valorDa(l, metrica)
  }
  const lista = [...grupos]
  const dados = [...porChave.values()].map((linha) => {
    for (const g of lista) if (linha[g] === undefined) linha[g] = 0
    return linha
  })
  return { dados, grupos: lista }
}

export interface ItemRanking {
  grupo: string
  valor: number
  fatia: number
}

export function ranking(linhas: LinhaUso[], dimensao: Dimensao, metrica: Metrica): ItemRanking[] {
  const soma = new Map<string, number>()
  for (const l of linhas) {
    const g = grupoDa(l, dimensao)
    soma.set(g, (soma.get(g) ?? 0) + valorDa(l, metrica))
  }
  const total = [...soma.values()].reduce((a, b) => a + b, 0)
  return [...soma.entries()]
    .map(([grupo, valor]) => ({
      grupo,
      valor,
      fatia: total > 0 ? valor / total : 0,
    }))
    .sort((a, b) => b.valor - a.valor)
}

/** Mapa de calor 7 x 24: linha 0 = segunda ... 6 = domingo; coluna = hora local. */
export function mapaCalor(linhas: LinhaUso[], metrica: Metrica): number[][] {
  const m = Array.from({ length: 7 }, () => new Array(24).fill(0))
  for (const l of linhas) {
    const t = new Date(l.hora)
    const dia = (t.getDay() + 6) % 7
    m[dia][t.getHours()] += valorDa(l, metrica)
  }
  return m
}

/**
 * Sessões novas (pelo dia em que começaram) e agentes (pela hora em que cada um começou, das linhas de uso) por dia. Os
 * agentes não saem das sessões: a sessão de editor fica aberta por semanas, e os agentes dela iam todos para o 1º dia.
 */
export function sessoesPorDia(
  sessoes: SessaoUso[],
  uso: LinhaUso[],
  dias: string[]
): { dia: string; sessoes: number; agentes: number }[] {
  const mapa = new Map(dias.map((d) => [d, { dia: d, sessoes: 0, agentes: 0 }]))
  for (const s of sessoes) {
    const linha = mapa.get(chaveDia(s.inicio))
    if (linha) linha.sessoes += 1
  }
  for (const l of uso) {
    const linha = mapa.get(chaveDia(l.hora))
    if (linha) linha.agentes += l.agentes
  }
  return [...mapa.values()]
}
