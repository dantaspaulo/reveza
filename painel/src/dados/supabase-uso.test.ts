import { beforeEach, describe, expect, it, vi } from "vitest"

// 0.30.0: o uso do período vem numa chamada só (painel_uso, nuvem 0074), com o provedor de cada linha. A nuvem de antes
// (sem a função) segue pela leitura da tabela em páginas, agora com uma ordem que não repete nem pula linha.
const chamada = vi.hoisted(() => vi.fn())
const tabela = vi.hoisted(() => vi.fn())
vi.mock("./cliente", () => ({
  supabase: () => ({ rpc: chamada, from: tabela }),
  urlSupabase: () => "https://exemplo.invalid",
}))

import { FonteSupabase, lerPainelUso } from "./supabase"

const COLUNAS = [
  "hora",
  "conta_id",
  "computador_id",
  "projeto",
  "pasta",
  "modelo",
  "respostas",
  "entrada",
  "saida",
  "cache_escrita",
  "cache_leitura",
  "usd",
  "agentes",
  "provedor",
]
const H = "2026-12-17T10:00:00+00:00"
const linhaClaude = [H, "c1", "pc1", "reveza", "~/Code/reveza", "claude-opus-5-5", 3, 10, 20, 30, 40, 1.5, 2, "claude"]
const linhaOpenai = [H, null, "pc1", "reveza", "~/Code/reveza", "gpt-6.2-sol", 4, 100, 200, 0, 400, "0.0123", 0, "openai"]

const INTERVALO = { de: new Date("2026-12-01T00:00:00Z"), ate: new Date("2026-12-18T00:00:00Z") }

describe("lerPainelUso", () => {
  it("lê as linhas pela ordem das colunas, com o provedor", () => {
    const lidas = lerPainelUso({ versao: 1, colunas: COLUNAS, linhas: [linhaClaude, linhaOpenai] })
    expect(lidas).toEqual([
      {
        hora: H,
        contaId: "c1",
        computadorId: "pc1",
        projeto: "reveza",
        pasta: "~/Code/reveza",
        modelo: "claude-opus-5-5",
        respostas: 3,
        entrada: 10,
        saida: 20,
        cacheEscrita: 30,
        cacheLeitura: 40,
        usd: 1.5,
        agentes: 2,
        provedor: "claude",
      },
      {
        hora: H,
        contaId: null,
        computadorId: "pc1",
        projeto: "reveza",
        pasta: "~/Code/reveza",
        modelo: "gpt-6.2-sol",
        respostas: 4,
        entrada: 100,
        saida: 200,
        cacheEscrita: 0,
        cacheLeitura: 400,
        usd: 0.0123,
        agentes: 0,
        provedor: "openai",
      },
    ])
  })

  it("colunas em outra ordem (nuvem mais nova) continuam certas; coluna a mais é ignorada", () => {
    const colunas = ["provedor", "extra", ...COLUNAS.filter((c) => c !== "provedor")]
    const linha = ["gemini", "x", ...linhaOpenai.slice(0, 13)]
    expect(lerPainelUso({ versao: 1, colunas, linhas: [linha] })?.[0]).toMatchObject({ provedor: "gemini", modelo: "gpt-6.2-sol", usd: 0.0123 })
  })

  it("resposta fora do formato: null (o painel mostra erro, não números errados)", () => {
    expect(lerPainelUso(null)).toBeNull()
    expect(lerPainelUso({ versao: 2, colunas: COLUNAS, linhas: [] })).toBeNull()
    expect(lerPainelUso({ versao: 1, colunas: COLUNAS.slice(1), linhas: [] })).toBeNull()
    expect(lerPainelUso({ versao: 1, colunas: COLUNAS, linhas: [{}] })).toBeNull()
    expect(lerPainelUso({ versao: 1, colunas: COLUNAS, linhas: [] })).toEqual([])
  })
})

describe("FonteSupabase.uso (0.30.0)", () => {
  beforeEach(() => {
    chamada.mockReset()
    tabela.mockReset()
  })

  it("lê o período numa chamada só, sem ler a tabela", async () => {
    chamada.mockResolvedValue({ data: { versao: 1, colunas: COLUNAS, linhas: [linhaClaude, linhaOpenai] }, error: null })
    const lidas = await new FonteSupabase().uso(INTERVALO)
    expect(chamada).toHaveBeenCalledWith("painel_uso", { p_de: INTERVALO.de.toISOString(), p_ate: INTERVALO.ate.toISOString() })
    expect(tabela).not.toHaveBeenCalled()
    expect(lidas.map((l) => l.provedor)).toEqual(["claude", "openai"])
  })

  it("falha da chamada (prazo estourado) vira erro, sem cair na leitura antiga", async () => {
    chamada.mockResolvedValue({ data: null, error: { message: "canceling statement due to statement timeout", code: "57014" } })
    await expect(new FonteSupabase().uso(INTERVALO)).rejects.toThrow(/statement timeout/)
    expect(tabela).not.toHaveBeenCalled()
  })

  it("resposta inválida vira erro", async () => {
    chamada.mockResolvedValue({ data: { versao: 9 }, error: null })
    await expect(new FonteSupabase().uso(INTERVALO)).rejects.toThrow()
  })

  it("nuvem de antes (sem a função): lê a tabela em páginas, ordenada pela chave inteira, tudo como Claude", async () => {
    chamada.mockResolvedValue({ data: null, error: { message: "Could not find the function public.painel_uso", code: "PGRST202" } })
    const ordens: string[] = []
    const linha = { hora: H, conta_id: "c1", computador_id: "pc1", projeto: "p", pasta: "", modelo: "m", respostas: 1, entrada: 1, saida: 1, cache_escrita: 0, cache_leitura: 0, usd: 0.1, agentes: 0 }
    const paginas = [Array.from({ length: 1000 }, () => linha), [linha]]
    tabela.mockImplementation(() => {
      const q: Record<string, unknown> = {
        select: () => q,
        gte: () => q,
        lt: () => q,
        order: (coluna: string) => {
          ordens.push(coluna)
          return q
        },
        range: (a: number) => ({
          then: (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) =>
            Promise.resolve({ data: paginas[a / 1000] ?? [], error: null }).then(ok, falha),
        }),
      }
      return q
    })
    const lidas = await new FonteSupabase().uso(INTERVALO)
    expect(lidas).toHaveLength(1001)
    expect(lidas.every((l) => l.provedor === "claude")).toBe(true)
    expect(ordens.slice(0, 6)).toEqual(["hora", "computador_id", "conta_id", "projeto", "pasta", "modelo"])
  })
})
