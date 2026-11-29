// 0.23.0: o relatório do mês por projeto, com a prova de separação. Cada caso é uma linha do mapa de falhas do
// relatório. Nomes e contas só de exemplo.

import { describe, expect, it } from "vitest"

import type { DadosEmpresas, Empresa, LinhaUso, MarcaConta, RegistroAuditoria, RegraPasta, SessaoUso } from "@/dados/tipos"
import { paraCsv } from "./csv"
import { SEM_DONO, criarClassificador, numerosPorEmpresa, subirAEmpresa } from "./empresas"
import {
  intervaloDoMes,
  lerValorMensal,
  linhasCsvRelatorio,
  mesesRecentes,
  montarRelatorio,
  nomeConta,
  repartir,
  type EntradaRelatorio,
  type HistoricoCadastro,
} from "./relatorio"

const SP = "America/Sao_Paulo"
const IN = "Asia/Kolkata"
const AGORA = new Date("2026-11-28T15:00:00Z")

const empresa = (id: string, o: Partial<Empresa> = {}): Empresa => ({
  id,
  nome: id,
  cor: 0,
  transbordo: "nenhum",
  transbordoContas: [],
  separar: false,
  criadaEm: "2026-01-01T00:00:00Z",
  pai: null,
  modo: null,
  herdarTransbordo: true,
  ...o,
})
const regra = (padrao: string, empresaId: string): RegraPasta => ({ id: `r:${padrao}`, tipo: "pasta", padrao, empresaId })
const marca = (contaId: string, empresaId: string): MarcaConta => ({ contaId, empresaId })

function linha(o: Partial<LinhaUso>): LinhaUso {
  return {
    hora: "2026-11-10T12:00:00Z",
    contaId: "c1",
    computadorId: "pc1",
    projeto: "app",
    pasta: "~/alfa/app",
    modelo: "m",
    respostas: 1,
    entrada: 10,
    saida: 20,
    cacheEscrita: 30,
    cacheLeitura: 40,
    usd: 1,
    agentes: 0,
    ...o,
  }
}

function sessao(o: Partial<SessaoUso>): SessaoUso {
  return {
    id: "s1",
    computadorId: "pc1",
    projeto: "app",
    pasta: "~/alfa/app",
    inicio: "2026-11-10T12:00:00Z",
    fim: "2026-11-10T13:00:00Z",
    respostas: 1,
    tokens: 100,
    usd: 1,
    agentes: 0,
    contas: ["c1"],
    modelos: ["m"],
    paradaNoLimite: false,
    ...o,
  }
}

type Cadastro = Pick<DadosEmpresas, "empresas" | "marcas" | "regras" | "agentes" | "computadores">

function cadastro(o: Partial<Cadastro> = {}): Cadastro {
  return {
    empresas: [empresa("alfa"), empresa("beta")],
    marcas: [],
    regras: [regra("~/alfa", "alfa"), regra("~/beta", "beta")],
    agentes: [],
    computadores: [],
    ...o,
  }
}

const HIST_OK: HistoricoCadastro = { registros: [], completo: true }

function entrada(o: Partial<EntradaRelatorio> = {}): EntradaRelatorio {
  return {
    uso: [],
    sessoes: [],
    dados: cadastro(),
    intervalo: intervaloDoMes("2026-11", AGORA, SP)!,
    valorMensal: null,
    historico: HIST_OK,
    ...o,
  }
}

const daLinha = (r: ReturnType<typeof montarRelatorio>, id: string) => r.linhas.find((l) => l.id === id)!
const reg = (id: number, em: string, acao: string, alvo: string): RegistroAuditoria => ({ id, em, quem: "x", acao, alvo })

