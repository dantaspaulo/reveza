// 0.23.1: o conselheiro de contas (item 8). Funções puras: a nuvem separa as semanas de cada conta
// (painel_conselho_contas, migração 0053) e aqui se decide o conselho, por grupo de plano. Regra central: o conselho
// nunca muda o que o Reveza decide e nunca afirma mais do que o dado prova (leitura irregular sai da conta e é dita;
// conta que chegou ao limite mede "pelo menos"; sem dado suficiente, diz quantos dias faltam).

import type { Conta, DadosEmpresas } from "@/dados/tipos"
import { regrasDeHoje } from "./relatorio"

export type Corte = "inicio" | "queda" | "ancora" | "buraco"

/** Um ciclo da semana de uma conta, como a nuvem devolve (só os pontos limpos contam em `pontos` e `pico`). */
export interface CicloConta {
  contaId: string
  inicio: string
  fim: string
  /** O maior uso da semana (0 a 100) nos pontos limpos; null quando o ciclo é só ruído. */
  pico: number | null
  pontos: number
  ruido: number
  horasNoLimite: number
  horas5hNoLimite: number
  /**
   * Como o ciclo começou: o começo da janela, uma queda que se manteve, a hora da virada da conta (conta quase parada,
   * sem queda visível) ou um buraco de mais de 24 h sem as duas.
   */
  corte: Corte | null
  /** O último ciclo da conta, a semana em andamento. */
  aberto: boolean
}

/** Uma hora cheia (UTC) com alertas de falta de conta. */
export interface FaltaHora {
  hora: string
  semLivre: number
  trilhaSemConta: number
}

export interface RespostaConselho {
  desde: string
  agora: string
  ciclos: CicloConta[]
  faltas: FaltaHora[]
  /** As datas das remoções de conta na janela (só a data: sem conta, e-mail nem quem removeu). */
  remocoes: string[]
}

export type ContaConselho = Pick<
  Conta,
  "id" | "email" | "plano" | "nivel" | "tetoSemana" | "pausada" | "reserva" | "precisaLogin" | "saiEm"
>

export interface EntradaConselho {
  resposta: RespostaConselho
  contas: ContaConselho[]
  dados: Pick<DadosEmpresas, "empresas" | "marcas">
  agora: Date
  /** O fuso de quem olha: os dias de falta contam nele. */
  fuso: string
}

export type EstadoAParte = "pausada" | "reserva" | "entrar_de_novo" | "removida"
export type MotivoSemana = "irregular" | "conta_fora" | "sem_leitura"

export interface SemanaConselho {
  de: Date
  ate: Date
  /** O uso do grupo na semana, em contas cheias (pico sobre o teto de cada conta, somado). */
  demanda: number
  valida: boolean
  motivo: MotivoSemana | null
  /** Alguma conta do grupo chegou ao limite nela (da semana ou das 5 h): a demanda é "pelo menos". */
  noLimite: boolean
  /** Uma conta removida depois do começo dela tinha uso que o histórico não guarda mais: "pelo menos". */
  parcial: boolean
}

export interface GrupoConselho {
  plano: string | null
  nivel: string | null
  ativas: string[]
  /**
   * As de reserva (também em `aParte`): o Reveza já as usa sozinho quando falta outra, então contam como capacidade
   * (precisa, comprar, sem folga), nunca para reativar nem para sair (revisão 2, R1).
   */
  reservas: string[]
  aParte: { contaId: string; estado: EstadoAParte }[]
  /** Ativas com menos de 2 semanas boas de leitura: nunca entram na sobra. */
  semLeitura: string[]
  /** Ativas presas a projeto separado e ligado, ou a única de um: nunca entram na sobra. */
  protegidas: string[]
  /** Da mais recente (0) para a mais antiga (3). */
  semanas: SemanaConselho[]
  semanasValidas: number
  /** Ciclos fechados com leitura irregular nas 4 semanas (fora da conta). */
  irregulares: number
  situacao: "conselho" | "pouca_leitura" | "irregular" | "parado"
  faltamDias: number | null
  maisCheia: number | null
  mediana: number | null
  peloMenos: boolean
  /** Por que o uso é "pelo menos": conta no limite perto da semana mais cheia, ou remoção que levou o histórico. */
  peloMenosPor: ("limite" | "remocao")[]
  precisa: number | null
  /** Precisa de mais contas do que tem ativas, sem motivo de compra (sem falta e abaixo de 90%): "sem folga". */
  apertado: boolean
  /** Das contas à parte que podem voltar (pausada, reserva, precisa entrar de novo), quantas reativar antes de comprar. */
  reativar: number
  sobram: string[]
  sobraBloqueada: "falta_recente" | "remocao_recente" | "semanas_fora" | null
  /** Quantas comprar depois de reativar as que podem voltar (0: reativar basta); null sem motivo de compra. */
  comprar: number | null
  comprarPor: ("falta" | "cheia")[]
}

