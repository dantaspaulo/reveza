// @vitest-environment jsdom
// 0.34.3: o login termina sozinho na tela. O caso de 30/12/2026: a janela abriu no computador e a pessoa entrou, mas o painel só
// saberia na releitura seguinte e seguiu pedindo o código; colado, ele voltava "o login já terminou", como se fosse erro.
// O estado dos testes não relê nunca (DadosFixos): tudo o que aparece vem da conferência deste login.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos, DadosProvider, useDados } from "@/dados/contexto"
import { FonteDemo } from "@/dados/demo"
import type { Comando, Conta, Evento, Instantaneo } from "@/dados/tipos"
import { I18nProvider } from "@/i18n"
import { fmtDiaMesHora } from "@/lib/formato"
import { DialogoLogin } from "./dialogo-login"

let raiz: Root | undefined
let tela: HTMLDivElement | undefined
let escondida = false

beforeAll(() => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true })
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  })
  class ResizeObserverFalso { observe() {} unobserve() {} disconnect() {} }
  Object.assign(globalThis, { ResizeObserver: ResizeObserverFalso })
  Object.defineProperty(document, "visibilityState", { get: () => (escondida ? "hidden" : "visible"), configurable: true })
})
beforeEach(() => {
  localStorage.clear()
  localStorage.setItem("reveza.idioma", "pt-BR")
  escondida = false
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] })
})
afterEach(async () => {
  if (raiz) await act(async () => raiz?.unmount())
  tela?.remove()
  raiz = undefined
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const CONTA = "conta-pessoal"
const LOGIN = "81f8d17e6e0e8e970db8152eca47a87c"
const ATE = "2027-01-04T23:59:00Z"
const JANELA = { aberto: true, privado: true, navegador: "Google Chrome" }
const ESPERA = "Esta tela fecha sozinha quando terminar"

/**
 * O caminho inteiro num ritmo de 30 s: o Entrar no Notebook, que pega o pedido 28 s depois e conta onde abriu a janela.
 * `emUsoEm`: o computador que está com a conta. Devolve os eventos que a nuvem vai mostrando (vazio até o teste pôr).
 */
async function entrar({ janela = JANELA as object | null, emUsoEm = null as string | null, desligado = "", extra = {} as Partial<Conta> } = {}) {
  const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
  const base = await fonte.carregar()
  const agora = new Date().toISOString()
  const estado: Instantaneo = {
    ...base,
    agora,
    config: { ...base.config, intervaloS: 30 },
    computadores: base.computadores.map((c) => ({ ...c, vistoEm: c.id === desligado ? null : agora, revogado: false, atribuicao: null })),
    contas: base.contas.map((c) =>
      c.id === CONTA
        ? { ...c, precisaLogin: false, loginExpiraEm: "2099-01-01T00:00:00Z", loginAte: ATE, cofreDisponivel: true,
            posse: emUsoEm ? { computadorId: emUsoEm, motivo: "uso" as const, expiraEm: "2099-01-01T00:00:00Z" } : null, ...extra }
        : c
    ),
  }
  const inicio = Date.now()
  const criadoEm = new Date(inicio).toISOString()
  const base700: Comando = { id: 700, computadorId: "pc-notebook", acao: "entrar_de_novo", estado: "pendente", criadoEm, resposta: null }
  const comando = vi.spyOn(fonte, "comando").mockImplementation(async (computadorId, acao) => ({ ...base700, id: acao === "codigo_login" ? 701 : 700, computadorId, acao }))
  let doCodigo: Comando = { ...base700, id: 701, acao: "codigo_login" }
  vi.spyOn(fonte, "lerComando").mockImplementation(async (id) => {
    if (id === 701) return doCodigo
    if (Date.now() - inicio < 28_000) return base700
    return { ...base700, estado: "feito", resposta: { login_id: LOGIN, url: "https://claude.ai/oauth/authorize?code=true", ...(janela ? { janela } : {}) } }
  })
  const eventos: Evento[] = []
  const ler = vi.spyOn(fonte, "eventosDoLogin").mockImplementation(async () => [...eventos])
  const conta = estado.contas.find((c) => c.id === CONTA)!
  tela = document.createElement("div")
  document.body.append(tela)
  raiz = createRoot(tela)
  const aoFechar = vi.fn()
  const desenhar = (aberto = true) =>
    act(async () => {
      raiz?.render(
        <ThemeProvider><I18nProvider><TooltipProvider><SessaoProvider auth={new AuthDemo()}>
          <DadosFixos fonte={fonte} estado={estado}><DialogoLogin aberto={aberto} conta={conta} aoFechar={aoFechar} /></DadosFixos>
        </SessaoProvider></TooltipProvider></I18nProvider></ThemeProvider>
      )
    })
  await desenhar()
  const lista = document.body.querySelector<HTMLSelectElement>("form select")!
  await act(async () => {
    lista.value = "pc-notebook"
    lista.dispatchEvent(new Event("change", { bubbles: true }))
  })
  await clicar("Abrir o login no computador")
  await passar(30_000)
  const evento = (dados: Evento["dados"], texto: string, tipo: Evento["tipo"] = "conexao") =>
    void eventos.unshift({ id: eventos.length + 1, em: new Date().toISOString(), tipo, texto, dados: { computador: "pc-notebook", ...dados } })
  return {
    conta, comando, aoFechar, ler, fonte, criadoEm, desenhar,
    terminou: () => evento({ login_id: LOGIN, estado: "ok" }, `${conta.email} entrou de novo.`),
    /** O computador contou que o login novo ficou nele, à espera de a conta ser solta (agente 0.34.4). */
    ficouNele: () => evento({ login_id: LOGIN, estado: "ok", espera: true }, `O login novo de ${conta.email} está guardado neste computador.`),
    errou: (texto: string) => evento({ login_id: LOGIN, estado: "erro" }, texto),
    avisou: (texto: string) => evento({ login: LOGIN }, texto, "aviso"),
    guardou: () => evento({ conta: CONTA, organizacao_id: null }, `${conta.email} (Org) conectada.`),
    responderCodigo: (c: Partial<Comando>) => { doCodigo = { ...doCodigo, ...c } },
  }
}

const texto = () => document.body.textContent ?? ""
const achar = (nome: string) => [...document.body.querySelectorAll("button")].find((x) => x.textContent?.trim() === nome)
const clicar = (nome: string) => act(async () => { achar(nome)!.click() })
/** Aos poucos: o que a tela só marca depois de desenhar (o prazo para guardar) começa a contar na hora certa. */
async function passar(ms: number) {
  const passo = ms > 60_000 ? 10_000 : 1_000
  for (let falta = ms; ; falta -= passo) {
    await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(falta, passo)) })
    if (falta <= passo) return
  }
}
const campo = () => document.body.querySelector<HTMLInputElement>("#login-codigo")
async function colar(codigo: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo()!, codigo)
    campo()!.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await clicar("Enviar o código")
}

