import { describe, expect, it } from "vitest"

import type { Comando, Computador } from "@/dados/tipos"

import { computadoresDoLogin, janelaDoLogin, pareceCodigoDoEmail, respostaDoCodigo, urlDeLogin, urlDeLoginAgy } from "./dialogo-login"

describe("urlDeLogin", () => {
  it("abre só o login oficial em https", () => {
    expect(urlDeLogin("https://claude.ai/oauth/authorize?code=true&state=x")).toBe(
      "https://claude.ai/oauth/authorize?code=true&state=x"
    )
    expect(urlDeLogin("https://console.anthropic.com/oauth/authorize")).not.toBeNull()
  })
  it("aceita o login do Claude Code 2.1.29x, em claude.com (o painel jogava fora e a pessoa ficava sem o link)", () => {
    const u = "https://claude.com/cai/oauth/authorize?code=true&client_id=x&response_type=code&state=y"
    expect(urlDeLogin(u)).toBe(u)
    expect(urlDeLogin("https://platform.claude.com/oauth/code/callback")).not.toBeNull()
    expect(urlDeLogin("https://claude.com.exemplo.com/")).toBeNull()
    expect(urlDeLogin("https://exemploclaude.com/")).toBeNull()
  })
  it("recusa o que um computador mal-intencionado mandaria", () => {
    for (const v of [
      "http://claude.ai/oauth",
      "https://claude.ai.exemplo.com/oauth",
      "https://exemploclaude.ai/",
      "https://user:senha@claude.ai/",
      "https://claude.ai:8443/",
      "javascript:alert(1)",
      "https://exemplo.com/?claude.ai",
      42,
      null,
    ])
      expect(urlDeLogin(v)).toBeNull()
  })
})

describe("urlDeLoginAgy (v4)", () => {
  it("abre o endereço do login do Google e a página do código do Antigravity", () => {
    const u = "https://accounts.google.com/o/oauth2/auth?client_id=x&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback"
    expect(urlDeLoginAgy(u)).toBe(u)
    expect(urlDeLoginAgy("https://antigravity.google/oauth-callback?code=4/0x")).not.toBeNull()
  })
  it("os domínios de um provedor não valem para o outro", () => {
    expect(urlDeLoginAgy("https://claude.ai/oauth/authorize")).toBeNull()
    expect(urlDeLogin("https://accounts.google.com/o/oauth2/auth")).toBeNull()
  })
  it("recusa o que um computador mal-intencionado mandaria", () => {
    for (const v of [
      "http://accounts.google.com/o/oauth2/auth",
      "https://accounts.google.com.exemplo.com/",
      "https://exemplogoogle.com/",
      "https://user:senha@accounts.google.com/",
      "https://accounts.google.com:8443/",
      "javascript:alert(1)",
      42,
      null,
    ])
      expect(urlDeLoginAgy(v)).toBeNull()
  })
})

describe("janelaDoLogin", () => {
  it("lê onde o login abriu no computador (agente 0.3.4+)", () => {
    expect(janelaDoLogin({ aberto: true, navegador: "Google Chrome", privado: true })).toEqual({
      aberto: true,
      navegador: "Google Chrome",
      privado: true,
    })
    expect(janelaDoLogin({ aberto: false, navegador: null, privado: false })).toEqual({
      aberto: false,
      navegador: null,
      privado: false,
    })
  })
  it("agente antigo (sem o campo) ou resposta estranha: nada, e o painel diz o texto de sempre", () => {
    for (const v of [undefined, null, "sim", 1, {}, { aberto: "true", privado: true }, { aberto: true }]) expect(janelaDoLogin(v)).toBeNull()
  })
  it("nome de navegador com qualquer coisa além de letras e espaço não aparece", () => {
    expect(janelaDoLogin({ aberto: true, navegador: "<img src=x onerror=alert(1)>", privado: true })?.navegador).toBeNull()
    expect(janelaDoLogin({ aberto: true, navegador: "x".repeat(41), privado: true })?.navegador).toBeNull()
  })
})

