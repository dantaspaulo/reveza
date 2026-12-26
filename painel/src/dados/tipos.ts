// Tipos que o painel usa. Espelham as tabelas e funções de nuvem/contrato.sql, já em camelCase.

export type Idioma = "pt-BR" | "en"
export type Papel = "admin" | "leitura"
/**
 * O assistente dono da conta (v3, migração 0056): o Claude Code ou o agy (Antigravity). O mesmo e-mail pode existir
 * nos dois, como contas separadas; cada computador tem uma atribuição de cada provedor.
 */
export type Provedor = "claude" | "agy"
export type Modo = "limite" | "limiar" | "rodizio"
export type OrdemRodizio = "aleatoria" | "menor_uso"
/**
 * Como cada computador se atualiza sozinho: desligada (o padrão), de madrugada (3h às 5h no fuso) ou assim que sair (na
 * hora em que ele acha a versão nova). No banco, as duas primeiras são false e true (o true de antes é de madrugada).
 */
export type ModoAtualizar = "desligada" | "madrugada" | "assim_que_sair"
/**
 * O assistente de código de cada computador (0.8.0): o jeito dele (o Reveza não mexe), sempre a mais nova (cada agente
 * atualiza o assistente de 6 em 6 horas) ou só pelo painel (o agente desliga a atualização automática do assistente).
 */
export type ModoAssistente = "padrao" | "sozinho" | "manual"
/** "pendente": o código de acesso foi criado e o computador ainda não fez o primeiro contato (dá para revogar). */
export type Sistema = "macos" | "linux" | "windows" | "pendente"
/** As janelas da conta toda (decidem a troca). */
export type TipoJanelaConta = "five_hour" | "seven_day" | "seven_day_opus" | "seven_day_sonnet"
/** Mais a semana de um modelo (a API manda desde outubro de 2026): aparece, mas não decide a troca de quem usa outro. */
export type TipoJanela = TipoJanelaConta | "seven_day_fable"

export interface Janela {
  tipo: TipoJanela
  pct: number | null
  resetEm: string | null
}

/** Faixa de horário em que a conta pode ser usada. dias: 1 = segunda ... 7 = domingo. */
export interface FaixaAgenda {
  dias: number[]
  de: string
  ate: string
}

export interface Posse {
  computadorId: string
  motivo: "uso" | "leitura" | "renovacao" | "login"
  expiraEm: string
}

export interface Conta {
  id: string
  email: string
  /**
   * O provedor da conta (v3, 0056). Ausente ou null: "claude"; nuvem de antes da v3 não tem a coluna, e toda conta
   * dela é do Claude. Use `provedorDaConta` (derivados) em vez de ler o campo direto.
   */
  provedor?: Provedor | null
  organizacao: string | null
  plano: string | null
  nivel: string | null
  /**
   * No banco, a cor gravada da conta. Nas telas, a cor do workspace dela: o painel troca ao carregar
   * (lib/cores, pintarPorWorkspace), junto com os campos abaixo.
   */
  cor: number
  /** Tom da conta dentro do workspace, para os gráficos (0 = cor cheia, a conta mais antiga). */
  tom?: number
  /** Chave do workspace (organização, domínio ou a própria conta). */
  workspace?: string
  /** Nome do workspace para a tela; null quando a conta está sozinha (e-mail de provedor público, sem organização). */
  nomeWorkspace?: string | null
  contasNoWorkspace?: number
  prioridade: number
  reserva: boolean
  pausada: boolean
  agenda: FaixaAgenda[]
  tetoSemana: number | null
  /**
   * O modelo que o Claude Code usa nesta conta (opus, sonnet, claude-opus-5-5, claude-fable-5[1m]...). Quando um
   * computador passa para ela, o agente grava esse modelo nas configurações do Claude Code. null: não mexe.
   */
  modelo: string | null
  precisaLogin: boolean
  /**
   * Removida no painel (0.13.0): fica pausada e sai de vez nesta hora; até lá dá para desfazer. null: a conta fica.
   * Nuvem de antes da 0032: sempre null.
   */
  saiEm: string | null
  criadaEm: string
  janelas: Janela[]
  lidoEm: string | null
  fonte: "sessao" | "api" | null
  /** O acesso das sessões, de algumas horas: o computador o renova sozinho. */
  loginExpiraEm: string | null
  /**
   * 0.34.0: até quando vale o login inteiro (de 27 a 30 dias; só entrar de novo o estende). null ou ausente quando não se
   * sabe: nuvem de antes da 0078, computador em versão antiga, conta do Antigravity.
   */
  loginAte?: string | null
  /** Há login guardado; null ou ausente quando a leitura não permitiu confirmar. */
  cofreDisponivel?: boolean | null
  posse: Posse | null
  /**
   * 0.28.0: os computadores que usam a conta pelo login próprio deles (a posse é só do login comum). Ausente quando
   * nenhum usa assim, ou com a nuvem de antes da 0067.
   */
  emUsoProprio?: string[]
  /**
   * A conta não roda o modelo das sessões destes computadores (sem créditos de uso), até a hora marcada (0028): nesse
   * tempo ela não é escolhida para eles. Nuvem de antes da 0.9.0: lista vazia.
   */
  semModelo: { computadorId: string; modelo: string; ate: string }[]
  /** A leitura das restrições de modelo veio completa. */
  semModeloConhecido?: boolean
}

