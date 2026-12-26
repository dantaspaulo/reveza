// Uma linha da linha do tempo. O texto sai de evento.dados ({de, para, computador, conta, motivo, pct}), nunca do
// campo "texto" do banco: assim a linha fica no idioma de quem vê e com os nomes atuais de contas e computadores.

import {
  ArrowLeftRightIcon,
  BellRingIcon,
  CirclePlayIcon,
  InfoIcon,
  Link2Icon,
  OctagonMinusIcon,
  TriangleAlertIcon,
  XCircleIcon,
} from "lucide-react"

import type { Evento, Instantaneo, TipoEvento } from "@/dados/tipos"
import { useT } from "@/i18n"
import { fmtDataHora, fmtDiaMesHora, fmtPct, fmtRelativo } from "@/lib/formato"
import { cn } from "@/lib/utils"

type T = ReturnType<typeof useT>

const ICONES: Record<TipoEvento, typeof InfoIcon> = {
  troca: ArrowLeftRightIcon,
  aviso: TriangleAlertIcon,
  limite: OctagonMinusIcon,
  retomada: CirclePlayIcon,
  conexao: Link2Icon,
  erro: XCircleIcon,
  info: InfoIcon,
  alerta: BellRingIcon,
}

const TONS: Partial<Record<TipoEvento, string>> = {
  aviso: "bg-atencao-fundo text-atencao",
  limite: "bg-erro-fundo text-erro",
  erro: "bg-erro-fundo text-erro",
  alerta: "bg-atencao-fundo text-atencao",
  troca: "bg-muted text-foreground",
}

/** Motivo de uma troca: os textos que o banco grava viram texto do idioma da tela; o resto aparece como veio. */
export function traduzirMotivo(motivo: string | null | undefined, { t }: Pick<T, "t">): string | null {
  if (!motivo) return null
  const m = motivo.trim()
  const chegou = /^chegou a (\d+(?:[.,]\d+)?)%$/.exec(m)
  if (m === "chegou a 100%") return t("motivo.cemPorCento")
  if (chegou) return t("motivo.chegouA", { pct: `${chegou[1]}%` })
  const mapa: Record<string, Parameters<T["t"]>[0]> = {
    "a sessão bateu o limite": "motivo.sessaoLimite",
    "rodízio do dia": "motivo.rodizio",
    "pedido pelo painel": "motivo.manual",
    "pedido pela API": "motivo.api",
    "computador sem conta": "motivo.semConta",
    "conta que já estava no computador": "motivo.jaEstava",
    "conta preferida deste computador": "motivo.preferida",
    "devolvendo a conta preferida de outro computador": "motivo.devolvendo",
    "a conta em uso foi pausada": "motivo.pausada",
    "a conta em uso precisa entrar de novo": "motivo.semLogin",
    "a conta em uso foi removida": "motivo.removida",
    // 0.26.0: a decisão (passe e trilha) e a sombra
    "a conta em uso passou do limite da semana dela": "motivo.regraTeto",
    "a conta em uso está fora da agenda dela": "motivo.regraAgenda",
    "a conta passou do limite da semana dela": "motivo.regraTeto",
    "a conta está fora da agenda dela": "motivo.regraAgenda",
    "parado: cedeu a conta a um computador no limite": "motivo.cedeu",
    "recebeu a conta de um computador parado": "motivo.recebeu",
    // 0.32.0: o computador fora do ar que cede a conta com folga
    "fora do ar: cedeu a conta a um computador no limite": "motivo.cedeuFora",
    "recebeu a conta de um computador fora do ar": "motivo.recebeuFora",
    limite: "motivo.limite",
    limiar: "motivo.limiar",
    rodizio: "motivo.rodizio",
    manual: "motivo.manual",
  }
  // Object.hasOwn: o motivo vem do banco, e "constructor" ou "__proto__" não podem virar chave de tradução
  return Object.hasOwn(mapa, m) ? t(mapa[m]!) : m
}

