// Projetos (0.20.0, "Empresas" até a 0.20.1): o cadastro operacional. Escolhe o computador, o projeto à esquerda e edita
// tudo à direita, sem janela por cima: em quais computadores ele roda, conta, pasta e subprojetos. Cada subprojeto usa a
// conta do projeto ou uma própria. Salvar grava o que mudou (painel_unidade) e o projeto ou subprojeto passa a rodar só
// nas contas marcadas. Os números ficaram na tela de Uso. Nos nomes internos, projeto ainda é "empresa".

import * as React from "react"
import {
  ChevronRightIcon,
  FolderKanbanIcon,
  ImportIcon,
  InfoIcon,
  LaptopIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react"

import { BarraFable, BarraUso, NomeConta, SeloEstado } from "@/components/painel/conta"
import { AvisoPermissao, Pagina } from "@/components/painel/pagina"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Toggle } from "@/components/ui/toggle"
import { useAcao, useAgora, useConsulta, useDados, useEstado, usePermissao } from "@/dados/contexto"
import { estadoComputador, estadoConta, p5, p7, resetDe } from "@/dados/derivados"
import { ErroPainel } from "@/dados/fonte"
import { apagarNoCadastro, estadoGravacao, gravarCadastro, gravarPrioridades, ouvirGravacao } from "@/dados/gravacao"
import type {
  AgenteOpenBot,
  Computador,
  Conta,
  DadosEmpresas,
  PrioridadeProjeto,
  SecaoOpenBot,
  SessaoUso,
  TrilhaEmUso,
} from "@/dados/tipos"
import { useT } from "@/i18n"
import {
  adicionarTexto,
  agentesRecentes,
  agentesDoTexto,
  alternarAgente,
  avisoContas,
  classificadorDoRascunho,
  devolverAgente,
  filtrarLinhas,
  linhasDeAgentes,
  pastasManuais,
  type AvisoContas,
  type LinhaAgente,
  type Usado,
} from "@/lib/agentes"
import { recarregarPagina } from "@/lib/falha"
import {
  alteradas,
  alternarComputador,
  computadoresAtivos,
  contasDe,
  ligada,
  modoAlternado,
  ondeEsta,
  planoDeGravar,
  projetosEmTodos,
  rascunhoDe,
  rodaEm,
  rodaNoComputador,
  saemDaConta,
  temRegraEm,
  validar,
  type ErroCadastro,
  type UnidadeRascunho,
} from "@/lib/cadastro"
import { checarLigar, type AvisoLigar, type ContextoChecagem, type RecusaLigar } from "@/lib/checagem"
import { N_CORES } from "@/lib/cores"
import { comDemo } from "@/lib/demo"
import {
  contasParaMarcar,
  criarRodaEm,
  empresasForaNoAntigo,
  nomeUnidade as rotuloUnidade,
  versaoNum,
  type Classificar,
} from "@/lib/empresas"
import { fmtFuturo } from "@/lib/formato"
import {
  computadoresSemPrioridade,
  planoDePrioridade,
  prioridadeEfetiva,
  prioridadesMudadas,
  VERSAO_PRIORIDADE,
} from "@/lib/prioridade"
import { Link } from "@/lib/rota"
import {
  adicionarSecao,
  caminhoDaSecao,
  donoDaSecao,
  escolheSecoes,
  opcoesDeSecoes,
  rotuloDaSecao,
  VERSAO_SECOES,
  type OpcaoSecao,
} from "@/lib/secoes"
import { cn } from "@/lib/utils"

let ultimoNovo = 0
const idNovo = () => `novo-${++ultimoNovo}`

const CHIP =
  "h-auto min-h-7 max-w-full justify-start rounded-full px-3 py-1 font-normal text-muted-foreground whitespace-normal hover:text-foreground aria-pressed:border-primary aria-pressed:bg-primary/15 aria-pressed:text-foreground data-[state=on]:border-primary data-[state=on]:bg-primary/15"

/**
 * As pastas que a pessoa já usa naquele computador: agentes do OpenBot e sessões dos últimos 30 dias. 0.21.1: a pasta
 * de um agente vem com o nome dele.
 */
function sugestoesDe(
  sessoes: SessaoUso[] | null,
  computador: string,
  agentes: AgenteOpenBot[]
): { pasta: string; rotulo?: string }[] {
  const nomes = new Map<string, string>()
  for (const a of agentes) if (a.computadorId === computador && a.pasta && a.nome) nomes.set(a.pasta, a.nome)
  const todas = [
    ...agentes.filter((a) => a.computadorId === computador).map((a) => a.pasta),
    ...(sessoes ?? []).filter((s) => s.computadorId === computador).map((s) => s.pasta),
  ]
  return [...new Set(todas.filter(Boolean))]
    .sort()
    .slice(0, 100)
    .map((pasta) => ({ pasta, rotulo: nomes.get(pasta) }))
}

/** As pastas em uso nos computadores ativos (agentes do OpenBot e sessões recentes): a base do aviso de conta livre. */
function usadosDe(agentes: AgenteOpenBot[], sessoes: SessaoUso[] | null, ativos: string[]): Usado[] {
  const ativo = new Set(ativos)
  return [
    ...agentes.map((a) => ({ pasta: a.pasta, projeto: "", computadorId: a.computadorId })),
    ...(sessoes ?? []).map((s) => ({ pasta: s.pasta, projeto: s.projeto, computadorId: s.computadorId })),
  ].filter((x) => ativo.has(x.computadorId))
}

/** O que os campos de um projeto ou subprojeto precisam para ler e mudar o rascunho. */
export interface Edicao {
  lista: UnidadeRascunho[]
  contas: Conta[]
  computador: string
  nomeComputador: string
  /** Os computadores ativos: as opções de "Roda em" e onde cada conta está. */
  computadores: Computador[]
  /** As contas em uso pelos projetos separados, em cada computador. */
  trilhas: TrilhaEmUso[]
  /** O cadastro de antes de editar: diz quem perde a conta ao salvar. */
  antes: UnidadeRascunho[]
  sugestoes: { pasta: string; rotulo?: string }[]
  /** 0.21.1: os agentes do OpenBot de todos os computadores e onde cada pasta cai pelo rascunho. */
  agentes: AgenteOpenBot[]
  classificar: Classificar
  /** 0.22.0: a nuvem guarda as pastas da barra do OpenBot; as pastas deste computador, em árvore. */
  secoesNaNuvem: boolean
  opcoesSecoes: OpcaoSecao[]
  pode: boolean
  mudar: (id: string, campos: Partial<UnidadeRascunho>) => void
  /** Muda o rascunho inteiro: marcar um agente pode tirá-lo de outro projeto. */
  aplicar: (fazer: (atual: UnidadeRascunho[]) => UnidadeRascunho[]) => void
  marcarConta: (u: UnidadeRascunho, conta: string) => void
  alternar: (u: UnidadeRascunho) => void
  escolherComputadores: (u: UnidadeRascunho, computadores: string[] | null) => void
}