// 30/11/2026: o código do e-mail colado no painel. O login respondia "That looks like a verification code" e seguia
// esperando, e o painel só dizia "enviado": parecia que nada acontecia.
describe("pareceCodigoDoEmail", () => {
  it("o código curto, só de números (com espaço ou hífen), é o do e-mail", () => {
    for (const c of ["123456", " 123 456 ", "12-34-56", "8765", "0123456789"]) expect(pareceCodigoDoEmail(c), c).toBe(true)
  })
  it("o código da página (letras, o # do estado, comprido) segue indo", () => {
    for (const c of ["AbC123#xyz789", "a1b2c3", "123", "", "12345678901", "1234567#89"]) expect(pareceCodigoDoEmail(c), c).toBe(false)
  })
})

describe("respostaDoCodigo", () => {
  const cmd = (estado: Comando["estado"], resposta: Record<string, unknown> | null = null): Comando => ({
    id: 9,
    computadorId: "pc",
    acao: "codigo_login",
    estado,
    criadoEm: "2026-11-30T18:00:00Z",
    resposta,
  })
  it("sem comando: nada; pendente ou reservado: esperando o computador", () => {
    expect(respostaDoCodigo(null)).toBeNull()
    expect(respostaDoCodigo(cmd("pendente"))).toEqual({ tipo: "esperando", texto: null })
    expect(respostaDoCodigo(cmd("reservado"))).toEqual({ tipo: "esperando", texto: null })
  })
  it("recusado: o erro que o computador mandou (o do e-mail, o login que terminou)", () => {
    expect(respostaDoCodigo(cmd("recusado", { ok: false, erro: "  Esse é o código do e-mail  " }))).toEqual({ tipo: "erro", texto: "Esse é o código do e-mail" })
    expect(respostaDoCodigo(cmd("recusado", { ok: false, erro: 42 }))).toEqual({ tipo: "erro", texto: null })
    expect(respostaDoCodigo(cmd("expirado"))).toEqual({ tipo: "erro", texto: null })
  })
  it("feito: a resposta do login (agente novo) ou nada (agente antigo, que só dizia ok)", () => {
    expect(respostaDoCodigo(cmd("feito", { ok: true, resposta: "b@x.com entrou de novo." }))).toEqual({ tipo: "ok", texto: "b@x.com entrou de novo." })
    expect(respostaDoCodigo(cmd("feito", { ok: true }))).toEqual({ tipo: "ok", texto: null })
  })
  it("o texto vem de um computador: só texto e no máximo 300 caracteres", () => {
    const r = respostaDoCodigo(cmd("recusado", { erro: "x".repeat(900) }))
    expect(r?.texto?.length).toBe(300)
    expect(respostaDoCodigo(cmd("feito", { resposta: { html: "<b>" } }))).toEqual({ tipo: "ok", texto: null })
  })
})

describe("computadoresDoLogin (0.25.0)", () => {
  const pc = (id: string, provedores?: string[]) => ({ id, nome: id, ...(provedores ? { provedores } : {}) }) as unknown as Computador
  const ligados = [pc("mac", ["claude"]), pc("vps", ["claude", "agy"]), pc("antigo")]
  it("no login do assistente, todos os ligados", () => {
    expect(computadoresDoLogin(ligados, false).map((c) => c.id)).toEqual(["mac", "vps", "antigo"])
  })
  it("no do AGY, só quem diz rodar o agy (o de nuvem antiga não diz: fica fora)", () => {
    expect(computadoresDoLogin(ligados, true).map((c) => c.id)).toEqual(["vps"])
  })
  it("P5 (0.28.0): o Entrar de novo do login comum não oferece quem usa a conta pelo login próprio", () => {
    const comProprio = { ...pc("air", ["claude"]), loginsProprios: [{ contaId: "x", precisaLogin: true, expiraEm: null, gravadoEm: null }] } as unknown as Computador
    const todos = [...ligados, comProprio]
    expect(computadoresDoLogin(todos, false, "x").map((c) => c.id)).toEqual(["mac", "vps", "antigo"])
    expect(computadoresDoLogin(todos, false, "y").map((c) => c.id)).toEqual(["mac", "vps", "antigo", "air"])
    expect(computadoresDoLogin(todos, false).map((c) => c.id)).toEqual(["mac", "vps", "antigo", "air"])
  })
})
