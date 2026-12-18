import { describe, expect, it } from "vitest"

import type { LinhaUso } from "@/dados/tipos"
import { comProvedor, grupoDa, porProvedor, provedorDa, ranking, soClaude, totais } from "./uso"

// 0.30.0: o uso soma o Claude, a OpenAI e o Gemini. A linha de antes (sem provedor) é do Claude.
const linha = (provedor: string | undefined, usd: number, extra: Partial<LinhaUso> = {}): LinhaUso => ({
  hora: "2026-12-17T10:00:00-03:00",
  contaId: provedor === undefined || provedor === "claude" ? "c1" : null,
  computadorId: "pc",
  projeto: "loja",
  pasta: "",
  modelo: "m",
  respostas: 1,
  entrada: 10,
  saida: 20,
  cacheEscrita: 0,
  cacheLeitura: 70,
  usd,
  agentes: 0,
  ...(provedor === undefined ? {} : { provedor }),
  ...extra,
})

const linhas = [linha(undefined, 1), linha("claude", 2), linha("openai", 4), linha("gemini", 8), linha("gemini", 16)]

describe("uso por provedor", () => {
  it("linha sem provedor é do Claude", () => {
    expect(provedorDa(linhas[0])).toBe("claude")
    expect(provedorDa(linhas[2])).toBe("openai")
  })

  it("o filtro separa cada provedor; 'todos' devolve a mesma lista", () => {
    expect(comProvedor(linhas, "todos")).toBe(linhas)
    expect(totais(comProvedor(linhas, "claude")).usd).toBe(3)
    expect(totais(comProvedor(linhas, "openai")).usd).toBe(4)
    expect(totais(comProvedor(linhas, "gemini")).usd).toBe(24)
    expect(soClaude(linhas)).toHaveLength(2)
  })

  it("o total soma todos os provedores", () => {
    expect(totais(linhas).usd).toBe(31)
    expect(totais(linhas).tokens).toBe(500)
  })

  it("os números por provedor: Claude, OpenAI e Gemini sempre (zerados quando não há), na ordem, com a fatia", () => {
    const r = porProvedor(linhas)
    expect(r.map((x) => x.provedor)).toEqual(["claude", "openai", "gemini"])
    expect(r.map((x) => x.totais.usd)).toEqual([3, 4, 24])
    expect(r.map((x) => Math.round(x.fatiaTokens * 100))).toEqual([40, 20, 40])
    expect(porProvedor([linha(undefined, 1)]).map((x) => [x.provedor, x.totais.respostas])).toEqual([
      ["claude", 1],
      ["openai", 0],
      ["gemini", 0],
    ])
    // provedor novo que a nuvem mandar entra depois dos conhecidos
    expect(porProvedor([linha("xai", 1)]).map((x) => x.provedor)).toEqual(["claude", "openai", "gemini", "xai"])
  })

  it("no ranking, a linha sem conta de outro provedor fica no grupo do provedor, não no 'sem conta' do Claude", () => {
    expect(grupoDa(linha("openai", 1), "conta")).toBe("provedor:openai")
    expect(grupoDa(linha("claude", 1, { contaId: null }), "conta")).toBe("sem_conta")
    expect(grupoDa(linha("gemini", 1), "provedor")).toBe("gemini")
    expect(ranking(linhas, "provedor", "usd").map((i) => i.grupo)).toEqual(["gemini", "openai", "claude"])
  })
})
