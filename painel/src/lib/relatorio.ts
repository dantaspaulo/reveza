// 0.23.0 (itens 6 e 14): o relatório do mês por projeto, para precificar ou cobrar, com a prova de separação. Sem React,
// para testar sozinho. Só lê: nada aqui muda o que o Reveza decide.
//
// Os números saem das mesmas funções da tela de Uso (criarClassificador, subirAEmpresa, numerosPorEmpresa), então o
// total de um projeto no relatório é o mesmo da tela no mesmo período.
//
// A prova usa a conta que o Reveza registrou no computador em cada hora (a sessão de uma trilha já vem na conta da
// trilha) e as regras de HOJE, espelhando a nuvem (regrasDeHoje). A nuvem não guarda o cadastro de antes: as regras de
// hoje só provam o mês quando o cadastro não mudou do dia 1 até agora. Com mudança, a prova diz quantas e quando, e não
// dá o selo.

import type { Conta, DadosEmpresas, Empresa, Intervalo, LinhaUso, RegistroAuditoria, SessaoUso } from "@/dados/tipos"
import { SEM_DONO, criarClassificador, numerosPorEmpresa, subirAEmpresa } from "./empresas"
import { tokensDa } from "./uso"

export interface IntervaloMes extends Intervalo {
  /** "AAAA-MM". */
  mes: string
  /** O mês de agora: os números vão até este momento. */
  emAndamento: boolean
}

/** Quanto o fuso está à frente de UTC (em ms) naquele instante. */
function deslocamento(instante: number, fuso: string): number {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: fuso,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instante))
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value ?? 0)
  const comoUtc = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"))
  return comoUtc - Math.floor(instante / 1000) * 1000
}

/**
 * A 0h do dia 1 do mês (mes de 0 a 11, pode passar de 11) no fuso, como instante em UTC. Na virada do horário de verão
 * o deslocamento muda: dos dois candidatos, vale o que mostra 0h no relógio do fuso (os dois: o primeiro); quando o
 * relógio pulou a 0h (nenhum mostra), o mês começa no primeiro instante que existe, o candidato mais tarde.
 */
function inicioDoMes(ano: number, mes: number, fuso: string): Date {
  const parede = Date.UTC(ano, mes, 1)
  const t1 = parede - deslocamento(parede, fuso)
  const t2 = parede - deslocamento(t1, fuso)
  const mostra0h = (t: number) => t + deslocamento(t, fuso) === parede
  const validos = [t1, t2].filter(mostra0h)
  return new Date(validos.length ? Math.min(...validos) : Math.max(t1, t2))
}

export function fusoDaPessoa(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
}

/** O mês ("AAAA-MM") de um instante, no fuso. */
function mesDe(instante: Date, fuso: string): { ano: number; mes: number } {
  const t = instante.getTime() + deslocamento(instante.getTime(), fuso)
  const d = new Date(t)
  return { ano: d.getUTCFullYear(), mes: d.getUTCMonth() }
}

const chaveMes = (ano: number, mes: number) => `${String(ano).padStart(4, "0")}-${String(mes + 1).padStart(2, "0")}`

/** O mês no fuso de quem abre; null quando o texto não é um mês ou o mês ainda não começou. */
export function intervaloDoMes(mes: string, agora: Date, fuso: string = fusoDaPessoa()): IntervaloMes | null {
  const m = /^(\d{4})-(\d{2})$/.exec(mes)
  if (!m) return null
  const ano = Number(m[1])
  const n = Number(m[2]) - 1
  if (n < 0 || n > 11) return null
  const de = inicioDoMes(ano, n, fuso)
  const ate = inicioDoMes(ano, n + 1, fuso)
  if (de.getTime() > agora.getTime()) return null
  return { mes, de, ate, emAndamento: agora.getTime() < ate.getTime() }
}

/** Os últimos meses ("AAAA-MM"), do atual para trás, no fuso de quem abre. */
export function mesesRecentes(agora: Date, quantos = 12, fuso: string = fusoDaPessoa()): string[] {
  const { ano, mes } = mesDe(agora, fuso)
  const r: string[] = []
  for (let i = 0; i < quantos; i++) {
    const d = new Date(Date.UTC(ano, mes - i, 1))
    r.push(chaveMes(d.getUTCFullYear(), d.getUTCMonth()))
  }
  return r
}

