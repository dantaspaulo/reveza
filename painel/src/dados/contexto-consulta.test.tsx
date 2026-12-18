// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it } from "vitest"

import { FonteDemo } from "@/dados/demo"
import { I18nProvider, useT } from "@/i18n"
import { DadosFixos, useConsulta } from "./contexto"

describe("consulta depois de uma gravação", () => {
  it("identifica a leitura nova e não aceita a resposta atrasada da leitura anterior", async () => {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true })
    const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
    const estado = await fonte.carregar()
    const respostas: ((valor: string) => void)[] = []
    let consulta: ReturnType<typeof useConsulta<string>>
    function Tela() {
      consulta = useConsulta(() => new Promise<string>((resolve) => respostas.push(resolve)), [])
      return <span>{consulta.dados}</span>
    }
    const div = document.createElement("div")
    document.body.append(div)
    const raiz = createRoot(div)
    await act(async () => raiz.render(<I18nProvider><DadosFixos fonte={fonte} estado={estado}><Tela /></DadosFixos></I18nProvider>))
    expect(respostas).toHaveLength(1)
    let pedida: number | undefined
    await act(async () => { pedida = consulta.recarregar() })
    expect(pedida).toBe(1)
    expect(respostas).toHaveLength(2)
    await act(async () => respostas[0]!("antigo"))
    expect(consulta!.carregando).toBe(true)
    expect(consulta!.dados).not.toBe("antigo")
    await act(async () => respostas[1]!("atual"))
    expect(consulta!.dados).toBe("atual")
    expect(consulta!.versaoConcluida).toBe(pedida)
    await act(async () => raiz.unmount())
    div.remove()
  })
})

// 0.30.0: "quando mudo o filtro, ele não atualiza. Tenho que atualizar a página". A consulta guardava os dados da
// leitura anterior e os entregava como se fossem do filtro novo até a leitura nova chegar; se ela falhava (90 dias são
// 32 páginas, e o papel do painel tem 8 s por consulta), os números do filtro antigo ficavam na tela para sempre.
describe("consulta com filtro", () => {
  async function montar() {
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { value: true, configurable: true })
    const fonte = new FonteDemo({ atrasoMs: 0, relogio: false })
    const estado = await fonte.carregar()
    const pedidos: { filtro: string; resolve: (v: string) => void; reject: (e: Error) => void }[] = []
    let consulta: ReturnType<typeof useConsulta<string>>
    let mudar: (f: string) => void = () => {}
    let trocarIdioma: () => void = () => {}
    function Tela() {
      const [filtro, setFiltro] = React.useState("30")
      mudar = setFiltro
      const { idioma, setIdioma } = useT()
      trocarIdioma = () => setIdioma(idioma === "en" ? "pt-BR" : "en")
      consulta = useConsulta(
        () => new Promise<string>((resolve, reject) => pedidos.push({ filtro, resolve, reject })),
        [filtro]
      )
      return <span>{consulta.dados}</span>
    }
    const div = document.createElement("div")
    document.body.append(div)
    const raiz = createRoot(div)
    await act(async () => raiz.render(<I18nProvider><DadosFixos fonte={fonte} estado={estado}><Tela /></DadosFixos></I18nProvider>))
    return {
      pedidos,
      consulta: () => consulta!,
      mudar: (f: string) => act(async () => mudar(f)),
      outroIdioma: () => act(async () => trocarIdioma()),
      fim: async () => {
        await act(async () => raiz.unmount())
        div.remove()
      },
    }
  }

  it("ao trocar o filtro, não entrega os números do filtro anterior enquanto o novo não chega", async () => {
    const t = await montar()
    await act(async () => t.pedidos[0]!.resolve("números de 30 dias"))
    expect(t.consulta().dados).toBe("números de 30 dias")
    await t.mudar("90")
    expect(t.pedidos.at(-1)!.filtro).toBe("90")
    expect(t.consulta().carregando).toBe(true)
    expect(t.consulta().dados).toBeNull()
    await act(async () => t.pedidos.at(-1)!.resolve("números de 90 dias"))
    expect(t.consulta().dados).toBe("números de 90 dias")
    expect(t.consulta().carregando).toBe(false)
    await t.fim()
  })

  it("se a leitura do filtro novo falha, mostra o erro e não os números do filtro anterior", async () => {
    const t = await montar()
    await act(async () => t.pedidos[0]!.resolve("números de 30 dias"))
    await t.mudar("90")
    await act(async () => t.pedidos.at(-1)!.reject(new Error("canceling statement due to statement timeout")))
    expect(t.consulta().dados).toBeNull()
    expect(t.consulta().erro?.message).toMatch(/statement timeout/)
    expect(t.consulta().carregando).toBe(false)
    await t.fim()
  })

  it("a releitura do mesmo filtro (a cada 5 minutos ou pedida) mantém os números na tela até a nova chegar", async () => {
    const t = await montar()
    await act(async () => t.pedidos[0]!.resolve("números de 30 dias"))
    await act(async () => { t.consulta().recarregar() })
    expect(t.consulta().carregando).toBe(true)
    expect(t.consulta().dados).toBe("números de 30 dias")
    await act(async () => t.pedidos.at(-1)!.reject(new Error("rede")))
    // falha numa releitura do mesmo filtro: os números seguem (são do mesmo filtro), com o erro ao lado
    expect(t.consulta().dados).toBe("números de 30 dias")
    expect(t.consulta().erro?.message).toBe("rede")
    await t.fim()
  })

  it("voltar ao filtro anterior antes de o novo chegar não mostra a resposta atrasada do outro", async () => {
    const t = await montar()
    await act(async () => t.pedidos[0]!.resolve("números de 30 dias"))
    await t.mudar("90")
    const noventa = t.pedidos.at(-1)!
    await t.mudar("30")
    await act(async () => noventa.resolve("números de 90 dias"))
    expect(t.consulta().dados).not.toBe("números de 90 dias")
    await act(async () => t.pedidos.at(-1)!.resolve("números de 30 dias, de novo"))
    expect(t.consulta().dados).toBe("números de 30 dias, de novo")
    await t.fim()
  })

  it("trocar o idioma relê, mas mantém os números na tela até a releitura chegar (o pedido é o mesmo)", async () => {
    const t = await montar()
    await act(async () => t.pedidos[0]!.resolve("números de 30 dias"))
    const antes = t.pedidos.length
    await t.outroIdioma()
    expect(t.pedidos.length).toBe(antes + 1)
    expect(t.consulta().carregando).toBe(true)
    expect(t.consulta().dados).toBe("números de 30 dias")
    await act(async () => t.pedidos.at(-1)!.resolve("numbers for 30 days"))
    expect(t.consulta().dados).toBe("numbers for 30 days")
    await t.fim()
  })
})
