// 0.24.0 (item 7): o detector de gasto à toa. Sem React, para testar sozinho. Só aponta sinais nos números das
// sessões que a tela de Uso já carregou; nada aqui muda o que o Reveza decide, e o texto nunca afirma desperdício como
// fato (são pistas para a pessoa conferir).
//
// Os sinais e os pisos saem da medida nos dados reais de uma instalação (docs/ARQUITETURA.md, gasto à toa): a saída por
// resposta não separava nada; separam a rotina que roda muitas vezes, a conversa que relê demais e a sessão bem acima do
// normal do próprio projeto.

import type { SessaoUso } from "@/dados/tipos"
import { chaveDia } from "./formato"

/** Rotina: sessões no período, dias com sessão, sessões por dia com uso, mediana de duração e custo somado. */
export const ROTINA_MIN_SESSOES = 20
export const ROTINA_MIN_DIAS = 3
export const ROTINA_MIN_POR_DIA = 4
export const ROTINA_MAX_MEDIANA_MIN = 15
export const ROTINA_MIN_USD = 5
/** Conversa que relê demais: respostas, tokens por resposta em média e custo. */
export const RELE_MIN_RESPOSTAS = 50
export const RELE_MIN_TOKENS_RESPOSTA = 300_000
export const RELE_MIN_USD = 5
/** Fora do padrão: vezes a mediana do projeto, sessões do projeto no período e custo. */
export const FORA_MIN_VEZES = 5
export const FORA_MIN_SESSOES_PROJETO = 5
export const FORA_MIN_USD = 20
/** Itens mostrados em cada lista; o total conta todos. */
export const MAX_ITENS = 5

export interface RotinaFrequente {
  /** A pasta; sem pasta, o nome do projeto. */
  chave: string
  projeto: string
  sessoes: number
  dias: number
  porDia: number
  medianaMin: number
  usd: number
}

export type MotivoSessao = "rele" | "foraDoPadrao"

export interface SessaoParaConferir {
  sessao: SessaoUso
  motivos: MotivoSessao[]
  tokensPorResposta: number
  /** Quantas vezes a mediana do projeto (só no motivo foraDoPadrao). */
  vezesMediana: number | null
}

export interface GastoAToa {
  rotinas: RotinaFrequente[]
  totalRotinas: number
  sessoes: SessaoParaConferir[]
  totalSessoes: number
  /** O custo de tudo que foi apontado, cada sessão uma vez. */
  usd: number
  /** usd sobre o custo de todas as sessões (0 sem custo). */
  fatia: number
}

const valor = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0)

function mediana(xs: number[]): number {
  if (!xs.length) return 0
  const o = [...xs].sort((a, b) => a - b)
  const m = Math.floor(o.length / 2)
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2
}

/** A chave do projeto: a pasta, que separa projetos de mesmo nome; sem pasta, o nome; sem os dois, nenhuma. */
function chaveDe(s: SessaoUso): string {
  return (s.pasta || "").trim() || (s.projeto || "").trim()
}

export function gastoAToa({ sessoes, agora }: { sessoes: SessaoUso[]; agora: Date }): GastoAToa {
  const grupos = new Map<string, SessaoUso[]>()
  for (const s of sessoes) {
    const k = chaveDe(s)
    if (!k) continue
    const g = grupos.get(k)
    if (g) g.push(s)
    else grupos.set(k, [s])
  }

  const rotinas: RotinaFrequente[] = []
  const medianas = new Map<string, number>()
  for (const [chave, g] of grupos) {
    if (g.length >= FORA_MIN_SESSOES_PROJETO) medianas.set(chave, mediana(g.map((s) => valor(s.usd))))
    if (g.length < ROTINA_MIN_SESSOES) continue
    const dias = new Set(g.map((s) => chaveDia(s.inicio))).size
    const porDia = g.length / dias
    const duracoes = g.map(
      (s) => ((s.fim ? new Date(s.fim) : agora).getTime() - new Date(s.inicio).getTime()) / 60_000
    )
    const medianaMin = mediana(duracoes)
    const usd = g.reduce((t, s) => t + valor(s.usd), 0)
    if (dias < ROTINA_MIN_DIAS || porDia < ROTINA_MIN_POR_DIA || medianaMin > ROTINA_MAX_MEDIANA_MIN) continue
    if (usd < ROTINA_MIN_USD) continue
    const recente = [...g].sort((a, b) => b.inicio.localeCompare(a.inicio)).find((s) => s.projeto) ?? g[0]
    rotinas.push({ chave, projeto: recente.projeto, sessoes: g.length, dias, porDia, medianaMin, usd })
  }
  rotinas.sort((a, b) => b.usd - a.usd || a.chave.localeCompare(b.chave))

  const conferir: SessaoParaConferir[] = []
  for (const s of sessoes) {
    const usd = valor(s.usd)
    const tokensPorResposta = s.respostas > 0 ? valor(s.tokens) / s.respostas : 0
    const motivos: MotivoSessao[] = []
    if (s.respostas >= RELE_MIN_RESPOSTAS && tokensPorResposta >= RELE_MIN_TOKENS_RESPOSTA && usd >= RELE_MIN_USD) {
      motivos.push("rele")
    }
    const med = medianas.get(chaveDe(s))
    let vezesMediana: number | null = null
    if (med !== undefined && med > 0 && usd >= FORA_MIN_USD && usd >= FORA_MIN_VEZES * med) {
      motivos.push("foraDoPadrao")
      vezesMediana = usd / med
    }
    if (motivos.length) conferir.push({ sessao: s, motivos, tokensPorResposta, vezesMediana })
  }
  conferir.sort((a, b) => valor(b.sessao.usd) - valor(a.sessao.usd) || a.sessao.id.localeCompare(b.sessao.id))

  // o custo do que foi apontado: cada sessão uma vez (a da rotina que também relê demais não conta em dobro)
  const apontadas = new Map<string, number>()
  for (const r of rotinas) for (const s of grupos.get(r.chave) ?? []) apontadas.set(s.id, valor(s.usd))
  for (const c of conferir) apontadas.set(c.sessao.id, valor(c.sessao.usd))
  const usd = [...apontadas.values()].reduce((t, v) => t + v, 0)
  const total = sessoes.reduce((t, s) => t + valor(s.usd), 0)

  return {
    rotinas: rotinas.slice(0, MAX_ITENS),
    totalRotinas: rotinas.length,
    sessoes: conferir.slice(0, MAX_ITENS),
    totalSessoes: conferir.length,
    usd,
    fatia: total > 0 ? usd / total : 0,
  }
}
