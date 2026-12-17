import { describe, expect, it } from "vitest"

import type { Empresa } from "@/dados/tipos"

import {
  alteradas,
  alternarComputador,
  computadoresAtivos,
  contasDe,
  ligada,
  modoAlternado,
  ondeEsta,
  pastasEm,
  planoDeAlocar,
  planoDeGravar,
  projetosDaConta,
  projetosEmTodos,
  rascunhoDe,
  rodaEm,
  rodaNoComputador,
  saemDaConta,
  validar,
  type UnidadeRascunho,
} from "./cadastro"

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
  ...campos,
})
const pasta = (padrao: string, computador: string | null = null) => ({ padrao, computador })

describe("a chave de ligar", () => {
  it("empresa em teste conta como desligada", () => {
    const e = u("e", { modo: "sombra" })
    expect(ligada(e, [e])).toBe(false)
    expect(modoAlternado(e, [e])).toBe("ligado")
  })

  it("projeto segue a empresa; virar a chave para o mesmo estado volta a seguir", () => {
    const e = u("e", { modo: "ligado", contas: ["a"] })
    const p = u("p", { pai: "e", modo: null })
    expect(ligada(p, [e, p])).toBe(true)
    expect(modoAlternado(p, [e, p])).toBe("desligado")
    const fora = { ...p, modo: "desligado" as const }
    expect(modoAlternado(fora, [e, fora])).toBeNull()
  })

  it("projeto em teste segue o estado real da empresa", () => {
    const e = u("e", { modo: "ligado" })
    const p = u("p", { pai: "e", modo: "sombra" })
    expect(ligada(p, [e, p])).toBe(true)
  })
})

describe("contas e pastas", () => {
  it("alocar conta não bloqueia por regras antigas que a operação não altera", () => {
    const regras = Array.from({ length: 101 }, (_, i) => pasta(`~/pasta/${i}`, "pc1"))
    const lista = [u("e", { pastas: regras })]
    expect(planoDeAlocar(lista, "e", "conta", true, [])?.erro).toBeNull()
  })
  it("projeto sem conta usa a da empresa; com conta, só a dele", () => {
    const e = u("e", { contas: ["a"] })
    const p = u("p", { pai: "e" })
    const q = u("q", { pai: "e", contas: ["b"] })
    expect(contasDe(p, [e, p, q])).toEqual(["a"])
    expect(contasDe(q, [e, p, q])).toEqual(["b"])
  })

  it("a pasta vale no computador dela ou em todos", () => {
    const e = u("e", { pastas: [pasta("~/todos"), pasta("~/um", "pc1"), pasta("~/dois", "pc2")] })
    expect(pastasEm(e, "pc1").map((x) => x.pasta.padrao)).toEqual(["~/todos", "~/um"])
  })

  it("a empresa roda onde ela ou um projeto dela tem pasta", () => {
    const e = u("e")
    const p = u("p", { pai: "e", pastas: [pasta("~/p", "pc1")] })
    expect(rodaEm(e, [e, p], "pc1")).toBe(true)
    expect(rodaEm(e, [e, p], "pc2")).toBe(false)
  })
})