export interface ItemDiagnostico {
  id: string
  /** true: ok; null: aviso; false: falha. */
  ok: boolean | null
  /** O nome que o agente dá à conferência (as telas preferem a tradução pelo id). */
  nome?: string
  detalhe?: string
  /** O problema tem conserto automático seguro (o Corrigir do painel roda). */
  conserto?: boolean
  /** Problema sem conserto automático: o que fazer, em uma linha. */
  fazer?: string
  /** Depois do Corrigir: o que aconteceu com este problema. */
  consertado?: { resultado: "corrigido" | "nao_deu"; texto: string }
}

export interface Diagnostico {
  em: string
  versao: string
  atrasoBuscaMs: number | null
  itens: ItemDiagnostico[]
  /** A versão mais nova publicada, que o agente leu (no máximo a cada 6 h). */
  versaoNova?: string | null
  /** A atualização do programa em andamento neste computador. */
  atualizacao?: { para: string; desde: string } | null
  /** A versão nova que a trava recusou: ela precisa da nuvem e do painel atualizados no computador principal primeiro. */
  precisaNuvem?: { para: string } | null
  /** O agente entende o "assim que sair" (0.2.1 em diante); os de antes só se atualizam sozinhos de madrugada. */
  assimQueSair?: boolean
  /** O assistente de código deste computador (agente 0.8.0 em diante; null nos de antes). */
  assistente?: AssistenteDoComputador | null
}

export interface AssistenteDoComputador {
  /** A versão instalada (X.Y.Z); null: o programa não foi achado. */
  versao: string | null
  /** Quem desligou a atualização automática do assistente neste computador. */
  autoDesligado: "reveza" | "pessoa" | null
  /** O computador está rodando a atualização do assistente agora. */
  atualizando: boolean
  /** O agente aceita a versão a alcançar no pedido (0.12.0): `{ assistente: true, versao }`. */
  paraVersao?: boolean
  /** A última atualização que o agente rodou (a pedido do painel ou sozinho); `alvo`: a versão que o painel pediu. */
  ultima: { em: string; ok: boolean; de: string | null; para: string | null; sozinho: boolean; alvo?: string; erro?: string } | null
}

export interface Atribuicao {
  contaId: string | null
  motivo: string
  decididoEm: string
  /**
   * 0.28.0 (0067): este computador usa a conta pelo login próprio dele (o Entrar nele), e não pelo login comum. Só
   * assim a mesma conta fica em dois computadores. Ausente: nuvem de antes da 0.28.0 (é o login comum).
   */
  loginProprio?: boolean
}

