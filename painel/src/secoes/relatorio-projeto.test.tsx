// @vitest-environment jsdom
// 0.23.0 (itens 6 e 14, parte B): a janela do relatório do mês, aberta pela tela de Uso. As contas do relatório estão em
// lib/relatorio.test.ts; aqui, o que a tela faz com elas: abrir, escolher mês e projeto, o valor mensal, a leitura que
// falha sem números pela metade, quem não é administrador, a prova de separação, a planilha e a impressão.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos } from "@/dados/contexto"
import { FonteDemo } from "@/dados/demo"
import type { Instantaneo, LinhaUso } from "@/dados/tipos"
import { I18nProvider } from "@/i18n"
import { baixarArquivo } from "@/lib/csv"
import { COTACAO_DEMO } from "@/lib/cotacao"
import { fmtBrl, fmtUsd } from "@/lib/formato"
import { intervaloDoMes, mesesRecentes } from "@/lib/relatorio"
import { soClaude } from "@/lib/uso"
import { UsoPorEmpresa } from "./uso-empresas"

vi.mock("@/lib/csv", async (original) => ({
  ...(await original<typeof import("@/lib/csv")>()),
  baixarArquivo: vi.fn(),
}))

let raiz: Root | undefined
let tela: HTMLDivElement
let fonteAtual: FonteDemo

beforeAll(() => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true })
  Object.defineProperty(window, "matchMedia", {
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
  })
  class ResizeObserverFalso { observe() {} unobserve() {} disconnect() {} }
  Object.assign(globalThis, { ResizeObserver: ResizeObserverFalso })
})

// relógio fixo no meio do mês: a hora cheia de agora nunca cai no mês anterior, em fuso nenhum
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
  vi.mocked(baixarArquivo).mockClear()
})

async function montar(preparar?: (fonte: FonteDemo) => void) {
  // o valor mensal fica guardado no navegador: cada teste começa sem ele
  localStorage.clear()
  localStorage.setItem("reveza.idioma", "pt-BR")
  const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
  preparar?.(fonte)
  const estado = await fonte.carregar()
  fonteAtual = fonte
  tela = document.createElement("div")
  document.body.append(tela)
  raiz = createRoot(tela)
  await renderizar(estado)
  return { fonte, estado }
}

async function renderizar(estado: Instantaneo) {
  await act(async () => {
    raiz?.render(
      <ThemeProvider><I18nProvider><TooltipProvider><SessaoProvider auth={new AuthDemo()}>
        <DadosFixos fonte={fonteAtual} estado={estado}><UsoPorEmpresa /></DadosFixos>
      </SessaoProvider></TooltipProvider></I18nProvider></ThemeProvider>
    )
  })
}

function botao(nome: string, onde: ParentNode = document.body): HTMLButtonElement {
  const encontrado = [...onde.querySelectorAll("button")].find((b) => b.textContent?.trim() === nome)
  if (!encontrado) throw new Error(`Botão ausente: ${nome}`)
  return encontrado
}

async function clicar(b: HTMLElement) {
  await act(async () => b.click())
}

async function abrir() {
  await clicar(botao("Relatório do mês", tela))
}

function janela(): HTMLElement {
  const j = document.body.querySelector<HTMLElement>("[role=dialog]")
  if (!j) throw new Error("Janela do relatório fechada")
  return j
}

/** A parte que vai à impressão e ao cliente (sem os controles). */
function relatorio(): HTMLElement {
  const r = janela().querySelector<HTMLElement>(".relatorio-impressao")
  if (!r) throw new Error("Área do relatório ausente")
  return r
}

function campo<T extends HTMLElement>(seletor: string): T {
  const c = janela().querySelector<T>(seletor)
  if (!c) throw new Error(`Campo ausente: ${seletor}`)
  return c
}

