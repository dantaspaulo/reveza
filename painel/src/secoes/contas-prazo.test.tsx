// @vitest-environment jsdom
// 0.34.0: a data em que o login da conta acaba, na tela Contas e na Visão geral.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos } from "@/dados/contexto"
import { FonteDemo } from "@/dados/demo"
import type { Conta } from "@/dados/tipos"
import { I18nProvider } from "@/i18n"
import { fmtDiaMesHora } from "@/lib/formato"
import { PrazoDaConta } from "./contas"
import VisaoGeral from "./visao-geral"

const AGORA = new Date("2030-05-10T12:00:00Z")
const DIA = 86_400_000
const em = (dias: number) => new Date(AGORA.getTime() + dias * DIA).toISOString()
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

async function desenhar(oque: (estado: Awaited<ReturnType<FonteDemo["carregar"]>>) => React.ReactNode, contas: Record<string, Partial<Conta>> = {}, idioma = "pt-BR") {
  localStorage.setItem("reveza.idioma", idioma)
  const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
  const base = await fonte.carregar()
  const estado = { ...base, contas: base.contas.map((c) => ({ ...c, loginAte: null, ...contas[c.id] })) }
  tela = document.createElement("div")
  document.body.append(tela)
  raiz = createRoot(tela)
  await act(async () => {
    raiz?.render(
      <ThemeProvider><I18nProvider><TooltipProvider><SessaoProvider auth={new AuthDemo()}>
        <DadosFixos fonte={fonte} estado={estado}>{oque(estado)}</DadosFixos>
      </SessaoProvider></TooltipProvider></I18nProvider></ThemeProvider>
    )
  })
  return tela
}

describe("a data do login em Contas", () => {
  const linha = async (extra: Partial<Conta>, aoEntrar = () => {}, idioma = "pt-BR") =>
    desenhar((e) => <PrazoDaConta conta={{ ...e.contas[0]!, loginAte: null, precisaLogin: false, saiEm: null, ...extra }} agora={AGORA} aoEntrar={aoEntrar} />, {}, idioma)
  const data = (dias: number) => fmtDiaMesHora(em(dias), "pt-BR")

  it("longe: a data e os 3 dias, sem pedir nada", async () => {
    const t = await linha({ loginAte: em(20) })
    expect(t.textContent).toBe(`Login vence em ${data(20)}. Pode parar até 3 dias antes.`)
    expect(t.querySelector("button")).toBeNull()
  })

  it("perto, já podendo parar e passado: diz a hora certa e traz o Entrar de novo", async () => {
    const aoEntrar = vi.fn()
    const t = await linha({ loginAte: em(8) }, aoEntrar)
    expect(t.textContent).toBe(`Login vence em ${data(8)}, mas pode parar a partir de ${data(5)}. Entre de novo antes.Entrar de novo`)
    await act(async () => t.querySelector("button")!.click())
    expect(aoEntrar).toHaveBeenCalledTimes(1)
    await act(async () => raiz?.unmount())
    expect((await linha({ loginAte: em(2) })).textContent).toContain(`Login vence em ${data(2)}, mas já pode parar a qualquer hora.`)
    await act(async () => raiz?.unmount())
    expect((await linha({ loginAte: em(-1) })).textContent).toContain(`O prazo do login acabou em ${data(-1)}.`)
  })

  it("sem data, pedindo login ou do Antigravity: nada", async () => {
    for (const extra of [{}, { loginAte: em(2), precisaLogin: true }, { loginAte: em(2), provedor: "agy" as const }]) {
      expect((await linha(extra)).textContent).toBe("")
      await act(async () => raiz?.unmount())
    }
  })

  it("em inglês", async () => {
    expect((await linha({ loginAte: em(20) }, () => {}, "en")).textContent).toMatch(/^Sign-in expires on May 30, .+\. It may stop working up to 3 days earlier\.$/)
  })
})

describe("a faixa da Visão geral", () => {
  const perto = (dias: number) => ({ loginAte: new Date(Date.now() + dias * DIA).toISOString() })
  // a data que já passou, numa conta que ainda funciona, também precisa ler como verdade
  it.each([4, -1])("uma conta, com a data a %s dias: diz qual e quando, sem prometer que o computador renova", async (dias) => {
    const c = perto(dias)
    const t = await desenhar(() => <VisaoGeral />, { "conta-pessoal": c })
    expect(t.textContent).toContain("Entre de novo em pessoal@exemplo.com")
    expect(t.textContent).toContain(`A data do fim do login dela é ${fmtDiaMesHora(c.loginAte, "pt-BR")}, e ele pode parar a partir de 3 dias antes. Nenhum computador renova isso sozinho.`)
  })
  it("várias contas: uma faixa só, com todas", async () => {
    const [a, b] = [perto(4), perto(2)]
    const t = await desenhar(() => <VisaoGeral />, { "conta-pessoal": a, "conta-cliente": b })
    expect(t.textContent).toContain("Entre de novo em 2 contas")
    expect(t.textContent).toContain("O login de cada uma pode parar a partir de 3 dias antes da data: ")
    expect(t.textContent).toContain(`cliente-a@exemplo.com (${fmtDiaMesHora(b.loginAte, "pt-BR")}), pessoal@exemplo.com (${fmtDiaMesHora(a.loginAte, "pt-BR")})`)
    expect(t.textContent).not.toMatch(/visao\.faixa|Entre de novo em pessoal/)
  })
})
