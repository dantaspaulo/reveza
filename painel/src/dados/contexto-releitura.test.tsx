// @vitest-environment jsdom
// Quando o painel relê a nuvem (0.26.1). O banco do plano grátis do Supabase tem pouca memória e cada leitura pesa:
// com a aba escondida o painel não relê (nem pelo aviso do tempo real nem pelo relógio) e relê na hora em que a pessoa
// volta; com o tempo real ligado, a rede de segurança relê a cada 5 minutos, não a cada 30 s; com ele caído, a cada 30 s.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { FonteDemo } from "@/dados/demo"
import type { EstadoTempoReal } from "@/dados/fonte"
import { I18nProvider } from "@/i18n"
import { DadosProvider } from "./contexto"

let visivel = "visible"

class FonteContada extends FonteDemo {
  leituras = 0
  avisar: () => void = () => {}
  mudarEstado: (e: EstadoTempoReal) => void = () => {}
  override async carregar() {
    this.leituras++
    return super.carregar()
  }
  override assinar(aoMudar: () => void, aoEstado?: (estado: EstadoTempoReal) => void) {
    this.avisar = aoMudar
    this.mudarEstado = aoEstado ?? (() => {})
    return () => {}
  }
}

async function montar() {
  const fonte = new FonteContada({ atrasoMs: 0, relogio: false })
  const div = document.createElement("div")
  document.body.append(div)
  const raiz = createRoot(div)
  await act(async () => raiz.render(<I18nProvider><DadosProvider fonte={fonte}><span /></DadosProvider></I18nProvider>))
  return {
    fonte,
    desmontar: async () => {
      await act(async () => raiz.unmount())
      div.remove()
    },
  }
}

const passar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

function mostrar(estado: "visible" | "hidden") {
  visivel = estado
  document.dispatchEvent(new Event("visibilitychange"))
}

describe("releitura do painel", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true })
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visivel })
    visivel = "visible"
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("aba visível com o tempo real ligado e sem mudança: relê a cada 5 minutos, não a cada 30 s", async () => {
    const { fonte, desmontar } = await montar()
    await act(async () => fonte.mudarEstado("ligado"))
    const antes = fonte.leituras
    await passar(4 * 60_000)
    expect(fonte.leituras).toBe(antes)
    await passar(60_000)
    expect(fonte.leituras).toBe(antes + 1)
    await desmontar()
  })

  it("aba visível com o tempo real ligado: o aviso de mudança relê, no máximo a cada 15 s (como antes)", async () => {
    const { fonte, desmontar } = await montar()
    await act(async () => fonte.mudarEstado("ligado"))
    const antes = fonte.leituras
    await act(async () => fonte.avisar())
    await passar(15_000)
    expect(fonte.leituras).toBe(antes + 1)
    await act(async () => fonte.avisar())
    await passar(5_000)
    expect(fonte.leituras).toBe(antes + 1)
    await passar(10_000)
    expect(fonte.leituras).toBe(antes + 2)
    await desmontar()
  })

  it("aba visível com o tempo real caído: relê a cada 30 s (como antes)", async () => {
    const { fonte, desmontar } = await montar()
    await act(async () => fonte.mudarEstado("caiu"))
    const antes = fonte.leituras
    await passar(30_000)
    expect(fonte.leituras).toBe(antes + 1)
    await passar(30_000)
    expect(fonte.leituras).toBe(antes + 2)
    await desmontar()
  })

  it("aba escondida: não relê pelo relógio nem pelo aviso do tempo real, e relê uma vez ao voltar", async () => {
    const { fonte, desmontar } = await montar()
    await act(async () => fonte.mudarEstado("caiu"))
    await act(async () => mostrar("hidden"))
    const antes = fonte.leituras
    for (let i = 0; i < 20; i++) {
      await act(async () => fonte.avisar())
      await passar(30_000)
    }
    expect(fonte.leituras).toBe(antes)
    await act(async () => mostrar("visible"))
    await passar(0)
    expect(fonte.leituras).toBe(antes + 1)
    await desmontar()
  })

  it("aviso agendado com a aba visível que vence com ela escondida não relê", async () => {
    const { fonte, desmontar } = await montar()
    await act(async () => fonte.mudarEstado("ligado"))
    const antes = fonte.leituras
    await act(async () => fonte.avisar())
    await act(async () => mostrar("hidden"))
    await passar(20_000)
    expect(fonte.leituras).toBe(antes)
    await desmontar()
  })

  it("a rede que volta com a aba escondida não relê; relê ao voltar para a aba", async () => {
    const { fonte, desmontar } = await montar()
    await act(async () => mostrar("hidden"))
    const antes = fonte.leituras
    await act(async () => window.dispatchEvent(new Event("online")))
    await passar(0)
    expect(fonte.leituras).toBe(antes)
    await act(async () => mostrar("visible"))
    await passar(0)
    expect(fonte.leituras).toBe(antes + 1)
    await desmontar()
  })
})
