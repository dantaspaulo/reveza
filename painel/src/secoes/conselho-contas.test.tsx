// @vitest-environment jsdom
// 0.23.1 (item 8, parte C): o cartão do conselheiro de contas, na tela Contas. As contas do conselho estão em
// lib/conselho.test.ts; aqui, o que a tela faz com elas: a leitura que falha sem conselho pela metade, a nuvem antiga
// sem a função (aviso de atualizar, sem erro vermelho), o cadastro que não chegou, a demonstração e os textos de cada
// situação (comprar, sobrar, pouca leitura, falta sem grupo, contas à parte).
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos } from "@/dados/contexto"
import { FonteDemo } from "@/dados/demo"
import { ErroPainel } from "@/dados/fonte"
import type { DadosEmpresas, Instantaneo } from "@/dados/tipos"
import { I18nProvider } from "@/i18n"
import type { CicloConta, FaltaHora, RespostaConselho } from "@/lib/conselho"
import { ConselhoContas, type CadastroConselho } from "./conselho-contas"

const DIA = 86_400_000
const SEMANA = 7 * DIA
const AGORA = new Date("2026-11-15T15:00:00Z")
const SEM_PROJETOS: Pick<DadosEmpresas, "empresas" | "marcas"> = { empresas: [], marcas: [] }

let raiz: Root | undefined
let tela: HTMLDivElement

beforeAll(() => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true })
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  })
  class ResizeObserverFalso { observe() {} unobserve() {} disconnect() {} }
  Object.assign(globalThis, { ResizeObserver: ResizeObserverFalso })
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(AGORA)
})

afterEach(async () => {
  vi.useRealTimers()
  if (raiz) await act(async () => raiz?.unmount())
  tela?.remove()
  raiz = undefined
  vi.restoreAllMocks()
})

/** Quatro semanas fechadas (da mais antiga à mais recente) e a semana em andamento de uma conta. */
function semanas(contaId: string, picos: number[], noLimite = 0): CicloConta[] {
  const fechados = picos.map((pico, i): CicloConta => {
    const k = picos.length - 1 - i
    const fim = AGORA.getTime() - SEMANA * k - 2 * 3_600_000
    return {
      contaId,
      inicio: new Date(fim - SEMANA + 600_000).toISOString(),
      fim: new Date(fim).toISOString(),
      pico,
      pontos: 1900,
      ruido: 0,
      horasNoLimite: noLimite,
      horas5hNoLimite: 0,
      corte: "queda",
      aberto: false,
    }
  })
  // o ciclo do começo da janela, antes das 4 semanas (não entra na conta, como a 0053 devolve)
  const fimComeco = AGORA.getTime() - SEMANA * picos.length - 2 * 3_600_000
  const comeco: CicloConta = {
    contaId,
    inicio: new Date(AGORA.getTime() - 35 * DIA).toISOString(),
    fim: new Date(fimComeco).toISOString(),
    pico: 50,
    pontos: 400,
    ruido: 0,
    horasNoLimite: 0,
    horas5hNoLimite: 0,
    corte: "inicio",
    aberto: false,
  }
  const aberto: CicloConta = {
    contaId,
    inicio: new Date(AGORA.getTime() - 2 * 3_600_000 + 300_000).toISOString(),
    fim: AGORA.toISOString(),
    pico: 5,
    pontos: 20,
    ruido: 0,
    horasNoLimite: 0,
    horas5hNoLimite: 0,
    corte: "queda",
    aberto: true,
  }
  return [comeco, ...fechados, aberto]
}

function resposta(ciclos: CicloConta[], faltas: FaltaHora[] = [], remocoes: string[] = []): RespostaConselho {
  return {
    desde: new Date(AGORA.getTime() - 35 * DIA).toISOString(),
    agora: AGORA.toISOString(),
    ciclos,
    faltas,
    remocoes,
  }
}

