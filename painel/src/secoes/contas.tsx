// Contas: a lista (tabela do shadcn/ui no computador, cartões no celular), as regras de cada uma numa gaveta lateral
// (Sheet) e o pedido de login a um computador.

import * as React from "react"
import {
  ArrowRightLeftIcon,
  SparklesIcon,
  BanIcon,
  BrainCircuitIcon,
  CalendarClockIcon,
  FolderKanbanIcon,
  FolderPlusIcon,
  KeyRoundIcon,
  LifeBuoyIcon,
  LockIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  Settings2Icon,
  TimerIcon,
  Trash2Icon,
  TrendingUpIcon,
  Undo2Icon,
} from "lucide-react"
import { toast } from "sonner"

import { BarraFable, BarraUso, NomeConta, PontoConta, SeloEstado, SeloProvedor } from "@/components/painel/conta"
import { Confirmar } from "@/components/painel/confirmar"
import { DialogoLogin } from "@/components/painel/dialogo-login"
import { EditorAgenda, resumoFaixa, useDias } from "@/components/painel/editor-agenda"
import { AvisoPermissao, Pagina } from "@/components/painel/pagina"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Slider } from "@/components/ui/slider"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useAcao, useAgora, useConsulta, useDados, useEstado, usePermissao } from "@/dados/contexto"
import {
  computadorQueUsa,
  estadoComputador,
  podeReceberPedido,
  estadoConta,
  FORMATO_MODELO,
  janela,
  MODELOS_PRONTOS,
  nomeDoModelo,
  nomePlano,
  normalizarModelo,
  p5,
  p7,
  provedorDaConta,
  resetDe,
} from "@/dados/derivados"
import { ErroPainel, type CamposConta } from "@/dados/fonte"
import { gravarCadastro } from "@/dados/gravacao"
import type { Computador, Conta, Instantaneo, Provedor } from "@/dados/tipos"
import { useT } from "@/i18n"
import {
  ondeEsta,
  planoDeAlocar,
  projetosDaConta,
  rascunhoDe,
  type ErroCadastro,
  type OndeEsta,
  type ProjetoDaConta as InfoProjeto,
  type UnidadeRascunho,
} from "@/lib/cadastro"
import { N_CORES, corConta, indiceCor } from "@/lib/cores"
import { comDemo } from "@/lib/demo"
import { nomeUnidade } from "@/lib/empresas"
import { fmtDiaMesHora, fmtFuturo, fmtHora, fmtPct, fmtRelativo } from "@/lib/formato"
import { prazoDoLogin } from "@/lib/prazo-login"
import { planoSemana } from "@/lib/plano"
import { Link } from "@/lib/rota"
import { cn } from "@/lib/utils"
import { avisoDaTroca, bloqueioManualDaConta, bloqueioUsar, computadoresParaUsar, motivoNaLista, notaTetoManual, ofereceEntrarAqui, podeUsarEmAlgum } from "@/lib/usar-agora"
import { useDialogo } from "@/hooks/use-dialogo"
import { useTextoBloqueio } from "@/hooks/use-texto-bloqueio"
import { ConselhoContas } from "./conselho-contas"

/** Pôr ou tirar uma conta de um projeto, esperando a confirmação quando algum computador sai da conta. */
interface PedidoAlocar {
  conta: Conta
  unidade: UnidadeRascunho
  marcar: boolean
  /** Os computadores que a pessoa viu saindo da conta, na confirmação. */
  saem: string[]
}

type Traduzir = ReturnType<typeof useT>["t"]

/** 0.23.1: o cadastro vazio que o conselheiro recebe numa nuvem sem projetos. */
const SEM_CADASTRO = { empresas: [], marcas: [] }

/**
 * O que a tela de Projetos recusaria ao salvar, dito para quem está na tela Contas: tirar a última conta de um projeto
 * ligado tem texto próprio, com o nome de quem ficaria sem conta (pode ser um subprojeto que usa as contas do projeto).
 */
const textoDoErro = (erro: ErroCadastro, lista: UnidadeRascunho[], t: Traduzir) => {
  const u = lista.find((x) => x.id === erro.id)
  const nome = u ? nomeUnidade(u, lista) : (erro.nome ?? "")
  return erro.chave === "erroConta"
    ? t("contas.projeto.semConta", { nome })
    : t(`empresas.op.${erro.chave}`, { nome, pasta: erro.pasta ?? "", dono: erro.dono ?? "" })
}

