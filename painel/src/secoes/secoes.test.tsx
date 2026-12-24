// Cada seção do painel montada com o que a nuvem entrega de verdade: as linhas no formato das tabelas, passando pelo
// mapeamento da FonteSupabase (dados/supabase.ts), para a pessoa administradora sem as duas etapas na sessão (aal1) e
// com um fator pendente, como na instalação de produção em 12/10/2026. Sem DOM: a renderização do servidor do React
// roda a fase de desenho de cada tela (onde a falta de um campo derruba a seção) e espera o que carrega sob demanda.

import * as React from "react"
import { prerenderToNodeStream } from "react-dom/static"
import { beforeAll, describe, expect, it, vi } from "vitest"

const linhas = vi.hoisted(() => {
  const agora = Date.now()
  const iso = (msAtras: number) => new Date(agora - msAtras).toISOString()
  const H = 3_600_000
  // a janela, o histórico e o resto do navegador que as telas leem ao desenhar
  const ouvinte = { addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
  const g = globalThis as unknown as Record<string, unknown>
  g.window = {
    location: {
      pathname: "/alertas",
      search: "",
      hash: "",
      origin: "https://painel.exemplo",
      href: "https://painel.exemplo/alertas",
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true
    },
    matchMedia: () => ({ matches: false, media: "", ...ouvinte }),
    history: { pushState() {}, replaceState() {} },
    scrollTo() {},
  }
  const guardado = new Map<string, string>()
  g.localStorage = {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => void guardado.set(k, v),
    removeItem: (k: string) => void guardado.delete(k),
  }

  const contas = [
    ["c1", "ana@escritorio-a.exemplo", "Escritório A - Team Startup", "team", "5x", 0, 10],
    ["c2", "bia@escritorio-a.exemplo", "Escritório A - Team Startup", "team", "5x", 0, 20],
    ["c3", "caio@escritorio-a.exemplo", "Escritório A - Team Startup", "team", "5x", 0, 30],
    ["c4", "duda@escritorio-a.exemplo", "Escritório A - Team Startup", "team", "5x", 0, 40],
    ["c5", "edu@escritorio-b.exemplo", "Escritório B Team", "team", null, 1, 50],
    ["c6", "fulano@gmail.com", null, "max", "20x", 2, 60],
  ].map(([id, email, organizacao, plano, nivel, cor, prioridade]) => ({
    id,
    email,
    organizacao,
    plano,
    nivel,
    cor,
    prioridade,
    reserva: false,
    pausada: false,
    agenda: [],
    teto_semana: null,
    precisa_login: false,
    criado_em: iso(9 * 24 * H),
  }))
  const uso_janelas = contas.slice(0, 5).flatMap((c, i) => [
    {
      conta_id: c.id,
      tipo: "five_hour",
      pct: 12 + i * 17,
      reset_em: iso(-2 * H),
      lido_em: iso(60_000),
      fonte: "sessao",
    },
    {
      conta_id: c.id,
      tipo: "seven_day",
      pct: 30 + i * 9,
      reset_em: iso(-80 * H),
      lido_em: iso(60_000),
      fonte: "sessao",
    },
  ])
  const computadores = [
    {
      id: "pc1",
      nome: "Mac mini",
      sistema: "macos",
      versao: "0.1.4",
      visto_em: iso(4_000),
      revogado: false,
      diagnostico: {
        em: Math.floor((agora - 600_000) / 1000),
        conferencias: [{ id: "agente", nome: "Agente", situacao: "ok", detalhe: "versão 0.1.4" }],
      },
      criado_em: iso(8 * 24 * H),
    },
    {
      id: "pc2",
      nome: "MacBook",
      sistema: "macos",
      versao: "0.1.3",
      visto_em: iso(9_000),
      revogado: false,
      diagnostico: null,
      criado_em: iso(7 * 24 * H),
    },
    // os códigos de acesso criados e revogados antes do primeiro contato
    ...["pc3", "pc4"].map((id) => ({
      id,
      nome: "Computador novo",
      sistema: "pendente",
      versao: "",
      visto_em: null,
      revogado: true,
      diagnostico: null,
      criado_em: iso(2 * 24 * H),
    })),
  ]
  const config = [
    ["aviso", 90],
    ["troca", 95],
    ["modo", "limiar"],
    ["auto", true],
    ["rodizio_minutos", 90],
    ["rodizio_ordem", "aleatoria"],
    ["espera_entre_trocas_s", 90],
    ["fuso", "America/Fortaleza"],
    ["intervalo_s", 10],
    ["retomar_terminal", true],
    ["cofre_impressao", "a1b2c3d4"],
    ["alertas_ate", 24],
  ].map(([chave, valor]) => ({ chave, valor }))
  const eventos = [
    {
      id: 41,
      em: iso(5 * 60_000),
      tipo: "troca",
      texto: "Mac mini: bia → ana (limiar)",
      dados: { de: "c2", para: "c1", computador: "pc1", motivo: "limiar" },
    },
    {
      id: 40,
      em: iso(20 * 60_000),
      tipo: "aviso",
      texto: "bia em 91%",
      dados: { conta: "c2", pct: 91, origem: "nuvem" },
    },
    { id: 39, em: iso(H), tipo: "conexao", texto: "MacBook voltou", dados: { computador: "pc2" } },
    { id: 38, em: iso(2 * H), tipo: "info", texto: "computador novo pendente", dados: {} },
  ]
  return {
    agora,
    // o que uma função da nuvem devolve, quando um teste precisa (as outras devolvem lista vazia)
    rpcs: {} as Record<string, unknown[]>,
    tabelas: {
      contas,
      uso_janelas,
      posse: [{ conta_id: "c1", computador_id: "pc1", motivo: "uso", expira_em: iso(-60_000) }],
      computadores,
      atribuicao: [
        { computador_id: "pc1", conta_id: "c1", motivo: "limiar", decidido_em: iso(5 * 60_000) },
        { computador_id: "pc2", conta_id: "c3", motivo: "computador sem conta", decidido_em: iso(H) },
      ],
      config,
      eventos,
      membros: [{ user_id: "u-admin", papel: "admin", nome: null, idioma: "pt-BR", criado_em: iso(9 * 24 * H) }],
      comandos: [
        {
          id: 7,
          computador_id: "pc1",
          acao: "diagnostico",
          estado: "feito",
          criado_em: iso(10 * 60_000),
          resposta: { ok: true },
        },
      ],
      chaves_api: [],
      convites: [],
      alertas: [] as Record<string, unknown>[],
      webhooks_saida: [],
    } as Record<string, Record<string, unknown>[]>,
  }
})

vi.mock("@/dados/cliente", () => {
  // Consulta encadeável do supabase-js (select, order, eq, in, is, gt, or, limit, range, maybeSingle) que resolve com as
  // linhas da tabela; o filtro de membros por user_id devolve uma linha só.
  function consulta(tabela: string) {
    let unica = false
    const q = {
      select: () => q,
      order: () => q,
      eq: () => q,
      in: () => q,
      is: () => q,
      gt: () => q,
      gte: () => q,
      lt: () => q,
      or: () => q,
      limit: () => q,
      range: () => q,
      maybeSingle: () => {
        unica = true
        return q
      },
      then: (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) => {
        const dados = linhas.tabelas[tabela] ?? []
        return Promise.resolve({ data: unica ? (dados[0] ?? null) : dados, error: null }).then(ok, falha)
      },
    }
    return q
  }
  const cliente = {
    from: consulta,
    rpc: async (nome: string) => ({
      data:
        nome === "painel_validade_logins"
          ? [{ conta_id: "c1", expira_em: new Date(linhas.agora + 3 * 864e5).toISOString() }]
          : (linhas.rpcs[nome] ?? []),
      error: null,
    }),
    auth: {
      getUser: async () => ({ data: { user: { id: "u-admin", email: "admin@exemplo.com" } }, error: null }),
      mfa: {
        // um fator começado e não confirmado: a sessão fica em aal1 e o supabase-js não lista o fator em "totp"
        getAuthenticatorAssuranceLevel: async () => ({
          data: { currentLevel: "aal1", nextLevel: "aal1" },
          error: null,
        }),
        listFactors: async () => ({
          data: {
            all: [{ id: "f1", status: "unverified", factor_type: "totp", created_at: "2026-10-11T23:00:00Z" }],
            totp: [],
            phone: [],
          },
          error: null,
        }),
      },
    },
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: async () => {},
  }
  return { supabase: () => cliente, urlSupabase: () => "https://projeto.exemplo.co" }
})

import { AuthDemo } from "@/auth/auth"
import { SessaoProvider } from "@/auth/sessao"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DadosFixos } from "@/dados/contexto"
import { estadoConta } from "@/dados/derivados"
import { FonteSupabase } from "@/dados/supabase"
import type { AgenteOpenBot, Instantaneo } from "@/dados/tipos"
import { I18nProvider } from "@/i18n"
import { classificadorDoRascunho } from "@/lib/agentes"
import type { UnidadeRascunho } from "@/lib/cadastro"
import { pintarPorWorkspace } from "@/lib/cores"
import { SECOES, type IdSecao } from "./rotas"

