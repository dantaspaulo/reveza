import { describe, expect, it } from "vitest"

import type { Computador } from "@/dados/tipos"

import { rascunhoDe, type UnidadeRascunho } from "./cadastro"
import {
  computadoresSemPrioridade,
  gatilhoPrioridade,
  planoDePrioridade,
  prioridadeDe,
  prioridadeEfetiva,
  prioridadesMudadas,
  VERSAO_PRIORIDADE,
} from "./prioridade"

const u = (id: string, campos: Partial<UnidadeRascunho> = {}): UnidadeRascunho => ({
  id,
  novo: false,
  nome: id,
  pai: null,
  cor: 0,
  modo: "desligado",
  contas: [],
  pastas: [],
  titulos: [],
  prioridade: null,
  ...campos,
})

const AGORA = new Date("2026-11-28T12:00:00Z")
const umaHora = new Date(AGORA.getTime() - 3_600_000).toISOString()
const doisDias = new Date(AGORA.getTime() - 48 * 3_600_000).toISOString()
type Pc = Pick<Computador, "id" | "nome" | "versao" | "vistoEm" | "revogado" | "atribuicao">
const pc = (id: string, extra: Partial<Pc> = {}): Pc => ({
  id,
  nome: id.toUpperCase(),
  versao: "0.22.4",
  vistoEm: umaHora,
  revogado: false,
  atribuicao: null,
  ...extra,
})

