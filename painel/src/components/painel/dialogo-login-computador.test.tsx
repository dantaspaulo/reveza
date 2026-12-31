// @vitest-environment jsdom
// 0.31.0: o login abre no computador certo. O caso de 14/12/2026: o diálogo vinha com o primeiro computador ligado da
// lista, a janela abriu num que estava longe da pessoa, e o Cancelar foi a outro ("login desconhecido").
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { toast } from "sonner"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos } from "@/dados/contexto"
import { FonteDemo } from "@/dados/demo"
import type { Comando, Computador, Conta, Instantaneo } from "@/dados/tipos"
import { I18nProvider } from "@/i18n"
import { fmtDiaMesHora } from "@/lib/formato"
import { computadorSugerido, DialogoLogin, loginAindaVale } from "./dialogo-login"

let raiz: Root | undefined
let tela: HTMLDivElement | undefined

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

const LOGIN = "login-1"

/** Os computadores da demonstração, todos vistos agora; `ligados` diz quais e em que ordem. */
function estadoCom(base: Instantaneo, ligados: string[], conta: Partial<Conta> & { id: string }): Instantaneo {
  const agora = new Date().toISOString()
  // antes da 0.34.4, em que o computador passou a guardar o login novo de uma conta em uso noutro
  const pcs = ligados.map((id) => ({ ...base.computadores.find((c) => c.id === id)!, vistoEm: agora, revogado: false, atribuicao: null, versao: "0.34.3" }))
  const fora = base.computadores.filter((c) => !ligados.includes(c.id)).map((c) => ({ ...c, vistoEm: null, atribuicao: null }))
  return {
    ...base,
    agora,
    computadores: [...pcs, ...fora],
    contas: base.contas.map((c) => (c.id === conta.id ? { ...c, ...conta } : c)),
  }
}

async function montar(preparar: (base: Instantaneo) => { estado: Instantaneo; conta?: Conta }, resposta: Record<string, unknown> = {}) {
  localStorage.setItem("reveza.idioma", "pt-BR")
  const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
  const base = await fonte.carregar()
  const { estado, conta } = preparar(base)
  const comando = vi.spyOn(fonte, "comando").mockImplementation(async (computadorId, acao) => ({
    id: 700, computadorId, acao, estado: "pendente", criadoEm: new Date().toISOString(), resposta: null,
  }))
  const feito: Comando = {
    id: 700, computadorId: "?", acao: "entrar_de_novo", estado: "feito", criadoEm: new Date().toISOString(),
    resposta: { login_id: LOGIN, url: "https://claude.ai/oauth/authorize?code=true", ...resposta },
  }
  vi.spyOn(fonte, "lerComando").mockResolvedValue(feito)
  tela = document.createElement("div")
  document.body.append(tela)
  raiz = createRoot(tela)
  const aoFechar = vi.fn()
  const desenhar = (e: Instantaneo) =>
    act(async () => {
      raiz?.render(
        <ThemeProvider><I18nProvider><TooltipProvider><SessaoProvider auth={new AuthDemo()}>
          <DadosFixos fonte={fonte} estado={e}><DialogoLogin aberto conta={conta} aoFechar={aoFechar} /></DadosFixos>
        </SessaoProvider></TooltipProvider></I18nProvider></ThemeProvider>
      )
    })
  await desenhar(estado)
  return { base, comando, desenhar, aoFechar, fonte }
}

// o diálogo mora num portal: procura na página inteira
const texto = () => document.body.textContent ?? ""
function botao(nome: string): HTMLButtonElement {
  const b = [...document.body.querySelectorAll("button")].find((x) => x.textContent?.trim() === nome)
  if (!b) throw new Error(`Botão ausente: ${nome}`)
  return b
}
const clicar = (b: HTMLElement) => act(async () => b.click())
const daBase = (base: Instantaneo, id: string) => base.contas.find((c) => c.id === id)!
const posse = (computadorId: string) => ({ computadorId, motivo: "uso" as const, expiraEm: "2099-01-01T00:00:00Z" })