export interface Conselho {
  grupos: GrupoConselho[]
  /** Nos últimos 14 dias: dias (no fuso de quem olha) e horas com alerta de falta de conta. */
  faltas: { dias: number; horas: number }
  /** Houve falta e há mais de um grupo com contas ativas: o alerta não diz de qual plano faltou. */
  faltaSemGrupo: boolean
}

const DIA = 86_400_000
const SEMANA = 7 * DIA
const SEMANAS = 4
const FOLGA = 0.85
const RUIDO_MAX = 0.05
const PONTOS_MIN = 12
const CICLO_MAX = 8 * DIA
const DIAS_FALTA = 14
const DIAS_FALTA_COMPRAR = 2
const CHEIA_COMPRAR = 0.9
const SEMANAS_MIN = 2
const SEMANAS_SOBRA = 3
// 4,25 / 0,85 dá 5,000000000000001 na conta de ponto flutuante: sem a margem, "precisa" sairia 6
const MARGEM = 1e-9

const ehData = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v))
const ehNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)
const CORTES = new Set<string>(["inicio", "queda", "ancora", "buraco"])

/** Lê a resposta da nuvem; qualquer campo torto devolve null (a tela mostra erro, nunca conselho pela metade). */
export function lerConselhoNuvem(bruto: unknown): RespostaConselho | null {
  if (!bruto || typeof bruto !== "object") return null
  const b = bruto as Record<string, unknown>
  if (!ehData(b.desde) || !ehData(b.agora) || !Array.isArray(b.ciclos) || !Array.isArray(b.faltas)) return null
  const ciclos: CicloConta[] = []
  for (const x of b.ciclos) {
    if (!x || typeof x !== "object") return null
    const c = x as Record<string, unknown>
    if (typeof c.conta_id !== "string" || !ehData(c.inicio) || !ehData(c.fim)) return null
    if (c.pico !== null && !ehNum(c.pico)) return null
    if (!ehNum(c.pontos) || !ehNum(c.ruido) || !ehNum(c.horas_no_limite) || !ehNum(c.horas_5h_no_limite)) return null
    if (c.corte !== null && !(typeof c.corte === "string" && CORTES.has(c.corte))) return null
    if (typeof c.aberto !== "boolean") return null
    ciclos.push({
      contaId: c.conta_id,
      inicio: c.inicio,
      fim: c.fim,
      pico: c.pico,
      pontos: c.pontos,
      ruido: c.ruido,
      horasNoLimite: c.horas_no_limite,
      horas5hNoLimite: c.horas_5h_no_limite,
      corte: c.corte as Corte | null,
      aberto: c.aberto,
    })
  }
  const faltas: FaltaHora[] = []
  for (const x of b.faltas) {
    if (!x || typeof x !== "object") return null
    const f = x as Record<string, unknown>
    if (!ehData(f.hora) || !ehNum(f.sem_livre) || !ehNum(f.trilha_sem_conta)) return null
    faltas.push({ hora: f.hora, semLivre: f.sem_livre, trilhaSemConta: f.trilha_sem_conta })
  }
  // Sem as remoções o conselho poderia mandar tirar outra conta logo depois de uma remoção: resposta incompleta
  if (!Array.isArray(b.remocoes) || !b.remocoes.every(ehData)) return null
  return { desde: b.desde, agora: b.agora, ciclos, faltas, remocoes: [...b.remocoes] }
}

