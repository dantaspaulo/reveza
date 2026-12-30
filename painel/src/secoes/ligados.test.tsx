// @vitest-environment jsdom
// 0.34.2: quem está ligado, em todas as telas. O caso de 30/12/2026: três computadores falando com a nuvem a cada 30 s,
// e o painel dizia "Nenhum computador ligado agora" no Entrar de novo, porque "ligado" ia só até 30 s sem sinal.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { LinhaAtualizacao } from "@/components/painel/atualizar"
import { ResultadoConserto } from "@/components/painel/conserto"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos } from "@/dados/contexto"
import { FonteDemo } from "@/dados/demo"
import type { Comando, Computador } from "@/dados/tipos"
import { I18nProvider } from "@/i18n"
import Computadores from "./computadores"
import Contas from "./contas"
import Saude from "./saude"
import VisaoGeral from "./visao-geral"

let raiz: Root | undefined
let tela: HTMLDivElement | undefined

beforeAll(() => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true })
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  })
  class Falso { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  Object.assign(globalThis, { ResizeObserver: Falso, IntersectionObserver: Falso })
})
afterEach(async () => {
  if (raiz) await act(async () => raiz?.unmount())
  tela?.remove()
  raiz = undefined
  vi.restoreAllMocks()
})

/** Três computadores (Notebook, Desktop e VPS); `sinal` diz há quantos segundos cada um falou com a nuvem. */
async function desenhar(oque: React.ReactNode, sinal: Record<string, number>, intervaloS = 30) {
  localStorage.setItem("reveza.idioma", "pt-BR")
  const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
  const base = await fonte.carregar()
  const agora = Date.now()
  const [notebook, desktop] = base.computadores as [Computador, Computador]
  const conta = notebook.atribuicao!.contaId
  const proprio = { contaId: conta, precisaLogin: false, gravadoEm: new Date(agora - 3_600_000).toISOString(), versao: 1 }
  const pcs: Computador[] = [
    notebook,
    // o Desktop já tem o login próprio da conta (o "Usar agora" dela fica ligado); a VPS ainda não: oferece o Entrar
    { ...desktop, versao: notebook.versao, loginsProprios: [proprio as never] },
    { ...desktop, id: "pc-vps", nome: "VPS", versao: notebook.versao, atribuicao: null, atribuicaoAgy: null, provedores: ["claude"], loginsProprios: [] },
  ]
  const estado = {
    ...base,
    agora: new Date(agora).toISOString(),
    config: { ...base.config, intervaloS },
    computadores: pcs.map((c) => ({ ...c, vistoEm: new Date(agora - sinal[c.nome]! * 1000).toISOString() })),
  }
  tela = document.createElement("div")
  document.body.append(tela)
  raiz = createRoot(tela)
  await act(async () => {
    raiz?.render(
      <ThemeProvider><I18nProvider><TooltipProvider><SessaoProvider auth={new AuthDemo()}>
        <DadosFixos fonte={fonte} estado={estado}>{oque}</DadosFixos>
      </SessaoProvider></TooltipProvider></I18nProvider></ThemeProvider>
    )
  })
  return estado
}

/** Os selos de situação, na ordem em que aparecem. */
const selos = () =>
  [...document.body.querySelectorAll("span.bg-current[aria-hidden]")]
    .map((bolinha) => bolinha.parentElement!.textContent!.trim())
    .filter((nome) => ["Ligado", "Atrasado", "Parado"].includes(nome))
const botoes = (nome: string) => [...document.body.querySelectorAll("button")].filter((b) => b.textContent?.trim() === nome)
const clicar = (b: HTMLElement) => act(async () => b.click())
const opcoes = () => [...document.body.querySelectorAll("form option")].map((o) => o.textContent).filter(Boolean)

const TROCAR = "Trocar conta agora"
const EM_DIA = { Notebook: 31, Desktop: 45, VPS: 54 }

describe("com o ritmo de 30 s, quem está em dia aparece ligado", () => {
  it.each([
    ["Visão geral", <VisaoGeral />],
    ["Computadores", <Computadores />],
    ["Saúde", <Saude />],
  ])("%s", async (_, secao) => {
    await desenhar(secao, EM_DIA)
    expect(selos()).toEqual(["Ligado", "Ligado", "Ligado"])
  })

  it("com o ritmo de 5 s, o mesmo sinal é atraso, como antes", async () => {
    await desenhar(<Computadores />, EM_DIA, 5)
    expect(selos()).toEqual(["Atrasado", "Atrasado", "Atrasado"])
  })

  it("quem passou do ritmo fica atrasado, e quem passou de 2 minutos, parado", async () => {
    await desenhar(<Saude />, { Notebook: 10, Desktop: 80, VPS: 130 })
    expect(selos()).toEqual(["Ligado", "Atrasado", "Parado"])
  })
})