describe("conferir antes de salvar", () => {
  it("pede nome e conta", () => {
    expect(validar([u("e", { nome: " " })])?.chave).toBe("erroNomeEmpresa")
    expect(validar([u("e", { modo: "ligado" })])?.chave).toBe("erroConta")
  })

  it("projeto ligado sem conta passa se a empresa tem conta", () => {
    const e = u("e", { contas: ["a"] })
    expect(validar([e, u("p", { pai: "e", modo: "ligado" })])).toBeNull()
    expect(validar([u("e"), u("p", { pai: "e", modo: "ligado" })])?.chave).toBe("erroConta")
  })

  it("regra por título de agente conta como rodar no computador, e removê-la é uma mudança", () => {
    const regra = { tipo: "titulo" as const, padrao: "Agente X", computador: "pc1" }
    const e = u("e", { titulos: [regra] })
    expect(rodaEm(e, [e], "pc1")).toBe(true)
    expect(rodaEm(e, [e], "pc2")).toBe(false)
    const sem = { ...e, titulos: [] }
    expect(alteradas([e], [sem]).map((x) => x.id)).toEqual(["e"])
    expect(planoDeGravar([e], [sem])[0].campos.pastas).toEqual([])
  })

  it("o que outra pessoa salvou enquanto eu editava não volta ao valor antigo", () => {
    const foto = [u("a", { nome: "A" }), u("b", { nome: "B" })]
    const meu = [u("a", { nome: "A editada" }), u("b", { nome: "B" })]
    expect(planoDeGravar(foto, meu).map((p) => p.id)).toEqual(["a"])
  })

  it("editar o nome não regrava contas ou regras alteradas por outra pessoa na mesma unidade", () => {
    const foto = [u("a", { nome: "Antes", contas: ["conta1"], pastas: [pasta("~/um", "pc1")] })]
    const meu = [u("a", { nome: "Depois", contas: ["conta1"], pastas: [pasta("~/um", "pc1")] })]
    expect(planoDeGravar(foto, meu)[0]!.campos).toEqual({ nome: "Depois" })
  })

  it("cadastro antigo com problema não impede de salvar outra empresa", () => {
    const antiga = u("antiga", { modo: "ligado" })
    const editada = u("editada", { nome: "Nova" })
    expect(validar([antiga, editada], [editada])).toBeNull()
  })

  it("a empresa que muda confere também os projetos dela", () => {
    const e = u("e", { contas: [] })
    const p = u("p", { pai: "e", modo: "ligado" })
    expect(validar([e, p], [e])).toMatchObject({ id: "p", chave: "erroConta" })
  })

  it("mesmo nome só conflita dentro da mesma empresa", () => {
    expect(validar([u("e", { nome: "A" }), u("f", { nome: "a" })])?.chave).toBe("erroDuplicado")
    const lista = [u("e"), u("f"), u("p", { nome: "Site", pai: "e" }), u("q", { nome: "Site", pai: "f" })]
    expect(validar(lista)).toBeNull()
  })

  it("a mesma pasta em dois donos conflita, menos em computadores diferentes", () => {
    const um = [u("e", { pastas: [pasta("~/x/")] }), u("f", { pastas: [pasta("~/X", "pc1")] })]
    expect(validar(um)).toMatchObject({ chave: "erroPasta", pasta: "~/x/", dono: "f" })
    const dois = [u("e", { pastas: [pasta("~/x", "pc1")] }), u("f", { pastas: [pasta("~/x", "pc2")] })]
    expect(validar(dois)).toBeNull()
  })

  it("0.21.1: o mesmo texto de agente em dois projetos conflita no mesmo computador, não em computadores diferentes", () => {
    const texto = (padrao: string, computador: string | null) => ({ tipo: "titulo" as const, padrao, computador })
    const a = u("a", { titulos: [texto("Vendas", "pc1")] })
    expect(validar([a, u("b", { titulos: [texto(" vendas ", "pc1")] })], [u("b")])).toEqual({
      id: "b",
      chave: "erroTexto",
      pasta: "vendas",
      dono: "a",
    })
    expect(validar([a, u("b", { titulos: [texto("Vendas", null)] })], [u("b")])?.chave).toBe("erroTexto")
    expect(validar([a, u("b", { titulos: [texto("Vendas", "pc2")] })], [u("b")])).toBeNull()
  })

  it("avisa antes de salvar mais de 100 regras na mesma unidade", () => {
    const regras = Array.from({ length: 101 }, (_, i) => pasta(`~/agentes/${i}`, "pc1"))
    expect(validar([u("a", { pastas: regras.slice(0, 100) })])).toBeNull()
    expect(validar([u("a", { pastas: regras })])).toMatchObject({ id: "a", chave: "erroRegras" })
  })
})