interface Ciclo {
  contaId: string
  inicio: number
  fim: number
  pico: number | null
  pontos: number
  ruido: number
  horasNoLimite: number
  horas5hNoLimite: number
  corte: Corte | null
  aberto: boolean
}

/**
 * Os ciclos de cada conta em ordem, com o buraco juntado ao anterior: a 0053 só marca "buraco" quando não houve queda,
 * então é a mesma semana que continuou (vale o maior pico, não a soma).
 */
function ciclosPorConta(ciclos: CicloConta[]): Map<string, Ciclo[]> {
  const brutos = new Map<string, CicloConta[]>()
  for (const c of ciclos) brutos.set(c.contaId, [...(brutos.get(c.contaId) ?? []), c])
  const r = new Map<string, Ciclo[]>()
  for (const [conta, lista] of brutos) {
    const ordem = [...lista].sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio))
    const fora: Ciclo[] = []
    for (const c of ordem) {
      const atual: Ciclo = {
        contaId: conta,
        inicio: Date.parse(c.inicio),
        fim: Date.parse(c.fim),
        pico: c.pico,
        pontos: c.pontos,
        ruido: c.ruido,
        horasNoLimite: c.horasNoLimite,
        horas5hNoLimite: c.horas5hNoLimite,
        corte: c.corte,
        aberto: c.aberto,
      }
      const antes = fora[fora.length - 1]
      if (c.corte === "buraco" && antes) {
        fora[fora.length - 1] = {
          ...antes,
          fim: Math.max(antes.fim, atual.fim),
          pico: antes.pico === null ? atual.pico : atual.pico === null ? antes.pico : Math.max(antes.pico, atual.pico),
          pontos: antes.pontos + atual.pontos,
          ruido: antes.ruido + atual.ruido,
          horasNoLimite: antes.horasNoLimite + atual.horasNoLimite,
          horas5hNoLimite: antes.horas5hNoLimite + atual.horas5hNoLimite,
          aberto: atual.aberto,
        }
      } else fora.push(atual)
    }
    r.set(conta, fora)
  }
  return r
}

/** Leitura irregular: ruído acima de 5% dos pontos, menos de 12 pontos limpos ou mais de 8 dias (virada perdida). */
/**
 * O primeiro ciclo de cada conta (o começo da janela ou a conta nova) não é uma semana inteira: não é demanda, não é
 * semana boa e não é irregular (revisão 1, achado 6).
 */
const doComeco = (c: Ciclo) => c.corte === "inicio"

const irregular = (c: Ciclo) =>
  c.pico === null || c.pontos < PONTOS_MIN || c.ruido / (c.pontos + c.ruido) > RUIDO_MAX || c.fim - c.inicio > CICLO_MAX

function diaNoFuso(fuso: string): (t: number) => string {
  let f: Intl.DateTimeFormat
  try {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" })
  } catch {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" })
  }
  return (t) => f.format(new Date(t))
}

function estadoDe(c: ContaConselho): EstadoAParte | null {
  if (c.saiEm) return "removida"
  if (c.precisaLogin) return "entrar_de_novo"
  if (c.pausada) return "pausada"
  if (c.reserva) return "reserva"
  return null
}

const precisaPara = (demanda: number) => Math.max(1, Math.ceil(demanda / FOLGA - MARGEM))

