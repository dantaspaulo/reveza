// @vitest-environment jsdom
// 0.22.4 (item 9, parte D): o gatilho da prioridade baixa na Troca automática. Só com a nuvem que tem a 0052; valor
// estranho aparece como 75; o Salvar manda só a chave tocada.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos } from "@/dados/contexto"
import { FonteDemo } from "@/dados/demo"
import { I18nProvider } from "@/i18n"
import Troca from "./troca"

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

afterEach(async () => {
  if (raiz) await act(async () => raiz?.unmount())
  tela?.remove()
  raiz = undefined
  vi.restoreAllMocks()
})

const GATILHO = "Gatilho da prioridade baixa"

async function montar(preparar?: (fonte: FonteDemo) => void) {
  localStorage.setItem("reveza.idioma", "pt-BR")
  const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
  preparar?.(fonte)
  const estado = await fonte.carregar()
  tela = document.createElement("div")
  document.body.append(tela)
  raiz = createRoot(tela)
  await act(async () => {
    raiz?.render(
      <ThemeProvider><I18nProvider><TooltipProvider><SessaoProvider auth={new AuthDemo()}>
        <DadosFixos fonte={fonte} estado={estado}><Troca /></DadosFixos>
      </SessaoProvider></TooltipProvider></I18nProvider></ThemeProvider>
    )
  })
  return fonte
}

/** O botão do deslizador do gatilho (o rótulo fica na raiz do Slider; o valor, no botão de role="slider"). */
const deslizador = () => tela.querySelector<HTMLElement>(`[aria-label="${GATILHO}"] [role="slider"]`)

describe("Troca: gatilho da prioridade baixa (0.22.4)", () => {
  it("com a nuvem nova: o cartão aparece com 75% de fábrica e a regra explicada", async () => {
    await montar()
    expect(tela.textContent).toContain("Prioridade dos projetos")
    expect(deslizador()?.getAttribute("aria-valuenow")).toBe("75")
    expect(tela.textContent).toContain("prioridade baixa esperam")
  })

  it("nuvem de antes da 0052: o cartão não aparece", async () => {
    await montar((f) => {
      f.dados.empresas.prioridadeNaNuvem = false
    })
    expect(tela.textContent).not.toContain("Prioridade dos projetos")
    expect(deslizador()).toBeNull()
  })

  it("valor gravado por fora da faixa aparece como 75", async () => {
    await montar((f) => {
      f.dados.config.prioridadeGatilho = 120
    })
    expect(deslizador()?.getAttribute("aria-valuenow")).toBe("75")
  })

  it("mexer no gatilho e salvar manda só a chave dele", async () => {
    const fonte = await montar()
    const salvar = vi.spyOn(fonte, "salvarConfig")
    await act(async () => {
      deslizador()!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(deslizador()?.getAttribute("aria-valuenow")).toBe("80")
    const botao = [...tela.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Salvar")
    expect(botao).toBeTruthy()
    await act(async () => botao!.click())
    expect(salvar).toHaveBeenCalledWith({ prioridadeGatilho: 80 })
  })
})