describe("com a janela aberta no computador, a tela não pede código", () => {
  it("só diz onde entrar; o código e o endereço ficam atrás de Estou em outro aparelho", async () => {
    await entrar()
    expect(texto()).toContain("na janela anônima do Google Chrome que abriu em Notebook")
    expect(texto()).toContain(ESPERA)
    expect(campo()).toBeNull()
    expect(document.body.querySelector("a[href*=oauth]")).toBeNull()
    expect(texto()).not.toContain("reveza contas conectar")
    await clicar("Estou em outro aparelho")
    expect(campo()).not.toBeNull()
    expect(document.body.querySelector("a[href*=oauth]")).not.toBeNull()
    expect(achar("Estou em outro aparelho")).toBeUndefined()
  })

  it.each([["não abriu", { aberto: false, privado: false, navegador: null }], ["não conta onde abriu", null]])("o computador que %s: o endereço e o código à vista", async (_, janela) => {
    await entrar({ janela })
    expect(campo()).not.toBeNull()
    expect(document.body.querySelector("a[href*=oauth]")).not.toBeNull()
    expect(achar("Estou em outro aparelho")).toBeUndefined()
  })
})

describe("o fim do login aparece sozinho, sem a releitura do painel", () => {
  it("entrou e foi guardado: Pronto em segundos, e a janela fecha", async () => {
    const l = await entrar()
    expect(l.ler).toHaveBeenCalledWith("pc-notebook", l.criadoEm)
    await passar(12_000)
    expect(texto()).toContain(ESPERA)
    l.terminou()
    l.guardou()
    await passar(3_100)
    expect(texto()).toContain("Pronto: a conta está conectada.")
    expect(texto()).not.toContain(ESPERA)
    expect(l.aoFechar).not.toHaveBeenCalled()
    const lidas = l.ler.mock.calls.length
    await passar(5_100)
    expect(l.aoFechar).toHaveBeenCalledTimes(1)
    expect(l.ler.mock.calls.length).toBe(lidas)
  })

  it("com o painel atrás da janela do login, só fecha depois de a pessoa ver", async () => {
    const l = await entrar()
    escondida = true
    l.terminou()
    l.guardou()
    await passar(60_000)
    expect(l.aoFechar).not.toHaveBeenCalled()
    escondida = false
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")) })
    await passar(4_000)
    expect(texto()).toContain("Pronto: a conta está conectada.")
    expect(l.aoFechar).not.toHaveBeenCalled()
    await passar(1_500)
    expect(l.aoFechar).toHaveBeenCalledTimes(1)
  })

  it("voltou ao painel: confere na hora, sem esperar a vez", async () => {
    const l = await entrar()
    await passar(3_000)
    l.terminou()
    l.guardou()
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")) })
    expect(texto()).toContain("Pronto: a conta está conectada.")
  })

  it("entrou, e a nuvem ainda guarda: diz que está guardando, sem Pronto antes da hora", async () => {
    const l = await entrar()
    l.terminou()
    await passar(3_100)
    expect(texto()).toContain("Você entrou. Guardando o login novo…")
    expect(texto()).not.toContain("Pronto")
    expect(achar("Cancelar o login")).toBeUndefined()
    l.guardou()
    await passar(3_100)
    expect(texto()).toContain("Pronto: a conta está conectada.")
  })

  it("entrou e não foi guardado: diz isso, com quem está com a conta e o prazo que segue valendo, e não fecha", async () => {
    const l = await entrar({ emUsoEm: "pc-desktop" })
    l.terminou()
    await passar(24_000)
    expect(texto()).toContain("o login novo não foi guardado")
    expect(texto()).toContain("a conta está em uso em Desktop")
    expect(texto()).toContain(`Continua valendo o login de antes, até ${fmtDiaMesHora(ATE, "pt-BR")}`)
    expect(texto()).not.toContain("Pronto")
    await passar(60_000)
    expect(l.aoFechar).not.toHaveBeenCalled()
    // guardou mais tarde: aí sim
    l.guardou()
    await passar(3_100)
    expect(texto()).toContain("Pronto: a conta está conectada.")
    expect(texto()).not.toContain("não foi guardado")
  })

  it("a conta está em uso noutro, e o login novo ficou guardado no computador: diz isso, sem Pronto, e deixa de perguntar", async () => {
    const l = await entrar({ emUsoEm: "pc-desktop" })
    l.terminou()
    l.ficouNele()
    await passar(3_100)
    expect(texto()).toContain("o login novo está guardado em Notebook. A conta está em uso em Desktop: ele passa a valer sozinho quando Desktop soltar a conta.")
    expect(texto()).toContain(`Continua valendo o login de antes, até ${fmtDiaMesHora(ATE, "pt-BR")}`)
    expect(texto()).not.toContain("Pronto")
    expect(document.body.querySelector("[role=status] .text-ok")).not.toBeNull()
    expect(achar("Cancelar o login")).toBeUndefined()
    const lidas = l.ler.mock.calls.length
    await passar(60_000)
    expect(texto()).not.toContain("não foi guardado")
    expect(l.ler.mock.calls.length).toBe(lidas)
    expect(l.aoFechar).not.toHaveBeenCalled()
  })

  it("ficou guardado, e o login de antes já tinha caído: não promete que ele continua valendo", async () => {
    const l = await entrar({ extra: { precisaLogin: true } })
    l.terminou()
    l.ficouNele()
    await passar(3_100)
    expect(texto()).toContain("A conta está com outro computador agora: ele passa a valer sozinho quando ela for solta.")
    expect(texto()).not.toContain("Continua valendo")
    expect(texto()).not.toContain("continua precisando de login")
  })

  it("não foi guardado e ninguém está com a conta: sem inventar o motivo nem a data", async () => {
    const l = await entrar({ extra: { loginAte: null } })
    l.terminou()
    await passar(24_000)
    expect(texto()).toContain("o login novo não foi guardado")
    expect(texto()).not.toContain("em uso em")
    expect(texto()).not.toContain("até ")
  })

  it("não foi guardado, e o login de antes já tinha caído: não diz que ele continua valendo", async () => {
    const l = await entrar({ emUsoEm: "pc-desktop", extra: { precisaLogin: true } })
    l.terminou()
    await passar(24_000)
    expect(texto()).toContain("o login novo não foi guardado")
    expect(texto()).toContain("A conta continua precisando de login.")
    expect(texto()).not.toContain("Continua valendo")
  })

  it("não foi guardado, e o prazo do login de antes já passou: não promete uma data de ontem", async () => {
    const ontem = new Date(Date.now() - 86_400_000).toISOString()
    const l = await entrar({ extra: { loginAte: ontem } })
    l.terminou()
    await passar(24_000)
    expect(texto()).toContain(`O login de antes chegou ao prazo em ${fmtDiaMesHora(ontem, "pt-BR")} e pode parar a qualquer hora.`)
    expect(texto()).not.toContain("Continua valendo")
  })

  it("não foi guardado, e quem está com a conta foi desligado: não manda escolher quem não está na lista", async () => {
    const l = await entrar({ emUsoEm: "pc-desktop", desligado: "pc-desktop" })
    l.terminou()
    await passar(24_000)
    expect(texto()).toContain("a conta está em uso em Desktop")
    expect(texto()).not.toContain("escolhendo Desktop")
  })

  it("a tela some com o Pronto à vista, sem voltar ao texto de antes no caminho", async () => {
    // com a animação de saída (o jsdom não tem nenhuma), a janela fica à vista enquanto some
    const estilo = window.getComputedStyle.bind(window)
    vi.spyOn(window, "getComputedStyle").mockImplementation((el, p) =>
      new Proxy(estilo(el, p), {
        get: (s, k) => {
          if (k === "animationName") return (el as HTMLElement).dataset?.state === "closed" ? "sai" : "entra"
          const v = Reflect.get(s, k)
          return typeof v === "function" ? v.bind(s) : v
        },
      })
    )
    const l = await entrar()
    l.terminou()
    l.guardou()
    await passar(3_100)
    expect(texto()).toContain("Pronto: a conta está conectada.")
    await l.desenhar(false)
    expect(texto()).toContain("Pronto: a conta está conectada.")
    expect(texto()).not.toContain(ESPERA)
  })

  it("a pessoa fechou a tela sem cancelar: para de perguntar", async () => {
    const l = await entrar()
    await l.desenhar(false)
    const lidas = l.ler.mock.calls.length
    await passar(30_000)
    expect(l.ler.mock.calls.length).toBe(lidas)
  })

  it("entrou na conta errada: o motivo que o computador deu", async () => {
    const l = await entrar()
    l.errou("O login entrou como outra@exemplo.com.")
    await passar(3_100)
    expect(texto()).toContain("O login entrou como outra@exemplo.com.")
    expect(texto()).not.toContain(ESPERA)
    expect(achar("Cancelar o login")).toBeUndefined()
  })

  it("o computador não conseguiu conferir na hora: diz o porquê e segue esperando", async () => {
    const l = await entrar()
    l.avisou("Login feito, mas não consegui ler o perfil da conta agora.")
    await passar(3_100)
    expect(texto()).toContain("Login feito, mas não consegui ler o perfil da conta agora.")
    l.terminou()
    l.guardou()
    await passar(3_100)
    expect(texto()).toContain("Pronto: a conta está conectada.")
  })

  it("uma leitura que falha não para a conferência", async () => {
    const l = await entrar()
    l.ler.mockRejectedValueOnce(new Error("rede"))
    await passar(3_100)
    l.terminou()
    l.guardou()
    await passar(3_100)
    expect(texto()).toContain("Pronto: a conta está conectada.")
  })

  it("15 minutos sem entrar: diz que o tempo acabou, e para de perguntar", async () => {
    const l = await entrar()
    await passar(14 * 60_000)
    expect(texto()).toContain(ESPERA)
    await passar(2.5 * 60_000)
    expect(texto()).toContain("O tempo deste login acabou")
    expect(texto()).not.toContain(ESPERA)
    const lidas = l.ler.mock.calls.length
    await passar(60_000)
    expect(l.ler.mock.calls.length).toBe(lidas)
  })
})

