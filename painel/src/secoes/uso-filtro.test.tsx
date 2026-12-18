// @vitest-environment jsdom
// 0.30.0: a tela de Uso com os filtros. O defeito: trocar o período mudava o rótulo e deixava os números do período
// anterior na tela (a leitura nova demorava ou falhava calada), e só recarregar a página resolvia. Aqui, o que a tela faz:
// o período novo mostra carregando e depois os números dele, a falha aparece com "Tentar de novo", e o filtro por
// assistente muda os números na hora, sem ler a nuvem de novo, com a soma dos assistentes igual ao total.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos } from "@/dados/contexto"
import { FonteDemo } from "@/dados/demo"
import type { Intervalo, LinhaUso } from "@/dados/tipos"
import { I18nProvider } from "@/i18n"
import { fmtTokens } from "@/lib/formato"
import { porProvedor, totais } from "@/lib/uso"
import Uso from "./uso"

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
  vi.setSystemTime(new Date("2026-11-15T15:00:00Z"))
})

afterEach(async () => {
  vi.useRealTimers()
  if (raiz) await act(async () => raiz?.unmount())
  tela?.remove()
  raiz = undefined
  vi.restoreAllMocks()
})

type Leitura = (i: Intervalo) => Promise<LinhaUso[]>

/** Monta a tela de Uso com a demonstração; `trocar` decide, a cada leitura de uso, se lê de verdade ou faz outra coisa. */
async function montar(trocar?: (i: Intervalo, ler: Leitura) => Promise<LinhaUso[]>) {
  localStorage.clear()
  localStorage.setItem("reveza.idioma", "pt-BR")
  const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
  const estado = await fonte.carregar()
  const ler: Leitura = fonte.uso.bind(fonte)
  const leituras: Intervalo[] = []
  vi.spyOn(fonte, "uso").mockImplementation((i) => {
    leituras.push(i)
    return trocar ? trocar(i, ler) : ler(i)
  })
  tela = document.createElement("div")
  document.body.append(tela)
  raiz = createRoot(tela)
  await act(async () => {
    raiz?.render(
      <ThemeProvider><I18nProvider><TooltipProvider><SessaoProvider auth={new AuthDemo()}>
        <DadosFixos fonte={fonte} estado={estado}><Uso /></DadosFixos>
      </SessaoProvider></TooltipProvider></I18nProvider></ThemeProvider>
    )
  })
  return { fonte, ler, leituras }
}

async function esperar(condicao: () => boolean, oQue: string) {
  for (let i = 0; i < 100; i++) {
    if (condicao()) return
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
  }
  throw new Error(`Não aconteceu: ${oQue}`)
}

function botao(nome: string): HTMLButtonElement {
  const achado = [...tela.querySelectorAll("button")].find((b) => b.textContent?.trim() === nome)
  if (!achado) throw new Error(`Botão ausente: ${nome}`)
  return achado
}

async function clicar(b: HTMLElement) {
  await act(async () => b.click())
}

const kpiTokens = () => tela.querySelector("[data-kpi=tokens]")?.textContent?.trim() ?? null
const aviso = () => tela.querySelector("[role=alert]")
const dias = (i: Intervalo) => Math.round((i.ate.getTime() - i.de.getTime()) / 86_400_000)
/** O período que a tela mostra é o que termina amanhã (o outro é o anterior, para a tendência). */
const doPeriodo = (leituras: Intervalo[], n: number) =>
  leituras.filter((i) => dias(i) === n && i.ate.getTime() > Date.now()).at(-1)!