const TELAS: Record<IdSecao, () => Promise<{ default: React.ComponentType }>> = {
  visao: () => import("./visao-geral"),
  contas: () => import("./contas"),
  computadores: () => import("./computadores"),
  uso: () => import("./uso"),
  empresas: () => import("./empresas"),
  troca: () => import("./troca"),
  alertas: () => import("./alertas"),
  integracoes: () => import("./integracoes"),
  time: () => import("./time"),
  minhaConta: () => import("./minha-conta"),
  comoFunciona: () => import("./como-funciona"),
  saude: () => import("./saude"),
}

/** Desenha a tela inteira (esperando o que carrega sob demanda) e devolve o HTML e os erros de cada pedaço. */
async function desenhar(Tela: React.ComponentType, fonte: FonteSupabase, estado: Instantaneo) {
  const erros: unknown[] = []
  const { prelude } = await prerenderToNodeStream(
    <ThemeProvider>
      <I18nProvider>
        <TooltipProvider>
          <SessaoProvider auth={new AuthDemo()}>
            <DadosFixos fonte={fonte} estado={estado}>
              <Tela />
            </DadosFixos>
          </SessaoProvider>
        </TooltipProvider>
      </I18nProvider>
    </ThemeProvider>,
    { onError: (e) => void erros.push(e) }
  )
  let html = ""
  for await (const pedaco of prelude as unknown as AsyncIterable<unknown>) html += String(pedaco)
  return { html, erros }
}

let fonte: FonteSupabase
let estado: Instantaneo

beforeAll(async () => {
  fonte = new FonteSupabase()
  const lido = await fonte.carregar()
  estado = { ...lido, contas: pintarPorWorkspace(lido.contas) }
})

describe("telas com os dados da produção (admin em aal1, fator pendente, alertas vazios)", () => {
  it("o mapeamento entrega o que a produção tem", () => {
    expect(estado.eu).toMatchObject({ papel: "admin", aal: "aal1", totp: null })
    expect(estado.alertas).toEqual([])
    expect(estado.computadores.filter((c) => c.sistema === "pendente")).toHaveLength(2)
    expect(estado.config).toMatchObject({ fuso: "America/Fortaleza", auto: true, intervaloS: 10 })
  })

  it.each(SECOES.map((s) => s.id))("a seção %s desenha sem erro", async (id) => {
    const { default: Tela } = await TELAS[id]()
    const { html, erros } = await desenhar(Tela, fonte, estado)
    expect(erros).toEqual([])
    expect(html.length).toBeGreaterThan(200)
  })

  it("Alertas vazia mostra o convite para criar o primeiro, com o botão liberado", async () => {
    const { default: Tela } = await TELAS.alertas()
    const { html } = await desenhar(Tela, fonte, estado)
    expect(html).toContain("Nenhum alerta ainda")
    const botoes = [...html.matchAll(/<button([^>]*)>(?:<svg[^]*?<\/svg>)?Novo alerta<\/button>/g)]
    expect(botoes).toHaveLength(2)
    for (const [, atributos] of botoes) expect(atributos).not.toMatch(/\sdisabled=""/)
  })

  it("Alertas com um alerta de cada canal (e um canal que saiu) desenha sem erro", async () => {
    const { default: Tela } = await TELAS.alertas()
    const alertas = [
      { id: "a1", canal: "telegram", destino: { chat_id: "123", vault_id: "v1" }, eventos: ["sem_livre"], ativo: true },
      {
        id: "a2",
        canal: "email",
        destino: { para: "a@exemplo.com", de: "b@exemplo.com", vault_id: "v2" },
        eventos: ["troca", "limite"],
        ativo: false,
      },
      {
        id: "a3",
        canal: "webhook",
        destino: { url: "https://hook.exemplo.com/x", vault_id: "v3" },
        eventos: ["resumo_dia"],
        ativo: true,
      },
      { id: "a4", canal: "push", destino: {}, eventos: ["computador_parado"], ativo: true },
      // canal que já existiu (ntfy) ou que uma versão nova da nuvem crie: a tela não pode cair por causa dele
      {
        id: "a5",
        canal: "ntfy",
        destino: { servidor: "https://ntfy.sh", vault_id: "v5" },
        eventos: ["precisa_login", "evento_novo"],
        ativo: true,
      },
    ]
    linhas.tabelas.alertas = alertas
    try {
      const lido = await fonte.carregar()
      const { html, erros } = await desenhar(Tela, fonte, { ...lido, contas: pintarPorWorkspace(lido.contas) })
      expect(erros).toEqual([])
      expect(html).toContain("hook.exemplo.com")
    } finally {
      linhas.tabelas.alertas = []
    }
  })
})

describe("Troca: usar primeiro a conta que vai renovar (0.22.3)", () => {
  async function desenharTroca(config: Record<string, unknown>[] = []) {
    const antes = linhas.tabelas.config
    linhas.tabelas.config = [...antes.filter((c) => !String(c.chave).startsWith("aproveitar_")), ...config]
    try {
      const lido = await fonte.carregar()
      const { default: Tela } = await TELAS.troca()
      return { ...(await desenhar(Tela, fonte, { ...lido, contas: pintarPorWorkspace(lido.contas) })), lido }
    } finally {
      linhas.tabelas.config = antes
    }
  }
  const interruptor = (html: string) => html.match(/<button[^>]*id="aproveitar"[^>]*>/)?.[0] ?? ""

  it("sem a opção gravada (nuvem de antes da 0051 ou de fábrica): desligada, sem o prazo, e a regra explicada", async () => {
    const { html, erros, lido } = await desenharTroca()
    expect(erros).toEqual([])
    expect(lido.config).toMatchObject({ aproveitarVencer: false, aproveitarHoras: 48 })
    expect(html).toContain("Usar primeiro a conta que vai renovar")
    expect(interruptor(html)).toMatch(/aria-checked="false"/)
    expect(interruptor(html)).not.toMatch(/\sdisabled=""/)
    expect(html).not.toContain("Renova em até")
  })

  it("ligada com 72 horas: o interruptor marcado, o prazo gravado e a condição de quem fica na frente", async () => {
    const { html, erros, lido } = await desenharTroca([
      { chave: "aproveitar_vencer", valor: true },
      { chave: "aproveitar_horas", valor: 72 },
    ])
    expect(erros).toEqual([])
    expect(lido.config).toMatchObject({ aproveitarVencer: true, aproveitarHoras: 72 })
    expect(interruptor(html)).toMatch(/aria-checked="true"/)
    expect(html).toContain("Renova em até")
    expect(html).toContain("72 h")
    expect(html).toContain("A conta preferida deste computador continua primeiro e a de reserva continua por último")
  })
})

describe("Troca: emprestar a conta de um computador fora do ar (0.32.0)", () => {
  async function desenharTroca(config: Record<string, unknown>[] = []) {
    const antes = linhas.tabelas.config
    linhas.tabelas.config = [...antes.filter((c) => c.chave !== "ceder_dormindo"), ...config]
    try {
      const lido = await fonte.carregar()
      const { default: Tela } = await TELAS.troca()
      return { ...(await desenhar(Tela, fonte, { ...lido, contas: pintarPorWorkspace(lido.contas) })), lido }
    } finally {
      linhas.tabelas.config = antes
    }
  }
  const interruptor = (html: string) => html.match(/<button[^>]*id="ceder-dormindo"[^>]*>/)?.[0] ?? ""

  it("sem a opção gravada (nuvem de antes da 0076 ou de fábrica): desligada, com a regra e o que muda ao ligar explicados", async () => {
    const { html, erros, lido } = await desenharTroca()
    expect(erros).toEqual([])
    expect(lido.config.cederDormindo).toBe(false)
    expect(interruptor(html)).toMatch(/aria-checked="false"/)
    expect(interruptor(html)).not.toMatch(/\sdisabled=""/)
    expect(html).toContain("Emprestar a conta de um computador fora do ar")
    expect(html).toContain("a primeira mensagem pode pedir login por alguns segundos")
  })

  it("ligada na nuvem: o interruptor marcado", async () => {
    const { html, erros, lido } = await desenharTroca([{ chave: "ceder_dormindo", valor: true }])
    expect(erros).toEqual([])
    expect(lido.config.cederDormindo).toBe(true)
    expect(interruptor(html)).toMatch(/aria-checked="true"/)
  })
})