describe("mês no fuso de quem abre", () => {
  it("Brasil (-03:00): da 0h do dia 1 à 0h do dia 1 do mês seguinte, em UTC", () => {
    const i = intervaloDoMes("2026-10", AGORA, SP)!
    expect(i.de.toISOString()).toBe("2026-10-01T03:00:00.000Z")
    expect(i.ate.toISOString()).toBe("2026-11-01T03:00:00.000Z")
    expect(i.emAndamento).toBe(false)
    expect(i.mes).toBe("2026-10")
  })

  it("+05:30: a linha por hora conta no mês da hora em que começa", () => {
    const i = intervaloDoMes("2026-11", AGORA, IN)!
    expect(i.de.toISOString()).toBe("2026-10-31T18:30:00.000Z")
    const dados = cadastro()
    const antes = linha({ hora: "2026-10-31T18:00:00Z", usd: 5 })
    const depois = linha({ hora: "2026-10-31T19:00:00Z", usd: 7 })
    const r = montarRelatorio(entrada({ uso: [antes, depois], dados, intervalo: i }))
    expect(daLinha(r, "alfa").usd).toBe(7)
  })

  it("horário de verão que pula a 0h do dia 1: o mês começa no primeiro instante que existe", () => {
    // Paraguai, 1/10/2017: à 0h o relógio foi a 1h (de -04:00 para -03:00); 23h59 de 30/9 era 03:59Z
    const out = intervaloDoMes("2017-10", AGORA, "America/Asuncion")!
    expect(out.de.toISOString()).toBe("2017-10-01T04:00:00.000Z")
    expect(intervaloDoMes("2017-09", AGORA, "America/Asuncion")!.ate.toISOString()).toBe("2017-10-01T04:00:00.000Z")
    // sem a virada, nada muda
    expect(intervaloDoMes("2017-11", AGORA, "America/Asuncion")!.de.toISOString()).toBe("2017-11-01T03:00:00.000Z")
  })

  it("mês atual: em andamento", () => {
    const i = intervaloDoMes("2026-11", AGORA, SP)!
    expect(i.emAndamento).toBe(true)
    expect(i.ate.toISOString()).toBe("2026-12-01T03:00:00.000Z")
  })

  it("mês inválido ou que ainda não começou: nada", () => {
    for (const m of ["2026-13", "2026-1", "abc", "", "2026-00", "2026-12"]) expect(intervaloDoMes(m, AGORA, SP), m).toBeNull()
  })

  it("os últimos 12 meses, do atual para trás, no fuso de quem abre", () => {
    // 01/12 às 01h UTC ainda é 30/11 no Brasil
    const m = mesesRecentes(new Date("2026-12-01T01:00:00Z"), 12, SP)
    expect(m).toHaveLength(12)
    expect(m[0]).toBe("2026-11")
    expect(m[11]).toBe("2025-12")
    expect(mesesRecentes(new Date("2026-12-01T01:00:00Z"), 2, IN)).toEqual(["2026-12", "2026-11"])
  })
})

