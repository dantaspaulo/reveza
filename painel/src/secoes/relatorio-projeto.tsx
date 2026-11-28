// 0.23.0 (itens 6 e 14): a janela do relatório do mês por projeto, aberta na tela de Uso. As contas são de
// lib/relatorio (testadas sozinhas); aqui ficam a leitura, os controles, a planilha e a impressão. Só lê: nada aqui muda
// o que o Reveza decide. Componentes do shadcn/ui (Dialog, Button, Input); os dois seletores são os nativos do
// navegador, que funcionam no teclado, no celular e sem simular o ponteiro nos testes.

import * as React from "react"
import { DownloadIcon, FileTextIcon, PrinterIcon, ShieldAlertIcon, ShieldCheckIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useConsulta, useEstado } from "@/dados/contexto"
import type { DadosEmpresas, RegistroAuditoria } from "@/dados/tipos"
import { useT } from "@/i18n"
import { baixarArquivo, paraCsv } from "@/lib/csv"
import { SEM_DONO, nomeUnidade, ordenarUnidades } from "@/lib/empresas"
import { fmtDia, fmtHora, fmtNumero, fmtPct, fmtTokens, fmtUsd } from "@/lib/formato"
import {
  intervaloDoMes,
  lerValorMensal,
  linhasCsvRelatorio,
  mesesRecentes,
  montarRelatorio,
  nomeConta,
  type HistoricoCadastro,
  type LinhaRelatorio,
  type ProvaSeparacao,
} from "@/lib/relatorio"

/** Quantas linhas da auditoria a tela lê (as mais novas primeiro); abaixo disso a leitura chegou ao fim. */
const LIMITE_AUDITORIA = 1000
const PASTAS_NO_RELATORIO = 8
/** O valor mensal fica só neste navegador. */
const CHAVE_VALOR = "reveza.relatorio.valor"
const TODOS = ""

function lerGuardado(): string {
  try {
    return localStorage.getItem(CHAVE_VALOR) ?? ""
  } catch {
    return ""
  }
}

function guardar(texto: string) {
  try {
    if (texto) localStorage.setItem(CHAVE_VALOR, texto)
    else localStorage.removeItem(CHAVE_VALOR)
  } catch {
    // navegador sem armazenamento: o valor vale só enquanto a janela está aberta
  }
}

/** A auditoria lida, com a marca de que chegou até o começo do mês (o limite de linhas não cortou o que importa). */
export function historicoLido(registros: RegistroAuditoria[], de: Date, limite = LIMITE_AUDITORIA): HistoricoCadastro {
  const maisVelho = registros.reduce((m, r) => Math.min(m, Date.parse(r.em)), Infinity)
  return { registros, completo: registros.length < limite || maisVelho < de.getTime() }
}

/** O botão "Relatório do mês" e a janela. Sem projeto cadastrado, a tela de Uso nem mostra esta parte. */
export function RelatorioDoMes({ dados }: { dados: DadosEmpresas }) {
  const { t } = useT()
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <FileTextIcon />
          {t("relatorio.abrir")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader className="print:hidden">
          <DialogTitle>{t("relatorio.titulo")}</DialogTitle>
          <DialogDescription>{t("relatorio.descricao")}</DialogDescription>
        </DialogHeader>
        <Conteudo dados={dados} />
      </DialogContent>
    </Dialog>
  )
}