describe("Computadores: o cartão de atualizações (Verificar, a escolha de como atualizar sozinho e a trava)", () => {
  const vazioDeConfig = () => linhas.tabelas.config.filter((c) => c.chave !== "atualizar_sozinho" && c.chave !== "atualizacao_vez")
  async function desenharComputadores(config: Record<string, unknown>[] = [], computadores?: Record<string, unknown>[]) {
    const antes = { config: linhas.tabelas.config, computadores: linhas.tabelas.computadores }
    linhas.tabelas.config = [...vazioDeConfig(), ...config]
    if (computadores) linhas.tabelas.computadores = computadores
    try {
      const lido = await fonte.carregar()
      const { default: Tela } = await TELAS.computadores()
      return { ...(await desenhar(Tela, fonte, { ...lido, contas: pintarPorWorkspace(lido.contas) })), lido }
    } finally {
      linhas.tabelas.config = antes.config
      linhas.tabelas.computadores = antes.computadores
    }
  }
  /** O botão de rádio da escolha (Radix): marcado ou não. */
  const marcado = (html: string, modo: string) => {
    const tag = html.match(new RegExp(`<button[^>]*id="atualizar-${modo}"[^>]*>`))?.[0] ?? ""
    return /aria-checked="true"/.test(tag)
  }

  it("a instalação que já estava com a opção ligada (true) aparece em 'De madrugada'; o Verificar aparece liberado", async () => {
    const { html, erros, lido } = await desenharComputadores([{ chave: "atualizar_sozinho", valor: true }])
    expect(erros).toEqual([])
    expect(lido.config.atualizarSozinho).toBe("madrugada")
    expect(marcado(html, "madrugada")).toBe(true)
    expect(marcado(html, "desligada")).toBe(false)
    expect(marcado(html, "assim_que_sair")).toBe(false)
    expect(html).toContain("De madrugada (3h às 5h)")
    expect(html).toContain("Assim que sair")
    const [botao] = [...html.matchAll(/<button([^>]*)>(?:<svg[^]*?<\/svg>)?Verificar atualização<\/button>/g)]
    expect(botao).toBeDefined()
    expect(botao![1]).not.toMatch(/\sdisabled=""/)
  })

  it("sem a opção gravada (a produção de 12/10): 'Desligada'; 'assim_que_sair' gravado aparece marcado", async () => {
    expect(marcado((await desenharComputadores()).html, "desligada")).toBe(true)
    expect(marcado((await desenharComputadores([{ chave: "atualizar_sozinho", valor: "assim_que_sair" }])).html, "assim_que_sair")).toBe(true)
  })

  /** Os computadores da produção com o agente da 0.2.1 (entendem o "assim que sair"). */
  const comAgenteNovo = () =>
    linhas.tabelas.computadores.map((c) =>
      c.id === "pc1" || c.id === "pc2"
        ? { ...c, diagnostico: { em: Math.floor(Date.now() / 1000), conferencias: [], assimQueSair: true } }
        : c
    )
  async function verificouComVersaoNova() {
    const { comecarConferencia, guardarLeitura } = await import("@/lib/atualizar")
    comecarConferencia({ pc1: 501, pc2: 502 })
    for (const [id, pc] of [[501, "pc1"], [502, "pc2"]] as const) {
      guardarLeitura({
        id,
        computadorId: pc,
        acao: "atualizar",
        estado: "feito",
        criadoEm: new Date().toISOString(),
        resposta: { ok: true, conferido: true, atual: "0.1.4", mais_nova: "0.2.1", nova: true, atualizando: null, precisa_nuvem: false },
      })
    }
  }

  it("o Verificar achou versão nova, mas os computadores são de antes da 0.2.1: com 'Assim que sair', o Atualizar todos fica para eles", async () => {
    const { limparConferencia } = await import("@/lib/atualizar")
    await verificouComVersaoNova()
    try {
      const { html, erros } = await desenharComputadores([{ chave: "atualizar_sozinho", valor: "assim_que_sair" }])
      expect(erros).toEqual([])
      expect(html).toContain("Versão 0.2.1 disponível para 2 computador(es).")
      expect(html).toContain("numa versão anterior à 0.2.1 só se atualizam sozinhos de madrugada")
      expect(html).toMatch(/Atualizar todos \(2\)/)
    } finally {
      limparConferencia()
    }
  })

  it("o Verificar achou versão nova com 'Assim que sair': eles começam sozinhos, com o andamento, sem o Atualizar todos", async () => {
    const { limparConferencia } = await import("@/lib/atualizar")
    await verificouComVersaoNova()
    try {
      const vez = { computador: "pc1", de: "0.1.4", para: "0.2.1", desde: new Date().toISOString(), estado: "em_andamento" }
      const { html, erros } = await desenharComputadores(
        [
          { chave: "atualizar_sozinho", valor: "assim_que_sair" },
          { chave: "atualizacao_vez", valor: vez },
        ],
        comAgenteNovo()
      )
      expect(erros).toEqual([])
      expect(html).toContain("Versão 0.2.1 disponível para 2 computador(es).")
      expect(html).toContain("eles começam sozinhos, um computador por vez")
      expect(html).toContain("0 de 2 na 0.2.1")
      expect(html).toContain("esperando a vez")
      expect(html).not.toMatch(/Atualizar todos \(/)
    } finally {
      limparConferencia()
    }
  })

  it("a versão nova precisa da nuvem primeiro: o cartão manda usar o Atualizar a nuvem", async () => {
    const computadores = linhas.tabelas.computadores.map((c) =>
      c.id === "pc1"
        ? {
            ...c,
            diagnostico: {
              em: Math.floor(Date.now() / 1000),
              conferencias: [],
              versaoNova: "0.2.1",
              precisaNuvem: { para: "0.2.1" },
            },
          }
        : c
    )
    const { html, erros } = await desenharComputadores([{ chave: "atualizar_sozinho", valor: "assim_que_sair" }], computadores)
    expect(erros).toEqual([])
    expect(html).toContain("A versão 0.2.1 precisa da nuvem atualizada primeiro: use Atualizar a nuvem, acima.")
    expect(html).toContain("esperando a nuvem")
  })

  /** O texto da linha "Nuvem e painel" (o parágrafo de estado dela). */
  const linhaNuvem = (html: string) => html.match(/Nuvem e painel<\/span>[\s\S]*?<p[^>]*role="status"[^>]*>([\s\S]*?)<\/p>/)?.[1]?.replace(/<[^>]+>/g, "") ?? ""
  // o svg do ícone (ou do spinner) não atravessa outro botão: o atributo capturado é o do próprio Atualizar a nuvem
  const botaoNuvem = (html: string) => html.match(/<button([^>]*)>(?:<svg(?:(?!<button)[^])*?<\/svg>)?Atualizar a nuvem<\/button>/)

  it("Nuvem e painel, na produção de 12/10 (nuvem de antes da 0.3.0): diz o que fazer, com o botão liberado para o administrador", async () => {
    const { html, erros, lido } = await desenharComputadores()
    expect(erros).toEqual([])
    expect(lido.config.nuvem?.versao).toBeNull()
    expect(linhaNuvem(html)).toContain("A nuvem ainda não sabe a versão dela (instalação de antes da 0.3.0)")
    expect(html).toContain("npx github:dantaspaulo/reveza --atualizar")
    const botao = botaoNuvem(html)
    expect(botao).not.toBeNull()
    expect(botao![1]).not.toMatch(/\sdisabled=""/)
  })

  it("Nuvem e painel em dia: as versões, e a atualização completa desligada com o comando de ligar", async () => {
    const { html, erros } = await desenharComputadores([
      { chave: "nuvem_versao", valor: "0.3.0" },
      { chave: "publicado", valor: { funcoes: "0.3.0", painel: "0.3.0" } },
      { chave: "nuvem_atualizacao", valor: { estado: "atualizada", de: "0.2.1", para: "0.3.0", desde: new Date().toISOString() } },
    ])
    expect(erros).toEqual([])
    expect(html).toContain("Nuvem 0.3.0 · funções 0.3.0 · painel 0.3.0")
    expect(linhaNuvem(html)).toBe("Nuvem e painel em dia na 0.3.0.")
    expect(html).toContain("Atualização completa desligada: funções e painel novos pedem o passo manual.")
    expect(html).toContain("reveza atualizacao-completa ligar")
  })

  it("a versão da nuvem mexe só no painel, sem a atualização completa: o passo manual, dizendo o que mudou", async () => {
    const { html, erros } = await desenharComputadores([
      { chave: "nuvem_versao", valor: "0.3.1" },
      { chave: "publicado", valor: { funcoes: "0.3.0", painel: "0.3.0" } },
      { chave: "impressoes", valor: { "0.3.0": { funcoes: "f1", painel: "p1" }, "0.3.1": { funcoes: "f1", painel: "p2" } } },
    ])
    expect(erros).toEqual([])
    expect(linhaNuvem(html)).toContain("A nuvem já está na 0.3.1, mas o painel ainda não: sem a atualização completa, funções e painel não vão junto com a nuvem")
    // os dois caminhos, com o de ligar a atualização completa primeiro (vale para as próximas versões), uma vez cada
    const completa = html.indexOf("reveza atualizacao-completa ligar")
    expect(completa).toBeGreaterThan(-1)
    expect(completa).toBeLessThan(html.indexOf("npx github:dantaspaulo/reveza --atualizar"))
    expect(html.match(/reveza atualizacao-completa ligar/g)).toHaveLength(1)
  })

  it("a atualização da nuvem parou: o motivo, e o botão tenta de novo", async () => {
    const { html, erros } = await desenharComputadores([
      { chave: "nuvem_versao", valor: "0.3.0" },
      { chave: "publicado", valor: { funcoes: "0.3.0", painel: "0.3.0" } },
      {
        chave: "nuvem_atualizacao",
        valor: { estado: "falhou", de: "0.3.0", para: "0.3.1", desde: new Date().toISOString(), motivo: "a migração 0023_x.sql não entrou (nada dela ficou): erro" },
      },
    ])
    expect(erros).toEqual([])
    expect(linhaNuvem(html)).toContain("A atualização da nuvem para a 0.3.1 parou: a migração 0023_x.sql não entrou (nada dela ficou): erro.")
    expect(botaoNuvem(html)![1]).not.toMatch(/\sdisabled=""/)
  })

  it("atualização completa ligada e um computador publicando: o nome dele, e o Desligar para o administrador", async () => {
    const { html, erros } = await desenharComputadores([
      { chave: "nuvem_versao", valor: "0.3.1" },
      { chave: "publicado", valor: { funcoes: "0.3.0", painel: "0.3.0" } },
      { chave: "atualizacao_completa", valor: { ligada: true, em: new Date().toISOString(), computador: "pc1" } },
      { chave: "publicacao_vez", valor: { computador: "pc1", para: "0.3.1", desde: new Date().toISOString(), estado: "em_andamento" } },
    ])
    expect(erros).toEqual([])
    const nome = linhas.tabelas.computadores.find((c) => c.id === "pc1")?.nome as string
    expect(linhaNuvem(html)).toContain(`Publicando as funções e o painel da 0.3.1 em ${nome}`)
    expect(html).toContain("Atualização completa ligada")
    expect(html).toMatch(/>Desligar<\/button>/)
    expect(botaoNuvem(html)![1]).toMatch(/\sdisabled=""/)
  })

  it("todos na versão mais nova depois do Verificar", async () => {
    const { comecarConferencia, guardarLeitura, limparConferencia } = await import("@/lib/atualizar")
    comecarConferencia({ pc1: 601 })
    guardarLeitura({
      id: 601,
      computadorId: "pc1",
      acao: "atualizar",
      estado: "feito",
      criadoEm: new Date().toISOString(),
      resposta: { ok: true, conferido: true, atual: "0.1.4", mais_nova: "0.1.4", nova: false, atualizando: null, precisa_nuvem: false },
    })
    try {
      const computadores = linhas.tabelas.computadores.map((c) => (c.id === "pc2" ? { ...c, versao: "0.1.4" } : c))
      const { html } = await desenharComputadores([], computadores)
      expect(html).toContain("Todos na versão mais nova (0.1.4).")
    } finally {
      limparConferencia()
    }
  })
})

describe("a caixa da tela quebrada", () => {
  async function caixa(erro: unknown) {
    const { SecaoQuebrou } = await import("@/App")
    const Tela = () => <SecaoQuebrou erro={erro} componentes={"\n    at Alertas"} aoTentar={() => {}} />
    return (await desenhar(Tela, fonte, estado)).html
  }

  it("mostra a mensagem do erro, tentar de novo e copiar detalhes", async () => {
    const html = await caixa(new TypeError("Cannot read properties of undefined (reading 'map')"))
    expect(html).toContain("Esta tela encontrou um dado que não soube mostrar")
    expect(html).toContain("Cannot read properties of undefined (reading &#x27;map&#x27;)")
    expect(html).toContain("Tentar de novo")
    expect(html).toContain("Copiar detalhes")
  })

  it("pedaço do build de uma versão anterior: pede para recarregar a página", async () => {
    const html = await caixa(
      new TypeError("Failed to fetch dynamically imported module: https://painel.exemplo/assets/alertas-5U9JIrVV.js")
    )
    expect(html).toContain("Saiu uma versão nova do painel")
    expect(html).toContain("Recarregar a página")
    expect(html).not.toContain("Tentar de novo")
    expect(html).toContain("Copiar detalhes")
  })
})

describe("Computadores: o cartão do assistente de código (a versão de cada computador e a escolha de como ele se atualiza)", () => {
  const segundos = (ms: number) => Math.floor((Date.now() - ms) / 1000)
  /** O diagnóstico como o agente 0.8.0 manda: a versão do assistente num campo próprio. */
  const comAssistente = (versao: string, extra: Record<string, unknown> = {}) => ({
    em: segundos(60_000),
    conferencias: [{ id: "assistente", nome: "Assistente de código", situacao: "ok", detalhe: `versão ${versao}`, valor: versao }],
    assistente: { versao, modo: "padrao", autoDesligado: null, atualizando: false, ultima: null, ...extra },
  })
  async function desenharAssistente(diags: Record<string, unknown>, config: Record<string, unknown>[] = []) {
    const antes = { config: linhas.tabelas.config, computadores: linhas.tabelas.computadores }
    linhas.tabelas.config = [...linhas.tabelas.config.filter((c) => c.chave !== "assistente_atualizar"), ...config]
    linhas.tabelas.computadores = linhas.tabelas.computadores.map((c) => (String(c.id) in diags ? { ...c, diagnostico: diags[String(c.id)] } : c))
    try {
      const lido = await fonte.carregar()
      const { default: Tela } = await TELAS.computadores()
      return { ...(await desenhar(Tela, fonte, { ...lido, contas: pintarPorWorkspace(lido.contas) })), lido }
    } finally {
      linhas.tabelas.config = antes.config
      linhas.tabelas.computadores = antes.computadores
    }
  }
  const marcado = (html: string, modo: string) =>
    /aria-checked="true"/.test(html.match(new RegExp(`<button[^>]*id="assistente-${modo}"[^>]*>`))?.[0] ?? "")

  it("dois computadores em versões diferentes: a mais nova, quem está atrás e o Atualizar os atrasados; de fábrica, o jeito do assistente", async () => {
    const { html, erros, lido } = await desenharAssistente({ pc1: comAssistente("2.1.301"), pc2: comAssistente("2.1.293") })
    expect(erros).toEqual([])
    expect(lido.config.assistenteAtualizar).toBe("padrao")
    expect(html).toContain("Assistente de código")
    expect(html).toContain("Versões diferentes: a do computador mais adiantado é a 2.1.301")
    expect(html).toContain("2.1.293")
    expect(html).toContain("atrás")
    expect(html).toMatch(/Atualizar os atrasados \(1\)/)
    expect(marcado(html, "padrao")).toBe(true)
    expect(marcado(html, "sozinho")).toBe(false)
  })

  it("todos na mesma versão: o resumo diz qual, sem o Atualizar os atrasados", async () => {
    const { html } = await desenharAssistente({ pc1: comAssistente("2.1.301"), pc2: comAssistente("2.1.301") })
    expect(html).toContain("Todos na versão 2.1.301")
    expect(html).not.toMatch(/Atualizar os atrasados/)
  })

  it("agente de antes da 0.8.0: a versão vem do texto do diagnóstico, e o Atualizar fica desligado com o motivo", async () => {
    const antigo = { em: segundos(60_000), conferencias: [{ id: "assistente", nome: "Assistente de código", situacao: "ok", detalhe: "versão 2.1.290" }] }
    const { html } = await desenharAssistente({ pc1: comAssistente("2.1.301"), pc2: antigo })
    expect(html).toContain("2.1.290")
    expect(html).toContain("Atualize o agente deste computador para atualizar o assistente pelo painel.")
    // um atrasado só, mas sem o agente novo: o Atualizar os atrasados não aparece para ele
    expect(html).not.toMatch(/Atualizar os atrasados/)
  })

  it("a escolha gravada aparece marcada, e a falha da última atualização aparece com o erro", async () => {
    const falhou = comAssistente("2.1.293", { ultima: { em: new Date().toISOString(), ok: false, de: "2.1.293", para: "2.1.293", sozinho: true, erro: "Error: Failed to install native update" } })
    const { html, lido } = await desenharAssistente({ pc1: comAssistente("2.1.301"), pc2: falhou }, [{ chave: "assistente_atualizar", valor: "manual" }])
    expect(lido.config.assistenteAtualizar).toBe("manual")
    expect(marcado(html, "manual")).toBe(true)
    expect(html).toContain("Não atualizou: Error: Failed to install native update")
  })
})

describe("Contas: a conta sem o modelo de um computador e a semana do Fable (relato de 22/10/2026)", () => {
  const H = 3_600_000
  const daqui = (ms: number) => new Date(Date.now() + ms).toISOString()
  async function desenharCom(tela: "contas" | "visao") {
    const antes = { janelas: linhas.tabelas.uso_janelas, semModelo: linhas.tabelas.contas_sem_modelo }
    linhas.tabelas.contas_sem_modelo = [
      { conta_id: "c2", computador_id: "pc1", modelo: "claude-fable-5-1", ate: daqui(3 * H) },
      // a que já venceu não aparece
      { conta_id: "c4", computador_id: "pc1", modelo: "claude-fable-5-1", ate: daqui(-H) },
    ]
    // c3: a Anthropic só manda a semana do Fable; c4: só a janela de 5 horas
    linhas.tabelas.uso_janelas = [
      ...antes.janelas.filter((j) => !((j.conta_id === "c3" || j.conta_id === "c4") && j.tipo === "seven_day")),
      { conta_id: "c3", tipo: "seven_day_fable", pct: 21, reset_em: daqui(60 * H), lido_em: daqui(-60_000), fonte: "api" },
    ]
    try {
      const lido = await fonte.carregar()
      const { default: Tela } = await TELAS[tela]()
      return { ...(await desenhar(Tela, fonte, { ...lido, contas: pintarPorWorkspace(lido.contas) })), lido }
    } finally {
      linhas.tabelas.uso_janelas = antes.janelas
      if (antes.semModelo) linhas.tabelas.contas_sem_modelo = antes.semModelo
      else delete linhas.tabelas.contas_sem_modelo
    }
  }

  it("Contas: a marca que vale aparece na conta, com o computador e a hora; a vencida não; e a semana do Fable", async () => {
    const { html, erros, lido } = await desenharCom("contas")
    expect(erros).toEqual([])
    expect(lido.contas.find((c) => c.id === "c2")!.semModelo).toHaveLength(1)
    expect(lido.contas.find((c) => c.id === "c4")!.semModelo).toHaveLength(0)
    expect(html).toMatch(/sem o Fable 5\.1 em Mac mini até \d{2}:\d{2}/)
    expect(html.match(/sem o Fable 5\.1/g)).toHaveLength(2) // a tabela e o cartão do celular, da mesma conta
    // a semana do Fable virou barra embaixo da semana (pedido do Paulo, 10/11/2026), na tabela e no cartão do celular
    expect(html).toMatch(/aria-valuenow="21" aria-label="Fable"/)
    expect(html).toMatch(/aria-valuenow="21" aria-label="Semana, Fable"/)
    expect(html.match(/aria-label="(Semana, )?Fable"/g)).toHaveLength(2) // só a c3 tem a semana do Fable
    expect(html).not.toContain("semana do Fable:")
    // a nota que diz que não é cota a mais, uma vez embaixo da lista
    expect(html.match(/<span>A barra do Fable mostra/g)).toHaveLength(1)
    expect(html).toContain("Não é cota a mais: o Fable também gasta a semana da conta")
  })

  it("Contas: a tabela rola para o lado com a barra à vista, sem passar da altura da tela (pedido do Paulo, 18/12/2026)", async () => {
    const { html, erros } = await desenharCom("contas")
    expect(erros).toEqual([])
    // a caixa vai até a altura da tela e rola nos dois sentidos: a barra de ir para o lado não fica lá no fim da lista
    expect(html.match(/data-slot="table-container" class="[^"]*"/g)).toEqual([
      'data-slot="table-container" class="relative w-full rolagem-visivel max-h-[calc(100dvh-10rem)] overflow-auto"',
    ])
    // o cabeçalho fica parado em cima enquanto a lista rola
    expect(html).toMatch(/data-slot="table-header" class="[^"]*\[&amp;_th\]:sticky [^"]*\[&amp;_th\]:top-0/)
    // a nota do Estado quebra a linha, em vez de alargar a coluna e empurrar as outras para fora: em toda linha
    const linhas = html.match(/<tr data-slot="table-row"[^>]*id="conta-/g) ?? []
    expect(linhas.length).toBeGreaterThan(0)
    expect(html.match(/<td [^>]*><div class="max-w-60 whitespace-normal">/g)).toHaveLength(linhas.length)
  })

  it("as outras tabelas seguem como antes: só rolam para o lado", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server")
    const { Table } = await import("@/components/ui/table")
    const html = renderToStaticMarkup(<Table />)
    expect(html).toContain('data-slot="table-container" class="relative w-full overflow-x-auto"')
  })

  it("Visão geral: o cartão do computador mostra a semana do Fable da conta em uso", async () => {
    const { html, erros } = await desenharCom("visao")
    expect(erros).toEqual([])
    // o MacBook está na c3, a única com a semana do Fable
    expect(html.match(/aria-valuenow="21" aria-label="Semana, Fable"/g)).toHaveLength(1)
  })

})

describe("Computadores: renomear (pedido de um usuário, 22/10/2026)", () => {
  it("cada computador tem o botão de renomear, com o nome dele no rótulo", async () => {
    const lido = await fonte.carregar()
    const { default: Tela } = await TELAS.computadores()
    const { html, erros } = await desenhar(Tela, fonte, { ...lido, contas: pintarPorWorkspace(lido.contas) })
    expect(erros).toEqual([])
    expect(html).toContain('aria-label="Renomear Mac mini"')
    expect(html).toContain('aria-label="Renomear MacBook"')
  })

  it("o nome dado no painel chega da nuvem (nome_do_painel)", async () => {
    const antes = linhas.tabelas.computadores
    linhas.tabelas.computadores = antes.map((c) => (c.id === "pc1" ? { ...c, nome: "Notebook da Ana", nome_do_painel: true } : c))
    try {
      const lido = await fonte.carregar()
      const pc = lido.computadores.find((c) => c.id === "pc1")!
      expect(pc.nome).toBe("Notebook da Ana")
      expect(pc.nomeDoPainel).toBe(true)
      expect(lido.computadores.find((c) => c.id === "pc2")!.nomeDoPainel).toBe(false)
    } finally {
      linhas.tabelas.computadores = antes
    }
  })
})

describe("Contas: a conta saindo do Reveza e o ritmo da semana (0.13.0)", () => {
  it("a conta removida mostra quando sai e o botão de desfazer; a que gasta rápido na semana ganha o selo", async () => {
    const antes = linhas.tabelas.contas
    const saiEm = new Date(Date.now() + 9 * 60_000).toISOString()
    linhas.tabelas.contas = antes.map((c) => (c.id === "c2" ? { ...c, pausada: true, sai_em: saiEm } : c))
    try {
      const lido = await fonte.carregar()
      expect(lido.contas.find((c) => c.id === "c2")!.saiEm).toBe(saiEm)
      expect(lido.contas.find((c) => c.id === "c1")!.saiEm).toBe(null)
      const { default: Tela } = await TELAS.contas()
      const { html, erros } = await desenhar(Tela, fonte, { ...lido, contas: pintarPorWorkspace(lido.contas) })
      expect(erros).toEqual([])
      // a tabela e o cartão do celular, da mesma conta
      expect(html.match(/Sai do Reveza /g)).toHaveLength(2)
      expect(html.match(/>Desfazer</g)).toHaveLength(2)
      expect(html).toContain("Saindo")
      // c5: 66% da semana com 52% dela passada; nesse ritmo acaba antes de renovar
      expect(html.match(/Gastando rápido/g)).toHaveLength(2)
    } finally {
      linhas.tabelas.contas = antes
    }
  })
})

describe("Contas: o provedor (v3) — o mesmo e-mail no Claude e no agy", () => {
  it("a nuvem devolve a conta do agy e a atribuição dela; a tela mostra o selo dos dois e o filtro", async () => {
    const atras = (ms: number) => new Date(Date.now() - ms).toISOString()
    const antes = { contas: linhas.tabelas.contas, atribuicao: linhas.tabelas.atribuicao, janelas: linhas.tabelas.uso_janelas }
    // a conta do agy com o e-mail da c1 (ana@escritorio-a.exemplo), sem organização nem plano, e a atribuição dela
    // no Mac mini — ao lado da do Claude (a c1), sem mexer nela
    linhas.tabelas.contas = [
      ...antes.contas,
      {
        id: "c7",
        email: "ana@escritorio-a.exemplo",
        organizacao: null,
        plano: null,
        nivel: null,
        cor: 3,
        prioridade: 15,
        reserva: false,
        pausada: false,
        agenda: [],
        teto_semana: null,
        precisa_login: false,
        provedor: "agy",
        criado_em: atras(2 * 24 * 3_600_000),
      },
    ]
    linhas.tabelas.atribuicao = [
      ...antes.atribuicao,
      { computador_id: "pc1", conta_id: "c7", motivo: "limiar", decidido_em: atras(3_600_000), provedor: "agy" },
    ]
    try {
      const lido = await fonte.carregar()
      const agy = lido.contas.find((c) => c.id === "c7")
      expect(agy).toMatchObject({ email: "ana@escritorio-a.exemplo", provedor: "agy" })
      expect(lido.contas.find((c) => c.id === "c1")?.provedor).toBe("claude")
      const mini = lido.computadores.find((c) => c.id === "pc1")
      expect(mini?.atribuicao?.contaId).toBe("c1")
      expect(mini?.atribuicaoAgy?.contaId).toBe("c7")
      expect(lido.computadores.find((c) => c.id === "pc2")?.atribuicaoAgy).toBe(null)
      const { default: Tela } = await TELAS.contas()
      const { html, erros } = await desenhar(Tela, fonte, { ...lido, contas: pintarPorWorkspace(lido.contas) })
      expect(erros).toEqual([])
      // o selo nas duas contas de mesmo e-mail (tabela e cartão do celular): a do agy aparece com AGY e as do
      // Claude com Claude, para não confundir as linhas (o filtro também traz os dois nomes)
      expect(html.match(/>AGY</g)?.length).toBeGreaterThanOrEqual(2)
      expect(html.match(/>Assistente</g)?.length).toBeGreaterThanOrEqual(2)
      // o filtro por assistente, com as três escolhas
      expect(html).toContain("Mostrar")
      expect(html).toContain("Todas")
    } finally {
      linhas.tabelas.contas = antes.contas
      linhas.tabelas.atribuicao = antes.atribuicao
      linhas.tabelas.uso_janelas = antes.janelas
    }
  })
})

describe("Contas e Projetos: o projeto de cada conta e o projeto novo num computador (0.20.2, pedido do Paulo, 24/11/2026)", () => {
  const un = (id: string, campos: Partial<UnidadeRascunho>): UnidadeRascunho => ({
    id,
    novo: false,
    nome: id,
    pai: null,
    cor: 0,
    modo: "desligado",
    contas: [],
    pastas: [],
    titulos: [],
    ...campos,
  })

  it("Contas: a coluna Projeto fica no lugar da prioridade, e as regras de fábrica não aparecem", async () => {
    const { default: Tela } = await TELAS.contas()
    const { html, erros } = await desenhar(Tela, fonte, estado)
    expect(erros).toEqual([])
    expect(html).toMatch(/<th[^>]*>Projeto<\/th>/)
    expect(html).not.toMatch(/Prioridade \d+/)
    expect(html).not.toContain(">Regras<")
    expect(html).not.toContain("Qualquer hora")
    // o cadastro chega depois de desenhar: a coluna diz que está lendo, na tabela e no cartão do celular das 6 contas
    expect(html.match(/Lendo os projetos/g)).toHaveLength(12)
  })

  it("Contas: cada projeto da conta, onde roda e o modo, com o Alocar; a conta de fora diz que não está em nenhum", async () => {
    const { ProjetoDaConta } = await import("./contas")
    const lista = [
      un("e1", { nome: "Escritório A", modo: "ligado", contas: ["c1"], computadores: ["pc1"] }),
      un("e2", { nome: "Site", pai: "e1", modo: null, contas: ["c1"] }),
      un("e3", { nome: "Escritório B", contas: ["c5"], computadores: null }),
    ]
    const conta = (id: string) => estado.contas.find((c) => c.id === id)!
    const Tres = () => (
      <>
        <ProjetoDaConta conta={conta("c1")} lista={lista} falhou={false} aoAlocar={() => {}} />
        <ProjetoDaConta conta={conta("c2")} lista={lista} falhou={false} aoAlocar={() => {}} />
        <ProjetoDaConta conta={conta("c5")} lista={lista} falhou={false} aoAlocar={() => {}} />
      </>
    )
    const { html, erros } = await desenhar(Tres, fonte, estado)
    expect(erros).toEqual([])
    expect(html).toContain(">Escritório A<")
    expect(html).toContain(">Escritório A / Site<")
    // o subprojeto roda onde o projeto roda
    expect(html.match(/Mac mini · Ligado/g)).toHaveLength(2)
    expect(html).toContain("todos os computadores · Desligado")
    expect(html.match(/Em nenhum projeto/g)).toHaveLength(1)
    expect(html.match(/>Alocar</g)).toHaveLength(3)
  })

  it("Contas: sem conseguir ler os projetos, diz isso, oferece tentar de novo e não oferece o Alocar", async () => {
    const { ProjetoDaConta } = await import("./contas")
    const Uma = () => (
      <ProjetoDaConta conta={estado.contas[0]!} lista={null} falhou aoAlocar={() => {}} aoRepetir={() => {}} />
    )
    const { html, erros } = await desenhar(Uma, fonte, estado)
    expect(erros).toEqual([])
    expect(html).toContain("Não consegui ler os projetos")
    expect(html).toContain(">Tentar de novo<")
    expect(html).not.toContain(">Alocar<")
  })

  it("Contas: o Alocar diz de qual conta é e fica travado na conta que está saindo do Reveza", async () => {
    const { ProjetoDaConta } = await import("./contas")
    const conta = estado.contas[0]!
    const lista = [un("e1", { nome: "Escritório A" })]
    const botao = (html: string) => html.match(/<button[^>]*aria-label="Alocar [^"]*"[^>]*>/)?.[0] ?? ""
    const Normal = () => <ProjetoDaConta conta={conta} lista={lista} falhou={false} aoAlocar={() => {}} />
    const normal = await desenhar(Normal, fonte, estado)
    expect(normal.erros).toEqual([])
    expect(botao(normal.html)).toContain(`aria-label="Alocar ${conta.email}"`)
    expect(botao(normal.html)).not.toContain('disabled=""')
    const saindo = { ...conta, saiEm: "2026-11-24T12:00:00.000Z" }
    const Saindo = () => <ProjetoDaConta conta={saindo} lista={lista} falhou={false} aoAlocar={() => {}} />
    expect(botao((await desenhar(Saindo, fonte, estado)).html)).toContain('disabled=""')
  })

  it("Projetos: o botão diz em qual computador o projeto novo nasce", async () => {
    const { default: Tela } = await TELAS.empresas()
    const { html, erros } = await desenhar(Tela, fonte, estado)
    expect(erros).toEqual([])
    expect(html).toContain("Novo projeto em Mac mini")
  })

  it("Projetos: \"Todos\" só aparece, marcado e em destaque, no projeto que já roda em todos os computadores", async () => {
    const { RodaEm } = await import("./empresas")
    type Edicao = import("./empresas").Edicao
    // só o que o "Roda em" usa da edição
    const e = {
      computador: "pc1",
      computadores: estado.computadores.filter((c) => !c.revogado),
      pode: true,
      escolherComputadores: () => {},
    } as unknown as Edicao
    const Antigo = () => <RodaEm u={un("e1", { nome: "Antigo", computadores: null })} e={e} />
    const antigo = await desenhar(Antigo, fonte, estado)
    expect(antigo.erros).toEqual([])
    expect(antigo.html).toMatch(/aria-pressed="true"[^>]*>Todos<\/button>/)
    expect(antigo.html).toContain("Toque nos computadores em que ele deve rodar.")
    expect(antigo.html).toMatch(/<p class="[^"]*text-atencao[^"]*">Vale em todos os computadores/)
    const Novo = () => <RodaEm u={un("e2", { nome: "Novo", novo: true, computadores: ["pc1"] })} e={e} />
    const novo = await desenhar(Novo, fonte, estado)
    expect(novo.erros).toEqual([])
    expect(novo.html).not.toContain(">Todos</button>")
    expect(novo.html).toContain(">Mac mini</button>")
  })

  it("Projetos: o aviso diz quais projetos rodam em todos os computadores, e some com um computador só", async () => {
    const { AvisoEmTodos } = await import("./empresas")
    const lista = [
      un("e1", { nome: "Escritório A", computadores: null }),
      un("e2", { nome: "Site", pai: "e1", modo: null }),
      un("e3", { nome: "Escritório B", computadores: ["pc1"] }),
    ]
    const Dois = () => <AvisoEmTodos lista={lista} ativos={["pc1", "pc2"]} />
    const dois = await desenhar(Dois, fonte, estado)
    expect(dois.erros).toEqual([])
    expect(dois.html).toContain("1 projeto roda em todos os computadores")
    expect(dois.html).toContain("Escritório A. Vale também nos computadores que você ligar depois.")
    expect(dois.html).not.toContain("Escritório B")
    const Um = () => <AvisoEmTodos lista={lista} ativos={["pc1"]} />
    expect((await desenhar(Um, fonte, estado)).html).toBe("")
  })
})

describe("Projetos: os agentes do OpenBot de cada computador (0.21.1, pedido do Paulo, 24/11/2026)", () => {
  type Edicao = import("./empresas").Edicao
  const un = (id: string, campos: Partial<UnidadeRascunho>): UnidadeRascunho => ({
    id,
    novo: false,
    nome: id,
    pai: null,
    cor: 0,
    modo: "desligado",
    contas: [],
    pastas: [],
    titulos: [],
    computadores: ["pc1"],
    ...campos,
  })
  const ag = (nome: string, pasta: string, titulo = ""): AgenteOpenBot => ({
    computadorId: "pc1",
    pasta,
    nome,
    titulo,
    vistoEm: "2026-11-24T12:00:00.000Z",
  })
  const ana = ag("Ana", "/home/x/agentes/ana", "Vendas")
  const bruno = ag("Bruno", "/home/x/agentes/bruno", "Suporte")
  const caio = ag("Caio", "/home/x/agentes/caio")
  const agentes = [caio, bruno, ana]
  // só o que a lista de agentes usa da edição
  const edicao = (lista: UnidadeRascunho[]) =>
    ({
      lista,
      agentes,
      computador: "pc1",
      nomeComputador: "Mac mini",
      classificar: classificadorDoRascunho(lista, agentes),
      pode: true,
      aplicar: () => {},
    }) as unknown as Edicao
  /** A caixa de um agente (o botão do Checkbox, com o nome dele no aria-label). */
  const caixa = (html: string, nome: string) => html.match(new RegExp(`<button[^>]*aria-label="${nome}"[^>]*>`))?.[0] ?? ""
  /** O trecho da linha de um agente, da caixa dele até a próxima caixa. */
  const linha = (html: string, nome: string) => {
    const i = html.indexOf(`aria-label="${nome}"`)
    const fim = html.indexOf('role="checkbox"', i + 1)
    return i < 0 ? "" : html.slice(i, fim < 0 ? undefined : fim)
  }

  it("mostra cada agente do computador, por nome, com onde ele cai; o marcado aqui vem com a caixa marcada", async () => {
    const { AgentesDoComputador } = await import("./empresas")
    const lista = [
      un("alfa", { nome: "Alfa", pastas: [{ computador: "pc1", padrao: ana.pasta }] }),
      un("beta", { nome: "Beta", pastas: [{ computador: "pc1", padrao: bruno.pasta }] }),
    ]
    const Tela = () => <AgentesDoComputador u={lista[0]!} e={edicao(lista)} />
    const { html, erros } = await desenhar(Tela, fonte, estado)
    expect(erros).toEqual([])
    expect(html).toContain("Agentes do OpenBot em Mac mini")
    expect(html).toContain("A lista mostra o resultado das regras")
    expect(html).toContain("A escolha vale para todos os agentes que usam a mesma pasta")
    expect(html).toContain("A lista pode incluir agentes antigos")
    expect(html).toContain("1 agente entra aqui")
    // em ordem de nome, não na ordem em que chegaram
    expect(html.indexOf('aria-label="Ana"')).toBeLessThan(html.indexOf('aria-label="Bruno"'))
    expect(html.indexOf('aria-label="Bruno"')).toBeLessThan(html.indexOf('aria-label="Caio"'))
    expect(caixa(html, "Ana")).toContain('aria-checked="true"')
    expect(linha(html, "Ana")).toContain("Vendas · ")
    expect(linha(html, "Ana")).toContain(">Aqui<")
    expect(caixa(html, "Bruno")).toContain('aria-checked="false"')
    expect(caixa(html, "Bruno")).not.toContain('disabled=""')
    expect(linha(html, "Bruno")).toContain("Em Beta: marcar traz para cá")
    expect(linha(html, "Caio")).toContain("Sem projeto")
    // as pastas dos agentes não aparecem como texto na lista: só o nome e o título
    expect(html).not.toContain(">/home/x/agentes/ana<")
  })

  it("a regra por nome marca quem ela pega, sem deixar desmarcar ali; a pasta presa em todos os computadores trava a caixa", async () => {
    const { AgentesDoComputador } = await import("./empresas")
    const lista = [
      un("alfa", { nome: "Alfa", titulos: [{ tipo: "titulo", padrao: "vend", computador: "pc1" }] }),
      un("beta", { nome: "Beta", computadores: null, pastas: [{ computador: null, padrao: bruno.pasta }] }),
    ]
    const Tela = () => <AgentesDoComputador u={lista[0]!} e={edicao(lista)} />
    const { html, erros } = await desenhar(Tela, fonte, estado)
    expect(erros).toEqual([])
    expect(html).toContain("1 agente entra aqui")
    expect(caixa(html, "Ana")).toContain('aria-checked="true"')
    expect(caixa(html, "Ana")).toContain('disabled=""')
    expect(linha(html, "Ana")).toContain("Entra pela regra vend")
    expect(caixa(html, "Bruno")).toContain('disabled=""')
    expect(linha(html, "Bruno")).toContain("Beta usa esta pasta em todos os computadores")
    expect(caixa(html, "Caio")).not.toContain('disabled=""')
  })

  it("uma regra que vale em todos os computadores não pode ser removida pela caixa deste computador", async () => {
    const { AgentesDoComputador } = await import("./empresas")
    const lista = [un("alfa", { pastas: [{ computador: null, padrao: ana.pasta }] })]
    const Tela = () => <AgentesDoComputador u={lista[0]!} e={edicao(lista)} />
    const { html, erros } = await desenhar(Tela, fonte, estado)
    expect(erros).toEqual([])
    expect(caixa(html, "Ana")).toContain('aria-checked="true"')
    expect(caixa(html, "Ana")).toContain('disabled=""')
    expect(linha(html, "Ana")).toContain("Esta pasta vale em todos os computadores")
  })

  it("regra em todos também mostra quando o projeto não roda neste computador", async () => {
    const { AgentesDoComputador } = await import("./empresas")
    const lista = [un("alfa", { computadores: ["pc2"], pastas: [{ computador: null, padrao: ana.pasta }] })]
    const Tela = () => <AgentesDoComputador u={lista[0]!} e={edicao(lista)} />
    const { html } = await desenhar(Tela, fonte, estado)
    expect(linha(html, "Ana")).toContain("Não entra: este projeto não roda neste computador")
    expect(caixa(html, "Ana")).toContain('disabled=""')
  })

  it("marcado num projeto que não roda neste computador: avisa que não entra e conta no resumo", async () => {
    const { AgentesDoComputador } = await import("./empresas")
    const lista = [un("alfa", { nome: "Alfa", computadores: ["pc2"], pastas: [{ computador: "pc1", padrao: ana.pasta }] })]
    const Tela = () => <AgentesDoComputador u={lista[0]!} e={edicao(lista)} />
    const { html, erros } = await desenhar(Tela, fonte, estado)
    expect(erros).toEqual([])
    expect(html).toContain("Nenhum agente entra aqui ainda")
    expect(html).toContain("1 marcado não entra")
    expect(linha(html, "Ana")).toContain("Não entra: este projeto não roda neste computador")
  })

  it("não permite marcar em projeto que não roda neste computador", async () => {
    const { AgentesDoComputador } = await import("./empresas")
    const lista = [un("alfa", { computadores: ["pc2"] })]
    const Tela = () => <AgentesDoComputador u={lista[0]!} e={edicao(lista)} />
    const { html } = await desenhar(Tela, fonte, estado)
    expect(caixa(html, "Ana")).toContain('disabled=""')
    expect(linha(html, "Ana")).toContain("Não entra: este projeto não roda neste computador")
  })

  it("o agente que saiu de um projeto nesta edição mostra de onde, com o botão Devolver; sem edição, nada aparece", async () => {
    const { AgentesDoComputador } = await import("./empresas")
    const antes = [
      un("alfa", { nome: "Alfa", pastas: [{ computador: "pc1", padrao: ana.pasta }, { computador: "pc1", padrao: bruno.pasta }] }),
      un("beta", { nome: "Beta" }),
    ]
    // Ana marcada em Beta (saiu de Alfa); Bruno desmarcado em Alfa (sem projeto)
    const lista = [
      un("alfa", { nome: "Alfa" }),
      un("beta", { nome: "Beta", pastas: [{ computador: "pc1", padrao: ana.pasta }] }),
    ]
    const Tela = () => <AgentesDoComputador u={lista[1]!} e={{ ...edicao(lista), antes } as Edicao} />
    const { html, erros } = await desenhar(Tela, fonte, estado)
    expect(erros).toEqual([])
    expect(linha(html, "Ana")).toContain(">Aqui<")
    expect(linha(html, "Ana")).toContain("Estava em Alfa antes desta edição")
    expect(linha(html, "Ana")).toContain('aria-label="Devolver para Alfa"')
    expect(linha(html, "Bruno")).toContain("Sem projeto")
    expect(linha(html, "Bruno")).toContain("Estava em Alfa antes desta edição")
    expect(linha(html, "Bruno")).toContain('aria-label="Devolver para Alfa"')
    expect(linha(html, "Caio")).not.toContain("Estava em")
    // sem edição (o cadastro de antes igual ao rascunho), nenhum aviso
    const Igual = () => <AgentesDoComputador u={antes[1]!} e={{ ...edicao(antes), antes } as Edicao} />
    expect((await desenhar(Igual, fonte, estado)).html).not.toContain("Estava em")
  })

  it("sem agentes do OpenBot no computador, a lista não aparece", async () => {
    const { AgentesDoComputador } = await import("./empresas")
    const lista = [un("alfa", { nome: "Alfa" })]
    const e = { ...edicao(lista), computador: "pc2" } as Edicao
    const Tela = () => <AgentesDoComputador u={lista[0]!} e={e} />
    const { html, erros } = await desenhar(Tela, fonte, estado)
    expect(erros).toEqual([])
    expect(html).toBe("")
  })

  it("o aviso de conta livre diz quantos agentes ou pastas ficam sem conta para trocar", async () => {
    const { AvisoContasLivres } = await import("./empresas")
    const Nenhuma = () => <AvisoContasLivres aviso={{ tipo: "nenhuma", fora: 3, livres: 0 }} />
    const nenhuma = await desenhar(Nenhuma, fonte, estado)
    expect(nenhuma.erros).toEqual([])
    expect(nenhuma.html).toContain("Nenhuma conta sobra para o que está fora dos projetos ligados")
    expect(nenhuma.html).toContain("3 agentes ou pastas")
    const SemFolga = () => <AvisoContasLivres aviso={{ tipo: "semFolga", fora: 1, livres: 2 }} />
    const semFolga = await desenhar(SemFolga, fonte, estado)
    expect(semFolga.erros).toEqual([])
    expect(semFolga.html).toContain("Não foi possível confirmar outra conta para trocar")
    expect(semFolga.html).toContain("1 agente ou pasta")
  })

  it("alerta da ausência de conta comum mesmo sem pasta observada fora de projeto", async () => {
    const { AvisoContasLivres } = await import("./empresas")
    const Tela = () => <AvisoContasLivres aviso={{ tipo: "nenhuma", fora: 0, livres: 0 }} />
    const { html } = await desenhar(Tela, fonte, estado)
    expect(html).toContain("Nenhuma conta fica livre para conversas fora dos projetos")
  })
})

describe("0.28.0: a mesma conta em dois computadores (login próprio)", () => {
  const iso = (msAtras: number) => new Date(Date.now() - msAtras).toISOString()
  async function comDois(posse: Record<string, unknown>[]) {
    const antes = { atribuicao: linhas.tabelas.atribuicao, posse: linhas.tabelas.posse }
    linhas.tabelas.atribuicao = [
      ...(posse.length ? [{ computador_id: "pc1", conta_id: "c1", motivo: "limiar", decidido_em: iso(5 * 60_000) }] : []),
      { computador_id: "pc2", conta_id: "c1", motivo: "escolhida no painel", decidido_em: iso(60_000), login_proprio: true },
    ]
    linhas.tabelas.posse = posse
    linhas.rpcs.painel_logins_proprios = [
      { conta_id: "c1", computador_id: "pc2", versao: 1, precisa_login: false, expira_em: null, gravado_em: iso(2 * 60_000) },
    ]
    try {
      const lido = await fonte.carregar()
      const { default: Tela } = await TELAS.contas()
      return { lido, ...(await desenhar(Tela, fonte, { ...lido, contas: pintarPorWorkspace(lido.contas) })) }
    } finally {
      linhas.tabelas.atribuicao = antes.atribuicao
      linhas.tabelas.posse = antes.posse
      delete linhas.rpcs.painel_logins_proprios
    }
  }

  it("P4: a nuvem diz quem usa pelo login próprio; a Contas mostra os dois computadores", async () => {
    const { lido, html, erros } = await comDois([{ conta_id: "c1", computador_id: "pc1", motivo: "uso", expira_em: iso(-60_000) }])
    expect(erros).toEqual([])
    const pc2 = lido.computadores.find((c) => c.id === "pc2")!
    expect(pc2.atribuicao?.loginProprio).toBe(true)
    expect(pc2.loginsProprios).toEqual([{ contaId: "c1", precisaLogin: false, expiraEm: null, gravadoEm: expect.any(String) }])
    expect(lido.computadores.find((c) => c.id === "pc1")!.atribuicao?.loginProprio).toBeUndefined()
    expect(lido.contas.find((c) => c.id === "c1")!.emUsoProprio).toEqual(["pc2"])
    expect(lido.contas.find((c) => c.id === "c2")!.emUsoProprio).toBeUndefined()
    expect(html).toContain("em uso em Mac mini, MacBook")
  })

  it("P4b: só pelo login próprio de um computador (sem a posse do comum), a conta está em uso nele, não livre", async () => {
    const { lido, html, erros } = await comDois([])
    expect(erros).toEqual([])
    const c1 = lido.contas.find((c) => c.id === "c1")!
    expect(c1.posse).toBeNull()
    expect(estadoConta(c1, lido.config, new Date())).toBe("em_uso")
    expect(html).toContain("em uso em MacBook")
  })
})
