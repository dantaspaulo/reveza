import { describe, expect, it } from "vitest"

import { textoEvento, traduzirMotivo } from "./evento"

describe("traduzirMotivo", () => {
  const t = ((k: string) => `[${k}]`) as never
  it("traduz o que o banco grava e devolve o resto como veio", () => {
    expect(traduzirMotivo("pedido pelo painel", { t })).toBe("[motivo.manual]")
    expect(traduzirMotivo("pedido pela API", { t })).toBe("[motivo.api]")
    expect(traduzirMotivo("outro motivo", { t })).toBe("outro motivo")
    expect(traduzirMotivo("conta preferida deste computador", { t })).toBe("[motivo.preferida]")
    expect(traduzirMotivo("devolvendo a conta preferida de outro computador", { t })).toBe("[motivo.devolvendo]")
  })
  it("os motivos da 0.12.0 têm texto nos dois idiomas", async () => {
    const { en, pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    // sem reserva: a chave que faltar volta como veio (motivo.x) e o teste pega
    const tr = (dic: unknown) => ((k: string, v?: Record<string, string | number>) => traduzir(dic, {}, k, v)) as never
    for (const m of ["a conta em uso foi pausada", "a conta em uso precisa entrar de novo", "a conta em uso foi removida", "chegou a 100%"]) {
      expect(traduzirMotivo(m, { t: tr(pt) })).not.toMatch(/^motivo\./)
      expect(traduzirMotivo(m, { t: tr(en) })).not.toMatch(/^motivo\./)
      // em português o texto é o que o banco grava; em inglês, só sai traduzido se o motivo estiver no mapa
      expect(traduzirMotivo(m, { t: tr(en) })).not.toBe(m)
    }
  })
  it("os motivos da conta parada que cede (0.21.1) têm texto nos dois idiomas", async () => {
    const { en, pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    const tr = (dic: unknown) => ((k: string, v?: Record<string, string | number>) => traduzir(dic, {}, k, v)) as never
    for (const m of ["parado: cedeu a conta a um computador no limite", "recebeu a conta de um computador parado"]) {
      expect(traduzirMotivo(m, { t: tr(pt) })).not.toMatch(/^motivo\./)
      expect(traduzirMotivo(m, { t: tr(en) })).not.toMatch(/^motivo\./)
      expect(traduzirMotivo(m, { t: tr(en) })).not.toBe(m)
    }
  })
  it("os motivos do computador fora do ar que cede (0.32.0) têm texto nos dois idiomas", async () => {
    const { en, pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    const tr = (dic: unknown) => ((k: string, v?: Record<string, string | number>) => traduzir(dic, {}, k, v)) as never
    for (const m of ["fora do ar: cedeu a conta a um computador no limite", "recebeu a conta de um computador fora do ar"]) {
      expect(traduzirMotivo(m, { t: tr(pt) })).toBe(m)
      expect(traduzirMotivo(m, { t: tr(en) })).not.toMatch(/^motivo\./)
      expect(traduzirMotivo(m, { t: tr(en) })).not.toBe(m)
    }
  })
  it("a conta que não foi cedida por o login não estar guardado (0.32.0): diz o computador, e não um uso de 0%", async () => {
    const { en, pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    const e = {
      id: 1, tipo: "aviso", em: "2026-12-24T03:00:00.000Z", texto: "O computador AIR está fora do ar com uma conta que tem folga",
      dados: { motivo: "dormindo_sem_guarda", computador: "pc-1", conta_parada: "c-1" },
    }
    const estado = { contas: [], computadores: [{ id: "pc-1", nome: "AIR" }] }
    for (const [dic, idioma] of [[pt, "pt-BR"], [en, "en"]] as const) {
      const t = ((k: string, v?: Record<string, string | number>) => traduzir(dic, {}, k, v)) as never
      const r = textoEvento(e as never, estado as never, { t, tx: t, idioma } as never)
      expect(r.titulo).toContain("AIR")
      expect(`${r.titulo} ${r.detalhe}`).not.toMatch(/%|evento\.|\{/)
    }
  })
  it("os motivos da regra da conta em uso (0.26.0) têm texto nos dois idiomas, na decisão e na sombra", async () => {
    const { en, pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    const tr = (dic: unknown) => ((k: string, v?: Record<string, string | number>) => traduzir(dic, {}, k, v)) as never
    for (const m of [
      "a conta em uso passou do limite da semana dela",
      "a conta em uso está fora da agenda dela",
      "a conta passou do limite da semana dela",
      "a conta está fora da agenda dela",
    ]) {
      expect(traduzirMotivo(m, { t: tr(pt) })).not.toMatch(/^motivo\./)
      expect(traduzirMotivo(m, { t: tr(en) })).not.toMatch(/^motivo\./)
      expect(traduzirMotivo(m, { t: tr(en) })).not.toBe(m)
    }
  })
  it("nome de propriedade herdada não vira chave de tradução (não derruba a tela)", () => {
    for (const m of ["constructor", "__proto__", "toString", "hasOwnProperty"]) expect(traduzirMotivo(m, { t })).toBe(m)
  })
})

describe("textoEvento do conserto", () => {
  it("monta o texto pelos números do evento, no idioma da tela, sem ler o texto do computador", async () => {
    const { textoEvento } = await import("./evento")
    const t = ((k: string, v?: Record<string, unknown>) => `[${k}${v ? ` ${JSON.stringify(v)}` : ""}]`) as never
    const r = textoEvento(
      {
        id: 1,
        em: "2026-10-12T10:00:00.000Z",
        tipo: "info",
        texto: "Conserto pedido pelo painel: <qualquer coisa>",
        dados: { computador: "pc-1", conserto: true, comando: 3, corrigidos: 2, nao_deu: "x" },
      },
      { contas: [], computadores: [{ id: "pc-1", nome: "Desktop" } as never] },
      { t, tx: t, idioma: "pt-BR" } as never
    )
    expect(r.titulo).toContain("evento.conserto")
    expect(r.titulo).toContain("Desktop")
    expect(r.detalhe).toBe('[evento.consertoResumo {"corrigidos":2,"naoDeu":0}]')
  })
})

describe("textoEvento da atualização", () => {
  const t = ((k: string, v?: Record<string, unknown>) => `[${k}${v ? ` ${JSON.stringify(v)}` : ""}]`) as never
  const estado = { contas: [], computadores: [{ id: "pc-1", nome: "MacBook" } as never] }
  const evento = (tipo: "info" | "erro" | "alerta", dados: Record<string, unknown>) => ({ id: 1, em: "2026-10-12T10:00:00.000Z", tipo, texto: "x", dados })
  it("de e para são versões (não contas), e a falha traz o motivo", async () => {
    const { textoEvento } = await import("./evento")
    const i = { t, tx: t, idioma: "pt-BR" } as never
    const p = textoEvento(evento("info", { computador: "pc-1", atualizacao: "pedida", de: "0.1.6", para: "0.1.7", sozinho: true }), estado, i)
    expect(p.titulo).toBe('[evento.atualizacaoPedida {"computador":"MacBook","de":"0.1.6","para":"0.1.7"}]')
    expect(p.detalhe).toBe("[evento.atualizacaoSozinho]")
    const f = textoEvento(evento("erro", { computador: "pc-1", atualizacao: "falhou", de: "0.1.6", para: "0.1.7", motivo: "não subiu" }), estado, i)
    expect(f.titulo).toContain("evento.atualizacaoFalhou")
    expect(f.detalhe).toBe("não subiu")
    const a = textoEvento(evento("alerta", { computador: "pc-1", motivo: "atualizacao_falhou", para: "0.1.7" }), estado, i)
    expect(a.titulo).toContain("evento.atualizacaoSozinhoFalhou")
    const lixo = textoEvento(evento("info", { computador: "pc-1", atualizacao: "pedida", de: "<script>", para: "../x" }), estado, i)
    expect(lixo.titulo).toContain('"de":"?","para":"?"')
  })
})

describe("textoEvento da ligação de computador novo", () => {
  const t = ((k: string, v?: Record<string, unknown>) => `[${k}${v ? ` ${JSON.stringify(v)}` : ""}]`) as never
  const estado = { contas: [], computadores: [{ id: "pc-1", nome: "MacBook" } as never, { id: "pc-n", nome: "Computador novo" } as never] }
  const evento = (tipo: "info" | "aviso", dados: Record<string, unknown>) => ({ id: 1, em: "2026-10-12T10:00:00.000Z", tipo, texto: "x", dados })
  it("pedido, entrega (por quem) e recusa (com o motivo), sem ler o texto do banco", async () => {
    const { textoEvento } = await import("./evento")
    const i = { t, tx: t, idioma: "pt-BR" } as never
    expect(textoEvento(evento("info", { computador: "pc-n", ligacao: "pedido" }), estado, i).titulo).toBe("[evento.ligacaoPedido]")
    expect(textoEvento(evento("info", { computador: "pc-n", por: "pc-1", ligacao: "entregue" }), estado, i).titulo).toBe('[evento.ligacaoEntregue {"por":"MacBook"}]')
    const r = textoEvento(evento("aviso", { computador: "pc-n", por: "pc-1", ligacao: "recusado", motivo: "codigo_errado" }), estado, i)
    expect(r.titulo).toBe("[evento.ligacaoRecusada]")
    expect(r.detalhe).toBe('[evento.ligacaoMotivo.codigo_errado {"por":"MacBook"}]')
    const lixo = textoEvento(evento("aviso", { por: "pc-1", ligacao: "recusado", motivo: "constructor" }), estado, i)
    expect(lixo.detalhe).toContain("evento.ligacaoMotivo.recusado_na_tela")
  })
})

describe("textoEvento da nuvem e do painel (0.3.0)", () => {
  it("a nuvem atualizada, a publicação e as falhas de cada parte, com o computador pelo nome", async () => {
    const { textoEvento } = await import("./evento")
    const t = ((k: string, v?: Record<string, unknown>) => `[${k}${v ? ` ${JSON.stringify(v)}` : ""}]`) as never
    const estado = { contas: [], computadores: [{ id: "pc-1", nome: "Desktop" } as never] }
    const ev = (tipo: string, dados: Record<string, unknown>) =>
      textoEvento({ id: 1, em: "2026-10-12T10:00:00.000Z", tipo: tipo as never, texto: "texto do banco", dados }, estado, { t, tx: t, idioma: "pt-BR" } as never)
    expect(ev("info", { atualizacao_nuvem: "concluida", para: "0.3.1", aplicadas: 2 }).titulo).toBe('[evento.nuvemAtualizada {"para":"0.3.1"}]')
    expect(ev("info", { publicacao: "concluida", para: "0.3.1", computador: "pc-1" }).titulo).toBe('[evento.publicacaoConcluida {"para":"0.3.1","computador":"Desktop"}]')
    expect(ev("alerta", { motivo: "atualizacao_falhou", parte: "nuvem", para: "0.3.1", erro: "x" })).toEqual({
      titulo: '[evento.nuvemFalhou {"para":"0.3.1"}]',
      detalhe: "x",
    })
    expect(ev("alerta", { motivo: "atualizacao_falhou", parte: "publicacao", para: "0.3.1", computador: "pc-1" }).titulo).toBe(
      '[evento.publicacaoFalhou {"para":"0.3.1","computador":"Desktop"}]'
    )
    expect(ev("info", { atualizacao_completa: "desligada", computador: null }).titulo).toMatch(/evento\.completaDesligada/)
  })
})

describe("textoEvento do erro", () => {
  const t = ((k: string, v?: Record<string, unknown>) => `[${k}${v ? ` ${JSON.stringify(v)}` : ""}]`) as never
  const estado = { contas: [], computadores: [{ id: "pc-1", nome: "Mac mini" } as never] }
  const ev = (texto: string, dados: Record<string, unknown>) =>
    textoEvento({ id: 1, em: "2026-10-13T17:00:00.000Z", tipo: "erro", texto, dados }, estado, { t, tx: t, idioma: "pt-BR" } as never)
  let textoEvento: typeof import("./evento").textoEvento
  it("mostra o que deu errado, não só onde (antes o texto do computador sumia)", async () => {
    textoEvento = (await import("./evento")).textoEvento
    const r = ev("Não consegui identificar a conta em uso (sem rede?); troca adiada.", { computador: "pc-1" })
    expect(r.titulo).toContain("evento.erro")
    expect(r.titulo).toContain("Mac mini")
    expect(r.detalhe).toBe("Não consegui identificar a conta em uso (sem rede?); troca adiada.")
  })
  it("erro do log: sem o prefixo do agente e com no máximo 200 caracteres; login vencido fica só no título", async () => {
    textoEvento = (await import("./evento")).textoEvento
    expect(ev("Erro no agente: não consegui salvar o estado: ENOSPC", { computador: "pc-1", log: true }).detalhe).toBe("não consegui salvar o estado: ENOSPC")
    expect(ev("Erro no agente: " + "x".repeat(400), { computador: "pc-1", log: true }).detalhe).toHaveLength(200)
    expect(ev("o login venceu", { computador: "pc-1", conta: "c1", motivo: "precisa_login" }).detalhe).toBeNull()
    expect(ev("", { computador: "pc-1" }).detalhe).toBeNull()
    expect(ev("texto", { computador: "pc-1", erro: "o erro de verdade" }).detalhe).toBe("o erro de verdade")
  })
})

describe("textoEvento da troca que não firmou (0.4.5)", () => {
  it("o painel monta o título com as contas que conhece; sem conta, fica genérico", async () => {
    const { textoEvento } = await import("./evento")
    const t = ((k: string, v?: Record<string, unknown>) => `[${k}${v ? ` ${JSON.stringify(v)}` : ""}]`) as never
    const estado = {
      contas: [{ id: "c-a", email: "a@exemplo.com" } as never, { id: "c-b", email: "b@exemplo.com" } as never],
      computadores: [{ id: "pc-1", nome: "MacBook" } as never],
    }
    const ev = (dados: Record<string, unknown>) =>
      textoEvento({ id: 1, em: "2026-10-13T18:00:00.000Z", tipo: "alerta", texto: "texto do banco", dados }, estado, { t, tx: t, idioma: "pt-BR" } as never)
    const r = ev({ motivo: "troca_falhou", computador: "pc-1", de: "c-a", para: "c-b" })
    expect(r.titulo).toContain("evento.trocaFalhou ")
    expect(r.titulo).toContain('"computador":"MacBook"')
    expect(r.titulo).toContain('"para":"b@exemplo.com"')
    expect(r.detalhe).toContain('"de":"a@exemplo.com"')
    const s = ev({ motivo: "troca_falhou", computador: "pc-1", de: null, para: null })
    expect(s.titulo).toContain("evento.trocaFalhouSemConta")
    expect(s.detalhe).toBeNull()
  })
})

describe("textoEvento da conta saindo e da folga acabando (0.13.0)", () => {
  const t = ((k: string, v?: Record<string, unknown>) => `[${k}${v ? ` ${JSON.stringify(v)}` : ""}]`) as never
  const i = { t, tx: t, idioma: "pt-BR" } as never
  const estado = { contas: [{ id: "c1", email: "a@exemplo.com" } as never], computadores: [] }
  const evento = (tipo: "info" | "alerta", dados: Record<string, unknown>) => ({ id: 1, em: "2026-11-06T20:00:00.000Z", tipo, texto: "x", dados })
  it("saindo, de volta e removida, com o e-mail do evento quando a conta já não está na lista", async () => {
    const { textoEvento } = await import("./evento")
    expect(textoEvento(evento("info", { conta: "c1", email: "a@exemplo.com", saindo: true, minutos: 10 }), estado, i).titulo).toBe(
      '[evento.contaSaindo {"conta":"a@exemplo.com","minutos":10}]'
    )
    expect(textoEvento(evento("info", { conta: "c1", saindo: false }), estado, i).titulo).toBe('[evento.contaVoltou {"conta":"a@exemplo.com"}]')
    expect(textoEvento(evento("info", { conta: "c1", restaurada: true }), estado, i).titulo).toBe('[evento.contaVoltou {"conta":"a@exemplo.com"}]')
    expect(textoEvento(evento("info", { conta: "sumiu", email: "b@exemplo.com", removida: true }), estado, i).titulo).toBe(
      '[evento.contaRemovida {"conta":"b@exemplo.com"}]'
    )
  })
  it("folga acabando: com uma conta, sem nenhuma, e a próxima que libera no detalhe", async () => {
    const { textoEvento } = await import("./evento")
    const uma = textoEvento(
      evento("alerta", { motivo: "folga_acabando", email: "a@exemplo.com", pct: 32, proxima_email: "b@exemplo.com", libera_em: "2026-11-06T22:00:00.000Z" }),
      estado,
      i
    )
    expect(uma.titulo).toBe('[evento.folgaUma {"conta":"a@exemplo.com"}]')
    expect(uma.detalhe).toMatch(/^\[evento\.folgaProxima \{"conta":"b@exemplo\.com","quando":".+"\}\]$/)
    const nenhuma = textoEvento(evento("alerta", { motivo: "folga_acabando", email: null, proxima_email: null }), estado, i)
    expect(nenhuma.titulo).toBe("[evento.folgaNenhuma]")
    expect(nenhuma.detalhe).toBe(null)
  })
  it("sem conta livre (0070): com folga reservada a um projeto, o detalhe diz quantas e de qual", async () => {
    const { textoEvento } = await import("./evento")
    const presa = (dados: Record<string, unknown>) => textoEvento(evento("alerta", { motivo: "sem_livre", ...dados }), estado, i).detalhe
    expect(presa({ reservadas: 4, projetos: "Alfa" })).toBe('[evento.semLivreReservadas {"n":4,"projetos":"Alfa"}]')
    expect(presa({ reservadas: 1, projetos: "Alfa" })).toBe('[evento.semLivreReservada {"projetos":"Alfa"}]')
    for (const d of [{}, { reservadas: 0, projetos: "Alfa" }, { reservadas: "4", projetos: "Alfa" }, { reservadas: 2 }]) expect(presa(d)).toBeNull()
    const { en, pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    for (const dic of [pt, en]) {
      expect(traduzir(dic, {}, "evento.semLivreReservadas", { n: 4, projetos: "Alfa" })).toMatch(/4 .*Alfa/)
      expect(traduzir(dic, {}, "evento.semLivreReservada", { projetos: "Alfa" })).toMatch(/1 .*Alfa/)
    }
  })
  it("sem conta livre (0070 e 0072): com as conversas do projeto fora da conta dele, o detalhe manda reabrir o programa", async () => {
    const { textoEvento } = await import("./evento")
    const detalhe = (dados: Record<string, unknown>) => textoEvento(evento("alerta", { motivo: "sem_livre", ...dados }), estado, i).detalhe
    expect(detalhe({ reservadas: 4, projetos: "Alfa", fora: "Alfa / Site" })).toBe('[evento.semLivreFora {"projetos":"Alfa","fora":"Alfa / Site"}]')
    for (const fora of [null, "", 3]) expect(detalhe({ reservadas: 4, projetos: "Alfa", fora })).toBe('[evento.semLivreReservadas {"n":4,"projetos":"Alfa"}]')
    expect(detalhe({ reservadas: 0, projetos: "Alfa", fora: "Alfa" }), "sem conta reservada, não há para onde ir").toBeNull()
  })
  it("conversas de projeto fora da conta dele (0072): diz qual, onde e o que fazer, nos dois idiomas", async () => {
    const { textoEvento } = await import("./evento")
    const r = textoEvento(evento("alerta", { motivo: "fora_da_trilha", computador: "pc-x", empresa: "e1", projeto: "Alfa / Site", conversas: 3 }), estado, i)
    expect(r.titulo).toMatch(/^\[evento\.foraDaTrilha \{"projeto":"Alfa \/ Site","computador":".+"\}\]$/)
    expect(r.detalhe).toBe("[evento.foraDaTrilhaDetalhe]")
    expect(textoEvento(evento("alerta", { motivo: "fora_da_trilha", computador: "pc-x" }), estado, i).titulo).toContain('"projeto":"?"')
    const { en, pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    expect(traduzir(pt, {}, "evento.foraDaTrilhaDetalhe")).toMatch(/Feche e abra de novo/)
    expect(traduzir(en, {}, "evento.foraDaTrilhaDetalhe")).toMatch(/Close and reopen/)
    for (const dic of [pt, en]) expect(traduzir(dic, {}, "evento.foraDaTrilha", { projeto: "Alfa", computador: "Mac" })).toMatch(/Alfa.*Mac/)
  })
  it("a troca pedida que não saiu (0071): a conta e o computador no título, e o motivo no detalhe", async () => {
    const { textoEvento } = await import("./evento")
    const saiu = (porque: unknown) => textoEvento(evento("alerta", { motivo: "troca_pedida_saiu", computador: "pc-x", conta: "c-x", porque }), estado, i)
    expect(saiu("venceu").titulo).toMatch(/^\[evento\.trocaPedidaSaiu \{/)
    expect(saiu("venceu").detalhe).toBe("[evento.trocaPedidaVenceu]")
    for (const outro of ["recusada", null, undefined]) expect(saiu(outro).detalhe).toBe("[evento.trocaPedidaRecusada]")
    const { en, pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    for (const dic of [pt, en]) {
      expect(traduzir(dic, {}, "evento.trocaPedidaSaiu", { computador: "Mac", conta: "a@exemplo.com" })).toMatch(/Mac.*a@exemplo\.com/)
      for (const k of ["evento.trocaPedidaVenceu", "evento.trocaPedidaRecusada"]) expect(traduzir(dic, {}, k)).not.toBe(k)
    }
  })
  it("os textos novos existem nos dois idiomas", async () => {
    const { en, pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    for (const dic of [pt, en])
      for (const k of ["evento.contaSaindo", "evento.contaVoltou", "evento.contaRemovida", "evento.folgaUma", "evento.folgaNenhuma", "evento.folgaProxima", "evento.usoEstranho", "evento.usoEstranhoDetalhe",
        "evento.etapaComecou", "evento.etapaAprovada", "evento.etapaFalhou", "evento.etapaRazaoTroca", "evento.etapaRazaoVoltou"])
        expect(traduzir(dic, {}, k, { conta: "x", minutos: 10, quando: "y", pontos: 12, para: "0.24.0", computador: "pc" })).not.toBe(k)
  })
  it("uso estranho (0.24.0): a conta e os pontos no título, 'pode ser' no detalhe; dado faltando não quebra", async () => {
    const { textoEvento } = await import("./evento")
    const r = textoEvento(evento("alerta", { motivo: "uso_estranho", conta: "c-x", email: "fora@exemplo.com", pontos: 15 }), estado, i)
    expect(r.titulo).toBe('[evento.usoEstranho {"conta":"fora@exemplo.com","pontos":15}]')
    expect(r.detalhe).toBe("[evento.usoEstranhoDetalhe]")
    const sem = textoEvento(evento("alerta", { motivo: "uso_estranho" }), estado, i)
    expect(sem.titulo).toMatch(/^\[evento\.usoEstranho \{.*"pontos":"\?"\}\]$/)
    const { pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    expect(traduzir(pt, {}, "evento.usoEstranhoDetalhe")).toMatch(/^Pode ser uso fora do Reveza/)
  })
  it("a etapa da atualização (0.24.0): começou, aprovada e o primeiro com problema, com o motivo traduzido", async () => {
    const { textoEvento } = await import("./evento")
    const comecou = textoEvento(evento("info", { etapa: "observando", computador: "pc-x", para: "0.24.0", minutos: 60 }), estado, i)
    expect(comecou.titulo).toMatch(/^\[evento\.etapaComecou \{.*"para":"0\.24\.0".*"minutos":60\}\]$/)
    const ok = textoEvento(evento("info", { etapa: "aprovada", computador: "pc-x", para: "0.24.0", minutos: 60 }), estado, i)
    expect(ok.titulo).toMatch(/^\[evento\.etapaAprovada /)
    const troca = textoEvento(evento("alerta", { motivo: "atualizacao_falhou", parte: "etapa", razao: "troca_falhou", para: "0.24.0", computador: "pc-x", erro: "uma troca" }), estado, i)
    expect(troca.titulo).toMatch(/^\[evento\.etapaFalhou /)
    expect(troca.detalhe).toBe("[evento.etapaRazaoTroca]")
    const voltou = textoEvento(evento("alerta", { motivo: "atualizacao_falhou", parte: "etapa", razao: "voltou", para: "0.24.0" }), estado, i)
    expect(voltou.detalhe).toBe("[evento.etapaRazaoVoltou]")
    // razão que este painel não conhece e minutos fora do formato: sem detalhe e "?" (nunca o valor cru do banco)
    const outra = textoEvento(evento("alerta", { motivo: "atualizacao_falhou", parte: "etapa", razao: "<b>x</b>", para: "x" }), estado, i)
    expect(outra.detalhe).toBe(null)
    expect(outra.titulo).toMatch(/"para":"\?"/)
    expect(textoEvento(evento("info", { etapa: "observando", minutos: "60" }), estado, i).titulo).toMatch(/"minutos":"\?"/)
    // o primeiro parado há mais de 6 h cedeu o lugar (revisão da 0.24.0)
    const cedida = textoEvento(evento("info", { etapa: "cedida", computador: "pc-x", para: "0.24.0" }), estado, i)
    expect(cedida.titulo).toMatch(/^\[evento\.etapaCedida \{.*"para":"0\.24\.0".*\}\]$/)
    const { pt, en } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    for (const dic of [pt, en]) expect(traduzir(dic, {}, "evento.etapaCedida", { para: "0.24.0", computador: "pc" })).not.toBe("evento.etapaCedida")
    // o primeiro que quase não fica ligado: o aviso diz quanto ele ficou e como não esperar (revisão 2 da 0.24.0)
    const demorada = textoEvento(evento("info", { etapa: "demorada", computador: "pc-x", para: "0.24.0", minutos: 60, presente: 12 }), estado, i)
    expect(demorada.titulo).toMatch(/^\[evento\.etapaDemorada \{.*"presente":12.*\}\]$/)
    expect(demorada.titulo).toMatch(/"minutos":60/)
    expect(textoEvento(evento("info", { etapa: "demorada", presente: "12" }), estado, i).titulo).toMatch(/"presente":"\?"/)
    for (const dic of [pt, en]) {
      const tx = traduzir(dic, {}, "evento.etapaDemorada", { para: "0.24.0", computador: "pc", presente: 12, minutos: 60 })
      expect(tx).not.toBe("evento.etapaDemorada")
      expect(tx).toMatch(/12/)
    }
  })
})

describe("textoEvento: a espera das sessões e a prioridade dos projetos (0.22.4)", () => {
  async function tradutor(idioma: "pt-BR" | "en") {
    const { en, pt } = await import("@/i18n/dicionario")
    const { traduzir } = await import("@/i18n/traduzir")
    const dic = idioma === "en" ? en : pt
    const t = (k: string, v?: Record<string, string | number>) => traduzir(dic, {}, k, v)
    return { t, tx: t, idioma } as never
  }
  const estado = { contas: [], computadores: [{ id: "pc1", nome: "Notebook" }] } as never
  const ev = (tipo: string, dados: Record<string, unknown>) =>
    ({ id: 1, em: "2026-11-28T12:00:00Z", tipo, texto: "", dados }) as never

  it("o aviso das críticas não sai como conta que chegou a 0% (JÁ EXISTIA, corrigido junto)", async () => {
    for (const idioma of ["pt-BR", "en"] as const) {
      const i = await tradutor(idioma)
      const segura = textoEvento(ev("aviso", { criticas: "segurando", gatilho: 90, computador: "pc1" }), estado, i)
      expect(segura.titulo).toContain("90%")
      expect(segura.titulo).not.toMatch(/(^|\D)0%|evento\./)
      const volta = textoEvento(ev("info", { criticas: "liberadas", computador: "pc1" }), estado, i)
      expect(volta.titulo).not.toMatch(/evento\./)
      expect(volta.titulo).not.toBe(segura.titulo)
    }
  })

  it("o login perto de acabar: uma conta, várias, e a nuvem que mandou só as primeiras (0.34.0)", async () => {
    const a = { email: "a@exemplo.com", ate_em: "2030-05-10T12:00:00+00:00" }
    const b = { email: "b@exemplo.com", ate_em: "2030-05-12T12:00:00+00:00" }
    for (const idioma of ["pt-BR", "en"] as const) {
      const i = await tradutor(idioma)
      const ler = (dados: Record<string, unknown>) => textoEvento(ev("alerta", { motivo: "login_vence", ...dados }), estado, i)
      const uma = ler({ total: 1, contas: [a] })
      expect(uma.titulo).toContain("a@exemplo.com")
      expect(uma.detalhe).toMatch(idioma === "en" ? /^Sign-in end date: a@exemplo\.com, May 10, .+ from 3 days before that/ : /^Data do fim do login: a@exemplo\.com, 10\/05, .+ a partir de 3 dias antes/)
      const duas = ler({ total: 2, contas: [a, b] })
      expect(duas.titulo).toMatch(/ 2 /)
      expect(duas.detalhe).toMatch(/a@exemplo\.com.*b@exemplo\.com/)
      expect(ler({ total: 15, contas: [a, b] }).titulo).toMatch(/ 15 /)
      for (const torto of [{}, { contas: null }, { contas: [null, {}, { email: "x" }, { email: "x", ate_em: "ontem" }] }]) {
        const r = ler(torto)
        expect(r.titulo).toMatch(/ \? /)
        expect(r.detalhe).toBeNull()
      }
      for (const r of [uma, duas]) expect(`${r.titulo} ${r.detalhe}`).not.toMatch(/evento\.|Invalid|undefined/)
    }
  })

  it("o aviso da conta em uso fora da regra dela diz a conta e o computador, sem 'chegou a 0%' (0.26.0)", async () => {
    const comConta = { contas: [{ id: "c1", email: "conta@exemplo.com" }], computadores: [{ id: "pc1", nome: "Notebook" }] } as never
    for (const idioma of ["pt-BR", "en"] as const) {
      const i = await tradutor(idioma)
      const teto = textoEvento(ev("aviso", { regra: "teto", conta: "c1", computador: "pc1" }), comConta, i)
      const agenda = textoEvento(ev("aviso", { regra: "agenda", conta: "c1", computador: "pc1" }), comConta, i)
      for (const r of [teto, agenda]) {
        expect(r.titulo).toContain("conta@exemplo.com")
        expect(r.titulo).toContain("Notebook")
        expect(r.titulo).not.toMatch(/(^|\D)0%|evento\./)
      }
      expect(teto.titulo).not.toBe(agenda.titulo)
    }
    const pt = await tradutor("pt-BR")
    expect(textoEvento(ev("aviso", { regra: "teto", conta: "c1", computador: "pc1" }), comConta, pt).titulo).toContain("limite da semana")
    expect(textoEvento(ev("aviso", { regra: "agenda", conta: "c1", computador: "pc1" }), comConta, pt).titulo).toContain("agenda")
  })

  it("a espera da prioridade baixa começa e acaba com texto próprio", async () => {
    for (const idioma of ["pt-BR", "en"] as const) {
      const i = await tradutor(idioma)
      const segura = textoEvento(ev("aviso", { prioridade: "segurando", gatilho: 75, computador: "pc1" }), estado, i)
      expect(segura.titulo).toContain("75%")
      expect(segura.titulo).toContain("Notebook")
      expect(segura.titulo).not.toMatch(/evento\./)
      const volta = textoEvento(ev("info", { prioridade: "liberadas", computador: "pc1" }), estado, i)
      expect(volta.titulo).toContain("Notebook")
      expect(volta.titulo).not.toMatch(/evento\./)
    }
    const pt = await tradutor("pt-BR")
    expect(textoEvento(ev("aviso", { prioridade: "segurando", gatilho: 75, computador: "pc1" }), estado, pt).titulo).toContain("prioridade baixa")
  })

  it("a mudança de prioridade no painel diz o projeto e a escolha (sem confundir com contas)", async () => {
    const pt = await tradutor("pt-BR")
    const mudou = textoEvento(ev("info", { prioridade_mudou: true, nome: "Loja", antes: null, depois: "baixa" }), estado, pt)
    expect(mudou.titulo).toContain("Loja")
    expect(mudou.titulo).toContain("baixa")
    const segue = textoEvento(ev("info", { prioridade_mudou: true, nome: "Loja", antes: "alta", depois: null }), estado, pt)
    expect(segue.titulo).toContain("Loja")
    expect(segue.titulo).toContain("projeto de cima")
    const en = await tradutor("en")
    const mudouEn = textoEvento(ev("info", { prioridade_mudou: true, nome: "Store", antes: null, depois: "alta" }), estado, en)
    expect(mudouEn.titulo).toContain("Store")
    expect(mudouEn.titulo).toContain("high")
    // valor fora da lista não vira chave de tradução
    const estranho = textoEvento(ev("info", { prioridade_mudou: true, nome: "X", depois: "__proto__" }), estado, pt)
    expect(estranho.titulo).not.toMatch(/evento\.|__proto__/)
  })
})
