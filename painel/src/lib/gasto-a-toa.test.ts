// 0.24.0 (item 7): o detector de gasto à toa. Só aponta sinais nos números das sessões; nada aqui muda o que o Reveza
// decide. Os casos G1 a G15 são o mapa de falhas do desenho.
import { describe, expect, it } from "vitest"

import type { SessaoUso } from "@/dados/tipos"
import { gastoAToa } from "./gasto-a-toa"

const AGORA = new Date("2026-11-30T15:00:00Z")
const MIN = 60_000
const DIA = 86_400_000
let seq = 0

function sessao(p: Partial<SessaoUso> & { minutos?: number; inicioMs?: number } = {}): SessaoUso {
  const inicio = new Date(p.inicioMs ?? AGORA.getTime() - 2 * DIA)
  const minutos = p.minutos ?? 5
  seq += 1
  return {
    id: p.id ?? `s${String(seq).padStart(4, "0")}`,
    computadorId: "pc1",
    projeto: p.projeto ?? "rotina",
    pasta: p.pasta ?? "",
    inicio: inicio.toISOString(),
    fim: p.fim === null ? null : (p.fim ?? new Date(inicio.getTime() + minutos * MIN).toISOString()),
    respostas: p.respostas ?? 10,
    tokens: p.tokens ?? 1_000_000,
    usd: p.usd ?? 1,
    agentes: 0,
    contas: [],
    modelos: [],
    paradaNoLimite: false,
  }
}

/** n sessões espalhadas por `dias` dias (às 12h UTC de cada dia, de hora em hora). */
function rotina(n: number, dias: number, extra: Partial<SessaoUso> & { minutos?: number } = {}): SessaoUso[] {
  return Array.from({ length: n }, (_, i) =>
    sessao({ ...extra, inicioMs: AGORA.getTime() - (1 + (i % dias)) * DIA + Math.floor(i / dias) * 60 * MIN })
  )
}

describe("gastoAToa: rotina que roda muitas vezes", () => {
  it("G1: 24 sessões curtas em 4 dias no mesmo projeto viram uma rotina, com os números", () => {
    const r = gastoAToa({ sessoes: rotina(24, 4), agora: AGORA })
    expect(r.rotinas).toHaveLength(1)
    expect(r.rotinas[0]).toMatchObject({ projeto: "rotina", sessoes: 24, dias: 4, porDia: 6, medianaMin: 5, usd: 24 })
    expect(r.totalRotinas).toBe(1)
    expect(r.usd).toBe(24)
    expect(r.fatia).toBe(1)
  })

  it("G2: sessões longas (mediana acima de 15 min) não são rotina", () => {
    expect(gastoAToa({ sessoes: rotina(24, 4, { minutos: 60 }), agora: AGORA }).rotinas).toHaveLength(0)
  })

  it("G3: em só 2 dias, ou com menos de 4 por dia, ou com menos de 20 sessões, não é rotina", () => {
    expect(gastoAToa({ sessoes: rotina(24, 2), agora: AGORA }).rotinas).toHaveLength(0)
    expect(gastoAToa({ sessoes: rotina(21, 7), agora: AGORA }).rotinas).toHaveLength(0)
    expect(gastoAToa({ sessoes: rotina(19, 3), agora: AGORA }).rotinas).toHaveLength(0)
  })

  it("G4: sessões sem pasta e sem projeto não se juntam numa rotina", () => {
    expect(gastoAToa({ sessoes: rotina(24, 4, { projeto: "", pasta: "" }), agora: AGORA }).rotinas).toHaveLength(0)
  })

  it("G5: a pasta separa projetos de mesmo nome; sem pasta, vale o nome do projeto", () => {
    const a = rotina(12, 3, { pasta: "/trabalho/a/app", projeto: "app" })
    const b = rotina(12, 3, { pasta: "/trabalho/b/app", projeto: "app" })
    expect(gastoAToa({ sessoes: [...a, ...b], agora: AGORA }).rotinas).toHaveLength(0)
    const c = rotina(24, 3, { pasta: "/trabalho/a/app", projeto: "app" })
    const r = gastoAToa({ sessoes: c, agora: AGORA })
    expect(r.rotinas).toHaveLength(1)
    expect(r.rotinas[0].chave).toBe("/trabalho/a/app")
    expect(r.rotinas[0].projeto).toBe("app")
  })

  it("G13: sessão ainda aberta conta a duração até agora", () => {
    const abertas = rotina(24, 4).map((s) => ({ ...s, fim: null }))
    // começaram há 1 dia ou mais: abertas, duram horas, então não é rotina curta
    expect(gastoAToa({ sessoes: abertas, agora: AGORA }).rotinas).toHaveLength(0)
  })

  it("G15: rotina barata (menos de US$ 5 somados) não aparece", () => {
    expect(gastoAToa({ sessoes: rotina(40, 4, { usd: 0.1 }), agora: AGORA }).rotinas).toHaveLength(0)
  })
})