export default function Empresas() {
  const { t } = useT()
  const estado = useEstado()
  const { fonte } = useDados()
  const { pode: podeEscrever } = usePermissao()
  const acao = useAcao()
  const [intervalo] = React.useState(() => {
    const ate = new Date()
    const de = new Date(ate)
    de.setDate(de.getDate() - 30)
    return { de, ate }
  })
  const cadastro = useConsulta((f) => f.empresas(), [])
  const sessoes = useConsulta((f) => f.sessoes(intervalo), [intervalo])
  const dados = cadastro.dados
  const computadores = estado.computadores.filter((c) => !c.revogado)

  const [escolhido, setEscolhido] = React.useState<string | null>(null)
  const computador = computadores.find((c) => c.id === escolhido) ?? computadores[0] ?? null
  const base = React.useMemo(() => (dados ? rascunhoDe(dados) : []), [dados])
  const [rascunho, setRascunho] = React.useState<UnidadeRascunho[] | null>(null)
  // como o cadastro estava ao começar a editar: o que outra pessoa salvou nesse meio tempo não volta ao valor antigo
  // 0.21.2: com a revisão da leitura de onde ela saiu, que vai junto ao salvar (o banco recusa se o cadastro mudou)
  const [foto, setFoto] = React.useState<{ lista: UnidadeRascunho[]; revisao?: string } | null>(null)
  const referencia = foto?.lista ?? base
  const lista = rascunho ?? base
  const raizes = lista.filter((u) => !u.pai)
  const [selecionada, setSelecionada] = React.useState<string | null>(null)
  const [aberto, setAberto] = React.useState<string | null>(null)
  const [apagar, setApagar] = React.useState<string | null>(null)
  const [erro, setErro] = React.useState<ErroCadastro | null>(null)
  // 0.22.1 (item 5): por que o Salvar não ligou um projeto (a checagem automática, no lugar do ensaio manual)
  const [recusas, setRecusas] = React.useState<RecusaLigar[] | null>(null)
  const [salvando, setSalvando] = React.useState(false)
  // 0.21.2: o banco recusou a gravação por leitura velha; salvar de novo daria a mesma recusa, então o Salvar espera o
  // Descartar (o rascunho fica para a pessoa ver)
  const [recusado, setRecusado] = React.useState(false)
  // salvou: o rascunho fica na tela até a leitura nova chegar, para nada piscar com o valor de antes
  // ("parcial": o cadastro gravou e a prioridade foi recusada; segue como o salvo, mas a faixa não diz que tudo salvou)
  const [aguardando, setAguardando] = React.useState<{ versao: number; tipo: "salvo" | "parcial" | "incerto" } | null>(null)
  // a trava das gravações é da aba inteira: sair da tela e voltar não a solta, e o Alocar de Contas grava o mesmo cadastro
  const gravacao = React.useSyncExternalStore(
    React.useCallback((ouvir: () => void) => ouvirGravacao(fonte, ouvir), [fonte]),
    () => estadoGravacao(fonte),
    // o desenho fora do navegador (os testes das telas) pede a mesma leitura
    () => estadoGravacao(fonte)
  )
  const incerto = gravacao.incerto || aguardando?.tipo === "incerto"
  // a gravação foi começada antes de a tela montar de novo (saiu e voltou com o Salvar girando): espera a resposta
  const gravandoAntes = gravacao.emCurso > 0 && !salvando
  // enquanto grava, a tela não edita: o que entrasse agora sumiria quando a leitura nova chegasse
  const pode = podeEscrever && !salvando && !aguardando && !gravacao.incerto && gravacao.emCurso === 0
  // o que já foi criado numa gravação que parou no meio: tentar de novo não cria em dobro
  const criados = React.useRef(new Map<string, string>())
  // cadastro novo: marcar a primeira conta já liga, até a pessoa mexer na chave
  const [tocados, setTocados] = React.useState<ReadonlySet<string>>(() => new Set())

  const ativos = React.useMemo(
    () => estado.computadores.filter((c) => !c.revogado).map((c) => c.id),
    [estado.computadores]
  )
  const rodaAqui = (u: UnidadeRascunho) => !computador || rodaNoComputador(u, computador.id, ativos)
  // a lista mostra o que roda nesta aba, mais o escolhido: tirar este computador não faz o projeto sumir da tela
  const raizesAqui = raizes.filter((u) => u.id === selecionada || rodaAqui(u))
  const deFora = raizes.filter((u) => !rodaAqui(u))
  const empresa = raizesAqui.find((u) => u.id === selecionada) ?? raizesAqui[0] ?? null
  // 0.22.4: a prioridade conta como mudança (o Salvar aparece), mas grava à parte, depois do cadastro
  const mudanca = (alteradas(referencia, lista).length > 0 || prioridadesMudadas(referencia, lista).length > 0) && !aguardando

  // 0.21.1: onde cada pasta cai pelo rascunho e o aviso de conta livre, que muda na hora, antes de salvar
  const agentes = React.useMemo(() => agentesRecentes(dados?.agentes ?? []), [dados?.agentes])
  const classificar = React.useMemo(() => classificadorDoRascunho(lista, agentes), [lista, agentes])
  const usados = React.useMemo(
    () => usadosDe(agentes, sessoes.dados, ativos),
    [agentes, sessoes.dados, ativos]
  )
  const agora = useAgora(60_000)
  const aviso = React.useMemo(
    () => avisoContas(lista, estado.contas, (c) => estadoConta(c, estado.config, agora), usados, classificar, {
      agora, fuso: estado.config.fuso, computadores: estado.computadores, trilhas: dados?.trilhas ?? [],
      trilhasConhecidas: dados?.trilhasNaNuvem === true,
    }),
    [lista, estado.contas, estado.config, estado.computadores, dados?.trilhas, dados?.trilhasNaNuvem, agora, usados, classificar]
  )
  // 0.22.1: a checagem olha as contas e os computadores da última leitura completa (a tela só monta com ela, e uma
  // leitura que falha não troca o estado por uma lista vazia); o Salvar repete a conta na hora do clique
  const contextoChecagem = React.useCallback(
    (momento: Date): ContextoChecagem => ({
      contas: estado.contas,
      estadoDe: (c) => estadoConta(c, estado.config, momento),
      computadores: estado.computadores,
      agora: momento,
    }),
    [estado.contas, estado.config, estado.computadores]
  )
  const avisosLigar = React.useMemo(
    () => checarLigar(referencia, lista, contextoChecagem(agora)).avisos,
    [referencia, lista, contextoChecagem, agora]
  )

  const leituraAtualizada = !!aguardando && !cadastro.carregando && !cadastro.erro && !!dados &&
    cadastro.versaoConcluida >= aguardando.versao
  React.useEffect(() => {
    if (!aguardando || aguardando.tipo === "incerto" || !leituraAtualizada) return
    const ids = new Map(criados.current)
    const real = (id: string | null) => (id ? (ids.get(id) ?? id) : id)
    setSelecionada(real)
    setAberto(real)
    criados.current.clear()
    setTocados(new Set())
    setRascunho(null)
    setFoto(null)
    setAguardando(null)
  }, [aguardando, leituraAtualizada])

  // terminou bem uma gravação começada antes de a tela montar de novo: a leitura daqui pode ser de antes dela, então a
  // edição só volta com uma leitura nova (o mesmo caminho de depois de salvar)
  const confirmadasVistas = React.useRef(gravacao.confirmadas)
  React.useEffect(() => {
    if (gravacao.confirmadas === confirmadasVistas.current) return
    confirmadasVistas.current = gravacao.confirmadas
    if (salvando || aguardando) return
    const versao = cadastro.recarregar()
    // reação a uma mudança da trava da aba (loja de fora do React), junto com a leitura que ela pede; não é estado derivado
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAguardando({ versao, tipo: "salvo" })
  }, [gravacao.confirmadas, salvando, aguardando, cadastro])

  // 0.20.2 (pedido do Paulo, 24/11/2026): o botão diz em qual computador o projeto novo nasce (o da aba)
  const rotuloNovo =
    computador && dados?.computadoresNaNuvem !== false
      ? t("empresas.op.novaEmpresaEm", { computador: computador.nome })
      : t("empresas.op.novaEmpresa")

  const indisponivel = cadastro.erro instanceof ErroPainel && cadastro.erro.codigo === "indisponivel"
  if (indisponivel && !aguardando)
    return (
      <Pagina titulo={t("menu.secoes.empresas")}>
        <Alert>
          <InfoIcon />
          <AlertTitle>{t("empresas.indisponivel.titulo")}</AlertTitle>
          <AlertDescription>{t("empresas.indisponivel.texto")}</AlertDescription>
        </Alert>
      </Pagina>
    )

  const editar = (fazer: (atual: UnidadeRascunho[]) => UnidadeRascunho[]) => {
    setErro(null)
    setRecusas(null)
    setFoto((f) => f ?? { lista: base, revisao: dados?.revisao })
    setRascunho((r) => fazer(r ?? base))
  }
  const mudar = (id: string, campos: Partial<UnidadeRascunho>) =>
    editar((atual) => atual.map((u) => (u.id === id ? { ...u, ...campos } : u)))
  const alternar = (u: UnidadeRascunho) => {
    setTocados((x) => new Set(x).add(u.id))
    mudar(u.id, { modo: modoAlternado(u, lista) })
  }
  const marcarConta = (u: UnidadeRascunho, conta: string) => {
    const marcando = !u.contas.includes(conta)
    const contas = marcando ? [...u.contas, conta] : u.contas.filter((c) => c !== conta)
    const ligar = marcando && u.novo && !tocados.has(u.id) && !ligada(u, lista)
    mudar(u.id, { contas, ...(ligar ? { modo: modoAlternado(u, lista) } : {}) })
  }
  const novaEmpresa = () => {
    const id = idNovo()
    // nasce só neste computador; com a nuvem antiga fica sem a escolha
    const onde = dados?.computadoresNaNuvem && computador ? { computadores: [computador.id] } : {}
    editar((atual) => [
      ...atual,
      {
        id,
        novo: true,
        nome: "",
        pai: null,
        cor: atual.length % N_CORES,
        modo: "desligado",
        contas: [],
        pastas: [],
        titulos: [],
        ...onde,
        ...(dados?.prioridadeNaNuvem ? { prioridade: null } : {}),
      },
    ])
    setSelecionada(id)
    setAberto(null)
    setApagar(null)
  }
  const escolherComputadores = (u: UnidadeRascunho, escolha: string[] | null) => {
    mudar(u.id, { computadores: escolha })
    // fica na tela mesmo que este computador tenha saído da escolha
    setSelecionada(u.id)
  }
  const trazer = (u: UnidadeRascunho) => {
    if (!computador) return
    escolherComputadores(u, [...(u.computadores ?? []).filter((c) => ativos.includes(c)), computador.id])
    setAberto(null)
    setApagar(null)
  }
  const trocarComputador = (id: string) => {
    setEscolhido(id)
    const atual = raizes.find((u) => u.id === selecionada)
    if (atual && !rodaNoComputador(atual, id, ativos)) {
      setSelecionada(null)
      setAberto(null)
      setApagar(null)
    }
  }
  const novoProjeto = (e: UnidadeRascunho) => {
    const id = idNovo()
    editar((atual) => [
      ...atual,
      {
        id, novo: true, nome: "", pai: e.id, cor: e.cor, modo: null, contas: [], pastas: [], titulos: [],
        ...(dados?.prioridadeNaNuvem ? { prioridade: null } : {}),
      },
    ])
    setAberto(id)
    setApagar(null)
  }
  const descartar = () => {
    setRecusado(false)
    setRascunho(null)
    setFoto(null)
    setErro(null)
    setRecusas(null)
    setApagar(null)
    setTocados(new Set())
  }
  const salvar = async () => {
    if (!pode) return
    const problema = validar(lista, alteradas(referencia, lista))
    setErro(problema)
    setRecusas(null)
    if (problema) {
      const u = lista.find((x) => x.id === problema.id)
      setSelecionada(u?.pai ?? problema.id)
      if (u?.pai) setAberto(u.id)
      return
    }
    // 0.22.1: ligar um projeto que não teria como rodar não grava; a barra diz o motivo e a tela abre o projeto
    const { recusas: novas } = checarLigar(referencia, lista, contextoChecagem(new Date()))
    if (novas.length) {
      setRecusas(novas)
      const u = lista.find((x) => x.id === novas[0]!.unidade)
      setSelecionada(u?.pai ?? novas[0]!.unidade)
      if (u?.pai) setAberto(u.id)
      return
    }
    setSalvando(true)
    setApagar(null)
    let recusaConfirmada = false
    let mudou = false
    // 0.22.4: o cadastro (ou outra prioridade) gravou e uma prioridade foi recusada: a tela relê (o que gravou aparece) em
    // vez de manter um rascunho que o banco recusaria pela revisão velha
    let soPrioridadeRecusada = false
    const [ok] = await acao(async () => {
      const passos = planoDeGravar(referencia, lista).map((passo) => {
        const id = criados.current.get(passo.id) ?? (passo.novo ? null : passo.id)
        const { pai, ...resto } = passo.campos
        const campos = id ? resto : { ...resto, ...(pai ? { pai: criados.current.get(pai) ?? pai } : {}) }
        return { ref: passo.id, id, campos }
      })
      // numa transação só: mover uma pasta entre empresas não deixa a pasta sem dono se o segundo passo for recusado
      if (passos.length) {
        try {
          // pela trava da aba: sem resposta comprovada, nada mais grava o cadastro aqui até recarregar a página
          // a revisão é a da leitura de onde a edição saiu (a da tela, se nada foi editado): a leitura velha é recusada
          const novos = await gravarCadastro(fonte, passos, foto ? foto.revisao : dados?.revisao)
          for (const [ref, id] of Object.entries(novos)) criados.current.set(ref, id)
        } catch (e) {
          recusaConfirmada = e instanceof ErroPainel && e.recusaConfirmada
          mudou = e instanceof ErroPainel && e.codigo === "cadastro_mudou"
          throw e
        }
      }
      // 0.22.4: depois do cadastro (o projeto novo já tem id), pela mesma trava
      const prioridades = planoDePrioridade(referencia, lista, criados.current)
      if (prioridades.length) {
        // cada prioridade grava sozinha: a recusa de uma depois de outra gravada também relê
        let gravadas = 0
        try {
          await gravarPrioridades(fonte, prioridades, () => gravadas++)
        } catch (e) {
          recusaConfirmada = e instanceof ErroPainel && e.recusaConfirmada
          soPrioridadeRecusada = recusaConfirmada && (passos.length > 0 || gravadas > 0)
          throw e
        }
      }
    }, t("empresas.op.salvo"))
    setSalvando(false)
    // o banco recusou por leitura velha: o rascunho fica, e a tela lê de novo para o Descartar voltar ao cadastro atual
    if (mudou) {
      setRecusado(true)
      cadastro.recarregar()
    }
    if (ok || !recusaConfirmada || soPrioridadeRecusada) {
      const versao = cadastro.recarregar()
      setAguardando({ versao, tipo: ok ? "salvo" : soPrioridadeRecusada ? "parcial" : "incerto" })
    }
  }
  // o projeto já está na nuvem (ou foi criado numa gravação que parou no meio): apagar é uma gravação
  const salvoNaNuvem = (u: UnidadeRascunho) => criados.current.get(u.id) ?? (u.novo ? null : u.id)
  // 0.21.2: com mudança sem salvar, apagar um projeto salvo mudaria o cadastro por baixo do rascunho, e o Salvar dele
  // seria recusado pela revisão velha; a pessoa salva ou descarta antes (no desenho basta o "novo": a gravação em lote é
  // tudo ou nada, então o projeto novo só ganha id real junto com o fim do rascunho; o clique confere também os criados)
  const bloqueioApagar = (u: UnidadeRascunho) =>
    !u.novo && mudanca ? t(recusado ? "empresas.op.apagarDepoisDeRecusa" : "empresas.op.apagarComMudanca") : undefined
  const confirmarApagar = async (u: UnidadeRascunho) => {
    if (!pode) return
    const id = salvoNaNuvem(u)
    if (id) {
      if (mudanca) return
      let recusaConfirmada = false
      let mudou = false
      // como o salvar: a gravação é desta tela (o aviso de "gravação feita antes" e a leitura dele ficam de fora)
      setSalvando(true)
      // pela trava da aba e com a revisão da leitura que a tela mostra: a leitura velha é recusada pelo banco
      const [ok] = await acao(async () => {
        try {
          await apagarNoCadastro(fonte, id, foto ? foto.revisao : dados?.revisao)
        } catch (e) {
          recusaConfirmada = e instanceof ErroPainel && e.recusaConfirmada
          mudou = e instanceof ErroPainel && e.codigo === "cadastro_mudou"
          // sem rascunho para descartar: o aviso diz que a tela foi atualizada e é só apagar de novo
          if (mudou) throw new ErroPainel("cadastro_mudou_apagar", (e as ErroPainel).message, true)
          throw e
        }
      }, t("empresas.op.apagado"))
      setSalvando(false)
      setApagar(null)
      // recusado por leitura velha, sem mudança na tela: solta a foto velha (que mandaria a mesma revisão de novo) e lê
      if (mudou) {
        setRascunho(null)
        setFoto(null)
        setTocados(new Set())
        cadastro.recarregar()
      }
      // apagou (ou não se sabe): a tela volta como depois de salvar, só com a leitura nova
      if (ok || !recusaConfirmada) {
        if (aberto === u.id) setAberto(null)
        const versao = cadastro.recarregar()
        setAguardando({ versao, tipo: ok ? "salvo" : "incerto" })
      }
      return
    }
    // pelo editar: a recusa e o erro do rascunho de antes saem junto com o projeto novo
    editar((r) => r.filter((x) => x.id !== u.id && x.pai !== u.id))
    setApagar(null)
    if (aberto === u.id) setAberto(null)
  }

  const edicao: Edicao | null =
    dados && computador
      ? {
          lista,
          contas: estado.contas,
          computador: computador.id,
          nomeComputador: computador.nome,
          computadores,
          trilhas: dados.trilhas,
          antes: referencia,
          sugestoes: sugestoesDe(sessoes.dados, computador.id, agentes),
          agentes,
          classificar,
          secoesNaNuvem: dados.secoesNaNuvem === true,
          opcoesSecoes: opcoesDeSecoes(dados.secoes ?? [], agentes, computador.id, t("empresas.op.secaoSemNome")),
          pode,
          mudar,
          aplicar: editar,
          marcarConta,
          alternar,
          escolherComputadores,
        }
      : null

  const barraSalvar =
    mudanca || erro || recusas ? (
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t bg-card/95 px-4 py-3 backdrop-blur">
        <div className="flex min-w-0 flex-col gap-0.5">
          {recusas ? (
            <div role="alert" className="flex flex-col gap-0.5 text-sm text-erro">
              {recusas.map((r, i) => (
                <p key={i}>{textoRecusa(r, lista, estado.contas, t)}</p>
              ))}
              {/* a recusa não grava nada: diz isso junto, para ninguém achar que o resto foi salvo */}
              <p className="text-xs text-muted-foreground">{t("empresas.op.naoSalvas")}</p>
            </div>
          ) : (
            <p className={cn("text-sm", (erro || recusado) && "text-erro")} role={erro || recusado ? "alert" : undefined}>
              {erro ? textoErro(erro, t, dados?.secoes) : recusado ? t("erros.cadastro_mudou") : t("empresas.op.naoSalvas")}
            </p>
          )}
          {aviso && mudanca ? <p className="text-xs text-atencao">{t("empresas.agentes.avisoAoSalvar")}</p> : null}
        </div>
        <div className="ml-auto flex gap-1.5">
          <Button size="sm" variant="ghost" disabled={salvando} onClick={descartar}>
            {t("empresas.op.descartar")}
          </Button>
          <Button size="sm" disabled={salvando || !pode || recusado} onClick={() => void salvar()}>
            {salvando ? <Spinner /> : null}
            {t("empresas.op.salvar")}
          </Button>
        </div>
      </div>
    ) : null

  return (
    <Pagina
      titulo={t("menu.secoes.empresas")}
      descricao={t("empresas.op.subtitulo")}
      acoes={
        <div className="flex flex-wrap items-center gap-1.5">
          {edicao && deFora.length ? <TrazerProjeto fora={deFora} pode={pode} aoTrazer={trazer} /> : null}
          <Button size="sm" className="max-w-full" disabled={!pode || !edicao} onClick={novaEmpresa}>
            <PlusIcon />
            <span className="truncate">{rotuloNovo}</span>
          </Button>
        </div>
      }
    >
      <AvisoPermissao />
      {aguardando || incerto || gravandoAntes ? (
        <Alert role="status">
          <AlertTitle>{t(
            incerto ? "empresas.op.incertoAtualizar"
              : aguardando?.tipo === "parcial" ? "empresas.op.parcialAtualizar"
              : aguardando ? "empresas.op.salvoAtualizar" : "empresas.op.gravandoAntes"
          )}</AlertTitle>
          {incerto ? (
            // incerto não volta a editar nesta aba (nem com a leitura de volta): a saída é recarregar e conferir
            <AlertDescription><Button size="sm" variant="outline" onClick={() => recarregarPagina()}>
              {t("app.recarregar")}
            </Button></AlertDescription>
          ) : aguardando && cadastro.erro && !cadastro.carregando ? (
            <AlertDescription><Button size="sm" variant="outline" onClick={() => {
              const versao = cadastro.recarregar()
              setAguardando((a) => a && { ...a, versao })
            }}>{t("empresas.op.tentarAtualizar")}</Button></AlertDescription>
          ) : null}
        </Alert>
      ) : null}
      {dados ? <Avisos dados={dados} /> : null}
      {dados ? <AvisoEmTodos lista={base} ativos={ativos} /> : null}
      {aviso ? <AvisoContasLivres aviso={aviso} /> : null}
      {mudanca && avisosLigar.length ? <AvisoAoLigar avisos={avisosLigar} lista={lista} contas={estado.contas} /> : null}

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold tracking-[0.14em] text-primary uppercase">
          {t("empresas.op.computador")}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {computadores.length ? (
            <Tabs value={computador?.id ?? ""} onValueChange={trocarComputador} className="max-w-full min-w-0">
              <TabsList className="h-auto max-w-full flex-wrap justify-start">
                {computadores.map((c) => (
                  <TabsTrigger key={c.id} value={c.id} className="h-8 flex-none px-3">
                    <LaptopIcon />
                    {c.nome}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          ) : null}
          <Button
            asChild
            size={computadores.length ? "icon" : "sm"}
            variant="outline"
            className={computadores.length ? "size-8" : undefined}
          >
            <Link href={comDemo("/computadores")} aria-label={t("empresas.op.adicionarComputador")}>
              <PlusIcon />
              {computadores.length ? null : t("empresas.op.adicionarComputador")}
            </Link>
          </Button>
        </div>
      </div>

      {!dados ? (
        <Skeleton className="h-64 w-full rounded-3xl" />
      ) : !edicao ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LaptopIcon />
            </EmptyMedia>
            <EmptyTitle>{t("empresas.op.semComputador")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : !empresa ? (
        <>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FolderKanbanIcon />
              </EmptyMedia>
              <EmptyTitle>{t(raizes.length ? "empresas.op.semProjetoAqui" : "empresas.op.semEmpresa")}</EmptyTitle>
              {raizes.length ? <EmptyDescription>{t("empresas.op.semProjetoAquiTexto")}</EmptyDescription> : null}
            </EmptyHeader>
            <EmptyContent>
              <div className="flex flex-wrap justify-center gap-1.5">
                <Button size="sm" className="max-w-full" disabled={!pode} onClick={novaEmpresa}>
                  <PlusIcon />
                  <span className="truncate">{rotuloNovo}</span>
                </Button>
                {deFora.length ? <TrazerProjeto fora={deFora} pode={pode} aoTrazer={trazer} /> : null}
              </div>
            </EmptyContent>
          </Empty>
          {barraSalvar ? <div className="overflow-clip rounded-3xl border bg-card">{barraSalvar}</div> : null}
        </>
      ) : (
        <div className="grid grid-cols-1 items-start gap-3.5 md:grid-cols-[232px_minmax(0,1fr)]">
          <ListaEmpresas
            raizes={raizesAqui}
            lista={lista}
            atual={empresa.id}
            computador={edicao.computador}
            ativos={ativos}
            aoEscolher={(id) => {
              setSelecionada(id)
              setAberto(null)
              setApagar(null)
            }}
          />
          <section
            key={`${empresa.id}:${edicao.computador}`}
            className="min-w-0 animate-in overflow-clip rounded-3xl border bg-card duration-300 fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none"
          >
            <div className="flex items-center gap-2.5 border-b bg-gradient-to-r from-primary/20 via-primary/5 to-transparent p-4">
              <span className="hidden size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground sm:grid">
                <FolderKanbanIcon className="size-4" />
              </span>
              <Input
                aria-label={t("empresas.op.nomeEmpresa")}
                placeholder={t("empresas.op.nomeEmpresa")}
                maxLength={60}
                disabled={!pode}
                value={empresa.nome}
                onChange={(ev) => mudar(empresa.id, { nome: ev.target.value })}
                className="h-9 min-w-0 flex-1 border-transparent bg-transparent px-2 text-lg font-semibold tracking-tight shadow-none hover:border-input focus-visible:border-input dark:bg-transparent"
              />
              <label className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
                <span className="hidden sm:inline">{rotuloModo(empresa, lista, t)}</span>
                <Switch
                  aria-label={t("empresas.op.ligar", { nome: empresa.nome })}
                  disabled={!pode}
                  checked={ligada(empresa, lista)}
                  onCheckedChange={() => alternar(empresa)}
                />
              </label>
              <Button
                size="icon"
                variant="ghost"
                className="size-8 shrink-0 text-muted-foreground"
                disabled={!pode}
                aria-label={t("empresas.op.apagarEmpresaBotao")}
                onClick={() => setApagar(empresa.id)}
              >
                <Trash2Icon />
              </Button>
            </div>

            <div className="flex flex-col gap-4 p-4">
              {apagar === empresa.id ? (
                <ConfirmaApagar
                  u={empresa}
                  bloqueio={bloqueioApagar(empresa)}
                  aoCancelar={() => setApagar(null)}
                  aoConfirmar={() => confirmarApagar(empresa)}
                />
              ) : null}
              <Campos u={empresa} e={edicao} />
              <div className="flex flex-col gap-2">
                <Rotulo>{t("empresas.op.projetos")}</Rotulo>
                <div className="flex flex-col gap-1 rounded-2xl border bg-muted/30 p-1">
                  {lista
                    .filter((p) => p.pai === empresa.id)
                    .map((p) => (
                      <LinhaProjeto
                        key={p.id}
                        p={p}
                        e={edicao}
                        aberto={aberto === p.id}
                        apagando={apagar === p.id}
                        aoAbrir={() => {
                          setAberto(aberto === p.id ? null : p.id)
                          setApagar(null)
                        }}
                        aoApagar={() => setApagar(p.id)}
                        aoCancelarApagar={() => setApagar(null)}
                        aoConfirmarApagar={() => confirmarApagar(p)}
                        bloqueioApagar={bloqueioApagar(p)}
                      />
                    ))}
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full rounded-xl border-dashed text-muted-foreground"
                    disabled={!pode}
                    onClick={() => novoProjeto(empresa)}
                  >
                    <PlusIcon />
                    {t("empresas.op.novoProjeto")}
                  </Button>
                </div>
              </div>
            </div>

            {barraSalvar}
          </section>
        </div>
      )}
    </Pagina>
  )
}

type Traduzir = ReturnType<typeof useT>["t"]

/** 0.22.0: a regra de pasta do OpenBot que pega o agente aparece pelo caminho da pasta, não pelo id. */
function regraNaTela(regra: string, u: UnidadeRascunho, e: Edicao, t: Traduzir): string {
  const secao = u.titulos.some((r) => r.tipo === "secao" && r.padrao.trim() === regra && r.computador === e.computador)
  return secao ? t("empresas.op.secaoRegra", { pasta: rotuloDaSecao(regra, e.opcoesSecoes).texto }) : regra
}

function textoErro(erro: ErroCadastro, t: Traduzir, secoes: SecaoOpenBot[] = []): string {
  // 0.22.0: a pasta do OpenBot aparece pelo caminho, não pelo id
  const pasta =
    erro.chave === "erroSecao" && erro.pasta ? caminhoDaSecao(erro.pasta, secoes, t("empresas.op.secaoSemNome")) : (erro.pasta ?? "")
  return t(`empresas.op.${erro.chave}`, { nome: erro.nome ?? "", pasta, dono: erro.dono ?? "" })
}

function nomeDaUnidade(id: string, lista: UnidadeRascunho[], t: Traduzir): string {
  const u = lista.find((x) => x.id === id)
  return u?.nome.trim() || t(u?.pai ? "empresas.op.novoProjeto" : "empresas.op.novaEmpresa")
}

function nomeDaConta(id: string, contas: Conta[]): string {
  return contas.find((c) => c.id === id)?.email ?? id.slice(0, 8)
}

/** 0.22.1: o motivo de o Salvar não ligar, com o nome do projeto, as contas e o computador. */
function textoRecusa(r: RecusaLigar, lista: UnidadeRascunho[], contas: Conta[], t: Traduzir): string {
  const nome = nomeDaUnidade(r.unidade, lista, t)
  // o "Roda em" é o da empresa: o subprojeto não tem o seu
  const pai = lista.find((x) => x.id === r.unidade)?.pai
  const empresa = pai ? nomeDaUnidade(pai, lista, t) : nome
  if (r.tipo === "semComputador") return t("empresas.op.recusaSemComputador", { nome, empresa })
  if (r.tipo === "computadorSemEspera") {
    const versao = r.versao?.trim() || t("empresas.op.versaoDesconhecida")
    return t("empresas.op.recusaComputador", { nome, computador: r.computador, versao, empresa })
  }
  const lidas = r.contas
    .map((x) => {
      const motivo = x.motivo === "sumiu" ? t("empresas.op.contaRemovida") : t(`estadoConta.${x.motivo}`)
      // "conta: motivo", sem parêntese dentro do parêntese do texto da recusa
      return `${nomeDaConta(x.id, contas)}: ${motivo}`
    })
    .join("; ")
  return t("empresas.op.recusaSemConta", { nome, contas: lidas })
}

function textoAvisoLigar(a: AvisoLigar, lista: UnidadeRascunho[], contas: Conta[], t: Traduzir): string {
  const nome = nomeDaUnidade(a.unidade, lista, t)
  if (a.tipo === "esperam") return t("empresas.op.ligarEsperam", { nome })
  return t("empresas.op.ligarTrocam", { nome, computador: a.computador, conta: nomeDaConta(a.contaId, contas) })
}

/** 0.22.1: o que muda para as conversas ao ligar, antes de salvar (sem ninguém rodar ensaio). */
export function AvisoAoLigar({ avisos, lista, contas }: { avisos: AvisoLigar[]; lista: UnidadeRascunho[]; contas: Conta[] }) {
  const { t } = useT()
  return (
    <Alert role="status">
      <InfoIcon />
      <AlertTitle>{t("empresas.op.ligarTitulo")}</AlertTitle>
      <AlertDescription>
        <ul className="list-disc pl-4">
          {avisos.map((a, i) => (
            <li key={i}>{textoAvisoLigar(a, lista, contas, t)}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  )
}

function rotuloModo(u: UnidadeRascunho, lista: UnidadeRascunho[], t: Traduzir): string {
  if (ligada(u, lista)) return t("empresas.op.ligado")
  return u.modo === "sombra" ? t("empresas.op.sombra") : t("empresas.op.desligado")
}

function Rotulo({ children }: { children: React.ReactNode }) {
  return <span className="text-xs font-semibold tracking-[0.14em] text-primary uppercase">{children}</span>
}

/**
 * Projeto salvo para rodar em todos os computadores (o que veio de antes da 0.20.1): vale também no computador que for
 * ligado depois. O aviso diz quais são e como separar (0.20.2, pedido do Paulo de 24/11/2026). Com um computador só,
 * "todos" é ele, e não há o que separar.
 */
export function AvisoEmTodos({ lista, ativos }: { lista: UnidadeRascunho[]; ativos: string[] }) {
  const { t, tn } = useT()
  const emTodos = projetosEmTodos(lista, ativos)
  if (!emTodos.length) return null
  return (
    <Alert>
      <InfoIcon />
      <AlertTitle>{tn("empresas.projetos.emTodosTitulo", emTodos.length)}</AlertTitle>
      <AlertDescription>
        {t("empresas.projetos.emTodosTexto", { projetos: emTodos.map((u) => rotuloUnidade(u, lista)).join(", ") })}
      </AlertDescription>
    </Alert>
  )
}

/** Só aparece quando há o que dizer: computador atrasado e o que o modo teste faria. */
function Avisos({ dados }: { dados: DadosEmpresas }) {
  const { t, tn } = useT()
  const estado = useEstado()
  const fora = React.useMemo(() => empresasForaNoAntigo(dados), [dados])
  const roda = React.useMemo(() => criarRodaEm(dados), [dados])
  // só o computador atrasado em que algum desses projetos roda: nos outros a nuvem nem manda o projeto
  const atras = estado.computadores.filter(
    (c) => !c.revogado && versaoNum(c.versao) < versaoNum("0.19.0") && fora.some((e) => roda(e.id, c.id))
  )
  const mostraAtraso = fora.length > 0 && atras.length > 0
  if (!mostraAtraso && dados.sombras.length === 0) return null
  const nomeUnidade = (id: string) => {
    const u = dados.empresas.find((x) => x.id === id)
    if (!u) return id.slice(0, 8)
    const pai = u.pai ? dados.empresas.find((x) => x.id === u.pai) : null
    return pai ? `${pai.nome} / ${u.nome}` : u.nome
  }
  const nomeConta = (id: string | null) => {
    if (!id) return t("empresas.projetos.nenhuma")
    const c = estado.contas.find((x) => x.id === id)
    return c ? <NomeConta conta={c} /> : id.slice(0, 8)
  }
  const nomePc = (id: string) => estado.computadores.find((c) => c.id === id)?.nome ?? id.slice(0, 8)
  return (
    <div className="flex flex-col gap-3">
      {mostraAtraso ? (
        <Alert>
          <InfoIcon />
          <AlertTitle>{t("empresas.projetos.atrasTitulo")}</AlertTitle>
          <AlertDescription>
            {t("empresas.projetos.atrasTexto", {
              computadores: atras.map((c) => `${c.nome} (${c.versao || "?"})`).join(", "),
              empresas: fora.map((e) => nomeUnidade(e.id)).join(", "),
            })}
          </AlertDescription>
        </Alert>
      ) : null}
      {dados.sombras.length > 0 ? (
        <div className="flex flex-col gap-1.5 rounded-2xl border bg-muted/30 p-3">
          <p className="text-sm font-medium">{t("empresas.projetos.sombraTitulo")}</p>
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {dados.sombras.map((s) => (
              <li key={`${s.computadorId}:${s.empresaId}`} className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="font-medium text-foreground">{nomeUnidade(s.empresaId)}</span>
                <span>{t("empresas.projetos.sombraEm", { computador: nomePc(s.computadorId) })}</span>
                <span>{t("empresas.projetos.sombraUsaria")}</span>
                {nomeConta(s.contaId)}
                <span>{t("empresas.projetos.sombraAgora")}</span>
                {nomeConta(s.emUso)}
                {s.trocas > 0 ? <span>· {tn("empresas.projetos.sombraTrocas", s.trocas)}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

/** Acrescenta a este computador um projeto que hoje roda só em outros. */
function TrazerProjeto({
  fora,
  pode,
  aoTrazer,
}: {
  fora: UnidadeRascunho[]
  pode: boolean
  aoTrazer: (u: UnidadeRascunho) => void
}) {
  const { t } = useT()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={!pode}>
          <ImportIcon />
          {t("empresas.op.trazerDeOutro")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {fora.map((u) => (
          <DropdownMenuItem key={u.id} onSelect={() => aoTrazer(u)}>
            {u.nome || t("empresas.op.novaEmpresa")}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ListaEmpresas({
  raizes,
  lista,
  atual,
  computador,
  ativos,
  aoEscolher,
}: {
  raizes: UnidadeRascunho[]
  lista: UnidadeRascunho[]
  atual: string
  computador: string
  ativos: string[]
  aoEscolher: (id: string) => void
}) {
  const { t, tn } = useT()
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-3xl border bg-muted/30 p-1.5">
      {raizes.map((e) => {
        const projetos = lista.filter((p) => p.pai === e.id).length
        const aqui = rodaNoComputador(e, computador, ativos)
        // a bolinha verde só quando roda mesmo neste computador: o projeto sem computador ativo aparece, mas não roda
        const naLista = computadoresAtivos(e, ativos)
        const deVerdade = naLista == null || naLista.includes(computador)
        const comPasta = rodaEm(e, lista, computador)
        return (
          <button
            key={e.id}
            type="button"
            aria-current={e.id === atual ? "true" : undefined}
            onClick={() => aoEscolher(e.id)}
            className={cn(
              "flex w-full min-w-0 items-center gap-2.5 rounded-[1.25rem] border border-transparent px-3 py-2.5 text-left transition-colors outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50",
              e.id === atual && "border-primary/60 bg-card hover:bg-card"
            )}
          >
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-full bg-border",
                ligada(e, lista) && deVerdade && comPasta && "bg-ok ring-[3px] ring-ok/20"
              )}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{e.nome || t("empresas.op.novaEmpresa")}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {!aqui
                  ? t("empresas.op.naoRodaAqui")
                  : !comPasta
                    ? t("empresas.op.semPasta")
                    : projetos
                    ? tn("empresas.op.projetosQtd", projetos)
                    : t("empresas.op.semProjetos")}
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

function ConfirmaApagar({
  u,
  bloqueio,
  aoCancelar,
  aoConfirmar,
}: {
  u: UnidadeRascunho
  /** 0.21.2: por que não dá para apagar agora (mudança sem salvar); o botão fica desligado */
  bloqueio?: string
  aoCancelar: () => void
  aoConfirmar: () => Promise<void>
}) {
  const { t } = useT()
  const [ocupado, setOcupado] = React.useState(false)
  const nome = u.nome || t(u.pai ? "empresas.op.novoProjeto" : "empresas.op.novaEmpresa")
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-erro-borda bg-erro-fundo px-3 py-2 text-sm"
    >
      <span className="min-w-0">
        {t(u.pai ? "empresas.op.apagarTitulo" : "empresas.op.apagarComProjetos", { nome })}
        {bloqueio ? <span className="block text-xs text-muted-foreground">{bloqueio}</span> : null}
      </span>
      <div className="flex gap-1.5">
        <Button size="sm" variant="ghost" disabled={ocupado} onClick={aoCancelar}>
          {t("comum.cancelar")}
        </Button>
        <Button
          size="sm"
          variant="destructive"
          disabled={ocupado || !!bloqueio}
          onClick={async () => {
            setOcupado(true)
            await aoConfirmar()
            setOcupado(false)
          }}
        >
          {ocupado ? <Spinner /> : null}
          {t("empresas.op.apagar")}
        </Button>
      </div>
    </div>
  )
}

function LinhaProjeto({
  p,
  e,
  aberto,
  apagando,
  aoAbrir,
  aoApagar,
  aoCancelarApagar,
  aoConfirmarApagar,
  bloqueioApagar,
}: {
  p: UnidadeRascunho
  e: Edicao
  aberto: boolean
  apagando: boolean
  aoAbrir: () => void
  aoApagar: () => void
  aoCancelarApagar: () => void
  aoConfirmarApagar: () => Promise<void>
  bloqueioApagar?: string
}) {
  const { t } = useT()
  const primeira = e.contas.find((c) => c.id === p.contas[0])
  const conta = p.contas.length
    ? `${primeira?.email ?? ""}${p.contas.length > 1 ? ` +${p.contas.length - 1}` : ""}`
    : t("empresas.op.contaDaEmpresaCurta")
  const aqui = temRegraEm(p, e.computador)
  return (
    <div className={cn("min-w-0 rounded-xl border border-transparent", aberto && "border-border bg-card")}>
      <div className="flex min-w-0 items-center gap-2 pr-2.5">
        <button
          type="button"
          aria-expanded={aberto}
          onClick={aoAbrir}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2.5 py-2 text-left outline-none hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <ChevronRightIcon
            className={cn("size-4 shrink-0 text-muted-foreground transition-transform", aberto && "rotate-90")}
          />
          <span className="max-w-[45%] shrink-0 truncate text-sm font-semibold">
            {p.nome || t("empresas.op.novoProjeto")}
          </span>
          <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground sm:block">
            {conta}
            {aqui ? "" : ` · ${t("empresas.op.semPasta").toLowerCase()}`}
          </span>
        </button>
        <Switch
          aria-label={t("empresas.op.ligar", { nome: p.nome || t("empresas.op.novoProjeto") })}
          disabled={!e.pode}
          checked={ligada(p, e.lista)}
          onCheckedChange={() => e.alternar(p)}
        />
      </div>
      {aberto ? (
        <div className="flex flex-col gap-3.5 px-3 pt-1.5 pb-3">
          <div className="flex flex-col gap-2">
            <Rotulo>{t("empresas.op.nome")}</Rotulo>
            <Input
              aria-label={t("empresas.op.nomeProjeto")}
              maxLength={60}
              disabled={!e.pode}
              value={p.nome}
              onChange={(ev) => e.mudar(p.id, { nome: ev.target.value })}
            />
          </div>
          <Campos u={p} e={e} />
          {apagando ? (
            <ConfirmaApagar u={p} bloqueio={bloqueioApagar} aoCancelar={aoCancelarApagar} aoConfirmar={aoConfirmarApagar} />
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="w-fit text-muted-foreground"
              disabled={!e.pode}
              onClick={aoApagar}
            >
              <Trash2Icon />
              {t("empresas.op.apagarProjetoBotao")}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  )
}

/** Em quais computadores o projeto roda. O subprojeto segue o projeto; com a nuvem antiga, a escolha não aparece. */
export function RodaEm({ u, e }: { u: UnidadeRascunho; e: Edicao }) {
  const { t } = useT()
  if (u.pai || u.computadores === undefined) return null
  const escolha = u.computadores
  const todos = escolha === null
  const ids = e.computadores.map((c) => c.id)
  const aviso = todos
    ? null
    : !escolha.length
      ? t("empresas.op.erroComputador", { nome: u.nome.trim() || t("empresas.op.novaEmpresa") })
      : !escolha.some((c) => ids.includes(c))
        ? t("empresas.op.semComputadorAtivo")
        : null
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Rotulo>{t("empresas.op.rodaEm")}</Rotulo>
      <div className="flex flex-wrap gap-1.5">
        {/* 0.20.2 (pedido do Paulo, 24/11/2026): projeto roda por computador. "Todos" só aparece, marcado, no projeto
            que já rodava em todos, para mostrar o que vale hoje; tocar nele deixa só este computador */}
        {todos ? (
          <Toggle
            variant="outline"
            size="sm"
            className={CHIP}
            disabled={!e.pode}
            pressed
            onPressedChange={() => e.escolherComputadores(u, [e.computador])}
          >
            {t("empresas.op.todos")}
          </Toggle>
        ) : null}
        {e.computadores.map((c) => (
          <Toggle
            key={c.id}
            variant="outline"
            size="sm"
            className={CHIP}
            disabled={!e.pode}
            pressed={!todos && escolha.includes(c.id)}
            onPressedChange={() => e.escolherComputadores(u, alternarComputador(escolha, c.id, ids))}
          >
            <LaptopIcon />
            {c.nome}
          </Toggle>
        ))}
      </div>
      <p className={cn("text-xs text-muted-foreground", (aviso || todos) && "text-atencao")}>
        {aviso ?? t(todos ? "empresas.op.rodaEmDicaTodos" : "empresas.op.rodaEmDica")}
      </p>
    </div>
  )
}

/** A escolha das contas: cada linha já diz o estado, onde a conta está agora e os limites dela. */
function EscolhaContas({ u, e, contas }: { u: UnidadeRascunho; e: Edicao; contas: Conta[] }) {
  const agora = useAgora(15_000)
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5 xl:grid-cols-2">
      {contas.map((c) => (
        <LinhaConta key={c.id} c={c} u={u} e={e} agora={agora} />
      ))}
    </div>
  )
}

function LinhaConta({ c, u, e, agora }: { c: Conta; u: UnidadeRascunho; e: Edicao; agora: Date }) {
  const { t, tn, idioma } = useT()
  const { config } = useEstado()
  const { atualizadoEm } = useDados()
  const marcada = u.contas.includes(c.id)
  const outras = e.lista
    .filter((x) => x.id !== u.id && x.contas.includes(c.id))
    .map((x) => rotuloUnidade(x, e.lista))
  const onde = ondeEsta(c.id, e.computadores, e.trilhas, e.lista)
  const sai = marcada ? saemDaConta(u, e.lista, e.antes, c.id, e.computadores) : []
  // um aviso por computador, mesmo com a conta na principal e numa trilha dele
  const parados = [
    ...new Map(
      onde
        .filter((o) => {
          const pc = e.computadores.find((x) => x.id === o.computadorId)
          return !!pc && estadoComputador(pc, agora, atualizadoEm, config.intervaloS) === "parado"
        })
        .map((o) => [o.computadorId, o])
    ).values(),
  ]
  const textoOnde = onde.length
    ? onde
        .map((o) =>
          o.unidade
            ? t("empresas.op.contaEmUnidade", { unidade: o.unidade, computador: o.computador })
            : t("empresas.op.contaEmUsoEm", { computador: o.computador })
        )
        .join(" · ")
    : t("empresas.op.contaLivre")
  const barra = (pct: number | null, janela: "five_hour" | "seven_day") => {
    const reset = resetDe(c, janela)
    return (
      <BarraUso
        pct={pct}
        cor={c.cor}
        aviso={config.aviso}
        troca={config.modo === "limite" ? undefined : config.troca}
        alerta={config.aviso}
        rotulo={t(`janela.${janela}`)}
        detalhe={reset ? t("visao.emUso.renova", { quando: fmtFuturo(reset, agora, idioma) }) : undefined}
        compacta
      />
    )
  }
  return (
    <div
      className={cn(
        "relative flex min-w-0 items-start gap-2.5 rounded-xl border bg-card/60 p-3 transition-colors",
        e.pode && "hover:bg-muted/40",
        marcada && "border-primary/60 bg-primary/5"
      )}
    >
      {/* a linha inteira marca a conta: a área de clique da caixa cobre a linha, e o conteúdo não pega o clique */}
      <Checkbox
        aria-label={c.email}
        className="static mt-0.5 after:absolute after:inset-0 after:rounded-xl"
        disabled={!e.pode}
        checked={marcada}
        onCheckedChange={() => e.marcarConta(u, c.id)}
      />
      <div className="pointer-events-none flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <NomeConta conta={c} className="text-sm font-medium" />
          <SeloEstado estado={estadoConta(c, config, agora)} />
        </div>
        <p className="text-xs [overflow-wrap:anywhere] text-muted-foreground">
          {textoOnde}
          {outras.length ? ` · ${t("empresas.op.contaMarcadaEm", { projetos: outras.join(", ") })}` : ""}
        </p>
        {/* uma barra por linha: com duas colunas de contas, lado a lado o nome do limite saía cortado */}
        <div className="flex min-w-0 flex-col gap-2">
          {barra(p5(c, agora), "five_hour")}
          {barra(p7(c, agora), "seven_day")}
          <BarraFable conta={c} agora={agora} comRotulo />
        </div>
        {parados.map((o) => (
          <p key={o.computadorId} className="text-xs text-atencao">
            {t("empresas.op.contaPresa", { computador: o.computador })}
          </p>
        ))}
        {sai.length ? (
          <p className="text-xs text-atencao">
            {tn("empresas.op.contaSaiAoSalvar", sai.length, { computadores: sai.join(", ") })}
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** Computadores, contas e pasta: o mesmo bloco no projeto e no subprojeto (que segue os computadores do projeto). */
function Campos({ u, e }: { u: UnidadeRascunho; e: Edicao }) {
  const { t } = useT()
  const contas = contasParaMarcar(e.contas, u.contas)
  return (
    <>
      <RodaEm u={u} e={e} />
      <Prioridade u={u} e={e} />
      <div className="flex min-w-0 flex-col gap-2">
        <Rotulo>{t("empresas.op.contas")}</Rotulo>
        {u.pai ? (
          <div className="flex flex-wrap gap-1.5">
            <Toggle
              variant="outline"
              size="sm"
              className={CHIP}
              disabled={!e.pode}
              pressed={u.contas.length === 0}
              onPressedChange={() => e.mudar(u.id, { contas: [] })}
            >
              {t("empresas.op.contaDaEmpresa")}
            </Toggle>
          </div>
        ) : null}
        {contas.length ? (
          <EscolhaContas u={u} e={e} contas={contas} />
        ) : (
          <span className="text-sm text-muted-foreground">{t("empresas.op.semContas")}</span>
        )}
        <LinhaTroca u={u} e={e} />
      </div>
      <Pastas u={u} e={e} />
    </>
  )
}

/**
 * 0.22.4: a prioridade do projeto quando as contas estão curtas. Só com a nuvem que a guarda (a 0052); no subprojeto,
 * também "Igual ao projeto". Avisa dos computadores onde o projeto roda que ainda não a entendem.
 */
function Prioridade({ u, e }: { u: UnidadeRascunho; e: Edicao }) {
  const { t } = useT()
  const agora = useAgora(60_000)
  if (u.prioridade === undefined) return null
  const opcoes: (PrioridadeProjeto | null)[] = u.pai ? [null, "alta", "normal", "baixa"] : ["alta", "normal", "baixa"]
  // no projeto, sem prioridade é normal; no subprojeto, sem prioridade é "igual ao projeto"
  const marcada = u.pai ? u.prioridade : (u.prioridade ?? "normal")
  const vale = prioridadeEfetiva(u, e.lista)
  const atras = computadoresSemPrioridade(u, e.lista, e.computadores, agora)
  const dica = (
    { alta: "empresas.prioridade.dicaAlta", normal: "empresas.prioridade.dicaNormal", baixa: "empresas.prioridade.dicaBaixa" } as const
  )[vale]
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Rotulo>{t("empresas.prioridade.titulo")}</Rotulo>
      <div role="group" aria-label={t("empresas.prioridade.titulo")} className="flex flex-wrap gap-1.5">
        {opcoes.map((p) => (
          <Toggle
            key={p ?? "igual"}
            variant="outline"
            size="sm"
            className={CHIP}
            disabled={!e.pode}
            pressed={marcada === p}
            onPressedChange={() => e.mudar(u.id, { prioridade: p })}
          >
            {t(`empresas.prioridade.${p ?? "igual"}`)}
          </Toggle>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t(dica)} {t("empresas.prioridade.ondeVale")}
      </p>
      {atras.length ? (
        <p className="text-xs text-atencao">
          {t("empresas.prioridade.atras", { computadores: atras.map((p) => p.nome).join(", "), versao: VERSAO_PRIORIDADE })}
        </p>
      ) : null}
    </div>
  )
}

/** O que acontece quando a conta enche, numa linha. */
function LinhaTroca({ u, e }: { u: UnidadeRascunho; e: Edicao }) {
  const { t, tn } = useT()
  const contas = contasDe(u, e.lista)
  const ligadaAgora = ligada(u, e.lista)
  const falta = ligadaAgora && contas.length === 0
  const texto = !ligadaAgora
    ? t("empresas.op.trocaDesligada")
    : falta
      ? t("empresas.op.escolhaConta")
      : contas.length === 1
        ? t("empresas.op.trocaEspera", { conta: e.contas.find((c) => c.id === contas[0])?.email ?? "" })
        : tn("empresas.op.trocaEntre", contas.length)
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm [overflow-wrap:anywhere] text-muted-foreground",
        ligadaAgora && "text-foreground",
        falta && "bg-erro-fundo text-erro"
      )}
    >
      <RefreshCwIcon className={cn("size-4 shrink-0", ligadaAgora && !falta && "text-primary")} />
      {texto}
    </div>
  )
}

/**
 * A pasta neste computador. Sem nenhuma, uma linha vazia: digitar já cria a regra. A pasta continua aqui durante a
 * edição mesmo quando coincide com a de um agente, para a pessoa não perder o campo enquanto digita.
 */
function Pastas({ u, e }: { u: UnidadeRascunho; e: Edicao }) {
  const { t } = useT()
  const achadas = pastasManuais(u, e.computador)
  const linhas = achadas.length ? achadas : [{ pasta: { computador: e.computador, padrao: "" }, indice: -1 }]
  const idLista = `pastas-${u.id}-${e.computador}`
  const raiz = u.pai ? e.lista.find((x) => x.id === u.pai) : u
  // "em todos" só faz sentido com o projeto em mais de um computador (ou numa regra que já é assim)
  const naLista = raiz ? computadoresAtivos(raiz, e.computadores.map((c) => c.id)) : null
  const variosComputadores = naLista == null || naLista.length > 1
  const titulos = u.titulos
    .map((regra, indice) => ({ regra, indice }))
    .filter(({ regra }) => regra.tipo === "titulo" && (regra.computador === null || regra.computador === e.computador))
  const trocar = (indice: number, campos: Partial<UnidadeRascunho["pastas"][number]>) => {
    if (indice < 0) {
      e.mudar(u.id, { pastas: [...u.pastas, { computador: e.computador, padrao: "", ...campos }] })
      return
    }
    e.mudar(u.id, { pastas: u.pastas.map((p, i) => (i === indice ? { ...p, ...campos } : p)) })
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Rotulo>{t("empresas.op.pastaEm", { computador: e.nomeComputador })}</Rotulo>
      <datalist id={idLista}>
        {e.sugestoes.map((p) => (
          <option key={p.pasta} value={p.pasta} label={p.rotulo} />
        ))}
      </datalist>
      {linhas.map(({ pasta, indice }) => (
        <div key={indice < 0 ? u.pastas.length : indice} className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Input
            aria-label={t("empresas.op.pasta")}
            placeholder={t("empresas.pastas.padraoDicaPasta")}
            maxLength={300}
            list={idLista}
            disabled={!e.pode}
            value={pasta.padrao}
            onChange={(ev) => trocar(indice, { padrao: ev.target.value })}
            className="min-w-0 flex-[1_1_180px]"
          />
          {variosComputadores || pasta.computador === null ? (
            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-sm text-muted-foreground">
              <Checkbox
                disabled={!e.pode}
                checked={pasta.computador === null}
                onCheckedChange={(v) => trocar(indice, { computador: v === true ? null : e.computador })}
              />
              {t("empresas.op.emTodos")}
            </label>
          ) : null}
          {achadas.length > 1 ? (
            <Button
              size="icon"
              variant="ghost"
              className="size-8 shrink-0"
              disabled={!e.pode}
              aria-label={t("empresas.op.removerPasta")}
              onClick={() => e.mudar(u.id, { pastas: u.pastas.filter((_, x) => x !== indice) })}
            >
              <XIcon />
            </Button>
          ) : null}
        </div>
      ))}
      {achadas.length && achadas.every(({ pasta }) => pasta.padrao.trim()) ? (
        <Button
          size="sm"
          variant="ghost"
          className="w-fit text-muted-foreground"
          disabled={!e.pode}
          onClick={() => e.mudar(u.id, { pastas: [...u.pastas, { computador: e.computador, padrao: "" }] })}
        >
          <PlusIcon />
          {t("empresas.op.adicionarPasta")}
        </Button>
      ) : null}
      {titulos.length ? (
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {titulos.map(({ regra, indice }) => (
            <span
              key={`${regra.computador ?? ""}:${regra.padrao}`}
              className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/40 py-0.5 pr-0.5 pl-3 text-xs text-muted-foreground"
            >
              <span className="min-w-0 truncate">{t("empresas.op.regraAgente", { titulo: regra.padrao })}</span>
              <Button
                size="icon"
                variant="ghost"
                className="size-6 shrink-0 rounded-full"
                disabled={!e.pode}
                aria-label={t("empresas.op.removerRegra", { titulo: regra.padrao })}
                onClick={() => e.mudar(u.id, { titulos: u.titulos.filter((_, x) => x !== indice) })}
              >
                <XIcon />
              </Button>
            </span>
          ))}
        </div>
      ) : null}
      <PastasOpenBot u={u} e={e} />
      <AgentesDoComputador u={u} e={e} />
    </div>
  )
}

/**
 * 0.22.0: as pastas da barra do OpenBot escolhidas para a unidade neste computador e a escolha de mais uma. Só para o
 * computador que já entende a regra e onde o projeto roda; a regra que já existe aparece sempre, para poder tirar.
 */
function PastasOpenBot({ u, e }: { u: UnidadeRascunho; e: Edicao }) {
  const { t, tn } = useT()
  const escolhidas = u.titulos
    .map((regra, indice) => ({ regra, indice }))
    .filter(({ regra }) => regra.tipo === "secao" && (regra.computador === null || regra.computador === e.computador))
  const pc = e.computadores.find((c) => c.id === e.computador)
  const pode = escolheSecoes({
    secoesNaNuvem: e.secoesNaNuvem,
    versao: pc?.versao,
    lista: e.lista,
    unidade: u.id,
    computador: e.computador,
    ativos: e.computadores.map((c) => c.id),
  })
  if (pode === "nao" && !escolhidas.length) return null
  const livres = e.opcoesSecoes.filter((o) => !escolhidas.some(({ regra }) => regra.padrao === o.id))
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{t("empresas.op.secoesDica")}</span>
      {escolhidas.length ? (
        <div className="flex min-w-0 flex-wrap gap-1.5">
          {escolhidas.map(({ regra, indice }) => {
            const r = rotuloDaSecao(regra.padrao, e.opcoesSecoes)
            const texto = t(r.estado === "sumiu" ? "empresas.op.secaoSumiu" : "empresas.op.secaoRegra", { pasta: r.texto })
            return (
              <span
                key={`${regra.computador ?? ""}:${regra.padrao}`}
                className={cn(
                  "inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/40 py-0.5 pr-0.5 pl-3 text-xs text-muted-foreground",
                  r.estado === "sumiu" && "border-dashed text-erro"
                )}
              >
                <span className="min-w-0 truncate">{texto}</span>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-6 shrink-0 rounded-full"
                  disabled={!e.pode}
                  aria-label={t("empresas.op.secaoRemover", { pasta: r.texto })}
                  onClick={() => e.mudar(u.id, { titulos: u.titulos.filter((_, x) => x !== indice) })}
                >
                  <XIcon />
                </Button>
              </span>
            )
          })}
        </div>
      ) : null}
      {pode === "versao" ? (
        <span className="text-xs text-muted-foreground">{t("empresas.op.secoesVersao", { versao: VERSAO_SECOES })}</span>
      ) : pode === "sim" && !e.opcoesSecoes.length ? (
        <span className="text-xs text-muted-foreground">{t("empresas.op.secoesVazio")}</span>
      ) : pode === "sim" && livres.length ? (
        <Select value="" onValueChange={(id) => e.aplicar((l) => adicionarSecao(l, u.id, id, e.computador))} disabled={!e.pode}>
          <SelectTrigger className="w-full sm:w-fit" aria-label={t("empresas.op.secoesEscolher")}>
            <SelectValue placeholder={t("empresas.op.secoesEscolher")} />
          </SelectTrigger>
          <SelectContent>
            {livres.map((o) => {
              const dono = donoDaSecao(e.lista, u.id, o.id, e.computador)
              return (
                <SelectItem key={o.id} value={o.id} disabled={dono !== null}>
                  {dono !== null
                    ? t("empresas.op.secoesEmOutro", { pasta: o.caminho, dono })
                    : tn("empresas.op.secoesOpcao", o.agentes, { pasta: o.caminho })}
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  )
}

/**
 * 0.21.1 (pedido do Paulo em 24/11/2026): os agentes do OpenBot deste computador, com onde cada um cai. Marcar põe a
 * pasta do agente nesta unidade, só neste computador; o texto "nome ou título contém" pega os agentes pelo nome. Sem
 * agentes do OpenBot no computador, nada aparece: a pasta continua valendo como antes.
 */
export function AgentesDoComputador({ u, e }: { u: UnidadeRascunho; e: Edicao }) {
  const { t, tn } = useT()
  const [busca, setBusca] = React.useState("")
  const [texto, setTexto] = React.useState("")
  const linhas = React.useMemo(
    () => linhasDeAgentes(e.lista, u.id, e.agentes, e.computador, e.classificar, e.antes),
    [e.lista, u.id, e.agentes, e.computador, e.classificar, e.antes]
  )
  if (!linhas.length) return null
  const visiveis = filtrarLinhas(linhas, busca)
  const entram = linhas.filter((l) => l.onde === u.id).length
  const naoEntram = linhas.filter((l) => l.naoEntra).length
  const pega = agentesDoTexto(texto, e.agentes, e.computador)
  const nomes = `${pega
    .slice(0, 5)
    .map((a) => a.nome)
    .join(", ")}${pega.length > 5 ? ` +${pega.length - 5}` : ""}`
  const podeAdicionar = e.pode && adicionarTexto(e.lista, u.id, texto, e.computador) !== null
  const adicionar = () => {
    if (!podeAdicionar) return
    e.aplicar((atual) => adicionarTexto(atual, u.id, texto, e.computador) ?? atual)
    setTexto("")
  }
  return (
    <div className="flex min-w-0 flex-col gap-2 pt-1">
      <Rotulo>{t("empresas.agentes.titulo", { computador: e.nomeComputador })}</Rotulo>
      <p className="text-xs text-muted-foreground">{t("empresas.agentes.dicaModo")}</p>
      <p className="text-xs text-muted-foreground">
        {entram ? tn("empresas.agentes.entram", entram) : t("empresas.agentes.nenhumEntra")}
        {naoEntram ? <span className="text-atencao"> · {tn("empresas.agentes.naoEntram", naoEntram)}</span> : null}
      </p>
      {linhas.length > 6 ? (
        <Input
          aria-label={t("empresas.agentes.buscar")}
          placeholder={t("empresas.agentes.buscar")}
          value={busca}
          onChange={(ev) => setBusca(ev.target.value)}
          className="h-8"
        />
      ) : null}
      <div className="flex max-h-72 min-w-0 flex-col gap-0.5 overflow-y-auto rounded-xl border bg-muted/30 p-1">
        {visiveis.map((l) => (
          <LinhaDoAgente key={l.agente.pasta} l={l} u={u} e={e} />
        ))}
        {visiveis.length ? null : <p className="px-2.5 py-2 text-xs text-muted-foreground">{t("empresas.agentes.nada")}</p>}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Input
          aria-label={t("empresas.agentes.textoRotulo")}
          placeholder={t("empresas.agentes.textoDica")}
          maxLength={100}
          disabled={!e.pode}
          value={texto}
          onChange={(ev) => setTexto(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key !== "Enter") return
            ev.preventDefault()
            adicionar()
          }}
          className="min-w-0 flex-[1_1_180px]"
        />
        <Button size="sm" variant="outline" disabled={!podeAdicionar} onClick={adicionar}>
          <PlusIcon />
          {t("empresas.agentes.textoAdicionar")}
        </Button>
      </div>
      {texto.trim() ? (
        <p className="text-xs text-muted-foreground">
          {pega.length ? tn("empresas.agentes.textoPega", pega.length, { nomes }) : t("empresas.agentes.textoNenhum")}
        </p>
      ) : null}
    </div>
  )
}

/**
 * Um agente na lista: a caixa, o nome, o título e onde ele cai. Se ele saiu de um projeto nesta edição, a linha diz de
 * onde e mostra o botão Devolver: nada volta sozinho.
 */
function LinhaDoAgente({ l, u, e }: { l: LinhaAgente; u: UnidadeRascunho; e: Edicao }) {
  const { t } = useT()
  // entra por outra regra (pasta mais larga, nome ou texto) ou está preso a outro projeto em todos os computadores:
  // a caixa mostra o estado, mas não muda aqui
  const travado = l.regraEmTodos || (!l.marcado && (l.foraDoComputador || l.porRegra !== null || l.bloqueio !== null))
  const marcada = l.marcado || l.porRegra !== null
  const [situacao, atencao] = l.foraDoComputador
    ? [t("empresas.agentes.foraDoComputador"), true]
    : l.naoEntra
      ? [t("empresas.agentes.caiEm", { onde: l.ondeNome ?? t("empresas.agentes.semProjeto") }), true]
      : l.regraEmTodos
        ? [t("empresas.agentes.regraEmTodos"), false]
        : l.bloqueio
          ? [t("empresas.agentes.bloqueado", { dono: l.bloqueio }), true]
      : l.porRegra
        ? [t("empresas.agentes.pelaRegra", { regra: regraNaTela(l.porRegra, u, e, t) }), false]
        : l.onde === u.id
          ? [t("empresas.agentes.aqui"), false]
          : l.ondeNome
            ? [t("empresas.agentes.em", { onde: l.ondeNome }), true]
            : [t("empresas.agentes.semProjeto"), false]
  return (
    <div className={cn("flex min-w-0 flex-col rounded-lg", marcada && "bg-primary/5")}>
      <label
        className={cn(
          "flex min-w-0 items-start gap-2.5 rounded-lg px-2.5 py-2",
          e.pode && !travado ? "cursor-pointer hover:bg-muted/60" : "cursor-default"
        )}
      >
        <Checkbox
          className="mt-0.5"
          aria-label={l.agente.nome || l.agente.pasta}
          disabled={!e.pode || travado}
          checked={marcada}
          onCheckedChange={() => e.aplicar((atual) => alternarAgente(atual, u.id, l.agente, e.computador) ?? atual)}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{l.agente.nome || l.agente.pasta}</span>
          <span className="text-xs [overflow-wrap:anywhere] text-muted-foreground">
            {l.agente.titulo ? `${l.agente.titulo} · ` : ""}
            <span className={cn(atencao && "text-atencao")}>{situacao}</span>
          </span>
        </span>
      </label>
      {l.estavaEm ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 pr-2.5 pb-2 pl-9 text-xs text-muted-foreground">
          <span className="[overflow-wrap:anywhere]">{t("empresas.agentes.estavaEm", { onde: l.estavaEm.nome })}</span>
          {l.podeDevolver ? (
            <Button
              size="sm"
              variant="link"
              className="h-auto p-0 text-xs"
              disabled={!e.pode}
              aria-label={t("empresas.agentes.devolverPara", { onde: l.estavaEm.nome })}
              onClick={() => e.aplicar((atual) => devolverAgente(e.antes, atual, l.agente, e.computador) ?? atual)}
            >
              {t("empresas.agentes.devolver")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** 0.21.1: com projeto ligado, avisa quando não sobra conta (ou folga) para o que está fora dos projetos ligados. */
export function AvisoContasLivres({ aviso }: { aviso: AvisoContas }) {
  const { t, tn } = useT()
  const nenhuma = aviso.tipo === "nenhuma"
  return (
    <Alert className="border-atencao-borda bg-atencao-fundo text-atencao *:data-[slot=alert-description]:text-atencao/90">
      <TriangleAlertIcon />
      <AlertTitle>{t(nenhuma ? "empresas.agentes.avisoNenhumaTitulo" : "empresas.agentes.avisoSemFolgaTitulo")}</AlertTitle>
      <AlertDescription>
        {nenhuma && aviso.fora === 0
          ? t("empresas.agentes.avisoNenhumaSemUso")
          : tn(nenhuma ? "empresas.agentes.avisoNenhumaTexto" : "empresas.agentes.avisoSemFolgaTexto", aviso.fora)}
      </AlertDescription>
    </Alert>
  )
}