const MOEDA = "(R\\$|US\\$|\\$|€|£|BRL|USD|EUR)"

/**
 * "Quanto você paga por mês pelas contas": vírgula ou ponto, com ou sem a moeda (antes ou depois do número, o sinal antes
 * ou depois dela). Com os dois separadores, o último é o dos centavos; com um só, 1 ou 2 casas depois dele são centavos
 * e 3 casas são milhar.
 */
export function lerValorMensal(texto: string): { valor: number | null; erro: "negativo" | "invalido" | null } {
  let t = texto.replace(/\s+/g, "")
  if (!t) return { valor: null, erro: null }
  let negativo = false
  const tirarSinal = () => {
    if (t.startsWith("-")) {
      negativo = true
      t = t.slice(1)
    }
  }
  tirarSinal()
  t = t.replace(new RegExp(`^${MOEDA}`, "i"), "")
  tirarSinal()
  t = t.replace(new RegExp(`${MOEDA}$`, "i"), "")
  if (!/^[\d.,]+$/.test(t) || !/\d/.test(t)) return { valor: null, erro: "invalido" }
  const ultimoP = t.lastIndexOf(".")
  const ultimaV = t.lastIndexOf(",")
  let numero: string
  if (ultimoP >= 0 && ultimaV >= 0) {
    const dec = ultimoP > ultimaV ? "." : ","
    const mil = dec === "." ? "," : "."
    numero = t.split(mil).join("").replace(dec, ".")
  } else if (ultimoP >= 0 || ultimaV >= 0) {
    const sep = ultimoP >= 0 ? "." : ","
    const pedacos = t.split(sep)
    const fim = pedacos.at(-1)!
    numero = pedacos.length === 2 && fim.length >= 1 && fim.length <= 2 ? pedacos.join(".") : pedacos.join("")
  } else numero = t
  if (!/^\d+(\.\d+)?$/.test(numero)) return { valor: null, erro: "invalido" }
  const valor = Number(numero)
  if (!Number.isFinite(valor)) return { valor: null, erro: "invalido" }
  if (negativo && valor > 0) return { valor: null, erro: "negativo" }
  return { valor, erro: null }
}

/** Reparte o valor pelos pesos, em centavos; a soma bate o valor (o resto vai à parte de maior peso). */
export function repartir(valor: number, partes: { id: string; peso: number }[]): Map<string, number> {
  const r = new Map<string, number>()
  const total = partes.reduce((s, p) => s + Math.max(0, p.peso), 0)
  if (total <= 0) {
    for (const p of partes) r.set(p.id, 0)
    return r
  }
  const centavos = Math.round(valor * 100)
  let usados = 0
  let maior: { id: string; peso: number } | null = null
  for (const p of partes) {
    const c = Math.floor((centavos * Math.max(0, p.peso)) / total)
    r.set(p.id, c)
    usados += c
    if (!maior || p.peso > maior.peso) maior = p
  }
  if (maior) r.set(maior.id, r.get(maior.id)! + centavos - usados)
  for (const [id, c] of r) r.set(id, c / 100)
  return r
}

export type EtiquetaConta = "do_projeto" | "transbordo" | "fora" | "sem_conta"

/** A auditoria do cadastro lida pela tela; null: a pessoa não pode ler (só administrador). */
export interface HistoricoCadastro {
  registros: RegistroAuditoria[]
  /** A leitura chegou até o começo do mês (o limite de linhas não cortou o que importa). */
  completo: boolean
}

export interface ContaNaProva {
  contaId: string | null
  etiqueta: EtiquetaConta
  usd: number
  tokens: number
  /** Horas distintas em que a conta serviu ao projeto (a mesma hora com outro modelo, pasta ou computador conta uma vez). */
  horas: number
  primeira: string
  ultima: string
}