/** 0.28.0: o login próprio de uma conta num computador (o Entrar feito nele), sem nada do login em si. */
export interface LoginProprio {
  contaId: string
  /** O login próprio caiu: a conta não serve mais neste computador até um novo Entrar nele. */
  precisaLogin: boolean
  expiraEm: string | null
  gravadoEm: string
}

export interface Computador {
  id: string
  nome: string
  sistema: Sistema
  versao: string
  vistoEm: string | null
  revogado: boolean
  criadoEm: string
  diagnostico: Diagnostico | null
  /** A conta do Claude que a nuvem deu a este computador (null: a nuvem ainda não decidiu, ou ele está sem conta). */
  atribuicao: Atribuicao | null
  /**
   * A conta do agy que a nuvem deu a este computador (v3, 0056): vive ao lado da do Claude, sem mexer nela.
   * Ausente: nuvem de antes da v3 (aí não há atribuição do agy para ler).
   */
  atribuicaoAgy?: Atribuicao | null
  /** 0.28.0: os logins próprios deste computador (painel_logins_proprios). Ausente: nuvem de antes da 0.28.0. */
  loginsProprios?: LoginProprio[]
  /**
   * O que o computador roda (0.25.0, o agente diz na busca): "claude" sempre, "agy" se ele tem o agy. Só quem tem o
   * agy recebe e conecta conta do agy. Ausente: nuvem de antes da 0.25.0.
   */
  provedores?: string[]
  /** A conta que este computador usa sempre que ela estiver livre. Uma conta é preferida de um computador só. */
  contaPreferidaId: string | null
  /** Saída enxuta: o mod do Reveza encurta a saída de comandos de leitura (git status, grep, find, ls) neste computador. */
  enxugar: boolean
  /** O nome foi dado no painel (0029): o agente não troca pelo nome do sistema. */
  nomeDoPainel: boolean
}

export interface ConfigTroca {
  auto: boolean
  modo: Modo
  aviso: number
  troca: number
  rodizioMinutos: number
  rodizioOrdem: OrdemRodizio
  intervaloS: number
  retomarTerminal: boolean
  esperaEntreTrocasS: number
  /** Fuso em que a agenda das contas vale (IANA, ex.: America/Sao_Paulo). */
  fuso: string
  /** Toda pessoa administradora precisa da verificação em duas etapas (desligado: cada uma escolhe). */
  exigirDuasEtapas: boolean
  /** Como cada computador se atualiza sozinho, um por vez. Desligada de fábrica. */
  atualizarSozinho: ModoAtualizar
  /** O assistente de código dos computadores: o jeito dele (o padrão), sempre a mais nova ou só pelo painel. */
  assistenteAtualizar: ModoAssistente
  /**
   * Sessões críticas (0.15.0): sem nenhuma conta com folga abaixo do gatilho, as sessões comuns esperam e só as
   * marcadas seguem. Desligada de fábrica.
   */
  criticas: boolean
  /** O gatilho das sessões críticas, em % (50 a 95). */
  criticasGatilho: number
  /**
   * Usar primeiro a conta que vai renovar (0.22.3, migração 0051): entre as livres, a conta cuja semana renova dentro
   * do prazo e ainda tem folga vem antes das outras (a preferida e a reserva não mudam de lugar). Desligada de fábrica.
   */
  aproveitarVencer: boolean
  /** O prazo dessa renovação, em horas (12 a 168). */
  aproveitarHoras: number
  /**
   * 0.22.4 (0052): as sessões dos projetos de prioridade baixa esperam quando nenhuma conta está abaixo deste uso, em %
   * (30 a 95, 75 de fábrica).
   */
  prioridadeGatilho: number
  /**
   * 0.24.0 (0055): os minutos de uso do primeiro computador na versão nova antes de os outros se atualizarem sozinhos
   * (0 desliga; 15 a 1440; 60 de fábrica).
   */
  atualizacaoObservarMin: number
  /**
   * 0.32.0 (0076): o computador fora do ar cede a conta com folga a quem está no limite e sem outra livre. Ligada, o
   * agente guarda o login da conta em uso fora do alcance das sessões. Desligada de fábrica.
   */
  cederDormindo: boolean
  /** Só leitura: de quem é a vez de atualizar sozinho agora (config `atualizacao_vez`, um computador por vez). */
  atualizacaoVez?: VezAtualizacao | null
  /** Só leitura: a etapa da versão nova (config `atualizacao_etapa`, 0.24.0): o primeiro computador e o tempo dele nela. */
  atualizacaoEtapa?: EtapaAtualizacao | null
  /** Só leitura: a nuvem e o painel (0.3.0): a versão da nuvem, o que está no ar e o andamento. */
  nuvem?: EstadoNuvem | null
  /** Só leitura: quando o banco marcou o próximo rodízio. */
  proximoRodizioEm: string | null
}

