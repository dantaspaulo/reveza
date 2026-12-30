// Só as partes puras da FonteSupabase. As chamadas ao banco ficam para os testes com um banco de pé para o painel.
import { describe, expect, it, vi } from "vitest"

import type { Fonte } from "./fonte"
import { rotuloDestino } from "./rotulos"
import {
  paraConta,
  CHAVES_CONFIG,
  CONFIG_PADRAO,
  codigoDoErro,
  idsComLogin,
  FonteSupabase,
  faseDaLigacao,
  lerTroca,
  modoAssistente,
  modoAtualizar,
  paraDiagnostico,
  paraNuvem,
  paraEtapa,
  paraVez,
  recusaDaNuvem,
  valorDoModo,
} from "./supabase"

const { canal } = vi.hoisted(() => {
  const c: Record<string, unknown> = {}
  c.on = () => c
  c.subscribe = () => c
  return { canal: vi.fn(() => c) }
})
/** Uma consulta que anota o que se pediu e responde `linhas`. */
const banco = vi.hoisted(() => ({ pedidos: [] as unknown[][], linhas: [] as unknown[] }))
vi.mock("./cliente", () => {
  const consulta = (tabela: string) => {
    banco.pedidos = [["from", tabela]]
    const q: Record<string, unknown> = { then: (r: (v: unknown) => unknown) => Promise.resolve({ data: banco.linhas, error: null }).then(r) }
    for (const m of ["select", "in", "eq", "gte", "order", "limit"])
      q[m] = (...a: unknown[]) => {
        banco.pedidos.push([m, ...a])
        return q
      }
    return q
  }
  return { supabase: () => ({ channel: canal, removeChannel: async () => "ok", from: consulta }) }
})