describe("Entrar neste computador: serve o ligado e o atrasado, não o parado", () => {
  const ENTRAR = "Entrar neste computador"

  it.each([[45, 1], [100, 1], [130, 0]])("em Contas, Usar agora: a VPS com sinal de %i s oferece %i", async (s, quantos) => {
    const estado = await desenhar(<Contas />, { ...EM_DIA, VPS: s })
    const email = estado.contas.find((c) => c.id === estado.computadores[0]!.atribuicao!.contaId)!.email
    for (const b of botoes("Usar agora").filter((x) => !x.disabled)) {
      await clicar(b)
      if (document.body.textContent?.includes(`Usar ${email} agora`)) break
      await clicar(botoes("Cancelar")[0]!)
    }
    expect(document.body.textContent).toContain(`Usar ${email} agora`)
    expect(botoes(ENTRAR)).toHaveLength(quantos)
    if (!quantos) return
    await clicar(botoes(ENTRAR)[0]!)
    // o pedido só tem para onde ir se a janela do login também aceitar o computador
    expect(opcoes().join()).toContain("VPS")
  })

  it.each([[45, true], [100, true], [130, false]])("em Computadores, Trocar a conta: com sinal de %i s", async (s, tem) => {
    await desenhar(<Computadores />, { ...EM_DIA, VPS: s })
    await clicar(botoes(TROCAR).at(-1)!)
    expect(document.body.textContent).toContain("Trocar a conta de VPS")
    expect(botoes(ENTRAR).length > 0).toBe(tem)
  })
})

describe("Ligar um computador novo: quem libera", () => {
  it("o parado aparece como fora do ar, o atrasado, como atrasado, e a escolha começa num em dia", async () => {
    await desenhar(<Computadores />, { Notebook: 130, Desktop: 100, VPS: 45 })
    await clicar(botoes("Ligar computador novo")[0]!)
    const nomes = [...document.body.querySelectorAll("[role=dialog] option, form option")].map((o) => o.textContent).filter(Boolean)
    expect(nomes).toEqual(["Notebook (fora do ar)", "Desktop (atrasado)", "VPS"])
    expect(document.body.querySelector("#ligar-pc")?.textContent).toBe("VPS")
  })

  it("nenhum em dia: começa no atrasado, não no parado", async () => {
    await desenhar(<Computadores />, { Notebook: 130, Desktop: 100, VPS: 140 })
    await clicar(botoes("Ligar computador novo")[0]!)
    expect(document.body.querySelector("#ligar-pc")?.textContent).toBe("Desktop (atrasado)")
  })
})

describe("o pedido que o computador não pegou a tempo diz isso, em vez de calar ou de mostrar o estado cru", () => {
  const VENCEU = "O computador não pegou o pedido a tempo. Ele está ligado?"

  it("Saúde, Rodar agora", async () => {
    const pedido = (estado: Comando["estado"]): Comando => ({
      id: 700, computadorId: "pc-notebook", acao: "diagnostico", estado, criadoEm: new Date().toISOString(), resposta: null,
    })
    vi.spyOn(FonteDemo.prototype, "comando").mockResolvedValue(pedido("pendente"))
    vi.spyOn(FonteDemo.prototype, "lerComando").mockResolvedValue(pedido("expirado"))
    await desenhar(<Saude />, EM_DIA)
    expect(document.body.textContent).not.toContain(VENCEU)
    await clicar(botoes("Rodar agora")[0]!)
    expect(document.body.textContent!.split(VENCEU)).toHaveLength(2)
    expect(botoes("Rodar agora")).toHaveLength(3)
  })

  it("Computadores, Rodar diagnóstico (0.34.3)", async () => {
    const pedido = (estado: Comando["estado"]): Comando => ({
      id: 700, computadorId: "pc-notebook", acao: "diagnostico", estado, criadoEm: new Date().toISOString(), resposta: null,
    })
    vi.spyOn(FonteDemo.prototype, "comando").mockResolvedValue(pedido("pendente"))
    vi.spyOn(FonteDemo.prototype, "lerComando").mockResolvedValue(pedido("expirado"))
    await desenhar(<Computadores />, EM_DIA)
    expect(document.body.textContent).not.toContain(VENCEU)
    await clicar(botoes("Pedir diagnóstico")[0]!)
    expect(document.body.textContent!.split(VENCEU)).toHaveLength(2)
  })

  it.each([
    ["Corrigir", <ResultadoConserto andamento={{ fase: "falhou", motivo: "expirado" }} />],
    ["Atualizar", <LinhaAtualizacao andamento={{ fase: "falhou", motivo: "expirado", para: null }} />],
  ])("%s", async (_, linha) => {
    await desenhar(linha, EM_DIA)
    expect(document.body.textContent).toBe(VENCEU)
  })
})
