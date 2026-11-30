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
  /** Alguma conta do grupo chegou ao limite nela: a demanda é "pelo menos". */
  noLimite: boolean
}

export interface GrupoConselho {
  plano: string | null
  nivel: string | null
  ativas: string[]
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
  precisa: number | null
  sobram: string[]
  sobraBloqueada: "falta_recente" | "semanas_fora" | null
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
const DIAS_LEITURA = 14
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
  return { desde: b.desde, agora: b.agora, ciclos, faltas }
}

interface Ciclo {
  contaId: string
  inicio: number
  fim: number
  pico: number | null
  pontos: number
  ruido: number
  horasNoLimite: number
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
          aberto: atual.aberto,
        }
      } else fora.push(atual)
    }
    r.set(conta, fora)
  }
  return r
}

/** Leitura irregular: ruído acima de 5% dos pontos, menos de 12 pontos limpos ou mais de 8 dias (virada perdida). */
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

  const ciclos = ciclosPorConta(e.resposta.ciclos)
  const porId = new Map(e.contas.map((c) => [c.id, c]))
  const regras = regrasDeHoje(e.dados)

  // Ciclo de conta que o painel não conhece: não se sabe o grupo, a semana dele sai de todos
  const semanasForaDaLista = new Set<number>()
  for (const [conta, lista] of ciclos) {
    if (porId.has(conta)) continue
    for (const c of lista) if (!c.aberto) for (const k of cobre(c)) semanasForaDaLista.add(k)
  }

  // As ativas de todos os grupos, para a regra da única conta de um projeto separado
  const ativasTodas = new Set(e.contas.filter((c) => !estadoDe(c)).map((c) => c.id))
  const unidadesLigadas = [...regras.marcasDe.entries()].filter(([u]) => regras.ligada(u))
  const marcadasAtivas = (u: string, sem: Set<string>) =>
    [...(regras.marcasDe.get(u) ?? [])].filter((id) => ativasTodas.has(id) && !sem.has(id)).length
  const podeSair = (id: string, sem: Set<string>) =>
    unidadesLigadas.every(([u, contas]) => !contas.has(id) || marcadasAtivas(u, sem) >= 2)

  const chaves = new Map<string, ContaConselho[]>()
  for (const c of e.contas) {
    const k = `${c.plano ?? ""}\u0000${c.nivel ?? ""}`
    chaves.set(k, [...(chaves.get(k) ?? []), c])
  }
  const gruposComAtivas = [...chaves.values()].filter((l) => l.some((c) => !estadoDe(c))).length

  const grupos: GrupoConselho[] = []
  for (const contas of chaves.values()) {
    const ativas = contas.filter((c) => !estadoDe(c)).map((c) => c.id)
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
    }))
    const demandaGeral = janelas.map(() => 0)
    const comLeitura = janelas.map(() => false)
    const irregularEm = new Set<number>()
    const porConta = new Map<string, number[]>()
    let irregulares = 0
    let primeiraLeitura = Infinity

    for (const conta of contas) {
      const teto = conta.tetoSemana && conta.tetoSemana > 0 ? conta.tetoSemana : 100
      const geral = !regras.soDeSeparadas(conta.id)
      const semanasDaConta = janelas.map(() => 0)
      const temCiclo = janelas.map(() => false)
      for (const c of ciclos.get(conta.id) ?? []) {
        primeiraLeitura = Math.min(primeiraLeitura, c.inicio)
        if (c.aberto) continue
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
        if (c.horasNoLimite > 0) semanas[k].noLimite = true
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
      precisa: null,
      sobram: [],
      sobraBloqueada: null,
      comprar: null,
      comprarPor: [],
    }
    grupos.push(g)

    if (!ativas.length && !validas.length) {
      g.situacao = "parado"
      continue
    }
    if (validas.length < SEMANAS_MIN) {
      const dias = Number.isFinite(primeiraLeitura) ? Math.floor((agora - primeiraLeitura) / DIA) : 0
      if (dias < DIAS_LEITURA) {
        g.situacao = "pouca_leitura"
        g.faltamDias = Math.max(1, DIAS_LEITURA - dias)
      } else g.situacao = "irregular"
      continue
    }

    const maior = validas.reduce((a, s) => (s.demanda > a.demanda ? s : a))
    g.maisCheia = maior.demanda
    g.mediana = mediana(validas.map((s) => s.demanda))
    g.peloMenos = validas.some((s) => s.demanda === maior.demanda && s.noLimite)
    g.precisa = precisaPara(maior.demanda)

    if (maior.demanda > CHEIA_COMPRAR * ativas.length) g.comprarPor.push("cheia")
    if (diasFalta.size >= DIAS_FALTA_COMPRAR && gruposComAtivas === 1 && ativas.length) g.comprarPor.unshift("falta")
    if (g.comprarPor.length) {
      g.comprar = Math.max(1, g.precisa - ativas.length)
      continue
    }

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
    const saem = new Set<string>()
    for (const id of candidatas) {
      if (saem.size >= quantas) break
      if (!podeSair(id, saem)) continue
      saem.add(id)
      g.sobram.push(id)
    }
  }

  grupos.sort((a, b) => b.ativas.length - a.ativas.length || `${a.plano}${a.nivel}`.localeCompare(`${b.plano}${b.nivel}`))
  return {
    grupos,
    faltas: { dias: diasFalta.size, horas: horasFalta },
    faltaSemGrupo: diasFalta.size > 0 && gruposComAtivas > 1,
  }
}
