// 0.23.1: o conselheiro de contas (item 8). Cada caso é uma linha do mapa de falhas da parte B
// (trabalho do desenho: o conselho nunca afirma mais do que o dado prova). Contas e projetos só de exemplo.

import { describe, expect, it } from "vitest"

import type { Empresa, MarcaConta } from "@/dados/tipos"
import {
  lerConselhoNuvem,
  montarConselho,
  type CicloConta,
  type ContaConselho,
  type EntradaConselho,
  type FaltaHora,
} from "./conselho"

const DIA = 86_400_000
const AGORA = new Date("2026-11-29T15:00:00Z")
const SP = "America/Sao_Paulo"
const antes = (dias: number) => new Date(AGORA.getTime() - dias * DIA).toISOString()

function ciclo(contaId: string, fimDias: number, pico: number | null, o: Partial<CicloConta> = {}): CicloConta {
  return {
    contaId,
    inicio: antes(fimDias + 6.5),
    fim: antes(fimDias),
    pico,
    pontos: 1800,
    ruido: 0,
    horasNoLimite: 0,
    horas5hNoLimite: 0,
    corte: "queda",
    aberto: false,
    ...o,
  }
}

/** Uma conta com uma virada por semana: picos da semana 0 (a mais recente) à 3, o ciclo de antes das 4 semanas e o aberto. */
function semanas(contaId: string, picos: number[]): CicloConta[] {
  return [
    ciclo(contaId, 29, 100, { corte: "inicio", inicio: antes(35) }),
    ...picos.map((p, k) => ciclo(contaId, 1 + 7 * k, p)),
    ciclo(contaId, 0, 99, { inicio: antes(0.9), aberto: true }),
  ]
}

const conta = (id: string, o: Partial<ContaConselho> = {}): ContaConselho => ({
  id,
  email: `${id}@exemplo.test`,
  plano: "max",
  nivel: "20x",
  tetoSemana: null,
  pausada: false,
  reserva: false,
  precisaLogin: false,
  saiEm: null,
  ...o,
})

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
const marca = (contaId: string, empresaId: string): MarcaConta => ({ contaId, empresaId })
const falta = (hora: string, semLivre = 1, trilhaSemConta = 0): FaltaHora => ({ hora, semLivre, trilhaSemConta })

function entrada(o: {
  ciclos: CicloConta[]
  contas: ContaConselho[]
  faltas?: FaltaHora[]
  empresas?: Empresa[]
  marcas?: MarcaConta[]
  fuso?: string
  remocoes?: string[]
}): EntradaConselho {
  return {
    resposta: {
      desde: antes(35),
      agora: AGORA.toISOString(),
      ciclos: o.ciclos,
      faltas: o.faltas ?? [],
      remocoes: o.remocoes ?? [],
    },
    contas: o.contas,
    dados: { empresas: o.empresas ?? [], marcas: o.marcas ?? [] },
    agora: AGORA,
    fuso: o.fuso ?? SP,
  }
}

const unico = (e: EntradaConselho) => {
  const r = montarConselho(e)
  expect(r.grupos).toHaveLength(1)
  return r.grupos[0]
}
const perto = (a: number | null, b: number) => expect(a).toBeCloseTo(b, 6)

describe("lerConselhoNuvem", () => {
  const bruto = {
    desde: "2026-10-25T15:00:00+00:00",
    agora: "2026-11-29T15:00:00+00:00",
    ciclos: [
      {
        conta_id: "c1",
        inicio: "2026-11-20T10:00:00+00:00",
        fim: "2026-11-27T09:55:00+00:00",
        pico: 87,
        pontos: 1900,
        ruido: 2,
        horas_no_limite: 0,
        horas_5h_no_limite: 4,
        corte: "queda",
        aberto: false,
      },
    ],
    faltas: [{ hora: "2026-11-21T13:00:00+00:00", sem_livre: 2, trilha_sem_conta: 0 }],
    remocoes: ["2026-11-18T12:00:00+00:00"],
  }

  it("traduz a resposta da nuvem (as remoções vêm só com a data)", () => {
    expect(lerConselhoNuvem(bruto)?.remocoes).toEqual(["2026-11-18T12:00:00+00:00"])
  })

  it("traduz a resposta da nuvem", () => {
    const r = lerConselhoNuvem(bruto)
    expect(r?.ciclos[0]).toEqual({
      contaId: "c1",
      inicio: "2026-11-20T10:00:00+00:00",
      fim: "2026-11-27T09:55:00+00:00",
      pico: 87,
      pontos: 1900,
      ruido: 2,
      horasNoLimite: 0,
      horas5hNoLimite: 4,
      corte: "queda",
      aberto: false,
    })
    expect(r?.faltas[0]).toEqual({ hora: "2026-11-21T13:00:00+00:00", semLivre: 2, trilhaSemConta: 0 })
  })

  it("aceita listas vazias e pico nulo (ciclo só de ruído)", () => {
    expect(lerConselhoNuvem({ ...bruto, ciclos: [], faltas: [] })?.ciclos).toEqual([])
    const r = lerConselhoNuvem({ ...bruto, ciclos: [{ ...bruto.ciclos[0], pico: null, pontos: 0, corte: null }] })
    expect(r?.ciclos[0].pico).toBeNull()
    expect(r?.ciclos[0].corte).toBeNull()
  })

  it("resposta torta vira null: a tela mostra erro, nunca conselho com dado pela metade", () => {
    expect(lerConselhoNuvem(null)).toBeNull()
    expect(lerConselhoNuvem("x")).toBeNull()
    expect(lerConselhoNuvem({ ...bruto, ciclos: undefined })).toBeNull()
    expect(lerConselhoNuvem({ ...bruto, faltas: "x" })).toBeNull()
    expect(lerConselhoNuvem({ ...bruto, ciclos: [{ ...bruto.ciclos[0], pico: "87" }] })).toBeNull()
    expect(lerConselhoNuvem({ ...bruto, ciclos: [{ ...bruto.ciclos[0], fim: "ontem" }] })).toBeNull()
    expect(lerConselhoNuvem({ ...bruto, ciclos: [{ ...bruto.ciclos[0], conta_id: 3 }] })).toBeNull()
    expect(lerConselhoNuvem({ ...bruto, ciclos: [{ ...bruto.ciclos[0], corte: "outro" }] })).toBeNull()
    expect(lerConselhoNuvem({ ...bruto, faltas: [{ hora: "x", sem_livre: 1, trilha_sem_conta: 0 }] })).toBeNull()
    // sem as remoções o conselho poderia mandar tirar conta logo depois de uma remoção: resposta incompleta
    expect(lerConselhoNuvem({ ...bruto, remocoes: undefined })).toBeNull()
    expect(lerConselhoNuvem({ ...bruto, remocoes: "x" })).toBeNull()
    expect(lerConselhoNuvem({ ...bruto, remocoes: [3] })).toBeNull()
    expect(lerConselhoNuvem({ ...bruto, remocoes: ["ontem"] })).toBeNull()
  })
})