/** Monta só com a janela aberta: o "agora" é o da abertura, para a leitura não se refazer a cada minuto. */
function Conteudo({ dados }: { dados: DadosEmpresas }) {
  const { t, idioma } = useT()
  const estado = useEstado()
  const [agora] = React.useState(() => new Date())
  const meses = React.useMemo(() => mesesRecentes(agora, 12), [agora])
  const [mes, setMes] = React.useState(meses[0])
  const [projeto, setProjeto] = React.useState(TODOS)
  const [valorTexto, setValorTexto] = React.useState(lerGuardado)
  const intervalo = React.useMemo(() => intervaloDoMes(mes, agora), [mes, agora])
  const admin = estado.eu.papel === "admin"

  const de = intervalo?.de ?? agora
  const ate = intervalo?.ate ?? agora
  const uso = useConsulta((f) => f.uso({ de, ate }), [de, ate])
  const sessoes = useConsulta((f) => f.sessoes({ de, ate }), [de, ate])
  // a auditoria é só para administrador (no banco também): quem não é nem pede, e a prova sai sem o selo
  const auditoria = useConsulta(
    (f) => (admin ? f.auditoria(LIMITE_AUDITORIA) : Promise.resolve(null)),
    [admin, de]
  )

  const valor = React.useMemo(() => lerValorMensal(valorTexto), [valorTexto])
  const empresas = React.useMemo(() => ordenarUnidades(dados.empresas), [dados])
  const deCima = React.useMemo(() => empresas.filter((e) => !e.pai), [empresas])
  const nomeProjeto = React.useCallback(
    (id: string) => {
      if (id === SEM_DONO) return t("relatorio.semProjeto")
      const e = empresas.find((x) => x.id === id)
      return e ? nomeUnidade(e, empresas) : id
    },
    [empresas, t]
  )
  const daConta = React.useCallback(
    (id: string | null) => (id ? nomeConta(id, estado.contas) : t("relatorio.semConta")),
    [estado.contas, t]
  )

  const lendo = uso.carregando || sessoes.carregando || auditoria.carregando
  const falhou = !!(uso.erro || sessoes.erro)
  const relatorio = React.useMemo(() => {
    if (!intervalo || lendo || falhou || !uso.dados || !sessoes.dados) return null
    // auditoria que falhou vale como sem acesso: a prova sai sem o selo, nunca com ele
    const historico = admin && auditoria.dados && !auditoria.erro ? historicoLido(auditoria.dados, intervalo.de) : null
    return montarRelatorio({
      uso: uso.dados,
      sessoes: sessoes.dados,
      dados,
      intervalo,
      valorMensal: valor.valor,
      historico,
      projeto: projeto || undefined,
    })
  }, [intervalo, lendo, falhou, uso.dados, sessoes.dados, auditoria.dados, auditoria.erro, admin, dados, valor.valor, projeto])

  const nomeMes = (m: string) =>
    new Date(`${m}-15T12:00:00`).toLocaleDateString(idioma, { month: "long", year: "numeric" })

  function baixar() {
    if (!relatorio) return
    const linhas = linhasCsvRelatorio(relatorio, nomeProjeto, (id) => (id ? nomeConta(id, estado.contas) : ""))
    baixarArquivo(t("relatorio.csv.nome", { mes }), paraCsv(t("relatorio.csv.colunas").split(","), linhas))
    toast.success(t("relatorio.csv.pronto", { n: linhas.length }))
  }

  function tentarDeNovo() {
    uso.recarregar()
    sessoes.recarregar()
    auditoria.recarregar()
  }

  const semUso = relatorio && relatorio.total.usd === 0 && relatorio.total.tokens === 0
  const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">{t("relatorio.mes")}</span>
            <select
              name="mes"
              value={mes}
              onChange={(e) => setMes(e.target.value)}
              className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm capitalize outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {meses.map((m) => (
                <option key={m} value={m}>
                  {nomeMes(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">{t("relatorio.projeto")}</span>
            <select
              name="projeto"
              value={projeto}
              onChange={(e) => setProjeto(e.target.value)}
              className="h-8 max-w-64 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value={TODOS}>{t("relatorio.todos")}</option>
              {deCima.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-56 flex-1 flex-col gap-1 text-sm">
            <span className="text-muted-foreground">{t("relatorio.valor")}</span>
            <Input
              name="valor"
              inputMode="decimal"
              value={valorTexto}
              aria-invalid={valor.erro ? true : undefined}
              onChange={(e) => {
                setValorTexto(e.target.value)
                guardar(e.target.value)
              }}
              placeholder="0,00"
              className="h-8"
            />
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          {valor.erro === "negativo"
            ? t("relatorio.valorNegativo")
            : valor.erro === "invalido"
              ? t("relatorio.valorInvalido")
              : t("relatorio.valorDica")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={baixar} disabled={!relatorio}>
            <DownloadIcon />
            {t("relatorio.baixar")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()} disabled={!relatorio}>
            <PrinterIcon />
            {t("relatorio.imprimir")}
          </Button>
        </div>
      </div>

      {falhou ? (
        <div role="alert" className="flex flex-col items-start gap-2 rounded-lg border p-3 text-sm">
          <span>{t("relatorio.erro")}</span>
          <Button variant="outline" size="sm" onClick={tentarDeNovo}>
            {t("relatorio.tentar")}
          </Button>
        </div>
      ) : !relatorio ? (
        <div className="flex flex-col gap-3" aria-label={t("relatorio.carregando")}>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <div className="relatorio-impressao flex flex-col gap-5">
          <header className="flex flex-col gap-1">
            <h3 className="text-base font-semibold first-letter:uppercase">
              {t("relatorio.cabecalho", {
                projeto: projeto ? nomeProjeto(projeto) : t("relatorio.todos"),
                mes: nomeMes(relatorio.intervalo.mes),
              })}
            </h3>
            <p className="text-xs text-muted-foreground">
              {relatorio.intervalo.emAndamento ? t("relatorio.emAndamento") : t("relatorio.fechado")}
              {" · "}
              {t("relatorio.fuso", { fuso })}
            </p>
            {semUso ? <p className="text-sm">{t("relatorio.semUso")}</p> : null}
          </header>

          {!projeto ? (
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">{t("relatorio.total")}</span>
                <span className="text-2xl font-semibold tabular-nums">{fmtUsd(relatorio.total.usd, idioma)}</span>
              </div>
              {relatorio.valorMensal !== null ? (
                <span className="text-sm tabular-nums">
                  {t("relatorio.rateioTotal", { valor: fmtNumero(relatorio.valorMensal, idioma, 2) })}
                </span>
              ) : null}
              <span className="w-full text-xs text-muted-foreground">{t("relatorio.totalDica")}</span>
            </div>
          ) : null}

          {relatorio.linhas.map((l) => (
            <Projeto key={l.id} l={l} nome={nomeProjeto(l.id)} daConta={daConta} />
          ))}
        </div>
      )}
    </div>
  )
}

function Projeto({
  l,
  nome,
  daConta,
}: {
  l: LinhaRelatorio
  nome: string
  daConta: (id: string | null) => string
}) {
  const { t, tn, idioma } = useT()
  const numeros: [string, string][] = [
    [t("relatorio.col.custo"), fmtUsd(l.usd, idioma)],
    [t("relatorio.col.parte"), fmtPct(l.parte * 100, idioma, 1)],
    ...(l.rateio !== null ? [[t("relatorio.col.rateio"), fmtNumero(l.rateio, idioma, 2)] as [string, string]] : []),
    [t("relatorio.col.tokens"), fmtTokens(l.tokens, idioma)],
    [t("relatorio.col.respostas"), fmtNumero(l.respostas, idioma)],
    [t("relatorio.col.sessoes"), fmtNumero(l.sessoes, idioma)],
    [t("relatorio.col.agentes"), fmtNumero(l.agentes, idioma)],
    [t("relatorio.col.computadores"), fmtNumero(l.computadores, idioma)],
  ]
  return (
    <section className="flex break-inside-avoid flex-col gap-3 rounded-lg border p-3">
      <h4 className="flex items-baseline gap-2 text-sm font-medium">
        <span className="min-w-0 truncate">{nome}</span>
        <span className="ml-auto font-mono tabular-nums">{fmtUsd(l.usd, idioma)}</span>
      </h4>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">
        {numeros.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex min-w-0 flex-col">
            <dt className="truncate text-xs text-muted-foreground">{rotulo}</dt>
            <dd className="tabular-nums">{valor}</dd>
          </div>
        ))}
      </dl>
      {l.contas.length || l.pastas.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Lista
            titulo={t("relatorio.contas")}
            itens={l.contas.map((c) => ({ chave: c.contaId ?? "sem", texto: daConta(c.contaId), usd: c.usd }))}
          />
          <Lista
            titulo={t("relatorio.pastas")}
            itens={l.pastas.slice(0, PASTAS_NO_RELATORIO).map((p) => ({ chave: `${p.pasta}\u0000${p.projeto}`, texto: p.pasta || p.projeto, usd: p.usd }))}
            mais={l.pastas.length > PASTAS_NO_RELATORIO ? tn("relatorio.maisPastas", l.pastas.length - PASTAS_NO_RELATORIO) : null}
          />
        </div>
      ) : null}
      {l.prova ? <Prova p={l.prova} daConta={daConta} /> : null}
    </section>
  )
}

function Lista({ titulo, itens, mais }: { titulo: string; itens: { chave: string; texto: string; usd: number }[]; mais?: string | null }) {
  const { idioma } = useT()
  if (itens.length === 0) return null
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs text-muted-foreground">{titulo}</span>
      <ul className="flex flex-col gap-1 text-sm">
        {itens.map((i) => (
          <li key={i.chave} className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate font-mono text-xs" title={i.texto}>
              {i.texto}
            </span>
            <span className="shrink-0 font-mono text-xs tabular-nums">{fmtUsd(i.usd, idioma)}</span>
          </li>
        ))}
        {mais ? <li className="text-xs text-muted-foreground">{mais}</li> : null}
      </ul>
    </div>
  )
}

function Prova({ p, daConta }: { p: ProvaSeparacao; daConta: (id: string | null) => string }) {
  const { t, tn, idioma } = useT()
  const quando = (iso: string) => `${fmtDia(iso, idioma)} ${fmtHora(iso, idioma)}`
  const Icone = p.selo ? ShieldCheckIcon : ShieldAlertIcon
  return (
    <div className="flex flex-col gap-2 rounded-md bg-muted/50 p-3 text-sm">
      <span className="flex items-center gap-2 font-medium">
        <Icone className="size-4" aria-hidden />
        {t("relatorio.prova.titulo")}
      </span>
      <p className={p.selo ? "font-medium" : ""}>{p.selo ? t("relatorio.prova.selo") : t("relatorio.prova.semSelo")}</p>
      {p.historico === "sem_acesso" ? <p className="text-xs">{t("relatorio.prova.semAcesso")}</p> : null}
      {p.historico === "incompleto" ? <p className="text-xs">{t("relatorio.prova.incompleto")}</p> : null}
      {p.mudancas.length ? (
        <p className="text-xs">
          {tn("relatorio.prova.mudancas", p.mudancas.length, {
            quando: p.mudancas.map((m) => quando(m.em)).join(", "),
          })}
        </p>
      ) : null}
      <ul className="flex flex-col gap-1">
        {p.contas.map((c) => (
          <li key={`${c.contaId ?? ""}:${c.etiqueta}`} className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="min-w-0 truncate font-mono text-xs">{daConta(c.contaId)}</span>
            <span className={c.etiqueta === "fora" || c.etiqueta === "sem_conta" ? "text-xs font-medium" : "text-xs text-muted-foreground"}>
              {t(`relatorio.prova.etiqueta.${c.etiqueta}`)}
            </span>
            <span className="font-mono text-xs tabular-nums">{fmtUsd(c.usd, idioma)}</span>
            <span className="w-full text-xs text-muted-foreground">
              {tn("relatorio.prova.horas", c.horas, { de: quando(c.primeira), ate: quando(c.ultima) })}
            </span>
          </li>
        ))}
      </ul>
      {p.usdSemSeparar > 0 ? (
        <p className="text-xs text-muted-foreground">{t("relatorio.prova.semSeparar", { valor: fmtUsd(p.usdSemSeparar, idioma) })}</p>
      ) : null}
      {p.usoDeFora.linhas > 0 ? (
        <p className="text-xs">{tn("relatorio.prova.usoDeFora", p.usoDeFora.linhas, { valor: fmtUsd(p.usoDeFora.usd, idioma) })}</p>
      ) : null}
      <p className="text-xs text-muted-foreground">{t("relatorio.prova.origem")}</p>
    </div>
  )
}