function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** O conselho por grupo de plano (plano e nível; grupos nunca se somam). Só sugere: nada muda sozinho. */
export function montarConselho(e: EntradaConselho): Conselho {
  const agora = e.agora.getTime()
  const janelas = Array.from({ length: SEMANAS }, (_, k) => ({ de: agora - SEMANA * (k + 1), ate: agora - SEMANA * k }))
  const semanaDe = (t: number) => janelas.findIndex((j) => t >= j.de && t < j.ate)
  const cobre = (c: Ciclo): number[] => {
    const k = semanaDe(c.fim)
    if (c.fim - c.inicio <= CICLO_MAX) return k < 0 ? [] : [k]
    return janelas.flatMap((j, i) => (c.inicio < j.ate && c.fim >= j.de ? [i] : []))
  }

  // As faltas dos últimos 14 dias, contadas por dia no fuso de quem olha
  const dia = diaNoFuso(e.fuso)
  const diasFalta = new Set<string>()
  let horasFalta = 0
  for (const f of e.resposta.faltas) {
    const t = Date.parse(f.hora)
    if (t < agora - DIAS_FALTA * DIA || t > agora || f.semLivre + f.trilhaSemConta <= 0) continue
    horasFalta += 1
    diasFalta.add(dia(t))
  }

  // Tirar uma conta apaga o histórico dela: as semanas que começaram antes da remoção mais nova perderam o uso dela
  // (a data não diz de qual plano era: vale para todos os grupos)
  const ultimaRemocao = Math.max(-Infinity, ...e.resposta.remocoes.map((r) => Date.parse(r)))
  const remocaoRecente = ultimaRemocao > janelas[SEMANAS - 1].de

  const ciclos = ciclosPorConta(e.resposta.ciclos)
  const porId = new Map(e.contas.map((c) => [c.id, c]))
  const regras = regrasDeHoje(e.dados)

  // Ciclo de conta que o painel não conhece: não se sabe o grupo, a semana dele sai de todos
  const semanasForaDaLista = new Set<number>()
  for (const [conta, lista] of ciclos) {
    if (porId.has(conta)) continue
    for (const c of lista) if (!c.aberto && !doComeco(c)) for (const k of cobre(c)) semanasForaDaLista.add(k)
  }

  // As ativas de todos os grupos, para a regra da única conta de um projeto separado
  const ativasTodas = new Set(e.contas.filter((c) => !estadoDe(c)).map((c) => c.id))
  // Todo projeto ligado do cadastro, com as contas que de fato o servem: as próprias ou, sem elas, as do projeto de
  // cima (rvz_marcada); o subprojeto sem contas próprias também conta (revisão 1, achado 3)
  const unidadesLigadas = [...regras.porId.keys()]
    .filter((u) => regras.ligada(u))
    .map((u) => new Set(e.contas.filter((c) => regras.marcada(c.id, u)).map((c) => c.id)))
  const podeSair = (id: string, sem: Set<string>) =>
    unidadesLigadas.every(
      (contas) => !contas.has(id) || [...contas].filter((x) => ativasTodas.has(x) && !sem.has(x)).length >= 2,
    )
  // Uma lista só para todos os grupos: dois grupos não tiram, cada um, uma das duas contas de um projeto ligado
  // (revisão 1, achado 4)
  const saem = new Set<string>()

  const chaves = new Map<string, ContaConselho[]>()
  for (const c of e.contas) {
    const k = `${c.plano ?? ""}\u0000${c.nivel ?? ""}`
    chaves.set(k, [...(chaves.get(k) ?? []), c])
  }
  // A reserva conta como capacidade do grupo (o Reveza a usa sozinho quando falta outra)
  const emUso = (c: ContaConselho) => !estadoDe(c) || estadoDe(c) === "reserva"
  const gruposComCapacidade = [...chaves.values()].filter((l) => l.some(emUso)).length

  const grupos: GrupoConselho[] = []
  for (const contas of chaves.values()) {
    const ativas = contas.filter((c) => !estadoDe(c)).map((c) => c.id)
    const reservas = contas.filter((c) => estadoDe(c) === "reserva").map((c) => c.id)
    const capacidade = ativas.length + reservas.length
    const aParte = contas.flatMap((c) => {
      const estado = estadoDe(c)
      return estado ? [{ contaId: c.id, estado }] : []
    })

    const semanas: SemanaConselho[] = janelas.map((j) => ({
      de: new Date(j.de),
      ate: new Date(j.ate),
      demanda: 0,
      valida: false,
      motivo: null,
      noLimite: false,
      parcial: ultimaRemocao > j.de,
    }))
    const demandaGeral = janelas.map(() => 0)
    const comLeitura = janelas.map(() => false)
    const irregularEm = new Set<number>()
    const porConta = new Map<string, number[]>()
    let irregulares = 0
    let primeiraLeitura = Infinity
    // O começo do primeiro ciclo que não é o do começo: a primeira virada vista (revisão 2, R3)
    let primeiraVirada = Infinity

    for (const conta of contas) {
      const teto = conta.tetoSemana && conta.tetoSemana > 0 ? conta.tetoSemana : 100
      const geral = !regras.soDeSeparadas(conta.id)
      const semanasDaConta = janelas.map(() => 0)
      const temCiclo = janelas.map(() => false)
      for (const c of ciclos.get(conta.id) ?? []) {
        primeiraLeitura = Math.min(primeiraLeitura, c.inicio)
        if (!doComeco(c)) primeiraVirada = Math.min(primeiraVirada, c.inicio)
        if (c.aberto || doComeco(c)) continue
        if (irregular(c)) {
          const ks = cobre(c)
          if (ks.length) irregulares += 1
          for (const k of ks) irregularEm.add(k)
          continue
        }
        const k = semanaDe(c.fim)
        if (k < 0) continue
        const parte = (c.pico ?? 0) / teto
        semanas[k].demanda += parte
        if (geral) demandaGeral[k] += parte
        if (c.horasNoLimite > 0 || c.horas5hNoLimite > 0) semanas[k].noLimite = true
        comLeitura[k] = true
        semanasDaConta[k] += parte
        temCiclo[k] = true
      }
      porConta.set(
        conta.id,
        semanasDaConta.filter((_, k) => temCiclo[k]),
      )
    }

    for (const [k, s] of semanas.entries()) {
      s.motivo = irregularEm.has(k)
        ? "irregular"
        : semanasForaDaLista.has(k)
          ? "conta_fora"
          : comLeitura[k]
            ? null
            : "sem_leitura"
      s.valida = s.motivo === null
    }
    const validas = semanas.filter((s) => s.valida)

    const semLeitura = ativas.filter((id) => (porConta.get(id)?.length ?? 0) < 2)
    const protegidas = ativas.filter((id) => regras.soDeSeparadas(id) || !podeSair(id, new Set()))

    const g: GrupoConselho = {
      plano: contas[0].plano,
      nivel: contas[0].nivel,
      ativas,
      reservas,
      aParte,
      semLeitura,
      protegidas,
      semanas,
      semanasValidas: validas.length,
      irregulares,
      situacao: "conselho",
      faltamDias: null,
      maisCheia: null,
      mediana: null,
      peloMenos: false,
      peloMenosPor: [],
      precisa: null,
      apertado: false,
      reativar: 0,
      sobram: [],
      sobraBloqueada: null,
      comprar: null,
      comprarPor: [],
    }
    grupos.push(g)

    // "Irregular" só quando alguma semana caiu por leitura irregular ou por conta fora da lista; semana sem leitura é
    // pouca leitura (revisão 2, R3)
    const algumaIrregular = semanas.some((s) => s.motivo === "irregular" || s.motivo === "conta_fora")
    // Sem conta em uso e sem uso provado: parado, nunca "sem folga" pelo piso de 1 (revisão 2, R2); com semana
    // irregular, não dá para dizer que não houve uso
    if (!capacidade && validas.every((s) => s.demanda <= MARGEM)) {
      g.situacao = algumaIrregular ? "irregular" : "parado"
      continue
    }
    if (validas.length < SEMANAS_MIN) {
      if (algumaIrregular) {
        g.situacao = "irregular"
        continue
      }
      // As semanas boas fecham 7 dias depois de cada virada: da primeira virada vista, 2 semanas inteiras; sem virada
      // ainda, o pior caso (ela chega em até 7 dias da primeira leitura); passado o prazo sem semana irregular (semanas
      // sem leitura), uma semana inteira por semana que falta
      const fim = Number.isFinite(primeiraVirada)
        ? primeiraVirada + SEMANAS_MIN * SEMANA
        : (Number.isFinite(primeiraLeitura) ? primeiraLeitura : agora) + (SEMANAS_MIN + 1) * SEMANA
      const dias = Math.ceil((fim - agora) / DIA - MARGEM)
      g.situacao = "pouca_leitura"
      g.faltamDias = dias >= 1 ? dias : (SEMANA / DIA) * (SEMANAS_MIN - validas.length)
      continue
    }

    const maior = validas.reduce((a, s) => (s.demanda > a.demanda ? s : a))
    g.maisCheia = maior.demanda
    g.mediana = mediana(validas.map((s) => s.demanda))
    // "Pelo menos": uma semana perto da mais cheia (90%) com conta no limite podia ter sido maior; uma semana de antes
    // de uma remoção perdeu o uso da conta removida (qualquer uma pode ter sido a mais cheia)
    if (validas.some((s) => s.noLimite && s.demanda >= CHEIA_COMPRAR * maior.demanda - MARGEM))
      g.peloMenosPor.push("limite")
    if (validas.some((s) => s.parcial)) g.peloMenosPor.push("remocao")
    g.peloMenos = g.peloMenosPor.length > 0
    g.precisa = precisaPara(maior.demanda)

    if (maior.demanda > CHEIA_COMPRAR * capacidade) g.comprarPor.push("cheia")
    if (diasFalta.size >= DIAS_FALTA_COMPRAR && gruposComCapacidade === 1 && capacidade) g.comprarPor.unshift("falta")
    // Antes de comprar, as contas à parte que podem voltar (revisão 1, achado 7); a removida não volta e a reserva já
    // está em uso (revisão 2, R1)
    const voltam = aParte.filter((a) => a.estado !== "removida" && a.estado !== "reserva").length
    const faltam = Math.max(g.comprarPor.length ? 1 : 0, g.precisa - capacidade)
    g.reativar = Math.min(voltam, faltam)
    if (g.comprarPor.length) {
      g.comprar = faltam - g.reativar
      continue
    }
    // Precisa de mais do que tem, sem motivo de compra: "sem folga", nunca "em dia" (revisão 1, achado 2)
    g.apertado = g.precisa > capacidade

    // Sobra: só das que servem a todos (a conta presa a separado serve só ao projeto dela), sem deixar nem o grupo
    // nem a parte que serve a todos abaixo do que precisam
    const ativasGerais = ativas.filter((id) => !regras.soDeSeparadas(id))
    const precisaGeral = precisaPara(Math.max(...janelas.map((_, k) => (semanas[k].valida ? demandaGeral[k] : 0))))
    const quantas = Math.min(ativasGerais.length - precisaGeral, ativas.length - g.precisa)
    if (quantas <= 0) continue
    if (diasFalta.size > 0) {
      g.sobraBloqueada = "falta_recente"
      continue
    }
    if (remocaoRecente) {
      g.sobraBloqueada = "remocao_recente"
      continue
    }
    if (validas.length < SEMANAS_SOBRA) {
      g.sobraBloqueada = "semanas_fora"
      continue
    }
    const media = (id: string) => {
      const v = porConta.get(id) ?? []
      return v.reduce((a, b) => a + b, 0) / v.length
    }
    const candidatas = ativasGerais
      .filter((id) => !semLeitura.includes(id) && !protegidas.includes(id))
      .sort((a, b) => media(a) - media(b) || a.localeCompare(b))
    for (const id of candidatas) {
      if (g.sobram.length >= quantas) break
      if (!podeSair(id, saem)) continue
      saem.add(id)
      g.sobram.push(id)
    }
  }

  grupos.sort((a, b) => b.ativas.length - a.ativas.length || `${a.plano}${a.nivel}`.localeCompare(`${b.plano}${b.nivel}`))
  return {
    grupos,
    faltas: { dias: diasFalta.size, horas: horasFalta },
    faltaSemGrupo: diasFalta.size > 0 && gruposComCapacidade > 1,
  }
}