describe("montarConselho: as semanas e a demanda", () => {
  it("4 semanas contadas de agora para trás; o ciclo fechado entra na semana do seu fim", () => {
    const g = unico(
      entrada({
        ciclos: [...semanas("c1", [50, 50, 50, 50]), ...semanas("c2", [50, 50, 50, 50]), ...semanas("c3", [50, 50, 50, 50])],
        contas: [conta("c1"), conta("c2"), conta("c3")],
      }),
    )
    expect(g.semanas).toHaveLength(4)
    expect(g.semanas[0].ate.getTime()).toBe(AGORA.getTime())
    expect(g.semanas[0].de.getTime()).toBe(AGORA.getTime() - 7 * DIA)
    expect(g.semanas[3].de.getTime()).toBe(AGORA.getTime() - 28 * DIA)
    for (const s of g.semanas) perto(s.demanda, 1.5)
    // o ciclo de 29 dias atrás (pico 100) e o aberto (99) ficam fora
    perto(g.maisCheia, 1.5)
    perto(g.mediana, 1.5)
    expect(g.situacao).toBe("conselho")
  })

  it("ciclo aberto (semana em andamento) fica fora da conta", () => {
    const g = unico(
      entrada({
        ciclos: [...semanas("c1", [20, 20, 20, 20]), ciclo("c1", 0.5, 99, { aberto: true, inicio: antes(3) })],
        contas: [conta("c1")],
      }),
    )
    perto(g.maisCheia, 0.2)
  })

  it("virada extra no meio da semana: a semana soma os dois picos", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [20, 20, 20, 20]).filter((c) => c.fim !== antes(8)),
          ciclo("c1", 12, 40, { inicio: antes(14.5) }),
          ciclo("c1", 8, 50, { inicio: antes(11.9) }),
        ],
        contas: [conta("c1")],
      }),
    )
    perto(g.semanas[1].demanda, 0.9)
    perto(g.maisCheia, 0.9)
  })

  it("buraco sem queda junta ao ciclo anterior: vale o maior pico, não a soma", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [20, 20, 20, 20]).filter((c) => c.fim !== antes(8)),
          ciclo("c1", 11, 40, { inicio: antes(14.5) }),
          ciclo("c1", 8, 60, { inicio: antes(10), corte: "buraco" }),
        ],
        contas: [conta("c1")],
      }),
    )
    perto(g.semanas[1].demanda, 0.6)
    expect(g.semanas[1].valida).toBe(true)
  })

  it("conta com teto 80: pico 80 vale uma conta cheia", () => {
    const g = unico(entrada({ ciclos: semanas("c1", [80, 40, 40, 40]), contas: [conta("c1", { tetoSemana: 80 })] }))
    perto(g.semanas[0].demanda, 1)
    perto(g.semanas[1].demanda, 0.5)
  })

  it("planos diferentes ficam em grupos separados, nunca somados", () => {
    const r = montarConselho(
      entrada({
        ciclos: [...semanas("c1", [60, 60, 60, 60]), ...semanas("c2", [30, 30, 30, 30])],
        contas: [conta("c1"), conta("c2", { plano: "pro", nivel: null })],
      }),
    )
    expect(r.grupos).toHaveLength(2)
    const max = r.grupos.find((g) => g.plano === "max")!
    const pro = r.grupos.find((g) => g.plano === "pro")!
    perto(max.maisCheia, 0.6)
    perto(pro.maisCheia, 0.3)
    expect(max.ativas).toEqual(["c1"])
    expect(pro.ativas).toEqual(["c2"])
  })

  it("mesmo plano com nível diferente também não se soma", () => {
    const r = montarConselho(
      entrada({
        ciclos: [...semanas("c1", [60, 60, 60, 60]), ...semanas("c2", [30, 30, 30, 30])],
        contas: [conta("c1"), conta("c2", { nivel: "5x" })],
      }),
    )
    expect(r.grupos).toHaveLength(2)
  })
})

