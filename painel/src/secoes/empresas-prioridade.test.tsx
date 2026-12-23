// @vitest-environment jsdom
// 0.22.4 (item 9, parte D): a prioridade do projeto no editor. Gravada por painel_prioridade, depois do cadastro e só
// quando muda; some com a nuvem de antes da 0052; avisa dos computadores onde ela ainda não vale.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos } from "@/dados/contexto"
import { FonteDemo } from "@/dados/demo"
import { ErroPainel } from "@/dados/fonte"
import { I18nProvider } from "@/i18n"
import Empresas from "./empresas"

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

const TITULO = "Prioridade quando as contas estão curtas"

async function montar(preparar?: (fonte: FonteDemo) => void, versao = "0.22.4") {
  localStorage.setItem("reveza.idioma", "pt-BR")
  const fonte = new FonteDemo({ atrasoMs: 0, relogio: false, versao })
  preparar?.(fonte)
  const estado = await fonte.carregar()
  tela = document.createElement("div")
  document.body.append(tela)
  raiz = createRoot(tela)
  await act(async () => {
    raiz?.render(
      <ThemeProvider><I18nProvider><TooltipProvider><SessaoProvider auth={new AuthDemo()}>
        <DadosFixos fonte={fonte} estado={estado}><Empresas /></DadosFixos>
      </SessaoProvider></TooltipProvider></I18nProvider></ThemeProvider>
    )
  })
  return fonte
}

function botao(nome: string): HTMLButtonElement {
  const encontrado = [...tela.querySelectorAll("button")].find((b) => b.textContent?.trim() === nome)
  if (!encontrado) throw new Error(`Botão ausente: ${nome}`)
  return encontrado
}

/** A escolha da prioridade do projeto aberto no editor. */
function grupo(): HTMLElement | null {
  return tela.querySelector<HTMLElement>(`[role="group"][aria-label="${TITULO}"]`)
}

function opcao(nome: string): HTMLButtonElement {
  const g = grupo()
  const b = g && [...g.querySelectorAll("button")].find((x) => x.textContent?.trim() === nome)
  if (!b) throw new Error(`Opção ausente: ${nome}`)
  return b
}

async function clicar(b: HTMLElement) {
  await act(async () => b.click())
}