describe("o código colado depois do fim", () => {
  const recusado = { estado: "recusado" as const, resposta: { ok: false, erro: "o login já terminou" } }

  it("o login já tinha terminado bem: é sucesso, sem passar por erro", async () => {
    const l = await entrar()
    await clicar("Estou em outro aparelho")
    l.responderCodigo(recusado)
    // o fim chegou logo depois da última conferência, e a resposta do código chega antes da próxima
    await passar(3_000)
    l.terminou()
    l.guardou()
    await colar("AbC123#xyz789")
    await passar(0)
    expect(texto()).not.toContain("o login já terminou")
    expect(texto()).toContain("Pronto: a conta está conectada.")
  })

  it("enquanto confere, não mostra o erro; sem fim nenhum, mostra a recusa", async () => {
    const l = await entrar()
    await clicar("Estou em outro aparelho")
    l.responderCodigo(recusado)
    let soltar = () => {}
    l.ler.mockImplementationOnce(() => new Promise((r) => { soltar = () => r([]) }))
    await colar("AbC123#xyz789")
    expect(texto()).toContain("Conferindo se a conta já entrou…")
    expect(texto()).not.toContain("o login já terminou")
    await act(async () => soltar())
    await passar(0)
    expect(texto()).toContain("o login já terminou")
  })
})