describe("montarConselho: leitura irregular sai da conta e é dita", () => {
  const tres = () => [conta("c1"), conta("c2"), conta("c3")]
  const base = () => [...semanas("c1", [30, 30, 30, 30]), ...semanas("c2", [30, 30, 30, 30])]

  it("ruído acima de 5% dos pontos tira a semana e conta o ciclo (borda: 5% fica)", () => {
    const fora = unico(
      entrada({
        ciclos: [...base(), ...semanas("c3", [30, 30, 30, 30]).filter((c) => c.fim !== antes(15)), ciclo("c3", 15, 30, { pontos: 95, ruido: 6 })],
        contas: tres(),
      }),
    )
    expect(fora.semanas[2].valida).toBe(false)
    expect(fora.semanas[2].motivo).toBe("irregular")
    expect(fora.irregulares).toBe(1)
    const dentro = unico(
      entrada({
        ciclos: [...base(), ...semanas("c3", [30, 30, 30, 30]).filter((c) => c.fim !== antes(15)), ciclo("c3", 15, 30, { pontos: 95, ruido: 5 })],
        contas: tres(),
      }),
    )
    expect(dentro.semanas[2].valida).toBe(true)
    expect(dentro.irregulares).toBe(0)
  })

  it("menos de 12 pontos limpos é irregular (borda: 12 fica)", () => {
    const com = (pontos: number) =>
      unico(
        entrada({
          ciclos: [...base(), ...semanas("c3", [30, 30, 30, 30]).filter((c) => c.fim !== antes(8)), ciclo("c3", 8, 30, { pontos })],
          contas: tres(),
        }),
      )
    expect(com(11).semanas[1].valida).toBe(false)
    expect(com(12).semanas[1].valida).toBe(true)
  })

  it("ciclo de mais de 8 dias (virada perdida) é irregular e tira todas as semanas que ele cobre", () => {
    const g = unico(
      entrada({
        ciclos: [...base(), ...semanas("c3", [30, 30, 30, 30]).filter((c) => c.fim !== antes(8)), ciclo("c3", 8, 30, { inicio: antes(17.5) })],
        contas: tres(),
      }),
    )
    expect(g.semanas[1].valida).toBe(false)
    expect(g.semanas[2].valida).toBe(false)
    expect(g.semanas[0].valida).toBe(true)
  })

  it("ciclo de conta fora da lista tira a semana de todos os grupos", () => {
    const r = montarConselho(
      entrada({
        ciclos: [...base(), ciclo("zz", 8, 50)],
        contas: [conta("c1"), conta("c2", { plano: "pro" })],
      }),
    )
    for (const g of r.grupos) {
      expect(g.semanas[1].valida).toBe(false)
      expect(g.semanas[1].motivo).toBe("conta_fora")
    }
  })

  it("duas semanas boas: dá o conselho, mas não sugere tirar conta", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...base(),
          ...semanas("c3", [5, 5, 5, 5]).filter((c) => c.fim !== antes(15) && c.fim !== antes(22)),
          ciclo("c3", 15, 5, { ruido: 500 }),
          ciclo("c3", 22, 5, { ruido: 500 }),
        ],
        contas: tres(),
      }),
    )
    expect(g.situacao).toBe("conselho")
    expect(g.semanasValidas).toBe(2)
    expect(g.sobram).toEqual([])
    expect(g.sobraBloqueada).toBe("semanas_fora")
  })

  it("leitura antiga e menos de 2 semanas boas: irregular, sem conselho", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [30, 30, 30, 30]).filter((c) => c.fim === antes(1) || c.aberto || c.corte === "inicio"),
          ciclo("c1", 8, 30, { ruido: 500 }),
          ciclo("c1", 15, 30, { ruido: 500 }),
          ciclo("c1", 22, 30, { ruido: 500 }),
        ],
        contas: [conta("c1")],
      }),
    )
    expect(g.situacao).toBe("irregular")
    expect(g.precisa).toBeNull()
    expect(g.comprar).toBeNull()
    expect(g.sobram).toEqual([])
  })
})

describe("montarConselho: pouca leitura", () => {
  it("instalação nova: diz quantos dias de leitura faltam, sem conselho", () => {
    const g = unico(
      entrada({
        ciclos: [
          ciclo("c1", 2, 30, { corte: "inicio", inicio: antes(5) }),
          ciclo("c1", 0, 10, { inicio: antes(1.9), aberto: true }),
        ],
        contas: [conta("c1"), conta("c2")],
      }),
    )
    expect(g.situacao).toBe("pouca_leitura")
    // a primeira virada foi há 1,9 dia: a segunda semana inteira fecha 14 dias depois dela (revisão 2, R3)
    expect(g.faltamDias).toBe(13)
    expect(g.precisa).toBeNull()
    expect(g.sobram).toEqual([])
    expect(g.comprar).toBeNull()
  })

  it("nenhuma leitura: faltam 21 dias (a primeira virada chega em até 7, depois 2 semanas inteiras)", () => {
    const g = unico(entrada({ ciclos: [], contas: [conta("c1")] }))
    expect(g.situacao).toBe("pouca_leitura")
    expect(g.faltamDias).toBe(21)
  })

  it("conta sem leitura (ou com um ciclo só) aparece como sem leitura e nunca sobra", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [10, 10, 10, 10]),
          ...semanas("c2", [10, 10, 10, 10]),
          ...semanas("c3", [10, 10, 10, 10]),
          ciclo("c5", 1, 0),
        ],
        contas: [conta("c1"), conta("c2"), conta("c3"), conta("c4"), conta("c5")],
      }),
    )
    expect(g.semLeitura.sort()).toEqual(["c4", "c5"])
    expect(g.precisa).toBe(1)
    expect(g.sobram).toHaveLength(3)
    expect(g.sobram).not.toContain("c4")
    expect(g.sobram).not.toContain("c5")
  })
})