const temSalvar = () => [...tela.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Salvar")

function agencia(fonte: FonteDemo) {
  const e = fonte.dados.empresas.empresas.find((x) => x.id === "empresa-agencia")
  if (!e) throw new Error("Agência ausente")
  return e
}

describe("Projetos: prioridade quando as contas estão curtas (0.22.4)", () => {
  it("mostra Alta, Normal e Baixa no projeto; sem prioridade aparece Normal", async () => {
    await montar()
    expect(grupo()).not.toBeNull()
    expect([...grupo()!.querySelectorAll("button")].map((b) => b.textContent?.trim())).toEqual(["Alta", "Normal", "Baixa"])
    expect(opcao("Normal").getAttribute("aria-pressed")).toBe("true")
  })

  it("escolher Normal num projeto sem prioridade não abre o Salvar", async () => {
    await montar()
    await clicar(opcao("Normal"))
    expect(temSalvar()).toBe(false)
  })

  it("só a prioridade mudou: grava por painel_prioridade, sem regravar o cadastro", async () => {
    const fonte = await montar()
    const cadastro = vi.spyOn(fonte, "salvarUnidades")
    const prioridade = vi.spyOn(fonte, "salvarPrioridade")
    await clicar(opcao("Baixa"))
    expect(temSalvar()).toBe(true)
    await clicar(botao("Salvar"))
    expect(cadastro).not.toHaveBeenCalled()
    expect(prioridade).toHaveBeenCalledWith("empresa-agencia", "baixa")
    expect(agencia(fonte).prioridade).toBe("baixa")
    // a leitura nova chega e o rascunho sai: sem mudança pendente
    expect(temSalvar()).toBe(false)
    expect(opcao("Baixa").getAttribute("aria-pressed")).toBe("true")
  })

  it("cadastro e prioridade juntos: o cadastro grava antes, com a revisão, e a prioridade depois", async () => {
    const fonte = await montar()
    const ordem: string[] = []
    const cadastro = vi.spyOn(fonte, "salvarUnidades")
    cadastro.mockImplementation(async function (this: FonteDemo, ...args) {
      ordem.push("cadastro")
      return FonteDemo.prototype.salvarUnidades.apply(fonte, args)
    })
    const prioridade = vi.spyOn(fonte, "salvarPrioridade")
    prioridade.mockImplementation(async (...args) => {
      ordem.push("prioridade")
      return FonteDemo.prototype.salvarPrioridade.apply(fonte, args)
    })
    await clicar(opcao("Alta"))
    // liga a Agência (muda o cadastro também)
    await clicar(tela.querySelector<HTMLElement>('[aria-label="Ligar Agência"]')!)
    await clicar(botao("Salvar"))
    expect(ordem).toEqual(["cadastro", "prioridade"])
    expect(cadastro.mock.calls[0]![1]).toMatch(/^[0-9a-f]{64}$/)
    expect(agencia(fonte).prioridade).toBe("alta")
  })

  it("a prioridade recusada depois de o cadastro gravar: a tela lê de novo e não deixa rascunho velho", async () => {
    const fonte = await montar()
    vi.spyOn(fonte, "salvarPrioridade").mockRejectedValue(
      new ErroPainel("prioridade_invalida", "prioridade: alta, normal ou baixa", true)
    )
    const cadastro = vi.spyOn(fonte, "salvarUnidades")
    await clicar(opcao("Baixa"))
    await clicar(tela.querySelector<HTMLElement>('[aria-label="Ligar Agência"]')!)
    await clicar(botao("Salvar"))
    expect(cadastro).toHaveBeenCalledTimes(1)
    expect(agencia(fonte).prioridade ?? null).toBeNull()
    // o que gravou aparece (a Agência ligada) e a prioridade volta ao que está na nuvem
    expect(temSalvar()).toBe(false)
    expect(opcao("Normal").getAttribute("aria-pressed")).toBe("true")
  })

  it("cadastro salvo e prioridade recusada: enquanto relê, a faixa diz que salvou em parte (0.31.0)", async () => {
    const fonte = await montar()
    vi.spyOn(fonte, "salvarPrioridade").mockRejectedValue(
      new ErroPainel("prioridade_invalida", "prioridade: alta, normal ou baixa", true)
    )
    await clicar(opcao("Baixa"))
    await clicar(tela.querySelector<HTMLElement>('[aria-label="Ligar Agência"]')!)
    // a leitura nova demora: a faixa fica na tela
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    vi.spyOn(fonte, "empresas").mockImplementation(async () => {
      await espera
      return FonteDemo.prototype.empresas.call(fonte)
    })
    await clicar(botao("Salvar"))
    const faixa = () => [...tela.querySelectorAll('[role="status"]')].map((x) => x.textContent).join(" ")
    expect(faixa()).toContain("Salvo em parte: uma prioridade foi recusada")
    expect(faixa()).not.toContain("Salvo. Falta atualizar o cadastro.")
    // e some como a do salvo, com a leitura nova
    await act(async () => { soltar(); await espera })
    await act(async () => { await new Promise((ok) => setTimeout(ok, 0)) })
    expect(faixa()).not.toContain("Salvo em parte")
    expect(temSalvar()).toBe(false)
  })

  it("só prioridades, a primeira grava e a segunda é recusada: a tela lê de novo e não deixa rascunho velho", async () => {
    const fonte = await montar()
    const gravadas: string[] = []
    vi.spyOn(fonte, "salvarPrioridade").mockImplementation(async (id, p) => {
      if (gravadas.length) throw new ErroPainel("projeto_desconhecido", "projeto desconhecido", true)
      gravadas.push(id)
      return FonteDemo.prototype.salvarPrioridade.call(fonte, id, p)
    })
    await clicar(opcao("Baixa"))
    const consultoria = [...tela.querySelectorAll("button")].find((b) => b.textContent?.includes("Consultoria"))
    if (!consultoria) throw new Error("Consultoria ausente na lista")
    await clicar(consultoria)
    await clicar(opcao("Alta"))
    await clicar(botao("Salvar"))
    expect(gravadas).toHaveLength(1)
    // a primeira ficou gravada: a tela relê (sem rascunho com a revisão velha) e mostra o que está na nuvem
    expect(temSalvar()).toBe(false)
  })

  it("nuvem de antes da 0052: o campo some e nada grava a prioridade", async () => {
    const fonte = await montar((f) => {
      f.dados.empresas.prioridadeNaNuvem = false
      for (const e of f.dados.empresas.empresas) delete e.prioridade
    })
    const prioridade = vi.spyOn(fonte, "salvarPrioridade")
    expect(grupo()).toBeNull()
    expect(tela.textContent).not.toContain(TITULO)
    await clicar(tela.querySelector<HTMLElement>('[aria-label="Ligar Agência"]')!)
    await clicar(botao("Salvar"))
    expect(prioridade).not.toHaveBeenCalled()
  })

  it("avisa dos computadores onde o projeto roda que ainda não entendem a prioridade", async () => {
    await montar((f) => {
      const desktop = f.dados.computadores.find((p) => p.id === "pc-desktop")!
      desktop.versao = "0.21.2"
    })
    // normal: nada a avisar
    expect(tela.textContent).not.toContain("a prioridade ainda não vale")
    await clicar(opcao("Baixa"))
    expect(tela.textContent).toContain("Em Desktop, a prioridade ainda não vale")
    expect(tela.textContent).toContain("0.22.4")
    expect(tela.textContent).not.toContain("Em Desktop, Notebook")
  })

  it("no subprojeto, há também Igual ao projeto, e é o que vem marcado", async () => {
    await montar()
    const linha = [...tela.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find((b) =>
      b.textContent?.includes("Loja online")
    )
    if (!linha) throw new Error("Linha do subprojeto ausente")
    await clicar(linha)
    const grupos = [...tela.querySelectorAll<HTMLElement>(`[role="group"][aria-label="${TITULO}"]`)]
    const doSub = grupos.find((g) => [...g.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Igual ao projeto"))
    expect(doSub).toBeTruthy()
    const igual = [...doSub!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Igual ao projeto")!
    expect(igual.getAttribute("aria-pressed")).toBe("true")
  })
})