describe("a ordem de gravar", () => {
  it("solta textos que mudam de dono antes de adicioná-los em outro projeto", () => {
    const titulo = (padrao: string) => ({ tipo: "titulo" as const, padrao, computador: "pc1" })
    const base = [u("a", { titulos: [titulo("Alfa")] }), u("b", { titulos: [titulo("Beta")] })]
    const lista = [u("a", { titulos: [titulo("Beta")] }), u("b", { titulos: [titulo("Alfa")] })]
    const passos = planoDeGravar(base, lista)
    expect(passos.slice(0, 2)).toEqual([
      { id: "a", novo: false, campos: { pastas: [] } },
      { id: "b", novo: false, campos: { pastas: [] } },
    ])
  })

  it("ao soltar uma pasta, não adiciona cedo um texto que ainda pertence a outro projeto", () => {
    const titulo = { tipo: "titulo" as const, padrao: "Suporte", computador: "pc1" }
    const base = [u("a", { pastas: [pasta("~/x", "pc1")] }), u("b", { titulos: [titulo] })]
    const lista = [u("a", { titulos: [titulo] }), u("b", { pastas: [pasta("~/x", "pc1")] })]
    const passos = planoDeGravar(base, lista)
    expect(passos.slice(0, 2)).toEqual([
      { id: "a", novo: false, campos: { pastas: [] } },
      { id: "b", novo: false, campos: { pastas: [] } },
    ])
  })
  it("só grava o que mudou, ignorando pasta vazia", () => {
    const base = [u("e", { pastas: [pasta("~/x")] })]
    expect(alteradas(base, [u("e", { pastas: [pasta("~/x"), pasta("  ", "pc1")] })])).toEqual([])
    expect(planoDeGravar(base, base)).toEqual([])
  })

  it("empresa nova vem antes do projeto; empresa que perde a conta vem depois dele", () => {
    const base = [u("e", { contas: ["a"] }), u("p", { pai: "e", modo: "ligado" })]
    const lista = [
      u("e", { contas: [] }),
      u("p", { pai: "e", modo: "ligado", contas: ["b"] }),
      u("n", { novo: true, contas: ["c"] }),
    ]
    expect(planoDeGravar(base, lista).map((x) => x.id)).toEqual(["n", "p", "e"])
  })

  it("a pasta que muda de dono é solta antes, sem perder a regra por título", () => {
    const titulos = [{ tipo: "titulo" as const, padrao: "Agente", computador: null }]
    const base = [u("e", { pastas: [pasta("~/x"), pasta("~/fica")], titulos }), u("f")]
    const lista = [u("e", { pastas: [pasta("~/fica")], titulos }), u("f", { pastas: [pasta("~/x")] })]
    const plano = planoDeGravar(base, lista)
    expect(plano.map((x) => x.id)).toEqual(["e", "e", "f"])
    expect(plano[0].campos).toEqual({
      pastas: [{ tipo: "pasta", padrao: "~/fica", computador: null }, ...titulos],
    })
  })

  it("0.21.1: cada texto de agente vai uma vez só, também ao soltar uma pasta (a nuvem recusaria a gravação)", () => {
    const repetidos = [
      { tipo: "titulo" as const, padrao: "Vendas", computador: "pc1" },
      { tipo: "titulo" as const, padrao: " vendas", computador: "pc1" },
      { tipo: "titulo" as const, padrao: "Vendas", computador: null },
    ]
    const um = [{ tipo: "titulo", padrao: "Vendas", computador: "pc1" }, { tipo: "titulo", padrao: "Vendas", computador: null }]
    expect(planoDeGravar([u("a")], [u("a", { titulos: repetidos })])[0]!.campos.pastas).toEqual(um)
    const base = [u("e", { pastas: [pasta("~/x")], titulos: repetidos }), u("f")]
    const lista = [u("e", { titulos: repetidos }), u("f", { pastas: [pasta("~/x")] })]
    expect(planoDeGravar(base, lista)[0]!.campos.pastas).toEqual(um)
  })

  it("só o cadastro novo leva cor e empresa", () => {
    const [passo] = planoDeGravar([], [u("n", { novo: true, pai: "e", cor: 3 })])
    expect(passo.campos).toMatchObject({ cor: 3, pai: "e" })
    const [editado] = planoDeGravar([u("x")], [u("x", { nome: "Novo" })])
    expect(editado.campos).not.toHaveProperty("cor")
    expect(editado.campos).not.toHaveProperty("pai")
  })
})