export function textoEvento(e: Evento, estado: Pick<Instantaneo, "contas" | "computadores">, i: T) {
  const { t, tx, idioma } = i
  const d = e.dados ?? {}
  const canal = (c: unknown) => {
    const chave = `alertas.canais.${String(c ?? "")}`
    return tx(chave) === chave ? String(c ?? "") : tx(chave)
  }
  const conta = (id: unknown) =>
    id ? (estado.contas.find((c) => c.id === id)?.email ?? String(id).slice(0, 8)) : t("evento.nenhuma")
  const pc = (id: unknown) =>
    id ? (estado.computadores.find((c) => c.id === id)?.nome ?? String(id).slice(0, 8)) : t("evento.alguem")
  const vars = { computador: pc(d.computador), conta: conta(d.conta), de: conta(d.de), para: conta(d.para) }
  // a conta que já saiu do Reveza não está mais na lista: o evento traz o e-mail (0.13.0)
  const contaOuEmail = typeof d.email === "string" && d.email ? d.email : vars.conta
  // nos eventos de atualização, de e para são versões (X.Y.Z), não contas
  const versao = (v: unknown) => (typeof v === "string" && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v : "?")
  // a nuvem e o painel (0.3.0): a nuvem atualizada, funções e painel publicados, a atualização completa ligada ou não
  if (d.atualizacao_nuvem === "concluida") return { titulo: t("evento.nuvemAtualizada", { para: versao(d.para) }), detalhe: null }
  if (d.publicacao === "concluida") return { titulo: t("evento.publicacaoConcluida", { para: versao(d.para), computador: vars.computador }), detalhe: null }
  if (d.atualizacao_completa === "ligada" || d.atualizacao_completa === "desligada") {
    return { titulo: t(d.atualizacao_completa === "ligada" ? "evento.completaLigada" : "evento.completaDesligada", { computador: vars.computador }), detalhe: null }
  }
  // a etapa da atualização (0.24.0): a versão nova chegou primeiro num computador; rodou o tempo e os outros seguem
  if (d.etapa === "observando" || d.etapa === "aprovada") {
    const minutos = typeof d.minutos === "number" && Number.isFinite(d.minutos) ? d.minutos : "?"
    const chave = d.etapa === "observando" ? "evento.etapaComecou" : "evento.etapaAprovada"
    return { titulo: t(chave, { para: versao(d.para), computador: vars.computador, minutos }), detalhe: null }
  }
  // o primeiro parado há mais de 6 h cedeu o lugar ao próximo que pedir a vez (revisão da 0.24.0)
  if (d.etapa === "cedida") {
    return { titulo: t("evento.etapaCedida", { para: versao(d.para), computador: vars.computador }), detalhe: null }
  }
  // o primeiro que quase não fica ligado segura os outros há mais de 48 h: quanto ficou e como não esperar (revisão 2)
  if (d.etapa === "demorada") {
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : "?")
    return {
      titulo: t("evento.etapaDemorada", { para: versao(d.para), computador: vars.computador, presente: num(d.presente), minutos: num(d.minutos) }),
      detalhe: null,
    }
  }
  if (typeof d.atualizacao === "string" && ["pedida", "concluida", "falhou", "precisa_nuvem"].includes(d.atualizacao)) {
    const v = { computador: vars.computador, de: versao(d.de), para: versao(d.para) }
    const chave =
      d.atualizacao === "pedida"
        ? "evento.atualizacaoPedida"
        : d.atualizacao === "concluida"
          ? "evento.atualizacaoConcluida"
          : d.atualizacao === "precisa_nuvem"
            ? "evento.atualizacaoPrecisaNuvem"
            : "evento.atualizacaoFalhou"
    const motivo = d.atualizacao === "falhou" && typeof d.motivo === "string" ? d.motivo.slice(0, 200) : null
    const sozinho = d.sozinho === true ? t(d.modo === "assim_que_sair" ? "evento.atualizacaoAssimQueSair" : "evento.atualizacaoSozinho") : null
    return { titulo: t(chave, v), detalhe: motivo ?? sozinho }
  }
  // computador novo (0.2.0): o pedido, a entrega da chave e a recusa vêm da nuvem com os dados de cada um
  if (d.ligacao === "pedido") return { titulo: t("evento.ligacaoPedido"), detalhe: null }
  if (d.ligacao === "entregue") return { titulo: t("evento.ligacaoEntregue", { por: pc(d.por) }), detalhe: null }
  if (d.ligacao === "recusado") {
    const motivo = d.motivo === "dois_pedidos" || d.motivo === "codigo_errado" ? d.motivo : "recusado_na_tela"
    return { titulo: t("evento.ligacaoRecusada"), detalhe: t(`evento.ligacaoMotivo.${motivo}`, { por: pc(d.por) }) }
  }
  // 0.22.4: a espera das sessões vem sem conta nem pct (antes o aviso das críticas saía como "chegou a 0%")
  const gatilho = typeof d.gatilho === "number" && Number.isFinite(d.gatilho) ? fmtPct(d.gatilho, idioma) : "?"
  if (d.criticas === "segurando") return { titulo: t("evento.criticasSegurando", { gatilho, computador: vars.computador }), detalhe: null }
  if (d.criticas === "liberadas") return { titulo: t("evento.criticasLiberadas", { computador: vars.computador }), detalhe: null }
  if (d.prioridade === "segurando") return { titulo: t("evento.prioridadeSegurando", { gatilho, computador: vars.computador }), detalhe: null }
  if (d.prioridade === "liberadas") return { titulo: t("evento.prioridadeLiberadas", { computador: vars.computador }), detalhe: null }
  // 0.26.0: a conta em uso passou do limite da semana dela ou saiu da agenda dela e fica por não haver outra (sem pct)
  if (d.regra === "teto" || d.regra === "agenda") {
    const chave = d.regra === "teto" ? "evento.regraTetoFica" : "evento.regraAgendaFica"
    return { titulo: t(chave, { conta: vars.conta, computador: vars.computador }), detalhe: null }
  }
  if (d.prioridade_mudou === true) {
    const nome = typeof d.nome === "string" && d.nome ? d.nome.slice(0, 80) : "?"
    // o valor vem do banco: só os três da lista viram chave de tradução
    const depois = d.depois === "alta" || d.depois === "normal" || d.depois === "baixa" ? d.depois : null
    return {
      titulo: depois
        ? t("evento.prioridadeMudou", { nome, prioridade: t(`evento.prioridadeNome.${depois}`) })
        : t("evento.prioridadeSegue", { nome }),
      detalhe: null,
    }
  }
  let titulo: string
  let detalhe: string | null = null
  switch (e.tipo) {
    case "troca":
      titulo = d.de ? t("evento.troca", vars) : t("evento.trocaSemDe", vars)
      detalhe = traduzirMotivo(d.motivo as string | undefined, i)
      break
    case "aviso":
      // 0.32.0: este aviso vem sem pct
      if (d.motivo === "dormindo_sem_guarda") return { titulo: t("evento.dormindoSemGuarda", vars), detalhe: t("evento.dormindoSemGuardaDetalhe") }
      titulo = t("evento.aviso", {
        ...vars,
        pct: fmtPct(typeof d.pct === "number" ? d.pct : Number(d.pct ?? 0), idioma),
      })
      break
    case "limite":
      titulo = t("evento.limite", vars)
      break
    case "retomada":
      titulo = t("evento.retomada", vars)
      break
    case "conexao":
      titulo = d.conta ? t("evento.conexao", vars) : t("evento.conexaoComputador", vars)
      break
    case "erro": {
      titulo = d.motivo === "precisa_login" ? t("evento.erroLogin", vars) : t("evento.erro", vars)
      // o que deu errado vem no texto do computador (o título só diz onde); erro do log chega com o prefixo do agente
      const texto = typeof d.erro === "string" && d.erro ? d.erro : typeof e.texto === "string" ? e.texto.replace(/^Erro no agente: /, "") : ""
      detalhe = d.motivo === "precisa_login" || !texto.trim() ? null : texto.slice(0, 200)
      break
    }
    case "alerta":
      if (d.motivo === "atualizacao_falhou" && d.parte === "etapa") {
        titulo = t("evento.etapaFalhou", { para: versao(d.para), computador: vars.computador })
        detalhe = d.razao === "troca_falhou" ? t("evento.etapaRazaoTroca") : d.razao === "voltou" ? t("evento.etapaRazaoVoltou") : null
      } else if (d.motivo === "atualizacao_falhou") {
        titulo =
          d.parte === "nuvem"
            ? t("evento.nuvemFalhou", { para: versao(d.para) })
            : d.parte === "publicacao"
              ? t("evento.publicacaoFalhou", { para: versao(d.para), computador: vars.computador })
              : t("evento.atualizacaoSozinhoFalhou", { computador: vars.computador, para: versao(d.para) })
        detalhe = typeof d.erro === "string" && d.erro ? d.erro.slice(0, 200) : null
      } else if (d.motivo === "troca_falhou") {
        // o texto que foi pelos canais é da nuvem; aqui o painel monta o seu com as contas que ele conhece
        titulo = d.para ? t("evento.trocaFalhou", vars) : t("evento.trocaFalhouSemConta", vars)
        detalhe = d.de ? t("evento.trocaFalhouContinua", vars) : null
      } else if (d.motivo === "folga_acabando") {
        titulo = typeof d.email === "string" && d.email ? t("evento.folgaUma", { conta: d.email }) : t("evento.folgaNenhuma")
        detalhe =
          typeof d.proxima_email === "string" && d.proxima_email && typeof d.libera_em === "string"
            ? t("evento.folgaProxima", { conta: d.proxima_email, quando: fmtDataHora(d.libera_em, new Date(e.em), idioma) })
            : null
      } else if (d.motivo === "login_vence") {
        // 0.34.0: uma ou várias contas no mesmo aviso; com muitas, a nuvem manda as primeiras e o total
        const contas = (Array.isArray(d.contas) ? d.contas : []).flatMap((c: Record<string, unknown> | null) =>
          c && typeof c.email === "string" && typeof c.ate_em === "string" && Number.isFinite(Date.parse(c.ate_em)) ? [{ email: c.email, ate: c.ate_em }] : []
        )
        const n = typeof d.total === "number" && Number.isFinite(d.total) ? d.total : contas.length
        titulo = n === 1 && contas[0] ? t("evento.loginVence", { conta: contas[0].email }) : t("evento.loginVenceVarias", { n: n || "?" })
        detalhe = contas.length
          ? t("evento.loginVenceDetalhe", { contas: contas.map((c) => t("evento.loginVenceAte", { conta: c.email, ate: fmtDiaMesHora(c.ate, idioma) })).join("; ") })
          : null
      } else if (d.motivo === "uso_estranho") {
        titulo = t("evento.usoEstranho", {
          conta: typeof d.email === "string" && d.email ? d.email : vars.conta,
          pontos: typeof d.pontos === "number" && Number.isFinite(d.pontos) ? d.pontos : "?",
        })
        detalhe = t("evento.usoEstranhoDetalhe")
      } else if (d.motivo === "sem_livre") {
        titulo = t("evento.semLivre", vars)
        // 0070: a folga que existe e está reservada a um projeto (a nuvem de antes não manda os campos)
        if (typeof d.reservadas === "number" && d.reservadas > 0 && typeof d.projetos === "string" && d.projetos)
          detalhe =
            // as conversas do projeto estão neste computador, fora da conta dele: tirar a conta não é o conserto
            typeof d.fora === "string" && d.fora
              ? t("evento.semLivreFora", { projetos: d.projetos, fora: d.fora })
              : d.reservadas === 1
                ? t("evento.semLivreReservada", { projetos: d.projetos })
                : t("evento.semLivreReservadas", { n: d.reservadas, projetos: d.projetos })
      } else if (d.motivo === "fora_da_trilha") {
        titulo = t("evento.foraDaTrilha", { projeto: typeof d.projeto === "string" && d.projeto ? d.projeto : "?", computador: vars.computador })
        detalhe = t("evento.foraDaTrilhaDetalhe")
      } else if (d.motivo === "troca_pedida_saiu") {
        titulo = t("evento.trocaPedidaSaiu", vars)
        detalhe = t(d.porque === "venceu" ? "evento.trocaPedidaVenceu" : "evento.trocaPedidaRecusada")
      } else if (d.motivo === "teste") titulo = t("evento.teste", { canal: canal(d.canal) })
      else titulo = t("evento.alertaEnviado", { canal: canal(d.canal) })
      break
    default: {
      const chaves = Object.keys(d)
      if (d.motivo === "auto_ligada") titulo = t("evento.autoLigada")
      else if (d.motivo === "auto_desligada") titulo = t("evento.autoDesligada")
      else if (d.motivo === "revogado") titulo = t("evento.revogado", vars)
      else if (d.motivo === "teste_webhook") titulo = t("evento.testeWebhook")
      else if (d.motivo === "leitura") titulo = t("evento.leitura", vars)
      else if (d.saindo === true)
        titulo = t("evento.contaSaindo", { conta: contaOuEmail, minutos: typeof d.minutos === "number" ? d.minutos : 10 })
      else if (d.saindo === false || d.restaurada === true) titulo = t("evento.contaVoltou", { conta: contaOuEmail })
      else if (d.removida === true) titulo = t("evento.contaRemovida", { conta: contaOuEmail })
      else if (d.conserto === true) {
        titulo = t("evento.conserto", vars)
        const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
        detalhe = t("evento.consertoResumo", { corrigidos: n(d.corrigidos), naoDeu: n(d.nao_deu) })
      }
      else if (chaves.length === 1 && chaves[0] === "computador") titulo = t("evento.ligacao", vars)
      else titulo = d.computador ? `${t("evento.info")} · ${vars.computador}` : t("evento.info")
    }
  }
  return { titulo, detalhe }
}

export function LinhaEvento({
  evento,
  estado,
  agora,
  className,
}: {
  evento: Evento
  estado: Pick<Instantaneo, "contas" | "computadores">
  agora: Date
  className?: string
}) {
  const i = useT()
  const { titulo, detalhe } = textoEvento(evento, estado, i)
  const Icone = ICONES[evento.tipo] ?? InfoIcon
  return (
    <li className={cn("flex items-start gap-3 py-2.5", className)}>
      <span
        className={cn(
          "mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full",
          TONS[evento.tipo] ?? "bg-muted text-muted-foreground"
        )}
        aria-hidden
      >
        <Icone className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug break-words">{titulo}</p>
        <p className="text-xs text-muted-foreground">
          <time dateTime={evento.em} title={fmtDataHora(evento.em, agora, i.idioma)}>
            {fmtRelativo(evento.em, agora, i.idioma)}
          </time>
          {detalhe ? <> · {detalhe}</> : null}
        </p>
      </div>
    </li>
  )
}