describe("montarConselho: quantas precisa, quais sobram", () => {
  it("sobra sai das de menor pico médio e nunca deixa o grupo abaixo do que precisa", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [90, 90, 90, 90]),
          ...semanas("c2", [80, 80, 80, 80]),
          ...semanas("c3", [20, 20, 20, 20]),
          ...semanas("c4", [10, 10, 10, 10]),
          ...semanas("c5", [5, 5, 5, 5]),
        ],
        contas: ["c1", "c2", "c3", "c4", "c5"].map((id) => conta(id)),
      }),
    )
    perto(g.maisCheia, 2.05)
    expect(g.precisa).toBe(3)
    expect(g.sobram).toEqual(["c5", "c4"])
    expect(g.comprar).toBeNull()
  })

  it("arredondamento: 3,4 contas cheias precisam de 4, não de 5 (a soma dá 3,4000000000000004)", () => {
    const g = unico(
      entrada({
        ciclos: ["c1", "c2", "c3", "c4", "c5"].flatMap((id) => semanas(id, [68, 68, 68, 68])),
        contas: ["c1", "c2", "c3", "c4", "c5"].map((id) => conta(id)),
      }),
    )
    perto(g.maisCheia, 3.4)
    expect(g.precisa).toBe(4)
    expect(g.sobram).toHaveLength(1)
    expect(g.comprar).toBeNull()
  })

  it("sem uso nenhum: precisa de pelo menos 1", () => {
    const g = unico(
      entrada({ ciclos: [...semanas("c1", [0, 0, 0, 0]), ...semanas("c2", [0, 0, 0, 0])], contas: [conta("c1"), conta("c2")] }),
    )
    expect(g.precisa).toBe(1)
    expect(g.sobram).toHaveLength(1)
  })

  it("conta no limite na semana mais cheia: o conselho diz 'pelo menos'", () => {
    const com = (semana: number) =>
      unico(
        entrada({
          ciclos: [
            ...semanas("c1", [95, 50, 50, 50]).filter((c) => c.fim !== antes(1 + 7 * semana)),
            ciclo("c1", 1 + 7 * semana, semana === 0 ? 95 : 50, { horasNoLimite: 3 }),
          ],
          contas: [conta("c1")],
        }),
      )
    expect(com(0).peloMenos).toBe(true)
    expect(com(2).peloMenos).toBe(false)
  })

  it("semana mais cheia acima de 90% das ativas: sugere comprar", () => {
    const g = unico(
      entrada({
        ciclos: [...semanas("c1", [95, 50, 50, 50]), ...semanas("c2", [95, 50, 50, 50]), ...semanas("c3", [90, 50, 50, 50])],
        contas: [conta("c1"), conta("c2"), conta("c3")],
      }),
    )
    perto(g.maisCheia, 2.8)
    expect(g.precisa).toBe(4)
    expect(g.comprar).toBe(1)
    expect(g.comprarPor).toEqual(["cheia"])
    expect(g.sobram).toEqual([])
  })

  it("conta presa a projeto separado e ligado (também o projeto em teste do separado) e a única de um ligado nunca sobram", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [60, 60, 60, 60]),
          ...semanas("c2", [2, 2, 2, 2]),
          ...semanas("c3", [30, 30, 30, 30]),
          ...semanas("c4", [3, 3, 3, 3]),
          ...semanas("c5", [1, 1, 1, 1]),
        ],
        contas: ["c1", "c2", "c3", "c4", "c5"].map((id) => conta(id)),
        empresas: [
          empresa("e1", { separar: true }),
          empresa("e2", { separar: true }),
          empresa("p1", { pai: "e2", modo: "sombra" }),
          empresa("e3", { separar: false }),
          empresa("e4", { separar: true }),
        ],
        // c5 e c4 só servem a separados; c2 serve a todos e é a única do e4 (ligado); c3 só a um desligado
        marcas: [marca("c5", "e1"), marca("c4", "p1"), marca("c3", "e3"), marca("c2", "e4"), marca("c2", "e3")],
      }),
    )
    // demanda total 0,96: precisa 2. Das que servem a todos (c1, c2, c3), demanda 0,92: precisam 2, sobra 1
    expect(g.precisa).toBe(2)
    expect(g.sobram).toEqual(["c3"])
    expect(g.protegidas.sort()).toEqual(["c2", "c4", "c5"])
  })

  it("projeto separado e ligado com duas contas: as duas ficam presas a ele, nenhuma sobra", () => {
    const g = unico(
      entrada({
        ciclos: [...semanas("c1", [60, 60, 60, 60]), ...semanas("c2", [2, 2, 2, 2]), ...semanas("c3", [1, 1, 1, 1])],
        contas: ["c1", "c2", "c3"].map((id) => conta(id)),
        empresas: [empresa("e1", { separar: true })],
        marcas: [marca("c2", "e1"), marca("c3", "e1")],
      }),
    )
    expect(g.protegidas.sort()).toEqual(["c2", "c3"])
    expect(g.sobram).toEqual([])
  })

  it("conta marcada só em projeto desligado serve a todos e pode sobrar", () => {
    const g = unico(
      entrada({
        ciclos: [...semanas("c1", [60, 60, 60, 60]), ...semanas("c2", [2, 2, 2, 2]), ...semanas("c3", [1, 1, 1, 1])],
        contas: ["c1", "c2", "c3"].map((id) => conta(id)),
        empresas: [empresa("e1", { separar: false })],
        marcas: [marca("c2", "e1"), marca("c3", "e1")],
      }),
    )
    expect(g.protegidas).toEqual([])
    expect(g.sobram).toEqual(["c3", "c2"])
  })

  it("pausada, reserva, precisa entrar de novo e removida ficam à parte, com o estado; o uso delas conta", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [50, 50, 50, 50]),
          ...semanas("c2", [50, 50, 50, 50]),
          ...semanas("c3", [50, 50, 50, 50]),
          ...semanas("c4", [50, 50, 50, 50]),
          ...semanas("c5", [50, 50, 50, 50]),
        ],
        contas: [
          conta("c1"),
          conta("c2", { pausada: true }),
          conta("c3", { reserva: true }),
          conta("c4", { precisaLogin: true }),
          conta("c5", { saiEm: antes(-3), pausada: true }),
        ],
      }),
    )
    expect(g.ativas).toEqual(["c1"])
    expect(g.aParte).toEqual([
      { contaId: "c2", estado: "pausada" },
      { contaId: "c3", estado: "reserva" },
      { contaId: "c4", estado: "entrar_de_novo" },
      { contaId: "c5", estado: "removida" },
    ])
    // 2,5 contas cheias com 1 ativa e 1 reserva (a reserva já entra sozinha quando falta outra: é capacidade, revisão
    // 2, R1): precisa 3, faltam 1; a pausada e a que precisa entrar de novo podem voltar (a removida não): reativar 1,
    // comprar nenhuma (revisão 1, achado 7)
    perto(g.maisCheia, 2.5)
    expect(g.precisa).toBe(3)
    expect(g.reativar).toBe(1)
    expect(g.comprar).toBe(0)
  })

  it("grupo só com contas paradas e sem uso: parado, sem conselho", () => {
    const r = montarConselho(
      entrada({
        ciclos: semanas("c1", [30, 30, 30, 30]),
        contas: [conta("c1"), conta("c2", { plano: "pro", pausada: true })],
      }),
    )
    const pro = r.grupos.find((g) => g.plano === "pro")!
    expect(pro.situacao).toBe("parado")
    expect(pro.comprar).toBeNull()
  })
})