describe("projeto por computador", () => {
  const ativos = ["pc1", "pc2"]
  const daNuvem = (id: string, o: Partial<Empresa> = {}): Empresa => ({
    id,
    nome: id,
    cor: 0,
    transbordo: "nenhum",
    transbordoContas: [],
    separar: false,
    criadaEm: "2026-11-01T00:00:00Z",
    pai: null,
    modo: null,
    herdarTransbordo: true,
    ...o,
  })

  it("com a escolha, aparece só nos computadores escolhidos; em todos, aparece em todos", () => {
    const so = u("e", { computadores: ["pc1"] })
    expect(rodaNoComputador(so, "pc1", ativos)).toBe(true)
    expect(rodaNoComputador(so, "pc2", ativos)).toBe(false)
    const todos = u("t", { computadores: null })
    expect(ativos.every((pc) => rodaNoComputador(todos, pc, ativos))).toBe(true)
  })

  it("nuvem antiga, sem a escolha: aparece em todos, como antes", () => {
    const antigo = u("e")
    expect(ativos.every((pc) => rodaNoComputador(antigo, pc, ativos))).toBe(true)
  })

  it("o único computador foi removido: o projeto não some, aparece em todas as abas para escolher outro", () => {
    const orfao = u("e", { computadores: ["removido"] })
    expect(ativos.every((pc) => rodaNoComputador(orfao, pc, ativos))).toBe(true)
    const misto = u("m", { computadores: ["removido", "pc2"] })
    expect(rodaNoComputador(misto, "pc1", ativos)).toBe(false)
    expect(rodaNoComputador(misto, "pc2", ativos)).toBe(true)
  })

  it("desmarcar o último computador deixa o projeto na tela até escolher outro", () => {
    expect(rodaNoComputador(u("e", { computadores: [] }), "pc1", ativos)).toBe(true)
  })

  it("computador removido não conta como lugar onde o projeto roda de verdade", () => {
    expect(computadoresAtivos(u("t", { computadores: null }), ativos)).toBeNull()
    expect(computadoresAtivos(u("a"), ativos)).toBeNull()
    expect(computadoresAtivos(u("m", { computadores: ["removido", "pc2"] }), ativos)).toEqual(["pc2"])
    expect(computadoresAtivos(u("o", { computadores: ["removido"] }), ativos)).toEqual([])
  })

  it("lê da nuvem a escolha do projeto; o subprojeto e a nuvem antiga ficam sem", () => {
    const d = {
      empresas: [
        daNuvem("e", { emTodosComputadores: false }),
        daNuvem("f", { emTodosComputadores: true }),
        daNuvem("p", { pai: "e" }),
      ],
      marcas: [],
      regras: [],
      computadoresNaNuvem: true,
      computadores: [
        { empresaId: "e", computadorId: "pc2" },
        { empresaId: "e", computadorId: "pc1" },
      ],
    }
    const de = (l: UnidadeRascunho[], id: string) => l.find((x) => x.id === id)?.computadores
    const r = rascunhoDe(d)
    expect(de(r, "e")).toEqual(["pc1", "pc2"])
    expect(de(r, "f")).toBeNull()
    expect(de(r, "p")).toBeUndefined()
    const antiga = rascunhoDe({ ...d, computadoresNaNuvem: false, computadores: [] })
    for (const id of ["e", "f", "p"]) expect(de(antiga, id)).toBeUndefined()
  })

  it("mudar os computadores é uma mudança; a ordem não conta", () => {
    const base = [u("e", { computadores: ["pc1", "pc2"] })]
    expect(alteradas(base, [u("e", { computadores: ["pc2", "pc1"] })])).toEqual([])
    expect(alteradas(base, [u("e", { computadores: ["pc1"] })]).map((x) => x.id)).toEqual(["e"])
    expect(alteradas(base, [u("e", { computadores: null })]).map((x) => x.id)).toEqual(["e"])
  })

  it("só manda os computadores quando mudaram: o que outra pessoa escolheu não volta ao valor antigo", () => {
    const base = [u("e", { computadores: ["pc1"] })]
    const [passo] = planoDeGravar(base, [u("e", { nome: "Novo", computadores: ["pc1"] })])
    expect(passo.campos).not.toHaveProperty("computadores")
    const [mudou] = planoDeGravar(base, [u("e", { computadores: ["pc2"] })])
    expect(mudou.campos.computadores).toEqual(["pc2"])
    const [todos] = planoDeGravar(base, [u("e", { computadores: null })])
    expect(todos.campos.computadores).toBeNull()
  })

  it("projeto novo leva os computadores; subprojeto e nuvem antiga nunca mandam o campo", () => {
    const [novo] = planoDeGravar([], [u("n", { novo: true, computadores: ["pc1"] })])
    expect(novo.campos.computadores).toEqual(["pc1"])
    const [sub] = planoDeGravar([], [u("s", { novo: true, pai: "e", computadores: ["pc1"] })])
    expect(sub.campos).not.toHaveProperty("computadores")
    const [antiga] = planoDeGravar([u("x")], [u("x", { nome: "Y" })])
    expect(antiga.campos).not.toHaveProperty("computadores")
  })

  it("projeto sem computador escolhido pede um antes de salvar", () => {
    expect(validar([u("e", { computadores: [] })])).toMatchObject({ id: "e", chave: "erroComputador" })
    expect(validar([u("e", { computadores: ["pc1"] })])).toBeNull()
    expect(validar([u("e", { computadores: null })])).toBeNull()
  })

  it("com Todos, clicar num computador deixa só ele", () => {
    expect(alternarComputador(null, "pc2", ativos)).toEqual(["pc2"])
  })

  it("clicar põe ou tira o computador; o último pode sair, e aí a tela pede um", () => {
    expect(alternarComputador(["pc1"], "pc2", ativos)).toEqual(["pc1", "pc2"])
    expect(alternarComputador(["pc1", "pc2"], "pc1", ativos)).toEqual(["pc2"])
    expect(alternarComputador(["pc1"], "pc1", ativos)).toEqual([])
  })

  it("computador removido sai da lista quando a pessoa mexe nela", () => {
    expect(alternarComputador(["removido", "pc1"], "pc2", ativos)).toEqual(["pc1", "pc2"])
    expect(alternarComputador(["removido", "pc1"], "pc1", ativos)).toEqual([])
  })
})

