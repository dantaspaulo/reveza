import { describe, expect, it } from "vitest"

import type { Computador, Conta } from "@/dados/tipos"
import { en, pt } from "@/i18n/dicionario"
import { traduzir } from "@/i18n/traduzir"
import { avisoDaTroca, bloqueioDaConta, bloqueioUsar, computadoresParaUsar, motivoNaLista, notaTetoManual, ofereceEntrarAqui, passouDoTeto, podeUsarEmAlgum } from "./usar-agora"

const conta = (id: string, extra: Partial<Conta> = {}): Conta =>
  ({ id, email: `${id}@exemplo.com`, pausada: false, precisaLogin: false, janelas: [], ...extra }) as Conta
const pc = (id: string, contaId: string | null, extra: Partial<Computador> = {}): Computador =>
  ({
    id,
    nome: `PC ${id}`,
    sistema: "macos",
    revogado: false,
    atribuicao: contaId ? { contaId, motivo: "pedido pelo painel", decididoEm: "2026-11-06T12:00:00.000Z" } : null,
    ...extra,
  }) as Computador

describe("usar agora", () => {
  it("só os computadores ligados ao painel: sem os revogados e os que ainda não entraram", () => {
    const estado = { computadores: [pc("a", null), pc("b", null, { revogado: true }), pc("c", null, { sistema: "pendente" })] }
    expect(computadoresParaUsar(estado).map((q) => q.id)).toEqual(["a"])
  })

  it("pausada ou sem login não vai para computador nenhum; a pausa vem antes", () => {
    const estado = { computadores: [pc("a", null)] }
    expect(bloqueioDaConta(conta("x", { pausada: true, precisaLogin: true }))).toEqual({ motivo: "pausada" })
    expect(bloqueioDaConta(conta("x", { precisaLogin: true }))).toEqual({ motivo: "semLogin" })
    expect(bloqueioDaConta(conta("x"))).toBe(null)
    expect(bloqueioUsar(conta("x", { precisaLogin: true }), estado.computadores[0]!, estado)).toEqual({ motivo: "semLogin" })
  })

  it("a conta que o computador já usa, e a que está em outro computador, com o nome dele (a regra da nuvem)", () => {
    const a = pc("a", "x")
    const b = pc("b", null)
    const estado = { computadores: [a, b] }
    expect(bloqueioUsar(conta("x"), a, estado)).toEqual({ motivo: "jaUsa" })
    expect(bloqueioUsar(conta("x"), b, estado)).toEqual({ motivo: "ocupada", computador: "PC a" })
    expect(bloqueioUsar(conta("y"), b, estado)).toBe(null)
  })

  it("esgotada (100% numa janela da conta que ainda não renovou) não vai para computador nenhum; renovada, volta", () => {
    const agora = new Date("2026-11-09T17:00:00.000Z")
    const depois = "2026-11-11T03:00:00.000Z"
    const antes = "2026-11-09T16:00:00.000Z"
    const so = { computadores: [pc("a", null)] }
    const semana = conta("x", { janelas: [{ tipo: "seven_day", pct: 100, resetEm: depois }] as Conta["janelas"] })
    const cinco = conta("y", { janelas: [{ tipo: "five_hour", pct: 100, resetEm: depois }] as Conta["janelas"] })
    const renovada = conta("z", { janelas: [{ tipo: "five_hour", pct: 100, resetEm: antes }] as Conta["janelas"] })
    const fable = conta("w", { janelas: [{ tipo: "seven_day_fable", pct: 100, resetEm: depois }] as Conta["janelas"] })
    expect(bloqueioDaConta(semana, agora)).toEqual({ motivo: "esgotada" })
    expect(bloqueioDaConta(cinco, agora)).toEqual({ motivo: "esgotada" })
    expect(podeUsarEmAlgum(semana, so, agora), "o botão fica desativado").toBe(false)
    expect(bloqueioDaConta(renovada, agora), "a janela já renovou").toBe(null)
    expect(bloqueioDaConta(fable, agora), "a semana de um modelo não esgota a conta toda").toBe(null)
    expect(bloqueioDaConta(conta("v", { pausada: true, janelas: semana.janelas }), agora)).toEqual({ motivo: "pausada" })
  })

  it("0.26.0: no limite da semana dela ou fora da agenda dela, a conta não entra à mão, como na nuvem", () => {
    const agora = new Date("2026-12-06T12:00:00.000Z") // domingo, 09:00 em São Paulo
    const depois = "2026-12-10T00:00:00.000Z"
    const antes = "2026-12-06T11:00:00.000Z"
    const fuso = "America/Sao_Paulo"
    const so = { computadores: [pc("a", null)], config: { fuso } }
    const semana = (pct: number, resetEm = depois) => [{ tipo: "seven_day", pct, resetEm }] as Conta["janelas"]
    const noTeto = conta("t", { tetoSemana: 50, agenda: [], janelas: semana(50) })
    expect(bloqueioDaConta(noTeto, agora, fuso)).toEqual({ motivo: "teto" })
    expect(bloqueioUsar(noTeto, so.computadores[0]!, so, agora)).toBe(null)
    expect(podeUsarEmAlgum(noTeto, so, agora), "a escolha manual está disponível").toBe(true)
    expect(bloqueioDaConta(conta("u", { tetoSemana: 50, agenda: [], janelas: semana(49) }), agora, fuso)).toBe(null)
    expect(bloqueioDaConta(conta("r", { tetoSemana: 50, agenda: [], janelas: semana(80, antes) }), agora, fuso), "a semana já renovou").toBe(null)
    expect(bloqueioDaConta(conta("s", { tetoSemana: null, agenda: [], janelas: semana(99) }), agora, fuso), "sem limite definido").toBe(null)
    // a esgotada e a pausa vêm antes do limite
    expect(bloqueioDaConta(conta("e", { tetoSemana: 50, agenda: [], janelas: semana(100) }), agora, fuso)).toEqual({ motivo: "esgotada" })
    expect(bloqueioDaConta(conta("p", { pausada: true, tetoSemana: 50, agenda: [], janelas: semana(60) }), agora, fuso)).toEqual({ motivo: "pausada" })

    const diasUteis = conta("d", { tetoSemana: null, agenda: [{ dias: [1, 2, 3, 4, 5], de: "08:00", ate: "18:00" }] })
    const domingo = conta("g", { tetoSemana: null, agenda: [{ dias: [7], de: "08:00", ate: "18:00" }] })
    expect(bloqueioDaConta(diasUteis, agora, fuso)).toEqual({ motivo: "foraDaAgenda" })
    expect(bloqueioUsar(diasUteis, so.computadores[0]!, so, agora)).toEqual({ motivo: "foraDaAgenda" })
    expect(bloqueioDaConta(domingo, agora, fuso)).toBe(null)
    expect(bloqueioDaConta(domingo, new Date("2026-12-06T22:00:00.000Z"), fuso), "19:00 já passou da faixa").toEqual({ motivo: "foraDaAgenda" })
    // o dia gravado como texto (a nuvem aceita) vale como o número
    const domingoTexto = conta("h", { tetoSemana: null, agenda: [{ dias: ["7"] as unknown as number[], de: "08:00", ate: "18:00" }] })
    expect(bloqueioDaConta(domingoTexto, agora, fuso)).toBe(null)
    // agenda que não se lê (fuso inválido) deixa usar, como a rvz_agenda_permite; sem o fuso, a agenda não pesa
    expect(bloqueioDaConta(diasUteis, agora, "Nada/Isso")).toBe(null)
    expect(bloqueioDaConta(diasUteis, agora)).toBe(null)
    expect(bloqueioUsar(diasUteis, so.computadores[0]!, { computadores: so.computadores }, agora)).toBe(null)
  })

  it("a ocupação é dentro do provedor (v3): a atribuição do agy não ocupa a conta do Claude, nem o contrário", () => {
    const pcAgy = (id: string, contaId: string | null, extra: Partial<Computador> = {}): Computador =>
      ({
        id,
        nome: `PC ${id}`,
        sistema: "macos",
        revogado: false,
        atribuicao: null,
        atribuicaoAgy: contaId ? { contaId, motivo: "limiar", decididoEm: "2026-11-06T12:00:00.000Z" } : null,
        provedores: ["claude", "agy"],
        ...extra,
      }) as Computador
    const agy = conta("g1", { provedor: "agy" })
    const claude = conta("x")
    // o mesmo computador com a conta do agy em uso e outra do Claude: cada uma olha a sua atribuição
    const a = pcAgy("a", "g1", { atribuicao: { contaId: "x", motivo: "limiar", decididoEm: "2026-11-06T12:00:00.000Z" } })
    const b = pcAgy("b", null)
    const estado = { computadores: [a, b] }
    expect(bloqueioUsar(agy, a, estado)).toEqual({ motivo: "jaUsa" })
    expect(bloqueioUsar(agy, b, estado)).toEqual({ motivo: "ocupada", computador: "PC a" })
    expect(bloqueioUsar(claude, a, estado)).toEqual({ motivo: "jaUsa" })
    expect(bloqueioUsar(claude, b, estado)).toEqual({ motivo: "ocupada", computador: "PC a" })
    // sem a atribuição do agy em ninguém, a conta do agy entra — a do Claude em uso não a segura
    const soClaude = { computadores: [pc("a", "x", { provedores: ["claude", "agy"] }), pc("b", null, { provedores: ["claude", "agy"] })] }
    expect(bloqueioUsar(agy, soClaude.computadores[0]!, soClaude)).toBe(null)
    expect(podeUsarEmAlgum(agy, soClaude)).toBe(true)
  })

  it("0.25.0: conta do agy só em computador que diz rodar o agy (o de nuvem ou agente antigo não diz)", () => {
    const agy = conta("g1", { provedor: "agy" })
    const semDizer = pc("a", null)
    const soClaude = pc("b", null, { provedores: ["claude"] })
    const comAgy = pc("c", null, { provedores: ["claude", "agy"] })
    const estado = { computadores: [semDizer, soClaude, comAgy] }
    expect(bloqueioUsar(agy, semDizer, estado)).toEqual({ motivo: "semAgy" })
    expect(bloqueioUsar(agy, soClaude, estado)).toEqual({ motivo: "semAgy" })
    expect(bloqueioUsar(agy, comAgy, estado)).toBe(null)
    // a conta do Claude não olha a lista
    expect(bloqueioUsar(conta("x"), semDizer, estado)).toBe(null)
    expect(podeUsarEmAlgum(agy, { computadores: [semDizer, soClaude] })).toBe(false)
    expect(podeUsarEmAlgum(agy, estado)).toBe(true)
  })

  it("o botão aparece quando há algum computador em que a conta entra agora", () => {
    const so = { computadores: [pc("a", "x")] }
    expect(podeUsarEmAlgum(conta("x"), so), "o único computador já usa a conta").toBe(false)
    expect(podeUsarEmAlgum(conta("y"), so)).toBe(true)
    expect(podeUsarEmAlgum(conta("y", { pausada: true }), so)).toBe(false)
    expect(podeUsarEmAlgum(conta("y"), { computadores: [pc("a", null, { revogado: true })] })).toBe(false)
    expect(podeUsarEmAlgum(conta("y"), { computadores: [] })).toBe(false)
  })
})

