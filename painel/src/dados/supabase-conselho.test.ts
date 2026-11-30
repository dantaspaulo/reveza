import { beforeEach, describe, expect, it, vi } from "vitest"

// 0.23.1 (item 8, parte C): a leitura do conselheiro de contas na nuvem (painel_conselho_contas, migração 0053)
const chamada = vi.hoisted(() => vi.fn())
vi.mock("./cliente", () => ({
  supabase: () => ({ rpc: chamada }),
  urlSupabase: () => "https://exemplo.invalid",
}))

import { FonteSupabase } from "./supabase"

const DESDE = new Date("2026-10-11T15:00:00Z")
const BOA = {
  desde: "2026-10-11T15:00:00Z",
  agora: "2026-11-15T15:00:00Z",
  ciclos: [
    {
      conta_id: "c1",
      inicio: "2026-11-01T10:00:00Z",
      fim: "2026-11-08T09:55:00Z",
      pico: 72,
      pontos: 1900,
      ruido: 2,
      horas_no_limite: 0,
      horas_5h_no_limite: 1,
      corte: "queda",
      aberto: false,
    },
  ],
  faltas: [{ hora: "2026-11-10T13:00:00Z", sem_livre: 1, trilha_sem_conta: 0 }],
  remocoes: [],
}

describe("conselheiro de contas na nuvem (0.23.1)", () => {
  beforeEach(() => chamada.mockReset())

  it("chama a função com o começo da janela e devolve a resposta lida", async () => {
    chamada.mockResolvedValue({ data: BOA, error: null })
    const r = await new FonteSupabase().conselhoContas(DESDE)
    expect(chamada).toHaveBeenCalledWith("painel_conselho_contas", { p_desde: DESDE.toISOString() })
    expect(r.ciclos[0]).toMatchObject({ contaId: "c1", pico: 72, horasNoLimite: 0, horas5hNoLimite: 1, corte: "queda" })
    expect(r.faltas).toEqual([{ hora: "2026-11-10T13:00:00Z", semLivre: 1, trilhaSemConta: 0 }])
  })

  it.each(["PGRST202", "42883"])("função ausente (%s): indisponivel, a tela pede para atualizar a nuvem", async (code) => {
    chamada.mockResolvedValue({ data: null, error: { code, message: "function not found" } })
    await expect(new FonteSupabase().conselhoContas(DESDE)).rejects.toMatchObject({ codigo: "indisponivel" })
  })

  it("outra falha não vira nuvem antiga", async () => {
    chamada.mockResolvedValue({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } })
    const falha = new FonteSupabase().conselhoContas(DESDE)
    await expect(falha).rejects.toBeInstanceOf(Error)
    await expect(falha).rejects.not.toMatchObject({ codigo: "indisponivel" })
  })

  it("resposta torta: erro, nunca conselho pela metade", async () => {
    chamada.mockResolvedValue({ data: { ...BOA, ciclos: [{ ...BOA.ciclos[0], pico: "72" }] }, error: null })
    await expect(new FonteSupabase().conselhoContas(DESDE)).rejects.toMatchObject({ codigo: "falha" })
    chamada.mockResolvedValue({ data: null, error: null })
    await expect(new FonteSupabase().conselhoContas(DESDE)).rejects.toMatchObject({ codigo: "falha" })
  })
})