describe("números por projeto", () => {
  it("o mês sem uso do projeto: aparece com zeros, sem dividir por zero", () => {
    const r = montarRelatorio(entrada({ uso: [] }))
    const a = daLinha(r, "alfa")
    expect(a.usd).toBe(0)
    expect(a.parte).toBe(0)
    expect(a.sessoes).toBe(0)
    expect(a.rateio).toBeNull()
    expect(r.linhas.some((l) => l.id === SEM_DONO)).toBe(false)
  })

  it("só o uso do mês entra; parte do total, tokens, respostas, sessões, agentes e computadores", () => {
    const uso = [
      linha({ usd: 3, agentes: 2 }),
      linha({ usd: 1, pasta: "~/beta/x", computadorId: "pc2" }),
      linha({ usd: 1, computadorId: "pc2" }),
      linha({ usd: 50, hora: "2026-10-15T12:00:00Z" }),
    ]
    const sessoes = [sessao({}), sessao({ id: "s2", inicio: "2026-10-01T00:00:00Z", fim: "2026-10-02T00:00:00Z" })]
    const r = montarRelatorio(entrada({ uso, sessoes }))
    const a = daLinha(r, "alfa")
    expect(a.usd).toBe(4)
    expect(a.parte).toBeCloseTo(0.8)
    expect(a.tokens).toBe(200)
    expect(a.respostas).toBe(2)
    expect(a.agentes).toBe(2)
    expect(a.sessoes).toBe(1)
    expect(a.computadores).toBe(2)
    expect(r.total.usd).toBe(5)
  })

  it("a sessão aberta antes do mês e ainda viva conta, como na tela de Uso", () => {
    const r = montarRelatorio(entrada({ sessoes: [sessao({ inicio: "2026-10-30T12:00:00Z", fim: null })] }))
    expect(daLinha(r, "alfa").sessoes).toBe(1)
  })

  it("pasta que nenhuma regra pega vai a sem projeto, por último", () => {
    const r = montarRelatorio(entrada({ uso: [linha({ pasta: "~/outra", usd: 9 }), linha({ usd: 1 })] }))
    expect(r.linhas.at(-1)!.id).toBe(SEM_DONO)
    expect(daLinha(r, SEM_DONO).usd).toBe(9)
  })

  it("subprojeto: soma no projeto de cima", () => {
    const dados = cadastro({
      empresas: [empresa("alfa"), empresa("alfa-api", { pai: "alfa" }), empresa("beta")],
      regras: [regra("~/alfa", "alfa"), regra("~/alfa/api", "alfa-api"), regra("~/beta", "beta")],
    })
    const r = montarRelatorio(entrada({ dados, uso: [linha({ pasta: "~/alfa/api", usd: 2 }), linha({ usd: 1 })] }))
    expect(daLinha(r, "alfa").usd).toBe(3)
    expect(r.linhas.some((l) => l.id === "alfa-api")).toBe(false)
  })

  it("contas e pastas do projeto, da mais cara para a mais barata", () => {
    const uso = [linha({ contaId: "c1", usd: 1 }), linha({ contaId: "c2", usd: 3, pasta: "~/alfa/web" }), linha({ contaId: null, usd: 2 })]
    const a = daLinha(montarRelatorio(entrada({ uso })), "alfa")
    expect(a.contas.map((c) => c.contaId)).toEqual(["c2", null, "c1"])
    expect(a.pastas.map((p) => p.pasta)).toEqual(["~/alfa/app", "~/alfa/web"])
  })

  it("um projeto escolhido: só ele, e a parte é do total do mês", () => {
    const uso = [linha({ usd: 1 }), linha({ usd: 3, pasta: "~/beta/x" })]
    const r = montarRelatorio(entrada({ uso, projeto: "alfa" }))
    expect(r.linhas.map((l) => l.id)).toEqual(["alfa"])
    expect(r.linhas[0]!.parte).toBeCloseTo(0.25)
  })

  it("caminho paralelo: o total do relatório é o mesmo da tela de Uso no mesmo período", () => {
    const dados = cadastro()
    const intervalo = intervaloDoMes("2026-11", AGORA, SP)!
    const uso = [linha({ usd: 1.25 }), linha({ usd: 2.5, pasta: "~/beta/a" }), linha({ usd: 4, pasta: "~/nada" })]
    const sessoes = [sessao({}), sessao({ id: "s2", pasta: "~/beta/a" })]
    const r = montarRelatorio(entrada({ uso, sessoes, dados, intervalo }))
    const tela = numerosPorEmpresa(uso, sessoes, subirAEmpresa(criarClassificador(dados), dados.empresas))
    for (const [id, n] of tela) {
      expect(daLinha(r, id).usd, id).toBe(n.usd)
      expect(daLinha(r, id).sessoes, id).toBe(n.sessoes)
    }
  })

  it("muitas linhas (50 mil): abaixo de 1 s", () => {
    const uso: LinhaUso[] = []
    for (let i = 0; i < 50_000; i++)
      uso.push(linha({ pasta: `~/${i % 2 ? "alfa" : "beta"}/p${i % 300}`, contaId: `c${i % 7}`, computadorId: `pc${i % 3}` }))
    const t = performance.now()
    const r = montarRelatorio(entrada({ uso }))
    expect(performance.now() - t).toBeLessThan(1000)
    expect(r.total.usd).toBe(50_000)
  })
})