export interface ProvaSeparacao {
  /** Vazia: o projeto não teve uso na parte separada no mês (nada a conferir, sem selo). */
  contas: ContaNaProva[]
  /** Horas distintas com uso em conta fora das regras de hoje. */
  fora: number
  /** Horas distintas com uso sem conta registrada (de antes do agente ou de conta removida). */
  semConta: number
  /** Custo do projeto em partes sem as contas separadas (não entra na prova). */
  usdSemSeparar: number
  /** As contas só deste projeto usadas por outros projetos ou pelo uso sem projeto (sem dizer quem), em horas distintas. */
  usoDeFora: { usd: number; horas: number; contas: string[] }
  /** Mudanças do cadastro do dia 1 do mês até agora, de qualquer projeto ou conta, em ordem de hora (só data e tipo). */
  mudancas: { em: string; acao: string }[]
  historico: "ok" | "sem_acesso" | "incompleto" | "falha"
  /**
   * Houve uso na parte separada, todo ele nas contas do projeto ou no transbordo permitido hoje, e o cadastro não mudou
   * do dia 1 até agora (só assim as regras de hoje são as daquele mês).
   */
  selo: boolean
}

export interface LinhaRelatorio {
  /** O projeto de cima (os subprojetos somam nele) ou SEM_DONO. */
  id: string
  usd: number
  tokens: number
  respostas: number
  sessoes: number
  agentes: number
  computadores: number
  /** A parte do custo do mês (0 a 1). */
  parte: number
  /** A parte do valor mensal; null sem valor ou sem custo no mês. */
  rateio: number | null
  contas: { contaId: string | null; usd: number; tokens: number }[]
  pastas: { pasta: string; projeto: string; usd: number; tokens: number }[]
  /** null: nenhuma parte do projeto com as contas separadas (nada a provar). */
  prova: ProvaSeparacao | null
}

export interface Relatorio {
  intervalo: IntervaloMes
  /** Do mais caro ao mais barato, com o uso sem projeto por último. */
  linhas: LinhaRelatorio[]
  total: { usd: number; tokens: number; respostas: number; sessoes: number }
  valorMensal: number | null
}

export interface EntradaRelatorio {
  uso: LinhaUso[]
  sessoes: SessaoUso[]
  dados: Pick<DadosEmpresas, "empresas" | "marcas" | "regras" | "agentes" | "computadores">
  intervalo: IntervaloMes
  valorMensal: number | null
  /** null: a pessoa não pode ler a auditoria (só administrador); "falha": podia, mas a leitura falhou. */
  historico: HistoricoCadastro | null | "falha"
  /** Só este projeto de cima (a parte continua sendo do total do mês). */
  projeto?: string
}

/**
 * As ações da auditoria que mudam o cadastro de que a prova depende (projetos, regras de pasta, contas marcadas, contas
 * removidas). Qualquer uma, de qualquer alvo, do dia 1 até agora tira o selo: um filtro por alvo deixava passar calada a
 * mudança de outra unidade, a de depois do mês e a da conta que já saiu (o alvo dela não casa com mais nada).
 * "prioridade" e "config" não mudam a separação.
 */
const ACOES_CADASTRO = new Set([
  "unidade",
  "empresa",
  "projeto",
  "empresa_apagar",
  "projeto_apagar",
  "pasta_empresa",
  "pasta_empresa_apagar",
  "conta_empresas",
  "remover_conta",
  "desfazer_remocao",
])

/** O nome da conta para a tela e a planilha: o e-mail, ou o começo do id quando ela já saiu. */
export function nomeConta(id: string | null, contas: Pick<Conta, "id" | "email">[]): string {
  if (!id) return ""
  return contas.find((c) => c.id === id)?.email ?? id.slice(0, 8)
}

/**
 * As regras de hoje, como a nuvem decide. Cada função copia a versão MAIS NOVA da função da nuvem dita ao lado; quem
 * mudar uma delas na nuvem muda aqui também (a 0.23.0 quase saiu com a regra velha da 0039). O conselheiro de contas
 * (conselho.ts, 0.23.1) usa as mesmas.
 */