describe("gastoAToa: sessões para conferir", () => {
  it("G6: conversa que relê demais (50+ respostas, 300 mil tokens por resposta, US$ 5+)", () => {
    const s = sessao({ projeto: "longo", respostas: 100, tokens: 40_000_000, usd: 30, minutos: 300 })
    const r = gastoAToa({ sessoes: [s], agora: AGORA })
    expect(r.sessoes).toHaveLength(1)
    expect(r.sessoes[0]).toMatchObject({ motivos: ["rele"], tokensPorResposta: 400_000, vezesMediana: null })
    expect(r.sessoes[0].sessao.id).toBe(s.id)
    expect(r.usd).toBe(30)
  })

  it("G7: com menos de 50 respostas, ou com 0 respostas, não aponta e não dá NaN", () => {
    const poucas = sessao({ respostas: 40, tokens: 40_000_000, usd: 30 })
    const zero = sessao({ respostas: 0, tokens: 0, usd: 30 })
    const r = gastoAToa({ sessoes: [poucas, zero], agora: AGORA })
    expect(r.sessoes).toHaveLength(0)
    expect(Number.isNaN(r.fatia)).toBe(false)
  })

  it("G8: sessão 5 vezes acima da mediana do projeto (e US$ 20 ou mais) fica fora do padrão", () => {
    const normais = Array.from({ length: 6 }, () => sessao({ projeto: "app", usd: 4, minutos: 60 }))
    const cara = sessao({ projeto: "app", usd: 60, minutos: 60 })
    const r = gastoAToa({ sessoes: [...normais, cara], agora: AGORA })
    expect(r.sessoes).toHaveLength(1)
    expect(r.sessoes[0].sessao.id).toBe(cara.id)
    expect(r.sessoes[0].motivos).toEqual(["foraDoPadrao"])
    expect(r.sessoes[0].vezesMediana).toBe(15)
  })

  it("G9: projeto com menos de 5 sessões, ou sessão abaixo de US$ 20, não fica fora do padrão", () => {
    const poucas = [sessao({ projeto: "x", usd: 1 }), sessao({ projeto: "x", usd: 1 }), sessao({ projeto: "x", usd: 90 })]
    expect(gastoAToa({ sessoes: poucas, agora: AGORA }).sessoes).toHaveLength(0)
    const baratas = Array.from({ length: 6 }, () => sessao({ projeto: "y", usd: 1, minutos: 60 }))
    const r = gastoAToa({ sessoes: [...baratas, sessao({ projeto: "y", usd: 10, minutos: 60 })], agora: AGORA })
    expect(r.sessoes).toHaveLength(0)
  })

  it("G10: os dois motivos ficam num item só, e cada sessão conta uma vez no total", () => {
    const normais = Array.from({ length: 6 }, () => sessao({ projeto: "app", usd: 4, minutos: 60 }))
    const dupla = sessao({ projeto: "app", usd: 80, respostas: 100, tokens: 40_000_000, minutos: 60 })
    const r = gastoAToa({ sessoes: [...normais, dupla], agora: AGORA })
    expect(r.sessoes).toHaveLength(1)
    expect(r.sessoes[0].motivos).toEqual(["rele", "foraDoPadrao"])
    expect(r.usd).toBe(80)
    // sessão de uma rotina que também relê demais: entra nas duas listas e conta uma vez
    const rot = rotina(24, 4, { usd: 1 })
    rot[0] = { ...rot[0], usd: 10, respostas: 60, tokens: 60 * 350_000 }
    const r2 = gastoAToa({ sessoes: rot, agora: AGORA })
    expect(r2.rotinas).toHaveLength(1)
    expect(r2.sessoes.map((x) => x.sessao.id)).toContain(rot[0].id)
    expect(r2.usd).toBe(33)
  })

  it("G7b: relê demais, mas abaixo de US$ 5, não aponta", () => {
    const barata = sessao({ respostas: 100, tokens: 40_000_000, usd: 4 })
    expect(gastoAToa({ sessoes: [barata], agora: AGORA }).sessoes).toHaveLength(0)
  })

  it("G9b: 4 vezes a mediana, mesmo acima de US$ 20, não fica fora do padrão", () => {
    const normais = Array.from({ length: 6 }, () => sessao({ projeto: "z", usd: 6, minutos: 60 }))
    const r = gastoAToa({ sessoes: [...normais, sessao({ projeto: "z", usd: 24, minutos: 60 })], agora: AGORA })
    expect(r.sessoes).toHaveLength(0)
  })

  it("G11b: 6 rotinas mostram 5, e o total conta as 6", () => {
    const todas = Array.from({ length: 6 }, (_, i) => rotina(24, 4, { projeto: `rot${i}`, usd: 1 + i / 10 })).flat()
    const r = gastoAToa({ sessoes: todas, agora: AGORA })
    expect(r.rotinas).toHaveLength(5)
    expect(r.totalRotinas).toBe(6)
    expect(r.rotinas[0].projeto).toBe("rot5")
  })

  it("G11: 5 itens por lista, por custo e depois id; o total conta todos", () => {
    const caras = Array.from({ length: 7 }, (_, i) =>
      sessao({ id: `r${i}`, projeto: `p${i}`, respostas: 100, tokens: 40_000_000, usd: i === 6 ? 30 : 10 })
    ).reverse()
    const r = gastoAToa({ sessoes: caras, agora: AGORA })
    expect(r.sessoes).toHaveLength(5)
    expect(r.totalSessoes).toBe(7)
    expect(r.sessoes.map((x) => x.sessao.id)).toEqual(["r6", "r0", "r1", "r2", "r3"])
    expect(r.usd).toBe(90)
  })
})

describe("gastoAToa: bordas", () => {
  it("G12: sem sessões, nada para conferir e sem NaN", () => {
    expect(gastoAToa({ sessoes: [], agora: AGORA })).toEqual({
      rotinas: [],
      totalRotinas: 0,
      sessoes: [],
      totalSessoes: 0,
      usd: 0,
      fatia: 0,
    })
  })

  it("G14: usd inválido vale 0", () => {
    const ruins = rotina(24, 4).map((s, i) => (i === 0 ? { ...s, usd: Number.NaN } : s))
    const r = gastoAToa({ sessoes: ruins, agora: AGORA })
    expect(r.rotinas[0].usd).toBe(23)
    expect(Number.isFinite(r.fatia)).toBe(true)
  })

  it("a fatia é o que conferir sobre o custo de todas as sessões", () => {
    const outras = [sessao({ projeto: "", usd: 76, minutos: 60 })]
    const r = gastoAToa({ sessoes: [...rotina(24, 4), ...outras], agora: AGORA })
    expect(r.usd).toBe(24)
    expect(r.fatia).toBeCloseTo(0.24)
  })
})
