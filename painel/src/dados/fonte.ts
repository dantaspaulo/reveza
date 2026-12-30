// A camada de dados do painel. Duas implementações: FonteDemo (dados falsos gerados no navegador) e FonteSupabase
// (o banco da instalação: nuvem/migracoes, leitura direta com RLS e escrita só pelas funções painel_*).
// As telas só conhecem esta interface.

import type {
  AcaoComando,
  Alerta,
  Comando,
  Conta,
  ConfigTroca,
  DadosEmpresas,
  Empresa,
  EscopoChave,
  Evento,
  EventoAlerta,
  Idioma,
  Instantaneo,
  Intervalo,
  EstadoLigacao,
  LinhaUso,
  NovoAlerta,
  Papel,
  PontoHistorico,
  PrioridadeProjeto,
  RegistroAuditoria,
  SessaoAberta,
  RegraPasta,
  SessaoUso,
  TrocaUso,
  WebhookSaida,
} from "./tipos"
import type { RespostaConselho } from "@/lib/conselho"

/** O que o painel muda numa empresa (0.17.0). */
export type CamposEmpresa = Partial<
  Pick<Empresa, "nome" | "cor" | "transbordo" | "transbordoContas" | "separar" | "pai" | "modo" | "herdarTransbordo">
>

/** 0.20.0: o cadastro de uma empresa ou projeto, salvo de uma vez. `computador` null: a pasta vale em todos. */
export interface CamposUnidade {
  nome?: string
  cor?: number
  pai?: string | null
  modo?: Empresa["modo"]
  contas?: string[]
  pastas?: { tipo: RegraPasta["tipo"]; padrao: string; computador: string | null }[]
  /** 0.20.1, só no projeto: null, roda em todos; lista, só nesses. Ausente: não muda. */
  computadores?: string[] | null
}

/** Um passo de salvar várias unidades. `ref`: o nome provisório da unidade nova, que um projeto novo cita em `pai`. */
export interface PassoUnidade {
  ref: string
  id: string | null
  campos: CamposUnidade
}

export type CamposConta = Partial<Pick<Conta, "cor" | "prioridade" | "reserva" | "pausada" | "agenda" | "tetoSemana" | "modelo">>

/** O que cada fonte sabe fazer. A tela esconde ou desliga o que a nuvem ainda não oferece. */
export interface Recursos {
  testarAlerta: boolean
  testarWebhook: boolean
  cancelarConvite: boolean
  /** Lista das sessões abertas de quem está logado. "Sair de todas" funciona sempre. */
  listarSessoes: boolean
  /** Inscrição de push do celular (precisa da chave pública de push da instalação). */
  push: boolean
}

/** O que volta do Trocar agora: feita, ou guardada até a trilha do projeto (o nome, quando há) soltar a conta. */
export type RespostaTroca = { pendente: false } | { pendente: true; projeto: string | null }

/** O que volta do Atualizar a nuvem (a Edge Function atualizar-nuvem). */
export interface ResultadoNuvem {
  ok: boolean
  /** atualizada, em_dia, atualizando (outra rodada com a vez), falhou (com o motivo) ou parada. */
  estado: string
  para: string | null
  motivo: string | null
}

export interface Fonte {
  readonly demo: boolean
  readonly recursos: Recursos

  // leitura
  carregar(): Promise<Instantaneo>
  uso(intervalo: Intervalo): Promise<LinhaUso[]>
  sessoes(intervalo: Intervalo): Promise<SessaoUso[]>
  historico(desde: Date): Promise<PontoHistorico[]>
  auditoria(limite: number): Promise<RegistroAuditoria[]>
  minhasSessoes(): Promise<SessaoAberta[]>
  /**
   * As empresas, as marcas das contas, as regras das pastas e os agentes do OpenBot vistos (0.17.0). Nuvem de antes da
   * 0036: ErroPainel("indisponivel").
   */
  empresas(): Promise<DadosEmpresas>
  /** As trocas de conta do período (eventos "troca"), para contar por empresa. */
  trocas(intervalo: Intervalo): Promise<TrocaUso[]>
  /**
   * 0.23.1 (0053): as semanas de cada conta e as horas com falta de conta, desde `desde` (a nuvem corta em 42 dias).
   * Nuvem sem a função: ErroPainel("indisponivel"); resposta torta: ErroPainel("falha"), nunca conselho pela metade.
   */
  conselhoContas(desde: Date): Promise<RespostaConselho>
  /**
   * Avisa quando algo mudou, para o painel reler antes da hora (o relógio e as ações da demonstração; a nuvem não avisa).
   * Devolve a função que cancela.
   */
  assinar(aoMudar: () => void): () => void