describe("Uso: os filtros atualizam a tela sem recarregar a página", () => {
  it("trocar o período mostra carregando e depois os números do período novo, nunca os do anterior", async () => {
    let soltar7: (() => void) | null = null
    const { ler, leituras } = await montar((i, l) =>
      dias(i) === 7 && i.ate.getTime() > Date.now()
        ? new Promise((ok) => (soltar7 = () => void l(i).then(ok)))
        : l(i)
    )
    await esperar(() => kpiTokens() !== null, "os números de 30 dias")
    const de30 = fmtTokens(totais(await ler(doPeriodo(leituras, 30))).tokens, "pt-BR")
    expect(kpiTokens()).toBe(de30)

    await clicar(botao("7 dias"))
    await esperar(() => soltar7 !== null, "a leitura de 7 dias começar")
    // enquanto a leitura de 7 dias não chega, a tela não mostra os 30 dias como se fossem 7
    expect(kpiTokens()).toBeNull()

    const de7 = fmtTokens(totais(await ler(doPeriodo(leituras, 7))).tokens, "pt-BR")
    expect(de7).not.toBe(de30)
    await act(async () => soltar7?.())
    await esperar(() => kpiTokens() === de7, "os números de 7 dias")
    expect(aviso()).toBeNull()
  })

  it("a leitura do período novo que falha mostra o aviso com Tentar de novo, e tentar de novo traz os números", async () => {
    let falhar = true
    const { ler, leituras } = await montar((i, l) =>
      falhar && dias(i) === 90 && i.ate.getTime() > Date.now() ? Promise.reject(new Error("tempo esgotado")) : l(i)
    )
    await esperar(() => kpiTokens() !== null, "os números de 30 dias")
    const de30 = kpiTokens()

    await clicar(botao("90 dias"))
    await esperar(() => aviso() !== null, "o aviso de falha")
    expect(aviso()?.textContent).toContain("Não deu para ler o uso deste período")
    expect(kpiTokens()).not.toBe(de30)
    expect(kpiTokens()).toBeNull()

    falhar = false
    await clicar(botao("Tentar de novo"))
    const de90 = fmtTokens(totais(await ler(doPeriodo(leituras, 90))).tokens, "pt-BR")
    await esperar(() => kpiTokens() === de90, "os números de 90 dias")
    expect(aviso()).toBeNull()
  })

  it("o filtro por assistente muda os números na hora, sem nova leitura, e a soma dos assistentes é o total", async () => {
    const { ler, leituras } = await montar()
    await esperar(() => tela.querySelectorAll("li[data-provedor]").length === 3, "o quadro por assistente")
    const linhas = await ler(doPeriodo(leituras, 30))
    const lista = porProvedor(linhas)
    expect(lista.map((p) => p.provedor)).toEqual(["claude", "openai", "gemini"])
    // a demonstração tem uso dos três: o teste não passa com um quadro vazio
    for (const p of lista) expect(p.totais.tokens).toBeGreaterThan(0)
    expect(lista.reduce((s, p) => s + p.totais.tokens, 0)).toBe(totais(linhas).tokens)
    expect(kpiTokens()).toBe(fmtTokens(totais(linhas).tokens, "pt-BR"))
    for (const p of lista) {
      const cartao = tela.querySelector(`li[data-provedor=${p.provedor}] [data-tokens]`)
      expect(cartao?.textContent?.trim()).toBe(fmtTokens(p.totais.tokens, "pt-BR"))
    }

    const lidas = leituras.length
    const openai = lista.find((p) => p.provedor === "openai")!
    await clicar(botao("OpenAI"))
    expect(kpiTokens()).toBe(fmtTokens(openai.totais.tokens, "pt-BR"))
    // tocar no cartão do Gemini também filtra; tocar de novo volta a todos
    const gemini = lista.find((p) => p.provedor === "gemini")!
    const cartaoGemini = tela.querySelector<HTMLButtonElement>("li[data-provedor=gemini] button")!
    await clicar(cartaoGemini)
    expect(cartaoGemini.getAttribute("aria-pressed")).toBe("true")
    expect(kpiTokens()).toBe(fmtTokens(gemini.totais.tokens, "pt-BR"))
    await clicar(cartaoGemini)
    expect(kpiTokens()).toBe(fmtTokens(totais(linhas).tokens, "pt-BR"))
    expect(leituras.length).toBe(lidas)
  })
})