describe("a conferência do código com a rede lenta", () => {
  const recusado = { estado: "recusado" as const, resposta: { ok: false, erro: "o login já terminou" } }

  it("a leitura que já estava a caminho é de antes do fim: vale a seguinte, sem mostrar erro no meio", async () => {
    const l = await entrar()
    await clicar("Estou em outro aparelho")
    l.responderCodigo(recusado)
    let soltar = () => {}
    l.ler.mockImplementationOnce(() => new Promise((r) => { soltar = () => r([]) }))
    await passar(3_000)
    l.terminou()
    l.guardou()
    await colar("AbC123#xyz789")
    expect(texto()).toContain("Conferindo se a conta já entrou…")
    let mostrouErro = false
    const olho = new MutationObserver(() => { mostrouErro ||= texto().includes("o login já terminou") })
    olho.observe(document.body, { subtree: true, childList: true, characterData: true })
    await act(async () => soltar())
    await passar(0)
    olho.disconnect()
    expect(texto()).toContain("Pronto: a conta está conectada.")
    expect(mostrouErro).toBe(false)
  })

  it("a conferência que não volta não esconde a recusa para sempre", async () => {
    const l = await entrar()
    await clicar("Estou em outro aparelho")
    l.responderCodigo(recusado)
    l.ler.mockImplementation(() => new Promise(() => {}))
    await passar(3_000)
    await colar("AbC123#xyz789")
    await passar(18_000)
    expect(texto()).toContain("o login já terminou")
  })

  it("uma leitura presa não para a conferência", async () => {
    const l = await entrar()
    l.ler.mockImplementationOnce(() => new Promise(() => {}))
    await passar(3_000)
    l.terminou()
    l.guardou()
    await passar(12_000)
    expect(texto()).toContain("Pronto: a conta está conectada.")
  })
})