/**
 * A nuvem e o painel (0.3.0, migração 0021): a nuvem aplica as próprias migrações (sem token); as funções e o painel vão
 * ao ar pelo instalador (passo manual) ou, com a atualização completa ligada, por um computador da instalação.
 */
export interface EstadoNuvem {
  /** A versão cujas migrações a nuvem tem (null: nuvem de antes da 0.3.0). */
  versao: string | null
  /** A última atualização da nuvem. */
  atualizacao: {
    estado: "atualizando" | "atualizada" | "falhou"
    de: string | null
    para: string | null
    desde: string | null
    motivo: string | null
  } | null
  /** O que está no ar. */
  publicado: { funcoes: string | null; painel: string | null }
  /** O resumo das funções e do painel de cada versão (a nuvem calcula ao se atualizar). */
  impressoes: Record<string, { funcoes?: string; painel?: string }>
  /** Os tokens cifrados guardados (nunca os tokens): funções e painel vão sozinhos. */
  completa: boolean
  /** Quem está publicando funções e painel (um computador por vez). */
  publicacao: { computadorId: string | null; para: string; estado: "em_andamento" | "concluida" | "falhou"; desde: string | null; motivo: string | null } | null
}

/** A vez de atualizar sozinho (um computador por vez): quem, para qual versão e como está. */
export interface VezAtualizacao {
  computadorId: string
  para: string
  estado: "em_andamento" | "concluida" | "falhou"
  desde: string
}

/** A etapa da atualização sozinha (0.24.0): a versão nova roda bem no primeiro computador antes dos outros. */
export interface EtapaAtualizacao {
  para: string
  computadorId: string
  estado: "observando" | "aprovada" | "falhou"
  desde: string
  /** Minutos de uso do primeiro na versão nova, dando notícia (o tempo parado não conta). */
  presenteMin: number
}

export type TipoEvento = "troca" | "aviso" | "limite" | "retomada" | "conexao" | "erro" | "info" | "alerta"

export interface Evento {
  id: number
  em: string
  tipo: TipoEvento
  texto: string
  dados: {
    de?: string | null
    para?: string | null
    conta?: string | null
    computador?: string | null
    motivo?: string | null
    pct?: number | null
    [k: string]: unknown
  }
}

export interface LinhaUso {
  hora: string
  contaId: string | null
  computadorId: string
  projeto: string
  /**
   * A pasta do uso (0.17.0): a raiz do git, relativa à pasta pessoal ("~/Code/projeto"). Vazia nas linhas de antes e
   * de computadores com agente antigo: aí vale o nome curto (projeto).
   */
  pasta: string
  modelo: string
  respostas: number
  entrada: number
  saida: number
  cacheEscrita: number
  cacheLeitura: number
  usd: number
  /** Agentes que começaram nesta hora (nuvem 0030; antes dela, 0). */
  agentes: number
  /**
   * De qual assistente é o uso (0.30.0): "claude" (com a conta), "openai" ou "gemini" (sem conta). Ausente na leitura
   * de antes: é do Claude.
   */
  provedor?: string
}

export interface SessaoUso {
  id: string
  computadorId: string
  projeto: string
  /** A pasta da sessão (0.17.0), como em LinhaUso. */
  pasta: string
  inicio: string
  fim: string | null
  respostas: number
  tokens: number
  usd: number
  agentes: number
  contas: string[]
  modelos: string[]
  paradaNoLimite: boolean
}