interface Montagem {
  preparar?: (fonte: FonteDemo) => void
  cadastro?: CadastroConselho
  aoRepetir?: () => void
}

async function montar({ preparar, cadastro, aoRepetir }: Montagem = {}) {
  localStorage.clear()
  localStorage.setItem("reveza.idioma", "pt-BR")
  const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
  preparar?.(fonte)
  const estado: Instantaneo = await fonte.carregar()
  tela = document.createElement("div")
  document.body.append(tela)
  raiz = createRoot(tela)
  await act(async () => {
    raiz?.render(
      <ThemeProvider><I18nProvider><TooltipProvider><SessaoProvider auth={new AuthDemo()}>
        <DadosFixos fonte={fonte} estado={estado}>
          <ConselhoContas cadastro={cadastro ?? { dados: SEM_PROJETOS, falhou: false }} aoRepetir={aoRepetir} />
        </DadosFixos>
      </SessaoProvider></TooltipProvider></I18nProvider></ThemeProvider>
    )
  })
  // a leitura é uma promessa resolvida: mais uma volta para o efeito gravar o resultado
  await act(async () => {})
  return { fonte, estado }
}

const texto = () => tela.textContent ?? ""

function botao(nome: string): HTMLButtonElement | undefined {
  return [...tela.querySelectorAll("button")].find((b) => b.textContent?.trim() === nome)
}