describe("montarConselho: falta de conta", () => {
  const baixa = () => ({
    ciclos: [...semanas("c1", [20, 20, 20, 20]), ...semanas("c2", [10, 10, 10, 10]), ...semanas("c3", [5, 5, 5, 5])],
    contas: [conta("c1"), conta("c2"), conta("c3")],
  })

  it("falta em 1 dia dos últimos 14 não diz comprar; em 2 dias diz (no mínimo 1)", () => {
    const um = unico(entrada({ ...baixa(), faltas: [falta(antes(3)), falta(antes(3.01))] }))
    expect(um.comprar).toBeNull()
    const dois = unico(entrada({ ...baixa(), faltas: [falta(antes(3)), falta(antes(5), 0, 2)] }))
    expect(dois.comprar).toBe(1)
    expect(dois.comprarPor).toEqual(["falta"])
  })

  it("falta de mais de 14 dias atrás não conta", () => {
    const r = montarConselho(entrada({ ...baixa(), faltas: [falta(antes(3)), falta(antes(15))] }))
    expect(r.faltas.dias).toBe(1)
    expect(r.grupos[0].comprar).toBeNull()
  })

  it("os dias de falta contam no fuso de quem olha", () => {
    const horas = [falta("2026-11-20T23:00:00Z"), falta("2026-11-21T01:00:00Z")]
    // em São Paulo as duas horas são o mesmo dia 20/11; em UTC são dois dias
    expect(unico(entrada({ ...baixa(), faltas: horas })).comprar).toBeNull()
    expect(unico(entrada({ ...baixa(), faltas: horas, fuso: "UTC" })).comprar).toBe(1)
  })

  it("falta recente impede sugerir tirar conta", () => {
    const g = unico(entrada({ ...baixa(), faltas: [falta(antes(2))] }))
    expect(g.precisa).toBe(1)
    expect(g.sobram).toEqual([])
    expect(g.sobraBloqueada).toBe("falta_recente")
    expect(g.comprar).toBeNull()
  })

  it("com dois grupos a falta não diz de qual plano: não sugere comprar por ela e não sugere tirar em nenhum", () => {
    const r = montarConselho(
      entrada({
        ciclos: [...semanas("c1", [20, 20, 20, 20]), ...semanas("c2", [10, 10, 10, 10]), ...semanas("c3", [5, 5, 5, 5])],
        contas: [conta("c1"), conta("c2"), conta("c3", { plano: "pro" })],
        faltas: [falta(antes(2)), falta(antes(4))],
      }),
    )
    expect(r.faltaSemGrupo).toBe(true)
    for (const g of r.grupos) {
      expect(g.comprar).toBeNull()
      expect(g.sobram).toEqual([])
    }
  })

  it("um grupo com ativas e outro só parado: a falta é do grupo com ativas", () => {
    const r = montarConselho(
      entrada({
        ...baixa(),
        contas: [...baixa().contas, conta("c9", { plano: "pro", pausada: true })],
        faltas: [falta(antes(2)), falta(antes(4))],
      }),
    )
    expect(r.faltaSemGrupo).toBe(false)
    expect(r.grupos.find((g) => g.plano === "max")!.comprar).toBe(1)
  })
})