describe("FonteSupabase (partes puras)", () => {
  it("distingue cofre vazio de leitura indisponível e não aceita lista incompleta", () => {
    expect(idsComLogin([], false)).toEqual(new Set())
    expect(idsComLogin([{ conta_id: "c1" }], false)).toEqual(new Set(["c1"]))
    expect(idsComLogin(null, true)).toBeNull()
    expect(idsComLogin([{ conta_id: "c1" }, {}], false)).toBeNull()
  })
  it("não abre canal ao vivo: a instalação não publica as tabelas, e o banco respondia 'inscrito' sem nunca avisar (0.34.2)", () => {
    const aoMudar = vi.fn()
    const fonte: Fonte = new FonteSupabase()
    const cancelar = fonte.assinar(aoMudar)
    expect(canal).not.toHaveBeenCalled()
    cancelar()
    expect(aoMudar).not.toHaveBeenCalled()
  })

  it("o fim do login lê só os eventos daquele computador, desde o pedido (0.34.3)", async () => {
    banco.linhas = [{ id: "7", em: "2026-12-30T13:39:35Z", tipo: "conexao", texto: "x", dados: null }]
    expect(await new FonteSupabase().eventosDoLogin("pc-1", "2026-12-30T13:37:33Z")).toEqual([
      { id: 7, em: "2026-12-30T13:39:35Z", tipo: "conexao", texto: "x", dados: {} },
    ])
    expect(banco.pedidos).toEqual([
      ["from", "eventos"],
      ["select", "id,em,tipo,texto,dados"],
      ["in", "tipo", ["conexao", "aviso"]],
      ["eq", "dados->>computador", "pc-1"],
      ["gte", "em", "2026-12-30T13:37:33Z"],
      ["order", "em", { ascending: false }],
      ["limit", 30],
    ])
  })

  it("quem abre janela: vale o último Entrar de cada computador, sem trazer o endereço do login (0.34.3)", async () => {
    banco.linhas = [
      { computador_id: "vps", janela: { aberto: false } },
      { computador_id: "air", janela: null },
      { computador_id: "vps", janela: { aberto: true } },
      { computador_id: "air", janela: { aberto: true, privado: true } },
      { computador_id: "mini", janela: null },
    ]
    expect(await new FonteSupabase().janelasDoLogin()).toEqual({ vps: false, air: true })
    expect(banco.pedidos.find((p) => p[0] === "select")).toEqual(["select", "computador_id,janela:resposta->janela"])
  })

  it("mensagens das funções do banco viram códigos traduzíveis", () => {
    expect(codigoDoErro("confirme a verificação em duas etapas")).toBe("precisa_aal2")
    expect(codigoDoErro("só administrador")).toBe("sem_permissao")
    expect(codigoDoErro("o aviso precisa ser menor que a troca")).toBe("aviso_maior_que_troca")
    expect(codigoDoErro("rodízio de 15 a 480 minutos")).toBe("rodizio_fora")
    expect(codigoDoErro("a conta está em uso em outro computador")).toBe("conta_ocupada")
    expect(codigoDoErro("conta sem login guardado")).toBe("conta_precisa_login")
    expect(codigoDoErro("este computador não tem o AGY")).toBe("sem_agy")
    expect(codigoDoErro("o último administrador não pode deixar de ser administrador")).toBe("ultimo_admin")
    expect(codigoDoErro("qualquer coisa", "42501")).toBe("sem_permissao")
    expect(codigoDoErro("qualquer coisa")).toBe("falha")
  })

  it("as recusas do cadastro de projetos (textos exatos da 0046) mostram o motivo, não o 'tente de novo'", () => {
    for (const m of [
      "escolha um computador para este projeto",
      "escolha uma conta para ligar",
      "um subprojeto ligado usa a conta deste projeto",
      "atualize o computador AIR antes de ligar: a versão dele ainda não segue a conta do projeto",
      "a pasta ~/Code/alfa já é de Alfa",
      "há sessões abertas na trilha deste projeto ou de um subprojeto dele: desligue e espere as sessões terminarem",
    ]) {
      expect(codigoDoErro(m), m).toBe("cadastro")
    }
  })

  it("as recusas de troca da nuvem mostram o motivo específico", () => {
    expect(codigoDoErro("conta esgotada: espere a janela renovar")).toBe("conta_esgotada")
    // 0.26.0 (0062)
    expect(codigoDoErro("a conta passou do limite da semana dela: suba o limite para usar")).toBe("conta_no_teto")
    expect(codigoDoErro("a conta está fora da agenda dela agora")).toBe("conta_fora_da_agenda")
    expect(codigoDoErro("a conta é só de empresas separadas ou está na trilha de uma empresa")).toBe("conta_reservada")
    expect(codigoDoErro("uma sessão de empresa ou projeto está rodando na conta em uso: feche essa sessão antes de trocar"))
      .toBe("conta_segurada")
    // A 0046 reaplicável troca os termos das mensagens; estes são os textos da nuvem depois dela.
    expect(codigoDoErro("a conta é só de projetos separados ou está na trilha de um projeto")).toBe("conta_reservada")
    expect(codigoDoErro("uma sessão de projeto está rodando na conta em uso: feche essa sessão antes de trocar"))
      .toBe("conta_segurada")
  })

  it("0.27.0 (0065): a recusa por projeto diz o nome dele; a nuvem de antes, sem o campo, segue como antes", () => {
    const texto = "a conta é só de projetos separados ou está na trilha de um projeto"
    const comNome = recusaDaNuvem({ ok: false, erro: texto, projeto: "Alfa / Site" })
    expect(comNome.codigo).toBe("conta_reservada_projeto")
    expect(comNome.vars).toEqual({ projeto: "Alfa / Site" })
    expect(comNome.recusaConfirmada).toBe(true)
    expect(comNome.message, "o texto da nuvem fica guardado").toBe(texto)
    for (const semNome of [{ ok: false, erro: texto }, { ok: false, erro: texto, projeto: null }, { ok: false, erro: texto, projeto: "  " }]) {
      const e = recusaDaNuvem(semNome)
      expect(e.codigo).toBe("conta_reservada")
      expect(e.vars).toBe(undefined)
    }
    // o campo só vale na recusa por projeto
    expect(recusaDaNuvem({ ok: false, erro: "conta sem login guardado", projeto: "Alfa" }).codigo).toBe("conta_precisa_login")
    expect(recusaDaNuvem({ ok: false }).codigo).toBe("falha")
    expect(codigoDoErro("a conta não pôde ser atribuída")).toBe("conta_nao_atribuida")
  })

  it("0.28.1 (0071): a troca guardada não é erro, e só ela: qualquer outra recusa segue como erro", () => {
    const texto = "a conta é só de projetos separados ou está na trilha de um projeto"
    expect(lerTroca({ ok: false, erro: texto, projeto: "Alfa / Site", pendente: true })).toEqual({ pendente: true, projeto: "Alfa / Site" })
    for (const projeto of [undefined, null, "  ", 7]) expect(lerTroca({ ok: false, erro: texto, projeto, pendente: true })).toEqual({ pendente: true, projeto: null })
    // a conta reservada de verdade e a nuvem de antes
    for (const pendente of [undefined, false, null, "true", 1]) {
      let e: unknown
      try {
        lerTroca({ ok: false, erro: texto, projeto: "Alfa", pendente })
      } catch (x) {
        e = x
      }
      expect(e).toMatchObject({ codigo: "conta_reservada_projeto", vars: { projeto: "Alfa" } })
    }
    expect(() => lerTroca({ ok: false, erro: "conta pausada" })).toThrow()
    expect(lerTroca({ ok: true })).toEqual({ pendente: false })
    expect(lerTroca({ ok: true, pendente: true }), "feita é feita").toEqual({ pendente: false })
  })

  it("chaves de configuração e padrões iguais aos do banco", () => {
    expect(Object.values(CHAVES_CONFIG).sort()).toEqual(
      [
        "assistente_atualizar",
        "atualizacao_observar_min",
        "atualizar_sozinho",
        "auto",
        "aviso",
        "aproveitar_horas",
        "aproveitar_vencer",
        "ceder_dormindo",
        "criticas",
        "criticas_gatilho",
        "espera_entre_trocas_s",
        "exigir_duas_etapas",
        "fuso",
        "intervalo_s",
        "modo",
        "prioridade_gatilho",
        "retomar_terminal",
        "rodizio_minutos",
        "rodizio_ordem",
        "troca",
      ].sort()
    )
    expect(CONFIG_PADRAO).toMatchObject({
      auto: false,
      modo: "limiar",
      aviso: 90,
      troca: 95,
      rodizioOrdem: "aleatoria",
      atualizarSozinho: "desligada",
      assistenteAtualizar: "padrao",
      criticas: false,
      criticasGatilho: 75,
      aproveitarVencer: false,
      aproveitarHoras: 48,
      prioridadeGatilho: 75,
      cederDormindo: false,
    })
  })

  it("usar primeiro a conta que vai renovar (0.22.3): as recusas da nuvem viram texto claro, e a nuvem velha também", () => {
    expect(codigoDoErro("a semana que renova em até 12 a 168 horas (número inteiro)")).toBe("aproveitar_fora")
    // painel novo com a nuvem de antes da 0051: a chave ainda não existe lá
    expect(codigoDoErro("configuração desconhecida")).toBe("config_desconhecida")
    // não engole as recusas de cadastro com "desconhecid"
    expect(codigoDoErro("conta desconhecida")).toBe("nao_encontrado")
  })

  it("atualizar sozinho: o true de antes é de madrugada, e o painel grava false e true para os jeitos de antes", () => {
    expect(modoAtualizar(true)).toBe("madrugada")
    expect(modoAtualizar("madrugada")).toBe("madrugada")
    expect(modoAtualizar("assim_que_sair")).toBe("assim_que_sair")
    for (const v of [false, undefined, null, "desligada", "sempre", 1]) expect(modoAtualizar(v)).toBe("desligada")
    // os agentes de antes da 0.2.1 só entendem true: de madrugada continua sendo true no banco
    expect(valorDoModo("desligada")).toBe(false)
    expect(valorDoModo("madrugada")).toBe(true)
    expect(valorDoModo("assim_que_sair")).toBe("assim_que_sair")
  })

  it("a vez de atualizar sozinho (escrita pelo banco) só entra conferida", () => {
    const desde = "2026-10-12T10:00:00.000Z"
    expect(paraVez({ computador: "pc-1", de: "0.2.0", para: "0.2.1", desde, estado: "em_andamento" })).toEqual({
      computadorId: "pc-1",
      para: "0.2.1",
      estado: "em_andamento",
      desde,
    })
    for (const mau of [null, "x", [], { computador: "pc-1", para: "https://x", desde, estado: "em_andamento" }, { computador: "pc-1", para: "0.2.1", desde: "lixo", estado: "em_andamento" }, { computador: "pc-1", para: "0.2.1", desde, estado: "qualquer" }])
      expect(paraVez(mau)).toBeNull()
  })

  it("a etapa da atualização (0.24.0, escrita pelo banco) só entra conferida; os minutos de uso em inteiro", () => {
    const desde = "2026-11-30T10:00:00.123456+00:00"
    const boa = { para: "0.24.0", computador: "pc-1", desde, contado_em: desde, presente_s: 754, estado: "observando" }
    expect(paraEtapa(boa)).toEqual({ para: "0.24.0", computadorId: "pc-1", estado: "observando", desde: "2026-11-30T10:00:00.123Z", presenteMin: 12 })
    expect(paraEtapa({ ...boa, estado: "aprovada", presente_s: "x" })?.presenteMin).toBe(0)
    expect(paraEtapa({ ...boa, estado: "falhou", razao: "troca_falhou" })?.estado).toBe("falhou")
    for (const mau of [null, "x", [], { ...boa, para: "javascript:x" }, { ...boa, computador: 7 }, { ...boa, desde: "lixo" }, { ...boa, estado: "qualquer" }])
      expect(paraEtapa(mau)).toBeNull()
  })

  it("o rótulo do destino de um alerta nunca mostra segredo", () => {
    expect(rotuloDestino("telegram", { chat_id: "123", bot_token: "segredo" })).toBe("chat 123")
    // canal que saiu (ntfy, 12/10/2026) ou desconhecido: sem rótulo, nunca o destino cru
    expect(rotuloDestino("ntfy", { servidor: "https://ntfy.sh", vault_id: "x" })).toBe("")
    expect(rotuloDestino("webhook", { url: "https://n8n.exemplo.com/webhook/x?token=segredo", segredo: "s" })).toBe(
      "n8n.exemplo.com/webhook/x"
    )
    expect(rotuloDestino("email", { para: "a@exemplo.com", de: "b@exemplo.com" })).toBe("a@exemplo.com")
  })
})