describe("onde a conta está e quem perde a conta", () => {
  const pc = (id: string, nome: string, contaId: string | null, revogado = false) => ({
    id,
    nome,
    revogado,
    atribuicao: contaId ? { contaId, motivo: "", decididoEm: "" } : null,
  })
  const pcs = [pc("pc1", "Mac", "a"), pc("pc2", "VPS", "b"), pc("pc3", "Velho", "a", true), pc("pc4", "Novo", null)]
  const trilha = (computadorId: string, empresaId: string, contaId: string) => ({ computadorId, empresaId, contaId })

  it("mostra a conta em uso de cada computador e a trilha de cada projeto; computador removido não conta", () => {
    const lista = [u("e", { nome: "Alfa" }), u("p", { nome: "Site", pai: "e" })]
    expect(ondeEsta("a", pcs, [trilha("pc2", "p", "a"), trilha("pc3", "e", "a")], lista)).toEqual([
      { computadorId: "pc1", computador: "Mac", unidade: null, trilha: false },
      { computadorId: "pc2", computador: "VPS", unidade: "Alfa / Site", trilha: true },
    ])
  })

  it("0.28.1: a trilha de um projeto que saiu da lista segue valendo, sem nome, e não vira a conta principal", () => {
    expect(ondeEsta("c", pcs, [trilha("pc2", "sumiu", "c")], [])).toEqual([
      { computadorId: "pc2", computador: "VPS", unidade: null, trilha: true },
    ])
  })

  it("conta parada não está em lugar nenhum", () => {
    expect(ondeEsta("z", pcs, [], [])).toEqual([])
  })

  it("marcar a conta num projeto ligado tira ela da conta em uso do computador", () => {
    const antes = [u("e", { modo: "ligado", contas: ["c"] })]
    const agora = [u("e", { modo: "ligado", contas: ["c", "a"] })]
    expect(saemDaConta(agora[0]!, agora, antes, "a", pcs)).toEqual(["Mac"])
  })

  it("ligar um projeto que já tinha a conta também tira", () => {
    const antes = [u("e", { modo: "desligado", contas: ["a"] })]
    const agora = [u("e", { modo: "ligado", contas: ["a"] })]
    expect(saemDaConta(agora[0]!, agora, antes, "a", pcs)).toEqual(["Mac"])
  })

  it("projeto novo ligado com a conta tira", () => {
    const novo = u("n", { novo: true, modo: "ligado", contas: ["b"] })
    expect(saemDaConta(novo, [novo], [], "b", pcs)).toEqual(["VPS"])
  })

  it("não avisa quando nada muda: já era dele, desligado, conta sem marca ou computador removido", () => {
    const ja = [u("e", { modo: "ligado", contas: ["a"] })]
    expect(saemDaConta(ja[0]!, ja, ja, "a", pcs)).toEqual([])
    const off = [u("e", { modo: "desligado", contas: ["a"] })]
    expect(saemDaConta(off[0]!, off, [], "a", pcs)).toEqual([])
    const semMarca = [u("e", { modo: "ligado", contas: ["c"] })]
    expect(saemDaConta(semMarca[0]!, semMarca, [], "a", pcs)).toEqual([])
    const so = [pc("pc3", "Velho", "a", true)]
    const novo = [u("e", { modo: "ligado", contas: ["a"] })]
    expect(saemDaConta(novo[0]!, novo, [], "a", so)).toEqual([])
  })
})