describe("o valor mensal das contas", () => {
  it("vazio: sem repartir e sem erro", () => {
    expect(lerValorMensal("")).toEqual({ valor: null, erro: null })
    expect(lerValorMensal("   ")).toEqual({ valor: null, erro: null })
  })

  it("aceita vírgula ou ponto e o símbolo da moeda", () => {
    expect(lerValorMensal("1.234,56").valor).toBe(1234.56)
    expect(lerValorMensal("1,234.56").valor).toBe(1234.56)
    expect(lerValorMensal("R$ 600").valor).toBe(600)
    expect(lerValorMensal("99,9").valor).toBe(99.9)
    expect(lerValorMensal("1.500").valor).toBe(1500)
    expect(lerValorMensal("0").valor).toBe(0)
  })

  it("negativo e texto: recusados", () => {
    expect(lerValorMensal("-10").erro).toBe("negativo")
    expect(lerValorMensal("abc").erro).toBe("invalido")
    expect(lerValorMensal("10abc").erro).toBe("invalido")
    expect(lerValorMensal("1e3").erro).toBe("invalido")
  })

  it("o sinal antes ou depois da moeda, e a moeda depois do número", () => {
    expect(lerValorMensal("-R$ 300").erro).toBe("negativo")
    expect(lerValorMensal("R$ -300").erro).toBe("negativo")
    expect(lerValorMensal("300 R$").valor).toBe(300)
    expect(lerValorMensal("1.234,56 BRL").valor).toBe(1234.56)
    expect(lerValorMensal("US$ 99.90").valor).toBe(99.9)
    expect(lerValorMensal("R$").erro).toBe("invalido")
  })

  it("rateio: a soma das partes bate o valor digitado (o resto no maior)", () => {
    const r = repartir(100, [
      { id: "a", peso: 1 },
      { id: "b", peso: 1 },
      { id: "c", peso: 1 },
    ])
    const v = [...r.values()]
    expect(v.reduce((s, x) => s + x, 0)).toBeCloseTo(100, 10)
    expect(v.sort()).toEqual([33.33, 33.33, 33.34])
    expect(repartir(10, [{ id: "a", peso: 0 }]).get("a")).toBe(0)
  })

  it("no relatório: zero não reparte; com valor, cada projeto recebe a parte dele", () => {
    const uso = [linha({ usd: 1 }), linha({ usd: 3, pasta: "~/beta/x" })]
    expect(daLinha(montarRelatorio(entrada({ uso, valorMensal: 0 })), "alfa").rateio).toBeNull()
    const r = montarRelatorio(entrada({ uso, valorMensal: 200 }))
    expect(daLinha(r, "alfa").rateio).toBe(50)
    expect(daLinha(r, "beta").rateio).toBe(150)
  })
})