describe("montarConselho: versão 2 (os 7 achados da revisão 1)", () => {
  it("B1: o ciclo do começo (conta nova ou começo da janela) não é demanda, não é semana boa e não é irregular", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [50, 50, 50, 50]),
          // conta nova há 10 dias: o primeiro ciclo (curto, poucos pontos) acaba na semana 1; depois uma semana boa
          ciclo("c2", 8, 90, { corte: "inicio", inicio: antes(10), pontos: 5 }),
          ciclo("c2", 1, 40),
          ciclo("c2", 0, 30, { inicio: antes(0.9), aberto: true }),
          // conta quase parada desde o começo da janela: o primeiro ciclo passa de 8 dias e não tira semana nenhuma
          ciclo("c3", 26, 1, { corte: "inicio", inicio: antes(35) }),
          ciclo("c3", 19, 1),
          ciclo("c3", 12, 1),
          ciclo("c3", 5, 1),
          ciclo("c3", 0, 1, { inicio: antes(5), aberto: true }),
        ],
        contas: [conta("c1"), conta("c2"), conta("c3")],
      }),
    )
    expect(g.irregulares).toBe(0)
    expect(g.semanasValidas).toBe(4)
    // semana 1: c1 (0,5) e c3 (0,01), sem o 0,9 do primeiro ciclo da c2; semana 0: c1, c2 (0,4) e c3
    perto(g.semanas[1].demanda, 0.51)
    perto(g.semanas[0].demanda, 0.91)
    expect(g.semLeitura).toEqual(["c2"])
  })

  it("B1: o ciclo do começo de uma conta fora da lista não tira a semana de ninguém", () => {
    const g = unico(
      entrada({
        ciclos: [...semanas("c1", [50, 50, 50, 50]), ciclo("x9", 8, 70, { corte: "inicio", inicio: antes(10) })],
        contas: [conta("c1")],
      }),
    )
    expect(g.semanasValidas).toBe(4)
  })

  it("B7: o limite das 5 h no pedaço depois de um buraco também conta", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [95, 50, 50, 50]).filter((c) => c.fim !== antes(1)),
          ciclo("c1", 4, 60, { inicio: antes(7.5) }),
          ciclo("c1", 1, 95, { inicio: antes(3), corte: "buraco", horas5hNoLimite: 2 }),
        ],
        contas: [conta("c1")],
      }),
    )
    perto(g.maisCheia, 0.95)
    expect(g.peloMenos).toBe(true)
  })

  it("B2: precisa de mais do que tem sem motivo de compra: apertado (nunca 'em dia')", () => {
    // 5 contas a 88: 4,4 contas cheias, precisa 6 (4,4 / 0,85), mas 4,4 não passa de 90% de 5 (4,5) e não houve falta
    const apertado = unico(
      entrada({
        ciclos: ["c1", "c2", "c3", "c4", "c5"].flatMap((id) => semanas(id, [88, 88, 88, 88])),
        contas: ["c1", "c2", "c3", "c4", "c5"].map((id) => conta(id)),
      }),
    )
    expect(apertado.precisa).toBe(6)
    expect(apertado.comprar).toBeNull()
    expect(apertado.apertado).toBe(true)
    expect(apertado.sobram).toEqual([])
    const folgado = unico(
      entrada({
        ciclos: ["c1", "c2", "c3", "c4", "c5"].flatMap((id) => semanas(id, [80, 80, 80, 80])),
        contas: ["c1", "c2", "c3", "c4", "c5"].map((id) => conta(id)),
      }),
    )
    expect(folgado.precisa).toBe(5)
    expect(folgado.apertado).toBe(false)
  })

  it("B2 e B6: apertado com conta parada que pode voltar sugere reativar, sem comprar", () => {
    const g = unico(
      entrada({
        ciclos: ["c1", "c2", "c3", "c4", "c5"].flatMap((id) => semanas(id, [88, 88, 88, 88])),
        contas: [...["c1", "c2", "c3", "c4", "c5"].map((id) => conta(id)), conta("c6", { pausada: true })],
      }),
    )
    expect(g.apertado).toBe(true)
    expect(g.reativar).toBe(1)
    expect(g.comprar).toBeNull()
  })

  it("B3: subprojeto ligado sem contas próprias usa as do pai: a única delas nunca sobra", () => {
    const g = unico(
      entrada({
        ciclos: [...semanas("c1", [60, 60, 60, 60]), ...semanas("c2", [2, 2, 2, 2]), ...semanas("c3", [1, 1, 1, 1])],
        contas: ["c1", "c2", "c3"].map((id) => conta(id)),
        // o pai não separa; o subprojeto separa (ligado) e não tem contas próprias: herda a c2 do pai
        empresas: [empresa("e1", { separar: false }), empresa("p1", { pai: "e1", modo: "ligado" })],
        marcas: [marca("c2", "e1")],
      }),
    )
    // precisa de 1 (0,63 contas cheias): sobram 2, mas a c2 fica (a única do p1); sai a c1, a de maior uso
    expect(g.protegidas).toEqual(["c2"])
    expect(g.sobram).toEqual(["c3", "c1"])
  })

  it("B4: dois grupos não tiram, cada um, uma das duas contas de um projeto ligado", () => {
    const r = montarConselho(
      entrada({
        ciclos: [
          ...semanas("c1", [60, 60, 60, 60]),
          ...semanas("c2", [1, 1, 1, 1]),
          ...semanas("c3", [1, 1, 1, 1]),
          ...semanas("c4", [60, 60, 60, 60]),
        ],
        contas: [conta("c1"), conta("c2"), conta("c3", { plano: "pro" }), conta("c4", { plano: "pro" })],
        // c2 e c3 servem a todos (também marcadas num projeto desligado) e são as duas do e1 (ligado)
        empresas: [empresa("e1", { separar: true }), empresa("e2", { separar: false })],
        marcas: [marca("c2", "e1"), marca("c3", "e1"), marca("c2", "e2"), marca("c3", "e2")],
      }),
    )
    // uma das duas do e1 pode sair; a outra fica (no grupo pro, sai então a c4: o grupo precisa de 1 e a c3 fica)
    const sobram = r.grupos.flatMap((g) => g.sobram)
    expect(sobram.filter((id) => id === "c2" || id === "c3")).toHaveLength(1)
    expect(r.grupos.find((g) => g.plano === "pro")!.sobram).toEqual(["c4"])
  })

  describe("B5: conta removida (o histórico dela some junto)", () => {
    const base = () => ({
      ciclos: [
        ...semanas("c1", [90, 90, 90, 90]),
        ...semanas("c2", [80, 80, 80, 80]),
        ...semanas("c3", [20, 20, 20, 20]),
        ...semanas("c4", [10, 10, 10, 10]),
        ...semanas("c5", [5, 5, 5, 5]),
      ],
      contas: ["c1", "c2", "c3", "c4", "c5"].map((id) => conta(id)),
    })

    it("remoção nas 4 semanas: não sugere tirar outra e o uso de antes dela é 'pelo menos'", () => {
      const g = unico(entrada({ ...base(), remocoes: [antes(10)] }))
      expect(g.sobram).toEqual([])
      expect(g.sobraBloqueada).toBe("remocao_recente")
      expect(g.peloMenos).toBe(true)
      expect(g.peloMenosPor).toEqual(["remocao"])
      expect(g.semanas[0].parcial).toBe(false)
      expect(g.semanas[1].parcial).toBe(true)
      expect(g.semanas[3].parcial).toBe(true)
    })

    it("remoção antes das 4 semanas não muda nada", () => {
      const g = unico(entrada({ ...base(), remocoes: [antes(30)] }))
      expect(g.sobram).toEqual(["c5", "c4"])
      expect(g.sobraBloqueada).toBeNull()
      expect(g.peloMenos).toBe(false)
    })

    it("a remoção vale para todos os grupos (a data não diz de qual plano era)", () => {
      const r = montarConselho(
        entrada({
          ciclos: [...base().ciclos, ...semanas("p1", [5, 5, 5, 5]), ...semanas("p2", [5, 5, 5, 5])],
          contas: [...base().contas, conta("p1", { plano: "pro" }), conta("p2", { plano: "pro" })],
          remocoes: [antes(3)],
        }),
      )
      for (const g of r.grupos) {
        expect(g.sobram).toEqual([])
        expect(g.sobraBloqueada).toBe("remocao_recente")
      }
    })
  })

  it("B6: comprar desconta as contas paradas que podem voltar; a removida não volta", () => {
    const g = unico(
      entrada({
        ciclos: ["c1", "c2", "c3"].flatMap((id) => semanas(id, [80, 80, 80, 80])),
        contas: [conta("c1"), conta("c2", { pausada: true }), conta("c3", { saiEm: antes(-3) })],
      }),
    )
    // 2,4 contas cheias com 1 ativa: precisa 3, faltam 2; só a pausada volta
    expect(g.precisa).toBe(3)
    expect(g.comprarPor).toEqual(["cheia"])
    expect(g.reativar).toBe(1)
    expect(g.comprar).toBe(1)
  })

  it("B6: falta de conta com conta parada que pode voltar: reativar antes de comprar", () => {
    const g = unico(
      entrada({
        ciclos: [...semanas("c1", [20, 20, 20, 20]), ...semanas("c2", [10, 10, 10, 10])],
        contas: [conta("c1"), conta("c2"), conta("c3", { precisaLogin: true })],
        faltas: [falta(antes(2)), falta(antes(4))],
      }),
    )
    expect(g.comprarPor).toEqual(["falta"])
    expect(g.reativar).toBe(1)
    expect(g.comprar).toBe(0)
  })

  it("B7: 'pelo menos' quando uma semana com conta no limite (semana ou 5 h) chega a 90% da mais cheia", () => {
    const com = (pico2: number, o: Partial<CicloConta>) =>
      unico(
        entrada({
          ciclos: [...semanas("c1", [95, 50, 50, 50]).filter((c) => c.fim !== antes(15)), ciclo("c1", 15, pico2, o)],
          contas: [conta("c1")],
        }),
      ).peloMenos
    expect(com(90, { horasNoLimite: 2 })).toBe(true)
    expect(
      unico(entrada({ ciclos: semanas("c1", [95, 50, 50, 50]).map((c) => ({ ...c, horasNoLimite: 1 })), contas: [conta("c1")] }))
        .peloMenosPor,
    ).toEqual(["limite"])
    expect(com(80, { horasNoLimite: 2 })).toBe(false)
    expect(com(95, { horas5hNoLimite: 3 })).toBe(true)
    expect(com(90, {})).toBe(false)
  })

  it("o ciclo curto entre duas quedas (poucos pontos) segue irregular: sai da conta e é dito", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [50, 50, 50, 50]),
          ...semanas("c2", [50, 50, 50, 50]),
          ciclo("c2", 15.9, 24, { inicio: antes(15.94), pontos: 11 }),
        ],
        contas: [conta("c1"), conta("c2")],
      }),
    )
    expect(g.irregulares).toBe(1)
    expect(g.semanas[2].valida).toBe(false)
    expect(g.semanas[2].motivo).toBe("irregular")
  })
})