describe("prioridade por projeto no painel (0.22.4)", () => {
  it("a versão que entende a prioridade é a 0.22.4", () => {
    expect(VERSAO_PRIORIDADE).toBe("0.22.4")
  })

  it("lê da nuvem só os três valores; o resto vale como sem prioridade", () => {
    expect(prioridadeDe("alta")).toBe("alta")
    expect(prioridadeDe("normal")).toBe("normal")
    expect(prioridadeDe("baixa")).toBe("baixa")
    for (const v of [null, undefined, "", "Alta", "urgente", 1, {}]) expect(prioridadeDe(v)).toBeNull()
  })

  it("o gatilho B fora da faixa, fracionado ou de outro tipo aparece como 75", () => {
    expect(gatilhoPrioridade(30)).toBe(30)
    expect(gatilhoPrioridade(95)).toBe(95)
    expect(gatilhoPrioridade(60)).toBe(60)
    for (const v of [29, 96, 70.5, "80", null, undefined, Number.NaN]) expect(gatilhoPrioridade(v)).toBe(75)
  })

  it("o rascunho traz a prioridade só com a nuvem nova (sem ela, o campo não existe)", () => {
    const empresas = [
      { id: "a", nome: "A", cor: 0, transbordo: "nenhum" as const, transbordoContas: [], separar: false, criadaEm: "", pai: null, modo: null, herdarTransbordo: true, prioridade: "baixa" as const },
      { id: "b", nome: "B", cor: 0, transbordo: "nenhum" as const, transbordoContas: [], separar: false, criadaEm: "", pai: "a", modo: null, herdarTransbordo: true },
    ]
    const nova = rascunhoDe({ empresas, marcas: [], regras: [], prioridadeNaNuvem: true })
    expect(nova.find((x) => x.id === "a")!.prioridade).toBe("baixa")
    expect(nova.find((x) => x.id === "b")!.prioridade).toBeNull()
    const velha = rascunhoDe({ empresas, marcas: [], regras: [] })
    for (const x of velha) expect(x.prioridade).toBeUndefined()
  })

  it("no projeto, sem prioridade é o mesmo que Normal: escolher Normal não grava nada", () => {
    const base = [u("a", { prioridade: null })]
    expect(prioridadesMudadas(base, [u("a", { prioridade: "normal" })])).toEqual([])
    expect(prioridadesMudadas([u("a", { prioridade: "normal" })], [u("a", { prioridade: null })])).toEqual([])
    expect(prioridadesMudadas(base, [u("a", { prioridade: "baixa" })])).toEqual([{ ref: "a", prioridade: "baixa" }])
    expect(prioridadesMudadas([u("a", { prioridade: "alta" })], [u("a", { prioridade: "normal" })])).toEqual([
      { ref: "a", prioridade: "normal" },
    ])
  })

  it("no subprojeto, Normal é diferente de Igual ao projeto, e voltar a seguir o projeto grava null", () => {
    const sub = (p: UnidadeRascunho["prioridade"]) => u("s", { pai: "a", modo: null, prioridade: p })
    const base = [u("a"), sub(null)]
    expect(prioridadesMudadas(base, [u("a"), sub("normal")])).toEqual([{ ref: "s", prioridade: "normal" }])
    expect(prioridadesMudadas([u("a"), sub("baixa")], [u("a"), sub(null)])).toEqual([{ ref: "s", prioridade: null }])
    expect(prioridadesMudadas(base, [u("a"), sub(null)])).toEqual([])
  })

  it("nuvem antiga (prioridade indefinida) nunca grava prioridade", () => {
    const sem = (id: string, extra: Partial<UnidadeRascunho> = {}) => {
      const x = u(id, extra)
      delete x.prioridade
      return x
    }
    expect(prioridadesMudadas([sem("a")], [sem("a", { nome: "outro" })])).toEqual([])
    expect(prioridadesMudadas([], [sem("n", { novo: true })])).toEqual([])
  })

  it("projeto novo só grava quando a escolha não é a de fábrica", () => {
    expect(prioridadesMudadas([], [u("n", { novo: true, prioridade: null })])).toEqual([])
    expect(prioridadesMudadas([], [u("n", { novo: true, prioridade: "normal" })])).toEqual([])
    expect(prioridadesMudadas([], [u("n", { novo: true, prioridade: "alta" })])).toEqual([{ ref: "n", prioridade: "alta" }])
    expect(prioridadesMudadas([u("a")], [u("a"), u("ns", { novo: true, pai: "a", prioridade: null })])).toEqual([])
    expect(prioridadesMudadas([u("a")], [u("a"), u("ns", { novo: true, pai: "a", prioridade: "normal" })])).toEqual([
      { ref: "ns", prioridade: "normal" },
    ])
  })

  it("o plano usa o id que o cadastro acabou de criar e pula quem ainda não tem id", () => {
    const lista = [u("a", { prioridade: "alta" }), u("tmp-1", { novo: true, prioridade: "baixa" }), u("tmp-2", { novo: true, prioridade: "baixa" })]
    const criados = new Map([["tmp-1", "uuid-1"]])
    expect(planoDePrioridade([u("a")], lista, criados)).toEqual([
      { id: "a", prioridade: "alta" },
      { id: "uuid-1", prioridade: "baixa" },
    ])
  })

  it("a prioridade que vale: a do subprojeto, senão a do projeto, senão normal", () => {
    const lista = [u("a", { prioridade: "baixa" }), u("s", { pai: "a", prioridade: null }), u("t", { pai: "a", prioridade: "normal" })]
    expect(prioridadeEfetiva(lista[0]!, lista)).toBe("baixa")
    expect(prioridadeEfetiva(lista[1]!, lista)).toBe("baixa")
    expect(prioridadeEfetiva(lista[2]!, lista)).toBe("normal")
    expect(prioridadeEfetiva(u("x", { prioridade: null }), [])).toBe("normal")
    expect(prioridadeEfetiva(u("o", { pai: "sumiu", prioridade: null }), [])).toBe("normal")
  })

  it("avisa dos computadores onde o projeto roda, vistos em 24 h, que ainda não entendem a prioridade", () => {
    const pcs = [
      pc("mac"),
      pc("air", { versao: "0.21.2" }),
      pc("vps", { versao: "0.22.3" }),
      pc("velho", { versao: "0.20.0", vistoEm: doisDias }),
      pc("fora", { versao: "0.19.0", revogado: true }),
      pc("estranho", { versao: "dev" }),
    ]
    const todos = [u("a", { prioridade: "baixa", computadores: null })]
    expect(computadoresSemPrioridade(todos[0]!, todos, pcs, AGORA).map((p) => p.nome)).toEqual(["AIR", "VPS", "ESTRANHO"])
    // o subprojeto roda onde o projeto de cima roda
    const so = [u("a", { prioridade: "normal", computadores: ["air", "mac"] }), u("s", { pai: "a", prioridade: "baixa" })]
    expect(computadoresSemPrioridade(so[1]!, so, pcs, AGORA).map((p) => p.nome)).toEqual(["AIR"])
  })

  it("prioridade normal que vale não pede aviso nenhum", () => {
    const lista = [u("a", { prioridade: null, computadores: null })]
    expect(computadoresSemPrioridade(lista[0]!, lista, [pc("air", { versao: "0.21.2" })], AGORA)).toEqual([])
  })
})
