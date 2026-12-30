// O relógio dos dados e a situação do cabeçalho: a aba que o navegador pausou (economia de memória) volta com a leitura
// velha, e o painel não pode transformar a cegueira dele em computador "parado".
import { describe, expect, it } from "vitest"

import { FonteDemo } from "./demo"
import {
  nomeDoModelo,
  cheia,
  FOLGA_DO_RELOGIO_MS,
  LEITURA_VELHA_MS,
  PARADO_MS,
  estadoComputador,
  faixasDeAlerta,
  ligadoAteMs,
  podeReceberPedido,
  relogioDosDados,
  situacaoDoPainel,
} from "./derivados"
import type { Computador } from "./tipos"

const LIDO = new Date("2026-10-15T10:00:00Z")
const depois = (ms: number) => new Date(LIDO.getTime() + ms)

function pc(vistoHaMs: number | null, extra: Partial<Computador> = {}): Computador {
  return {
    id: "pc-1",
    nome: "Computador",
    sistema: "linux",
    versao: "0.6.2",
    vistoEm: vistoHaMs === null ? null : new Date(LIDO.getTime() - vistoHaMs).toISOString(),
    revogado: false,
    criadoEm: "2026-10-01T00:00:00Z",
    diagnostico: null,
    atribuicao: null,
    contaPreferidaId: null,
    enxugar: false,
    nomeDoPainel: false,
    ...extra,
  }
}

describe("relogioDosDados", () => {
  it("sem leitura, é a hora de agora", () => {
    expect(relogioDosDados(depois(600_000), null)).toEqual(depois(600_000))
    expect(relogioDosDados(depois(600_000), undefined)).toEqual(depois(600_000))
  })

  it("dentro da folga, é a hora de agora; além dela, para na leitura mais a folga", () => {
    expect(relogioDosDados(depois(5_000), LIDO)).toEqual(depois(5_000))
    expect(relogioDosDados(depois(FOLGA_DO_RELOGIO_MS), LIDO)).toEqual(depois(FOLGA_DO_RELOGIO_MS))
    expect(relogioDosDados(depois(10 * 60_000), LIDO)).toEqual(depois(FOLGA_DO_RELOGIO_MS))
  })

  it("a leitura velha passa da releitura de 30 s", () => {
    expect(LEITURA_VELHA_MS).toBeGreaterThan(30_000)
  })
})

describe("o limite do ligado acompanha o ritmo da busca (0.34.2)", () => {
  it("em qualquer ritmo que o agente aceita (2 a 60 s), quem está em dia aparece ligado até a leitura seguinte", () => {
    for (let s = 2; s <= 60; s++) {
      // o pior caso em dia: buscou logo antes do ritmo vencer, com 1 s da própria busca, e o relógio andou a folga toda
      const visto = (s + 1) * 1000
      expect(estadoComputador(pc(visto), depois(60_000), LIDO, s), `ritmo de ${s} s`).toBe("online")
      expect(ligadoAteMs(s)).toBeLessThan(PARADO_MS)
    }
  })

  it("o caso de 30/12/2026: ritmo de 30 s, sinal de 31 s na leitura, e o painel dizia que não havia nenhum ligado", () => {
    expect(estadoComputador(pc(31_000), depois(20_000), LIDO, 30)).toBe("online")
    expect(estadoComputador(pc(31_000), depois(20_000), LIDO, 5)).toBe("atrasado")
  })

  it("ritmo de 5 s: os 30 s de sempre; nos outros, o ritmo mais 25 s", () => {
    expect([2, 5, 10, 15, 30, 60].map(ligadoAteMs)).toEqual([30_000, 30_000, 35_000, 40_000, 55_000, 85_000])
    expect(estadoComputador(pc(30_000), LIDO, LIDO, 5)).toBe("online")
    expect(estadoComputador(pc(30_001), LIDO, LIDO, 5)).toBe("atrasado")
    expect(estadoComputador(pc(55_000), LIDO, LIDO, 30)).toBe("online")
    expect(estadoComputador(pc(55_001), LIDO, LIDO, 30)).toBe("atrasado")
  })

  it("parado continua em 2 minutos, como na nuvem, em qualquer ritmo", () => {
    for (const s of [5, 30, 60]) {
      expect(estadoComputador(pc(120_000), LIDO, LIDO, s)).toBe("atrasado")
      expect(estadoComputador(pc(120_001), LIDO, LIDO, s)).toBe("parado")
    }
  })

  it("ritmo fora da régua do agente não estica nem encolhe o limite além dela; sem ritmo, o de fábrica", () => {
    expect(ligadoAteMs(3600)).toBe(ligadoAteMs(60))
    expect(ligadoAteMs(0)).toBe(30_000)
    expect(ligadoAteMs(-10)).toBe(30_000)
    for (const torto of [NaN, Infinity, undefined, null, "30"]) expect(ligadoAteMs(torto as unknown as number)).toBe(30_000)
  })

  it("dá para mandar um pedido ao ligado e ao atrasado; ao parado e ao revogado, não", () => {
    expect((["online", "atrasado", "parado", "revogado"] as const).map(podeReceberPedido)).toEqual([true, true, false, false])
  })
})