describe("computadorSugerido", () => {
  const pc = (id: string, extra: Partial<Computador> = {}) => ({ id, nome: id, atribuicao: null, ...extra }) as unknown as Computador
  const conta = (extra: Partial<Conta> = {}) => ({ id: "x", email: "x@exemplo.com", posse: null, ...extra }) as unknown as Conta
  it("o da posse da conta; sem posse, o que a tem em uso", () => {
    expect(computadorSugerido(conta({ posse: posse("b") }), [pc("a"), pc("b")])).toBe("b")
    const emUso = pc("b", { atribuicao: { contaId: "x" } as Computador["atribuicao"] })
    expect(computadorSugerido(conta(), [pc("a"), emUso])).toBe("b")
  })
  it("o da posse desligado (fora das opções): não vira o primeiro da lista", () => {
    expect(computadorSugerido(conta({ posse: posse("c") }), [pc("a"), pc("b")])).toBeNull()
  })
  it("sem nada que diga qual: a pessoa escolhe, salvo quando só há um", () => {
    expect(computadorSugerido(conta(), [pc("a"), pc("b")])).toBeNull()
    expect(computadorSugerido(undefined, [pc("a"), pc("b")])).toBeNull()
    expect(computadorSugerido(undefined, [pc("a")])).toBe("a")
    expect(computadorSugerido(undefined, [])).toBeNull()
  })
  it("o que não abre janela não vem sugerido quando há outro que abre (0.34.3)", () => {
    const [vps, air, mini] = [pc("vps"), pc("air"), pc("mini")]
    const naVps = conta({ posse: posse("vps") })
    const sem = { abre: { vps: false }, daPessoa: null }
    expect(computadorSugerido(naVps, [vps, air], sem)).toBe("air")
    expect(computadorSugerido(naVps, [vps, air, mini], sem)).toBeNull()
    expect(computadorSugerido(naVps, [vps, air, mini], { ...sem, daPessoa: "air" })).toBe("air")
    // só ele: vai ele, e a tela avisa do código
    expect(computadorSugerido(naVps, [vps], sem)).toBe("vps")
    expect(computadorSugerido(conta(), [vps], sem)).toBe("vps")
    // nenhum abre: segue o que está com a conta
    expect(computadorSugerido(naVps, [vps, air], { abre: { vps: false, air: false }, daPessoa: null })).toBe("vps")
    // o que está com a conta e abre janela vence o lembrado: é ele que guarda o login
    expect(computadorSugerido(conta({ posse: posse("mini") }), [vps, air, mini], { ...sem, daPessoa: "air" })).toBe("mini")
    // o lembrado que não está na lista, ou que não abre, não vale
    expect(computadorSugerido(conta(), [vps, air, mini], { ...sem, daPessoa: "longe" })).toBeNull()
    expect(computadorSugerido(conta(), [vps, air, mini], { ...sem, daPessoa: "vps" })).toBeNull()
  })
  it("a conta do AGY olha a atribuição do AGY", () => {
    const b = pc("b", { atribuicaoAgy: { contaId: "x" } as Computador["atribuicao"] })
    expect(computadorSugerido(conta({ provedor: "agy" }), [pc("a"), b])).toBe("b")
    expect(computadorSugerido(conta(), [pc("a"), b])).toBeNull()
  })
})

describe("loginAindaVale", () => {
  const agora = new Date("2026-12-23T12:00:00Z")
  const conta = (extra: Partial<Conta> = {}) =>
    ({ precisaLogin: false, cofreDisponivel: true, loginExpiraEm: "2026-12-23T18:00:00Z", ...extra }) as unknown as Conta
  it("só com login guardado, dentro do prazo e sem pedido de entrar de novo", () => {
    expect(loginAindaVale(conta(), agora)).toBe(true)
    expect(loginAindaVale(conta({ precisaLogin: true }), agora)).toBe(false)
    expect(loginAindaVale(conta({ cofreDisponivel: null }), agora)).toBe(false)
    expect(loginAindaVale(conta({ loginExpiraEm: null }), agora)).toBe(false)
    expect(loginAindaVale(conta({ loginExpiraEm: "2026-12-23T11:59:59Z" }), agora)).toBe(false)
  })
})

