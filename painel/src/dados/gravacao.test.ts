import { describe, expect, it, vi } from "vitest"

import { ErroPainel } from "./fonte"
import { apagarNoCadastro, estadoGravacao, gravarCadastro, gravarPrioridades, ouvirGravacao } from "./gravacao"

const passos = [{ ref: "u1", id: "u1", campos: { nome: "Alfa" } }]
const fonteCom = (salvar: () => Promise<Record<string, string>>) => ({ salvarUnidades: vi.fn(salvar) })

describe("gravação do cadastro nesta aba", () => {
  it("a gravação confirmada é contada e não deixa trava", async () => {
    const fonte = fonteCom(async () => ({ u1: "u1" }))
    await expect(gravarCadastro(fonte, passos)).resolves.toEqual({ u1: "u1" })
    expect(estadoGravacao(fonte)).toEqual({ emCurso: 0, incerto: false, confirmadas: 1 })
  })

  it("a recusa que o banco comprova passa adiante sem travar a aba", async () => {
    const recusa = new ErroPainel("cadastro", "projeto desconhecido", true)
    const fonte = fonteCom(async () => {
      throw recusa
    })
    await expect(gravarCadastro(fonte, passos)).rejects.toBe(recusa)
    expect(estadoGravacao(fonte)).toEqual({ emCurso: 0, incerto: false, confirmadas: 0 })
    await expect(gravarCadastro(fonte, passos)).rejects.toBe(recusa)
    expect(fonte.salvarUnidades).toHaveBeenCalledTimes(2)
  })

  it("resposta sem prova trava a aba: as próximas gravações são recusadas sem ir à nuvem", async () => {
    for (const falha of [
      new Error("Failed to fetch"),
      new ErroPainel("falha", "Gateway Timeout"),
      new ErroPainel("resultado_incerto"),
    ]) {
      const fonte = fonteCom(async () => {
        throw falha
      })
      // o aviso de erro diz o mesmo que o quadro da tela, e não "tente de novo"
      await expect(gravarCadastro(fonte, passos)).rejects.toMatchObject({ codigo: "resultado_incerto", recusaConfirmada: false })
      expect(estadoGravacao(fonte)).toEqual({ emCurso: 0, incerto: true, confirmadas: 0 })
      await expect(gravarCadastro(fonte, passos)).rejects.toMatchObject({ codigo: "resultado_incerto" })
      expect(fonte.salvarUnidades).toHaveBeenCalledTimes(1)
    }
  })

  it("a trava é da fonte desta página: recarregar a página (fonte nova) começa sem ela", async () => {
    const antiga = fonteCom(async () => {
      throw new Error("resposta perdida")
    })
    await gravarCadastro(antiga, passos).catch(() => undefined)
    expect(estadoGravacao(antiga).incerto).toBe(true)
    const nova = fonteCom(async () => ({}))
    expect(estadoGravacao(nova)).toEqual({ emCurso: 0, incerto: false, confirmadas: 0 })
    await expect(gravarCadastro(nova, passos)).resolves.toEqual({})
  })

  it("com uma gravação ainda sem resposta, outra não começa", async () => {
    let terminar!: (ids: Record<string, string>) => void
    const fonte = fonteCom(
      () =>
        new Promise<Record<string, string>>((r) => {
          terminar = r
        })
    )
    const primeira = gravarCadastro(fonte, passos)
    expect(estadoGravacao(fonte).emCurso).toBe(1)
    await expect(gravarCadastro(fonte, passos)).rejects.toMatchObject({ codigo: "gravacao_em_curso" })
    expect(fonte.salvarUnidades).toHaveBeenCalledTimes(1)
    terminar({})
    await primeira
    expect(estadoGravacao(fonte)).toEqual({ emCurso: 0, incerto: false, confirmadas: 1 })
  })

  it("um erro antes de a gravação começar também devolve a vez", async () => {
    const fonte = {
      salvarUnidades: vi.fn((): Promise<Record<string, string>> => {
        throw new ErroPainel("cadastro", "recusado", true)
      }),
    }
    await expect(gravarCadastro(fonte, passos)).rejects.toMatchObject({ codigo: "cadastro" })
    expect(estadoGravacao(fonte)).toEqual({ emCurso: 0, incerto: false, confirmadas: 0 })
  })

  it("avisa quem ouve a cada mudança e para de avisar quando sai", async () => {
    const fonte = fonteCom(async () => ({}))
    const ouvir = vi.fn()
    const sair = ouvirGravacao(fonte, ouvir)
    await gravarCadastro(fonte, passos)
    expect(ouvir).toHaveBeenCalledTimes(2)
    sair()
    await gravarCadastro(fonte, passos)
    expect(ouvir).toHaveBeenCalledTimes(2)
  })
})