export interface PontoHistorico {
  contaId: string
  em: string
  p5: number | null
  p7: number | null
}

export type CanalAlerta = "telegram" | "email" | "webhook" | "push"
export type EventoAlerta =
  | "sem_livre"
  | "precisa_login"
  | "computador_parado"
  | "login_vence"
  | "resumo_dia"
  | "troca"
  | "limite"
  | "atualizacao_falhou"
  | "troca_falhou"
  | "folga_acabando"
  | "uso_estranho"
  | "resumo_semana"

export interface Alerta {
  id: string
  canal: CanalAlerta
  /** Rótulo para a tela, montado só com os campos que não são segredo. */
  destino: string
  /**
   * O destino como está no banco (só administrador lê). Fica na memória para regravar o alerta ao ligar/desligar;
   * a tela nunca mostra os campos de segredo dele.
   */
  destinoBruto: Record<string, unknown>
  eventos: EventoAlerta[]
  ativo: boolean
}

/**
 * O que a pessoa digita ao criar um alerta. `destino` vai para a tabela (sem segredo); `segredo` (token do bot, chave
 * do serviço de e-mail, assinatura do webhook) vai só para o Vault do Supabase (painel_alerta_segredo).
 */
export interface NovoAlerta {
  canal: CanalAlerta
  eventos: EventoAlerta[]
  destino: Record<string, string>
  segredo: string | null
}

export type EscopoChave = "ler" | "trocar" | "config"

export interface ChaveApi {
  id: string
  nome: string
  prefixo: string
  escopos: EscopoChave[]
  criadaEm: string
  usadaEm: string | null
  revogada: boolean
}

export interface WebhookSaida {
  id: string
  url: string
  eventos: string[]
  ativo: boolean
}

export interface Membro {
  userId: string
  /** O banco não expõe o e-mail dos outros membros; vem preenchido só na demonstração e para você. */
  email: string | null
  nome: string | null
  papel: Papel
  criadoEm: string
}

export interface Convite {
  id: string
  email: string
  papel: Papel
  expiraEm: string
  usadoEm: string | null
}

export interface RegistroAuditoria {
  id: number
  em: string
  quem: string
  acao: string
  alvo: string | null
}

export interface Eu {
  userId: string
  email: string
  nome: string | null
  papel: Papel
  idioma: Idioma
  aal: "aal1" | "aal2"
  totp: { fatorId: string; criadoEm: string } | null
}

export interface SessaoAberta {
  id: string
  criadaEm: string
  ultimaVez: string
  aparelho: string
  atual: boolean
}

export type AcaoComando =
  | "conectar"
  | "entrar_de_novo"
  | "cancelar_login"
  | "codigo_login"
  | "atualizar"
  | "diagnostico"
  | "retomar_sessao"
  | "ligar"
  // o login do agy pelo painel (v4, 0058): outro programa, outro endereço, ações próprias na mesma fila
  | "conectar_agy"
  | "entrar_de_novo_agy"
  | "cancelar_login_agy"
  | "codigo_login_agy"
  // 0.28.0: o Entrar numa conta só para um computador (o login próprio dele), para a mesma conta valer em dois
  | "entrar_proprio"

export type EstadoComando = "pendente" | "reservado" | "feito" | "recusado" | "expirado"

export interface Comando {
  id: number
  computadorId: string
  acao: AcaoComando
  estado: EstadoComando
  criadoEm: string
  resposta: Record<string, unknown> | null
}

/**
 * O andamento da ligação de um computador novo (0.2.0), como o painel acompanha: esperando ele pedir, esperando a
 * pessoa digitar o código dele no computador escolhido, chave entregue, ligado; ou recusado / vencido.
 */
export type FaseLigacao = "esperando_pedido" | "esperando_codigo" | "entregue" | "ligado" | "recusado" | "vencido"

export type MotivoRecusaLigacao = "recusado_na_tela" | "dois_pedidos" | "codigo_errado"