describe("Entrar de novo: o computador do login (0.31.0)", () => {
  const CONTA = "conta-pessoal"

  it("vem no computador que está com a conta, com o nome à vista, e não no primeiro da lista", async () => {
    const { base, comando } = await montar((base) => {
      const estado = estadoCom(base, ["pc-notebook", "pc-desktop"], { id: CONTA, precisaLogin: true, posse: posse("pc-desktop") })
      return { estado, conta: daBase(estado, CONTA) }
    })
    expect(texto()).toContain("A janela do login vai abrir em Desktop.")
    await clicar(botao("Abrir o login no computador"))
    expect(comando).toHaveBeenCalledTimes(1)
    // com a conta, e não só o e-mail: é por ela que o computador sabe que foi removida enquanto o login esperava (0.33.3)
    expect(comando.mock.calls[0]).toEqual(["pc-desktop", "entrar_de_novo", { conta_id: CONTA, email: daBase(base, CONTA).email }])
    expect(texto()).toContain("Login pedido em Desktop")
  })

  it("a conta do agy também vai com a conta: o login dela pode esperar no computador (0.33.5)", async () => {
    const { base, comando } = await montar((base) => {
      const estado = estadoCom(base, ["pc-desktop"], { id: CONTA, precisaLogin: true, provedor: "agy" })
      return { estado, conta: daBase(estado, CONTA) }
    })
    await clicar(botao("Abrir o login no computador"))
    expect(comando.mock.calls).toEqual([["pc-desktop", "entrar_de_novo_agy", { conta_id: CONTA, email: daBase(base, CONTA).email }]])
  })

  it("a lista de ligados muda com o login aberto: o Cancelar vai ao computador do pedido", async () => {
    const { base, comando, desenhar, aoFechar } = await montar((b) => {
      const estado = estadoCom(b, ["pc-notebook", "pc-desktop"], { id: CONTA, precisaLogin: true, posse: posse("pc-desktop") })
      return { estado, conta: daBase(estado, CONTA) }
    })
    await clicar(botao("Abrir o login no computador"))
    // o Desktop some da lista e a conta aparece com outro
    await desenhar(estadoCom(base, ["pc-notebook"], { id: CONTA, precisaLogin: true, posse: posse("pc-notebook") }))
    expect(texto()).toContain("Login pedido em Desktop")
    await clicar(botao("Cancelar o login"))
    expect(comando.mock.calls.at(-1)).toEqual(["pc-desktop", "cancelar_login", { login_id: LOGIN }])
    expect(aoFechar).toHaveBeenCalledTimes(1)
  })

  it("o computador sugerido na hora, sem ninguém marcar: outro liga depois, e o Cancelar ainda vai ao do pedido", async () => {
    const semPosse = { id: CONTA, precisaLogin: true, posse: null }
    const { base, comando, desenhar } = await montar((b) => {
      const estado = estadoCom(b, [], semPosse)
      return { estado, conta: daBase(estado, CONTA) }
    })
    expect(botao("Abrir o login no computador").disabled).toBe(true)
    await desenhar(estadoCom(base, ["pc-notebook"], semPosse))
    await clicar(botao("Abrir o login no computador"))
    await desenhar(estadoCom(base, ["pc-desktop", "pc-notebook"], semPosse))
    expect(texto()).toContain("Login pedido em Notebook")
    await clicar(botao("Cancelar o login"))
    expect(comando.mock.calls.at(-1)).toEqual(["pc-notebook", "cancelar_login", { login_id: LOGIN }])
  })

  it("o código da página também vai ao computador do pedido", async () => {
    const { base, comando, desenhar } = await montar((b) => {
      const estado = estadoCom(b, ["pc-notebook", "pc-desktop"], { id: CONTA, precisaLogin: true, posse: posse("pc-desktop") })
      return { estado, conta: daBase(estado, CONTA) }
    })
    await clicar(botao("Abrir o login no computador"))
    await desenhar(estadoCom(base, ["pc-notebook"], { id: CONTA, precisaLogin: true, posse: null }))
    const campo = document.body.querySelector<HTMLInputElement>("#login-codigo")!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, "AbC123#xyz789")
      campo.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await clicar(botao("Enviar o código"))
    // este computador é de antes da 0.34.5: não mandou a chave, e só entende o código como ele é
    expect(comando.mock.calls.at(-1)).toEqual(["pc-desktop", "codigo_login", { login_id: LOGIN, codigo: "AbC123#xyz789" }])
  })

  it("com a chave do login na resposta, o código sai do navegador cifrado; se não der para cifrar, ele não sai", async () => {
    const par = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])
    const chave = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey))))
    const erro = vi.spyOn(toast, "error")
    for (const [chave_codigo, sai] of [[chave, true], ["estragada", false]] as const) {
      const { comando } = await montar((b) => {
        const estado = estadoCom(b, ["pc-desktop"], { id: CONTA, precisaLogin: true, posse: posse("pc-desktop") })
        return { estado, conta: daBase(estado, CONTA) }
      }, { chave_codigo })
      await clicar(botao("Abrir o login no computador"))
      const campo = document.body.querySelector<HTMLInputElement>("#login-codigo")!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, "AbC123#xyz789")
        campo.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await clicar(botao("Enviar o código"))
      if (sai) {
        await vi.waitFor(() => expect(comando.mock.calls.at(-1)?.[1]).toBe("codigo_login"))
        expect(comando.mock.calls.at(-1)?.[2]).toEqual({ login_id: LOGIN, codigo: expect.stringMatching(/^reveza-codigo-login-v1(\.[\w-]+){3}$/) })
      } else {
        await act(async () => void (await vi.waitFor(() => expect(erro).toHaveBeenCalled())))
        expect(erro.mock.calls.map((c) => c[0])).toEqual([expect.stringMatching(/^O código não foi enviado: /)])
        expect(comando.mock.calls.map((c) => c[1])).toEqual(["entrar_de_novo"])
        expect(campo.value).toBe("AbC123#xyz789")
      }
      expect(JSON.stringify(comando.mock.calls)).not.toContain("AbC123")
      await act(async () => raiz?.unmount())
      raiz = undefined
      tela?.remove()
    }
  })

  it("o computador marcado desliga antes do pedido: não troca sozinho para outro, e o botão espera a escolha", async () => {
    const { base, comando, desenhar } = await montar((b) => {
      const estado = estadoCom(b, ["pc-notebook", "pc-desktop"], { id: CONTA, precisaLogin: true, posse: posse("pc-desktop") })
      return { estado, conta: daBase(estado, CONTA) }
    })
    await desenhar(estadoCom(base, ["pc-notebook"], { id: CONTA, precisaLogin: true, posse: posse("pc-notebook") }))
    expect(botao("Abrir o login no computador").disabled).toBe(true)
    expect(texto()).not.toContain("vai abrir em")
    expect(comando).not.toHaveBeenCalled()
    // religou: a escolha de antes volta a valer
    await desenhar(estadoCom(base, ["pc-notebook", "pc-desktop"], { id: CONTA, precisaLogin: true, posse: null }))
    expect(texto()).toContain("A janela do login vai abrir em Desktop.")
  })

  it("conta sem computador conhecido e mais de um ligado: nada vem marcado", async () => {
    await montar((b) => {
      const estado = estadoCom(b, ["pc-notebook", "pc-desktop"], { id: CONTA, precisaLogin: true, posse: null })
      return { estado, conta: daBase(estado, CONTA) }
    })
    expect(texto()).toContain("Escolha o computador")
    expect(botao("Abrir o login no computador").disabled).toBe(true)
  })

  it("avisa quando a conta já entrou, sem impedir; a que pede login não leva o aviso", async () => {
    const AVISO = "Essa conta já entrou"
    const valendo = { loginExpiraEm: "2099-01-01T00:00:00Z", loginAte: null, cofreDisponivel: true, posse: posse("pc-desktop") }
    const { base, desenhar } = await montar((b) => {
      const estado = estadoCom(b, ["pc-notebook", "pc-desktop"], { id: CONTA, precisaLogin: false, ...valendo })
      return { estado, conta: daBase(estado, CONTA) }
    })
    expect(texto()).toContain(AVISO)
    expect(botao("Abrir o login no computador").disabled).toBe(false)
    await desenhar(estadoCom(base, ["pc-notebook", "pc-desktop"], { id: CONTA, ...valendo, precisaLogin: true }))
    expect(texto()).not.toContain(AVISO)
  })

  it("perto de o login acabar, convida a entrar; e a prova de que deu certo é a data ter andado (0.34.0)", async () => {
    const DIA = 86_400_000
    const em = (dias: number) => new Date(Date.now() + dias * DIA).toISOString()
    const boa = { id: CONTA, precisaLogin: false, loginExpiraEm: "2099-01-01T00:00:00Z", cofreDisponivel: true, posse: posse("pc-desktop") }
    const antes = em(4)
    const { base, desenhar } = await montar((b) => {
      const estado = estadoCom(b, ["pc-desktop"], { ...boa, loginAte: antes })
      return { estado, conta: daBase(estado, CONTA) }
    })
    expect(texto()).toContain(`O login desta conta vale até ${fmtDiaMesHora(antes, "pt-BR")} e pode parar até 3 dias antes. Entrar agora troca por um login novo`)
    expect(texto()).not.toContain("Essa conta já entrou")
    await desenhar(estadoCom(base, ["pc-desktop"], { ...boa, loginAte: em(2) }))
    expect(texto()).toContain("mas já pode parar a qualquer hora. Entrar agora")
    await desenhar(estadoCom(base, ["pc-desktop"], { ...boa, loginAte: em(20) }))
    expect(texto()).toContain("Essa conta já entrou")
    await desenhar(estadoCom(base, ["pc-desktop"], { ...boa, loginAte: antes }))
    await clicar(botao("Abrir o login no computador"))
    // pedido feito, nada mudou, ou só minutos a mais na mesma data: ainda não
    for (const loginAte of [antes, new Date(Date.parse(antes) + 60_000).toISOString(), null]) {
      await desenhar(estadoCom(base, ["pc-desktop"], { ...boa, loginAte }))
      expect(texto()).not.toContain("Pronto")
    }
    const nova = em(28)
    await desenhar(estadoCom(base, ["pc-desktop"], { ...boa, loginAte: nova }))
    expect(texto()).toContain(`Pronto: login novo, valendo até ${fmtDiaMesHora(nova, "pt-BR")}.`)
  })

  it("sem a data de antes (nuvem ou computador em versão antiga), a data que chega no meio não vira prova", async () => {
    const boa = { id: CONTA, precisaLogin: false, loginExpiraEm: "2099-01-01T00:00:00Z", cofreDisponivel: true, posse: posse("pc-desktop") }
    const { base, desenhar } = await montar((b) => {
      const estado = estadoCom(b, ["pc-desktop"], { ...boa, loginAte: null })
      return { estado, conta: daBase(estado, CONTA) }
    })
    await clicar(botao("Abrir o login no computador"))
    await desenhar(estadoCom(base, ["pc-desktop"], { ...boa, loginAte: "2099-01-01T00:00:00Z" }))
    expect(texto()).not.toContain("Pronto")
  })

  it("duas contas com o mesmo e-mail: a outra, já dentro, não faz esta parecer conectada", async () => {
    const montado = await montar((b) => {
      const estado = estadoCom(b, ["pc-desktop"], { id: CONTA, precisaLogin: true, posse: posse("pc-desktop") })
      const esta = daBase(estado, CONTA)
      const irma: Conta = { ...esta, id: "conta-irma", precisaLogin: false, loginExpiraEm: "2099-01-01T00:00:00Z" }
      return { estado: { ...estado, contas: [irma, ...estado.contas] }, conta: esta }
    })
    expect(texto()).not.toContain("Essa conta já entrou")
    await clicar(botao("Abrir o login no computador"))
    expect(texto()).not.toContain("Pronto: a conta está conectada.")
    // a conta certa entrou: aí sim
    await montado.desenhar(estadoCom(montado.base, ["pc-desktop"], { id: CONTA, precisaLogin: false, posse: posse("pc-desktop") }))
    expect(texto()).toContain("Pronto: a conta está conectada.")
  })
})