export function regrasDeHoje(dados: Pick<DadosEmpresas, "empresas" | "marcas">) {
  const porId = new Map<string, Empresa>(dados.empresas.map((e) => [e.id, e]))
  const marcasDe = new Map<string, Set<string>>()
  const empresasDaConta = new Map<string, string[]>()
  for (const m of dados.marcas) {
    if (!marcasDe.has(m.empresaId)) marcasDe.set(m.empresaId, new Set())
    marcasDe.get(m.empresaId)!.add(m.contaId)
    empresasDaConta.set(m.contaId, [...(empresasDaConta.get(m.contaId) ?? []), m.empresaId])
  }
  // rvz_unidade_de (0041)
  const unidadeDe = (id: string): string => {
    const e = porId.get(id)
    if (!e?.pai) return id
    if (e.modo === "ligado" || e.modo === "desligado" || marcasDe.has(id)) return id
    return e.pai
  }
  // rvz_unidade_ligada e rvz_modo_real (0041): o projeto em teste (ou sem modo) segue o separar do projeto de cima
  const ligada = (id: string) => {
    const e = porId.get(id)
    if (!e) return false
    if (!e.pai) return e.separar
    if (e.modo === "ligado" || e.modo === "desligado") return e.modo === "ligado"
    return porId.get(e.pai)?.separar === true
  }
  // rvz_marcada (0041)
  const marcada = (conta: string, id: string) => {
    if (marcasDe.has(id)) return marcasDe.get(id)!.has(conta)
    const pai = porId.get(id)?.pai
    return !!pai && !!marcasDe.get(pai)?.has(conta)
  }
  // rvz_so_de_separadas (0041): a conta é marcada e só em unidades ligadas (o modo real, não o separar)
  const soDeSeparadas = (conta: string) => {
    const es = empresasDaConta.get(conta)
    return !!es?.length && es.every((id) => ligada(id))
  }
  // rvz_serve_trilha com transbordo (0044): só as contas dela não usa transbordo nem herda
  const serveTransbordo = (conta: string, id: string) => {
    const e = porId.get(id)
    if (!e || e.soContasDela) return false
    let regra: Empresa = e
    if (e.pai && e.herdarTransbordo) {
      if (marcasDe.get(e.pai)?.has(conta)) return true
      const pai = porId.get(e.pai)
      if (!pai) return false
      regra = pai
    }
    if (regra.transbordo === "qualquer") return !soDeSeparadas(conta)
    if (regra.transbordo === "escolhidas") return regra.transbordoContas.includes(conta)
    return false
  }
  const etiqueta = (conta: string | null, unidade: string): EtiquetaConta => {
    if (!conta) return "sem_conta"
    if (marcada(conta, unidade)) return "do_projeto"
    return serveTransbordo(conta, unidade) ? "transbordo" : "fora"
  }
  return { porId, marcasDe, empresasDaConta, unidadeDe, ligada, marcada, soDeSeparadas, etiqueta }
}

const dentro = (iso: string, i: Intervalo) => {
  const t = Date.parse(iso)
  return t >= i.de.getTime() && t < i.ate.getTime()
}