  // escrita (no banco: admin + aal2; cada função grava a auditoria)
  salvarConfig(campos: Partial<ConfigTroca>): Promise<void>
  salvarConta(id: string, campos: CamposConta): Promise<void>
  /** Grava a ordem de preferência: a primeira da lista é a preferida. */
  ordenarContas(ids: string[]): Promise<void>
  /**
   * Passa o computador para a conta. `pendente` (0.28.1): a conta ainda está na trilha de um projeto neste computador; a
   * nuvem guardou o pedido e faz a troca sozinha quando ela soltar.
   */
  trocarAgora(computadorId: string, contaId: string): Promise<RespostaTroca>
  /**
   * Tira a conta do Reveza (0.12.0): o computador que estiver nela vai antes para outra (sem outra, recusa); o login dela
   * sai da nuvem e dos computadores; o uso em tokens fica nos relatórios, sem o nome da conta. Desde a 0.13.0 a conta
   * fica pausada por 10 minutos (`saiEm`) antes de sair de vez, e nesse tempo dá para desfazer.
   */
  removerConta(id: string): Promise<void>
  /** Dentro do prazo, a conta removida volta como estava, com a pausa de antes (0.13.0). */
  desfazerRemocao(id: string): Promise<void>
  /** A conta que este computador usa sempre que ela estiver livre (null tira). Se estiver livre agora, ele passa para ela. */
  preferirConta(computadorId: string, contaId: string | null): Promise<void>
  /** Liga ou desliga a saída enxuta neste computador (o mod do Reveza lê em até 30 s). */
  enxugarComputador(computadorId: string, ligado: boolean): Promise<void>
  comando(computadorId: string, acao: AcaoComando, corpo?: Record<string, unknown>): Promise<Comando>
  lerComando(id: number): Promise<Comando | null>
  /** Os eventos de login deste computador desde a hora do pedido: por eles a tela sabe que o login acabou (0.34.3). */
  eventosDoLogin(computadorId: string, desde: string): Promise<Evento[]>
  /** Se o último Entrar de cada computador abriu uma janela nele (o servidor sem tela, não). Quem nunca contou não vem. */
  janelasDoLogin(): Promise<Record<string, boolean>>
  /**
   * Cria a identidade pendente de um computador novo (administrador com duas etapas) e devolve o código de acesso que
   * o instalador pede (--ligar, rvzc_). O código só deixa o computador novo pedir para entrar: não abre o cofre.
   * `computadorId` é a linha pendente (revogável) que ele criou.
   */
  criarAcessoComputador(): Promise<{ codigo: string; computadorId: string | null }>
  /** O computador (que já tem a chave do cofre) onde a janela de liberar abre, na língua do painel. De novo: abre de novo. */
  escolherAprovador(computadorNovoId: string, aprovadorId: string): Promise<void>
  /** O andamento da ligação de um computador novo (o painel pergunta de tempos em tempos). */
  estadoLigacao(computadorNovoId: string): Promise<EstadoLigacao>
  revogarComputador(id: string): Promise<void>
  /**
   * O nome do computador no painel (administrador, 0029): fica mesmo quando o agente se registra de novo. Vazio: volta
   * ao nome do sistema, que o agente grava no próximo registro.
   */
  renomearComputador(id: string, nome: string): Promise<void>
  /**
   * Atualizar a nuvem (administrador): a nuvem aplica as migrações da versão oficial mais nova, sem token; com a
   * atualização completa ligada, funções e painel vêm depois, por um computador. Também destrava a publicação parada.
   */
  atualizarNuvem(): Promise<ResultadoNuvem>
  /** Desliga a atualização completa (administrador): os tokens cifrados saem da nuvem. Ligar é só num computador. */
  desligarAtualizacaoCompleta(): Promise<void>

