import { describe, expect, it } from "vitest"

import type { Computador, Evento } from "@/dados/tipos"
import { computadorDaPessoa, fimDoLogin, guardaAteSoltar, lembrarComputador, naOrdemDoLogin } from "./fim-do-login"

const LOGIN = "81f8d17e6e0e8e970db8152eca47a87c"
const pedido = { loginId: LOGIN, computadorId: "pc-a", contaId: "conta-1", email: "x@exemplo.com" }
let id = 0
const ev = (em: string, dados: Evento["dados"], texto = "x@exemplo.com entrou de novo.", tipo: Evento["tipo"] = "conexao"): Evento => ({ id: ++id, em: `2026-12-30T13:${em}Z`, tipo, texto, dados })
const terminou = (em: string, extra: Evento["dados"] = {}) => ev(em, { login_id: LOGIN, estado: "ok", computador: "pc-a", ...extra })
const guardou = (em: string, extra: Evento["dados"] = {}, texto = "x@exemplo.com (Org) conectada.") => ev(em, { conta: "conta-1", computador: "pc-a", organizacao_id: "org", ...extra }, texto)

describe("fimDoLogin: o que os eventos provam", () => {
  it("sem o fim, espera; o começo dele e os eventos dos outros não contam", () => {
    expect(fimDoLogin([], pedido)).toEqual({ fase: "esperando", aviso: null })
    const outros = [
      ev("39:01", { login: LOGIN, computador: "pc-a" }, "Login iniciado para x@exemplo.com."),
      terminou("39:35", { login_id: "outro" }),
      terminou("39:35", { computador: "pc-b" }),
      guardou("39:36"),
    ]
    expect(fimDoLogin(outros, pedido)).toEqual({ fase: "esperando", aviso: null })
  })

  it("terminou no computador, e a nuvem ainda não disse que guardou", () => {
    expect(fimDoLogin([terminou("39:35")], pedido)).toEqual({ fase: "entrou" })
    // o registro de antes do fim, o de outra conta e o de outro computador não provam que este login foi guardado
    for (const falso of [guardou("38:00"), guardou("39:36", { conta: "conta-2" }), guardou("39:36", { computador: "pc-b" })])
      expect(fimDoLogin([falso, terminou("39:35")], pedido)).toEqual({ fase: "entrou" })
  })

  it("guardado: o registro da própria nuvem, que pode ficar segundos antes do fim na ordem de chegada", () => {
    expect(fimDoLogin([guardou("39:36"), terminou("39:35")], pedido)).toEqual({ fase: "guardado" })
    expect(fimDoLogin([terminou("39:35"), guardou("39:31")], pedido)).toEqual({ fase: "guardado" })
    expect(fimDoLogin([guardou("39:36", { organizacao_id: null }), terminou("39:35")], pedido)).toEqual({ fase: "guardado" })
    // o evento do agente sobre a mesma conta não é o registro da nuvem
    const doAgente = ev("39:36", { conta: "conta-1", login: LOGIN, computador: "pc-a" })
    expect(fimDoLogin([doAgente, terminou("39:35")], pedido)).toEqual({ fase: "entrou" })
  })

  it("a conta em uso noutro computador: o login novo espera neste, até a nuvem guardar", () => {
    const espera = (em: string, extra: Evento["dados"] = {}) => terminou(em, { espera: true, ...extra })
    expect(fimDoLogin([espera("39:36"), terminou("39:35")], pedido)).toEqual({ fase: "espera" })
    // os dois saem juntos do computador, e a ordem de chegada pode trocar
    expect(fimDoLogin([terminou("39:36"), espera("39:35")], pedido)).toEqual({ fase: "espera" })
    expect(fimDoLogin([espera("39:36", { login_id: "outro" }), terminou("39:35")], pedido)).toEqual({ fase: "entrou" })
    expect(fimDoLogin([guardou("52:00"), espera("39:36"), terminou("39:35")], pedido)).toEqual({ fase: "guardado" })
  })

  it("conta nova: vale pelo e-mail, inteiro", () => {
    const nova = { ...pedido, contaId: null }
    expect(fimDoLogin([guardou("39:36"), terminou("39:35")], nova)).toEqual({ fase: "guardado" })
    expect(fimDoLogin([guardou("39:36", {}, "outro.x@exemplo.com (Org) conectada."), terminou("39:35")], nova)).toEqual({ fase: "entrou" })
  })

  it("não deu: o motivo que o computador mandou; e o fim mais novo vence", () => {
    const errou = ev("39:35", { login_id: LOGIN, estado: "erro", computador: "pc-a" }, "O login entrou como y@exemplo.com.")
    expect(fimDoLogin([errou], pedido)).toEqual({ fase: "erro", texto: "O login entrou como y@exemplo.com." })
    expect(fimDoLogin([errou, terminou("41:00")], pedido)).toEqual({ fase: "entrou" })
    expect(fimDoLogin([terminou("41:00"), errou], pedido)).toEqual({ fase: "entrou" })
  })

  it("o login que espera o cofre de senhas do computador diz o porquê, o mais novo", () => {
    const aviso = (em: string, texto: string, login = LOGIN) => ev(em, { login, computador: "pc-a" }, texto, "aviso")
    expect(fimDoLogin([aviso("39:35", "um"), aviso("40:35", "dois"), aviso("41:00", "de outro", "z")], pedido)).toEqual({ fase: "esperando", aviso: "dois" })
    expect(fimDoLogin([aviso("39:35", "um"), terminou("41:00")], pedido)).toEqual({ fase: "entrou" })
  })
})

describe("em qual computador o login abre", () => {
  const pc = (id: string) => ({ id, nome: id }) as unknown as Computador
  const [a, b, c] = [pc("a"), pc("b"), pc("c")]

  it("a ordem: em dia, que abre janela, e o deste navegador primeiro", () => {
    const ids = (l: Computador[]) => l.map((x) => x.id).join("")
    expect(ids(naOrdemDoLogin([a, b, c], { atrasado: () => false, abre: {}, daPessoa: null }))).toBe("abc")
    expect(ids(naOrdemDoLogin([a, b, c], { atrasado: () => false, abre: { a: false }, daPessoa: "c" }))).toBe("cba")
    // atrasado vai para o fim, mesmo sendo o da pessoa; e quem não abre janela, só depois de quem abre
    expect(ids(naOrdemDoLogin([a, b, c], { atrasado: (x) => x.id === "c", abre: { a: false }, daPessoa: "c" }))).toBe("bac")
  })

  it("só a partir da 0.34.4 o computador guarda o login novo até a conta ser solta", () => {
    const na = (versao: string | null) => guardaAteSoltar({ id: "a", versao } as unknown as Computador)
    expect([na("0.34.3"), na(null), guardaAteSoltar(undefined)]).toEqual([false, false, false])
    expect([na("0.34.4"), na("0.35.0"), na("1.0.0")]).toEqual([true, true, true])
  })

  it("lembra, neste navegador, onde a pessoa entrou pela janela", () => {
    const guarda = new Map<string, string>()
    const local = { getItem: (k: string) => guarda.get(k) ?? null, setItem: (k: string, v: string) => void guarda.set(k, v) }
    expect(computadorDaPessoa(local)).toBeNull()
    lembrarComputador("pc-a", local)
    expect(computadorDaPessoa(local)).toBe("pc-a")
    const quebrado = { getItem: () => { throw new Error("x") }, setItem: () => { throw new Error("x") } }
    expect(computadorDaPessoa(quebrado)).toBeNull()
    expect(() => lembrarComputador("pc-a", quebrado)).not.toThrow()
  })
})