/** O relatório do mês: os números de cada projeto, a parte do valor mensal e a prova de separação. */
export function montarRelatorio(e: EntradaRelatorio): Relatorio {
  const { dados, intervalo } = e
  const uso = e.uso.filter((l) => dentro(l.hora, intervalo))
  // como a leitura da tela de Uso: a sessão que passou por algum momento do mês
  const sessoes = e.sessoes.filter(
    (s) => Date.parse(s.inicio) < intervalo.ate.getTime() && (s.fim === null || Date.parse(s.fim) >= intervalo.de.getTime())
  )
  const classificar = criarClassificador(dados)
  const deCima = subirAEmpresa(classificar, dados.empresas)
  const numeros = numerosPorEmpresa(uso, sessoes, deCima)
  const hoje = regrasDeHoje(dados)

  const total = { usd: 0, tokens: 0, respostas: 0, sessoes: sessoes.length }
  for (const n of numeros.values()) {
    total.usd += n.usd
    total.tokens += n.tokens
    total.respostas += n.respostas
  }

  // todo projeto de cima aparece, mesmo sem uso; o sem projeto só com uso
  const ids = dados.empresas.filter((x) => !x.pai).map((x) => x.id)
  // projeto de cima que não veio no cadastro (não deveria acontecer): o custo não some
  for (const k of numeros.keys()) if (k !== SEM_DONO && !ids.includes(k)) ids.push(k)
  if (numeros.has(SEM_DONO)) ids.push(SEM_DONO)

  const valor = e.valorMensal !== null && e.valorMensal > 0 && total.usd > 0 ? e.valorMensal : null
  const rateio = valor === null ? null : repartir(valor, ids.map((id) => ({ id, peso: numeros.get(id)?.usd ?? 0 })))

  // por projeto de cima: computadores e as linhas com o projeto de cada uma (para a prova)
  const pcs = new Map<string, Set<string>>()
  const linhasDe = new Map<string, { l: LinhaUso; fino: string | null }[]>()
  for (const l of uso) {
    const fino = classificar(l.pasta, l.projeto, l.computadorId)
    const cima = deCima(l.pasta, l.projeto, l.computadorId) ?? SEM_DONO
    if (!pcs.has(cima)) pcs.set(cima, new Set())
    pcs.get(cima)!.add(l.computadorId)
    if (!linhasDe.has(cima)) linhasDe.set(cima, [])
    linhasDe.get(cima)!.push({ l, fino })
  }

  const linhas: LinhaRelatorio[] = ids.map((id) => {
    const n = numeros.get(id)
    const ordenar = <T extends { usd: number }>(xs: T[]) => xs.sort((a, b) => b.usd - a.usd)
    return {
      id,
      usd: n?.usd ?? 0,
      tokens: n?.tokens ?? 0,
      respostas: n?.respostas ?? 0,
      sessoes: n?.sessoes ?? 0,
      agentes: n?.agentes ?? 0,
      computadores: pcs.get(id)?.size ?? 0,
      parte: total.usd > 0 ? (n?.usd ?? 0) / total.usd : 0,
      rateio: rateio ? (rateio.get(id) ?? 0) : null,
      contas: ordenar([...(n?.contas ?? new Map()).entries()].map(([contaId, c]) => ({ contaId, usd: c.usd, tokens: c.tokens }))),
      pastas: ordenar([...(n?.pastas.values() ?? [])].map((p) => ({ ...p }))),
      prova: id === SEM_DONO ? null : prova(id, linhasDe, e, hoje),
    }
  })
  linhas.sort((a, b) => Number(a.id === SEM_DONO) - Number(b.id === SEM_DONO) || b.usd - a.usd || a.id.localeCompare(b.id))

  return {
    intervalo,
    linhas: e.projeto ? linhas.filter((l) => l.id === e.projeto) : linhas,
    total,
    valorMensal: valor,
  }
}