describe("escolha manual acima do teto", () => {
  it("permite o teto sem desrespeitar agenda, limite real, login ou ocupação", async () => {
    const { bloqueioManualDaConta } = await import("./usar-agora")
    const agora = new Date("2026-12-06T12:00:00.000Z")
    const janela = [{ tipo: "seven_day", pct: 59, resetEm: "2026-12-10T00:00:00Z" }] as Conta["janelas"]
    const acima = conta("x", { tetoSemana: 50, agenda: [], janelas: janela })
    expect(bloqueioDaConta(acima, agora, "America/Sao_Paulo")).toEqual({ motivo: "teto" })
    expect(bloqueioManualDaConta(acima, agora, "America/Sao_Paulo")).toBe(null)
    expect(bloqueioManualDaConta({ ...acima, agenda: [{ dias: [1], de: "00:00", ate: "00:00" }] }, agora, "America/Sao_Paulo")).toEqual({ motivo: "foraDaAgenda" })
    expect(bloqueioManualDaConta({ ...acima, precisaLogin: true }, agora)).toEqual({ motivo: "semLogin" })
    expect(bloqueioManualDaConta({ ...acima, janelas: [{ tipo: "five_hour", pct: 100, resetEm: "2026-12-10T00:00:00Z" }] as Conta["janelas"] }, agora)).toEqual({ motivo: "esgotada" })
    const a = pc("a", "x")
    const b = pc("b", null)
    expect(bloqueioUsar(acima, b, { computadores: [a, b], config: { fuso: "America/Sao_Paulo" } }, agora)).toEqual({ motivo: "ocupada", computador: "PC a" })
  })
})

