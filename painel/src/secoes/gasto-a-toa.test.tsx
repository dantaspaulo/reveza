// @vitest-environment jsdom
// 0.24.0 (item 7): o cartão "Possível gasto à toa" na tela de Uso. As contas estão em lib/gasto-a-toa.test.ts; aqui, o
// que a tela mostra: esqueleto sem dados (T2), uma linha sem achado (T3) e os sinais com os números e as dicas (T1),
// sem afirmar desperdício como fato.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"

import type { SessaoUso } from "@/dados/tipos"
import { I18nProvider } from "@/i18n"
import { GastoAToa } from "./gasto-a-toa"

const AGORA = new Date("2026-11-30T15:00:00Z")
const DIA = 86_400_000
let raiz: Root | undefined
let tela: HTMLDivElement

beforeAll(() => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true })
})

afterEach(async () => {
  if (raiz) await act(async () => raiz?.unmount())
  tela?.remove()
  raiz = undefined
})

function sessao(i: number, p: Partial<SessaoUso> = {}): SessaoUso {
  const inicio = new Date(AGORA.getTime() - (1 + (i % 4)) * DIA + Math.floor(i / 4) * 3_600_000)
  return {
    id: `s${i}`,
    computadorId: "pc1",
    projeto: "vigia",
    pasta: "",
    inicio: inicio.toISOString(),
    fim: new Date(inicio.getTime() + 5 * 60_000).toISOString(),
    respostas: 10,
    tokens: 1_000_000,
    usd: 1,
    agentes: 0,
    contas: [],
    modelos: [],
    paradaNoLimite: false,
    ...p,
  }
}

async function montar(sessoes: SessaoUso[] | null) {
  localStorage.clear()
  localStorage.setItem("reveza.idioma", "pt-BR")
  tela = document.createElement("div")
  document.body.append(tela)
  raiz = createRoot(tela)
  await act(async () =>
    raiz?.render(
      <I18nProvider>
        <GastoAToa
          estado={{ computadores: [{ id: "pc1", nome: "Notebook" }] as never }}
          sessoes={sessoes}
          agora={AGORA}
          cotacao={null}
        />
      </I18nProvider>
    )
  )
  return tela.textContent ?? ""
}

describe("cartão Possível gasto à toa", () => {
  it("T2: sem as sessões ainda, mostra o esqueleto e nenhum número", async () => {
    const texto = await montar(null)
    expect(texto).toContain("Possível gasto à toa")
    expect(texto).not.toContain("para conferir")
    expect(tela.querySelector('[data-slot="skeleton"]')).not.toBeNull()
  })

  it("T3: sem achado, uma linha só", async () => {
    const texto = await montar([sessao(0, { projeto: "app" })])
    expect(texto).toContain("Nenhum sinal de gasto à toa nas sessões do período.")
    expect(texto).not.toContain("Rotinas que rodam muitas vezes")
  })

  it("T4: só uma sessão para conferir, sem rotina: mostra a sessão, não a linha de nenhum sinal", async () => {
    const longa = sessao(99, { projeto: "agente", respostas: 100, tokens: 40_000_000, usd: 30 })
    const texto = await montar([longa])
    expect(texto).toContain("Sessões para conferir")
    expect(texto).not.toContain("Nenhum sinal")
    expect(texto).not.toContain("Rotinas que rodam muitas vezes")
  })

  it("T1: rotina e sessão que relê demais, com os números, as dicas e sem afirmar desperdício", async () => {
    const rotina = Array.from({ length: 24 }, (_, i) => sessao(i))
    const longa = sessao(99, { projeto: "agente", respostas: 100, tokens: 40_000_000, usd: 30, fim: null })
    const texto = await montar([...rotina, longa])
    expect(texto).toContain("Rotinas que rodam muitas vezes")
    expect(texto).toContain("24 sessões em 4 dias (6 por dia, uns 5 min cada)")
    expect(texto).toContain("Sessões para conferir")
    expect(texto).toContain("Relê 400 mil tokens por resposta")
    expect(texto).toContain("Abrir conversa nova ao fechar cada tarefa")
    expect(texto).toContain("Notebook")
    expect(texto).toMatch(/para conferir, 100\s?% do custo/)
    expect(texto.toLowerCase()).not.toContain("desperdi")
  })
})