describe("o projeto de cada conta na tela Contas (0.20.2)", () => {
  const pc = (id: string, nome: string, contaId: string | null, revogado = false) => ({
    id,
    nome,
    revogado,
    atribuicao: contaId ? { contaId, motivo: "", decididoEm: "" } : null,
  })
  const pcs = [pc("pc1", "Mac", "a"), pc("pc2", "VPS", "b")]

  it("lista os projetos em que a conta está marcada e onde cada um roda; o subprojeto roda onde o projeto roda", () => {
    const lista = [
      u("e", { nome: "Alfa", cor: 2, modo: "ligado", contas: ["a"], computadores: ["pc1"] }),
      u("p", { nome: "Site", pai: "e", cor: 2, modo: null, contas: ["a"] }),
      u("f", { nome: "Beta", contas: ["b"], computadores: null }),
      u("g", { nome: "Gama", modo: "sombra", contas: ["a", "b"], computadores: null }),
    ]
    expect(projetosDaConta("a", lista, ["pc1", "pc2"])).toEqual([
      { id: "e", nome: "Alfa", cor: 2, modo: "ligado", computadores: ["pc1"] },
      { id: "p", nome: "Alfa / Site", cor: 2, modo: "ligado", computadores: ["pc1"] },
      { id: "g", nome: "Gama", cor: 0, modo: "sombra", computadores: null },
    ])
  })

  it("o subprojeto sem modo próprio mostra o modo do projeto, também em teste", () => {
    const lista = [u("e", { modo: "sombra" }), u("p", { pai: "e", modo: null, contas: ["a"] })]
    expect(projetosDaConta("a", lista, ["pc1"]).map((x) => x.modo)).toEqual(["sombra"])
  })

  it("computador removido não conta; com a nuvem antiga, não diz onde roda", () => {
    const lista = [u("e", { contas: ["a"], computadores: ["pc1", "pc3"] }), u("v", { contas: ["a"] })]
    expect(projetosDaConta("a", lista, ["pc1"]).map((x) => x.computadores)).toEqual([["pc1"], undefined])
  })

  it("conta sem marca não está em projeto nenhum, mesmo quando um subprojeto usa as contas do projeto", () => {
    const lista = [u("e", { contas: ["b"] }), u("p", { pai: "e" })]
    expect(projetosDaConta("a", lista, ["pc1"])).toEqual([])
    expect(projetosDaConta("b", lista, ["pc1"]).map((x) => x.id)).toEqual(["e"])
  })

  it("alocar põe a conta no projeto sem mexer nas outras contas dele; tirar deixa as outras", () => {
    expect(planoDeAlocar([u("e", { contas: ["b"] })], "e", "a", true, pcs)).toEqual({
      contas: ["a", "b"],
      erro: null,
      saem: [],
    })
    expect(planoDeAlocar([u("e", { contas: ["a", "b"] })], "e", "a", false, pcs)).toEqual({
      contas: ["b"],
      erro: null,
      saem: [],
    })
  })

  it("nada a gravar quando a conta já está como a pessoa quer ou o projeto não existe mais", () => {
    expect(planoDeAlocar([u("e", { contas: ["a"] })], "e", "a", true, pcs)).toBeNull()
    expect(planoDeAlocar([u("e", { contas: ["b"] })], "e", "a", false, pcs)).toBeNull()
    expect(planoDeAlocar([u("e", { contas: [] })], "x", "a", true, pcs)).toBeNull()
  })

  it("tirar a última conta de um projeto ligado é recusado antes de gravar", () => {
    const lista = [u("e", { nome: "Alfa", modo: "ligado", contas: ["a"] })]
    expect(planoDeAlocar(lista, "e", "a", false, pcs)?.erro).toEqual({ id: "e", chave: "erroConta", nome: "Alfa" })
  })

  it("tirar a última conta do projeto também é recusado quando um subprojeto ligado usa as contas dele", () => {
    const lista = [u("e", { nome: "Alfa", contas: ["a"] }), u("p", { nome: "Site", pai: "e", modo: "ligado" })]
    expect(planoDeAlocar(lista, "e", "a", false, pcs)?.erro).toEqual({ id: "p", chave: "erroConta", nome: "Site" })
  })

  it("avisa os projetos que ainda rodam em todos os computadores, só quando há mais de um computador", () => {
    const lista = [u("e", { computadores: null }), u("f", { computadores: ["pc1"] }), u("p", { pai: "e" }), u("v")]
    expect(projetosEmTodos(lista, ["pc1", "pc2"]).map((x) => x.id)).toEqual(["e"])
    expect(projetosEmTodos(lista, ["pc1"])).toEqual([])
  })

  it("alocar num projeto ligado avisa qual computador sai da conta; num desligado, não", () => {
    expect(planoDeAlocar([u("e", { modo: "ligado", contas: ["c"] })], "e", "a", true, pcs)?.saem).toEqual(["Mac"])
    expect(planoDeAlocar([u("e", { modo: "desligado", contas: ["c"] })], "e", "a", true, pcs)?.saem).toEqual([])
  })

  it("o subprojeto não se aloca pela tela Contas: a herança das contas do projeto se mexe na tela de Projetos", () => {
    const lista = [u("e", { contas: ["b"] }), u("p", { pai: "e" }), u("q", { pai: "e", contas: ["b"] })]
    expect(planoDeAlocar(lista, "p", "a", true, pcs)).toBeNull()
    expect(planoDeAlocar(lista, "q", "b", false, pcs)).toBeNull()
  })

  it("alocar no projeto desligado cujo subprojeto ligado usa as contas dele avisa o computador que sai da conta", () => {
    const herda = [u("e", { modo: "desligado", contas: ["c"] }), u("p", { pai: "e", modo: "ligado" })]
    expect(planoDeAlocar(herda, "e", "a", true, pcs)?.saem).toEqual(["Mac"])
    // o subprojeto com contas próprias não herda: a conta nova do projeto não chega nele
    const proprio = [u("e", { modo: "desligado", contas: ["c"] }), u("p", { pai: "e", modo: "ligado", contas: ["c"] })]
    expect(planoDeAlocar(proprio, "e", "a", true, pcs)?.saem).toEqual([])
  })

  it("a conta que já estava num projeto ligado não faz computador nenhum sair de novo", () => {
    const lista = [u("e", { modo: "ligado", contas: ["c"] }), u("f", { modo: "ligado", contas: ["a"] })]
    expect(planoDeAlocar(lista, "e", "a", true, pcs)?.saem).toEqual([])
  })
})