describe("quem aparece para abrir o login (0.34.2)", () => {
  const CONTA = "conta-pessoal"
  const SEM = "Nenhum computador ligado agora"
  const nomes = () => [...document.body.querySelectorAll("form option")].map((o) => o.textContent).filter(Boolean)
  /** O Notebook e o Desktop com o último sinal há tantos segundos, e o ritmo da busca. */
  const com = (sinais: [number, number], intervaloS: number, dona: string | null = null) =>
    montar((b) => {
      const e = estadoCom(b, ["pc-notebook", "pc-desktop"], { id: CONTA, precisaLogin: true, posse: dona ? posse(dona) : null })
      const visto = (s: number) => new Date(Date.parse(e.agora) - s * 1000).toISOString()
      const estado = {
        ...e,
        config: { ...e.config, intervaloS },
        computadores: e.computadores.map((c) =>
          c.id === "pc-notebook" ? { ...c, vistoEm: visto(sinais[0]) } : c.id === "pc-desktop" ? { ...c, vistoEm: visto(sinais[1]) } : c
        ),
      }
      return { estado, conta: daBase(estado, CONTA) }
    })

  it("o caso de 30/12/2026: todos em dia num ritmo de 30 s, com mais de 30 s de sinal, e a lista vinha vazia", async () => {
    const { comando } = await com([31, 50], 30, "pc-desktop")
    expect(texto()).not.toContain(SEM)
    expect(nomes()).toEqual(["Notebook", "Desktop"])
    await clicar(botao("Abrir o login no computador"))
    expect(comando.mock.calls[0]?.slice(0, 2)).toEqual(["pc-desktop", "entrar_de_novo"])
  })

  it("o atrasado também serve, com o atraso à vista; com outro em dia, só se a pessoa o escolher", async () => {
    const { comando } = await com([10, 110], 5, "pc-desktop")
    expect(nomes()).toEqual(["Notebook", "Desktop (atrasado)"])
    // a conta está com o Desktop, mas ele pode ter acabado de ser fechado: não vem marcado
    expect(texto()).toContain("Escolha o computador")
    expect(botao("Abrir o login no computador").disabled).toBe(true)
    const lista = document.body.querySelector<HTMLSelectElement>("form select")!
    await act(async () => {
      lista.value = "pc-desktop"
      lista.dispatchEvent(new Event("change", { bubbles: true }))
    })
    expect(texto()).toContain("A janela do login vai abrir em Desktop.")
    await clicar(botao("Abrir o login no computador"))
    expect(comando.mock.calls[0]?.slice(0, 2)).toEqual(["pc-desktop", "entrar_de_novo"])
  })

  it("nenhum em dia: o que está com a conta vem marcado, mesmo atrasado", async () => {
    const { comando } = await com([100, 110], 5, "pc-desktop")
    await clicar(botao("Abrir o login no computador"))
    expect(comando.mock.calls[0]?.slice(0, 2)).toEqual(["pc-desktop", "entrar_de_novo"])
  })

  it("o computador não voltou em 2 minutos: a nuvem não entrega mais o pedido, e a tela diz isso em vez de girar", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] })
    try {
      const { fonte } = await com([100, 110], 5, "pc-desktop")
      const pendente: Comando = { id: 700, computadorId: "pc-desktop", acao: "entrar_de_novo", estado: "pendente", criadoEm: new Date().toISOString(), resposta: null }
      const ler = vi.mocked(fonte.lerComando).mockResolvedValue(pendente)
      await clicar(botao("Abrir o login no computador"))
      const passar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
      await passar(118_000)
      expect(texto()).toContain("O computador pega na próxima atualização")
      await passar(10_000)
      expect(texto()).toContain("O computador não pegou o pedido a tempo. Ele está ligado?")
      const lidas = ler.mock.calls.length
      await passar(30_000)
      expect(ler.mock.calls.length).toBe(lidas)
    } finally {
      vi.useRealTimers()
    }
  })

  it("a resposta que demorou na rede não vence o pedido: quem perguntou antes da hora pergunta de novo", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] })
    try {
      const { fonte } = await com([100, 110], 5, "pc-desktop")
      const inicio = Date.now()
      const pendente: Comando = { id: 700, computadorId: "pc-desktop", acao: "entrar_de_novo", estado: "pendente", criadoEm: new Date(inicio).toISOString(), resposta: null }
      const feito: Comando = { ...pendente, estado: "feito", resposta: { login_id: LOGIN, url: "https://claude.ai/oauth/authorize?code=true" } }
      // aos 100 s a rede engasga: a resposta (de antes de o computador pegar o pedido) só chega 40 s depois
      vi.mocked(fonte.lerComando).mockImplementation(async () => {
        const passou = Date.now() - inicio
        if (passou < 100_000) return pendente
        if (passou > 125_000) return feito
        await new Promise((r) => setTimeout(r, 40_000))
        return pendente
      })
      await clicar(botao("Abrir o login no computador"))
      const passar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
      await passar(150_000)
      expect(texto()).not.toContain("O computador não pegou o pedido a tempo")
      expect(document.body.querySelector("#login-codigo")).not.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("quem está em dia vem antes do atrasado, e com os dois a pessoa escolhe", async () => {
    await com([110, 10], 5)
    expect(nomes()).toEqual(["Desktop", "Notebook (atrasado)"])
    expect(texto()).toContain("Escolha o computador")
    expect(botao("Abrir o login no computador").disabled).toBe(true)
  })

  it("mais de 2 minutos sem sinal: aí sim, nenhum ligado", async () => {
    await com([125, 600], 30)
    expect(texto()).toContain(SEM)
    expect(nomes()).toEqual([])
    expect(botao("Abrir o login no computador").disabled).toBe(true)
  })
})

