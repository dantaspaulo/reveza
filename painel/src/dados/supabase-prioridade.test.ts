import { beforeEach, describe, expect, it, vi } from "vitest"

// 0.22.4 (parte D): o painel lê a prioridade dos projetos (0052), sabe se a nuvem já a tem e grava por painel_prioridade
const chamada = vi.hoisted(() => vi.fn())
const tabela = vi.hoisted(() => vi.fn())
vi.mock("./cliente", () => ({
  supabase: () => ({ rpc: chamada, from: tabela }),
  urlSupabase: () => "https://exemplo.invalid",
}))

import { ErroPainel } from "./fonte"
import { CHAVES_CONFIG, CONFIG_PADRAO, codigoDoErro, FonteSupabase } from "./supabase"

type Resposta = { data: unknown[] | null; error: { message: string; code?: string } | null }

/** Uma consulta do supabase-js de mentira. A resposta sai pela tabela e pelas colunas pedidas ("tabela|colunas"). */
function tabelas(respostas: Record<string, Resposta>, pedidas: string[] = []) {
  tabela.mockImplementation((nome: string) => {
    let colunas = ""
    const q: Record<string, unknown> = {
      select: (c: string) => {
        colunas = c
        pedidas.push(`${nome}|${c}`)
        return q
      },
      order: () => q,
      limit: () => q,
      then: (ok: (v: Resposta) => unknown, falha?: (e: unknown) => unknown) =>
        Promise.resolve(respostas[`${nome}|${colunas}`] ?? respostas[nome] ?? { data: [], error: null }).then(ok, falha),
    }
    return q
  })
}

const linha = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  nome: id,
  cor: 0,
  transbordo: "nenhum",
  transbordo_contas: [],
  separar: false,
  criado_em: "2026-11-28T10:00:00Z",
  pai: null,
  modo: "desligado",
  herdar_transbordo: true,
  ...extra,
})

const SEM_COLUNA = { data: null, error: { message: "column empresas.prioridade does not exist", code: "42703" } }

describe("prioridade dos projetos na leitura da nuvem (0.22.4)", () => {
  beforeEach(() => {
    chamada.mockReset()
    tabela.mockReset()
    chamada.mockResolvedValue({ data: { revisao: "a".repeat(64) }, error: null })
  })

  it("nuvem com a 0052: lê a prioridade de cada projeto (valor estranho vale como sem prioridade)", async () => {
    tabelas({
      empresas: {
        data: [
          linha("a", { prioridade: "baixa" }),
          linha("b", { prioridade: null }),
          linha("c", { prioridade: "urgente" }),
          linha("d", { pai: "a", prioridade: "alta" }),
        ],
        error: null,
      },
    })
    const d = await new FonteSupabase().empresas()
    expect(d.prioridadeNaNuvem).toBe(true)
    expect(d.empresas.map((e) => [e.id, e.prioridade])).toEqual([
      ["a", "baixa"],
      ["b", null],
      ["c", null],
      ["d", "alta"],
    ])
  })

  it("com 0 projetos a nuvem nova ainda se reconhece (pela leitura da coluna, não das linhas)", async () => {
    const pedidas: string[] = []
    tabelas({ empresas: { data: [], error: null } }, pedidas)
    const d = await new FonteSupabase().empresas()
    expect(d.prioridadeNaNuvem).toBe(true)
    expect(pedidas).toContain("empresas|prioridade")
  })

  it("nuvem sem a 0052: o campo some e os projetos ficam sem a prioridade", async () => {
    tabelas({ "empresas|prioridade": SEM_COLUNA, empresas: { data: [linha("a")], error: null } })
    const d = await new FonteSupabase().empresas()
    expect(d.prioridadeNaNuvem).toBe(false)
    expect(d.empresas[0]!.prioridade).toBeUndefined()
    expect(await new FonteSupabase().prioridadeNaNuvem()).toBe(false)
  })

  it("falha passageira na leitura da coluna não vira nuvem antiga: a leitura falha", async () => {
    tabelas({
      "empresas|prioridade": { data: null, error: { message: "Failed to fetch", code: "" } },
      empresas: { data: [linha("a")], error: null },
    })
    await expect(new FonteSupabase().empresas()).rejects.toBeInstanceOf(ErroPainel)
    await expect(new FonteSupabase().prioridadeNaNuvem()).rejects.toBeInstanceOf(ErroPainel)
  })

  it("guarda só o sim: depois de ver a coluna, não pergunta de novo; o não pergunta de novo", async () => {
    const pedidas: string[] = []
    tabelas({ empresas: { data: [], error: null } }, pedidas)
    const f = new FonteSupabase()
    expect(await f.prioridadeNaNuvem()).toBe(true)
    expect(await f.prioridadeNaNuvem()).toBe(true)
    expect(pedidas.filter((p) => p === "empresas|prioridade")).toHaveLength(1)

    const pedidas2: string[] = []
    tabelas({ "empresas|prioridade": SEM_COLUNA }, pedidas2)
    const g = new FonteSupabase()
    expect(await g.prioridadeNaNuvem()).toBe(false)
    expect(await g.prioridadeNaNuvem()).toBe(false)
    expect(pedidas2.filter((p) => p === "empresas|prioridade")).toHaveLength(2)
  })

  it("grava por painel_prioridade, com null para voltar a seguir o projeto", async () => {
    chamada.mockResolvedValue({ data: { ok: true, mudou: true }, error: null })
    const f = new FonteSupabase()
    await f.salvarPrioridade("e1", "baixa")
    await f.salvarPrioridade("s1", null)
    expect(chamada.mock.calls).toEqual([
      ["painel_prioridade", { p_empresa: "e1", p_prioridade: "baixa" }],
      ["painel_prioridade", { p_empresa: "s1", p_prioridade: null }],
    ])
  })

  it("as recusas da nuvem viram texto claro", () => {
    expect(codigoDoErro("gatilho da prioridade baixa de 30 a 95 (número inteiro)")).toBe("prioridade_fora")
    expect(codigoDoErro("prioridade: alta, normal ou baixa")).toBe("prioridade_invalida")
    expect(codigoDoErro("só o subprojeto pode seguir a prioridade do projeto")).toBe("prioridade_invalida")
    expect(codigoDoErro("projeto desconhecido")).toBe("nao_encontrado")
  })

  it("o gatilho B vai e volta pela chave da nuvem, 75 de fábrica", () => {
    expect(CHAVES_CONFIG.prioridadeGatilho).toBe("prioridade_gatilho")
    expect(CONFIG_PADRAO.prioridadeGatilho).toBe(75)
  })
})