describe("prova de separação", () => {
  const ligado = (o: Partial<Cadastro> = {}) =>
    cadastro({
      empresas: [empresa("alfa", { separar: true }), empresa("beta", { separar: true })],
      marcas: [marca("c1", "alfa"), marca("c2", "beta")],
      ...o,
    })

  it("projeto sem contas separadas: sem a seção da prova", () => {
    const r = montarRelatorio(entrada({ uso: [linha({})] }))
    expect(daLinha(r, "alfa").prova).toBeNull()
  })

  it("todo o uso nas contas do projeto: selo", () => {
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso: [linha({})] })), "alfa").prova!
    expect(p.contas).toEqual([expect.objectContaining({ contaId: "c1", etiqueta: "do_projeto", usd: 1, horas: 1 })])
    expect(p.selo).toBe(true)
    expect(p.historico).toBe("ok")
  })

  it("subprojeto sem contas próprias usa as do projeto de cima (herança)", () => {
    const dados = ligado({
      empresas: [empresa("alfa", { separar: true }), empresa("alfa-api", { pai: "alfa" }), empresa("beta", { separar: true })],
      regras: [regra("~/alfa", "alfa"), regra("~/alfa/api", "alfa-api"), regra("~/beta", "beta")],
    })
    const p = daLinha(montarRelatorio(entrada({ dados, uso: [linha({ pasta: "~/alfa/api" })] })), "alfa").prova!
    expect(p.contas[0]!.etiqueta).toBe("do_projeto")
    expect(p.selo).toBe(true)
  })

  it("linha sem conta (uso de antes do agente): entra no custo, sem conta registrada, sem selo", () => {
    const r = montarRelatorio(entrada({ dados: ligado(), uso: [linha({ contaId: null, usd: 2 }), linha({})] }))
    const a = daLinha(r, "alfa")
    expect(a.usd).toBe(3)
    expect(a.prova!.semConta).toBe(1)
    expect(a.prova!.contas.find((c) => c.contaId === null)!.etiqueta).toBe("sem_conta")
    expect(a.prova!.selo).toBe(false)
  })

  it("conta fora das regras de hoje: etiqueta fora, custo e horas, sem selo", () => {
    const uso = [linha({ contaId: "c2", usd: 4, hora: "2026-11-05T10:00:00Z" }), linha({ contaId: "c2", usd: 1, hora: "2026-11-07T10:00:00Z" })]
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso })), "alfa").prova!
    const c2 = p.contas.find((c) => c.contaId === "c2")!
    expect(c2).toMatchObject({ etiqueta: "fora", usd: 5, horas: 2, primeira: "2026-11-05T10:00:00Z", ultima: "2026-11-07T10:00:00Z" })
    expect(p.fora).toBe(2)
    expect(p.selo).toBe(false)
  })

  it("conta apagada depois: aparece pelo id curto, sem quebrar", () => {
    const uso = [linha({ contaId: "9f3c2a1b-0000-4000-8000-000000000000" })]
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso })), "alfa").prova!
    expect(p.contas[0]!.etiqueta).toBe("fora")
    expect(nomeConta("9f3c2a1b-0000-4000-8000-000000000000", [])).toBe("9f3c2a1b")
    expect(nomeConta("c1", [{ id: "c1", email: "dev@exemplo.com" }])).toBe("dev@exemplo.com")
    expect(nomeConta(null, [])).toBe("")
  })

  it("transbordo permitido hoje (escolhidas ou qualquer): etiqueta própria, não tira o selo", () => {
    const escolhidas = ligado({
      empresas: [empresa("alfa", { separar: true, transbordo: "escolhidas", transbordoContas: ["c3"] }), empresa("beta", { separar: true })],
    })
    let p = daLinha(montarRelatorio(entrada({ dados: escolhidas, uso: [linha({ contaId: "c3" })] })), "alfa").prova!
    expect(p.contas[0]!.etiqueta).toBe("transbordo")
    expect(p.selo).toBe(true)
    // qualquer: serve a conta sem marca, nunca a conta só de outra empresa separada
    const qualquer = ligado({ empresas: [empresa("alfa", { separar: true, transbordo: "qualquer" }), empresa("beta", { separar: true })] })
    p = daLinha(montarRelatorio(entrada({ dados: qualquer, uso: [linha({ contaId: "c9" }), linha({ contaId: "c2" })] })), "alfa").prova!
    expect(p.contas.find((c) => c.contaId === "c9")!.etiqueta).toBe("transbordo")
    expect(p.contas.find((c) => c.contaId === "c2")!.etiqueta).toBe("fora")
  })

  it("só as contas dela: o transbordo não vale", () => {
    const dados = ligado({
      empresas: [empresa("alfa", { separar: true, transbordo: "qualquer", soContasDela: true }), empresa("beta", { separar: true })],
    })
    const p = daLinha(montarRelatorio(entrada({ dados, uso: [linha({ contaId: "c9" })] })), "alfa").prova!
    expect(p.contas[0]!.etiqueta).toBe("fora")
  })

  it("subprojeto com contas próprias e herdar transbordo: a conta do projeto de cima é transbordo", () => {
    const dados = cadastro({
      empresas: [empresa("alfa", { separar: true }), empresa("alfa-api", { pai: "alfa" })],
      marcas: [marca("c1", "alfa"), marca("c5", "alfa-api")],
      regras: [regra("~/alfa", "alfa"), regra("~/alfa/api", "alfa-api")],
    })
    const p = daLinha(montarRelatorio(entrada({ dados, uso: [linha({ pasta: "~/alfa/api", contaId: "c1" })] })), "alfa").prova!
    expect(p.contas[0]!.etiqueta).toBe("transbordo")
  })

  it("subprojeto em teste com contas próprias segue o separar do projeto de cima (como rvz_modo_real)", () => {
    const dados = cadastro({
      empresas: [empresa("alfa", { separar: true }), empresa("alfa-api", { pai: "alfa", modo: "sombra" })],
      marcas: [marca("c1", "alfa"), marca("c5", "alfa-api")],
      regras: [regra("~/alfa", "alfa"), regra("~/alfa/api", "alfa-api")],
    })
    const p = daLinha(montarRelatorio(entrada({ dados, uso: [linha({ pasta: "~/alfa/api", contaId: "c7", usd: 2 })] })), "alfa").prova!
    expect(p.usdSemSeparar).toBe(0)
    expect(p.contas[0]!.etiqueta).toBe("fora")
  })

  it("nuvem antiga sem modo nem prioridade: a prova vem do separar", () => {
    const dados = ligado({ empresas: [empresa("alfa", { separar: true, modo: undefined as never }), empresa("beta")] })
    const p = daLinha(montarRelatorio(entrada({ dados, uso: [linha({})] })), "alfa").prova
    expect(p).not.toBeNull()
    expect(p!.selo).toBe(true)
  })

  it("só a parte separada entra na prova; o resto aparece à parte", () => {
    const dados = cadastro({
      empresas: [empresa("alfa"), empresa("alfa-api", { pai: "alfa", modo: "ligado" })],
      marcas: [marca("c5", "alfa-api")],
      regras: [regra("~/alfa", "alfa"), regra("~/alfa/api", "alfa-api")],
    })
    const uso = [linha({ pasta: "~/alfa/api", contaId: "c5", usd: 2 }), linha({ contaId: "c7", usd: 3 })]
    const p = daLinha(montarRelatorio(entrada({ dados, uso })), "alfa").prova!
    expect(p.contas.map((c) => c.contaId)).toEqual(["c5"])
    expect(p.usdSemSeparar).toBe(3)
    expect(p.selo).toBe(true)
  })

  it("contas só deste projeto usadas por outros: o valor, sem dizer quem", () => {
    const uso = [linha({}), linha({ pasta: "~/beta/x", contaId: "c1", usd: 6 }), linha({ pasta: "~/nada", contaId: "c1", usd: 1 })]
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso })), "alfa").prova!
    // em horas distintas (a mesma hora com outro modelo ou pasta conta uma vez)
    expect(p.usoDeFora).toEqual({ usd: 7, horas: 1, contas: ["c1"] })
    expect(JSON.stringify(p)).not.toContain("beta")
  })

  it("o cadastro mudou do dia 1 até agora, em qualquer projeto: quantas e quando, sem selo", () => {
    const historico: HistoricoCadastro = {
      completo: true,
      registros: [
        reg(1, "2026-11-03T10:00:00Z", "conta_empresas", "c1"),
        reg(2, "2026-11-04T10:00:00Z", "unidade", "alfa"),
        reg(3, "2026-11-05T10:00:00Z", "unidade", "beta"), // outro projeto: também conta
        reg(4, "2026-11-06T10:00:00Z", "pasta_empresa", "r9"),
        reg(5, "2026-11-07T10:00:00Z", "config", "x"), // não é do cadastro
        reg(6, "2026-11-08T10:00:00Z", "conta_empresas", "c2"), // conta de outro projeto: também conta
        reg(7, "2026-10-20T10:00:00Z", "unidade", "alfa"), // antes do mês
        reg(8, "2026-11-09T10:00:00Z", "prioridade", "alfa"), // não muda a separação
      ],
    }
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso: [linha({})], historico })), "alfa").prova!
    expect(p.mudancas.map((m) => m.em)).toEqual([
      "2026-11-03T10:00:00Z",
      "2026-11-04T10:00:00Z",
      "2026-11-05T10:00:00Z",
      "2026-11-06T10:00:00Z",
      "2026-11-08T10:00:00Z",
    ])
    expect(JSON.stringify(p.mudancas)).not.toContain("beta")
    expect(p.selo).toBe(false)
  })

  it("só mudanças fora do cadastro (configuração, prioridade) ou de antes do mês: o selo fica", () => {
    const historico: HistoricoCadastro = {
      completo: true,
      registros: [reg(1, "2026-11-07T10:00:00Z", "config", "x"), reg(2, "2026-11-09T10:00:00Z", "prioridade", "alfa"), reg(3, "2026-10-20T10:00:00Z", "unidade", "alfa")],
    }
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso: [linha({})], historico })), "alfa").prova!
    expect(p.mudancas).toEqual([])
    expect(p.selo).toBe(true)
  })

  it("mudança depois do fim do mês (as regras de hoje já não são as daquele mês): tira o selo e aparece", () => {
    const historico: HistoricoCadastro = { completo: true, registros: [reg(1, "2026-11-05T10:00:00Z", "unidade", "alfa")] }
    const intervalo = intervaloDoMes("2026-10", AGORA, SP)!
    const uso = [linha({ hora: "2026-10-10T12:00:00Z" })]
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso, intervalo, historico })), "alfa").prova!
    expect(p.mudancas).toEqual([{ em: "2026-11-05T10:00:00Z", acao: "unidade" }])
    expect(p.selo).toBe(false)
  })

  it("mudança de outra unidade (regra de pasta, contas dela) tira o selo", () => {
    for (const r of [reg(1, "2026-11-05T10:00:00Z", "pasta_empresa", "r:~/beta"), reg(2, "2026-11-05T10:00:00Z", "conta_empresas", "c2")]) {
      const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso: [linha({})], historico: { completo: true, registros: [r] } })), "alfa").prova!
      expect(p.mudancas, r.acao).toHaveLength(1)
      expect(p.selo, r.acao).toBe(false)
    }
  })

  it("conta removida: o uso dela fica sem conta e o remover_conta sem alvo conhecido entra na lista, sem selo", () => {
    const historico: HistoricoCadastro = { completo: true, registros: [reg(1, "2026-11-12T10:00:00Z", "remover_conta", "c-que-saiu")] }
    const uso = [linha({}), linha({ contaId: null, hora: "2026-11-11T12:00:00Z" })]
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso, historico })), "alfa").prova!
    expect(p.mudancas).toEqual([{ em: "2026-11-12T10:00:00Z", acao: "remover_conta" }])
    expect(p.semConta).toBe(1)
    expect(p.selo).toBe(false)
  })

  it("horas são horas distintas: 2 modelos e 2 pastas na mesma hora dão 1 hora", () => {
    const uso = [
      linha({ modelo: "m1" }),
      linha({ modelo: "m2" }),
      linha({ pasta: "~/alfa/outra", projeto: "outra" }),
      linha({ hora: "2026-11-10T13:00:00Z" }),
    ]
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso })), "alfa").prova!
    expect(p.contas).toEqual([expect.objectContaining({ contaId: "c1", horas: 2, usd: 4 })])
    expect(p.fora).toBe(0)
  })

  it("conta fora: o número de horas é de horas distintas, não de linhas", () => {
    const uso = [linha({ contaId: "c2", modelo: "m1" }), linha({ contaId: "c2", modelo: "m2" })]
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso })), "alfa").prova!
    expect(p.fora).toBe(1)
    expect(p.contas[0]).toMatchObject({ etiqueta: "fora", horas: 1 })
  })

  it("projeto separado sem uso no mês: nada a conferir, sem selo", () => {
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso: [linha({ pasta: "~/beta/x", contaId: "c2" })] })), "alfa").prova!
    expect(p.contas).toEqual([])
    expect(p.selo).toBe(false)
  })

  it("histórico que o administrador não conseguiu ler: falha, sem selo", () => {
    const p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso: [linha({})], historico: "falha" })), "alfa").prova!
    expect(p.historico).toBe("falha")
    expect(p.selo).toBe(false)
  })

  it("conta marcada só num subprojeto sem modo (segue o projeto de cima, separado): o transbordo qualquer não a serve", () => {
    // rvz_so_de_separadas (0041) olha rvz_unidade_ligada, não o separar do subprojeto
    const dados = cadastro({
      empresas: [
        empresa("alfa", { separar: true }),
        empresa("alfa-api", { pai: "alfa" }),
        empresa("beta", { separar: true, transbordo: "qualquer" }),
      ],
      marcas: [marca("c1", "alfa"), marca("c5", "alfa-api"), marca("c2", "beta")],
      regras: [regra("~/alfa", "alfa"), regra("~/alfa/api", "alfa-api"), regra("~/beta", "beta")],
    })
    const p = daLinha(montarRelatorio(entrada({ dados, uso: [linha({ pasta: "~/beta/x", contaId: "c5" })] })), "beta").prova!
    expect(p.contas[0]).toMatchObject({ contaId: "c5", etiqueta: "fora" })
    expect(p.selo).toBe(false)
  })

  it("conta marcada só num subprojeto desligado (com separar antigo no cadastro): o transbordo qualquer a serve", () => {
    const dados = cadastro({
      empresas: [
        empresa("alfa", { separar: true }),
        empresa("alfa-api", { pai: "alfa", modo: "desligado", separar: true }),
        empresa("beta", { separar: true, transbordo: "qualquer" }),
      ],
      marcas: [marca("c1", "alfa"), marca("c5", "alfa-api"), marca("c2", "beta")],
      regras: [regra("~/alfa", "alfa"), regra("~/alfa/api", "alfa-api"), regra("~/beta", "beta")],
    })
    const p = daLinha(montarRelatorio(entrada({ dados, uso: [linha({ pasta: "~/beta/x", contaId: "c5" })] })), "beta").prova!
    expect(p.contas[0]).toMatchObject({ contaId: "c5", etiqueta: "transbordo" })
  })

  it("histórico só do administrador: sem acesso, sem selo; histórico cortado: incompleto, sem selo", () => {
    let p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso: [linha({})], historico: null })), "alfa").prova!
    expect(p.historico).toBe("sem_acesso")
    expect(p.selo).toBe(false)
    p = daLinha(montarRelatorio(entrada({ dados: ligado(), uso: [linha({})], historico: { registros: [], completo: false } })), "alfa").prova!
    expect(p.historico).toBe("incompleto")
    expect(p.selo).toBe(false)
  })
})

