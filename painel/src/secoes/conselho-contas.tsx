// 0.23.1 (item 8): o cartão do conselheiro de contas, na tela Contas. A nuvem separa as semanas de cada conta
// (painel_conselho_contas, migração 0053) e lib/conselho decide o conselho (testado sozinho); aqui ficam a leitura, os
// estados (lendo, erro, nuvem antiga) e os textos. Só lê: nada aqui muda o que o Reveza decide. Componentes do shadcn/ui
// que a tela já usa (Card, Badge, Button, Skeleton); o repositório é público, então nada do React Bits Pro entra aqui.

import * as React from "react"
import { CloudUploadIcon, LightbulbIcon, TriangleAlertIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useDados, useEstado } from "@/dados/contexto"
import { provedorDaConta } from "@/dados/derivados"
import { ErroPainel } from "@/dados/fonte"
import type { Conta, DadosEmpresas, Idioma } from "@/dados/tipos"
import { useT } from "@/i18n"
import { montarConselho, type GrupoConselho, type RespostaConselho } from "@/lib/conselho"
import { fusoDaPessoa, nomeConta } from "@/lib/relatorio"

/**
 * Quantos dias a tela pede à nuvem: as 4 semanas do conselho, uma antes e 1 dia de folga (relógio adiantado, virada vista
 * com atraso), para o ciclo da semana mais antiga não voltar cortado como o do começo (revisão 2). A nuvem corta em 42.
 */
const DIAS_LIDOS = 36
const DIA = 86_400_000
/** Um instantâneo novo só relê a função (pesada, de semanas) passada 1 hora da última tentativa. */
const RELER_DEPOIS_MS = 3_600_000

interface LeituraConselho {
  dados: RespostaConselho | null
  erro: Error | null
  /** Quando foi pedida a leitura que está na tela (a hora que a tela mostra). */
  lidaEm: Date | null
}

/**
 * A leitura própria do conselho (revisão 1, detalhe C1): sem a janela de 5 minutos nem o idioma na chave, que a faziam
 * reler a função a cada instantâneo e a cada troca de idioma. Relê com "tentar de novo" ou no primeiro instantâneo
 * depois de 1 hora; a releitura que falha guarda o conselho anterior, com a hora dele, e só acrescenta o erro.
 * A resposta com ciclo de conta que a lista não tem (removida depois da leitura) relê na hora, uma vez por conjunto de
 * contas desconhecidas: sem isso, as semanas dela tiravam a semana de todos os grupos por até 1 hora (revisão 2, R4).
 */
function useLeituraConselho(contas: Conta[]) {
  const { fonte, atualizadoEm } = useDados()
  const [pedido, setPedido] = React.useState(0)
  const [leitura, setLeitura] = React.useState<LeituraConselho>({ dados: null, erro: null, lidaEm: null })
  const tentadaEm = React.useRef<number | null>(null)
  const relidaPor = React.useRef<string | null>(null)

  React.useEffect(() => {
    let vivo = true
    const lendoEm = new Date()
    tentadaEm.current = lendoEm.getTime()
    // o começo da janela anda com a leitura: a tela aberta por dias pede sempre as mesmas 5 semanas
    fonte
      .conselhoContas(new Date(lendoEm.getTime() - DIAS_LIDOS * DIA))
      .then((dados) => vivo && setLeitura({ dados, erro: null, lidaEm: lendoEm }))
      .catch((e) => vivo && setLeitura((l) => ({ ...l, erro: e instanceof Error ? e : new Error(String(e)) })))
    return () => {
      vivo = false
    }
  }, [fonte, pedido])

  React.useEffect(() => {
    if (tentadaEm.current !== null && Date.now() - tentadaEm.current >= RELER_DEPOIS_MS) setPedido((p) => p + 1)
  }, [atualizadoEm])

  React.useEffect(() => {
    if (!leitura.dados) return
    const conhecidas = new Set(contas.map((c) => c.id))
    const desconhecidas = [...new Set(leitura.dados.ciclos.map((c) => c.contaId))].filter((id) => !conhecidas.has(id))
    if (!desconhecidas.length) return
    const chave = desconhecidas.sort().join(",")
    if (relidaPor.current === chave) return
    relidaPor.current = chave
    setPedido((p) => p + 1)
  }, [leitura.dados, contas])

  return { ...leitura, recarregar: () => setPedido((p) => p + 1) }
}

