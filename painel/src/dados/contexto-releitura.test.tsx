// @vitest-environment jsdom
// Quando o painel relê a nuvem. O banco do plano grátis do Supabase tem pouca memória e cada leitura pesa: com a aba
// escondida o painel não relê e relê na hora em que a pessoa volta (0.26.1). Com ela visível, relê a cada 30 s, sempre
// (0.34.2): ele contava com um aviso ao vivo do banco que a instalação nunca ligou, relia a cada 5 minutos, e o
// computador que acabava de ligar demorava isso tudo a aparecer.
import { act, useEffect } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { FonteDemo } from "@/dados/demo"
import { I18nProvider } from "@/i18n"
import { DadosProvider, useAgora, useDados } from "./contexto"
import { estadoComputador, type EstadoComputador } from "./derivados"

let visivel = "visible"

class FonteContada extends FonteDemo {
  leituras = 0
  avisar: () => void = () => {}
  override async carregar() {
    this.leituras++
    return super.carregar()
  }
  override assinar(aoMudar: () => void) {
    this.avisar = aoMudar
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

  it("aba visível, sem aviso nenhum: relê a cada 30 s, e a leitura nunca fica velha na tela", async () => {
    const { fonte, desmontar } = await montar()
    const antes = fonte.leituras
    for (let i = 1; i <= 10; i++) {
      await passar(30_000)
      expect(fonte.leituras).toBe(antes + i)
    }
    await desmontar()
  })

  it("aba visível: o aviso de mudança (o relógio da demonstração) relê, no máximo a cada 15 s", async () => {
    const { fonte, desmontar } = await montar()
    const antes = fonte.leituras
    // avisa a cada segundo, por 29 s (a releitura de 30 s ainda não entrou): uma leitura só
    for (let i = 0; i < 29; i++) {
      await act(async () => fonte.avisar())
      await passar(1_000)
    }
    expect(fonte.leituras).toBe(antes + 1)
    await desmontar()
  })

  it("aba escondida: não relê pelo relógio nem pelo aviso, e relê uma vez ao voltar", async () => {
    const { fonte, desmontar } = await montar()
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

describe("o estado de um computador na tela, com o painel aberto e o ritmo de 30 s (0.34.2)", () => {
  /** A nuvem de mentira: o computador fala a cada 31 s enquanto `vivo` diz que sim. */
  class FonteViva extends FonteContada {
    vistoEm = new Date().toISOString()
    override async carregar() {
      const e = await super.carregar()
      const pc = { ...e.computadores[0]!, vistoEm: this.vistoEm }
      return { ...e, config: { ...e.config, intervaloS: 30 }, computadores: [pc] }
    }
  }
  let naTela: EstadoComputador | null = null
  function Olho() {
    const { estado, atualizadoEm } = useDados()
    const agora = useAgora(1000)
    naTela = estado ? estadoComputador(estado.computadores[0]!, agora, atualizadoEm, estado.config.intervaloS) : null
    return null
  }

  beforeEach(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visivel })
    visivel = "visible"
    naTela = null
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function abrir(fonte: FonteViva) {
    const div = document.createElement("div")
    const raiz = createRoot(div)
    await act(async () => raiz.render(<I18nProvider><DadosProvider fonte={fonte}><Olho /></DadosProvider></I18nProvider>))
    return () => act(async () => raiz.unmount())
  }
  /** Passa `s` segundos, de um em um, com o computador falando a cada 31 s; devolve quantos segundos em cada estado. */
  async function viver(fonte: FonteViva, s: number, vivo = true, fase = 0) {
    const conta: Record<string, number> = {}
    for (let i = 1; i <= s; i++) {
      if (vivo && (i + fase) % 31 === 0) fonte.vistoEm = new Date().toISOString()
      await passar(1000)
      conta[naTela ?? "nada"] = (conta[naTela ?? "nada"] ?? 0) + 1
    }
    return conta
  }

  it.each([0, 10, 20, 30])("em dia, aparece ligado o tempo todo (começo da busca: %i s)", async (fase) => {
    const fonte = new FonteViva({ atrasoMs: 0, relogio: false })
    fonte.vistoEm = new Date(Date.now() - fase * 1000).toISOString()
    const fechar = await abrir(fonte)
    expect(await viver(fonte, 200, true, fase)).toEqual({ online: 200 })
    await fechar()
  })

  it("o que ligou agora aparece em até 30 s, e o que desligou deixa de aparecer ligado em até 1 min e meio", async () => {
    const fonte = new FonteViva({ atrasoMs: 0, relogio: false })
    fonte.vistoEm = new Date(Date.now() - 3_600_000).toISOString()
    const fechar = await abrir(fonte)
    await passar(5_000)
    expect(naTela).toBe("parado")
    fonte.vistoEm = new Date().toISOString()
    await passar(30_000)
    expect(naTela).toBe("online")
    // desligou: nenhum sinal novo
    await viver(fonte, 90, false)
    expect(naTela).toBe("atrasado")
    await viver(fonte, 60, false)
    expect(naTela).toBe("parado")
    await fechar()
  })
})

describe("reler depois de uma ação (0.34.2)", () => {
  /** Cada leitura espera ser solta, e devolve o ajuste que valia quando ela começou. */
  class FonteLenta extends FonteContada {
    ritmo = 5
    soltar: (() => void)[] = []
    override async carregar() {
      const ritmo = this.ritmo
      const e = await super.carregar()
      await new Promise<void>((r) => this.soltar.push(r))
      return { ...e, config: { ...e.config, intervaloS: ritmo } }
    }
  }
  let dados: ReturnType<typeof useDados> | null = null
  function Olho() {
    const d = useDados()
    useEffect(() => {
      dados = d
    })
    return null
  }

  it("a leitura que já estava a caminho começou antes da ação: relê outra vez, uma só, e a tela fica com o valor novo", async () => {
    const fonte = new FonteLenta({ atrasoMs: 0, relogio: false })
    const raiz = createRoot(document.createElement("div"))
    await act(async () => raiz.render(<I18nProvider><DadosProvider fonte={fonte}><Olho /></DadosProvider></I18nProvider>))
    const soltar = () => act(async () => { fonte.soltar.shift()!(); await new Promise((r) => setTimeout(r, 0)) })
    expect(fonte.leituras).toBe(1)
    // gravou com a leitura no caminho, e pediu para reler duas vezes
    fonte.ritmo = 30
    await act(async () => { void dados!.recarregar(); void dados!.recarregar() })
    await soltar()
    expect(fonte.leituras).toBe(2)
    await soltar()
    expect(dados!.estado?.config.intervaloS).toBe(30)
    expect(fonte.leituras).toBe(2)
    await act(async () => raiz.unmount())
  })
})