describe("estadoComputador com a hora da leitura", () => {
  it("a aba volta 10 min depois com a leitura velha: quem estava em dia segue online, não vira parado", () => {
    const agora = depois(10 * 60_000)
    expect(estadoComputador(pc(3_000), agora, null, 5)).toBe("parado")
    expect(estadoComputador(pc(3_000), agora, LIDO, 5)).toBe("online")
  })

  it("quem já estava parado na leitura continua parado, e o atrasado continua atrasado", () => {
    const agora = depois(10 * 60_000)
    expect(estadoComputador(pc(5 * 60_000), agora, LIDO, 5)).toBe("parado")
    expect(estadoComputador(pc(60_000), agora, LIDO, 5)).toBe("atrasado")
    expect(estadoComputador(pc(null), agora, LIDO, 5)).toBe("parado")
    expect(estadoComputador(pc(3_000, { revogado: true }), agora, LIDO, 5)).toBe("revogado")
  })

  it("com a leitura em dia, nada muda: o computador que parou de responder passa a parado", () => {
    // a leitura nova traz o mesmo visto_em; o relógio anda junto com a leitura
    const lido = depois(3 * 60_000)
    expect(estadoComputador(pc(3_000), depois(3 * 60_000 + 5_000), lido, 5)).toBe("parado")
    expect(estadoComputador(pc(3_000), depois(10_000), depois(5_000), 5)).toBe("online")
  })
})

describe("faixasDeAlerta com a hora da leitura", () => {
  it("a aba pausada não acende 'computador parado' para quem estava em dia na última leitura", async () => {
    const f = new FonteDemo({ agora: () => LIDO, atrasoMs: 0, relogio: false })
    const e = await f.carregar()
    const tarde = depois(15 * 60_000)
    const parados = (lido?: Date) => faixasDeAlerta(e, tarde, lido).filter((x) => x.tipo === "computador_parado")
    expect(parados().length).toBeGreaterThan(0)
    expect(parados(LIDO)).toEqual([])
  })

  it("a faixa só acende depois de 2 minutos sem sinal, com o ritmo de 30 s também", async () => {
    const f = new FonteDemo({ agora: () => LIDO, atrasoMs: 0, relogio: false })
    const base = await f.carregar()
    const com = (haMs: number) => ({
      ...base,
      config: { ...base.config, intervaloS: 30 },
      computadores: base.computadores.map((c) => ({ ...c, vistoEm: new Date(LIDO.getTime() - haMs).toISOString() })),
    })
    const parados = (haMs: number) => faixasDeAlerta(com(haMs), LIDO, LIDO).filter((x) => x.tipo === "computador_parado").length
    expect(parados(90_000)).toBe(0)
    expect(parados(121_000)).toBeGreaterThan(0)
  })
})

describe("situacaoDoPainel", () => {
  const base = { online: true, erro: null, atualizadoEm: LIDO }

  it("leitura recente e sem erro: ao vivo", () => {
    expect(situacaoDoPainel({ ...base, agora: depois(5_000) })).toBe("ao_vivo")
    expect(situacaoDoPainel({ ...base, agora: depois(LEITURA_VELHA_MS) })).toBe("ao_vivo")
  })

  it("leitura velha (aba pausada) ou erro na última leitura: reconectando", () => {
    expect(situacaoDoPainel({ ...base, agora: depois(LEITURA_VELHA_MS + 1) })).toBe("reconectando")
    expect(situacaoDoPainel({ ...base, erro: new Error("falhou"), agora: depois(1_000) })).toBe("reconectando")
  })

  it("sem rede vem antes de tudo", () => {
    expect(situacaoDoPainel({ ...base, online: false, agora: depois(1_000) })).toBe("sem_rede")
    expect(situacaoDoPainel({ ...base, online: false, erro: new Error("x"), agora: depois(10 * 60_000) })).toBe("sem_rede")
  })
})

describe("a semana de um modelo e o nome do modelo", () => {
  it("a semana do Fable não entra no quanto a conta está cheia (como na nuvem)", () => {
    const agora = new Date("2026-10-22T21:00:00Z")
    const conta = {
      janelas: [
        { tipo: "five_hour", pct: 12, resetEm: null },
        { tipo: "seven_day_fable", pct: 99, resetEm: null },
      ],
    } as unknown as Parameters<typeof cheia>[0]
    expect(cheia(conta, agora)).toBe(12)
  })

  it("claude-fable-5-1 vira Fable 5.1; o que não segue o formato fica como veio", () => {
    expect(nomeDoModelo("claude-fable-5-1")).toBe("Fable 5.1")
    expect(nomeDoModelo("claude-opus-5-5")).toBe("Opus 5.5")
    expect(nomeDoModelo("claude-opus-4")).toBe("Opus 4")
    expect(nomeDoModelo("Fable 5.1")).toBe("Fable 5.1")
  })
})