describe("0.27.0: o motivo junto do estado da conta", () => {
  const agora = new Date("2026-12-06T12:00:00.000Z") // domingo, 09:00 em São Paulo
  const fuso = "America/Sao_Paulo"
  const semana = (pct: number) => [{ tipo: "seven_day", pct, resetEm: "2026-12-10T00:00:00.000Z" }] as Conta["janelas"]

  it("acima do teto: avisa, mas a conta segue escolhível (nenhum motivo de bloqueio)", () => {
    const so = { computadores: [pc("a", null)], config: { fuso } }
    const acima = conta("x", { tetoSemana: 50, agenda: [], janelas: semana(59) })
    expect(passouDoTeto(acima, agora)).toBe(true)
    expect(passouDoTeto(conta("y", { tetoSemana: 50, agenda: [], janelas: semana(49) }), agora)).toBe(false)
    expect(passouDoTeto(conta("z", { tetoSemana: null, agenda: [], janelas: semana(99) }), agora), "sem limite").toBe(false)
    expect(motivoNaLista(acima, so, agora)).toBe(null)
  })

  it("a nota da escolha à mão só aparece quando o limite da semana é o único impedimento da conta", () => {
    const acima = conta("x", { tetoSemana: 50, agenda: [], janelas: semana(59) })
    expect(notaTetoManual(acima, agora)).toBe(true)
    expect(notaTetoManual({ ...acima, janelas: semana(100) }, agora), "esgotada: não dá para escolher").toBe(false)
    expect(notaTetoManual({ ...acima, pausada: true }, agora), "pausada").toBe(false)
    expect(notaTetoManual({ ...acima, precisaLogin: true }, agora), "sem login").toBe(false)
    expect(notaTetoManual({ ...acima, tetoSemana: 60 }, agora), "abaixo do limite").toBe(false)
  })

  it("fora da agenda: o selo diz livre, a lista diz o motivo", () => {
    const so = { computadores: [pc("a", null), pc("b", null)], config: { fuso } }
    const diasUteis = conta("d", { tetoSemana: 50, janelas: semana(59), agenda: [{ dias: [1, 2, 3, 4, 5], de: "08:00", ate: "18:00" }] })
    expect(motivoNaLista(diasUteis, so, agora)).toEqual({ motivo: "foraDaAgenda" })
  })

  it("em uso num computador da lista, pausada, sem login ou esgotada: o selo já diz, a lista não repete", () => {
    const a = pc("a", "x")
    const so = { computadores: [a, pc("b", null)], config: { fuso } }
    expect(motivoNaLista(conta("x"), so, agora)).toBe(null)
    expect(motivoNaLista(conta("p", { pausada: true }), so, agora)).toBe(null)
    expect(motivoNaLista(conta("l", { precisaLogin: true }), so, agora)).toBe(null)
    expect(motivoNaLista(conta("e", { janelas: [{ tipo: "five_hour", pct: 100, resetEm: "2026-12-10T00:00:00.000Z" }] as Conta["janelas"] }), so, agora)).toBe(null)
  })

  it("com um computador que saiu da lista (revogado ou ainda sem entrar), diz em qual está", () => {
    const so = { computadores: [pc("a", null), pc("v", "x", { sistema: "pendente" })], config: { fuso } }
    expect(motivoNaLista(conta("x"), so, agora)).toEqual({ motivo: "ocupada", computador: "PC v" })
  })

  it("conta do agy sem computador com o agy: diz por quê", () => {
    const so = { computadores: [pc("a", null)], config: { fuso } }
    expect(motivoNaLista(conta("g", { provedor: "agy" }), so, agora)).toEqual({ motivo: "semAgy" })
  })

  it("sem computador na lista: nada a dizer (a tela já mostra que não há computador)", () => {
    expect(motivoNaLista(conta("x"), { computadores: [] }, agora)).toBe(null)
  })
})