export default function Contas() {
  const { t, tn } = useT()
  const estado = useEstado()
  const { fonte } = useDados()
  const acao = useAcao()
  const agora = useAgora(15_000)
  const { pode } = usePermissao()
  const editar = useDialogo<Conta>()
  const login = useDialogo<Conta>()
  const usar = useDialogo<Conta>()
  const remover = useDialogo<Conta>()
  const contas = [...estado.contas].sort((a, b) => a.prioridade - b.prioridade || a.email.localeCompare(b.email))
  // v3: com contas dos dois assistentes, o selo e o filtro entram — o mesmo e-mail existe nos dois provedores
  const temAgy = contas.some((c) => provedorDaConta(c) === "agy")
  const [filtro, setFiltro] = React.useState<"todas" | Provedor>("todas")
  const visiveis = filtro === "todas" ? contas : contas.filter((c) => provedorDaConta(c) === filtro)
  // entrar de novo: desde a v4 o mesmo diálogo serve aos dois provedores (ele escolhe as ações pelo provedor da conta)
  const aoEntrar = (c: Conta) => login.abrir(c)

  // 0.20.2 (pedido do Paulo, 24/11/2026): o projeto de cada conta no lugar da prioridade, lido como na tela de Projetos
  const cadastro = useConsulta((f) => f.empresas(), [])
  const lista = React.useMemo(() => (cadastro.dados ? rascunhoDe(cadastro.dados) : null), [cadastro.dados])
  // nuvem de antes dos projetos: a coluna fica só com as regras, sem o Alocar
  const semProjetos = cadastro.erro instanceof ErroPainel && cadastro.erro.codigo === "indisponivel"
  const falhou = !lista && cadastro.erro !== null && !cadastro.carregando
  const [pedido, setPedido] = React.useState<PedidoAlocar | null>(null)
  const [gravando, setGravando] = React.useState(false)
  const nomeDe = (u: UnidadeRascunho) => nomeUnidade(u, lista ?? [])
  // 0.28.1: a conta que está na trilha de um projeto, mesmo depois de sair dele (a lista a mostrava como livre). As
  // trilhas são relidas de tempos em tempos e a conta de cada computador chega na hora: a que já é a principal de algum
  // saiu da trilha
  const emUsoPor = (c: Conta) =>
    estado.computadores.some((pc) => !pc.revogado && pc.atribuicao?.contaId === c.id)
      ? []
      : ondeEsta(c.id, estado.computadores, cadastro.dados?.trilhas ?? [], lista ?? []).filter((o) => o.trilha)

  const gravar = async ({ conta, unidade, marcar, saem }: PedidoAlocar) => {
    setGravando(true)
    // a recusa volta como texto, fora do aviso de erro da ação (que troca texto com "network" pela falha genérica)
    const [ok, recusa] = await acao(async (): Promise<string | null> => {
      // lê de novo antes de gravar: a marca que outra pessoa pôs nesse meio tempo não volta ao valor antigo
      const lido = await fonte.empresas()
      const atual = rascunhoDe(lido)
      // o projeto foi apagado nesse meio tempo: nada a gravar, e a pessoa fica sabendo
      if (!atual.some((x) => x.id === unidade.id)) return t("contas.projeto.mudou")
      const plano = planoDeAlocar(atual, unidade.id, conta.id, marcar, estado.computadores)
      // já está como a pessoa pediu (outra pessoa fez o mesmo): o aviso de sucesso diz a verdade
      if (!plano) return null
      if (plano.erro) return textoDoErro(plano.erro, atual, t)
      // outro computador passou a usar a conta depois da confirmação: a pessoa confere de novo
      if (plano.saem.some((pc) => !saem.includes(pc))) return t("contas.projeto.mudou")
      // pela trava da aba, a mesma da tela Projetos: depois de uma gravação sem resposta, não grava até recarregar
      // com a revisão da leitura de onde o plano saiu: o banco recusa se o cadastro mudou desde ela (0.21.2)
      try {
        await gravarCadastro(fonte, [{ ref: unidade.id, id: unidade.id, campos: { contas: plano.contas } }], lido.revisao)
      } catch (e) {
        // o cadastro mudou entre a leitura e a gravação: aqui não há rascunho para descartar, então o texto é o de Contas
        if (e instanceof ErroPainel && e.codigo === "cadastro_mudou") return t("contas.projeto.mudou")
        throw e
      }
      return null
    })
    setGravando(false)
    cadastro.recarregar()
    if (!ok) return
    if (recusa) toast.error(recusa)
    else
      toast.success(
        t(marcar ? "contas.projeto.alocada" : "contas.projeto.tirada", { conta: conta.email, projeto: nomeDe(unidade) })
      )
  }
  const alocar = (conta: Conta, unidade: UnidadeRascunho, marcar: boolean) => {
    if (!lista) return
    const plano = planoDeAlocar(lista, unidade.id, conta.id, marcar, estado.computadores)
    if (!plano) return
    if (plano.erro) {
      toast.error(textoDoErro(plano.erro, lista, t))
      return
    }
    const p = { conta, unidade, marcar, saem: plano.saem }
    if (plano.saem.length) setPedido(p)
    else void gravar(p)
  }
  const projetoDa = (c: Conta) =>
    // projeto é coisa das contas do Claude (as trilhas rodam nele); a conta do agy não se aloca
    provedorDaConta(c) === "agy" || semProjetos ? null : (
      <ProjetoDaConta
        conta={c}
        lista={lista}
        falhou={falhou}
        // até a releitura chegar, o menu mostraria as marcas de antes de gravar
        ocupado={gravando || cadastro.carregando}
        aoAlocar={(u, marcar) => alocar(c, u, marcar)}
        aoRepetir={cadastro.recarregar}
      />
    )

  return (
    <Pagina
      titulo={t("menu.secoes.contas")}
      descricao={t("contas.descricao")}
      acoes={
        <Button onClick={() => login.abrir()} disabled={!pode}>
          <PlusIcon />
          {t("contas.conectar")}
        </Button>
      }
    >
      <AvisoPermissao />
      {contas.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <KeyRoundIcon />
            </EmptyMedia>
            <EmptyTitle>{t("contas.vazio.titulo")}</EmptyTitle>
            <EmptyDescription>{t("contas.vazio.texto")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => login.abrir()} disabled={!pode}>
              <PlusIcon />
              {t("contas.conectar")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          {temAgy ? (
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t("contas.provedor.filtro")}</span>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={filtro}
                onValueChange={(v) => v && setFiltro(v as typeof filtro)}
              >
                <ToggleGroupItem value="todas">{t("contas.provedor.todas")}</ToggleGroupItem>
                <ToggleGroupItem value="claude">{t("contas.provedor.claude")}</ToggleGroupItem>
                <ToggleGroupItem value="agy">{t("contas.provedor.agy")}</ToggleGroupItem>
              </ToggleGroup>
            </div>
          ) : null}
          <Card className="hidden py-0 lg:block">
            {/* Com muitas contas a tabela passa da altura da tela e a barra de rolar para o lado ficava lá no fim dela:
                a caixa da tabela vai até a altura da tela, rola nos dois sentidos com a barra sempre à vista e o
                cabeçalho fica parado em cima. */}
            <Table containerClassName="rolagem-visivel max-h-[calc(100dvh-10rem)] overflow-auto">
              <TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card [&_th]:shadow-[inset_0_-1px_0_var(--color-border)]">
                <TableRow>
                  <TableHead className="pl-4">{t("contas.colunas.conta")}</TableHead>
                  <TableHead>{t("contas.colunas.estado")}</TableHead>
                  <TableHead className="w-44">{t("contas.colunas.cinco")}</TableHead>
                  <TableHead className="w-44">{t("contas.colunas.semana")}</TableHead>
                  <TableHead>{t("contas.colunas.projeto")}</TableHead>
                  <TableHead className="w-40 pr-4 text-right">
                    <span className="sr-only">{t("contas.colunas.acoes")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visiveis.map((c) => (
                  <TableRow key={c.id} id={`conta-${c.id}`}>
                    <TableCell className="max-w-72 pl-4">
                      <InfoConta conta={c} estado={estado} agora={agora} aoEntrar={() => aoEntrar(c)} />
                    </TableCell>
                    <TableCell>
                      {/* a nota (o motivo do bloqueio) quebra a linha: numa linha só ela alargava a coluna e empurrava
                          5 horas, Semana e Projeto para fora da tela */}
                      <div className="max-w-60 whitespace-normal">
                        <SeloEstado estado={estadoConta(c, estado.config, agora)} />
                        <NotaConta conta={c} estado={estado} agora={agora} projetos={emUsoPor(c)} />
                      </div>
                    </TableCell>
                    <TableCell>
                      <Janela conta={c} tipo="five_hour" estado={estado} agora={agora} />
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1.5">
                        <Janela conta={c} tipo="seven_day" estado={estado} agora={agora} />
                        <BarraFable conta={c} agora={agora} />
                      </div>
                    </TableCell>
                    <TableCell className="max-w-64">
                      <div className="flex min-w-0 flex-col gap-2">
                        {projetoDa(c)}
                        <Regras conta={c} estado={estado} />
                      </div>
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <BotaoUsar conta={c} estado={estado} aoUsar={() => usar.abrir(c)} />
                        <MenuConta
                          conta={c}
                          aoEditar={() => editar.abrir(c)}
                          aoEntrar={() => aoEntrar(c)}
                          aoUsar={() => usar.abrir(c)}
                          aoRemover={() => remover.abrir(c)}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="grid gap-3 sm:grid-cols-2 lg:hidden">
            {visiveis.map((c) => (
              <Card key={c.id} className="gap-3 py-4">
                <CardContent className="flex flex-col gap-3 px-4">
                  <div className="flex items-start justify-between gap-2">
                    <InfoConta conta={c} estado={estado} agora={agora} aoEntrar={() => aoEntrar(c)} />
                    <MenuConta
                      conta={c}
                      aoEditar={() => editar.abrir(c)}
                      aoEntrar={() => aoEntrar(c)}
                      aoUsar={() => usar.abrir(c)}
                      aoRemover={() => remover.abrir(c)}
                    />
                  </div>
                  <SeloEstado estado={estadoConta(c, estado.config, agora)} className="self-start" />
                  <NotaConta conta={c} estado={estado} agora={agora} projetos={emUsoPor(c)} />
                  <Janela conta={c} tipo="five_hour" estado={estado} agora={agora} comRotulo />
                  <Janela conta={c} tipo="seven_day" estado={estado} agora={agora} comRotulo />
                  <BarraFable conta={c} agora={agora} comRotulo />
                  {semProjetos || provedorDaConta(c) === "agy" ? null : (
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="text-xs font-medium text-muted-foreground">{t("contas.colunas.projeto")}</span>
                      {projetoDa(c)}
                    </div>
                  )}
                  <Regras conta={c} estado={estado} />
                  <BotaoUsar conta={c} estado={estado} aoUsar={() => usar.abrir(c)} className="self-start" />
                </CardContent>
              </Card>
            ))}
          </div>
          {visiveis.some((c) => janela(c, "seven_day_fable")) ? (
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <SparklesIcon className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span>{t("fable.nota")}</span>
            </p>
          ) : null}
          <ConselhoContas
            cadastro={{
              // nuvem de antes dos projetos: nenhuma conta presa a projeto, nada a proteger
              dados: semProjetos ? SEM_CADASTRO : (cadastro.dados ?? null),
              falhou: !semProjetos && falhou,
            }}
            aoRepetir={cadastro.recarregar}
          />
        </>
      )}
      <EditarConta key={editar.chave} conta={editar.valor ?? null} aberto={editar.aberto} aoFechar={editar.fechar} />
      <DialogoLogin key={`login-${login.chave}`} aberto={login.aberto} conta={login.valor} aoFechar={login.fechar} />
      <DialogoUsarAgora key={`usar-${usar.chave}`} conta={usar.valor ?? null} aberto={usar.aberto} aoFechar={usar.fechar} />
      <RemoverConta key={`remover-${remover.chave}`} conta={remover.valor ?? null} aberto={remover.aberto} aoFechar={remover.fechar} />
      <Confirmar
        aberto={pedido !== null}
        aoFechar={() => setPedido(null)}
        titulo={pedido ? t("contas.projeto.sair.titulo", { conta: pedido.conta.email, projeto: nomeDe(pedido.unidade) }) : ""}
        texto={
          pedido
            ? tn("contas.projeto.sair.texto", pedido.saem.length, {
                projeto: nomeDe(pedido.unidade),
                computadores: pedido.saem.join(", "),
              })
            : ""
        }
        botao={t("contas.projeto.sair.botao")}
        botaoSegurar={t("contas.projeto.sair.botaoSegurar")}
        aoConfirmar={() => (pedido ? gravar(pedido) : undefined)}
      />
    </Pagina>
  )
}

function InfoConta({ conta, estado, agora, aoEntrar }: { conta: Conta; estado: Instantaneo; agora: Date; aoEntrar: () => void }) {
  const { t, idioma } = useT()
  const plano = nomePlano(conta)
  // com os dois assistentes na lista, o selo diz de quem é cada conta (o mesmo e-mail existe nos dois)
  const mistura = estado.contas.some((c) => provedorDaConta(c) === "agy")
  const pc = conta.posse ? estado.computadores.find((c) => c.id === conta.posse?.computadorId) : undefined
  // quem usa a conta: o do login comum (pela posse de uso) e, desde a 0.28.0, os do login próprio de cada um
  const usam = [
    ...(pc && conta.posse?.motivo === "uso" ? [pc.nome] : []),
    ...(conta.emUsoProprio ?? []).flatMap((id) => {
      const q = estado.computadores.find((c) => c.id === id && c.id !== pc?.id)
      return q ? [q.nome] : []
    }),
  ]
  // o ritmo da semana (era a tela Plano até a 0.12.0): só quando, nesse ritmo, a conta acaba antes de renovar
  const semana = planoSemana({ p7: p7(conta, agora), resetEm: resetDe(conta, "seven_day"), agora, teto: conta.tetoSemana })
  const esgotaEm = semana?.ritmo === "acima" && !conta.saiEm ? semana.esgotaEm : null
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <NomeConta conta={conta} mostrarOrg className="font-medium" />
      <div className="flex flex-wrap items-center gap-1.5 pl-[18px] text-xs text-muted-foreground">
        {mistura ? <SeloProvedor conta={conta} /> : null}
        {plano ? (
          <Badge variant="outline" className="h-4.5 px-1.5 text-[11px]">
            {plano}
          </Badge>
        ) : null}
        {esgotaEm ? (
          <Badge
            variant="outline"
            className="h-4.5 gap-1 border-atencao-borda bg-atencao-fundo px-1.5 text-[11px] text-atencao"
            title={t("contas.ritmo.dica", { quando: fmtFuturo(esgotaEm, agora, idioma) })}
          >
            <TrendingUpIcon className="size-3" />
            {t("contas.ritmo.acima")}
          </Badge>
        ) : null}
        <span>
          {conta.lidoEm
            ? t("contas.lido", { quando: fmtRelativo(conta.lidoEm, agora, idioma) })
            : t("contas.semLeitura")}
        </span>
        {usam.length ? <span>· {t("contas.emUsoEm", { computador: usam.join(", ") })}</span> : null}
      </div>
      <PrazoDaConta conta={conta} agora={agora} aoEntrar={aoEntrar} />
      {conta.saiEm ? <SaindoDoReveza conta={conta} saiEm={conta.saiEm} agora={agora} /> : null}
    </div>
  )
}

/** Até quando vale o login da conta (0.34.0). Perto de acabar, muda de cor e traz o Entrar de novo junto. */
export function PrazoDaConta({ conta, agora, aoEntrar }: { conta: Conta; agora: Date; aoEntrar: () => void }) {
  const { t, idioma } = useT()
  const { pode } = usePermissao()
  const prazo = prazoDoLogin(conta, agora)
  if (!prazo) return null
  const perto = prazo.fase !== "longe"
  return (
    // a célula da tabela não quebra linha sozinha: numa linha só, o texto alargava a coluna
    <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 pl-[18px] text-xs whitespace-normal", perto ? "text-atencao" : "text-muted-foreground")}>
      <span>
        {t(`contas.prazoLogin.${prazo.fase}`, { ate: fmtDiaMesHora(prazo.ate, idioma), desde: fmtDiaMesHora(prazo.desde, idioma) })}
      </span>
      {perto ? (
        <Button size="xs" variant="outline" disabled={!pode} onClick={aoEntrar}>
          <KeyRoundIcon />
          {t("contas.menu.entrarDeNovo")}
        </Button>
      ) : null}
    </div>
  )
}

/** A conta removida no prazo de desfazer (0.13.0): quando sai de vez e o botão que a traz de volta. */
function SaindoDoReveza({ conta, saiEm, agora }: { conta: Conta; saiEm: string; agora: Date }) {
  const { t, idioma } = useT()
  const desfazer = useDesfazerRemocao()
  const { pode } = usePermissao()
  return (
    <div className="flex flex-wrap items-center gap-2 pl-[18px] text-xs text-erro">
      <TimerIcon className="size-3.5" aria-hidden />
      <span>{t("contas.remover.saindo", { quando: fmtFuturo(saiEm, agora, idioma) })}</span>
      <Button size="xs" variant="outline" disabled={!pode} onClick={() => void desfazer(conta)}>
        <Undo2Icon />
        {t("contas.remover.desfazer")}
      </Button>
    </div>
  )
}

function useDesfazerRemocao() {
  const { t } = useT()
  const { fonte } = useDados()
  const acao = useAcao()
  return React.useCallback(
    (conta: Conta) => acao(() => fonte.desfazerRemocao(conta.id), t("contas.remover.desfeita", { conta: conta.email })),
    [acao, fonte, t]
  )
}

function Janela({
  conta,
  tipo,
  estado,
  agora,
  comRotulo,
}: {
  conta: Conta
  tipo: "five_hour" | "seven_day"
  estado: Instantaneo
  agora: Date
  comRotulo?: boolean
}) {
  const { t, idioma } = useT()
  const pct = tipo === "five_hour" ? p5(conta, agora) : p7(conta, agora)
  const reset = resetDe(conta, tipo)
  if (pct === null && !comRotulo) return <span className="text-xs text-muted-foreground">–</span>
  return (
    <BarraUso
      pct={pct}
      cor={conta.cor}
      aviso={tipo === "five_hour" ? estado.config.aviso : undefined}
      troca={tipo === "five_hour" && estado.config.modo !== "limite" ? estado.config.troca : undefined}
      alerta={estado.config.aviso}
      rotulo={
        comRotulo
          ? t(`janela.${tipo}`)
          : reset
            ? t("visao.emUso.renova", { quando: fmtFuturo(reset, agora, idioma) })
            : ""
      }
      detalhe={comRotulo && reset ? t("visao.emUso.renova", { quando: fmtFuturo(reset, agora, idioma) }) : undefined}
    />
  )
}

// Desde a 0.20.2 a coluna mostra o projeto, e aqui ficam só as regras fora do padrão: a prioridade (que a ordem da
// lista já mostra) e o "qualquer hora" saíram. A prioridade continua em Editar.
function Regras({ conta, estado }: { conta: Conta; estado: Instantaneo }) {
  const { t, idioma } = useT()
  const { curtos } = useDias()
  const itens: { icone: typeof LifeBuoyIcon; texto: string }[] = []
  const doClaude = provedorDaConta(conta) === "claude"
  // a conta não roda o modelo das sessões de um computador (sem créditos de uso): fora dele até a hora marcada
  for (const s of doClaude ? conta.semModelo : []) {
    const pc = estado.computadores.find((x) => x.id === s.computadorId)
    itens.push({
      icone: BanIcon,
      texto: t("contas.semModelo", { modelo: nomeDoModelo(s.modelo), computador: pc?.nome ?? "?", hora: fmtHora(s.ate, idioma) }),
    })
  }
  if (conta.reserva) itens.push({ icone: LifeBuoyIcon, texto: t("contas.reservaRegra") })
  if (conta.pausada) itens.push({ icone: PauseIcon, texto: t("estadoConta.pausada") })
  if (conta.tetoSemana != null)
    itens.push({ icone: Settings2Icon, texto: t("contas.teto", { pct: fmtPct(conta.tetoSemana, idioma) }) })
  // o modelo gravado no assistente é coisa do Claude Code; a conta do agy não tem esse campo
  if (doClaude && conta.modelo) itens.push({ icone: BrainCircuitIcon, texto: t("contas.modeloRegra", { modelo: conta.modelo }) })
  if (conta.agenda.length)
    itens.push({
      icone: CalendarClockIcon,
      texto: conta.agenda.map((f) => resumoFaixa(f, curtos, t("contas.agenda.ate"))).join("; "),
    })
  if (!itens.length) return null
  return (
    <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
      {itens.map((it, i) => (
        <li key={i} className="flex items-center gap-1.5">
          <it.icone className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{it.texto}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * Em que projetos a conta está (com onde roda e o modo) e o Alocar, que marca ou desmarca a conta num projeto ali mesmo
 * (0.20.2, pedido do Paulo de 24/11/2026). A lista vem da mesma leitura da tela de Projetos; null enquanto lê. O menu
 * traz só os projetos: o subprojeto aparece na coluna quando tem a conta, mas se mexe na tela de Projetos, onde se vê a
 * herança das contas do projeto. A conta que está saindo do Reveza não se aloca (como no resto do painel).
 */
export function ProjetoDaConta({
  conta,
  lista,
  falhou,
  ocupado = false,
  aoAlocar,
  aoRepetir,
}: {
  conta: Conta
  lista: UnidadeRascunho[] | null
  falhou: boolean
  ocupado?: boolean
  aoAlocar: (unidade: UnidadeRascunho, marcar: boolean) => void
  aoRepetir?: () => void
}) {
  const { t } = useT()
  const estado = useEstado()
  const { pode } = usePermissao()
  if (!lista)
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span>{t(falhou ? "contas.projeto.falhou" : "contas.projeto.lendo")}</span>
        {falhou && aoRepetir ? (
          <Button size="xs" variant="ghost" onClick={aoRepetir}>
            {t("app.tentarDeNovo")}
          </Button>
        ) : null}
      </div>
    )
  const raizes = lista.filter((u) => !u.pai)
  const ativos = estado.computadores.filter((c) => !c.revogado)
  const projetos = projetosDaConta(conta.id, lista, ativos.map((c) => c.id))
  const onde = (p: InfoProjeto) => {
    if (p.computadores === undefined) return ""
    if (p.computadores === null) return t("contas.projeto.todos")
    const nomes = p.computadores.map((id) => ativos.find((c) => c.id === id)?.nome).filter(Boolean)
    return nomes.length ? nomes.join(", ") : t("contas.projeto.semComputador")
  }
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      {projetos.length ? (
        <ul className="flex w-full min-w-0 flex-col gap-1 text-sm">
          {projetos.map((p) => (
            <li key={p.id} className="flex min-w-0 flex-col">
              <span className="flex min-w-0 items-center gap-1.5">
                <FolderKanbanIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{p.nome}</span>
              </span>
              <span className="truncate pl-5 text-xs text-muted-foreground">
                {[onde(p), t(`empresas.projetos.modo.${p.modo}`)].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="text-xs text-muted-foreground">{t("contas.projeto.nenhum")}</span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="xs"
            variant="outline"
            disabled={!pode || ocupado || Boolean(conta.saiEm)}
            aria-label={t("contas.projeto.alocarConta", { conta: conta.email })}
          >
            <FolderPlusIcon />
            {t("contas.projeto.alocar")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-60 max-w-80">
          <DropdownMenuLabel className="break-words">{t("contas.projeto.alocarEm", { conta: conta.email })}</DropdownMenuLabel>
          {raizes.length ? (
            raizes.map((u) => (
              <DropdownMenuCheckboxItem
                key={u.id}
                checked={u.contas.includes(conta.id)}
                onCheckedChange={(marcar) => aoAlocar(u, marcar === true)}
              >
                <span className="truncate">{u.nome}</span>
              </DropdownMenuCheckboxItem>
            ))
          ) : (
            <DropdownMenuItem disabled>{t("contas.projeto.semProjetos")}</DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href={comDemo("/projetos")}>{t("contas.projeto.abrir")}</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function MenuConta({
  conta,
  aoEditar,
  aoEntrar,
  aoUsar,
  aoRemover,
}: {
  conta: Conta
  aoEditar: () => void
  aoEntrar: () => void
  aoUsar: () => void
  aoRemover: () => void
}) {
  const { t } = useT()
  const { fonte } = useDados()
  const estado = useEstado()
  const acao = useAcao()
  const desfazer = useDesfazerRemocao()
  const { pode } = usePermissao()
  if (conta.saiEm)
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`${t("contas.colunas.acoes")}: ${conta.email}`}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem onSelect={() => void desfazer(conta)} disabled={!pode}>
            <Undo2Icon />
            {t("contas.menu.desfazer")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={aoEditar} disabled={!pode}>
            <Settings2Icon />
            {t("contas.menu.editar")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`${t("contas.colunas.acoes")}: ${conta.email}`}>
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem onSelect={aoUsar} disabled={!pode || !podeUsarEmAlgum(conta, estado)}>
          <ArrowRightLeftIcon />
          {t("contas.menu.usarAgora")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={aoEditar} disabled={!pode}>
          <Settings2Icon />
          {t("contas.menu.editar")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={aoEntrar} disabled={!pode}>
          <KeyRoundIcon />
          {t("contas.menu.entrarDeNovo")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={!pode}
          onSelect={() =>
            void acao(
              () => fonte.salvarConta(conta.id, { pausada: !conta.pausada }),
              t(conta.pausada ? "contas.retomada" : "contas.pausada", { conta: conta.email })
            )
          }
        >
          {conta.pausada ? <PlayIcon /> : <PauseIcon />}
          {conta.pausada ? t("contas.menu.retomar") : t("contas.menu.pausar")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={aoRemover} disabled={!pode}>
          <Trash2Icon />
          {t("contas.menu.remover")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Junto do estado da conta (0.27.0): o motivo de ela não poder ser escolhida quando o selo não diz (motivoNaLista), e o
 * aviso de que passou do limite da semana dela, que a escolha à mão ignora. 0.28.1: e os projetos cujas sessões estão nela
 * agora. Sem nada a dizer, nada aparece.
 */
function NotaConta({ conta, estado, agora, projetos }: { conta: Conta; estado: Instantaneo; agora: Date; projetos: OndeEsta[] }) {
  const { t } = useT()
  const textoBloqueio = useTextoBloqueio()
  const motivo = motivoNaLista(conta, estado, agora)
  const teto = notaTetoManual(conta, agora)
  if (!motivo && !teto && projetos.length === 0) return null
  return (
    <>
      {projetos.map((o) => (
        <p key={`${o.computadorId}-${o.unidade ?? ""}`} className="text-xs text-muted-foreground">
          {o.unidade
            ? t("contas.emUsoPorProjeto", { projeto: o.unidade, computador: o.computador })
            : t("contas.emUsoPorProjetoSemNome", { computador: o.computador })}
        </p>
      ))}
      {motivo ? <p className="text-xs text-muted-foreground">{textoBloqueio(motivo)}</p> : null}
      {teto ? <p className="text-xs text-muted-foreground">{t("contas.usarAgora.tetoManual")}</p> : null}
    </>
  )
}

/** O "Usar agora" à vista em cada conta: um clique abre a escolha do computador (com um só, já vem escolhido). */
function BotaoUsar({ conta, estado, aoUsar, className }: { conta: Conta; estado: Instantaneo; aoUsar: () => void; className?: string }) {
  const { t } = useT()
  const { pode } = usePermissao()
  const textoBloqueio = useTextoBloqueio()
  const daConta = bloqueioManualDaConta(conta, new Date(), estado.config.fuso)
  const livre = podeUsarEmAlgum(conta, estado)
  const pcs = computadoresParaUsar(estado)
  // sem nenhum computador onde ela possa entrar: o motivo do primeiro (já é a dele, ou está noutro) vai na dica
  const dica = daConta ? textoBloqueio(daConta) : !livre && pcs[0] ? textoBloqueio(bloqueioUsar(conta, pcs[0], estado)!) : undefined
  return (
    <Button variant="outline" size="sm" className={className} disabled={!pode || !livre} title={dica} onClick={aoUsar}>
      <ArrowRightLeftIcon />
      {t("contas.menu.usarAgora")}
    </Button>
  )
}

function DialogoUsarAgora({ conta, aberto, aoFechar }: { conta: Conta | null; aberto: boolean; aoFechar: () => void }) {
  // quem abre passa key={chave da abertura}: a escolha nasce de novo a cada vez
  const { t, idioma } = useT()
  const { fonte, atualizadoEm } = useDados()
  const estado = useEstado()
  const agora = useAgora(15_000)
  const acao = useAcao()
  const textoBloqueio = useTextoBloqueio()
  const ordem = { online: 0, atrasado: 1, parado: 2, revogado: 3 } as const
  const situacaoDe = (pc: Computador) => estadoComputador(pc, agora, atualizadoEm, estado.config.intervaloS)
  const pcs = computadoresParaUsar(estado).sort(
    (a, b) => ordem[situacaoDe(a)] - ordem[situacaoDe(b)] || a.nome.localeCompare(b.nome)
  )
  const possiveis = conta ? pcs.filter((pc) => bloqueioUsar(conta, pc, estado) === null) : []
  const [escolha, setEscolha] = React.useState(possiveis.length === 1 ? possiveis[0]!.id : "")
  const [enviando, setEnviando] = React.useState(false)
  // 0.28.0: o Entrar só num computador, para a conta em uso em outro valer também nele
  const [entrarEm, setEntrarEm] = React.useState<string | null>(null)
  if (!conta) return null
  if (entrarEm)
    return <DialogoLogin key={`proprio-${entrarEm}`} aberto conta={conta} proprio={{ computadorId: entrarEm }} aoFechar={() => setEntrarEm(null)} />
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("contas.usarAgora.titulo", { conta: conta.email })}</DialogTitle>
          <DialogDescription>{t("contas.usarAgora.descricao")}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground tabular-nums">
          {t("contas.usarAgora.uso", { cinco: fmtPct(p5(conta, agora), idioma), semana: fmtPct(p7(conta, agora), idioma) })}
        </p>
        {notaTetoManual(conta, agora) ? (
          <p className="text-xs text-muted-foreground">{t("contas.usarAgora.tetoManual")}</p>
        ) : null}
        {pcs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("contas.usarAgora.semComputador")}</p>
        ) : (
          <RadioGroup value={escolha} onValueChange={setEscolha} aria-label={t("contas.usarAgora.computador")}>
            {pcs.map((pc) => {
              const bloqueio = bloqueioUsar(conta, pc, estado)
              const situacao = situacaoDe(pc)
              return (
                <FieldLabel key={pc.id} htmlFor={`usar-${pc.id}`} className={cn(bloqueio && "opacity-60")}>
                  <Field orientation="horizontal">
                    <RadioGroupItem id={`usar-${pc.id}`} value={pc.id} disabled={!!bloqueio} />
                    <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                      <span className="truncate">{pc.nome}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {bloqueio ? textoBloqueio(bloqueio) : t(`estadoComputador.${situacao}`)}
                      </span>
                    </div>
                  </Field>
                  {ofereceEntrarAqui(bloqueio) && podeReceberPedido(situacao) ? (
                    <Button variant="outline" size="sm" className="self-start" onClick={() => setEntrarEm(pc.id)}>
                      <KeyRoundIcon data-icon="inline-start" />
                      {t("contas.usarAgora.entrarAqui")}
                    </Button>
                  ) : null}
                </FieldLabel>
              )
            })}
          </RadioGroup>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={aoFechar}>
            {t("comum.cancelar")}
          </Button>
          <Button
            disabled={!escolha || enviando}
            onClick={async () => {
              setEnviando(true)
              const pc = pcs.find((x) => x.id === escolha)
              const [ok] = await acao(
                () => fonte.trocarAgora(escolha, conta.id),
                (r) => avisoDaTroca(r, { computador: pc?.nome ?? "", conta: conta.email }, "contas.usarAgora.feito", t)
              )
              setEnviando(false)
              if (ok) aoFechar()
            }}
          >
            {enviando ? <Spinner /> : <ArrowRightLeftIcon />}
            {t("contas.usarAgora.botao")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RemoverConta({ conta, aberto, aoFechar }: { conta: Conta | null; aberto: boolean; aoFechar: () => void }) {
  const { t } = useT()
  const { fonte } = useDados()
  const estado = useEstado()
  const acao = useAcao()
  const desfazer = useDesfazerRemocao()
  if (!conta) return null
  const emUso = computadorQueUsa({ computadores: computadoresParaUsar(estado) }, conta)
  return (
    <Confirmar
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={t("contas.remover.titulo", { conta: conta.email })}
      texto={
        <>
          {t("contas.remover.texto")}
          {emUso ? <span className="mt-2 block">{t("contas.remover.emUso", { computador: emUso.nome })}</span> : null}
        </>
      }
      botao={t("contas.remover.botao")}
      botaoSegurar={t("contas.remover.botaoSegurar")}
      aoConfirmar={async () => {
        const [ok] = await acao(() => fonte.removerConta(conta.id))
        if (ok)
          toast.success(t("contas.remover.feito", { conta: conta.email }), {
            duration: 20_000,
            action: { label: t("contas.remover.desfazer"), onClick: () => void desfazer(conta) },
          })
      }}
    />
  )
}

/**
 * Seletor das 7 cores da paleta. `ocupadas` são as cores de outros workspaces (cor -> nome): ficam apagadas, para dois
 * workspaces não dividirem a mesma cor (cadeado e apagadas). Com as 7 em uso por outros, todas ficam livres.
 */
export function SeletorCor({
  valor,
  aoMudar,
  desligado,
  rotulo,
  ocupadas,
}: {
  valor: number
  aoMudar: (v: number) => void
  desligado?: boolean
  rotulo: string
  ocupadas?: Map<number, string>
}) {
  const { t } = useT()
  const todasOcupadas = (ocupadas?.size ?? 0) >= N_CORES
  return (
    <div role="radiogroup" aria-label={rotulo} className="flex flex-wrap gap-2">
      {Array.from({ length: N_CORES }, (_, i) => {
        const dono = todasOcupadas || indiceCor(valor) === i ? undefined : ocupadas?.get(i)
        return (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={indiceCor(valor) === i}
            aria-label={
              dono
                ? `${t("contas.editar.corN", { n: i + 1 })}, ${t("contas.editar.corEmUso", { workspace: dono })}`
                : t("contas.editar.corN", { n: i + 1 })
            }
            title={dono ? t("contas.editar.corEmUso", { workspace: dono }) : undefined}
            disabled={desligado || !!dono}
            onClick={() => aoMudar(i)}
            className={cn(
              "grid size-8 place-items-center rounded-full ring-offset-2 ring-offset-background transition outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
              dono && "disabled:opacity-35",
              indiceCor(valor) === i && "ring-2 ring-foreground"
            )}
            style={{ background: corConta(i) }}
          >
            {dono ? <LockIcon className="size-3.5 text-foreground" aria-hidden /> : null}
          </button>
        )
      })}
    </div>
  )
}

/** A cor vale para o workspace: as contas dele (a que se edita primeiro) e as cores que outros workspaces já têm. */
function useWorkspaceDaConta(conta: Conta | null) {
  const estado = useEstado()
  return React.useMemo(() => {
    if (!conta) return { contas: [] as Conta[], ocupadas: new Map<number, string>() }
    const mesmo = (c: Conta) => c.id === conta.id || (!!conta.workspace && c.workspace === conta.workspace)
    const contas = [conta, ...estado.contas.filter((c) => mesmo(c) && c.id !== conta.id)].sort(
      (a, b) => (a.tom ?? 0) - (b.tom ?? 0)
    )
    const ocupadas = new Map<number, string>()
    for (const c of estado.contas)
      if (!mesmo(c) && !ocupadas.has(indiceCor(c.cor))) ocupadas.set(indiceCor(c.cor), c.nomeWorkspace ?? c.email)
    return { contas, ocupadas }
  }, [conta, estado.contas])
}

/** O campo da cor na gaveta: diz de qual workspace é a cor e mostra o tom de cada conta dele nos gráficos. */
const SEM_MODELO = "nenhum"
const OUTRO_MODELO = "outro"

// O modelo que o agente grava no Claude Code quando o computador passa para a conta: um dos apelidos de sempre ou um
// nome digitado. A escolha fica local: digitar "opus" a caminho de "opusplan" não fecha o campo de texto.
function CampoModelo({
  valor,
  invalido,
  aoMudar,
  desligado,
}: {
  valor: string | null
  invalido: boolean
  aoMudar: (modelo: string | null) => void
  desligado: boolean
}) {
  const { t } = useT()
  const pronto = (v: string | null) => (MODELOS_PRONTOS as readonly string[]).includes(v ?? "")
  const [escolha, setEscolha] = React.useState(() =>
    valor === null ? SEM_MODELO : pronto(valor) ? valor : OUTRO_MODELO
  )
  const escolher = (v: string) => {
    setEscolha(v)
    if (v === SEM_MODELO) aoMudar(null)
    else if (v === OUTRO_MODELO) aoMudar(valor !== null && !pronto(valor) ? valor : "")
    else aoMudar(v)
  }
  return (
    <Field>
      <FieldLabel htmlFor="modelo">{t("contas.editar.modelo")}</FieldLabel>
      <FieldDescription>{t("contas.editar.modeloDica")}</FieldDescription>
      <Select value={escolha} onValueChange={escolher} disabled={desligado}>
        <SelectTrigger id="modelo" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={SEM_MODELO}>{t("contas.editar.modeloOpcoes.nenhum")}</SelectItem>
          {MODELOS_PRONTOS.map((m) => (
            <SelectItem key={m} value={m} className="font-mono">
              {m}
            </SelectItem>
          ))}
          <SelectItem value={OUTRO_MODELO}>{t("contas.editar.modeloOpcoes.outro")}</SelectItem>
        </SelectContent>
      </Select>
      {escolha === OUTRO_MODELO ? (
        <>
          <Input
            aria-label={t("contas.editar.modelo")}
            className="font-mono"
            placeholder={t("contas.editar.modeloPlaceholder")}
            value={valor ?? ""}
            maxLength={70}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={desligado}
            aria-invalid={invalido && (valor ?? "") !== ""}
            onChange={(e) => aoMudar(e.target.value)}
          />
          {invalido && (valor ?? "") !== "" ? <FieldError>{t("contas.editar.modeloInvalido")}</FieldError> : null}
        </>
      ) : null}
    </Field>
  )
}

function CampoCor({
  conta,
  contas,
  ocupadas,
  valor,
  aoMudar,
  desligado,
}: {
  conta: Conta
  contas: Conta[]
  ocupadas: Map<number, string>
  valor: number
  aoMudar: (v: number) => void
  desligado?: boolean
}) {
  const { t, tn } = useT()
  const nome = conta.nomeWorkspace
  const rotulo = nome ? t("contas.editar.corWorkspace", { workspace: nome }) : t("contas.editar.cor")
  const temOcupada = ocupadas.size < N_CORES && [...ocupadas.keys()].some((c) => c !== indiceCor(valor))
  return (
    <Field>
      <FieldLabel className="break-words">{rotulo}</FieldLabel>
      <SeletorCor valor={valor} aoMudar={aoMudar} desligado={desligado} rotulo={rotulo} ocupadas={ocupadas} />
      <FieldDescription>
        {nome ? tn("contas.editar.corDicaWorkspace", contas.length) : t("contas.editar.corDica")}
        {temOcupada ? ` ${t("contas.editar.corOcupada")}` : ""}
      </FieldDescription>
      {contas.length > 1 ? (
        <ul className="flex flex-wrap gap-1.5">
          {contas.map((c) => (
            <li key={c.id}>
              <Badge variant="outline" className="max-w-full gap-1.5 font-normal">
                <PontoConta cor={valor} tom={c.tom} className="ring-0" />
                <span className="truncate">{c.email}</span>
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </Field>
  )
}

export function EditarConta({
  conta,
  aberto,
  aoFechar,
}: {
  conta: Conta | null
  aberto: boolean
  aoFechar: () => void
}) {
  const { t, idioma } = useT()
  const { fonte } = useDados()
  const estado = useEstado()
  const acao = useAcao()
  const { pode } = usePermissao()
  const workspace = useWorkspaceDaConta(conta)
  // quem abre passa key={chave da abertura}: o rascunho nasce da conta a cada vez
  const [rascunho, setRascunho] = React.useState<Required<CamposConta> | null>(() =>
    conta
      ? {
          cor: conta.cor,
          prioridade: conta.prioridade,
          reserva: conta.reserva,
          pausada: conta.pausada,
          agenda: conta.agenda,
          tetoSemana: conta.tetoSemana,
          modelo: conta.modelo,
        }
      : null
  )
  const [salvando, setSalvando] = React.useState(false)

  const r = rascunho
  // null = não mexer; texto que não passa no formato (inclusive "Outro" vazio) segura o Salvar
  const modeloInvalido = !!r && r.modelo !== null && !FORMATO_MODELO.test(r.modelo.trim().toLowerCase())
  const mudar = (campos: Partial<Required<CamposConta>>) => setRascunho((x) => (x ? { ...x, ...campos } : x))
  return (
    <Sheet open={aberto && !!conta} onOpenChange={(v) => !v && aoFechar()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {conta && r ? (
          <>
            <SheetHeader>
              <SheetTitle className="pr-8 break-all">{t("contas.editar.titulo", { conta: conta.email })}</SheetTitle>
              <SheetDescription>{t("contas.editar.descricao")}</SheetDescription>
            </SheetHeader>
            <div className="px-4">
              <FieldGroup>
                <CampoCor
                  conta={conta}
                  contas={workspace.contas}
                  ocupadas={workspace.ocupadas}
                  valor={r.cor}
                  aoMudar={(cor) => mudar({ cor })}
                  desligado={!pode}
                />
                <Field>
                  <FieldLabel htmlFor="prioridade">{t("contas.editar.prioridade")}</FieldLabel>
                  <Input
                    id="prioridade"
                    type="number"
                    min={0}
                    max={1000}
                    className="w-28"
                    value={r.prioridade}
                    disabled={!pode}
                    onChange={(e) => mudar({ prioridade: Math.max(0, Math.min(1000, Number(e.target.value) || 0)) })}
                  />
                  <FieldDescription>{t("contas.editar.prioridadeDica")}</FieldDescription>
                </Field>
                <FieldSeparator />
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="reserva">{t("contas.editar.reserva")}</FieldLabel>
                    <FieldDescription>{t("contas.editar.reservaDica")}</FieldDescription>
                  </FieldContent>
                  <Switch
                    id="reserva"
                    checked={r.reserva}
                    disabled={!pode}
                    onCheckedChange={(reserva) => mudar({ reserva })}
                  />
                </Field>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="pausada">{t("contas.editar.pausada")}</FieldLabel>
                    <FieldDescription>{t("contas.editar.pausadaDica")}</FieldDescription>
                  </FieldContent>
                  <Switch
                    id="pausada"
                    checked={r.pausada}
                    disabled={!pode}
                    onCheckedChange={(pausada) => mudar({ pausada })}
                  />
                </Field>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="teto">{t("contas.editar.teto")}</FieldLabel>
                    <FieldDescription>{t("contas.editar.tetoDica")}</FieldDescription>
                  </FieldContent>
                  <Switch
                    id="teto"
                    checked={r.tetoSemana != null}
                    disabled={!pode}
                    onCheckedChange={(v) => mudar({ tetoSemana: v ? 80 : null })}
                  />
                </Field>
                {r.tetoSemana != null ? (
                  <div className="flex items-center gap-3">
                    <Slider
                      value={[r.tetoSemana]}
                      min={10}
                      max={100}
                      step={5}
                      disabled={!pode}
                      onValueChange={(v) => mudar({ tetoSemana: v[0] ?? 80 })}
                      aria-label={t("contas.editar.teto")}
                    />
                    <span className="w-12 text-right text-sm tabular-nums">{fmtPct(r.tetoSemana, idioma)}</span>
                  </div>
                ) : null}
                {provedorDaConta(conta) === "claude" ? (
                  <>
                    <FieldSeparator />
                    <CampoModelo
                      valor={r.modelo}
                      invalido={modeloInvalido}
                      aoMudar={(modelo) => mudar({ modelo })}
                      desligado={!pode}
                    />
                  </>
                ) : null}
                <FieldSeparator />
                <Field>
                  <FieldLabel>{t("contas.editar.agenda")}</FieldLabel>
                  <FieldDescription>
                    {t("contas.editar.agendaDica")} {t("contas.agenda.fuso", { fuso: estado.config.fuso })}
                  </FieldDescription>
                  <EditorAgenda valor={r.agenda} aoMudar={(agenda) => mudar({ agenda })} desligado={!pode} />
                </Field>
              </FieldGroup>
            </div>
            <SheetFooter className="flex-row justify-end gap-2 border-t">
              <Button variant="outline" onClick={aoFechar}>
                {t("comum.cancelar")}
              </Button>
              <Button
                disabled={!pode || salvando || modeloInvalido}
                onClick={async () => {
                  setSalvando(true)
                  // a cor só vai quando mudou, e aí para todas as contas do workspace (pelo mesmo caminho de gravação)
                  const { cor, modelo, ...resto } = r
                  const mudouCor = indiceCor(cor) !== indiceCor(conta.cor)
                  // o modelo também só vai quando mudou: uma nuvem de antes da 0.6.0 recusa o campo
                  const novoModelo = normalizarModelo(modelo)
                  const mudouModelo = novoModelo !== conta.modelo
                  const [ok] = await acao(
                    async () => {
                      await fonte.salvarConta(conta.id, {
                        ...resto,
                        agenda: resto.agenda.filter((f) => f.dias.length > 0),
                        ...(mudouCor ? { cor } : {}),
                        ...(mudouModelo ? { modelo: novoModelo } : {}),
                      })
                      if (mudouCor)
                        for (const outra of workspace.contas)
                          if (outra.id !== conta.id) await fonte.salvarConta(outra.id, { cor })
                    },
                    t("contas.editar.salvo", { conta: conta.email })
                  )
                  setSalvando(false)
                  if (ok) aoFechar()
                }}
              >
                {salvando ? <Spinner /> : null}
                {t("comum.salvar")}
              </Button>
            </SheetFooter>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