describe("onde a pessoa está", () => {
  it("lembra o computador em que ela entrou pela janela; pelo código, não", async () => {
    const l = await entrar()
    l.terminou()
    l.guardou()
    await passar(3_100)
    expect(localStorage.getItem("reveza.login.computador")).toBe("pc-notebook")
  })

  it("pelo código, em outro aparelho, não lembra", async () => {
    const l = await entrar()
    await clicar("Estou em outro aparelho")
    l.responderCodigo({ estado: "feito", resposta: { ok: true } })
    await colar("AbC123#xyz789")
    l.terminou()
    l.guardou()
    await passar(3_100)
    expect(texto()).toContain("Pronto")
    expect(localStorage.getItem("reveza.login.computador")).toBeNull()
  })
})

describe("com a releitura de verdade do painel", () => {
  /** `proprio`: o login só deste computador, que a nuvem não anuncia num evento. */
  async function entrarSoAqui({ proprio = true } = {}) {
    const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
    const base = await fonte.carregar()
    const agora = new Date().toISOString()
    let gravadoEm: string | null = null
    const carregar = vi.spyOn(fonte, "carregar").mockImplementation(async () => ({
      ...base,
      agora: new Date().toISOString(),
      computadores: base.computadores.map((c) => ({
        ...c, vistoEm: new Date().toISOString(), revogado: false,
        ...(c.id === "pc-notebook" && gravadoEm ? { loginsProprios: [{ contaId: CONTA, precisaLogin: false, gravadoEm, versao: 1 } as never] } : { loginsProprios: [] }),
      })),
    }))
    const pedido: Comando = {
      id: 700, computadorId: "pc-notebook", acao: proprio ? "entrar_proprio" : "entrar_de_novo", estado: "feito", criadoEm: agora,
      resposta: { login_id: LOGIN, url: "https://claude.ai/oauth/authorize?code=true", janela: JANELA },
    }
    vi.spyOn(fonte, "comando").mockResolvedValue(pedido)
    vi.spyOn(fonte, "lerComando").mockResolvedValue(pedido)
    const eventos: Evento[] = []
    vi.spyOn(fonte, "eventosDoLogin").mockImplementation(async () => [...eventos])
    const conta = base.contas.find((c) => c.id === CONTA)!
    const aoFechar = vi.fn()
    const Pronta = () => (useDados().estado ? <DialogoLogin aberto conta={conta} proprio={proprio ? { computadorId: "pc-notebook" } : undefined} aoFechar={aoFechar} /> : null)
    // aba escondida: a releitura de 30 s do painel não corre, só a do login
    escondida = true
    tela = document.createElement("div")
    document.body.append(tela)
    raiz = createRoot(tela)
    await act(async () => {
      raiz?.render(
        <ThemeProvider><I18nProvider><TooltipProvider><SessaoProvider auth={new AuthDemo()}>
          <DadosProvider fonte={fonte}><Pronta /></DadosProvider>
        </SessaoProvider></TooltipProvider></I18nProvider></ThemeProvider>
      )
    })
    await passar(1_000)
    const lista = document.body.querySelector<HTMLSelectElement>("form select")
    if (lista && !proprio) {
      await act(async () => {
        lista.value = "pc-notebook"
        lista.dispatchEvent(new Event("change", { bubbles: true }))
      })
    }
    await clicar("Abrir o login no computador")
    await passar(6_000)
    expect(texto()).toContain(ESPERA)
    return {
      carregar, aoFechar,
      terminou: (extra = {}) => void eventos.push({ id: 1, em: new Date().toISOString(), tipo: "conexao", texto: "x", dados: { computador: "pc-notebook", login_id: LOGIN, estado: "ok", ...extra } }),
      gravou: () => { gravadoEm = new Date().toISOString() },
      /** A pessoa volta à aba do painel, e ele relê. */
      voltar: async () => {
        escondida = false
        await act(async () => { document.dispatchEvent(new Event("visibilitychange")) })
        await passar(1_000)
      },
    }
  }

  it("ficou guardado no computador, à espera: relê uma vez, e não de novo a cada 5 s", async () => {
    const l = await entrarSoAqui({ proprio: false })
    const antes = l.carregar.mock.calls.length
    l.terminou({ espera: true })
    await passar(4_000)
    expect(texto()).toContain("o login novo está guardado em Notebook")
    expect(l.carregar.mock.calls.length).toBe(antes + 1)
    await passar(20_000)
    expect(l.carregar.mock.calls.length).toBe(antes + 1)
  })

  it("só deste computador: o painel relê até a linha dele aparecer, e só então diz Pronto e fecha", async () => {
    const l = await entrarSoAqui()
    const antes = l.carregar.mock.calls.length
    l.terminou()
    await passar(4_000)
    expect(l.carregar.mock.calls.length).toBeGreaterThan(antes)
    expect(texto()).toContain("Você entrou. Guardando o login novo…")
    l.gravou()
    await passar(6_000)
    expect(texto()).toContain("Pronto: a conta está conectada.")
    // achou: para de reler
    const lidas = l.carregar.mock.calls.length
    await passar(20_000)
    expect(l.carregar.mock.calls.length).toBe(lidas)
    await l.voltar()
    await passar(5_100)
    expect(l.aoFechar).toHaveBeenCalledTimes(1)
  })

  it("a renovação de rotina muda a linha com a janela do login ainda aberta: a tela não se fecha por ela", async () => {
    const l = await entrarSoAqui()
    l.gravou()
    await l.voltar()
    await passar(30_000)
    expect(l.aoFechar).not.toHaveBeenCalled()
    l.terminou()
    await passar(3_100)
    await passar(5_100)
    expect(l.aoFechar).toHaveBeenCalledTimes(1)
  })
})