// Revisão de 26/11: o apagar de projeto passa pela mesma trava da aba
describe("apagar projeto pela trava da aba", () => {
  const fonteApagar = (apagar: () => Promise<void>) => ({ salvarUnidades: vi.fn(), apagarEmpresa: vi.fn(apagar) })

  it("apaga com a revisão e conta como gravação confirmada", async () => {
    const fonte = fonteApagar(async () => {})
    await apagarNoCadastro(fonte, "e1", "r0")
    expect(fonte.apagarEmpresa).toHaveBeenCalledWith("e1", "r0")
    expect(estadoGravacao(fonte)).toEqual({ emCurso: 0, incerto: false, confirmadas: 1 })
  })

  it("apagar sem resposta trava a aba, e o salvar seguinte é recusado sem ir à nuvem", async () => {
    const fonte = fonteApagar(async () => {
      throw new Error("Failed to fetch")
    })
    await expect(apagarNoCadastro(fonte, "e1", "r0")).rejects.toMatchObject({ codigo: "resultado_incerto" })
    expect(estadoGravacao(fonte).incerto).toBe(true)
    await expect(gravarCadastro(fonte, passos, "r0")).rejects.toMatchObject({ codigo: "resultado_incerto" })
    expect(fonte.salvarUnidades).not.toHaveBeenCalled()
  })

  it("com uma gravação em curso, o apagar é recusado sem ir à nuvem", async () => {
    let soltar = () => {}
    const fonte = {
      salvarUnidades: vi.fn(() => new Promise<Record<string, string>>((ok) => (soltar = () => ok({ u1: "u1" })))),
      apagarEmpresa: vi.fn(async () => {}),
    }
    const salvando = gravarCadastro(fonte, passos, "r0")
    await expect(apagarNoCadastro(fonte, "e1", "r0")).rejects.toMatchObject({ codigo: "gravacao_em_curso" })
    expect(fonte.apagarEmpresa).not.toHaveBeenCalled()
    soltar()
    await salvando
  })
})

describe("prioridade dos projetos pela trava da aba (0.22.4)", () => {
  const passosP = [
    { id: "e1", prioridade: "baixa" as const },
    { id: "s1", prioridade: null },
  ]

  it("grava uma por vez, na ordem, e conta como gravação confirmada", async () => {
    const fonte = { salvarPrioridade: vi.fn(async () => {}) }
    await gravarPrioridades(fonte, passosP)
    expect(fonte.salvarPrioridade.mock.calls).toEqual([
      ["e1", "baixa"],
      ["s1", null],
    ])
    expect(estadoGravacao(fonte)).toEqual({ emCurso: 0, incerto: false, confirmadas: 1 })
  })

  it("a recusa comprovada para na primeira e não trava a aba", async () => {
    const recusa = new ErroPainel("prioridade_invalida", "prioridade: alta, normal ou baixa", true)
    const fonte = {
      salvarPrioridade: vi.fn(async () => {
        throw recusa
      }),
    }
    await expect(gravarPrioridades(fonte, passosP)).rejects.toBe(recusa)
    expect(fonte.salvarPrioridade).toHaveBeenCalledTimes(1)
    expect(estadoGravacao(fonte)).toEqual({ emCurso: 0, incerto: false, confirmadas: 0 })
  })

  it("avisa cada uma que gravou: a recusa da segunda não esconde a primeira", async () => {
    const recusa = new ErroPainel("projeto_desconhecido", "projeto desconhecido", true)
    let n = 0
    const fonte = {
      salvarPrioridade: vi.fn(async () => {
        if (n++) throw recusa
      }),
    }
    const gravadas: string[] = []
    await expect(gravarPrioridades(fonte, passosP, (id) => gravadas.push(id))).rejects.toBe(recusa)
    expect(gravadas).toEqual(["e1"])
  })

  it("sem resposta, a aba fica incerta e nada mais grava o cadastro até recarregar", async () => {
    const fonte = {
      salvarPrioridade: vi.fn(async () => {
        throw new Error("Failed to fetch")
      }),
      salvarUnidades: vi.fn(async () => ({})),
    }
    await expect(gravarPrioridades(fonte, passosP)).rejects.toMatchObject({ codigo: "resultado_incerto", recusaConfirmada: false })
    expect(estadoGravacao(fonte).incerto).toBe(true)
    await expect(gravarCadastro(fonte, passos)).rejects.toMatchObject({ codigo: "resultado_incerto" })
    expect(fonte.salvarUnidades).not.toHaveBeenCalled()
  })
})