describe("montarConselho: revisão 2 (rodada 2 de 3)", () => {
  it("R1: a reserva é capacidade (entra sozinha quando falta outra): nem reativar, nem comprar, nem sem folga", () => {
    const g = unico(
      entrada({
        ciclos: [...semanas("c1", [100, 100, 100, 100]), ...semanas("c2", [12, 12, 12, 12])],
        contas: [conta("c1"), conta("c2", { reserva: true })],
      }),
    )
    perto(g.maisCheia, 1.12)
    expect(g.precisa).toBe(2)
    expect(g.reativar).toBe(0)
    expect(g.comprar).toBeNull()
    expect(g.apertado).toBe(false)
    expect(g.comprarPor).toEqual([])
  })

  it("R1: a reserva nunca é sugerida para sair; a sobra sai só das ativas", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [30, 30, 30, 30]),
          ...semanas("c2", [5, 5, 5, 5]),
          ...semanas("c3", [1, 1, 1, 1]),
        ],
        contas: [conta("c1"), conta("c2"), conta("c3", { reserva: true })],
      }),
    )
    expect(g.precisa).toBe(1)
    expect(g.sobram).toEqual(["c2"])
  })

  it("R1: falta de conta num grupo só com reserva e outro com ativas: a falta não diz de qual plano", () => {
    const r = montarConselho(
      entrada({
        ciclos: [...semanas("c1", [40, 40, 40, 40]), ...semanas("c2", [40, 40, 40, 40])],
        contas: [conta("c1"), conta("c2", { plano: "pro", reserva: true })],
        faltas: [falta(antes(2)), falta(antes(4))],
      }),
    )
    expect(r.faltaSemGrupo).toBe(true)
    for (const g of r.grupos) expect(g.comprarPor).not.toContain("falta")
  })

  it("R1: grupo cheio com ativa e reserva, sem conta que possa voltar: comprar, nunca reativar a reserva", () => {
    const g = unico(
      entrada({
        ciclos: [...semanas("c1", [100, 100, 100, 100]), ...semanas("c2", [90, 90, 90, 90])],
        contas: [conta("c1"), conta("c2", { reserva: true })],
      }),
    )
    expect(g.comprarPor).toEqual(["cheia"])
    expect(g.reativar).toBe(0)
    expect(g.comprar).toBe(1)
  })

  it("R1: falta de conta com um grupo só, que tem só a reserva: a falta é dele", () => {
    const g = unico(
      entrada({
        ciclos: semanas("c1", [40, 40, 40, 40]),
        contas: [conta("c1", { reserva: true })],
        faltas: [falta(antes(2)), falta(antes(4))],
      }),
    )
    expect(g.comprarPor).toEqual(["falta"])
    expect(g.comprar).toBe(1)
  })

  it("R3: menos de 2 semanas boas porque as outras são de conta fora da lista: irregular, nunca pouca leitura", () => {
    const g = unico(
      entrada({
        ciclos: [
          ...semanas("c1", [30, 30, 30, 30]).filter((c) => c.fim === antes(1) || c.aberto || c.corte === "inicio"),
          ...[8, 15, 22].map((d) => ciclo("x", d, 30)),
        ],
        contas: [conta("c1")],
      }),
    )
    expect(g.semanasValidas).toBe(1)
    expect(g.situacao).toBe("irregular")
  })

  it("R2: grupo só com conta pausada lida a 0%: parado, sem reativar nem sem folga", () => {
    const r = montarConselho(
      entrada({
        ciclos: [...semanas("c1", [30, 30, 30, 30]), ...semanas("c2", [0, 0, 0, 0])],
        contas: [conta("c1"), conta("c2", { plano: "pro", pausada: true })],
      }),
    )
    const pro = r.grupos.find((g) => g.plano === "pro")!
    expect(pro.situacao).toBe("parado")
    expect(pro.apertado).toBe(false)
    expect(pro.reativar).toBe(0)
    expect(pro.comprar).toBeNull()
  })

  it("R2: grupo só com conta pausada e semanas irregulares: irregular, nunca 'sem uso'", () => {
    const r = montarConselho(
      entrada({
        ciclos: [
          ...semanas("c1", [30, 30, 30, 30]),
          ciclo("c2", 29, 100, { corte: "inicio", inicio: antes(35) }),
          ...[1, 8, 15, 22].map((d) => ciclo("c2", d, 40, { ruido: 500 })),
        ],
        contas: [conta("c1"), conta("c2", { plano: "pro", pausada: true })],
      }),
    )
    const pro = r.grupos.find((g) => g.plano === "pro")!
    expect(pro.situacao).toBe("irregular")
  })

  it("R3: conta nova com a virada 5 dias depois da primeira leitura, no 10º dia: faltam 9", () => {
    const g = unico(
      entrada({
        ciclos: [
          ciclo("c1", 5, 30, { corte: "inicio", inicio: antes(10) }),
          ciclo("c1", 0, 20, { inicio: antes(5), aberto: true }),
        ],
        contas: [conta("c1")],
      }),
    )
    expect(g.situacao).toBe("pouca_leitura")
    expect(g.faltamDias).toBe(9)
  })

  it("R3: conta nova no 15º dia com 1 semana boa: pouca leitura (faltam 4), nunca irregular", () => {
    const g = unico(
      entrada({
        ciclos: [
          ciclo("c1", 10, 30, { corte: "inicio", inicio: antes(15) }),
          ciclo("c1", 3, 40, { inicio: antes(10) }),
          ciclo("c1", 0, 20, { inicio: antes(3), aberto: true }),
        ],
        contas: [conta("c1")],
      }),
    )
    expect(g.semanasValidas).toBe(1)
    expect(g.situacao).toBe("pouca_leitura")
    expect(g.faltamDias).toBe(4)
  })

  it("R3: conta nova sem virada ainda, 3 dias de leitura: faltam 18 (o pior caso)", () => {
    const g = unico(
      entrada({
        ciclos: [ciclo("c1", 0, 20, { corte: "inicio", inicio: antes(3), aberto: true })],
        contas: [conta("c1")],
      }),
    )
    expect(g.situacao).toBe("pouca_leitura")
    expect(g.faltamDias).toBe(18)
  })

  it("R3: instalação antiga com semanas sem leitura (agente desligado): pouca leitura, nunca irregular", () => {
    const g = unico(
      entrada({
        // só a semana mais antiga e a aberta: a primeira virada foi há 28,5 dias, as 3 semanas seguintes sem leitura
        ciclos: semanas("c1", [30, 30, 30, 30]).filter((c) => c.fim === antes(22) || c.aberto || c.corte === "inicio"),
        contas: [conta("c1")],
      }),
    )
    expect(g.semanasValidas).toBe(1)
    expect(g.situacao).toBe("pouca_leitura")
    // falta 1 semana boa: uma semana inteira
    expect(g.faltamDias).toBe(7)
  })
})