/** A hora da leitura, no fuso de quem olha: "15/11, 12:00". */
function fmtHora(quando: Date, idioma: Idioma): string {
  return new Intl.DateTimeFormat(idioma, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(
    quando
  )
}

/** O cadastro de projetos que a tela Contas já lê: sem ele, a proteção das contas presas a um projeto seria às cegas. */
export interface CadastroConselho {
  dados: Pick<DadosEmpresas, "empresas" | "marcas"> | null
  falhou: boolean
}

type Traduzir = ReturnType<typeof useT>["t"]
type TraduzirPlural = ReturnType<typeof useT>["tn"]

/** Contas cheias com uma casa no máximo: 1 sai "1", 0,64 sai "0,6". */
function fmtCheias(valor: number, idioma: Idioma): string {
  return new Intl.NumberFormat(idioma, { maximumFractionDigits: 1 }).format(valor)
}

/** O mesmo número que o texto mostra, para o plural concordar com ele ("1 conta", "1,5 conta", "2 contas"). */
const arredondar = (valor: number) => Math.round(valor * 10) / 10

function nomeGrupo(g: GrupoConselho, t: Traduzir): string {
  if (!g.plano) return t("conselho.semPlano")
  const plano = g.plano.charAt(0).toUpperCase() + g.plano.slice(1)
  return g.nivel ? `${plano} ${g.nivel}` : plano
}

type ChaveSelo =
  | "comprar"
  | "reativar"
  | "sobra"
  | "apertado"
  | "sobraEmEspera"
  | "emDia"
  | "poucaLeitura"
  | "irregular"
  | "parado"

function seloDo(g: GrupoConselho): { chave: ChaveSelo; variante: "secondary" | "outline" | "destructive" } {
  if (g.situacao === "pouca_leitura") return { chave: "poucaLeitura", variante: "outline" }
  if (g.situacao === "irregular") return { chave: "irregular", variante: "outline" }
  if (g.situacao === "parado") return { chave: "parado", variante: "outline" }
  if (g.comprar !== null) return { chave: g.comprar > 0 ? "comprar" : "reativar", variante: "destructive" }
  if (g.sobram.length) return { chave: "sobra", variante: "secondary" }
  if (g.apertado) return { chave: "apertado", variante: "outline" }
  // "pode haver conta sobrando, mas..." nunca ao lado de "Em dia"
  if (g.sobraBloqueada) return { chave: "sobraEmEspera", variante: "outline" }
  return { chave: "emDia", variante: "secondary" }
}

export function ConselhoContas({ cadastro, aoRepetir }: { cadastro: CadastroConselho; aoRepetir?: () => void }) {
  const { t, tn, idioma } = useT()
  const estado = useEstado()
  const leitura = useLeituraConselho(estado.contas)

  // a nuvem antiga só conta sem conselho na tela: com ele, a releitura que falhou é só uma falha passageira
  const resposta = leitura.dados
  const nuvemAntiga = !resposta && leitura.erro instanceof ErroPainel && leitura.erro.codigo === "indisponivel"
  const falhouUso = !resposta && leitura.erro !== null && !nuvemAntiga
  const falhou = falhouUso || (!nuvemAntiga && cadastro.falhou)
  const desatualizado = resposta !== null && leitura.erro !== null
  const dados = cadastro.dados

  const conselho = React.useMemo(() => {
    if (!resposta || !dados) return null
    return montarConselho({
      resposta,
      // 0.25.0: o conselho é por plano do Claude, e a nuvem só devolve as semanas das contas do Claude (0059); a conta do
      // agy (sem plano nem nível) virava um grupo "Plano não informado" com "pouca leitura" e somava nos grupos do Claude
      contas: estado.contas.filter((c) => provedorDaConta(c) === "claude"),
      dados,
      // o "agora" da nuvem, o mesmo relógio das semanas que ela separou
      agora: new Date(resposta.agora),
      fuso: fusoDaPessoa(),
    })
  }, [resposta, dados, estado.contas])

  const repetir = () => {
    if (leitura.erro) leitura.recarregar()
    if (cadastro.falhou) aoRepetir?.()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <LightbulbIcon className="size-4 text-muted-foreground" aria-hidden />
          {t("conselho.titulo")}
        </CardTitle>
        <CardDescription>{t("conselho.descricao")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {nuvemAntiga ? (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <CloudUploadIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{t("conselho.nuvemAntiga")}</span>
          </p>
        ) : falhou ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <div className="flex flex-col gap-1 text-destructive">
              {/* cada leitura que faltou com o seu texto (revisão 1, detalhe C2) */}
              {falhouUso ? <span>{t("conselho.erro")}</span> : null}
              {cadastro.falhou ? <span>{t("conselho.erroCadastro")}</span> : null}
            </div>
            <Button variant="outline" size="sm" onClick={repetir}>
              {t("conselho.tentar")}
            </Button>
          </div>
        ) : !conselho ? (
          <div className="flex flex-col gap-2" aria-label={t("conselho.carregando")}>
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ) : (
          <>
            {desatualizado && leitura.lidaEm ? (
              <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                <TriangleAlertIcon className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                <span className="flex-1">{t("conselho.desatualizado", { hora: fmtHora(leitura.lidaEm, idioma) })}</span>
                <Button variant="outline" size="sm" onClick={repetir}>
                  {t("conselho.tentar")}
                </Button>
              </div>
            ) : null}
            {conselho.faltaSemGrupo ? (
              <p className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                <span>{tn("conselho.faltaSemGrupo", conselho.faltas.dias)}</span>
              </p>
            ) : null}
            {conselho.grupos.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("conselho.semContas")}</p>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {conselho.grupos.map((g) => (
                  <Grupo
                    key={`${g.plano ?? ""}-${g.nivel ?? ""}`}
                    g={g}
                    diasFalta={conselho.faltas.dias}
                    t={t}
                    tn={tn}
                    idioma={idioma}
                    nome={(id) => nomeConta(id, estado.contas)}
                  />
                ))}
              </div>
            )}
            {!desatualizado && leitura.lidaEm ? (
              <p className="text-xs text-muted-foreground">
                {t("conselho.lidaEm", { hora: fmtHora(leitura.lidaEm, idioma) })}
              </p>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}

function Grupo({
  g,
  diasFalta,
  t,
  tn,
  idioma,
  nome,
}: {
  g: GrupoConselho
  diasFalta: number
  t: Traduzir
  tn: TraduzirPlural
  idioma: Idioma
  nome: (id: string) => string
}) {
  const selo = seloDo(g)
  const lista = (ids: string[]) => ids.map(nome).join(", ")
  const cheias = (v: number) => fmtCheias(arredondar(v), idioma)
  const linhas: React.ReactNode[] = []
  const linha = (chave: string, texto: string, destaque = false) =>
    linhas.push(
      <p key={chave} className={destaque ? "font-medium" : "text-muted-foreground"}>
        {texto}
      </p>
    )

  if (g.situacao === "pouca_leitura") linha("situacao", tn("conselho.poucaLeitura", g.faltamDias ?? 1))
  else if (g.situacao === "irregular") linha("situacao", t("conselho.irregularGrupo"))
  else if (g.situacao === "parado") linha("situacao", t("conselho.parado"))
  else if (g.maisCheia !== null && g.precisa !== null) {
    linha(
      "cheia",
      tn(g.peloMenos ? "conselho.cheiaPeloMenos" : "conselho.cheia", arredondar(g.maisCheia), {
        n: cheias(g.maisCheia),
        mediana: cheias(g.mediana ?? 0),
      })
    )
    // Por que o uso é "pelo menos"
    if (g.peloMenosPor.includes("limite")) linha("pm-limite", t("conselho.peloMenosLimite"))
    if (g.peloMenosPor.includes("remocao")) linha("pm-remocao", t("conselho.peloMenosRemocao"))
    // a reserva conta como capacidade: o Reveza já a usa sozinho quando falta outra (revisão 2, R1)
    const reservas = g.reservas.length ? ` ${tn("conselho.reservas", g.reservas.length)}` : ""
    linha("precisa", `${tn("conselho.precisa", g.precisa)} ${tn("conselho.ativas", g.ativas.length)}${reservas}`)
    if (g.comprar !== null) {
      // Antes de comprar, as contas à parte que podem voltar; comprar 0 quer dizer que reativar basta
      if (g.reativar > 0) linha("reativar", tn("conselho.reativar", g.reativar), true)
      if (g.comprar > 0)
        linha("comprar", tn(g.peloMenos ? "conselho.comprarPeloMenos" : "conselho.comprar", g.comprar), true)
      for (const motivo of g.comprarPor)
        linha(`por-${motivo}`, motivo === "falta" ? tn("conselho.porFalta", diasFalta) : t("conselho.porCheia"))
    } else if (g.sobram.length) linha("sobram", t("conselho.sobram", { contas: lista(g.sobram) }), true)
    else if (g.apertado) {
      if (g.reativar > 0) linha("reativar", tn("conselho.reativarFolga", g.reativar), true)
      // com falta de conta que ainda não basta para comprar, o texto não diz que não faltou (revisão 2)
      linha("apertado", t(diasFalta > 0 ? "conselho.apertadoComFalta" : "conselho.apertado"))
    } else if (g.sobraBloqueada === "falta_recente") linha("bloqueio", t("conselho.bloqueio.faltaRecente"))
    else if (g.sobraBloqueada === "remocao_recente") linha("bloqueio", t("conselho.bloqueio.remocaoRecente"))
    else if (g.sobraBloqueada === "semanas_fora") linha("bloqueio", t("conselho.bloqueio.semanasFora"))
    else linha("emDia", t("conselho.emDia"))
  }

  if (g.situacao !== "parado" && g.semanas.some((s) => s.valida)) {
    const semanas = [...g.semanas]
      .reverse()
      .map((s) => (s.valida ? cheias(s.demanda) : t("conselho.semanaFora")))
      .join(" · ")
    linha("semanas", t("conselho.semanas", { lista: semanas }))
  }
  if (g.irregulares > 0) linha("irregulares", tn("conselho.irregulares", g.irregulares))
  if (g.semLeitura.length) linha("semLeitura", t("conselho.semLeitura", { contas: lista(g.semLeitura) }))
  if (g.protegidas.length) linha("protegidas", t("conselho.protegidas", { contas: lista(g.protegidas) }))
  if (g.aParte.length)
    linha(
      "aParte",
      t("conselho.aParte", {
        contas: g.aParte.map((a) => `${nome(a.contaId)} (${t(`conselho.estado.${a.estado}`)})`).join(", "),
      })
    )

  return (
    <section className="flex flex-col gap-2 rounded-lg border p-4 text-sm" aria-label={nomeGrupo(g, t)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{nomeGrupo(g, t)}</h3>
        <Badge variant={selo.variante}>{t(`conselho.selo.${selo.chave}`)}</Badge>
      </div>
      {linhas}
    </section>
  )
}
