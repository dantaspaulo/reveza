// O provedor das contas (v3, migração 0056): o mesmo e-mail no Claude e no agy, cada computador com uma atribuição
// de cada provedor, e a folga da visão geral contada só nas contas do Claude.
import { describe, expect, it } from "vitest"

import { atribuicaoDe, computadorQueUsa, faixasDeAlerta, provedorDaConta } from "./derivados"
import type { Computador, Conta, Instantaneo } from "./tipos"

const AGORA = new Date("2026-11-30T12:00:00.000Z")
const daqui = (h: number) => new Date(AGORA.getTime() + h * 3_600_000).toISOString()

const conta = (id: string, extra: Partial<Conta> = {}): Conta =>
  ({
    id,
    email: `${id}@exemplo.com`,
    organizacao: null,
    plano: null,
    nivel: null,
    cor: 0,
    prioridade: 100,
    reserva: false,
    pausada: false,
    agenda: [],
    tetoSemana: null,
    modelo: null,
    precisaLogin: false,
    saiEm: null,
    criadaEm: daqui(-500),
    janelas: [],
    lidoEm: daqui(0),
    fonte: "api",
    loginExpiraEm: null,
    posse: null,
    semModelo: [],
    ...extra,
  }) as Conta

const pc = (id: string, claude: string | null, agy: string | null): Computador =>
  ({
    id,
    nome: `PC ${id}`,
    sistema: "linux",
    versao: "0.23.0",
    vistoEm: daqui(0),
    revogado: false,
    criadoEm: daqui(-500),
    diagnostico: null,
    atribuicao: claude ? { contaId: claude, motivo: "limiar", decididoEm: daqui(-1) } : null,
    atribuicaoAgy: agy ? { contaId: agy, motivo: "limiar", decididoEm: daqui(-1) } : null,
    contaPreferidaId: null,
    enxugar: false,
    nomeDoPainel: false,
  }) as Computador

describe("provedorDaConta", () => {
  it("sem o campo (nuvem de antes da v3) é do Claude; com o campo, é o que a nuvem disse", () => {
    expect(provedorDaConta(conta("a"))).toBe("claude")
    expect(provedorDaConta(conta("a", { provedor: null }))).toBe("claude")
    expect(provedorDaConta(conta("a", { provedor: "claude" }))).toBe("claude")
    expect(provedorDaConta(conta("a", { provedor: "agy" }))).toBe("agy")
  })
})

describe("atribuicaoDe e computadorQueUsa", () => {
  it("cada provedor lê a sua atribuição; o computador que usa a conta é o do provedor dela", () => {
    const a = pc("a", "claude-1", "agy-1")
    const b = pc("b", "claude-2", null)
    expect(atribuicaoDe(a, "claude")?.contaId).toBe("claude-1")
    expect(atribuicaoDe(a, "agy")?.contaId).toBe("agy-1")
    expect(atribuicaoDe(b, "agy")).toBe(null)
    const estado = { computadores: [a, b] }
    expect(computadorQueUsa(estado, conta("agy-1", { provedor: "agy" }))?.id).toBe("a")
    expect(computadorQueUsa(estado, conta("claude-2"))?.id).toBe("b")
    // a conta do agy com o mesmo id da do Claude noutro computador não se confunde: quem manda é o provedor
    expect(computadorQueUsa(estado, conta("claude-1", { provedor: "agy" }))).toBe(undefined)
  })

  it("computador sem o campo da v3 (atribuicaoAgy ausente) não tem atribuição do agy", () => {
    const antigo = pc("a", "claude-1", null)
    delete (antigo as Partial<Computador>).atribuicaoAgy
    expect(atribuicaoDe(antigo, "agy")).toBe(null)
  })
})

describe("a folga da visão geral é só das contas do Claude (v3)", () => {
  const cheia = (id: string, provedor?: Conta["provedor"]) =>
    conta(id, {
      provedor,
      janelas: [{ tipo: "five_hour", pct: 97, resetEm: daqui(3) }],
    })
  const livre = (id: string, provedor?: Conta["provedor"]) =>
    conta(id, {
      provedor,
      janelas: [{ tipo: "five_hour", pct: 10, resetEm: daqui(3) }],
    })
  const e = (contas: Conta[]) =>
    ({
      contas,
      computadores: [],
      config: { aviso: 85, troca: 90, auto: true, modo: "limiar", criticas: false },
    }) as unknown as Instantaneo

  it("conta do agy com folga não apaga o aviso de folga acabando das do Claude", () => {
    const tipos = faixasDeAlerta(e([cheia("c1"), cheia("c2"), livre("g1", "agy")]), AGORA).map((x) => x.tipo)
    expect(tipos).toContain("sem_folga")
  })

  it("e a conta do agy cheia não entra na conta da próxima que libera, nem liberando antes", () => {
    const agyCedo = conta("g1", {
      provedor: "agy",
      janelas: [{ tipo: "five_hour", pct: 97, resetEm: daqui(1) }],
    })
    const faixas = faixasDeAlerta(e([livre("c1"), cheia("c2"), agyCedo]), AGORA)
    const f = faixas.find((x) => x.tipo === "folga_acabando")
    expect(f?.proximaId).toBe("c2")
  })
})