async function escolher(seletor: string, valor: string) {
  const s = campo<HTMLSelectElement>(seletor)
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(s, valor)
    s.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

async function digitar(seletor: string, valor: string) {
  const c = campo<HTMLInputElement>(seletor)
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(c, valor)
    c.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

/** Uma linha de uso na hora cheia de agora (sempre dentro do mês atual). */
function linha(pasta: string, contaId: string | null, usd: number): LinhaUso {
  const hora = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString()
  return {
    hora, contaId, computadorId: "pc-notebook", projeto: pasta.split("/").at(-1) ?? "", pasta, modelo: "modelo-a",
    respostas: 3, entrada: 1000, saida: 200, cacheEscrita: 0, cacheLeitura: 0, usd, agentes: 0,
  }
}

/** A Agência com as contas separadas e só as linhas de uso dadas no exemplo. */
function separarAgencia(f: FonteDemo, uso: LinhaUso[]) {
  const agencia = f.dados.empresas.empresas.find((e) => e.id === "empresa-agencia")!
  agencia.separar = true
  agencia.modo = "ligado"
  f.dados.uso.splice(0, f.dados.uso.length, ...uso)
}

describe("Relatório do mês (0.23.0)", () => {
  it("abre pela tela de Uso no mês atual, com todos os projetos e o total igual ao uso do mês", async () => {
    const { fonte } = await montar()
    await abrir()
    const mes = mesesRecentes(new Date(), 1)[0]
    expect(campo<HTMLSelectElement>("select[name=mes]").value).toBe(mes)
    expect(campo<HTMLSelectElement>("select[name=mes]").options).toHaveLength(12)
    const texto = relatorio().textContent ?? ""
    expect(texto).toContain("Agência")
    expect(texto).toContain("Consultoria")
    expect(texto).toContain("mês em andamento")
    const intervalo = intervaloDoMes(mes, new Date())!
    // 0.30.0: o relatório por empresa é só do Claude (OpenAI e Gemini não têm conta para dizer de qual empresa são)
    const doMes = soClaude(fonte.dados.uso).filter((l) => Date.parse(l.hora) >= intervalo.de.getTime() && Date.parse(l.hora) < intervalo.ate.getTime())
    expect(doMes.length).toBeGreaterThan(0)
    expect(texto).toContain(fmtUsd(doMes.reduce((s, l) => s + l.usd, 0), "pt-BR"))
  })

  it("com um projeto escolhido, o relatório não mostra nada dos outros", async () => {
    await montar()
    await abrir()
    await escolher("select[name=projeto]", "empresa-consultoria")
    const texto = relatorio().textContent ?? ""
    expect(texto).toContain("Consultoria")
    expect(texto).not.toContain("Agência")
    expect(texto).not.toContain("Loja online")
  })

  it("mês sem uso mostra zeros e o aviso, sem quebrar", async () => {
    await montar()
    await abrir()
    await escolher("select[name=mes]", mesesRecentes(new Date(), 12)[11])
    const texto = relatorio().textContent ?? ""
    expect(texto).toContain("Nenhum uso registrado neste mês")
    expect(texto).not.toContain("mês em andamento")
  })

  it("reparte o valor mensal pela parte de cada projeto e recusa valor negativo", async () => {
    await montar()
    await abrir()
    await digitar("input[name=valor]", "300")
    expect(relatorio().textContent).toContain("300,00")
    await digitar("input[name=valor]", "-5")
    expect(janela().textContent).toContain("O valor não pode ser negativo")
    expect(relatorio().textContent).not.toContain("300,00")
  })

  it("leitura do uso que falha mostra o erro, nunca números pela metade", async () => {
    const { fonte } = await montar()
    vi.spyOn(fonte, "uso").mockRejectedValue(new Error("rede"))
    await abrir()
    const texto = janela().textContent ?? ""
    expect(texto).toContain("Não deu para ler o uso deste mês")
    expect(janela().querySelector(".relatorio-impressao")).toBeNull()
    expect(texto).not.toMatch(/US\$/)
  })

  it("trocar de mês com a leitura falhando não deixa o mês anterior na tela nem na planilha", async () => {
    const { fonte } = await montar()
    await abrir()
    expect(janela().querySelector(".relatorio-impressao")).not.toBeNull()
    vi.spyOn(fonte, "uso").mockRejectedValue(new Error("rede"))
    await escolher("select[name=mes]", mesesRecentes(new Date(), 2)[1])
    expect(janela().textContent).toContain("Não deu para ler o uso deste mês")
    expect(janela().querySelector(".relatorio-impressao")).toBeNull()
    expect(botao("Baixar planilha", janela()).disabled).toBe(true)
    expect(botao("Imprimir", janela()).disabled).toBe(true)
  })

  it("prova de separação: todo o uso nas contas do projeto dá o selo", async () => {
    await montar((f) =>
      separarAgencia(f, [linha("~/code/api-pagamentos", "conta-trabalho", 4), linha("~/code/loja-online", "conta-laboratorio", 2)])
    )
    await abrir()
    const texto = relatorio().textContent ?? ""
    expect(texto).toContain("Prova de separação")
    expect(texto).toContain("Todo o uso registrado ficou nas contas do projeto")
  })

  it("prova de separação: conta fora das regras de hoje tira o selo e aparece com o custo", async () => {
    await montar((f) =>
      separarAgencia(f, [linha("~/code/api-pagamentos", "conta-trabalho", 4), linha("~/code/api-pagamentos", "conta-cliente", 1.5)])
    )
    await abrir()
    const texto = relatorio().textContent ?? ""
    expect(texto).toContain("fora das regras de hoje")
    expect(texto).toContain(fmtUsd(1.5, "pt-BR"))
    expect(texto).not.toContain("Todo o uso registrado ficou nas contas do projeto")
  })

  it("quem não é administrador vê o relatório, sem ler a auditoria e sem o selo", async () => {
    const { fonte } = await montar((f) => {
      f.dados.eu.papel = "leitura"
      separarAgencia(f, [linha("~/code/api-pagamentos", "conta-trabalho", 4)])
    })
    const auditoria = vi.spyOn(fonte, "auditoria")
    await abrir()
    const texto = relatorio().textContent ?? ""
    expect(auditoria).not.toHaveBeenCalled()
    expect(texto).toContain("Agência")
    expect(texto).toContain("Sem acesso ao histórico do cadastro")
    expect(texto).not.toContain("Todo o uso registrado ficou nas contas do projeto")
  })

  it("baixa a planilha do mês com o cabeçalho e uma linha por projeto", async () => {
    await montar()
    await abrir()
    await clicar(botao("Baixar planilha"))
    expect(baixarArquivo).toHaveBeenCalledTimes(1)
    const [nome, conteudo] = vi.mocked(baixarArquivo).mock.calls[0]
    expect(nome).toBe(`reveza-relatorio-${mesesRecentes(new Date(), 1)[0]}.csv`)
    expect(conteudo.split("\r\n")[0]).toBe("tipo,projeto,item,custo_usd,tokens,respostas,sessoes,agentes,computadores,parte_pct,rateio,etiqueta")
    expect(conteudo).toContain("projeto,Agência,")
  })

  it("a releitura de 5 em 5 minutos com a janela aberta não volta ao esqueleto", async () => {
    const { fonte, estado } = await montar()
    await abrir()
    expect(janela().querySelector(".relatorio-impressao")).not.toBeNull()
    // a próxima leitura não termina: a tela segue com o relatório do mesmo mês, botões ligados
    const uso = vi.spyOn(fonte, "uso").mockReturnValue(new Promise(() => {}))
    vi.spyOn(fonte, "sessoes").mockReturnValue(new Promise(() => {}))
    await renderizar({ ...estado, agora: new Date(Date.parse(estado.agora) + 10 * 60_000).toISOString() })
    expect(uso).toHaveBeenCalled()
    expect(janela().querySelector(".relatorio-impressao")).not.toBeNull()
    expect(botao("Baixar planilha", janela()).disabled).toBe(false)
    expect(botao("Imprimir", janela()).disabled).toBe(false)
  })

  it("o nome do mês sai com a maiúscula só no começo", async () => {
    await montar()
    await abrir()
    const mes = campo<HTMLSelectElement>("select[name=mes]")
    expect(mes.options[0]!.textContent).toBe("Novembro de 2026")
    expect(mes.className).not.toContain("capitalize")
  })

  it("o custo também em real pela PTAX, como na tela de Uso", async () => {
    const { fonte } = await montar()
    await abrir()
    const intervalo = intervaloDoMes(mesesRecentes(new Date(), 1)[0], new Date())!
    const total = soClaude(fonte.dados.uso)
      .filter((l) => Date.parse(l.hora) >= intervalo.de.getTime() && Date.parse(l.hora) < intervalo.ate.getTime())
      .reduce((s, l) => s + l.usd, 0)
    const texto = relatorio().textContent ?? ""
    expect(texto).toContain(fmtBrl(total * COTACAO_DEMO.valor, "pt-BR"))
    expect(texto).toContain("PTAX")
  })

  it("prova: o cadastro mudou desde o dia 1, a prova diz quando e não dá o selo", async () => {
    await montar((f) => {
      separarAgencia(f, [linha("~/code/api-pagamentos", "conta-trabalho", 4)])
      f.dados.auditoria.unshift({ id: 99, em: new Date(Date.now() - 3_600_000).toISOString(), quem: "Administração", acao: "unidade", alvo: "empresa-agencia" })
    })
    await abrir()
    const texto = relatorio().textContent ?? ""
    expect(texto).toContain("O cadastro dos projetos ou das contas mudou 1 vez desde o começo deste mês")
    expect(texto).not.toContain("Todo o uso registrado ficou nas contas do projeto")
  })

  it("prova: histórico lido todo depois do dia 1 (nada anterior) é incompleto, sem selo", async () => {
    await montar((f) => {
      separarAgencia(f, [linha("~/code/api-pagamentos", "conta-trabalho", 4)])
      f.dados.auditoria.splice(0, f.dados.auditoria.length, { id: 1, em: new Date(Date.now() - 3_600_000).toISOString(), quem: "Administração", acao: "config", alvo: "x" })
    })
    await abrir()
    const texto = relatorio().textContent ?? ""
    expect(texto).toContain("não chega ao começo do mês")
    expect(texto).not.toContain("Todo o uso registrado ficou nas contas do projeto")
  })

  it("prova: a leitura do histórico falhou para o administrador, texto próprio e sem selo", async () => {
    const { fonte } = await montar((f) => separarAgencia(f, [linha("~/code/api-pagamentos", "conta-trabalho", 4)]))
    vi.spyOn(fonte, "auditoria").mockRejectedValue(new Error("rede"))
    await abrir()
    const texto = relatorio().textContent ?? ""
    expect(texto).toContain("Não deu para ler o histórico do cadastro")
    expect(texto).not.toContain("só administradores leem")
    expect(texto).not.toContain("Todo o uso registrado ficou nas contas do projeto")
  })

  it("prova: uso sem conta diz que pode ser de conta removida", async () => {
    await montar((f) => separarAgencia(f, [linha("~/code/api-pagamentos", null, 4)]))
    await abrir()
    expect(relatorio().textContent).toContain("sem conta registrada (uso de antes do agente ou de conta removida)")
  })

  it("prova: projeto separado sem uso no mês não ganha o selo", async () => {
    await montar((f) => separarAgencia(f, []))
    await abrir()
    const texto = relatorio().textContent ?? ""
    expect(texto).toContain("Sem uso no mês para conferir")
    expect(texto).not.toContain("Todo o uso registrado ficou nas contas do projeto")
  })

  it("imprime só o relatório: controles fora da impressão", async () => {
    await montar()
    await abrir()
    const imprimir = vi.spyOn(window, "print").mockImplementation(() => {})
    await clicar(botao("Imprimir"))
    expect(imprimir).toHaveBeenCalledTimes(1)
    expect(janela().querySelector("select[name=mes]")?.closest(".print\\:hidden")).not.toBeNull()
    // a regra de impressão no CSS do painel: scripts/impressao.test.mjs
  })
})