export interface EstadoLigacao {
  fase: FaseLigacao
  /** O computador onde a janela abre (o que o painel escolheu). */
  aprovadorId: string | null
  /** Quando o pedido vence (10 minutos depois de o computador novo pedir). */
  expiraEm: string | null
  motivo: MotivoRecusaLigacao | null
}

/** Tudo o que as telas leem de uma vez (o resto vem sob demanda: uso, sessões, histórico, auditoria). */
export interface Instantaneo {
  agora: string
  eu: Eu
  contas: Conta[]
  computadores: Computador[]
  config: ConfigTroca
  eventos: Evento[]
  alertas: Alerta[]
  chaves: ChaveApi[]
  webhooks: WebhookSaida[]
  membros: Membro[]
  convites: Convite[]
  comandos: Comando[]
}

export interface Intervalo {
  de: Date
  ate: Date
}

/**
 * Empresa (0.17.0): um grupo de contas e de pastas, criado no painel. As contas marcadas são as da empresa; conta sem
 * marca serve a todas. O transbordo diz o que a empresa pode usar quando as contas dela acabarem. Desde a 0.18.0, com
 * `separar` ligado, as sessões abertas nas pastas dela usam só essas contas (a "trilha" dela em cada computador).
 */
export interface Empresa {
  id: string
  nome: string
  cor: number
  transbordo: Transbordo
  /** Com transbordo "escolhidas": as contas de fora que a empresa pode usar. */
  transbordoContas: string[]
  /** 0.18.0: as sessões nas pastas desta empresa usam só as contas dela (desligado de fábrica). */
  separar: boolean
  criadaEm: string
  /** 0.19.0: num projeto, a empresa dele; null numa empresa. */
  pai: string | null
  /** 0.19.0: o modo gravado. Na empresa, null vale pelo `separar`; no projeto, null é "o mesmo da empresa". */
  modo: ModoUnidade | null
  /** 0.19.0, só projeto: cheias as contas dele, usa as da empresa e depois o transbordo dela. */
  herdarTransbordo: boolean
  /** 0.20.0: roda só nas contas marcadas, sem transbordo. Undefined: nuvem antiga. */
  soContasDela?: boolean
  /** 0.20.1: false, o projeto roda só nos computadores de `DadosEmpresas.computadores`. Undefined: nuvem antiga. */
  emTodosComputadores?: boolean
  /**
   * 0.22.4 (0052): com as contas curtas, a sessão de prioridade baixa espera antes. Null: normal no projeto e, no
   * subprojeto, a do projeto de cima. Undefined: nuvem antiga.
   */
  prioridade?: PrioridadeProjeto | null
}

/**
 * 0.19.0: como as contas giram numa empresa ou projeto. "desligado": como antes, todas as contas giram juntas;
 * "sombra": a nuvem decide e registra a conta que usaria, sem trocar nada; "ligado": só as contas marcadas.
 */
export type ModoUnidade = "desligado" | "sombra" | "ligado"

/** 0.22.4: a prioridade de um projeto quando as contas estão curtas. */
export type PrioridadeProjeto = "alta" | "normal" | "baixa"

/** 0.19.0: o que a trilha de uma unidade em teste faria num computador (tabela trilhas_sombra). */
export interface SombraUnidade {
  computadorId: string
  empresaId: string
  /** A conta que a trilha usaria; null quando nenhuma serve. */
  contaId: string | null
  /** A conta que as sessões usam de verdade agora. */
  emUso: string | null
  motivo: string
  sessoes: number
  trocas: number
  decididoEm: string
  vistoEm: string
}

/** A conta que a nuvem deu a uma empresa separada num computador (0.18.0, tabela atribuicao_trilhas). */
export interface TrilhaEmUso {
  computadorId: string
  empresaId: string
  contaId: string
  motivo: string
  decididoEm: string
  pedidaEm: string
}

export type Transbordo = "nenhum" | "qualquer" | "escolhidas"

/** Uma conta marcada para uma empresa. */
export interface MarcaConta {
  contaId: string
  empresaId: string
}