function prova(
  id: string,
  linhasDe: Map<string, { l: LinhaUso; fino: string | null }[]>,
  e: EntradaRelatorio,
  hoje: ReturnType<typeof regrasDeHoje>
): ProvaSeparacao | null {
  const familia = new Set([id, ...e.dados.empresas.filter((x) => x.pai === id).map((x) => x.id)])
  if (![...familia].some((u) => hoje.unidadeDe(u) === u && hoje.ligada(u))) return null

  // horas distintas: o uso vem em uma linha por hora, modelo, pasta, computador e projeto
  const porConta = new Map<string, ContaNaProva & { _horas: Set<string> }>()
  const horasFora = new Set<string>()
  const horasSemConta = new Set<string>()
  let usdSemSeparar = 0
  for (const { l, fino } of linhasDe.get(id) ?? []) {
    const unidade = hoje.unidadeDe(fino ?? id)
    if (!hoje.ligada(unidade)) {
      usdSemSeparar += l.usd
      continue
    }
    const et = hoje.etiqueta(l.contaId, unidade)
    if (et === "fora") horasFora.add(l.hora)
    if (et === "sem_conta") horasSemConta.add(l.hora)
    const k = `${l.contaId ?? ""}\u0000${et}`
    const c = porConta.get(k) ?? {
      contaId: l.contaId,
      etiqueta: et,
      usd: 0,
      tokens: 0,
      horas: 0,
      primeira: l.hora,
      ultima: l.hora,
      _horas: new Set<string>(),
    }
    c.usd += l.usd
    c.tokens += tokensDa(l)
    c._horas.add(l.hora)
    if (l.hora < c.primeira) c.primeira = l.hora
    if (l.hora > c.ultima) c.ultima = l.hora
    porConta.set(k, c)
  }
  const contas: ContaNaProva[] = [...porConta.values()]
    .map(({ _horas, ...c }) => ({ ...c, horas: _horas.size }))
    .sort((a, b) => b.usd - a.usd)

  // as contas só deste projeto (marcadas só nele ou nos subprojetos dele)
  const exclusivas = new Set<string>()
  for (const [conta, es] of hoje.empresasDaConta) if (es.every((x) => familia.has(x))) exclusivas.add(conta)
  let usdDeFora = 0
  const horasDeFora = new Set<string>()
  const contasDeFora = new Set<string>()
  for (const [cima, xs] of linhasDe) {
    if (cima === id) continue
    for (const { l } of xs) {
      if (!l.contaId || !exclusivas.has(l.contaId)) continue
      usdDeFora += l.usd
      horasDeFora.add(l.hora)
      contasDeFora.add(l.contaId)
    }
  }

  const historico: ProvaSeparacao["historico"] =
    e.historico === "falha" ? "falha" : !e.historico ? "sem_acesso" : e.historico.completo ? "ok" : "incompleto"
  const desde = e.intervalo.de.getTime()
  const registros = e.historico && e.historico !== "falha" ? e.historico.registros : []
  const mudancas = registros
    .filter((r) => ACOES_CADASTRO.has(r.acao) && Date.parse(r.em) >= desde)
    .map((r) => ({ em: r.em, acao: r.acao }))
    .sort((a, b) => a.em.localeCompare(b.em))

  return {
    contas,
    fora: horasFora.size,
    semConta: horasSemConta.size,
    usdSemSeparar,
    usoDeFora: { usd: usdDeFora, horas: horasDeFora.size, contas: [...contasDeFora].sort() },
    mudancas,
    historico,
    selo: contas.length > 0 && horasFora.size === 0 && horasSemConta.size === 0 && historico === "ok" && mudancas.length === 0,
  }
}

const dinheiro = (v: number) => Math.round(v * 100) / 100

/**
 * As linhas da planilha (a tela põe o cabeçalho no idioma dela e passa por paraCsv, que escapa fórmula, vírgula e
 * aspas). Colunas: tipo, projeto, item, usd, tokens, respostas, sessoes, agentes, computadores, parte (%), rateio,
 * etiqueta. Uma linha por projeto, uma por conta e uma por pasta.
 */
export function linhasCsvRelatorio(
  r: Relatorio,
  nomeProjeto: (id: string) => string,
  nomeDaConta: (id: string | null) => string
): unknown[][] {
  const out: unknown[][] = []
  for (const l of r.linhas) {
    const p = nomeProjeto(l.id)
    out.push([
      "projeto",
      p,
      "",
      dinheiro(l.usd),
      l.tokens,
      l.respostas,
      l.sessoes,
      l.agentes,
      l.computadores,
      Math.round(l.parte * 1000) / 10,
      l.rateio ?? "",
      "",
    ])
    for (const c of l.contas) {
      const etiquetas = [...new Set((l.prova?.contas ?? []).filter((x) => x.contaId === c.contaId).map((x) => x.etiqueta))]
      out.push(["conta", p, nomeDaConta(c.contaId), dinheiro(c.usd), c.tokens, "", "", "", "", "", "", etiquetas.join("+")])
    }
    for (const x of l.pastas) out.push(["pasta", p, x.pasta || x.projeto, dinheiro(x.usd), x.tokens, "", "", "", "", "", "", ""])
  }
  return out
}
