import { afterEach, describe, expect, it, vi } from "vitest"

import { coresPorWorkspace } from "@/lib/cores"
import { provedorDaConta, versaoMaisNova } from "@/dados/derivados"
import { andamentoDaAtualizacao, PEDIDO_ATUALIZAR, versaoDisponivel } from "@/lib/atualizar"
import { andamentoDoConserto, diagnosticoDoComando, podeCorrigir } from "@/lib/conserto"
import { FonteDemo, gerarDemo, versaoAnterior, versaoDemo } from "./demo"
import { loginRenovado } from "@/lib/prazo-login"
import { faixasDeAlerta } from "./derivados"
import { ErroPainel } from "./fonte"
import PACOTE from "../../package.json"

afterEach(() => vi.unstubAllEnvs())

const AGORA = new Date("2026-10-08T15:20:00-03:00")
const nova = () => new FonteDemo({ agora: () => AGORA, atrasoMs: 0, relogio: false })

describe("FonteDemo", () => {
  it("gera 7 contas fictícias (5 do Claude e 2 do agy), 2 computadores, 30 dias de uso e eventos", async () => {
    const f = nova()
    const e = await f.carregar()
    expect(e.contas).toHaveLength(7)
    expect(e.computadores).toHaveLength(2)
    expect(e.contas.every((c) => c.email.endsWith("@exemplo.com"))).toBe(true)
    expect(e.eventos.length).toBeGreaterThan(5)
    const uso = await f.uso({
      de: new Date(AGORA.getTime() - 31 * 86_400_000),
      ate: new Date(AGORA.getTime() + 3_600_000),
    })
    const dias = new Set(uso.map((l) => l.hora.slice(0, 10)))
    expect(dias.size).toBeGreaterThanOrEqual(28)
    expect(uso.every((l) => l.usd >= 0 && l.entrada >= 0 && !l.projeto.includes("/"))).toBe(true)
    const sessoes = await f.sessoes({ de: new Date(AGORA.getTime() - 31 * 86_400_000), ate: AGORA })
    expect(sessoes.length).toBeGreaterThan(30)
  })

  it("é determinística pela semente", () => {
    const a = gerarDemo(AGORA, 7)
    const b = gerarDemo(AGORA, 7)
    const c = gerarDemo(AGORA, 8)
    expect(JSON.stringify(a.uso)).toBe(JSON.stringify(b.uso))
    expect(JSON.stringify(a.uso)).not.toBe(JSON.stringify(c.uso))
  })

  it("o histórico termina no uso que as contas mostram agora", () => {
    const d = gerarDemo(AGORA, 7)
    for (const c of d.contas) {
      const ultimo = d.historico.filter((p) => p.contaId === c.id).pop()
      const p7 = c.janelas.find((j) => j.tipo === "seven_day")?.pct
      if (!ultimo || p7 == null) continue
      expect(Math.abs((ultimo.p7 ?? 0) - p7)).toBeLessThan(1.5)
    }
  })

  it("devolve cópias: mexer no instantâneo não muda a fonte", async () => {
    const f = nova()
    const e = await f.carregar()
    e.contas[0].email = "mudado@exemplo.com"
    expect((await f.carregar()).contas[0].email).not.toBe("mudado@exemplo.com")
  })

  it("config: recusa aviso maior ou igual à troca, como o banco", async () => {
    const f = nova()
    await expect(f.salvarConfig({ aviso: 96 })).rejects.toBeInstanceOf(ErroPainel)
    await f.salvarConfig({ aviso: 80, troca: 85, modo: "rodizio" })
    const e = await f.carregar()
    expect(e.config).toMatchObject({ aviso: 80, troca: 85, modo: "rodizio" })
  })

  it("trocar agora: não pega conta de outro computador e grava evento e auditoria", async () => {
    const f = nova()
    await expect(f.trocarAgora("pc-notebook", "conta-pessoal")).rejects.toMatchObject({ codigo: "conta_ocupada" })
    await f.trocarAgora("pc-notebook", "conta-reserva")
    const e = await f.carregar()
    expect(e.computadores.find((c) => c.id === "pc-notebook")?.atribuicao?.contaId).toBe("conta-reserva")
    expect(e.eventos[0]).toMatchObject({ tipo: "troca", dados: { de: "conta-trabalho", para: "conta-reserva" } })
    expect((await f.auditoria(1))[0].acao).toBe("trocar")
  })

  it("o agy na demonstração (v3): mesmo e-mail do Claude, atribuição própria e troca que não toca na do Claude", async () => {
    const f = nova()
    const e = await f.carregar()
    const doAgy = e.contas.filter((c) => c.provedor === "agy")
    expect(doAgy.map((c) => c.id).sort()).toEqual(["conta-agy-livre", "conta-agy-trabalho"])
    // o mesmo e-mail existe nos dois provedores, como contas separadas
    expect(e.contas.filter((c) => c.email === "trabalho@exemplo.com").map((c) => c.provedor).sort()).toEqual(["agy", "claude"])
    // o Desktop tem uma atribuição de cada provedor, com contas diferentes
    const desktop = e.computadores.find((c) => c.id === "pc-desktop")
    expect(desktop?.atribuicao?.contaId).toBe("conta-pessoal")
    expect(desktop?.atribuicaoAgy?.contaId).toBe("conta-agy-trabalho")
    // o uso em tokens é só do Claude: nenhuma linha de uso é de conta do agy
    const uso = await f.uso({ de: new Date(AGORA.getTime() - 31 * 86_400_000), ate: new Date(AGORA.getTime() + 3_600_000) })
    expect(uso.some((l) => l.contaId?.startsWith("conta-agy"))).toBe(false)
    // usar agora a outra conta do agy no Desktop: muda só a atribuição do agy
    await f.trocarAgora("pc-desktop", "conta-agy-livre")
    const depois = await f.carregar()
    const desktop2 = depois.computadores.find((c) => c.id === "pc-desktop")
    expect(desktop2?.atribuicaoAgy?.contaId).toBe("conta-agy-livre")
    expect(desktop2?.atribuicao?.contaId).toBe("conta-pessoal")
    expect(depois.contas.find((c) => c.id === "conta-agy-trabalho")?.posse).toBe(null)
  })

  it("remover a conta do agy em uso: o computador passa para outra do agy, e a do Claude nem é lida", async () => {
    const f = nova()
    await f.removerConta("conta-agy-trabalho")
    const e = await f.carregar()
    const desktop = e.computadores.find((c) => c.id === "pc-desktop")
    expect(desktop?.atribuicaoAgy).toMatchObject({ contaId: "conta-agy-livre", motivo: "a conta em uso foi removida" })
    expect(desktop?.atribuicao?.contaId).toBe("conta-pessoal")
  })

  it("trocar agora: conta pausada não entra à mão, como na nuvem", async () => {
    const f = nova()
    await f.salvarConta("conta-reserva", { pausada: true })
    await expect(f.trocarAgora("pc-notebook", "conta-reserva")).rejects.toMatchObject({ codigo: "conta_pausada" })
  })

  it("remover conta: fica pausada e sai depois do prazo; a em uso passa o computador para outra antes; sem outra, recusa e fica", async () => {
    let agora = AGORA.getTime()
    const f = new FonteDemo({ agora: () => new Date(agora), atrasoMs: 0, relogio: false })
    await f.removerConta("conta-cliente")
    const cliente = (await f.carregar()).contas.find((c) => c.id === "conta-cliente")
    expect(cliente).toMatchObject({ pausada: true, saiEm: new Date(agora + 10 * 60_000).toISOString() })
    expect((await f.auditoria(1))[0].acao).toBe("remover_conta")
    // a única fora de uso, com login e abaixo de 100% é a reserva: vai para ela
    await f.removerConta("conta-trabalho")
    let e = await f.carregar()
    const notebook = e.computadores.find((c) => c.id === "pc-notebook")
    expect(notebook?.atribuicao).toMatchObject({ contaId: "conta-reserva", motivo: "a conta em uso foi removida" })
    expect(e.eventos.find((x) => x.tipo === "troca")).toMatchObject({ dados: { de: "conta-trabalho", para: "conta-reserva" } })
    await expect(f.removerConta("conta-reserva")).rejects.toMatchObject({ codigo: "remover_sem_outra" })
    // passado o prazo, as duas saem de vez, e a preferida removida sai do computador
    agora += 10 * 60_000
    e = await f.carregar()
    expect(e.contas.map((c) => c.id)).not.toContain("conta-cliente")
    expect(e.contas.map((c) => c.id)).not.toContain("conta-trabalho")
    expect(e.contas.map((c) => c.id)).toContain("conta-reserva")
    expect(e.computadores.find((c) => c.id === "pc-notebook")?.contaPreferidaId).toBe(null)
    expect(e.eventos[0]).toMatchObject({ tipo: "info", dados: { removida: true } })
  })

  it("desfazer no prazo devolve a conta com a pausa de antes; a pausa não muda enquanto ela sai; depois do prazo, já saiu", async () => {
    let agora = AGORA.getTime()
    const f = new FonteDemo({ agora: () => new Date(agora), atrasoMs: 0, relogio: false })
    await f.salvarConta("conta-cliente", { pausada: true })
    await f.removerConta("conta-cliente")
    await f.removerConta("conta-reserva")
    await expect(f.salvarConta("conta-reserva", { pausada: false })).rejects.toMatchObject({ codigo: "conta_saindo" })
    await f.desfazerRemocao("conta-cliente")
    await f.desfazerRemocao("conta-reserva")
    const e = await f.carregar()
    expect(e.contas.find((c) => c.id === "conta-cliente")).toMatchObject({ pausada: true, saiEm: null })
    expect(e.contas.find((c) => c.id === "conta-reserva")).toMatchObject({ pausada: false, saiEm: null })
    expect((await f.auditoria(1))[0].acao).toBe("desfazer_remocao")
    expect(e.eventos[0]).toMatchObject({ tipo: "info", dados: { saindo: false } })
    await f.removerConta("conta-cliente")
    agora += 11 * 60_000
    await f.carregar()
    await expect(f.desfazerRemocao("conta-cliente")).rejects.toMatchObject({ codigo: "conta_ja_saiu" })
  })

  it("chave de API no formato do banco, mostrada uma vez", async () => {
    const f = nova()
    const { chave } = await f.criarChave("teste", ["ler"])
    expect(chave).toMatch(/^rvz_[a-z0-9]{6}_[0-9a-f]{64}$/)
    const e = await f.carregar()
    expect(e.chaves[0].prefixo).toMatch(/^rvz_[a-z0-9]{6}$/)
    expect(JSON.stringify(e.chaves)).not.toContain(chave)
  })

  it("convite e webhook validam a entrada", async () => {
    const f = nova()
    await expect(f.convidar("sem-arroba", "leitura")).rejects.toMatchObject({ codigo: "email_invalido" })
    await expect(f.criarWebhook("http://inseguro.exemplo.com", ["troca"])).rejects.toMatchObject({
      codigo: "url_invalida",
    })
    await f.convidar("Nova@Exemplo.com", "admin")
    expect((await f.carregar()).convites.some((c) => c.email === "nova@exemplo.com")).toBe(true)
  })

  it("conta preferida: uma por computador, passa para ela se estiver livre e sai com o computador revogado", async () => {
    const f = nova()
    // a do Notebook não pode ser preferida do Desktop
    await expect(f.preferirConta("pc-desktop", "conta-trabalho")).rejects.toMatchObject({ codigo: "preferida_de_outro" })
    // ocupada pelo Desktop: fica gravada, mas o Notebook continua na dele
    await f.preferirConta("pc-notebook", "conta-pessoal")
    let e = await f.carregar()
    let pc = e.computadores.find((c) => c.id === "pc-notebook")
    expect(pc?.contaPreferidaId).toBe("conta-pessoal")
    expect(pc?.atribuicao?.contaId).toBe("conta-trabalho")
    expect((await f.auditoria(1))[0].acao).toBe("preferida")
    // livre: passa para ela na hora, com o motivo da regra
    await f.preferirConta("pc-desktop", "conta-cliente")
    e = await f.carregar()
    pc = e.computadores.find((c) => c.id === "pc-desktop")
    expect(pc?.atribuicao).toMatchObject({ contaId: "conta-cliente", motivo: "conta preferida deste computador" })
    expect(e.contas.find((c) => c.id === "conta-pessoal")?.posse).toBeNull()
    // tirar e revogar
    await f.preferirConta("pc-notebook", null)
    expect((await f.carregar()).computadores.find((c) => c.id === "pc-notebook")?.contaPreferidaId).toBeNull()
    await f.revogarComputador("pc-desktop")
    expect((await f.carregar()).computadores.find((c) => c.id === "pc-desktop")?.contaPreferidaId).toBeNull()
    await f.preferirConta("pc-notebook", "conta-cliente")
    expect((await f.carregar()).computadores.find((c) => c.id === "pc-notebook")?.contaPreferidaId).toBe("conta-cliente")
  })

  it("modelo da conta: grava em minúsculas, vazio limpa e formato inválido não muda nada", async () => {
    const f = nova()
    await f.salvarConta("conta-pessoal", { modelo: "  Claude-Opus-5-5[1m] " })
    expect((await f.carregar()).contas.find((c) => c.id === "conta-pessoal")?.modelo).toBe("claude-opus-5-5[1m]")
    await expect(f.salvarConta("conta-pessoal", { modelo: "opus 5", prioridade: 9 })).rejects.toMatchObject({ codigo: "modelo_invalido" })
    const c = (await f.carregar()).contas.find((x) => x.id === "conta-pessoal")
    expect(c?.modelo).toBe("claude-opus-5-5[1m]")
    expect(c?.prioridade).not.toBe(9)
    await f.salvarConta("conta-pessoal", { modelo: "" })
    expect((await f.carregar()).contas.find((x) => x.id === "conta-pessoal")?.modelo).toBeNull()
    // sem a chave, o modelo fica como está
    await f.salvarConta("conta-trabalho", { pausada: false })
    expect((await f.carregar()).contas.find((x) => x.id === "conta-trabalho")?.modelo).toBe("opus")
  })

  it("saída enxuta: liga e desliga por computador, com registro; computador revogado recusa", async () => {
    const f = nova()
    await f.enxugarComputador("pc-desktop", true)
    expect((await f.carregar()).computadores.find((c) => c.id === "pc-desktop")?.enxugar).toBe(true)
    expect((await f.auditoria(1))[0].acao).toBe("enxugar")
    await f.enxugarComputador("pc-desktop", false)
    expect((await f.carregar()).computadores.find((c) => c.id === "pc-desktop")?.enxugar).toBe(false)
    await f.revogarComputador("pc-desktop")
    await expect(f.enxugarComputador("pc-desktop", true)).rejects.toMatchObject({ codigo: "computador_revogado" })
  })

  it("revogar computador solta as contas dele", async () => {
    const f = nova()
    await f.revogarComputador("pc-desktop")
    const e = await f.carregar()
    expect(e.computadores.find((c) => c.id === "pc-desktop")?.revogado).toBe(true)
    expect(e.contas.find((c) => c.id === "conta-pessoal")?.posse).toBeNull()
  })

  it("computador novo: aparece pendente, pede, a pessoa digita o código no escolhido e ele entra", async () => {
    let agora = AGORA.getTime()
    const f = new FonteDemo({ agora: () => new Date(agora), atrasoMs: 0, relogio: false })
    const { codigo, computadorId } = await f.criarAcessoComputador()
    expect(codigo).toMatch(/^rvzc_/)
    expect((await f.carregar()).computadores.find((c) => c.id === computadorId)?.sistema).toBe("pendente")
    await f.escolherAprovador(computadorId!, "pc-notebook")
    expect((await f.estadoLigacao(computadorId!)).fase).toBe("esperando_pedido")
    agora += 6_000
    const pedindo = await f.estadoLigacao(computadorId!)
    expect(pedindo.fase).toBe("esperando_codigo")
    expect(pedindo.aprovadorId).toBe("pc-notebook")
    agora += 10_000
    expect((await f.estadoLigacao(computadorId!)).fase).toBe("entregue")
    agora += 2_000
    expect((await f.estadoLigacao(computadorId!)).fase).toBe("ligado")
    expect((await f.carregar()).computadores.find((c) => c.id === computadorId)?.sistema).toBe("macos")
  })

  it("em inglês, os textos de exemplo saem em inglês (nomes, organizações, projetos, e-mails)", async () => {
    const f = new FonteDemo({ agora: () => AGORA, atrasoMs: 0, relogio: false, idioma: "en" })
    const e = await f.carregar()
    expect(e.eu.nome).toBe("Admin")
    expect(e.contas.map((c) => c.email)).toContain("work@example.com")
    expect(e.contas.map((c) => c.organizacao)).toContain("Example Company")
    const uso = await f.uso({ de: new Date(AGORA.getTime() - 3 * 86_400_000), ate: AGORA })
    const tudo = JSON.stringify([e, uso, await f.auditoria(50), await f.sessoes({ de: new Date(0), ate: AGORA })])
    expect(tudo).not.toMatch(/exemplo|Administração|Laboratório|loja-online|modelo-grande/)
    expect(e.contas[0].id).toBe("conta-trabalho") // ids não mudam
    f.usarIdioma("pt-BR")
    expect((await f.carregar()).eu.nome).toBe("Administração")
  })

  it("tem contas de um mesmo workspace, para a cor por workspace aparecer", () => {
    const d = gerarDemo(AGORA, 7)
    const cores = coresPorWorkspace(d.contas)
    const empresa = d.contas.filter((c) => c.organizacao === "Empresa Exemplo").map((c) => cores.get(c.id)!)
    expect(empresa.length).toBeGreaterThanOrEqual(2)
    expect(new Set(empresa.map((c) => c.cor)).size).toBe(1)
    expect(new Set(empresa.map((c) => c.tom)).size).toBe(empresa.length)
    expect(new Set([...cores.values()].map((c) => c.cor)).size).toBe(new Set(d.contas.map((c) => c.organizacao)).size)
  })

  it("os computadores mostram a versão do pacote, um deles uma atrás (o aviso de atualização aparece)", async () => {
    vi.stubEnv("VITE_REVEZA_VERSAO", "")
    expect(versaoDemo()).toBe(PACOTE.version)
    const e = await nova().carregar()
    const versoes = e.computadores.map((c) => c.versao)
    expect(versoes).toContain(PACOTE.version)
    expect(versoes).toContain(versaoAnterior(PACOTE.version) ?? PACOTE.version)
    expect(faixasDeAlerta(e, AGORA).some((f) => f.tipo === "versao_antiga")).toBe(
      versaoAnterior(PACOTE.version) !== null
    )
  })

  it("com a versão que o instalador passa no build, ela vale; a anterior sai dela, sem número fixo", async () => {
    vi.stubEnv("VITE_REVEZA_VERSAO", "0.1.5")
    const e = await nova().carregar()
    expect(e.computadores.map((c) => c.versao).sort()).toEqual(["0.1.4", "0.1.5"])
    const desktop = e.computadores.find((c) => c.versao === "0.1.4")!
    expect(desktop.diagnostico?.versao).toBe("0.1.4")
    expect(faixasDeAlerta(e, AGORA)).toContainEqual(
      expect.objectContaining({ tipo: "versao_antiga", computadorId: desktop.id })
    )
  })

  it("versão anterior: correção, versão menor, maior, e nenhuma antes da 0.0.0", () => {
    expect(versaoAnterior("0.1.5")).toBe("0.1.4")
    expect(versaoAnterior("0.1.10")).toBe("0.1.9")
    expect(versaoAnterior("0.2.0")).toBe("0.1.0")
    expect(versaoAnterior("1.0.0")).toBe("0.0.0")
    expect(versaoAnterior("0.0.0")).toBeNull()
  })

  it("atualizar leva o computador atrasado até a versão do pacote", async () => {
    vi.useFakeTimers({ now: AGORA })
    try {
      const f = new FonteDemo({ agora: () => AGORA, atrasoMs: 0, relogio: false, versao: "2.3.0" })
      const antes = await f.carregar()
      const atrasado = antes.computadores.find((c) => c.versao === "2.2.0")!
      await f.comando(atrasado.id, "atualizar", { ...PEDIDO_ATUALIZAR })
      await vi.runAllTimersAsync()
      const depois = await f.carregar()
      expect(depois.computadores.map((c) => c.versao)).toEqual(["2.3.0", "2.3.0"])
      expect(faixasDeAlerta(depois, AGORA).some((x) => x.tipo === "versao_antiga")).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it("Corrigir: o Desktop tem problema com conserto; o conserto resolve o mod e a conta e o relógio segue com o que fazer", async () => {
    vi.useFakeTimers()
    try {
      const f = nova()
      const antes = (await f.carregar()).computadores
      expect(podeCorrigir(antes.find((c) => c.id === "pc-notebook")!.diagnostico)).toBe(false)
      expect(podeCorrigir(antes.find((c) => c.id === "pc-desktop")!.diagnostico)).toBe(true)
      const cmd = await f.comando("pc-desktop", "diagnostico", { corrigir: true })
      expect(andamentoDoConserto(await f.lerComando(cmd.id)).fase).toBe("pedido")
      await vi.advanceTimersByTimeAsync(800)
      expect(andamentoDoConserto(await f.lerComando(cmd.id)).fase).toBe("consertando")
      await vi.advanceTimersByTimeAsync(2000)
      const a = andamentoDoConserto(await f.lerComando(cmd.id))
      expect(a).toMatchObject({ fase: "feito", corrigidos: 2, naoDeu: 0 })
      if (a.fase !== "feito") return
      expect(a.itens.map((i) => [i.id, i.consertado?.resultado ?? i.fazer?.slice(0, 6)])).toEqual([
        ["mod", "corrigido"],
        ["credenciais", "corrigido"],
        ["relogio", "acerte"],
      ])
      const e = await f.carregar()
      expect(podeCorrigir(e.computadores.find((c) => c.id === "pc-desktop")!.diagnostico)).toBe(false)
      expect(e.eventos[0]).toMatchObject({ tipo: "info", dados: { conserto: true, corrigidos: 2 } })
      expect((await f.auditoria(1))[0]).toMatchObject({ acao: "comando" })
      // o Rodar agora responde o diagnóstico, como o agente
      const rodar = await f.comando("pc-desktop", "diagnostico")
      await vi.advanceTimersByTimeAsync(2800)
      const rodado = diagnosticoDoComando(await f.lerComando(rodar.id), versaoAnterior(versaoDemo()) ?? versaoDemo())
      expect(rodado!.itens.find((i) => i.id === "credenciais")).toMatchObject({ ok: true })
      expect(rodado!.itens.find((i) => i.id === "relogio")).toMatchObject({ ok: false, fazer: expect.stringMatching(/^acerte/) })
    } finally {
      vi.useRealTimers()
    }
  })

  it("Atualizar: o Desktop tem versão nova; o pedido leva só 'a mais nova' e ele volta na versão nova", async () => {
    vi.useFakeTimers()
    try {
      const f = new FonteDemo({ agora: () => AGORA, atrasoMs: 0, relogio: false, versao: "2.3.0" })
      const antes = await f.carregar()
      const desktop = antes.computadores.find((c) => c.id === "pc-desktop")!
      const outros = versaoMaisNova(antes.computadores.map((c) => c.versao))
      expect(versaoDisponivel(desktop, outros)).toBe("2.3.0")
      expect(versaoDisponivel(antes.computadores.find((c) => c.id === "pc-notebook")!, outros)).toBeNull()
      const cmd = await f.comando("pc-desktop", "atualizar", { ...PEDIDO_ATUALIZAR })
      await vi.advanceTimersByTimeAsync(2700)
      let e = await f.carregar()
      expect(andamentoDaAtualizacao(e.computadores.find((c) => c.id === "pc-desktop")!, await f.lerComando(cmd.id), e.eventos, AGORA)).toMatchObject({
        fase: "atualizando",
        para: "2.3.0",
      })
      await vi.advanceTimersByTimeAsync(4100)
      e = await f.carregar()
      const depois = e.computadores.find((c) => c.id === "pc-desktop")!
      expect(depois.versao).toBe("2.3.0")
      expect(andamentoDaAtualizacao(depois, await f.lerComando(cmd.id), e.eventos, AGORA)).toEqual({ fase: "concluida", para: "2.3.0" })
      expect(e.eventos[0]).toMatchObject({ dados: { atualizacao: "concluida", de: "2.2.0", para: "2.3.0" } })
      expect((await f.auditoria(1)).some((a) => a.acao === "comando")).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("atualizar sozinho começa desligada e muda para de madrugada ou assim que sair", async () => {
    const f = nova()
    expect((await f.carregar()).config.atualizarSozinho).toBe("desligada")
    await f.salvarConfig({ atualizarSozinho: "madrugada" })
    expect((await f.carregar()).config.atualizarSozinho).toBe("madrugada")
  })

  it("assim que sair: quem sabe da versão nova se atualiza sozinho, um por vez, e o Verificar conta a versão", async () => {
    vi.useFakeTimers()
    try {
      const f = nova()
      const antes = await f.carregar()
      const atras = antes.computadores.filter((c) => c.diagnostico?.versaoNova && c.versao !== c.diagnostico.versaoNova)
      expect(atras.length).toBeGreaterThan(0)
      const pc = atras[0]!
      const p = f.salvarConfig({ atualizarSozinho: "assim_que_sair" })
      await vi.advanceTimersByTimeAsync(1000)
      await p
      let agora = await f.carregar()
      expect(agora.config.atualizacaoVez).toMatchObject({ computadorId: pc.id, estado: "em_andamento" })
      expect(agora.eventos[0]!.dados).toMatchObject({ atualizacao: "pedida", sozinho: true, modo: "assim_que_sair" })
      await vi.advanceTimersByTimeAsync(7000)
      agora = await f.carregar()
      expect(agora.computadores.find((c) => c.id === pc.id)!.versao).toBe(pc.diagnostico!.versaoNova)
      expect(agora.config.atualizacaoVez?.estado).toBe("concluida")
      // o Verificar: a resposta conta a versão publicada, como o agente
      const c = await f.comando(pc.id, "atualizar", { conferir: true })
      await vi.advanceTimersByTimeAsync(3000)
      expect((await f.lerComando(c.id))?.resposta).toMatchObject({ ok: true, conferido: true, nova: false })
    } finally {
      vi.useRealTimers()
    }
  })

  it("avisa quem assinou quando algo muda", async () => {
    const f = nova()
    let n = 0
    const cancelar = f.assinar(() => n++)
    await f.salvarConta("conta-reserva", { pausada: true })
    cancelar()
    await f.salvarConta("conta-reserva", { pausada: false })
    expect(n).toBe(1)
  })
})

describe("renomear computador (0029)", () => {
  it("o nome fica, espaços juntos; repetido, longo ou de computador revogado é recusado; vazio volta ao do sistema", async () => {
    const f = nova()
    const antes = await f.carregar()
    const [a, b] = antes.computadores.filter((c) => !c.revogado && c.sistema !== "pendente")
    await f.renomearComputador(a!.id, "  Notebook   da Ana ")
    let pc = (await f.carregar()).computadores.find((c) => c.id === a!.id)!
    expect(pc.nome).toBe("Notebook da Ana")
    expect(pc.nomeDoPainel).toBe(true)
    await expect(f.renomearComputador(b!.id, "NOTEBOOK DA ANA")).rejects.toMatchObject({ codigo: "nome_repetido" })
    await expect(f.renomearComputador(b!.id, "x".repeat(61))).rejects.toMatchObject({ codigo: "nome_invalido" })
    await f.renomearComputador(a!.id, "   ")
    pc = (await f.carregar()).computadores.find((c) => c.id === a!.id)!
    expect(pc.nomeDoPainel).toBe(false)
  })
})

describe("o login do agy na demonstração (v4)", () => {
  it("conectar_agy cria a conta no provedor do agy e responde com o endereço do login do Google", async () => {
    vi.useFakeTimers()
    try {
      const f = nova()
      const pc = (await f.carregar()).computadores[0]!
      const cmd = await f.comando(pc.id, "conectar_agy", { email: "nova-agy@exemplo.com" })
      await vi.advanceTimersByTimeAsync(3000)
      const feito = await f.lerComando(cmd.id)
      expect(feito?.estado).toBe("feito")
      expect(String(feito?.resposta?.url)).toContain("accounts.google.com")
      expect(feito?.resposta?.login_id).toBeTruthy()
      const e = await f.carregar()
      const c = e.contas.find((x) => x.email === "nova-agy@exemplo.com")
      expect(c).toBeTruthy()
      expect(provedorDaConta(c!)).toBe("agy")
      expect(c!.precisaLogin).toBe(false)
      // e nenhuma conta do assistente nasceu com esse e-mail
      expect(e.contas.filter((x) => x.email === "nova-agy@exemplo.com")).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("entrar de novo na conta do assistente põe a data do login semanas à frente; a do AGY não tem data (0.34.0)", async () => {
    vi.useFakeTimers({ now: AGORA })
    try {
      const f = nova()
      const pc = (await f.carregar()).computadores[0]!
      const de = async (id: string) => (await f.carregar()).contas.find((x) => x.id === id)!
      const antes = await de("conta-pessoal")
      await f.comando(pc.id, "entrar_de_novo", { email: antes.email })
      await vi.advanceTimersByTimeAsync(3000)
      expect(loginRenovado(antes.loginAte, (await de("conta-pessoal")).loginAte)).toBe(true)
      await f.comando(pc.id, "entrar_de_novo_agy", { email: "antigravity@exemplo.com" })
      await vi.advanceTimersByTimeAsync(3000)
      expect((await de("conta-agy-livre")).loginAte).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("entrar_de_novo_agy mira a conta do agy de mesmo e-mail, não a do assistente", async () => {
    vi.useFakeTimers()
    try {
      const f = nova()
      const pc = (await f.carregar()).computadores[0]!
      await f.comando(pc.id, "entrar_de_novo_agy", { email: "trabalho@exemplo.com" })
      await vi.advanceTimersByTimeAsync(3000)
      const e = await f.carregar()
      const ev = e.eventos.find((x) => x.tipo === "conexao")
      expect(ev?.dados.conta).toBe("conta-agy-trabalho")
    } finally {
      vi.useRealTimers()
    }
  })
})