describe("0.28.0: a mesma conta em dois computadores (login próprio)", () => {
  const proprio = (contaId: string, precisaLogin = false) => ({ contaId, precisaLogin, expiraEm: null, gravadoEm: "2026-12-14T20:00:00.000Z" })

  it("P1: em uso em outro e sem o login próprio aqui, ocupada; o Entrar aqui só aparece com agente e nuvem na 0.28.0", () => {
    const a = pc("a", "x")
    const nova = pc("b", null, { versao: "0.28.0", loginsProprios: [] })
    const velha = pc("c", null, { versao: "0.27.0", loginsProprios: [] })
    const nuvemVelha = pc("d", null, { versao: "0.28.0" })
    const estado = { computadores: [a, nova, velha, nuvemVelha] }
    expect(bloqueioUsar(conta("x"), nova, estado)).toEqual({ motivo: "ocupada", computador: "PC a", entrarAqui: true })
    expect(bloqueioUsar(conta("x"), velha, estado)).toEqual({ motivo: "ocupada", computador: "PC a" })
    expect(bloqueioUsar(conta("x"), nuvemVelha, estado)).toEqual({ motivo: "ocupada", computador: "PC a" })
    expect(bloqueioUsar(conta("x", { provedor: "agy" } as Partial<Conta>), nova, estado)).not.toMatchObject({ entrarAqui: true })
  })

  it("P2: com o login próprio valendo aqui, a conta em uso em outro pode vir também; caído, não", () => {
    const a = pc("a", "x")
    const b = pc("b", null, { versao: "0.28.0", loginsProprios: [proprio("x")] })
    const caido = pc("c", null, { versao: "0.28.0", loginsProprios: [proprio("x", true)] })
    const estado = { computadores: [a, b, caido] }
    expect(bloqueioUsar(conta("x"), b, estado)).toBe(null)
    // o login que vale aqui é o próprio (a linha existe): caído, só o Entrar aqui de novo resolve (como a nuvem)
    expect(bloqueioUsar(conta("x"), caido, estado)).toEqual({ motivo: "proprioCaiu" })
    expect(podeUsarEmAlgum(conta("x"), estado)).toBe(true)
    // o login comum caído não pesa para quem usa o próprio valendo (rvz_sem_login_para, N16); para os outros, sim
    expect(bloqueioUsar(conta("x", { precisaLogin: true }), b, estado)).toBe(null)
    const semNada = pc("d", null, { versao: "0.28.0", loginsProprios: [] })
    expect(bloqueioUsar(conta("x", { precisaLogin: true }), semNada, { computadores: [a, b, semNada] })).toEqual({ motivo: "semLogin" })
  })

  it("P6: o login próprio daqui caído, com a conta livre: proprioCaiu, e o Entrar neste computador aparece", () => {
    const caido = pc("b", null, { versao: "0.28.0", loginsProprios: [proprio("x", true)] })
    const estado = { computadores: [caido] }
    const b = bloqueioUsar(conta("x"), caido, estado)
    expect(b).toEqual({ motivo: "proprioCaiu" })
    expect(ofereceEntrarAqui(b)).toBe(true)
    expect(ofereceEntrarAqui({ motivo: "ocupada", computador: "PC a", entrarAqui: true })).toBe(true)
    expect(ofereceEntrarAqui({ motivo: "ocupada", computador: "PC a" })).toBe(false)
    expect(ofereceEntrarAqui({ motivo: "semLogin" })).toBe(false)
    expect(ofereceEntrarAqui(null)).toBe(false)
    // pausada vem antes, como na nuvem
    expect(bloqueioUsar(conta("x", { pausada: true }), caido, estado)).toEqual({ motivo: "pausada" })
  })

  it("P2b: a conta em outro só pelo login próprio dele não ocupa o login comum deste", () => {
    const a = pc("a", null, { versao: "0.28.0", loginsProprios: [proprio("x")] })
    a.atribuicao = { contaId: "x", motivo: "pedido pelo painel", decididoEm: "2026-12-14T20:00:00.000Z", loginProprio: true }
    const b = pc("b", null, { versao: "0.28.0", loginsProprios: [] })
    expect(bloqueioUsar(conta("x"), b, { computadores: [a, b] })).toBe(null)
  })

  it("P3: nuvem sem a lista de logins próprios: tudo como antes", () => {
    const a = pc("a", "x")
    const b = pc("b", null, { versao: "0.28.0" })
    expect(bloqueioUsar(conta("x"), b, { computadores: [a, b] })).toEqual({ motivo: "ocupada", computador: "PC a" })
  })
})