describe("cartão do conselheiro de contas (0.23.1)", () => {
  it("pede à nuvem as últimas 5 semanas (4 e uma antes), uma vez", async () => {
    let pedido: Date | undefined
    await montar({
      preparar: (f) =>
        vi.spyOn(f, "conselhoContas").mockImplementation(async (desde: Date) => {
          pedido = desde
          return resposta([])
        }),
    })
    expect(pedido).toBeInstanceOf(Date)
    expect(AGORA.getTime() - (pedido as Date).getTime()).toBe(35 * DIA)
    expect(texto()).toContain("Conselheiro de contas")
  })

  it("nuvem antiga, sem a função: pede para atualizar a nuvem, sem erro vermelho e sem conselho", async () => {
    await montar({
      preparar: (f) => vi.spyOn(f, "conselhoContas").mockRejectedValue(new ErroPainel("indisponivel", "PGRST202")),
    })
    expect(texto()).toContain("Atualize a nuvem para ver o conselheiro de contas")
    expect(texto()).not.toContain("Não deu para ler")
    expect(tela.querySelector(".text-destructive")).toBeNull()
    expect(botao("Tentar de novo")).toBeUndefined()
    expect(texto()).not.toContain("precisa de")
  })

  it("leitura que falha: mensagem de erro e tentar de novo, nunca conselho", async () => {
    let vezes = 0
    await montar({
      preparar: (f) =>
        vi.spyOn(f, "conselhoContas").mockImplementation(async () => {
          vezes += 1
          throw new Error("rede caiu")
        }),
    })
    expect(texto()).toContain("Não deu para ler o uso das últimas semanas")
    expect(texto()).not.toContain("Atualize a nuvem")
    expect(texto()).not.toContain("precisa de")
    const tentar = botao("Tentar de novo")
    expect(tentar).toBeDefined()
    await act(async () => tentar?.click())
    await act(async () => {})
    expect(vezes).toBe(2)
  })

  it("cadastro de projetos que não chegou: erro, sem conselho (a proteção das contas presas seria às cegas)", async () => {
    const aoRepetir = vi.fn()
    await montar({
      cadastro: { dados: null, falhou: true },
      aoRepetir,
      preparar: (f) => vi.spyOn(f, "conselhoContas").mockResolvedValue(resposta(semanas("conta-cliente", [10, 10, 10, 10]))),
    })
    expect(texto()).toContain("Não deu para ler o uso das últimas semanas")
    expect(texto()).not.toContain("precisa de")
    await act(async () => botao("Tentar de novo")?.click())
    expect(aoRepetir).toHaveBeenCalledTimes(1)
  })

  it("cadastro ainda lendo: espera, sem conselho", async () => {
    await montar({
      cadastro: { dados: null, falhou: false },
      preparar: (f) => vi.spyOn(f, "conselhoContas").mockResolvedValue(resposta(semanas("conta-cliente", [10, 10, 10, 10]))),
    })
    expect(tela.querySelector("[aria-label='Lendo as últimas semanas de uso...']")).not.toBeNull()
    expect(texto()).not.toContain("precisa de")
  })

  it("grupo com folga: diz o uso, quantas precisa e quais parecem sobrar", async () => {
    await montar({
      preparar: (f) => {
        for (const c of f.dados.contas)
          if (["conta-trabalho", "conta-pessoal", "conta-cliente"].includes(c.id)) {
            c.plano = "max"
            c.nivel = "5x"
            c.tetoSemana = null
          }
        vi.spyOn(f, "conselhoContas").mockResolvedValue(
          resposta([
            ...semanas("conta-trabalho", [30, 30, 30, 30]),
            ...semanas("conta-pessoal", [20, 20, 20, 20]),
            ...semanas("conta-cliente", [10, 10, 10, 10]),
          ])
        )
      },
    })
    expect(texto()).toContain("Max 5x")
    expect(texto()).toContain("A semana mais cheia equivaleu a 0,6 conta cheia")
    expect(texto()).toContain("Com 15% de folga, o grupo precisa de 1 conta")
    expect(texto()).toContain("3 contas ativas")
    expect(texto()).toContain("Parecem sobrar: cliente-a@exemplo.com, pessoal@exemplo.com")
    expect(texto()).toContain("Pode sobrar")
    expect(texto()).not.toContain("Vale comprar")
  })

  const maxCinco = (f: FonteDemo) => {
    for (const c of f.dados.contas)
      if (["conta-trabalho", "conta-pessoal", "conta-cliente"].includes(c.id)) {
        c.plano = "max"
        c.nivel = "5x"
        c.tetoSemana = null
      }
  }

  it("precisa de mais do que tem sem motivo de compra: 'Sem folga', nunca 'Em dia'", async () => {
    await montar({
      preparar: (f) => {
        maxCinco(f)
        vi.spyOn(f, "conselhoContas").mockResolvedValue(
          resposta(["conta-trabalho", "conta-pessoal", "conta-cliente"].flatMap((id) => semanas(id, [88, 88, 88, 88])))
        )
      },
    })
    expect(texto()).toContain("Com 15% de folga, o grupo precisa de 4 contas")
    expect(texto()).toContain("Sem folga")
    expect(texto()).toContain("Ainda não vale comprar")
    expect(texto()).not.toContain("Em dia")
    expect(texto()).not.toContain("de acordo com o uso")
  })

  it("conta removida nas 4 semanas: não sugere tirar outra e diz por que o uso é 'pelo menos'", async () => {
    await montar({
      preparar: (f) => {
        maxCinco(f)
        vi.spyOn(f, "conselhoContas").mockResolvedValue(
          resposta(
            [
              ...semanas("conta-trabalho", [30, 30, 30, 30]),
              ...semanas("conta-pessoal", [20, 20, 20, 20]),
              ...semanas("conta-cliente", [10, 10, 10, 10]),
            ],
            [],
            [new Date(AGORA.getTime() - 10 * DIA).toISOString()]
          )
        )
      },
    })
    expect(texto()).toContain("pelo menos 0,6 conta cheia")
    expect(texto()).toContain("uma conta foi removida nas últimas 4 semanas")
    expect(texto()).toContain("Uma conta removida levou junto o histórico de uso")
    expect(texto()).not.toContain("Parecem sobrar")
    expect(texto()).not.toContain("chegou ao limite")
  })

  it("conta no limite toda semana com conta à parte que pode voltar: reativar antes de comprar, com o motivo", async () => {
    await montar({
      preparar: (f) =>
        vi.spyOn(f, "conselhoContas").mockResolvedValue(
          resposta([
            ...semanas("conta-trabalho", [50, 50, 50, 50]),
            ...semanas("conta-pessoal", [40, 40, 40, 40]),
            ...semanas("conta-cliente", [100, 100, 100, 100], 6),
          ])
        ),
    })
    // a reserva e a que precisa entrar de novo podem voltar: reativar uma basta (revisão 1, achado 7)
    expect(texto()).toContain("Antes de comprar, reative 1 das contas à parte")
    expect(texto()).not.toContain("Vale comprar")
    expect(texto()).toContain("A semana mais cheia passou de 90% das contas ativas")
    expect(texto()).toContain("pelo menos 1 conta cheia")
    expect(texto()).toContain("Alguma conta chegou ao limite")
    expect(texto()).toContain("reserva@exemplo.com (reserva)")
    expect(texto()).toContain("laboratorio@exemplo.com (precisa entrar de novo)")
    expect(texto()).toContain("Reativar")
    expect(texto()).not.toContain("Comprar mais")
  })

  it("instalação nova: diz quantos dias faltam, sem conselho", async () => {
    await montar({ preparar: (f) => vi.spyOn(f, "conselhoContas").mockResolvedValue(resposta([])) })
    expect(texto()).toContain("faltam 14 dias para o primeiro conselho")
    expect(texto()).not.toContain("precisa de")
    expect(texto()).not.toContain("Parecem sobrar")
  })

  it("falta de conta com mais de um plano ativo: diz que o aviso não aponta o plano", async () => {
    const hora = (dias: number) => new Date(AGORA.getTime() - dias * DIA).toISOString()
    await montar({
      preparar: (f) =>
        vi.spyOn(f, "conselhoContas").mockResolvedValue(
          resposta(
            [
              ...semanas("conta-trabalho", [50, 50, 50, 50]),
              ...semanas("conta-pessoal", [40, 40, 40, 40]),
              ...semanas("conta-cliente", [50, 50, 50, 50]),
            ],
            [
              { hora: hora(2), semLivre: 1, trilhaSemConta: 0 },
              { hora: hora(5), semLivre: 0, trilhaSemConta: 2 },
            ]
          )
        ),
    })
    expect(texto()).toContain("Faltou conta em 2 dias dos últimos 14, mas o aviso não diz de qual plano")
    expect(texto()).not.toContain("Vale comprar")
  })

  it("leitura irregular fora da conta: diz quantas semanas ficaram fora", async () => {
    await montar({
      preparar: (f) => {
        const ciclos = [
          ...semanas("conta-trabalho", [50, 50, 50, 50]),
          ...semanas("conta-pessoal", [40, 40, 40, 40]),
          ...semanas("conta-cliente", [50, 50, 50, 50]),
        ]
        const torto = ciclos.find((c) => c.contaId === "conta-trabalho" && !c.aberto && c.corte === "queda")
        if (torto) torto.ruido = 500
        vi.spyOn(f, "conselhoContas").mockResolvedValue(resposta(ciclos))
      },
    })
    expect(texto()).toContain("1 semana de uma conta com leitura irregular ficou fora da conta")
  })

  it("demonstração: dados de exemplo, com conselho, sem nada fora do exemplo", async () => {
    const { fonte } = await montar()
    const r = await fonte.conselhoContas(new Date(AGORA.getTime() - 35 * DIA))
    expect(r.ciclos.length).toBeGreaterThan(0)
    const contas = new Set(fonte.dados.contas.map((c) => c.id))
    expect(r.ciclos.every((c) => contas.has(c.contaId))).toBe(true)
    expect(texto()).toContain("Conselheiro de contas")
    // a conta de cliente no limite: a reserva e a que precisa entrar de novo voltam antes de comprar
    expect(texto()).toContain("Antes de comprar, reative")
    expect(texto()).not.toContain("Não deu para ler")
  })
})