describe("diagnóstico do agente", () => {
  it("o formato que o agente manda vira o das telas (hora em segundos, conferências com situação)", () => {
    const d = paraDiagnostico(
      { em: 1791700000, conferencias: [{ id: "agente", nome: "Agente", situacao: "ok", detalhe: "versão 0.1.0" }, { id: "mod", nome: "Mod", situacao: "aviso", detalhe: "não carregado" }, { id: "nuvem", nome: "Nuvem", situacao: "falha", detalhe: "não responde" }] },
      "0.1.0"
    )!
    expect(d.em).toBe(new Date(1791700000 * 1000).toISOString())
    expect(d.itens.map((i) => i.ok)).toEqual([true, null, false])
    expect(d.itens[0]).toMatchObject({ nome: "Agente", detalhe: "versão 0.1.0" })
    expect(paraDiagnostico({ em: "lixo" }, "1")).toBeNull()
    // escrito por um computador comprometido: não derruba o painel de ninguém
    expect(paraDiagnostico({ em: 1e20 }, "1")).toBeNull()
    expect(paraDiagnostico({ em: -1e17 }, "1")).toBeNull()
    expect(paraDiagnostico({ em: 1760000000, itens: [null, 7, [], { id: "a", ok: true }] }, "1")?.itens).toEqual([
      { id: "a", ok: true, detalhe: undefined },
    ])
    expect(paraDiagnostico(null, "1")).toBeNull()
  })

  it("a trava que o agente conta (a versão nova precisa da nuvem): só X.Y.Z", () => {
    expect(paraDiagnostico({ em: 1791700000, conferencias: [], precisaNuvem: { para: "0.2.1" } }, "0.2.0")?.precisaNuvem).toEqual({ para: "0.2.1" })
    expect(paraDiagnostico({ em: 1791700000, conferencias: [], precisaNuvem: { para: "<b>" } }, "0.2.0")?.precisaNuvem).toBeNull()
    expect(paraDiagnostico({ em: 1791700000, conferencias: [] }, "0.2.0")?.precisaNuvem).toBeNull()
    // o agente da 0.2.1 conta que entende o "assim que sair"; o de antes, não
    expect(paraDiagnostico({ em: 1791700000, conferencias: [], assimQueSair: true }, "0.2.1")?.assimQueSair).toBe(true)
    expect(paraDiagnostico({ em: 1791700000, conferencias: [] }, "0.2.0")?.assimQueSair).toBe(false)
  })

  it("o assistente de código (agente 0.8.0): só X.Y.Z nas versões, erro curto, e nada estranho passa", () => {
    const d = paraDiagnostico(
      {
        em: 1791700000,
        conferencias: [],
        assistente: {
          versao: "2.1.301",
          modo: "sozinho",
          autoDesligado: "pessoa",
          atualizando: true,
          ultima: { em: "2026-10-15T12:00:00Z", ok: false, de: "2.1.293", para: "<b>", sozinho: true, erro: "x".repeat(500) },
        },
      },
      "0.8.0"
    )!
    expect(d.assistente).toEqual({
      versao: "2.1.301",
      autoDesligado: "pessoa",
      atualizando: true,
      ultima: { em: "2026-10-15T12:00:00.000Z", ok: false, de: "2.1.293", para: null, sozinho: true, erro: "x".repeat(200) },
    })
    expect(paraDiagnostico({ em: 1791700000, conferencias: [], assistente: { versao: "rm -rf", autoDesligado: "outro", ultima: { em: "lixo" } } }, "0.8.0")?.assistente).toEqual({
      versao: null,
      autoDesligado: null,
      atualizando: false,
      ultima: null,
    })
    // o agente de antes da 0.8.0 não manda nada: o painel tira a versão do texto da conferência
    expect(paraDiagnostico({ em: 1791700000, conferencias: [] }, "0.7.1")?.assistente).toBeNull()
  })

  it("a escolha do assistente gravada na nuvem: só sozinho e manual valem; o resto (e nuvem de antes) é o padrão", () => {
    expect(modoAssistente("sozinho")).toBe("sozinho")
    expect(modoAssistente("manual")).toBe("manual")
    for (const v of [undefined, null, true, "padrao", "outro"]) expect(modoAssistente(v)).toBe("padrao")
  })
})