describe("o aviso depois do Trocar agora (0.28.1)", () => {
  const nomes = { computador: "Mac", conta: "a@exemplo.com" }
  const aviso = (dic: typeof pt | typeof en, r: Parameters<typeof avisoDaTroca>[0]) =>
    avisoDaTroca(r, nomes, "contas.usarAgora.feito", (chave, vars) => traduzir(dic, {}, chave, vars))

  it("feita na hora: o texto da tela que pediu, como antes", () => {
    for (const dic of [pt, en]) {
      const r = aviso(dic, { pendente: false })
      expect(typeof r).toBe("string")
      expect(r).not.toBe("contas.usarAgora.feito")
    }
  })

  it("guardada: aviso de espera, com a conta, o projeto, o computador e até quando vale", () => {
    for (const dic of [pt, en]) {
      const r = aviso(dic, { pendente: true, projeto: "Alfa / Site" })
      expect(r).toMatchObject({ tipo: "espera" })
      const { texto } = r as { texto: string }
      for (const parte of ["a@exemplo.com", "Alfa / Site", "Mac", "20", "30"]) expect(texto).toContain(parte)
      expect(texto).not.toMatch(/[{}]/)
    }
  })

  it("guardada sem o nome do projeto (apagado): diz a mesma coisa, sem chave solta nem nome vazio", () => {
    for (const dic of [pt, en]) {
      const { texto } = aviso(dic, { pendente: true, projeto: null }) as { texto: string }
      expect(texto).toContain("a@exemplo.com")
      expect(texto).not.toMatch(/[{}]|null|undefined/)
    }
  })
})