describe("planilha", () => {
  it("fórmula, vírgula e aspas no nome ou na pasta: célula escapada", () => {
    const dados = cadastro({ regras: [regra("~/alfa", "alfa"), regra("~/beta", "beta")] })
    // sem pasta (agente antigo), o item é o nome curto do projeto, que vem do computador
    const uso = ["=1+1", "+cmd", "-x", "@soma", 'a,"b"'].map((n) => linha({ pasta: "", projeto: n }))
    uso.push(linha({}))
    const r = montarRelatorio(entrada({ dados, uso }))
    const nomes = { "alfa": "=HYPERLINK(1)", "beta": "beta" } as Record<string, string>
    const csv = paraCsv(
      ["tipo", "projeto", "item", "usd", "tokens", "respostas", "sessoes", "agentes", "computadores", "parte", "rateio", "etiqueta"],
      linhasCsvRelatorio(r, (id) => nomes[id] ?? id, (id) => id ?? "")
    )
    for (const l of csv.split("\r\n").filter(Boolean)) expect(l, l).not.toMatch(/(^|,)[=+\-@]/)
    expect(csv).toContain("'=HYPERLINK(1)")
    for (const n of ["'=1+1", "'+cmd", "'-x", "'@soma"]) expect(csv).toContain(n)
    expect(csv).toContain('"a,""b"""')
  })

  it("uma linha por projeto, por conta e por pasta, com a etiqueta da prova", () => {
    const dados = cadastro({ empresas: [empresa("alfa", { separar: true })], marcas: [marca("c1", "alfa")], regras: [regra("~/alfa", "alfa")] })
    const r = montarRelatorio(entrada({ dados, uso: [linha({ usd: 2.5 })], valorMensal: 100 }))
    const linhas = linhasCsvRelatorio(r, (id) => id, (id) => id ?? "")
    expect(linhas[0]).toEqual(["projeto", "alfa", "", 2.5, 100, 1, 0, 0, 1, 100, 100, ""])
    expect(linhas).toContainEqual(["conta", "alfa", "c1", 2.5, 100, "", "", "", "", "", "", "do_projeto"])
    expect(linhas).toContainEqual(["pasta", "alfa", "~/alfa/app", 2.5, 100, "", "", "", "", "", "", ""])
  })
})
