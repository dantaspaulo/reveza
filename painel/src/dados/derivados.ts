// Leituras derivadas do instantâneo, usadas por várias telas.

import { prazoDoLogin, type PrazoLogin } from "@/lib/prazo-login"
import type { Atribuicao, Computador, ConfigTroca, Conta, Instantaneo, Janela, Provedor, TipoJanela } from "./tipos"

/** O provedor da conta: sem o campo (nuvem de antes da v3), é do Claude. */
export function provedorDaConta(c: Pick<Conta, "provedor">): Provedor {
  return c.provedor === "agy" ? "agy" : "claude"
}

/** A atribuição de um provedor num computador: a do Claude é o campo de sempre; a do agy vive ao lado dela (v3). */
export function atribuicaoDe(pc: Computador, provedor: Provedor): Atribuicao | null {
  return provedor === "agy" ? (pc.atribuicaoAgy ?? null) : pc.atribuicao
}

/** O computador que está com a conta agora, pela atribuição DO PROVEDOR DELA (a do outro provedor não conta). */
export function computadorQueUsa(
  estado: Pick<Instantaneo, "computadores">,
  conta: Conta
): Computador | undefined {
  const provedor = provedorDaConta(conta)
  return estado.computadores.find((pc) => atribuicaoDe(pc, provedor)?.contaId === conta.id)
}

/** O formato que a nuvem aceita para o modelo de uma conta (migração 0025): apelido ou ID, minúsculo, com [1m] opcional. */
export const FORMATO_MODELO = /^[a-z0-9][a-z0-9.-]{0,62}(\[1m\])?$/

/** Os apelidos do Claude Code que o painel oferece prontos; outro modelo entra digitado. */
export const MODELOS_PRONTOS = ["opus", "sonnet", "haiku", "opusplan"] as const

/** O modelo como a nuvem grava: sem espaço nas pontas e minúsculo; vazio vira null (o agente não mexe). */
export function normalizarModelo(v: string | null | undefined): string | null {
  const m = (v ?? "").trim().toLowerCase()
  return m === "" ? null : m
}

export function janela(c: Conta, tipo: TipoJanela): Janela | undefined {
  return c.janelas.find((j) => j.tipo === tipo)
}

/** % de uma janela, com reset já vencido contando como zero. */
export function pctJanela(c: Conta, tipo: TipoJanela, agora: Date): number | null {
  const j = janela(c, tipo)
  if (!j || j.pct === null) return null
  if (j.resetEm && new Date(j.resetEm).getTime() <= agora.getTime()) return 0
  return j.pct
}

export function p5(c: Conta, agora: Date) {
  return pctJanela(c, "five_hour", agora)
}

export function p7(c: Conta, agora: Date) {
  return pctJanela(c, "seven_day", agora)
}

/**
 * A agenda da conta deixa usar agora? O mesmo dia e horário da nuvem (rvz_agenda_permite): lista vazia é sempre; dia
 * 1 é segunda; "de" entra e "ate" não, no fuso da configuração. null: não deu para interpretar (fuso inválido), e
 * quem chama decide o que isso vale.
 */