  /** Cria (id null) ou muda uma empresa; devolve o id. Nome repetido: ErroPainel("empresa_repetida"). */
  salvarEmpresa(id: string | null, campos: CamposEmpresa): Promise<string>
  /** 0.20.0: grava nome, modo, contas e pastas de uma vez; a unidade passa a rodar só nas contas dela. Devolve o id. */
  salvarUnidade(id: string | null, campos: CamposUnidade): Promise<string>
  /**
   * Várias unidades numa transação só: ou grava tudo, ou nada. Devolve o id real de cada unidade nova, pela `ref`.
   * 0.21.2: com a `revisao` da leitura que a tela mostra, o banco recusa (`cadastro_mudou`) se o cadastro mudou desde ela.
   */
  salvarUnidades(passos: PassoUnidade[], revisao?: string): Promise<Record<string, string>>
  /**
   * Apaga a empresa, as marcas das contas nela e as regras das pastas dela. O uso fica, sem dono.
   * 0.21.2: com a `revisao` da leitura que a tela mostra, o banco recusa (`cadastro_mudou`) se o cadastro mudou desde ela.
   */
  apagarEmpresa(id: string, revisao?: string): Promise<void>
  /**
   * 0.22.4 (0052): a prioridade de um projeto quando as contas estão curtas; null só no subprojeto (volta a seguir o
   * projeto). Gravada depois do cadastro, pela trava da aba (`gravarPrioridades`).
   */
  salvarPrioridade(empresaId: string, prioridade: PrioridadeProjeto | null): Promise<void>
  /** 0.22.4: a nuvem já guarda a prioridade dos projetos (a 0052 está lá). Falha passageira rejeita, não vira "não". */
  prioridadeNaNuvem(): Promise<boolean>
  /** As empresas desta conta (a lista troca a de antes); vazia: a conta serve a todas. */
  marcarContaEmpresas(contaId: string, empresaIds: string[]): Promise<void>
  /** Liga uma pasta (ou um título de agente do OpenBot) a uma empresa; a mesma regra com outra empresa troca a empresa. */
  salvarRegraPasta(tipo: RegraPasta["tipo"], padrao: string, empresaId: string): Promise<void>
  apagarRegraPasta(id: string): Promise<void>

  criarAlerta(alerta: NovoAlerta): Promise<void>
  mudarAlerta(alerta: Alerta, campos: { ativo?: boolean; eventos?: EventoAlerta[] }): Promise<void>
  removerAlerta(id: string): Promise<void>
  testarAlerta(id: string): Promise<void>

  criarChave(nome: string, escopos: EscopoChave[]): Promise<{ chave: string }>
  revogarChave(id: string): Promise<void>
  /** Cria o webhook e devolve o segredo da assinatura, que aparece uma vez só. */
  criarWebhook(url: string, eventos: string[]): Promise<{ segredo: string | null }>
  mudarWebhook(webhook: WebhookSaida, campos: { ativo?: boolean; eventos?: string[] }): Promise<void>
  testarWebhook(id: string): Promise<void>

  convidar(email: string, papel: Papel): Promise<{ link: string | null }>
  cancelarConvite(id: string): Promise<void>
  mudarPapel(userId: string, papel: Papel): Promise<void>
  revogarMembro(userId: string): Promise<void>

  meuIdioma(idioma: Idioma): Promise<void>
  chavePushPublica(): Promise<string | null>
  inscreverPush(inscricao: PushSubscriptionJSON): Promise<void>
  /** A nuvem tem a inscrição deste aparelho (o endereço dela) em nome de quem está logado? */
  pushRegistrado(endpoint: string): Promise<boolean>
}

/** Erro com código conhecido, para a tela traduzir a mensagem. */
export class ErroPainel extends Error {
  readonly codigo: string
  readonly recusaConfirmada: boolean
  /** O que o texto do código completa (0.27.0: o nome do projeto que segura a conta). */
  readonly vars?: Record<string, string>
  constructor(codigo: string, mensagem?: string, recusaConfirmada = false, vars?: Record<string, string>) {
    super(mensagem ?? codigo)
    this.codigo = codigo
    this.recusaConfirmada = recusaConfirmada
    this.vars = vars
    this.name = "ErroPainel"
  }
}