/**
 * Regra que liga pastas a uma empresa. "pasta": com ~/ ou / no começo, a pasta e tudo dentro dela; sem, qualquer pasta
 * com esse nome no caminho. "titulo": a pasta de um agente do OpenBot cujo título ou nome tem esse texto. "secao"
 * (0.22.0): os agentes de uma pasta da barra do OpenBot (e das subpastas dela); o padrão é o id exato da pasta, e a
 * regra vale só no computador dela.
 */
export interface RegraPasta {
  id: string
  tipo: "pasta" | "titulo" | "secao"
  padrao: string
  empresaId: string
  /** 0.20.0: a regra vale só neste computador; null ou ausente, em todos. */
  computadorId?: string | null
}

/** Agente do OpenBot visto num computador (0.17.0): a pasta de trabalho dele, o nome e o título. */
export interface AgenteOpenBot {
  computadorId: string
  pasta: string
  nome: string
  titulo: string
  vistoEm: string
  /** 0.22.0: as pastas da barra do OpenBot em que ele está, da raiz até a dele (ids); vazia ou ausente, nenhuma. */
  secoes?: string[]
}

/** 0.22.0: uma pasta da barra do OpenBot de um computador (tabela secoes_openbot). O id só vale naquele computador. */
export interface SecaoOpenBot {
  computadorId: string
  id: string
  nome: string
  /** A pasta de cima; null na raiz. */
  pai: string | null
  vistoEm: string
}

export interface DadosEmpresas {
  empresas: Empresa[]
  marcas: MarcaConta[]
  regras: RegraPasta[]
  agentes: AgenteOpenBot[]
  /** 0.18.0: a nuvem já sabe separar as contas por empresa (a 0038 está lá). Sem ela, a chave some da tela. */
  trilhasNaNuvem: boolean
  /** 0.18.0: as contas em uso pelas empresas separadas; vazio com a nuvem antes da 0.18.0. */
  trilhas: TrilhaEmUso[]
  /** 0.19.0: a nuvem já sabe de projetos e do modo de teste (a 0040 está lá). Sem ela, os projetos somem da tela. */
  projetosNaNuvem: boolean
  /** 0.19.0: o que cada unidade em teste faria em cada computador; vazio com a nuvem antes da 0.19.0. */
  sombras: SombraUnidade[]
  /** 0.20.1: a nuvem já sabe em quais computadores cada projeto roda (a 0045 está lá). Sem ela, roda em todos. */
  computadoresNaNuvem: boolean
  /** 0.20.1: os computadores de cada projeto que não roda em todos; vazio com a nuvem antes da 0.20.1. */
  computadores: ComputadorDoProjeto[]
  /**
   * 0.21.2: a revisão do cadastro, lida na nuvem ANTES das tabelas (0048). A gravação a manda de volta e o banco recusa
   * se o cadastro mudou desde então. Falta com a nuvem antes da 0.21.2: aí a gravação segue como antes.
   */
  revisao?: string
  /** 0.22.0: a nuvem já guarda as pastas da barra do OpenBot (a 0049 está lá). Sem ela, a escolha some da tela. */
  secoesNaNuvem?: boolean
  /** 0.22.0: as pastas da barra do OpenBot de cada computador; vazio com a nuvem antes da 0.22.0. */
  secoes?: SecaoOpenBot[]
  /** 0.22.4: a nuvem já guarda a prioridade dos projetos (a 0052 está lá). Sem ela, o campo some da tela. */
  prioridadeNaNuvem?: boolean
}

/** 0.20.1: um computador em que o projeto roda (tabela empresa_computadores). */
export interface ComputadorDoProjeto {
  empresaId: string
  computadorId: string
}

/**
 * Uma troca de conta (evento "troca"), para contar as trocas por empresa. Cada troca feita aparece uma vez, no evento do
 * computador que trocou; a decisão da nuvem que a pediu tem evento próprio (`decisao`), que não conta de novo.
 */
export interface TrocaUso {
  em: string
  computadorId: string | null
  /** A conta para onde foi (id da nuvem). Agente de antes da 0.17.0 não manda: null, e o painel procura pelo texto. */
  para: string | null
  decisao: boolean
  texto: string
}