export function agendaAgora(agenda: Conta["agenda"] | undefined, agora: Date, fuso: string): boolean | null {
  if (!agenda?.length) return true
  try {
    const partes = new Intl.DateTimeFormat("en-US", { timeZone: fuso, weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(agora)
    const obter = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? ""
    const dia = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(obter("weekday")) + 1
    const hora = `${obter("hour")}:${obter("minute")}:${obter("second")}`
    const comSegundos = (s: string) => /^\d{2}:\d{2}$/.test(s) ? `${s}:00` : s
    // os dias por número: a nuvem aceita também o dia gravado como texto ("1" a "7")
    return dia > 0 && agenda.some((a) => a.dias.some((d) => Number(d) === dia) && hora >= comSegundos(a.de) && hora < comSegundos(a.ate))
  } catch {
    return null
  }
}

/** "claude-fable-5-1" vira "Fable 5.1"; nome que não segue esse formato fica como veio. */
export function nomeDoModelo(modelo: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/i.exec(modelo.trim())
  if (!m) return modelo
  return `${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ""}`
}

/** As janelas que decidem a troca (a semana de um modelo, como a do Fable, fica de fora, como na nuvem desde a 0028). */
export const JANELAS_DA_CONTA: readonly TipoJanela[] = ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet"]

/** A maior entre as janelas da conta toda (5 horas, semana e semana por família de modelo). */
export function cheia(c: Conta, agora: Date): number | null {
  const valores = c.janelas
    .filter((j) => JANELAS_DA_CONTA.includes(j.tipo))
    .map((j) => pctJanela(c, j.tipo, agora))
    .filter((v): v is number => v !== null)
  return valores.length ? Math.max(...valores) : null
}

export type EstadoConta = "saindo" | "precisa_login" | "pausada" | "esgotada" | "em_uso" | "aviso" | "reserva" | "livre"

export function estadoConta(c: Conta, config: ConfigTroca, agora: Date): EstadoConta {
  if (c.saiEm) return "saindo"
  if (c.precisaLogin) return "precisa_login"
  if (c.pausada) return "pausada"
  const v = cheia(c, agora)
  if (v !== null && v >= 100) return "esgotada"
  // 0.28.0: em uso também quando algum computador a usa pelo login próprio dele (sem a posse, que é do login comum)
  if (c.posse?.motivo === "uso" || (c.emUsoProprio?.length ?? 0) > 0) return v !== null && v >= config.aviso ? "aviso" : "em_uso"
  if (v !== null && v >= config.troca) return "aviso"
  if (c.reserva) return "reserva"
  return "livre"
}

export type EstadoComputador = "online" | "atrasado" | "parado" | "revogado"

/**
 * Quanto o relógio dos dados anda além da última leitura. O limite do "online" (ligadoAteMs) conta com ela: a leitura
 * que atrasou não tira do "online" quem está em dia.
 */
export const FOLGA_DO_RELOGIO_MS = 20_000

/** Sem sinal há mais que isto, o computador parou. A mesma régua da nuvem (visto_em nos últimos 2 minutos). */
export const PARADO_MS = 120_000

/**
 * Até quando sem sinal o computador ainda está ligado: o ritmo da busca dele (o "Tempo de atualização", `intervalo_s`,
 * de 2 a 60 s no agente), a folga do relógio dos dados e 5 s para a busca chegar. Era fixo em 30 s, feito para o ritmo
 * de 5 s: com o de 30 s, computador em dia virava "atrasado" e sumia do Entrar de novo (30/12/2026).
 */
export function ligadoAteMs(intervaloS: number): number {
  const s = Number.isFinite(intervaloS) ? Math.min(60, Math.max(2, intervaloS)) : 5
  return Math.max(30_000, s * 1000 + FOLGA_DO_RELOGIO_MS + 5_000)
}

/** Leitura mais velha que isto (o painel relê a cada 30 s) quer dizer que o painel deixou de ler: o cabeçalho avisa. */
export const LEITURA_VELHA_MS = 45_000

/**
 * O relógio contra o qual se julga o que a nuvem contou. Com a leitura em dia é o relógio de verdade; com o painel sem
 * ler (aba congelada pelo navegador, rede fora), para em `lidoEm` mais a folga: o que o painel não viu ele não sabe, e
 * a cegueira dele não vira "atrasado" nem "parado" nos computadores (o cabeçalho é que avisa que está reconectando).
 */
export function relogioDosDados(agora: Date, lidoEm: Date | null | undefined): Date {
  if (!lidoEm) return agora
  const limite = lidoEm.getTime() + FOLGA_DO_RELOGIO_MS
  return agora.getTime() > limite ? new Date(limite) : agora
}

/**
 * Dentro do ritmo da busca é normal (ligadoAteMs), até 2 min está atrasado, mais que isso parou. `lidoEm` é quando o
 * painel leu a nuvem pela última vez (ver relogioDosDados); `intervaloS`, o ritmo da busca (config.intervaloS).
 */
export function estadoComputador(
  pc: Computador,
  agora: Date,
  lidoEm: Date | null | undefined,
  intervaloS: number
): EstadoComputador {
  if (pc.revogado) return "revogado"
  if (!pc.vistoEm) return "parado"
  const semSinal = relogioDosDados(agora, lidoEm).getTime() - new Date(pc.vistoEm).getTime()
  if (semSinal <= ligadoAteMs(intervaloS)) return "online"
  if (semSinal <= PARADO_MS) return "atrasado"
  return "parado"
}

/**
 * Dá para mandar um pedido (o login, a liberação de um computador novo) a ele: o ligado e o atrasado, que pega o pedido
 * na busca seguinte. O parado, não: o pedido ficaria esperando um computador que ninguém sabe se volta.
 */
export function podeReceberPedido(situacao: EstadoComputador): boolean {
  return situacao === "online" || situacao === "atrasado"
}

/** Próximo reset de uma janela (para "renova em"). */
export function resetDe(c: Conta, tipo: TipoJanela): Date | null {
  const j = janela(c, tipo)
  return j?.resetEm ? new Date(j.resetEm) : null
}

export function nomePlano(c: Pick<Conta, "plano" | "nivel">): string | null {
  if (!c.plano) return null
  const plano = c.plano.charAt(0).toUpperCase() + c.plano.slice(1)
  return c.nivel ? `${plano} ${c.nivel}` : plano
}

export function contaPorId(estado: Instantaneo, id: string | null | undefined): Conta | undefined {
  return id ? estado.contas.find((c) => c.id === id) : undefined
}

export function computadorPorId(estado: Instantaneo, id: string | null | undefined): Computador | undefined {
  return id ? estado.computadores.find((c) => c.id === id) : undefined
}

/** A versão mais nova entre os computadores (comparação por partes numéricas). */
export function versaoMaisNova(versoes: string[]): string | null {
  const ordenadas = [...versoes].sort(compararVersao)
  return ordenadas.pop() ?? null
}

export function compararVersao(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

export type TipoFaixa =
  | "precisa_login"
  | "sem_livre"
  | "folga_acabando"
  | "sem_folga"
  | "so_criticas"
  | "computador_parado"
  | "login_vence"
  | "auto_desligada"
  | "versao_antiga"

export interface FaixaAlerta {
  tipo: TipoFaixa
  nivel: "erro" | "atencao" | "info"
  contaId?: string
  computadorId?: string
  /** Login perto de vencer: todas as contas nesse estado, da que para primeiro à última. */
  contaIds?: string[]
  /** Folga acabando: a conta que libera primeiro e quando. */
  proximaId?: string
  liberaEm?: string
}

export interface Folga {
  /** Contas em atividade: sem pausa, com login e fora da remoção. */
  ativas: Conta[]
  /** As em atividade abaixo do aviso e do teto da semana (sem leitura conta como com folga). */
  comFolga: Conta[]
  /** A que libera primeiro: quando renovam todas as janelas que a seguram. */
  proxima: { conta: Conta; em: Date } | null
}

/** A folga das contas, a mesma conta da nuvem (rvz_folga_contas, 0032), menos a agenda e o cofre. */
export function folgaDasContas(contas: Conta[], aviso: number, agora: Date): Folga {
  const ativas = contas.filter((c) => !c.pausada && !c.precisaLogin && !c.saiEm)
  const comFolga = ativas.filter((c) => {
    const v = cheia(c, agora)
    return (v === null || v < aviso) && (c.tetoSemana === null || (p7(c, agora) ?? 0) < c.tetoSemana)
  })
  let proxima: Folga["proxima"] = null
  for (const c of ativas) {
    if (comFolga.includes(c)) continue
    const resets = c.janelas
      .filter(
        (j) =>
          j.pct !== null &&
          j.resetEm !== null &&
          new Date(j.resetEm).getTime() > agora.getTime() &&
          ((JANELAS_DA_CONTA.includes(j.tipo) && j.pct >= aviso) ||
            (j.tipo === "seven_day" && c.tetoSemana !== null && j.pct >= c.tetoSemana))
      )
      .map((j) => new Date(j.resetEm!).getTime())
    if (!resets.length) continue
    const em = new Date(Math.max(...resets))
    if (!proxima || em.getTime() < proxima.em.getTime()) proxima = { conta: c, em }
  }
  return { ativas, comFolga, proxima }
}

/**
 * Sessões críticas (0.15.0): com a função ligada e nenhuma conta em atividade abaixo do gatilho, as sessões comuns
 * esperam e só as marcadas seguem. A mesma conta do agente (criticas.ts): conta sem leitura não conta como folga.
 */
export function soCriticas(contas: Conta[], config: ConfigTroca, agora: Date): boolean {
  if (!config.criticas || !contas.length) return false
  const gatilho = config.criticasGatilho >= 50 && config.criticasGatilho <= 95 ? config.criticasGatilho : 75
  return !contas.some((c) => {
    if (c.pausada || c.precisaLogin || c.saiEm) return false
    const v = cheia(c, agora)
    return v !== null && v < gatilho
  })
}

/** Folga acabando: duas ou mais contas em atividade e no máximo uma com folga (como o alerta da nuvem). */
export function folgaAcabando(f: Folga): boolean {
  return f.ativas.length >= 2 && f.comFolga.length <= 1
}

/** As faixas de alerta da visão geral, da mais grave para a mais leve. */
export function faixasDeAlerta(e: Instantaneo, agora: Date, lidoEm?: Date | null): FaixaAlerta[] {
  const faixas: FaixaAlerta[] = []
  const ativos = e.computadores.filter((c) => !c.revogado)
  for (const pc of ativos) {
    if (pc.atribuicao && pc.atribuicao.contaId === null)
      faixas.push({ tipo: "sem_livre", nivel: "erro", computadorId: pc.id })
  }
  for (const c of e.contas) {
    if (c.precisaLogin && !c.saiEm) faixas.push({ tipo: "precisa_login", nivel: "erro", contaId: c.id })
  }
  // 0.34.0: o login inteiro perto de acabar, numa faixa só para todas. A pausada fica de fora, como no aviso da nuvem
  const vencendo = e.contas
    .map((c) => ({ c, prazo: c.pausada ? null : prazoDoLogin(c, agora) }))
    .filter((x): x is { c: Conta; prazo: PrazoLogin } => x.prazo !== null && x.prazo.fase !== "longe")
    .sort((a, b) => a.prazo.ate.getTime() - b.prazo.ate.getTime())
  if (vencendo.length)
    faixas.push({ tipo: "login_vence", nivel: "atencao", contaId: vencendo[0]!.c.id, contaIds: vencendo.map((x) => x.c.id) })
  // a folga e as sessões críticas são das contas do Claude: são as sessões dele que esperam ou seguem (v3)
  const doClaude = e.contas.filter((c) => provedorDaConta(c) === "claude")
  const folga = folgaDasContas(doClaude, e.config.aviso, agora)
  if (soCriticas(doClaude, e.config, agora)) {
    faixas.push({ tipo: "so_criticas", nivel: "atencao", proximaId: folga.proxima?.conta.id, liberaEm: folga.proxima?.em.toISOString() })
  } else if (folgaAcabando(folga)) {
    const uma = folga.comFolga[0]
    faixas.push({
      tipo: uma ? "folga_acabando" : "sem_folga",
      nivel: "atencao",
      contaId: uma?.id,
      proximaId: folga.proxima?.conta.id,
      liberaEm: folga.proxima?.em.toISOString(),
    })
  }
  for (const pc of ativos) {
    if (estadoComputador(pc, agora, lidoEm, e.config.intervaloS) === "parado")
      faixas.push({ tipo: "computador_parado", nivel: "atencao", computadorId: pc.id })
  }
  // O `loginExpiraEm` não vira faixa: é o acesso das sessões (algumas horas), que o computador renova sozinho.
  const nova = versaoMaisNova(ativos.map((c) => c.versao))
  for (const pc of ativos) {
    if (nova && compararVersao(pc.versao, nova) < 0)
      faixas.push({ tipo: "versao_antiga", nivel: "info", computadorId: pc.id })
  }
  if (!e.config.auto) faixas.push({ tipo: "auto_desligada", nivel: "info" })
  return faixas
}

export type SituacaoDoPainel = "ao_vivo" | "reconectando" | "sem_rede"

/**
 * O que o cabeçalho diz sobre o próprio painel. "Ao vivo" com a rede e a última leitura em dia (ele relê a cada 30 s
 * com a aba visível); leitura que falhou ou ficou velha (a aba congelada pelo navegador, por exemplo) é "reconectando",
 * com o último estado lido na tela. Nada disso mexe nos computadores: eles trocam sozinhos com o painel aberto, fechado
 * ou congelado.
 */
export function situacaoDoPainel(p: { online: boolean; erro: unknown; atualizadoEm: Date; agora: Date }): SituacaoDoPainel {
  if (!p.online) return "sem_rede"
  if (p.erro || p.agora.getTime() - p.atualizadoEm.getTime() > LEITURA_VELHA_MS) return "reconectando"
  return "ao_vivo"
}