describe("andamento da ligação de computador novo (ligacao_pedidos, 0019)", () => {
  const agora = new Date("2026-10-12T12:00:00Z")
  const pendente = { sistema: "pendente", revogado: false }
  it("cada fase pelo que a nuvem gravou", () => {
    const fase = (p: Record<string, unknown> | null, c: Record<string, unknown> | null = pendente) => faseDaLigacao(p, c, agora).fase
    expect(fase(null)).toBe("esperando_pedido")
    expect(fase({ aprovador: "pc-1" })).toBe("esperando_pedido")
    expect(fase({ pedido_em: "2026-10-12T11:58:00Z", expira_em: "2026-10-12T12:08:00Z" })).toBe("esperando_codigo")
    expect(fase({ pedido_em: "2026-10-12T11:48:00Z", expira_em: "2026-10-12T11:58:00Z" })).toBe("vencido")
    expect(fase({ pedido_em: "2026-10-12T11:58:00Z", expira_em: "2026-10-12T12:08:00Z", entregue_em: "2026-10-12T11:59:00Z" })).toBe("entregue")
    expect(fase({ pedido_em: "x", entregue_em: "x", lido_em: "x" }, { sistema: "linux", revogado: false })).toBe("ligado")
    const r = faseDaLigacao({ pedido_em: "x", recusado: "dois_pedidos", aprovador: "pc-1" }, pendente, agora)
    expect(r).toEqual({ fase: "recusado", motivo: "dois_pedidos", aprovadorId: "pc-1", expiraEm: null })
  })

  it("as mensagens novas da nuvem viram códigos traduzíveis", () => {
    expect(codigoDoErro("dois pedidos de ligação ao mesmo tempo: recusei os dois; gere de novo no painel")).toBe("ligacao_dupla")
    expect(codigoDoErro("computador novo desconhecido ou revogado")).toBe("computador_revogado")
    expect(codigoDoErro("outro computador já prefere esta conta")).toBe("preferida_de_outro")
    expect(codigoDoErro("modelo inválido")).toBe("modelo_invalido")
    expect(codigoDoErro("computador desconhecido")).toBe("computador_revogado")
  })

  it("a nuvem e o painel (0021): só o que a tela usa, conferido; nuvem de antes da 0.3.0 vem sem versão", () => {
    expect(paraNuvem(new Map())).toEqual({
      versao: null,
      atualizacao: null,
      publicado: { funcoes: null, painel: null },
      impressoes: {},
      completa: false,
      publicacao: null,
    })
    const n = paraNuvem(
      new Map<string, unknown>([
        ["nuvem_versao", "0.3.1"],
        ["nuvem_atualizacao", { estado: "falhou", de: "0.3.0", para: "0.3.2", desde: "2026-10-12T10:00:00Z", motivo: "x".repeat(400) }],
        ["publicado", { funcoes: "0.3.0", painel: "lixo", em: "2026-10-12T10:00:00Z" }],
        ["impressoes", { "0.3.1": { funcoes: "a", painel: "b" }, "nao-versao": { funcoes: "c" } }],
        ["atualizacao_completa", { ligada: true }],
        ["publicacao_vez", { computador: "pc-1", para: "0.3.1", estado: "em_andamento", desde: "2026-10-12T10:00:00Z" }],
      ])
    )
    expect(n.versao).toBe("0.3.1")
    expect(n.atualizacao?.estado).toBe("falhou")
    expect(n.atualizacao?.motivo?.length).toBe(300)
    expect(n.publicado).toEqual({ funcoes: "0.3.0", painel: null })
    expect(Object.keys(n.impressoes)).toEqual(["0.3.1"])
    expect(n.completa).toBe(true)
    expect(n.publicacao).toEqual({ computadorId: "pc-1", para: "0.3.1", estado: "em_andamento", desde: "2026-10-12T10:00:00Z", motivo: null })
    expect(paraNuvem(new Map([["publicacao_vez", { para: "x", estado: "em_andamento" }]])).publicacao).toBeNull()
  })
})

describe("a data em que o login acaba (0078)", () => {
  const linha = { id: "c1", email: "a@exemplo.com", criado_em: "2030-01-01T00:00:00Z" }
  it("vem da coluna login_ate; com a nuvem de antes, não se sabe, e o acesso das sessões não toma o lugar dela", () => {
    expect(paraConta({ ...linha, login_ate: "2030-05-10T12:00:00+00:00", login_ate_versao: 7 }, [], undefined).loginAte).toBe("2030-05-10T12:00:00+00:00")
    // o login mudou e ninguém disse a data do novo: a que está lá é do de antes
    expect(paraConta({ ...linha, login_ate: "2030-05-10T12:00:00+00:00", login_ate_versao: null }, [], undefined).loginAte).toBeNull()
    for (const l of [linha, { ...linha, login_ate: null, login_ate_versao: null }]) {
      const c = paraConta(l, [], undefined, "2030-01-02T00:00:00Z")
      expect(c.loginAte).toBeNull()
      expect(c.loginExpiraEm).toBe("2030-01-02T00:00:00Z")
    }
  })
})