describe("o computador que não abre janela (0.34.3)", () => {
  const CONTA = "conta-pessoal"
  /** Abre a lista e lê o que está nela. */
  const nomes = async () => {
    Element.prototype.scrollIntoView ??= () => {}
    await act(async () => {
      document.body.querySelector("#login-pc")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    return [...document.body.querySelectorAll("[role=option]")].map((o) => o.textContent)
  }
  const naVersao = (e: Instantaneo, versao: string) => ({ ...e, computadores: e.computadores.map((c) => ({ ...c, versao })) })
  const com = (abre: Record<string, boolean> | Error, ligados = ["pc-notebook", "pc-desktop"], dona = "pc-desktop", extra: Partial<Conta> = {}, versao = "0.34.3") => {
    const s = vi.spyOn(FonteDemo.prototype, "janelasDoLogin")
    if (abre instanceof Error) s.mockRejectedValue(abre)
    else s.mockResolvedValue(abre)
    return montar((b) => {
      const estado = naVersao(estadoCom(b, ligados, { id: CONTA, precisaLogin: true, posse: posse(dona), ...extra }), versao)
      return { estado, conta: daBase(estado, CONTA) }
    })
  }

  it("com outro que abre, não vem escolhido, mesmo com a conta nele", async () => {
    const { comando } = await com({ "pc-desktop": false, "pc-notebook": true })
    expect(texto()).toContain("A janela do login vai abrir em Notebook.")
    await clicar(botao("Abrir o login no computador"))
    expect(comando.mock.calls[0]?.slice(0, 2)).toEqual(["pc-notebook", "entrar_de_novo"])
  })

  it("a conta está em uso noutro computador: diz antes do clique que o login novo não fica, e quem escolher", async () => {
    const AVISO = "Esta conta está em uso em Desktop. Entrando por Notebook, o login novo não fica guardado. Para trocar o login, escolha Desktop."
    const quatroDias = new Date(Date.now() + 4 * 86_400_000).toISOString()
    await com({ "pc-desktop": false, "pc-notebook": true }, undefined, undefined, { precisaLogin: false, loginAte: quatroDias })
    expect(texto()).toContain(AVISO)
    // o convite promete trocar o login, o que por ali não acontece
    expect(texto()).not.toContain("Entrar agora troca por um login novo")
    const lista = document.body.querySelector<HTMLSelectElement>("form select")!
    await act(async () => {
      lista.value = "pc-desktop"
      lista.dispatchEvent(new Event("change", { bubbles: true }))
    })
    expect(texto()).not.toContain("não fica guardado")
    expect(texto()).toContain("Entrar agora troca por um login novo")
  })

  it("o computador guarda o login novo até a conta ser solta (0.34.4), e o aviso diz isso", async () => {
    const { base, desenhar } = await com({ "pc-desktop": false }, undefined, undefined, {}, "0.34.4")
    expect(texto()).toContain("Entrando por Notebook, o login novo fica guardado nele e passa a valer sozinho quando Desktop soltar a conta. Para valer já, escolha Desktop.")
    await desenhar(naVersao(estadoCom(base, ["pc-notebook", "pc-desktop"], { id: CONTA, precisaLogin: true, posse: posse("pc-desktop") }), "0.34.3"))
    expect(texto()).toContain("o login novo não fica guardado")
  })

  it("o login do agy não espera no computador: segue dizendo que não fica", async () => {
    await com({}, ["pc-desktop"], "pc-notebook", { provedor: "agy" }, "0.34.4")
    expect(texto()).toContain("Entrando por Desktop, o login novo não fica guardado.")
  })

  it("em uso num computador desligado: o aviso não manda escolher quem não está na lista", async () => {
    await com({}, ["pc-notebook"])
    expect(texto()).toContain("Esta conta está em uso em Desktop. Entrando por Notebook, o login novo não fica guardado.")
    expect(texto()).not.toContain("escolha Desktop")
  })

  it.each(["leitura", "renovacao", "login"] as const)("a posse de um minuto (%s) noutro computador não é a conta em uso lá", async (motivo) => {
    await com({}, ["pc-notebook"], "pc-desktop", { posse: { ...posse("pc-desktop"), motivo } })
    expect(texto()).not.toContain("não fica guardado")
  })

  it("quem usa a conta pelo login próprio dele não segura o comum", async () => {
    vi.spyOn(FonteDemo.prototype, "janelasDoLogin").mockResolvedValue({})
    await montar((b) => {
      const e = estadoCom(b, ["pc-notebook"], { id: CONTA, precisaLogin: true, posse: null })
      const estado = {
        ...e,
        computadores: e.computadores.map((c) =>
          c.id === "pc-desktop" ? { ...c, atribuicao: { contaId: CONTA, motivo: "x", decididoEm: e.agora, loginProprio: true } } : c
        ),
      }
      return { estado, conta: daBase(estado, CONTA) }
    })
    expect(texto()).toContain("A janela do login vai abrir em Notebook.")
    expect(texto()).not.toContain("em uso em")
  })

  it("a lista diz quem não abre, no fim", async () => {
    await com({ "pc-notebook": false, "pc-desktop": true })
    expect(await nomes()).toEqual(["Desktop", "Notebook (não abre janela)"])
  })

  it("só ele ligado: vem escolhido, e a tela avisa que vai ter código", async () => {
    const { comando } = await com({ "pc-desktop": false }, ["pc-desktop"])
    expect(texto()).toContain("Desktop não abre janela")
    expect(texto()).not.toContain("vai abrir em Desktop")
    await clicar(botao("Abrir o login no computador"))
    expect(comando.mock.calls[0]?.slice(0, 2)).toEqual(["pc-desktop", "entrar_de_novo"])
  })

  it("sem conseguir ler o histórico, tudo como antes", async () => {
    await com(new Error("rede"))
    expect(texto()).toContain("A janela do login vai abrir em Desktop.")
    expect(await nomes()).toEqual(["Notebook", "Desktop"])
  })

  it("o histórico que demora não segura a escolha, e não muda o que a pessoa marcou", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] })
    try {
      let soltar: (v: Record<string, boolean>) => void = () => {}
      vi.spyOn(FonteDemo.prototype, "janelasDoLogin").mockImplementation(() => new Promise((r) => { soltar = r }))
      await montar((b) => {
        const estado = estadoCom(b, ["pc-notebook", "pc-desktop"], { id: CONTA, precisaLogin: true, posse: posse("pc-desktop") })
        return { estado, conta: daBase(estado, CONTA) }
      })
      // ainda não se sabe quem abre janela: nada vem marcado, para não trocar debaixo do clique
      expect(botao("Abrir o login no computador").disabled).toBe(true)
      await act(async () => { await vi.advanceTimersByTimeAsync(2_100) })
      expect(texto()).toContain("A janela do login vai abrir em Desktop.")
      const lista = document.body.querySelector<HTMLSelectElement>("form select")!
      await act(async () => {
        lista.value = "pc-desktop"
        lista.dispatchEvent(new Event("change", { bubbles: true }))
      })
      await act(async () => soltar({ "pc-desktop": false }))
      expect(texto()).toContain("Desktop não abre janela")
      expect(botao("Abrir o login no computador").disabled).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it("no agy nada disso vale: quem abre o navegador é o programa dele", async () => {
    await com({ "pc-desktop": false }, ["pc-notebook", "pc-desktop"], "pc-desktop", { provedor: "agy" })
    expect(texto()).toContain("A janela do login vai abrir em Desktop.")
    expect((await nomes()).join()).not.toContain("não abre janela")
  })
})
