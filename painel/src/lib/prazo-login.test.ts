import { describe, expect, it } from "vitest"

import { faixasDeAlerta } from "@/dados/derivados"
import { FonteDemo } from "@/dados/demo"
import type { Conta } from "@/dados/tipos"
import { fmtDiaMesHora } from "./formato"
import { JANELA_LOGIN_MS, loginRenovado, PERTO_LOGIN_MS, prazoDoLogin } from "./prazo-login"

const AGORA = new Date("2030-05-10T12:00:00Z")
const em = (ms: number) => new Date(AGORA.getTime() + ms).toISOString()
const conta = (extra: Partial<Conta> = {}) => ({ id: "x", email: "x@exemplo.com", provedor: "claude", precisaLogin: false, saiEm: null, pausada: false, ...extra }) as Conta

describe("até quando vale o login de uma conta", () => {
  it("as fases, na borda: longe, perto (7 dias antes de poder parar), já pode parar, passou", () => {
    const fase = (falta: number) => prazoDoLogin(conta({ loginAte: em(falta) }), AGORA)?.fase
    expect(fase(PERTO_LOGIN_MS + 1)).toBe("longe")
    expect(fase(PERTO_LOGIN_MS)).toBe("perto")
    expect(fase(JANELA_LOGIN_MS + 1)).toBe("perto")
    expect(fase(JANELA_LOGIN_MS)).toBe("janela")
    expect(fase(1)).toBe("janela")
    expect(fase(0)).toBe("passou")
    expect(fase(-86_400_000 * 40)).toBe("passou")
    expect(PERTO_LOGIN_MS).toBe(10 * 86_400_000)
    const p = prazoDoLogin(conta({ loginAte: em(PERTO_LOGIN_MS) }), AGORA)!
    expect(p.ate.getTime() - p.desde.getTime()).toBe(3 * 86_400_000)
  })

  it("sem data não se sabe: nuvem de antes, computador antigo, valor torto; e a do Antigravity, a que pede login e a de saída", () => {
    for (const loginAte of [undefined, null, "", "amanhã"]) expect(prazoDoLogin(conta({ loginAte }), AGORA)).toBeNull()
    const perto = em(86_400_000)
    expect(prazoDoLogin(conta({ loginAte: perto }), AGORA)).not.toBeNull()
    expect(prazoDoLogin(conta({ loginAte: perto, provedor: undefined }), AGORA)).not.toBeNull()
    for (const fora of [{ provedor: "agy" as const }, { precisaLogin: true }, { saiEm: em(600_000) }]) {
      expect(prazoDoLogin(conta({ loginAte: perto, ...fora }), AGORA)).toBeNull()
    }
  })

  it("o acesso das sessões (loginExpiraEm) não é o prazo do login", () => {
    expect(prazoDoLogin(conta({ loginExpiraEm: em(3_600_000) }), AGORA)).toBeNull()
  })

  it("login novo: só com a data de antes, e quando ela anda para valer", () => {
    expect(loginRenovado(em(0), em(20 * 86_400_000))).toBe(true)
    for (const [antes, depois] of [[em(0), em(0)], [em(0), em(60_000)], [em(0), em(-1)], [null, em(1e9)], [undefined, em(1e9)], [em(0), null], ["x", "y"]] as const) {
      expect(loginRenovado(antes, depois)).toBe(false)
    }
  })

  it("a data por inteiro, com zeros, nos dois idiomas", () => {
    const d = new Date(2030, 0, 5, 7, 3)
    expect(fmtDiaMesHora(d, "pt-BR")).toBe("05/01, 07:03")
    expect(fmtDiaMesHora(d.toISOString(), "pt-BR")).toBe("05/01, 07:03")
    expect(fmtDiaMesHora(d, "en").replace(/\s/g, " ")).toBe("Jan 5, 07:03 AM")
  })
})

describe("a faixa da visão geral", () => {
  const faixa = async (datas: Record<string, Partial<Conta>>) => {
    const e = await new FonteDemo({ agora: () => AGORA, atrasoMs: 0, relogio: false }).carregar()
    const contas = e.contas.map((c) => ({ ...c, loginAte: null, ...datas[c.id] }))
    return faixasDeAlerta({ ...e, contas }, AGORA).filter((f) => f.tipo === "login_vence")
  }
  it("uma só, com todas as contas que estão perto, da que para primeiro à última", async () => {
    expect(await faixa({})).toEqual([])
    expect(await faixa({ "conta-trabalho": { loginAte: em(PERTO_LOGIN_MS + 60_000) } })).toEqual([])
    expect(
      await faixa({ "conta-trabalho": { loginAte: em(9 * 86_400_000) }, "conta-pessoal": { loginAte: em(-60_000) }, "conta-cliente": { loginAte: em(86_400_000) } })
    ).toEqual([{ tipo: "login_vence", nivel: "atencao", contaId: "conta-pessoal", contaIds: ["conta-pessoal", "conta-cliente", "conta-trabalho"] }])
  })
  it("a pausada, a que pede login e a do Antigravity ficam de fora", async () => {
    const perto = { loginAte: em(86_400_000) }
    expect(
      await faixa({ "conta-trabalho": { ...perto, pausada: true }, "conta-laboratorio": { ...perto, precisaLogin: true }, "conta-agy-livre": perto })
    ).toEqual([])
  })
})
